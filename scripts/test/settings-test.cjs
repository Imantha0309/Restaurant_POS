const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const auth = require('../../dist-electron/services/auth-service.js')
const backup = require('../../dist-electron/services/backup-service.js')
const features = require('../../dist-electron/services/feature-service.js')
const settings = require('../../dist-electron/services/settings-service.js')

const results = []

async function test(name, work) {
  try {
    await work()
    results.push({ name, ok: true })
  } catch (error) {
    results.push({ name, ok: false, error: error instanceof Error ? error.message : String(error) })
  }
}

function expectCode(work, code) {
  let thrown = null
  try {
    work()
  } catch (error) {
    thrown = error
  }
  assert.ok(thrown, `Expected an error with code ${code}`)
  assert.equal(thrown.code, code)
}

async function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_settings_tests', String(Date.now()))
  const backupDir = path.join(root, 'backups')
  fs.mkdirSync(root, { recursive: true })

  const db = dbModule.openDatabase(path.join(root, 'test.db'))
  dbModule.runMigrations(db)
  dbModule.runSeeds(db)

  auth.setupOwner({
    username: 'settings_owner',
    fullName: 'Settings Owner',
    password: 'StrongOwnerPass123!',
  })
  const ownerToken = auth.login('settings_owner', 'StrongOwnerPass123!').token
  const ownerIdentity = auth.validateSession(ownerToken)

  await test('1. Defaults include the branch code and receipt footer', () => {
    const current = settings.getSettings()
    assert.equal(current['branch.code'], 'BR1')
    assert.equal(current['printer.receiptFooter'], '')
    assert.equal(current['localization.currency'], 'LKR')
    assert.equal(current['billing.taxEnabled'], true)
    assert.equal(current['billing.taxRate'], 8)
    assert.equal(current['billing.serviceChargeEnabled'], true)
    assert.equal(current['billing.serviceChargeRate'], 10)
  })

  await test('2. Valid settings save, reload, and are written to the audit log', () => {
    const updated = settings.updateSettings(
      {
        'restaurant.name': 'Lagoon Kitchen',
        'branch.name': 'Colombo Fort',
        'branch.code': 'CF2',
        'printer.receiptFooter': 'See you again!',
        'billing.taxRate': 12.5,
        'billing.serviceChargeRate': 10,
      },
      ownerIdentity,
    )
    assert.equal(updated['restaurant.name'], 'Lagoon Kitchen')
    assert.equal(updated['branch.code'], 'CF2')
    assert.equal(settings.getSettings()['printer.receiptFooter'], 'See you again!')
    const auditRow = db
      .prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'settings.updated'")
      .get()
    assert.ok(auditRow.count >= 1, 'settings changes are audited')
  })

  await test('3. Branch code must be 2-8 letters or digits', () => {
    for (const bad of ['', 'b', 'toolongcode', 'BR 1', 'BR1-']) {
      expectCode(
        () => settings.updateSettings({ 'branch.code': bad }, ownerIdentity),
        'VALIDATION_ERROR',
      )
    }
    assert.equal(settings.updateSettings({ 'branch.code': 'br7' }, ownerIdentity)['branch.code'], 'br7')
  })

  await test('4. Localization values the app cannot honour are rejected', () => {
    expectCode(
      () => settings.updateSettings({ 'localization.currency': 'USD' }, ownerIdentity),
      'VALIDATION_ERROR',
    )
    expectCode(
      () => settings.updateSettings({ 'localization.dateFormat': 'YYYY-MM-DD' }, ownerIdentity),
      'VALIDATION_ERROR',
    )
    expectCode(
      () => settings.updateSettings({ 'localization.timezone': 'Etc/UTC' }, ownerIdentity),
      'VALIDATION_ERROR',
    )
    expectCode(
      () => settings.updateSettings({ 'localization.language': 'fr' }, ownerIdentity),
      'VALIDATION_ERROR',
    )
  })

  await test('5. Rates stay between 0 and 100 and unknown keys are refused', () => {
    for (const bad of [-1, 101, 'ten', Number.NaN]) {
      expectCode(
        () => settings.updateSettings({ 'billing.taxRate': bad }, ownerIdentity),
        'VALIDATION_ERROR',
      )
    }
    expectCode(
      () => settings.updateSettings({ 'billing.notAKey': 1 }, ownerIdentity),
      'VALIDATION_ERROR',
    )
  })

  await test('6. Feature toggles respect dependencies and protect core modules', () => {
    expectCode(
      () => features.setFeatureEnabled('cash_rounding', true, ownerIdentity),
      'DEPENDENCY_REQUIRED',
    )
    features.setFeatureEnabled('taxes', true, ownerIdentity)
    assert.equal(features.setFeatureEnabled('cash_rounding', true, ownerIdentity).enabled, true)

    expectCode(
      () => features.setFeatureEnabled('taxes', false, ownerIdentity),
      'DEPENDENCY_BLOCKED',
    )
    features.setFeatureEnabled('cash_rounding', false, ownerIdentity)
    features.setFeatureEnabled('taxes', false, ownerIdentity)
    expectCode(
      () => features.setFeatureEnabled('settings', false, ownerIdentity),
      'CORE_FEATURE',
    )
  })

  let cashierId = 0

  await test('7. Users list their roles and a cashier cannot manage settings', () => {
    const cashier = auth.createUser(
      {
        username: 'till_cashier',
        fullName: 'Till Cashier',
        password: 'CashierPass123!',
        roleKeys: ['cashier'],
      },
      ownerIdentity,
    )
    cashierId = cashier.id
    assert.deepEqual(cashier.roles, ['cashier'])
    const listed = auth.listUsers().find((user) => user.id === cashierId)
    assert.ok(listed, 'the cashier appears in the user list')
    assert.deepEqual(listed.roles, ['cashier'])
    assert.equal(listed.isActive, true)

    const cashierIdentity = auth.login('till_cashier', 'CashierPass123!').identity
    expectCode(
      () => settings.updateSettings({ 'restaurant.name': 'Cashier Edit' }, cashierIdentity),
      'FORBIDDEN',
    )
  })

  await test('8. A deactivated user can no longer sign in', () => {
    const updated = auth.setUserActive(cashierId, false, ownerIdentity)
    assert.equal(updated.isActive, false)
    expectCode(() => auth.login('till_cashier', 'CashierPass123!'), 'UNAUTHORIZED')
    auth.setUserActive(cashierId, true, ownerIdentity)
  })

  await test('9. Backups are created, listed, and confined to the backup folder', async () => {
    const created = await backup.createBackup(backupDir, ownerIdentity)
    assert.ok(fs.existsSync(created.filePath), 'the backup file exists')
    assert.equal(created.validated, true)
    const listed = backup.listBackups()
    assert.ok(
      listed.some((entry) => entry.filePath === created.filePath),
      'the new backup is listed',
    )

    expectCode(
      () => backup.restoreBackup(path.join(os.tmpdir(), 'not-a-backup.db'), backupDir, ownerIdentity),
      'VALIDATION_ERROR',
    )

    const fake = path.join(backupDir, 'fake.db')
    fs.writeFileSync(fake, 'this is not a database')
    let thrown = null
    try {
      backup.restoreBackup(fake, backupDir, ownerIdentity)
    } catch (error) {
      thrown = error
    }
    assert.ok(thrown, 'a non-database file cannot be restored')
    assert.equal(settings.getSettings()['restaurant.name'], 'Lagoon Kitchen', 'the live database is intact')
  })

  await test('10. Restoring a backup reverts changes made after it', async () => {
    const created = await backup.createBackup(backupDir, ownerIdentity)
    settings.updateSettings({ 'restaurant.name': 'Changed After Backup' }, ownerIdentity)
    assert.equal(settings.getSettings()['restaurant.name'], 'Changed After Backup')

    backup.restoreBackup(created.filePath, backupDir, ownerIdentity)
    assert.equal(settings.getSettings()['restaurant.name'], 'Lagoon Kitchen')
  })

  await test('11. The PIN sign-in account must be a valid user id', () => {
    for (const bad of [-1, 'one', 1.5]) {
      expectCode(
        () => settings.updateSettings({ 'security.pinLoginUserId': bad }, ownerIdentity),
        'VALIDATION_ERROR',
      )
    }
    assert.equal(
      settings.updateSettings({ 'security.pinLoginUserId': 3 }, ownerIdentity)[
        'security.pinLoginUserId'
      ],
      3,
    )
    settings.updateSettings({ 'security.pinLoginUserId': 0 }, ownerIdentity)
  })

  dbModule.closeDatabase()

  console.log('\nSettings test results')
  console.log('---------------------')
  for (const result of results) {
    console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name}`)
    if (!result.ok) console.log(`       ${result.error}`)
  }
  const failures = results.filter((result) => !result.ok).length
  console.log(`\n${results.length - failures}/${results.length} checks passed`)
  process.exitCode = failures === 0 ? 0 : 1
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
