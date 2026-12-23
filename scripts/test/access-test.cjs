const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const auth = require('../../dist-electron/services/auth-service.js')
const devices = require('../../dist-electron/services/device-service.js')
const kitchen = require('../../dist-electron/services/kitchen-service.js')
const operations = require('../../dist-electron/services/operations-service.js')
const products = require('../../dist-electron/services/products-service.js')
const tableOrders = require('../../dist-electron/services/table-orders-service.js')
const rbac = require('../../dist-electron/services/rbac-service.js')

const results = []

function test(name, work) {
  try {
    work()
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

const TRACKED_PERMISSIONS = [
  'orders.create',
  'payments.take',
  'orders.cancelSent',
  'refunds.issue',
  'discount.apply',
  'kitchen.updateStatus',
  'menu.markSoldOut',
  'users.manage',
  'reports.viewAll',
  'reports.viewBranch',
  'reports.viewShift',
]

const EXPECTED_MATRIX = {
  owner: [
    'orders.create', 'payments.take', 'orders.cancelSent', 'refunds.issue',
    'discount.apply', 'kitchen.updateStatus', 'menu.markSoldOut', 'users.manage',
    'reports.viewAll', 'reports.viewBranch', 'reports.viewShift',
  ],
  branch_manager: [
    'orders.create', 'payments.take', 'orders.cancelSent', 'refunds.issue',
    'discount.apply', 'kitchen.updateStatus', 'menu.markSoldOut', 'users.manage',
    'reports.viewBranch',
  ],
  cashier: ['orders.create', 'payments.take', 'discount.apply', 'reports.viewShift'],
  waiter: ['orders.create'],
  kitchen_staff: ['kitchen.updateStatus', 'menu.markSoldOut'],
}

function grantedPermissions(roleKey) {
  const placeholders = TRACKED_PERMISSIONS.map(() => '?').join(', ')
  return sqliteAdapter
    .query(
      `SELECT p.key FROM permissions p
         JOIN role_permissions rp ON rp.permission_id = p.id
         JOIN roles r ON r.id = rp.role_id
        WHERE r.key = ? AND p.key IN (${placeholders})
        ORDER BY p.key`,
      [roleKey, ...TRACKED_PERMISSIONS],
    )
    .map((row) => row.key)
}

function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_access_tests', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const db = dbModule.openDatabase(path.join(root, 'test.db'))
  dbModule.runMigrations(db)
  dbModule.runSeeds(db)

  const owner = auth.setupOwner({
    username: 'access_owner',
    fullName: 'Access Owner',
    password: 'OwnerPass123!',
  })
  const ownerActor = { userId: owner.userId, roles: owner.roles, permissions: owner.permissions }

  function createUser(username, fullName, roleKeys) {
    return auth.createUser(
      { username, fullName, password: 'StaffPass123!', roleKeys },
      ownerActor,
    )
  }

  const manager = createUser('access_mgr', 'Access Manager', ['branch_manager'])
  const cashier = createUser('access_cashier', 'Access Cashier', ['cashier'])
  createUser('access_waiter', 'Access Waiter', ['waiter'])
  createUser('access_kitchen', 'Access Kitchen', ['kitchen_staff'])
  const managerTwo = createUser('access_mgr2', 'Second Manager', ['branch_manager'])
  const pinUser = createUser('access_pin', 'Pin User', ['waiter'])

  const managerIdentity = auth.login('access_mgr', 'StaffPass123!').identity
  const cashierIdentity = auth.login('access_cashier', 'StaffPass123!').identity
  const kitchenIdentity = auth.login('access_kitchen', 'StaffPass123!').identity

  test('1. The role matrix matches the access document', () => {
    for (const [roleKey, expected] of Object.entries(EXPECTED_MATRIX)) {
      assert.deepEqual(
        grantedPermissions(roleKey),
        [...expected].sort(),
        `permissions for ${roleKey}`,
      )
    }
  })

  test('2. Kitchen staff can mark an item sold out; cashier cannot', () => {
    const soldOut = products.setProductSoldOut(1, true, kitchenIdentity)
    assert.equal(soldOut.isSoldOut, true)
    expectCode(() => products.setProductSoldOut(1, false, cashierIdentity), 'FORBIDDEN')
  })

  test('3. A manager creates cashier/waiter/kitchen accounts only', () => {
    const created = auth.createUser(
      { username: 'mgr_made_cashier', fullName: 'Made By Manager', password: 'StaffPass123!', roleKeys: ['cashier'] },
      managerIdentity,
    )
    assert.equal(created.roles[0], 'cashier')
    expectCode(
      () =>
        auth.createUser(
          { username: 'mgr_made_mgr', fullName: 'Not Allowed', password: 'StaffPass123!', roleKeys: ['branch_manager'] },
          managerIdentity,
        ),
      'FORBIDDEN',
    )
    expectCode(
      () =>
        auth.createUser(
          { username: 'mgr_made_owner', fullName: 'Not Allowed', password: 'StaffPass123!', roleKeys: ['owner'] },
          managerIdentity,
        ),
      'FORBIDDEN',
    )
  })

  test('4. A manager disables staff but not managers or the owner', () => {
    const localCashier = auth.createUser(
      { username: 'mgr_made_cashier2', fullName: 'Managed Cashier', password: 'StaffPass123!', roleKeys: ['waiter'] },
      managerIdentity,
    )
    auth.setUserActive(localCashier.id, false, managerIdentity)
    expectCode(() => auth.setUserActive(managerTwo.id, false, managerIdentity), 'FORBIDDEN')
    expectCode(() => auth.setUserActive(owner.userId, false, managerIdentity), 'FORBIDDEN')
  })

  test('5. The owner can still create and disable managers', () => {
    const extraManager = createUser('access_mgr3', 'Third Manager', ['branch_manager'])
    auth.setUserActive(extraManager.id, false, ownerActor)
    const updated = sqliteAdapter.queryOne('SELECT is_active FROM users WHERE id = ?', [extraManager.id])
    assert.equal(updated.is_active, 0)
  })

  test('6. A disabled account cannot sign in', () => {
    expectCode(() => auth.login('access_mgr3', 'StaffPass123!'), 'UNAUTHORIZED')
  })

  test('7. PINs are hashed and a temporary PIN must be changed', () => {
    auth.setPin(pinUser.id, '4321', managerIdentity)
    const row = sqliteAdapter.queryOne(
      'SELECT pin_hash, pin_salt, must_change_pin FROM users WHERE id = ?',
      [pinUser.id],
    )
    assert.ok(row.pin_hash, 'a PIN hash is stored')
    assert.notEqual(row.pin_hash, '4321', 'the plain PIN is never stored')
    assert.equal(row.must_change_pin, 1)

    const session = auth.loginWithPin(pinUser.id, '4321')
    assert.equal(session.mustChangePin, true, 'a temporary PIN must be changed')
    auth.changePin('4321', '9876', session.identity)

    const after = auth.loginWithPin(pinUser.id, '9876')
    assert.equal(after.mustChangePin, false, 'a changed PIN is permanent')
  })

  test('8. A manager cannot set a PIN for a manager or the owner', () => {
    expectCode(() => auth.setPin(managerTwo.id, '1234', managerIdentity), 'FORBIDDEN')
    expectCode(() => auth.setPin(owner.userId, '1234', managerIdentity), 'FORBIDDEN')
  })

  test('9. Five wrong PINs lock the account', () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expectCode(() => auth.loginWithPin(pinUser.id, '0000'), 'UNAUTHORIZED')
    }
    expectCode(() => auth.loginWithPin(pinUser.id, '9876'), 'RATE_LIMITED')
  })

  test('10. Pairing codes are hashed and single-use', () => {
    const pairing = devices.createPairingCode('Counter tablet', managerIdentity)
    const row = sqliteAdapter.queryOne(
      'SELECT pairing_code_hash FROM devices WHERE id = ?',
      [pairing.deviceId],
    )
    assert.notEqual(row.pairing_code_hash, pairing.code, 'the code is stored hashed')
    const paired = devices.pairDevice(pairing.code)
    assert.equal(paired.status, 'active')
    expectCode(() => devices.pairDevice(pairing.code), 'UNAUTHORIZED')
  })

  test('11. Expired pairing codes are refused', () => {
    const pairing = devices.createPairingCode('Kitchen tablet', managerIdentity)
    sqliteAdapter.execute(
      "UPDATE devices SET pairing_expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?",
      [pairing.deviceId],
    )
    expectCode(() => devices.pairDevice(pairing.code), 'UNAUTHORIZED')
  })

  test('12. Devices are listed, revocable, and only managers can manage them', () => {
    expectCode(() => devices.createPairingCode('Not allowed', cashierIdentity), 'FORBIDDEN')
    const active = devices.listDevices(managerIdentity).find((device) => device.status === 'active')
    assert.ok(active, 'the paired device is listed')
    const revoked = devices.revokeDevice(active.id, managerIdentity)
    assert.equal(revoked.status, 'revoked')
  })

  test('13. Managers can only assign cashier/waiter/kitchen roles', () => {
    assert.deepEqual(
      rbac.listAssignableRoles(managerIdentity).map((role) => role.key).sort(),
      ['cashier', 'kitchen_staff', 'waiter'],
    )
    const ownerRoles = rbac.listAssignableRoles(ownerActor).map((role) => role.key)
    assert.ok(ownerRoles.includes('branch_manager'), 'the owner can create managers')
    assert.equal(ownerRoles.includes('owner'), false, 'the owner role is never assignable')
    assert.equal(ownerRoles.includes('system_admin'), false)
    expectCode(() => rbac.listAssignableRoles(cashierIdentity), 'FORBIDDEN')
  })

  test('14. Kitchen staff reach the board but cannot manage the menu', () => {
    assert.ok(Array.isArray(kitchen.getKitchenBoard(kitchenIdentity)))
    expectCode(() => kitchen.getKitchenBoard(cashierIdentity), 'FORBIDDEN')
    expectCode(
      () =>
        products.createProduct(
          { name: 'Kitchen Item', code: 'K-1', price: 5, image: '', categoryKey: 'hot-dishes' },
          kitchenIdentity,
        ),
      'FORBIDDEN',
    )
  })

  test('15. The live operations snapshot is manager-level', () => {
    const snapshot = operations.getOperationsSnapshot(managerIdentity)
    assert.equal(typeof snapshot.openOrders, 'number')
    assert.equal(typeof snapshot.occupiedTables, 'number')
    assert.equal(typeof snapshot.todaySalesCents, 'number')
    assert.ok(Array.isArray(snapshot.lowStock))
    assert.ok(snapshot.sync, 'sync health is included')
    expectCode(() => operations.getOperationsSnapshot(cashierIdentity), 'FORBIDDEN')
  })

  test('18. Each role is limited to its own actions', () => {
    const waiterToken = auth.login('access_waiter', 'StaffPass123!').token
    const cashierToken = auth.login('access_cashier', 'StaffPass123!').token
    const kitchenToken = auth.login('access_kitchen', 'StaffPass123!').token

    // Paying needs payments.take: the waiter is refused before any lookup...
    expectCode(() => tableOrders.settleOrder(waiterToken, 999999), 'FORBIDDEN')
    // ...the cashier passes the permission check and then fails on the missing order.
    expectCode(() => tableOrders.settleOrder(cashierToken, 999999), 'NOT_FOUND')

    // Kitchen staff cannot open table orders.
    expectCode(
      () => tableOrders.openTableOrder(kitchenToken, { tableId: 1, guests: 2 }),
      'FORBIDDEN',
    )

    assert.equal(
      sqliteAdapter.queryOne(
        `SELECT COUNT(*) AS count FROM role_permissions rp
           JOIN roles r ON r.id = rp.role_id
           JOIN permissions p ON p.id = rp.permission_id
          WHERE r.key = 'kitchen_staff' AND p.key = 'dashboard.view'`,
      ).count,
      0,
      'the kitchen role no longer reaches the dashboard',
    )
  })

  test('16. Email sign-in, unique email, and the last owner is protected', () => {
    const user = auth.createUser(
      {
        username: 'email_user',
        fullName: 'Email User',
        email: 'Staff@Example.com',
        password: 'StaffPass123!',
        roleKeys: ['waiter'],
      },
      ownerActor,
    )
    assert.equal(user.email, 'staff@example.com', 'email is stored lowercase')
    assert.equal(auth.login('staff@example.com', 'StaffPass123!').identity.userId, user.id)
    expectCode(
      () =>
        auth.createUser(
          {
            username: 'email_dup',
            fullName: 'Duplicate Email',
            email: 'staff@example.com',
            password: 'StaffPass123!',
            roleKeys: ['waiter'],
          },
          ownerActor,
        ),
      'VALIDATION_ERROR',
    )
    expectCode(
      () =>
        auth.createUser(
          {
            username: 'email_bad',
            fullName: 'Bad Email',
            email: 'not-an-email',
            password: 'StaffPass123!',
            roleKeys: ['waiter'],
          },
          ownerActor,
        ),
      'VALIDATION_ERROR',
    )
    expectCode(() => auth.setUserActive(owner.userId, false, ownerActor), 'FORBIDDEN')
  })

  test('17. Five wrong PINs lock for five minutes and a manager can unlock', () => {
    const target = auth.createUser(
      { username: 'lock_target', fullName: 'Lock Target', password: 'StaffPass123!', roleKeys: ['cashier'] },
      ownerActor,
    )
    auth.setPin(target.id, '1357', ownerActor)
    sqliteAdapter.execute('UPDATE users SET must_change_pin = 0 WHERE id = ?', [target.id])
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expectCode(() => auth.loginWithPin(target.id, '0000'), 'UNAUTHORIZED')
    }
    expectCode(() => auth.loginWithPin(target.id, '1357'), 'RATE_LIMITED')

    const lockedUntil = sqliteAdapter.queryOne(
      "SELECT locked_until FROM login_attempts WHERE username = ?",
      [`pin:${target.id}`],
    ).locked_until
    const minutesLeft = (Date.parse(lockedUntil) - Date.now()) / 60_000
    assert.ok(minutesLeft > 4 && minutesLeft <= 5, `lock lasts 5 minutes (${minutesLeft.toFixed(1)})`)

    auth.setPin(manager.id, '2468', ownerActor)
    expectCode(() => auth.unlockUser(target.id, manager.id, '0000'), 'UNAUTHORIZED')
    assert.equal(auth.unlockUser(target.id, manager.id, '2468').unlocked, true)
    assert.ok(auth.loginWithPin(target.id, '1357').token, 'the account works again')
  })
  void cashier
  void manager

  const failures = results.filter((result) => !result.ok)
  console.log('\nAccess model test results')
  console.log('-------------------------')
  for (const result of results) {
    console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name}`)
    if (!result.ok) console.log(`       ${result.error}`)
  }
  console.log(`\n${results.length - failures.length}/${results.length} checks passed`)
  process.exitCode = failures.length === 0 ? 0 : 1
}

main()
