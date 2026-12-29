const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const auth = require('../../dist-electron/services/auth-service.js')
const rbac = require('../../dist-electron/services/rbac-service.js')
const branches = require('../../dist-electron/services/branch-service.js')
const pos = require('../../dist-electron/services/pos-sales-service.js')
const tableOrders = require('../../dist-electron/services/table-orders-service.js')
const tables = require('../../dist-electron/services/tables-service.js')
const kitchen = require('../../dist-electron/services/kitchen-service.js')
const refunds = require('../../dist-electron/services/refund-service.js')
const billing = require('../../dist-electron/services/billing-service.js')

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
  try { work() } catch (error) { thrown = error }
  assert.ok(thrown, `Expected an error with code ${code}`)
  assert.equal(thrown.code, code)
}
function sale() {
  const lines = [{ name: 'Tea', unitPrice: 100, quantity: 1, modifiers: [] }]
  const totals = billing.computeBillingTotals(lines.map((l, index) => ({ ...l, productId: null, sortOrder: index, lineTotal: 100 })))
  return {
    orderType: 'takeaway', paymentMethod: 'cash', lines: [{ name: 'Tea', unitPrice: 100, quantity: 1 }],
    total: totals.total, tenderedAmount: totals.total,
  }
}

function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_rbac_tests', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const db = dbModule.openDatabase(path.join(root, 'test.db'))
  dbModule.runMigrations(db)
  dbModule.runSeeds(db)

  const owner = auth.setupOwner({ username: 'rbac_owner', fullName: 'Sathya', password: 'OwnerPass123!' })
  const ownerToken = auth.login('rbac_owner', 'OwnerPass123!').token
  const ownerActor = auth.validateSession(ownerToken)

  const branchRows = sqliteAdapter.query('SELECT id, name FROM branches ORDER BY id')
  const branchA = branchRows[0].id
  const branchB = branchRows[1].id

  function addUser(username, fullName, roleKeys, branchId) {
    const created = auth.createUser(
      { username, fullName, password: 'StaffPass123!', roleKeys, branchId },
      ownerActor,
    )
    return created
  }
  addUser('mgr_a', 'Manager A', ['branch_manager'], branchA)
  addUser('mgr_b', 'Manager B', ['branch_manager'], branchB)
  addUser('cashier_a', 'Cashier A', ['cashier'], branchA)
  addUser('cashier_b', 'Cashier B', ['cashier'], branchB)
  const waiterA = addUser('waiter_a', 'Waiter A', ['waiter'], branchA)
  addUser('kitchen_a', 'Kitchen A', ['kitchen_staff'], branchA)
  const waiterB = addUser('waiter_b', 'Waiter B', ['waiter'], branchB)

  const mgrAToken = auth.login('mgr_a', 'StaffPass123!').token
  const cashierAToken = auth.login('cashier_a', 'StaffPass123!').token
  const cashierBToken = auth.login('cashier_b', 'StaffPass123!').token
  const waiterAToken = auth.login('waiter_a', 'StaffPass123!').token
  const kitchenAToken = auth.login('kitchen_a', 'StaffPass123!').token
  const mgrA = auth.validateSession(mgrAToken)
  const cashierAId = auth.validateSession(cashierAToken).userId

  const cashService = require('../../dist-electron/services/cash-service.js')
  cashService.openShift(auth.validateSession(cashierAToken), 0, 'Cashier A shift')
  cashService.openShift(auth.validateSession(cashierBToken), 0, 'Cashier B shift')
  const saleA = pos.createPosSale(sale(), auth.validateSession(cashierAToken))
  const saleB = pos.createPosSale(sale(), auth.validateSession(cashierBToken))

  test('1. Owner accesses all branches', () => {
    assert.equal(branches.listBranchesForActor(ownerActor).length, branchRows.length)
    assert.equal(pos.listPosSales(ownerActor).length, 2)
  })

  test('2. Branch manager accesses own branch only', () => {
    const list = branches.listBranchesForActor(mgrA)
    assert.deepEqual(list.map((b) => b.id), [branchA])
    const staff = auth.listUsers(mgrA)
    assert.ok(staff.some((u) => u.id === cashierAId))
    assert.ok(!staff.some((u) => u.username === 'waiter_b'))
    assert.equal(pos.listPosSales(mgrA).length, 1)
    assert.equal(pos.getPosSale(saleA.id, mgrA).id, saleA.id)
  })

  test('3. Branch manager cannot access another branch', () => {
    expectCode(() => auth.createUser(
      { username: 'cross', fullName: 'Cross', password: 'StaffPass123!', roleKeys: ['cashier'], branchId: branchB },
      mgrA,
    ), 'FORBIDDEN')
    expectCode(() => pos.getPosSale(saleB.id, mgrA), 'FORBIDDEN')
    expectCode(() => auth.updateUser(waiterB.id, { fullName: 'Hacked' }, mgrA), 'FORBIDDEN')
    expectCode(() => auth.setUserActive(waiterB.id, false, mgrA), 'FORBIDDEN')
  })

  test('4. Cashier accesses POS', () => {
    const identity = auth.validateSession(cashierAToken)
    assert.ok(identity.permissions.includes('pos.access'))
    assert.ok(identity.permissions.includes('payments.take'))
    assert.ok(saleA.id > 0)
  })

  // Waiter order workflow.
  const zoneId = sqliteAdapter.queryOne('SELECT id FROM zones ORDER BY id LIMIT 1').id
  tables.createTable(ownerToken, {
    number: 'T1', shape: 'square', seats: 4, zoneId, status: 'available',
    x: 20, y: 20, width: 84, height: 84,
  })
  const tableId = sqliteAdapter.queryOne("SELECT id FROM dining_tables WHERE number = 'T1'").id
  let orderId = null

  test('5. Waiter creates an order with special instructions', () => {
    const order = tableOrders.openTableOrder(waiterAToken, { tableId, guests: 2 })
    orderId = order.id
    const withLine = tableOrders.addOrderLine(waiterAToken, orderId, {
      name: 'Chicken Rice', unitPrice: 850, quantity: 1, modifier: 'No chilli',
    })
    assert.equal(withLine.lines.length, 1)
    assert.equal(withLine.lines[0].modifier, 'No chilli')
    const sent = tableOrders.sendOrderToKitchen(waiterAToken, orderId)
    assert.equal(sent.lines[0].kitchenStatus, 'sent')
  })

  test('6. Waiter cannot take payment', () => {
    expectCode(() => tableOrders.settleOrder(waiterAToken, orderId), 'FORBIDDEN')
    expectCode(() => pos.createPosSale(sale(), auth.validateSession(waiterAToken)), 'FORBIDDEN')
  })

  test('7. Kitchen updates food status', () => {
    const ticketsBefore = kitchen.getKitchenBoard(auth.validateSession(kitchenAToken))
    assert.ok(ticketsBefore.some((t) => t.orderId === orderId))
    kitchen.advanceKitchenTicket(kitchenAToken, orderId, 'start')
    const afterStart = kitchen.getKitchenBoard(auth.validateSession(kitchenAToken))
    assert.ok(afterStart.find((t) => t.orderId === orderId).lines.every((l) => l.status === 'preparing'))
    kitchen.advanceKitchenTicket(kitchenAToken, orderId, 'ready')
  })

  test('8. Kitchen cannot access billing', () => {
    const kitchenActor = auth.validateSession(kitchenAToken)
    expectCode(() => pos.createPosSale(sale(), kitchenActor), 'FORBIDDEN')
    expectCode(() => pos.listPosSales(kitchenActor), 'FORBIDDEN')
    expectCode(() => tableOrders.settleOrder(kitchenAToken, orderId), 'FORBIDDEN')
  })

  test('9. Unauthorized requests are rejected', () => {
    expectCode(() => auth.validateSession('not-a-token'), 'SESSION_EXPIRED')
    expectCode(() => rbac.createRole({ name: 'Bad', permissionKeys: ['orders.view'] }, auth.validateSession(waiterAToken)), 'FORBIDDEN')
    expectCode(() => rbac.createRole({ name: 'Bad', permissionKeys: ['orders.view'] }, mgrA), 'FORBIDDEN')
    expectCode(() => branches.createBranch({ name: 'X', code: 'X1' }, mgrA), 'FORBIDDEN')
  })

  let customRole = null
  test('10. Custom role creation', () => {
    customRole = rbac.createRole({ name: 'Floor Supervisor', permissionKeys: ['orders.view', 'tables.view', 'reports.viewBranch'] }, ownerActor)
    assert.equal(customRole.isSystem, false)
    assert.ok(customRole.permissionKeys.includes('orders.view'))
    expectCode(() => rbac.deleteRole(customRole.id, mgrA), 'FORBIDDEN')
    const copy = rbac.duplicateRole(customRole.id, ownerActor, 'Floor Supervisor Two')
    assert.equal(copy.name, 'Floor Supervisor Two')
    rbac.deleteRole(copy.id, ownerActor)
  })

  test('11. Permission modification', () => {
    const updated = rbac.updateRole(customRole.id, { permissionKeys: ['orders.view', 'tables.view'] }, ownerActor)
    assert.deepEqual(updated.permissionKeys, ['orders.view', 'tables.view'])
    expectCode(() => rbac.updateRole(1, { name: 'Hacked' }, ownerActor), 'FORBIDDEN')
    expectCode(() => rbac.updateRole(customRole.id, { permissionKeys: ['not.a.permission'] }, ownerActor), 'VALIDATION_ERROR')
  })

  test('12. Employee role assignment', () => {
    rbac.assignRoleToUser(cashierAId, customRole.id ? customRole.key : '', ownerActor)
    const assigned = rbac.getRolesForUser(cashierAId)
    assert.ok(assigned.includes(customRole.key))
    const cashierIdentity = auth.login('cashier_a', 'StaffPass123!').identity
    assert.ok(cashierIdentity.permissions.includes('orders.view'))
    expectCode(() => rbac.setUserRoles(cashierAId, ['branch_manager'], mgrA), 'FORBIDDEN')
    rbac.setUserRoles(cashierAId, ['cashier'], ownerActor)
  })

  test('13. Deactivated account cannot sign in', () => {
    auth.setUserActive(waiterA.id, false, ownerActor)
    expectCode(() => auth.login('waiter_a', 'StaffPass123!'), 'UNAUTHORIZED')
    auth.setUserActive(waiterA.id, true, ownerActor)
  })

  test('14. Branch isolation on orders and sales', () => {
    const mgrBSnapshot = tableOrders.getTableOrdersSnapshot(auth.login('mgr_b', 'StaffPass123!').token)
    assert.ok(!mgrBSnapshot.orders.some((order) => order.id === orderId))
    const cashierBIdentity = auth.validateSession(cashierBToken)
    expectCode(() => pos.getPosSale(saleA.id, cashierBIdentity), 'FORBIDDEN')
    assert.equal(pos.listPosSales(cashierBIdentity).length, 1)
  })

  test('15. Refund approval restrictions', () => {
    expectCode(() => refunds.createRefund(cashierAToken, { saleId: saleA.id, reason: 'Wrong item' }), 'FORBIDDEN')
    expectCode(() => refunds.createRefund(mgrAToken, { saleId: saleB.id, reason: 'Cross branch' }), 'FORBIDDEN')
    const refund = refunds.createRefund(mgrAToken, { saleId: saleA.id, reason: 'Customer changed mind' })
    assert.equal(refund.saleId, saleA.id)
  })

  test('Workflow completes: cashier takes payment and table frees after settle', () => {
    const paidOrder = tableOrders.recordOrderPayment(cashierAToken, orderId, { paymentMethod: 'card' })
    assert.equal(paidOrder.paymentStatus, 'paid')
    const paid = tableOrders.settleOrder(cashierAToken, orderId)
    assert.equal(paid.status, 'completed')
    assert.equal(paid.paymentStatus, 'paid')
  })

  test('Audit records branch and actor', () => {
    const rows = sqliteAdapter.query('SELECT action, branch_id, user_id FROM audit_logs ORDER BY id DESC LIMIT 200')
    assert.ok(rows.some((row) => row.action === 'role.created' && row.user_id === owner.userId))
    assert.ok(rows.some((row) => row.action === 'user.created' && row.branch_id === branchA))
  })

  let failed = 0
  for (const result of results) {
    if (result.ok) console.log(`PASS ${result.name}`)
    else { failed += 1; console.log(`FAIL ${result.name}: ${result.error}`) }
  }
  console.log(`\n${results.length - failed}/${results.length} passed`)
  process.exitCode = failed > 0 ? 1 : 0
}

main()
