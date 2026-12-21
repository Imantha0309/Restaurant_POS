const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const auth = require('../../dist-electron/services/auth-service.js')
const rbac = require('../../dist-electron/services/rbac-service.js')
const features = require('../../dist-electron/services/feature-service.js')
const settings = require('../../dist-electron/services/settings-service.js')
const audit = require('../../dist-electron/services/audit-service.js')
const backup = require('../../dist-electron/services/backup-service.js')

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
  const root = path.join(os.tmpdir(), 'restaurant_pos_step5_tests', String(Date.now()))
  const dbPath = path.join(root, 'test.db')
  const backupDir = path.join(root, 'backups')
  fs.mkdirSync(root, { recursive: true })

  const db = dbModule.openDatabase(dbPath)
  dbModule.runMigrations(db)
  const seedCount = dbModule.runSeeds(db)
  const productionCounts = {
    customers: sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM customers').count,
    tables: sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM dining_tables').count,
    orders: sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM table_orders').count,
    zones: sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM zones').count,
    roles: sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM roles').count,
    permissions: sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM permissions').count,
  }
  const demoSeedCount = dbModule.runSeeds(db, { includeDemo: true })
  const repeatDemoSeedCount = dbModule.runSeeds(db, { includeDemo: true })

  let owner = null
  let ownerToken = ''
  let cashierIdentity = null
  let backupInfo = null

  await test('1. Database adapter connects and reuses SQLite', () => {
    assert.equal(sqliteAdapter.name, 'sqlite')
    assert.deepEqual(sqliteAdapter.queryOne('SELECT 1 AS ok'), { ok: 1 })
    assert.ok(seedCount >= 2, 'foundation seeds were applied')
  })

  await test('2. Production seeds contain no demo data', () => {
    assert.equal(productionCounts.customers, 0, 'no fake customers in a real install')
    assert.equal(productionCounts.tables, 0, 'no fake tables in a real install')
    assert.equal(productionCounts.orders, 0, 'no fake orders in a real install')
    assert.equal(productionCounts.zones, 1, 'one default dining zone')
    assert.ok(productionCounts.roles >= 11, 'roles are still seeded')
    assert.ok(productionCounts.permissions >= 20, 'permissions are still seeded')
    assert.equal(
      sqliteAdapter.queryOne(
        `SELECT COUNT(*) AS count FROM feature_definitions WHERE key IN ('auth', 'tables', 'menu_management')`,
      ).count,
      3,
      'feature definitions are still seeded',
    )
  })

  await test('3. Demo seeds apply once and never add duplicate rows', () => {
    assert.ok(demoSeedCount > 0, 'demo seeds ran on request')
    assert.equal(repeatDemoSeedCount, 0, 'demo seeds are recorded by file name')
    assert.ok(
      sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM customers').count > 0,
      'demo data is present',
    )
  })

  await test('4. Durability: commits fsync so a power cut cannot lose sales', () => {
    assert.equal(dbModule.getDatabase().pragma('synchronous', { simple: true }), 2)
    assert.equal(dbModule.getDatabase().pragma('journal_mode', { simple: true }), 'wal')
  })

  await test('5. Authentication: owner setup, login and session', () => {
    expectCode(() => auth.login('x'.repeat(65), 'StrongOwnerPass123!'), 'VALIDATION_ERROR')
    expectCode(() => auth.login('owner_test', 'p'.repeat(129)), 'VALIDATION_ERROR')
    owner = auth.setupOwner({
      username: 'owner_test',
      fullName: 'Test Owner',
      password: 'StrongOwnerPass123!',
    })
    assert.ok(owner.roles.includes('owner'))
    assert.ok(owner.permissions.includes('features.manage'))

    const session = auth.login('owner_test', 'StrongOwnerPass123!')
    ownerToken = session.token
    assert.equal(session.identity.userId, owner.userId)
    assert.equal(auth.validateSession(ownerToken).userId, owner.userId)
    expectCode(() => auth.login('owner_test', 'WrongPassword123!'), 'UNAUTHORIZED')
    auth.logout(ownerToken)
    expectCode(() => auth.validateSession(ownerToken), 'SESSION_EXPIRED')
    expectCode(() => auth.setupOwner({
      username: 'second_owner',
      fullName: 'Second Owner',
      password: 'StrongOwnerPass123!',
    }), 'SETUP_CLOSED')
  })

  await test('6. Passwords are salted and scrypt-hashed', () => {
    const row = sqliteAdapter.queryOne(
      'SELECT password_hash, password_salt FROM users WHERE id = ?',
      [owner.userId],
    )
    assert.ok(row)
    assert.notEqual(row.password_hash, 'StrongOwnerPass123!')
    assert.match(row.password_salt, /^[0-9a-f]{32}$/)
    assert.match(row.password_hash, /^[0-9a-f]{128}$/)
    assert.equal(auth.verifyPassword('StrongOwnerPass123!', row.password_salt, row.password_hash), true)
    assert.equal(auth.verifyPassword('WrongPassword123!', row.password_salt, row.password_hash), false)

    const cashier = auth.createUser(
      {
        username: 'cashier_test',
        fullName: 'Test Cashier',
        password: 'StrongOwnerPass123!',
        roleKeys: ['cashier'],
      },
      owner,
    )
    const cashierRow = sqliteAdapter.queryOne(
      'SELECT password_salt FROM users WHERE id = ?',
      [cashier.id],
    )
    assert.notEqual(cashierRow.password_salt, row.password_salt, 'each user gets a unique salt')
    expectCode(() => auth.createUser({
      username: 'x'.repeat(65), fullName: 'Long User', password: 'StrongPass123!', roleKeys: ['cashier'],
    }, owner), 'VALIDATION_ERROR')
    expectCode(() => auth.createUser({
      username: 'longpassuser', fullName: 'Long Pass', password: 'p'.repeat(129), roleKeys: ['cashier'],
    }, owner), 'VALIDATION_ERROR')
    expectCode(() => auth.createUser({
      username: 'longnameuser', fullName: 'N'.repeat(121), password: 'StrongPass123!', roleKeys: ['cashier'],
    }, owner), 'VALIDATION_ERROR')
    cashierIdentity = auth.validateSession(auth.login('cashier_test', 'StrongOwnerPass123!').token)
  })

  await test('7. Roles and permissions are checked from the database', () => {
    assert.deepEqual(rbac.listRoles().map((role) => role.key), [
      'owner', 'branch_manager', 'cashier', 'captain', 'waiter', 'kitchen_staff',
      'bartender', 'storekeeper', 'accountant', 'delivery_rider', 'system_admin',
    ])
    assert.ok(rbac.listPermissions().some((permission) => permission.key === 'settings.manage'))
    assert.ok(cashierIdentity.roles.includes('cashier'))
    assert.ok(rbac.hasPermission(cashierIdentity, 'app.access'))
    assert.equal(rbac.hasPermission(cashierIdentity, 'features.manage'), false)
    assert.ok(rbac.getPermissionsForUser(cashierIdentity.userId).includes('app.access'))
  })

  await test('8. Unauthorized actions are rejected in the service layer', () => {
    expectCode(() => features.setFeatureEnabled('localization', true, cashierIdentity), 'FORBIDDEN')
    expectCode(() => settings.updateSettings({ 'restaurant.name': 'Hacked' }, cashierIdentity), 'FORBIDDEN')
    expectCode(() => auth.createUser({
      username: 'bad_user', fullName: 'Bad User', password: 'StrongPass123!', roleKeys: ['cashier'],
    }, cashierIdentity), 'FORBIDDEN')
    expectCode(() => rbac.assignRoleToUser(cashierIdentity.userId, 'owner', cashierIdentity), 'FORBIDDEN')
    expectCode(() => auth.setUserActive('1', true, owner), 'VALIDATION_ERROR')
    expectCode(() => rbac.assignRoleToUser(Number.NaN, 'cashier', owner), 'VALIDATION_ERROR')
    expectCode(() => rbac.assignRoleToUser(999999, 'cashier', owner), 'NOT_FOUND')
    assert.equal(
      sqliteAdapter.queryOne("SELECT COUNT(*) AS count FROM audit_logs WHERE record_ref = 'user:NaN'").count,
      0,
      'invalid ids must not be audited',
    )
  })

  await test('8b. Repeated failed logins are rate limited', () => {
    auth.createUser({
      username: 'rate_limit_test',
      fullName: 'Rate Limit Test',
      password: 'CorrectPass123!',
      roleKeys: ['cashier'],
    }, owner)
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expectCode(() => auth.login('rate_limit_test', 'WrongPass123!'), 'UNAUTHORIZED')
    }
    expectCode(() => auth.login('rate_limit_test', 'CorrectPass123!'), 'RATE_LIMITED')
  })

  await test('9. Feature flags enable, disable and check dependencies', () => {
    assert.equal(features.isFeatureEnabled('localization'), false)
    features.setFeatureEnabled('localization', true, owner)
    assert.equal(features.isFeatureEnabled('localization'), true)
    features.assertFeatureWritable('localization')

    features.setFeatureEnabled('localization', false, owner)
    assert.equal(features.isFeatureEnabled('localization'), false)
    expectCode(() => features.assertFeatureWritable('localization'), 'FEATURE_DISABLED')

    expectCode(() => features.setFeatureEnabled('cash_rounding', true, owner), 'DEPENDENCY_REQUIRED')
    features.setFeatureEnabled('taxes', true, owner)
    features.setFeatureEnabled('cash_rounding', true, owner)
    expectCode(() => features.setFeatureEnabled('taxes', false, owner), 'DEPENDENCY_BLOCKED')
    expectCode(() => features.setFeatureEnabled('auth', false, owner), 'CORE_FEATURE')

    assert.equal(features.listPresets().length, 9)
    const cafe = features.applyPreset('cafe', owner)
    assert.equal(cafe.find((feature) => feature.key === 'service_charge').enabled, true)
    assert.equal(cafe.find((feature) => feature.key === 'cash_rounding').enabled, false)
  })

  await test('10. Settings save, load and validate', () => {
    assert.equal(settings.getSettings()['localization.currency'], 'LKR')
    settings.updateSettings({
      'restaurant.name': 'Test Restaurant',
      'billing.taxRate': 12.5,
      'billing.taxEnabled': true,
    }, owner)
    const reloaded = settings.getSettings()
    assert.equal(reloaded['restaurant.name'], 'Test Restaurant')
    assert.equal(reloaded['billing.taxRate'], 12.5)
    assert.equal(reloaded['billing.taxEnabled'], true)
    expectCode(() => settings.updateSettings({ 'billing.taxRate': 150 }, owner), 'VALIDATION_ERROR')
  })

  await test('11. Audit events are recorded and read-only', () => {
    assert.deepEqual(Object.keys(audit).sort(), ['listAudit', 'recordAudit'])
    const actions = new Set(audit.listAudit(200).map((entry) => entry.action))
    for (const expected of [
      'owner.setup', 'login.success', 'login.failed', 'user.created',
      'feature.enabled', 'feature.disabled', 'settings.updated',
    ]) {
      assert.ok(actions.has(expected), `missing audit action: ${expected}`)
    }
  })

  await test('12. Backup is created, validated and listed', async () => {
    backupInfo = await backup.createBackup(backupDir, owner)
    assert.equal(backupInfo.validated, true)
    assert.ok(fs.existsSync(backupInfo.filePath))
    assert.ok(backupInfo.sizeBytes > 0)
    assert.ok(backup.listBackups().some((item) => item.filePath === backupInfo.filePath))
    const secondBackup = await backup.createBackup(backupDir, owner)
    assert.notEqual(secondBackup.filePath, backupInfo.filePath, 'same-second backups must not overwrite')

    const outsideFile = path.join(root, 'outside.db')
    fs.copyFileSync(backupInfo.filePath, outsideFile)
    expectCode(() => backup.restoreBackup(outsideFile, backupDir, owner), 'VALIDATION_ERROR')
  })

  await test('13. Restore replaces the database and preserves backed-up data', () => {
    settings.updateSettings({ 'restaurant.name': 'Changed After Backup' }, owner)
    assert.equal(settings.getSettings()['restaurant.name'], 'Changed After Backup')

    const result = backup.restoreBackup(backupInfo.filePath, backupDir, owner)
    assert.equal(result.message, 'Backup restored successfully.')

    const restoredSettings = settings.getSettings()
    assert.equal(restoredSettings['restaurant.name'], 'Test Restaurant')
    assert.equal(restoredSettings['billing.taxRate'], 12.5)
    assert.equal(sqliteAdapter.queryOne('SELECT 1 AS ok').ok, 1)
  })

  await test('13b. Damaged backups are rejected without touching the live database', () => {
    const damaged = path.join(backupDir, 'damaged.db')
    fs.writeFileSync(damaged, 'not a sqlite database at all')
    expectCode(() => backup.restoreBackup(damaged, backupDir, owner), 'INVALID_BACKUP')
    assert.equal(sqliteAdapter.queryOne('SELECT 1 AS ok').ok, 1)
    assert.equal(settings.getSettings()['billing.taxRate'], 12.5)
  })

  await test('14. Every synced record carries a unique global uid', () => {
    const syncedTables = [
      'pos_sales', 'pos_sale_lines', 'table_orders', 'order_lines', 'bill_splits',
      'bill_split_lines', 'table_merges', 'table_merge_members', 'reservations',
      'customers', 'table_activity', 'audit_logs', 'zones', 'dining_tables',
      'waiter_sections', 'users', 'product_categories', 'products',
    ]
    for (const table of syncedTables) {
      const missing = sqliteAdapter.queryOne(
        `SELECT COUNT(*) AS count FROM ${table} WHERE uid IS NULL OR uid = ''`,
      ).count
      assert.equal(missing, 0, `${table} has rows without a uid`)
      const totals = sqliteAdapter.queryOne(
        `SELECT COUNT(*) AS total, COUNT(DISTINCT uid) AS unique_count FROM ${table}`,
      )
      assert.equal(totals.unique_count, totals.total, `${table} has duplicate uids`)
    }
    assert.ok(
      sqliteAdapter.queryOne("SELECT COUNT(*) AS count FROM customers WHERE uid IS NOT NULL").count > 0,
      'seeded rows received a uid from the trigger',
    )
  })

  await test('15. New rows receive a uid without the INSERT naming it', () => {
    const inserted = sqliteAdapter.execute(
      "INSERT INTO customers (name, notes) VALUES ('UID Trigger Test', NULL)",
    )
    const row = sqliteAdapter.queryOne(
      'SELECT uid FROM customers WHERE id = ?',
      [inserted.lastInsertRowid],
    )
    assert.ok(row)
    assert.match(row.uid, /^[0-9a-f]{32}$/)
  })

  await test('16. A database that already holds real records never receives demo seeds', () => {
    // Simulate an install created before the seeds-demo split: production
    // seeds are recorded and a real customer exists, but the demo files have
    // never been seen. Asking for demo data must not add fake rows.
    dbModule.closeDatabase()
    const guarded = dbModule.openDatabase(path.join(root, 'guard.db'))
    dbModule.runMigrations(guarded)
    dbModule.runSeeds(guarded)
    sqliteAdapter.execute("INSERT INTO customers (name, notes) VALUES ('Real Guest', NULL)")

    dbModule.runSeeds(guarded, { includeDemo: true })

    assert.equal(
      sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM customers').count,
      1,
      'the real customer must be the only customer',
    )
    assert.equal(
      sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM dining_tables').count,
      0,
      'no demo tables were added to a live install',
    )
    assert.equal(
      sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM table_orders').count,
      0,
      'no demo orders were added to a live install',
    )
  })

  dbModule.closeDatabase()

  console.log('\nStep 5 foundation test results')
  console.log('------------------------------')
  for (const result of results) {
    console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name}`)
    if (!result.ok) console.log(`       ${result.error}`)
  }
  const failures = results.filter((result) => !result.ok).length
  console.log(`\n${results.length - failures}/${results.length} checks passed`)
  process.exitCode = failures === 0 ? 0 : 1
}

main().catch((error) => {
  console.error('Foundation test setup failed:', error)
  process.exitCode = 1
})
