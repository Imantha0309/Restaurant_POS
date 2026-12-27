const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const auth = require('../../dist-electron/services/auth-service.js')
const tablesService = require('../../dist-electron/services/tables-service.js')
const reservationsService = require('../../dist-electron/services/reservations-service.js')
const tableOrdersService = require('../../dist-electron/services/table-orders-service.js')
const kitchenService = require('../../dist-electron/services/kitchen-service.js')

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
  assert.equal(thrown.code, code, `Expected ${code}, received ${thrown.code}: ${thrown.message}`)
}

async function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_tables_tests', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const db = dbModule.openDatabase(path.join(root, 'tables.db'))
  dbModule.runMigrations(db)
  const seedCount = dbModule.runSeeds(db, { includeDemo: true })

  const owner = auth.setupOwner({
    username: 'tables_owner',
    fullName: 'Tables Owner',
    password: 'TablesOwnerPass123!',
  })
  const token = auth.login('tables_owner', 'TablesOwnerPass123!').token

  let createdTable = null
  let openedOrder = null
  let reservation = null

  await test('1. Migration and seed create persisted floor data', () => {
    assert.ok(seedCount >= 2, 'new tables seed was applied')
    const snapshot = tablesService.getTablesSnapshot(token)
    assert.equal(snapshot.zones.length, 7)
    assert.equal(snapshot.tables.length, 30)
    assert.equal(snapshot.reservations.length, 8)
    assert.equal(snapshot.orders.length, 15)
    assert.ok(snapshot.staff.length >= 1)
    assert.ok(Array.isArray(snapshot.waiterSections))
    assert.ok(snapshot.tables.every((table) => table.x >= 0 && table.y >= 0))
    assert.ok(snapshot.summary.total === snapshot.tables.length)
  })

  await test('2. Preview reads SQLite data without a session but hides customer details', () => {
    const preview = tablesService.getTablesPreview()
    assert.equal(preview.tables.length, 30)
    assert.ok(preview.tables.some((table) => table.status === 'occupied'))
    assert.ok(preview.tables.every((table) => table.notes === null))
    assert.ok(Array.isArray(preview.staff))
    assert.ok(preview.reservations.every((reservation) =>
      reservation.customerName === 'Guest' && reservation.customerPhone === null &&
      reservation.notes === null && reservation.specialRequests === null))
    assert.ok(preview.customers.every((customer) =>
      customer.name === 'Guest' && customer.phone === null && customer.email === null))
    assert.ok(preview.orders.every((order) =>
      order.customerName === null && order.note === null))
    assert.ok(preview.activities.every((activity) => activity.detail === null))
    assert.ok(tablesService.getTablesSnapshot(token).reservations.some((reservation) =>
      Boolean(reservation.customerPhone)), 'signed-in snapshot still carries real customer data')
  })

  await test('3. Add, edit and delete table validate business rules', () => {
    const mainZone = tablesService.getTablesSnapshot(token).zones.find((zone) => zone.key === 'main_dining')
    createdTable = tablesService.createTable(token, {
      number: 'T-99',
      shape: 'rectangle',
      seats: 6,
      zoneId: mainZone.id,
      status: 'available',
      x: 820,
      y: 90,
      width: 118,
      height: 72,
      waiterName: 'Test Waiter',
      notes: 'QA table',
    })
    assert.equal(createdTable.number, 'T-99')

    expectCode(() => tablesService.createTable(token, {
      number: 'T-99',
      shape: 'round',
      seats: 4,
      zoneId: mainZone.id,
      status: 'available',
      x: 900,
      y: 300,
      width: 84,
      height: 84,
      waiterName: null,
      notes: null,
    }), 'VALIDATION_ERROR')

    const edited = tablesService.updateTable(token, {
      ...createdTable,
      seats: 8,
      notes: 'Updated QA table',
    })
    assert.equal(edited.seats, 8)

    const deleted = tablesService.deleteTable(token, createdTable.id)
    assert.equal(deleted.deleted, true)
    expectCode(() => tablesService.deleteTable(token, createdTable.id), 'NOT_FOUND')
  })

  await test('4. Status transitions require a real order', () => {
    const snapshot = tablesService.getTablesSnapshot(token)
    const table = snapshot.tables.find((item) => item.number === 'T-02')
    expectCode(() => tablesService.setTableStatus(token, table.id, 'occupied'), 'VALIDATION_ERROR')

    openedOrder = tableOrdersService.openTableOrder(token, {
      tableId: table.id,
      customerId: null,
      reservationId: null,
      note: 'QA order',
    })
    assert.equal(openedOrder.status, 'new')
    let updated = tablesService.getTablesSnapshot(token).tables.find((item) => item.id === table.id)
    assert.equal(updated.status, 'occupied')
    expectCode(() => tablesService.setTableStatus(token, table.id, 'available'), 'VALIDATION_ERROR')

    const advanced = tableOrdersService.advanceOrderStatus(token, openedOrder.id, 'completed')
    assert.equal(advanced.status, 'completed')
    updated = tablesService.getTablesSnapshot(token).tables.find((item) => item.id === table.id)
    assert.equal(updated.status, 'cleaning')
    const cleaned = tablesService.setTableStatus(token, table.id, 'available')
    assert.equal(cleaned.status, 'available')
  })

  await test('5. Reservation creation, assignment and seating are persisted', () => {
    const snapshot = tablesService.getTablesSnapshot(token)
    const table = snapshot.tables.find((item) => item.number === 'T-06')
    reservation = reservationsService.createReservation(token, {
      customerName: 'QA Guest',
      phone: '0770000000',
      tableId: table.id,
      reservationAt: new Date(Date.now() + 3600000).toISOString(),
      guests: 3,
      notes: 'QA reservation',
    })
    assert.equal(reservation.status, 'upcoming')
    assert.equal(reservation.tableName, 'T-06')
    const oversized = {
      customerName: 'QA Guest', phone: '0770000000', tableId: null,
      reservationAt: new Date(Date.now() + 7200000).toISOString(), guests: 2, notes: null,
    }
    expectCode(() => reservationsService.createReservation(token, {
      ...oversized, customerName: 'N'.repeat(121),
    }), 'VALIDATION_ERROR')
    expectCode(() => reservationsService.createReservation(token, {
      ...oversized, phone: '0'.repeat(41),
    }), 'VALIDATION_ERROR')
    expectCode(() => reservationsService.createReservation(token, {
      ...oversized, notes: 'n'.repeat(1001),
    }), 'VALIDATION_ERROR')
    let updated = tablesService.getTablesSnapshot(token).tables.find((item) => item.id === table.id)
    assert.equal(updated.status, 'reserved')

    const seated = reservationsService.seatReservation(token, reservation.id)
    assert.equal(seated.status, 'seated')
    updated = tablesService.getTablesSnapshot(token).tables.find((item) => item.id === table.id)
    assert.equal(updated.status, 'occupied')
    assert.ok(tablesService.getTablesSnapshot(token).orders.some((order) => order.tableId === table.id && order.status === 'new'))
  })

  await test('6. Transfer moves the active order and resets the source table', () => {
    const snapshot = tablesService.getTablesSnapshot(token)
    const source = snapshot.tables.find((item) => item.number === 'T-14')
    const destination = snapshot.tables.find((item) => item.number === 'T-15')
    assert.equal(source.status, 'occupied')
    assert.equal(destination.status, 'available')

    tableOrdersService.transferTable(token, source.id, destination.id)
    const after = tablesService.getTablesSnapshot(token)
    assert.equal(after.tables.find((item) => item.id === source.id).status, 'cleaning')
    assert.equal(after.tables.find((item) => item.id === destination.id).status, 'occupied')
    const movedOrder = after.orders.find((order) => order.orderNo === 'LS-T105')
    assert.equal(movedOrder.tableId, destination.id)
    expectCode(() => tableOrdersService.transferTable(token, source.id, destination.id), 'VALIDATION_ERROR')
  })

  await test('7. Merge combines active orders into one billable order', () => {
    const snapshot = tablesService.getTablesSnapshot(token)
    const first = snapshot.tables.find((item) => item.number === 'T-17')
    const second = snapshot.tables.find((item) => item.number === 'T-21')
    const beforeLines = snapshot.orders
      .filter((order) => [first.id, second.id].includes(order.tableId))
      .reduce((sum, order) => sum + order.lines.length, 0)
    const merged = tableOrdersService.mergeTables(token, first.id, [second.id])
    assert.equal(merged.orderType, 'dine_in')
    assert.equal(merged.lines.length, beforeLines)
    const after = tablesService.getTablesSnapshot(token)
    assert.ok(after.merges.some((merge) => merge.orderId === merged.id && merge.tableIds.length === 2))
    assert.equal(after.orders.filter((order) => order.id === merged.id).length, 1)
    expectCode(() => tableOrdersService.mergeTables(token, first.id, [second.id]), 'VALIDATION_ERROR')
  })

  await test('8. Split bill allocates quantities without duplicating totals', () => {
    const snapshot = tablesService.getTablesSnapshot(token)
    const order = snapshot.orders.find((item) => item.orderNo === 'LS-T101')
    const firstLine = order.lines[0]
    const secondLine = order.lines[1]
    const splits = tableOrdersService.splitBill(token, order.id, [
      {
        customerLabel: 'Guest A',
        lines: [
          { lineId: firstLine.id, quantity: 1 },
          { lineId: secondLine.id, quantity: 1 },
        ],
      },
      {
        customerLabel: 'Guest B',
        lines: [{ lineId: secondLine.id, quantity: 1 }],
      },
    ])
    assert.equal(splits.length, 2)
    assert.ok(splits[0].amount > splits[1].amount)
    const after = tablesService.getTablesSnapshot(token)
    assert.equal(after.orders.find((item) => item.id === order.id).isSplit, true)
    expectCode(() => tableOrdersService.splitBill(token, order.id, splits), 'VALIDATION_ERROR')
  })

  await test('9. Layout positions persist and overlaps are rejected', () => {
    const snapshot = tablesService.getTablesSnapshot(token)
    const positions = snapshot.tables.map((table) => ({
      id: table.id,
      x: table.x + 3,
      y: table.y + 3,
      width: table.width,
      height: table.height,
    }))
    const saved = tablesService.saveTableLayout(token, positions)
    assert.equal(saved.length, 30)
    const after = tablesService.getTablesSnapshot(token)
    assert.equal(after.tables.find((item) => item.id === positions[0].id).x, positions[0].x)

    const first = snapshot.tables.find((item) => item.number === 'T-02')
    const second = snapshot.tables.find((item) => item.number === 'T-05')
    expectCode(() => tablesService.saveTableLayout(token, [
      { id: first.id, x: 100, y: 100, width: 84, height: 84 },
      { id: second.id, x: 120, y: 110, width: 84, height: 84 },
    ]), 'VALIDATION_ERROR')
  })

  await test('10. Activity history and audit trail record changes', () => {
    const snapshot = tablesService.getTablesSnapshot(token)
    assert.ok(snapshot.activities.length >= 15)
    assert.ok(snapshot.activities.every((activity) => typeof actionLabel(activity.action) === 'string'))
    const auditRows = db.prepare('SELECT COUNT(*) AS count FROM audit_logs WHERE module = ?').get('tables')
    assert.ok(auditRows.count >= 10)
  })

  await test('11. SRS Phase A: zones, waiter assignment, guests, bill print, unmerge', () => {
    const snapshot = tablesService.getTablesSnapshot(token)
    const indoor = snapshot.zones.find((zone) => zone.key === 'indoor')
    assert.ok(indoor, 'indoor zone seeded')

    const createdZone = tablesService.createZone(token, {
      name: 'QA Patio',
      description: 'QA area',
      sortOrder: 99,
    })
    assert.equal(createdZone.name, 'QA Patio')
    const renamedZone = tablesService.updateZone(token, { ...createdZone, name: 'QA Patio 2' })
    assert.equal(renamedZone.name, 'QA Patio 2')
    const deletedZone = tablesService.deleteZone(token, createdZone.id)
    assert.equal(deletedZone.deleted, true)

    const staffUser = snapshot.staff[0]
    assert.ok(staffUser, 'staff user exists for waiter assignment')
    const table = snapshot.tables.find((item) => item.number === 'T-25')
    const assigned = tablesService.assignTableWaiter(token, table.id, staffUser.id)
    assert.equal(assigned.waiterUserId, staffUser.id)
    assert.equal(assigned.waiterName, staffUser.fullName)
    tablesService.assignZoneWaiter(token, indoor.id, staffUser.id)
    const withSection = tablesService.getTablesSnapshot(token)
    assert.ok(withSection.waiterSections.some((section) => section.zoneId === indoor.id && section.userId === staffUser.id))

    const guestTable = withSection.tables.find((item) => item.number === 'T-02')
    if (guestTable.status === 'available') {
      tableOrdersService.openTableOrder(token, { tableId: guestTable.id, customerId: null, reservationId: null, guests: 2, note: 'guest test' })
    }
    const guestSet = tablesService.setTableGuests(token, guestTable.id, 2)
    assert.equal(guestSet.guests, 2)

    // Bill print marks billPrintedAt and service state can derive bill_printed.
    const billOrder = tablesService
      .getTablesSnapshot(token)
      .orders.find(
        (order) =>
          order.lines.length > 0 &&
          order.tableId !== null &&
          ['new', 'preparing', 'ready', 'served'].includes(order.status),
      )
    assert.ok(billOrder, 'an active order with lines exists')
    const printed = tableOrdersService.printOrderBill(token, billOrder.id)
    assert.ok(printed.billPrintedAt)

    // Unmerge restores original orders for the active merge created earlier.
    const mergeRow = tablesService
      .getTablesSnapshot(token)
      .merges.find((item) => item.status === 'active')
    assert.ok(mergeRow, 'an active merge exists from the merge test')
    const unmerged = tableOrdersService.unmergeTables(token, mergeRow.id)
    assert.equal(unmerged.unmerged, true)
    assert.ok(unmerged.tableIds.length >= 2)
    const afterUnmerge = tablesService.getTablesSnapshot(token)
    assert.ok(afterUnmerge.merges.find((item) => item.id === mergeRow.id && item.status === 'closed'))
  })

  await test('12. Permissions and disabled features block writes', () => {
    const cashier = auth.createUser({
      username: 'tables_cashier',
      fullName: 'Tables Cashier',
      password: 'TablesCashier123!',
      roleKeys: ['cashier'],
    }, owner)
    const cashierToken = auth.login('tables_cashier', 'TablesCashier123!').token
    assert.equal(cashier.username, 'tables_cashier')
    expectCode(() => tablesService.getTablesSnapshot(cashierToken), 'FORBIDDEN')
    expectCode(() => reservationsService.listReservations(cashierToken), 'FORBIDDEN')

    db.prepare("UPDATE feature_definitions SET enabled = 0 WHERE key = 'tables'").run()
    expectCode(() => tablesService.getTablesSnapshot(token), 'FEATURE_DISABLED')
    expectCode(() => reservationsService.listReservations(token), 'FEATURE_DISABLED')
    db.prepare("UPDATE feature_definitions SET enabled = 1 WHERE key = 'tables'").run()
  })

  await test('13. Snapshot stays bounded as history grows; customer totals stay exact', () => {
    const { id: tableId } = db.prepare("SELECT id FROM dining_tables WHERE is_active = 1 AND status = 'available' LIMIT 1").get()
    const { id: customerId } = db.prepare('SELECT id FROM customers LIMIT 1').get()
    const insert = db.prepare(`INSERT INTO table_orders (order_no, table_id, customer_id, order_type, status, payment_status, created_at)
      VALUES (?, ?, ?, (SELECT order_type FROM table_orders LIMIT 1), 'completed', 'paid', datetime('now', ?))`)
    for (let i = 0; i < 50; i += 1) insert.run(`HIST-${i}`, tableId, customerId, `-${100 + i} days`)

    const snapshot = tablesService.getTablesSnapshot(token)
    const finished = snapshot.orders.filter((order) => order.orderNo.startsWith('HIST-'))
    assert.ok(finished.length <= 6, `expected at most 6 old orders, received ${finished.length}`)
    const { total } = db.prepare('SELECT COUNT(*) AS total FROM table_orders WHERE customer_id = ?').get(customerId)
    assert.equal(snapshot.customers.find((c) => c.id === customerId).orderCount, total)

    const oldest = db.prepare("SELECT id FROM table_orders WHERE order_no = 'HIST-49'").get()
    assert.equal(tableOrdersService.reopenOrder(token, oldest.id).id, oldest.id, 'old orders can still be looked up')
  })

  await test('13b. Dashboard counts match the snapshot; open reservations are all kept', () => {
    const snapshot = tablesService.getTablesSnapshot(token)
    const { total, available, occupied, reserved, cleaning } = snapshot.summary
    const sharedService = require('../../dist-electron/services/tables-shared.js')
    assert.deepEqual({ ...sharedService.readTableCounts() }, { total, available, occupied, reserved, cleaning })
    const open = sqliteAdapter.queryOne("SELECT COUNT(*) AS n FROM reservations WHERE status IN ('upcoming','seated')").n
    assert.equal(snapshot.reservations.filter((r) => r.status === 'upcoming' || r.status === 'seated').length, open)
  })

  await test('14. Snapshot queries use indexed lookups, not full scans', () => {
    const shared = require('../../dist-electron/services/tables-shared.js')
    const plan = (sql, params) =>
      db
        .prepare(`EXPLAIN QUERY PLAN ${sql}`)
        .all(...params)
        .map((row) => row.detail)
        .join('\n')

    const orderPlan = plan(shared.SNAPSHOT_ORDER_IDS_SQL, [6, 6])
    assert.ok(!/SCAN table_orders/i.test(orderPlan), `orders are scanned:\n${orderPlan}`)
    assert.match(orderPlan, /idx_table_orders_table_recent/, orderPlan)
    assert.match(orderPlan, /idx_table_orders_customer/, orderPlan)

    const activityPlan = plan(shared.SNAPSHOT_ACTIVITY_SQL, [30])
    assert.ok(!/SCAN table_activity/i.test(activityPlan), `activity is scanned:\n${activityPlan}`)
    assert.match(activityPlan, /idx_table_activity_recent/, activityPlan)

    const reservationPlan = plan(shared.RESERVATION_RECORD_SQL, [1])
    assert.match(reservationPlan, /SEARCH r USING INTEGER PRIMARY KEY/i, reservationPlan)

    const indexes = new Set(
      db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map((row) => row.name),
    )
    for (const name of [
      'idx_table_orders_table_recent',
      'idx_table_orders_customer',
      'idx_table_orders_open',
      'idx_table_activity_recent',
    ]) {
      assert.ok(indexes.has(name), `${name} must exist`)
    }
    for (const name of ['idx_table_activity_table', 'idx_barcodes_sale', 'idx_split_lines_split', 'idx_waiter_sections_zone']) {
      assert.ok(!indexes.has(name), `${name} repeats a UNIQUE column and must be dropped`)
    }
  })

  await test('15. New table orders carry the branch prefix and consume one number each', () => {
    const available = db
      .prepare("SELECT id FROM dining_tables WHERE is_active = 1 AND status = 'available' ORDER BY id LIMIT 2")
      .all()
    assert.equal(available.length, 2, 'two free tables are needed for this check')

    const first = tableOrdersService.openTableOrder(token, {
      tableId: available[0].id,
      customerId: null,
      reservationId: null,
      note: 'number test',
    })
    const second = tableOrdersService.openTableOrder(token, {
      tableId: available[1].id,
      customerId: null,
      reservationId: null,
      note: 'number test',
    })

    assert.match(first.orderNo, /^BR1-TERM-01-\d{6}$/)
    assert.match(second.orderNo, /^BR1-TERM-01-\d{6}$/)
    assert.equal(
      Number(second.orderNo.slice(-6)),
      Number(first.orderNo.slice(-6)) + 1,
      'the counter must advance by one, not reuse a number',
    )
  })


  await test('16. Split bill supports equal and custom amount modes', () => {
    const snapshot = tablesService.getTablesSnapshot(token)
    const available = snapshot.tables.find((t) => t.status === 'available')
    assert.ok(available, 'need an available table')
    const order = tableOrdersService.openTableOrder(token, {
      tableId: available.id,
      customerId: null,
      reservationId: null,
      guests: 2,
      note: 'split mode test',
    })
    tableOrdersService.addOrderLine(token, order.id, { name: 'Tea', unitPrice: 100, quantity: 1, modifier: null })
    tableOrdersService.addOrderLine(token, order.id, { name: 'Cake', unitPrice: 50, quantity: 1, modifier: null })
    // total 150.00
    // equal split into 2
    const eq = tableOrdersService.splitBill(token, order.id, { mode: 'equal', count: 2, labels: ['A', 'B'] })
    assert.equal(eq.length, 2)
    const eqSum = Math.round(eq.reduce((n, s) => n + s.amount, 0) * 100) / 100
    assert.equal(eqSum, 150)
    assert.equal(eq[0].amount, 75)
    assert.equal(eq[1].amount, 75)

    // create another order for custom split
    const available2 = tablesService.getTablesSnapshot(token).tables.find((t) => t.status === 'available')
    assert.ok(available2, 'need another available table')
    const order2 = tableOrdersService.openTableOrder(token, {
      tableId: available2.id,
      customerId: null,
      reservationId: null,
      guests: 2,
      note: 'custom split test',
    })
    tableOrdersService.addOrderLine(token, order2.id, { name: 'Rice', unitPrice: 100, quantity: 1, modifier: null })
    // total 100
    const custom = tableOrdersService.splitBill(token, order2.id, {
      mode: 'custom',
      splits: [
        { customerLabel: 'One', amount: 60 },
        { customerLabel: 'Two', amount: 40 },
      ],
    })
    assert.equal(custom.length, 2)
    assert.equal(custom[0].amount, 60)
    assert.equal(custom[1].amount, 40)
    expectCode(() => tableOrdersService.splitBill(token, order2.id, { mode: 'equal', count: 2 }), 'VALIDATION_ERROR')

    // bad custom total
    const available3 = tablesService.getTablesSnapshot(token).tables.find((t) => t.status === 'available')
    const order3 = tableOrdersService.openTableOrder(token, { tableId: available3.id, customerId: null, reservationId: null, guests: 1, note: null })
    tableOrdersService.addOrderLine(token, order3.id, { name: 'Soda', unitPrice: 100, quantity: 1, modifier: null })
    expectCode(() => tableOrdersService.splitBill(token, order3.id, { mode: 'custom', splits: [{ customerLabel: 'A', amount: 30 }, { customerLabel: 'B', amount: 30 }] }), 'VALIDATION_ERROR')
  })
  await test('17. Kitchen line status: send new items only, serve, cancel', () => {
    const available = tablesService
      .getTablesSnapshot(token)
      .tables.find((table) => table.status === 'available')
    assert.ok(available, 'need an available table')
    const order = tableOrdersService.openTableOrder(token, {
      tableId: available.id,
      customerId: null,
      reservationId: null,
      guests: 2,
      note: 'kitchen status test',
    })
    tableOrdersService.addOrderLine(token, order.id, { name: 'Kottu', unitPrice: 200, quantity: 1, modifier: null })
    tableOrdersService.addOrderLine(token, order.id, { name: 'Juice', unitPrice: 100, quantity: 1, modifier: null })

    let updated = tableOrdersService.sendOrderToKitchen(token, order.id)
    assert.equal(
      updated.lines.every((line) => line.kitchenStatus === 'sent'),
      true,
      'all new lines are sent',
    )
    expectCode(() => tableOrdersService.sendOrderToKitchen(token, order.id), 'VALIDATION_ERROR')

    tableOrdersService.addOrderLine(token, order.id, { name: 'Cake', unitPrice: 50, quantity: 1, modifier: null })
    updated = tableOrdersService.sendOrderToKitchen(token, order.id)
    assert.equal(
      updated.lines.filter((line) => line.kitchenStatus === 'sent').length,
      3,
      'a second send marks only the new line',
    )

    const line = updated.lines[0]
    expectCode(
      () => tableOrdersService.updateOrderLine(token, order.id, line.id, { quantity: 2 }),
      'VALIDATION_ERROR',
    )

    updated = tableOrdersService.setOrderLineKitchenStatus(token, order.id, line.id, 'preparing')
    assert.equal(updated.status, 'preparing', 'the order follows the kitchen')
    updated = tableOrdersService.setOrderLineKitchenStatus(token, order.id, line.id, 'ready')
    for (const other of updated.lines.filter((item) => item.kitchenStatus === 'sent')) {
      updated = tableOrdersService.setOrderLineKitchenStatus(token, order.id, other.id, 'ready')
    }
    assert.equal(updated.status, 'ready', 'the order is ready when every line is ready')

    auth.createUser(
      {
        username: 'tables_waiter',
        fullName: 'Tables Waiter',
        password: 'WaiterPass123!',
        roleKeys: ['waiter'],
      },
      auth.validateSession(token),
    )
    const waiterToken = auth.login('tables_waiter', 'WaiterPass123!').token
    updated = tableOrdersService.setOrderLineKitchenStatus(waiterToken, order.id, line.id, 'served')
    assert.equal(
      updated.lines.find((item) => item.id === line.id).kitchenStatus,
      'served',
      'the waiter marks food served',
    )
    expectCode(
      () => tableOrdersService.cancelOrderLine(waiterToken, order.id, line.id, 'Wrong dish'),
      'FORBIDDEN',
    )

    updated = tableOrdersService.cancelOrderLine(token, order.id, line.id, 'Wrong dish')
    const cancelled = updated.lines.find((item) => item.id === line.id)
    assert.equal(cancelled.kitchenStatus, 'cancelled')
    assert.equal(cancelled.cancelReason, 'Wrong dish')
  })

  await test('18. Kitchen board shows sent lines and moves a ticket together', () => {
    const actor = auth.validateSession(token)
    const available = tablesService
      .getTablesSnapshot(token)
      .tables.find((table) => table.status === 'available')
    assert.ok(available, 'need an available table')
    const order = tableOrdersService.openTableOrder(token, {
      tableId: available.id,
      customerId: null,
      reservationId: null,
      guests: 2,
      note: 'allergy: peanuts',
    })
    tableOrdersService.addOrderLine(token, order.id, { name: 'Fried Rice', unitPrice: 300, quantity: 2, modifier: 'No egg' })
    tableOrdersService.addOrderLine(token, order.id, { name: 'Iced Tea', unitPrice: 120, quantity: 1, modifier: null })

    assert.equal(
      kitchenService.getKitchenBoard(actor).some((ticket) => ticket.orderId === order.id),
      false,
      'an unsent order is not on the board',
    )

    tableOrdersService.sendOrderToKitchen(token, order.id)
    let ticket = kitchenService.getKitchenBoard(actor).find((item) => item.orderId === order.id)
    assert.ok(ticket, 'the sent order appears')
    assert.equal(ticket.lines.length, 2)
    assert.equal(ticket.note, 'allergy: peanuts')
    assert.equal(ticket.tableName, available.number)

    kitchenService.advanceKitchenTicket(token, order.id, 'start')
    ticket = kitchenService.getKitchenBoard(actor).find((item) => item.orderId === order.id)
    assert.equal(ticket.lines.every((line) => line.status === 'preparing'), true)

    kitchenService.advanceKitchenTicket(token, order.id, 'ready')
    ticket = kitchenService.getKitchenBoard(actor).find((item) => item.orderId === order.id)
    assert.equal(ticket.lines.every((line) => line.status === 'ready'), true)

    kitchenService.advanceKitchenTicket(token, order.id, 'undo')
    ticket = kitchenService.getKitchenBoard(actor).find((item) => item.orderId === order.id)
    assert.equal(ticket.lines.every((line) => line.status === 'preparing'), true, 'undo steps back')

    expectCode(() => kitchenService.advanceKitchenTicket(token, order.id, 'bogus'), 'VALIDATION_ERROR')
  })

  await test('19. A POS kitchen ticket is served and closed from the KDS', () => {
    const actor = auth.validateSession(token)
    const created = tableOrdersService.sendPosOrderToKitchen(token, {
      orderType: 'takeaway',
      lines: [
        { name: 'Fried Rice', unitPrice: 300, quantity: 2, station: 'kitchen' },
        { name: 'Iced Tea', unitPrice: 120, quantity: 1, station: 'bar' },
      ],
    })
    assert.equal(created.isKitchenTicket, true)
    assert.equal(created.tableId, null)
    assert.equal(
      created.lines.every((line) => line.kitchenStatus === 'sent'),
      true,
      'ticket lines arrive already sent',
    )

    const board = kitchenService.getKitchenBoard(actor).find((ticket) => ticket.orderId === created.id)
    assert.ok(board, 'the POS ticket appears on the kitchen board')
    assert.equal(board.lines.length, 2)

    kitchenService.advanceKitchenTicket(token, created.id, 'start')
    kitchenService.advanceKitchenTicket(token, created.id, 'ready')
    kitchenService.advanceKitchenTicket(token, created.id, 'served')
    assert.equal(
      sqliteAdapter.queryOne('SELECT status FROM table_orders WHERE id = ?', [created.id]).status,
      'completed',
      'a POS kitchen ticket is closed when served',
    )
    assert.equal(
      kitchenService.getKitchenBoard(actor).find((ticket) => ticket.orderId === created.id),
      undefined,
      'it leaves the board',
    )
  })

  dbModule.closeDatabase()

  const failed = results.filter((result) => !result.ok)
  for (const result of results) {
    const status = result.ok ? 'PASS' : 'FAIL'
    console.log(`${status} ${result.name}${result.ok ? '' : ` — ${result.error}`}`)
  }
  console.log(`${results.length - failed.length}/${results.length} tables service checks passed`)
  if (failed.length > 0) process.exitCode = 1
}

function actionLabel(action) {
  return action.replace(/_/g, ' ')
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
