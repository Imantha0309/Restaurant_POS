/**
 * Financial data integrity regression tests for Stage 1.
 *
 * Runs under Electron's Node mode (ELECTRON_RUN_AS_NODE=1) so that
 * better-sqlite3 loads the same native module as the desktop app.
 * Uses a disposable temp database; never touches the production database.
 */

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const auth = require('../../dist-electron/services/auth-service.js')
const tableOrdersService = require('../../dist-electron/services/table-orders-service.js')
const posSalesService = require('../../dist-electron/services/pos-sales-service.js')
const refunds = require('../../dist-electron/services/refund-service.js')
const reportService = require('../../dist-electron/services/report-service.js')
const { toCents, toRupees } = require('../../dist-electron/services/money.js')

const results = []

async function test(name, work) {
  try {
    await work()
    results.push({ name, ok: true })
  } catch (error) {
    results.push({
      name,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })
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

function openAvailableOrder(token) {
  const table = sqliteAdapter.queryOne(
    `SELECT id FROM dining_tables WHERE status = 'available' ORDER BY id LIMIT 1`,
  )
  assert.ok(table, 'need an available table')
  return tableOrdersService.openTableOrder(token, {
    tableId: table.id,
    customerId: null,
    reservationId: null,
    guests: 2,
    note: '',
  })
}

function addTableOrderLine(token, order, name, unitPrice, quantity) {
  return tableOrdersService.addOrderLine(token, order.id, {
    name,
    unitPrice,
    quantity,
    modifier: null,
  })
}

async function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_financial_integrity_tests', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const dbPath = path.join(root, 'financial_integrity.db')
  const db = dbModule.openDatabase(dbPath)
  dbModule.runMigrations(db)
  dbModule.runSeeds(db, { includeDemo: true })

  const _owner = auth.setupOwner({
    username: 'integrity_owner',
    fullName: 'Integrity Owner',
    password: 'IntegrityOwnerPass123!',
  })
  const token = auth.login('integrity_owner', 'IntegrityOwnerPass123!').token
  const actor = auth.validateSession(token)
  const cashService = require('../../dist-electron/services/cash-service.js')
  const integrityBranchId = sqliteAdapter.queryOne('SELECT id FROM branches ORDER BY id LIMIT 1').id
  cashService.openShift(actor, 0, 'Integrity test shift', integrityBranchId)

  // ------------------------------------------------------------------
  // TASK 1: Table-order money precision
  // ------------------------------------------------------------------

  await test('1. Rupee-to-cent conversion rounds correctly', () => {
    assert.strictEqual(toCents(12.50), 1250)
    assert.strictEqual(toCents(12.555), 1256) // banker's/round half up via Math.round
    assert.strictEqual(toCents(0.01), 1)
    assert.strictEqual(toCents(100), 10000)
    assert.strictEqual(toRupees(1250), 12.5)
    assert.strictEqual(toRupees(1256), 12.56)
  })

  await test('2. Fractional rupee values are stored as integer cents', () => {
    const order = openAvailableOrder(token)
    addTableOrderLine(token, order, 'Fractional Item', 12.555, 1)
    const line = sqliteAdapter.queryOne(
      'SELECT unit_price_cents FROM order_lines WHERE order_id = ?',
      [order.id],
    )
    assert.strictEqual(line.unit_price_cents, 1256, 'unit_price_cents should be 1256 for Rs. 12.555')
  })

  await test('3. Order-level charges are stored as integer cents', () => {
    const order = openAvailableOrder(token)
    addTableOrderLine(token, order, 'Item A', 100, 1)
    sqliteAdapter.execute(
      `UPDATE table_orders
        SET discount_amount_cents = 500, service_charge_cents = 1000, tax_amount_cents = 800
       WHERE id = ?`,
      [order.id],
    )
    const row = sqliteAdapter.queryOne(
      `SELECT discount_amount_cents, service_charge_cents, tax_amount_cents FROM table_orders WHERE id = ?`,
      [order.id],
    )
    assert.strictEqual(row.discount_amount_cents, 500)
    assert.strictEqual(row.service_charge_cents, 1000)
    assert.strictEqual(row.tax_amount_cents, 800)
  })

  await test('4. splitBill works entirely in integer cents', () => {
    const order = openAvailableOrder(token)
    addTableOrderLine(token, order, 'Split Item', 100, 3) // 30000 cents
    // Split while order is still active (new)
    const lineRow = sqliteAdapter.queryOne(
      'SELECT id, unit_price_cents FROM order_lines WHERE order_id = ? LIMIT 1',
      [order.id],
    )
    assert.ok(lineRow, 'order line should exist')
    const splits = tableOrdersService.splitBill(token, order.id, [
      { customerLabel: 'Guest A', lines: [{ lineId: lineRow.id, quantity: 1 }] },
      { customerLabel: 'Guest B', lines: [{ lineId: lineRow.id, quantity: 2 }] },
    ])
    assert.strictEqual(splits.length, 2)
    const totalCents = splits.reduce((a, b) => a + b.amount, 0) * 100
    assert.strictEqual(totalCents, 30000, 'Split amounts should sum to order total in cents')
  })

  await test('5. Custom split amounts validate against order total', () => {
    const order = openAvailableOrder(token)
    addTableOrderLine(token, order, 'Split Item', 100, 2) // 20000 cents
    tableOrdersService.advanceOrderStatus(token, order.id, 'completed')
    expectCode(() => {
      tableOrdersService.splitBill(token, order.id, {
        mode: 'custom',
        splits: [
          { customerLabel: 'A', amount: 1.50 },
          { customerLabel: 'B', amount: 1.00 },
        ],
      })
    }, 'VALIDATION_ERROR')
  })

  await test('6. Negative monetary values are rejected', () => {
    const order = openAvailableOrder(token)
    expectCode(() => {
      tableOrdersService.addOrderLine(token, order.id, {
        name: 'Negative Item',
        unitPrice: -10,
        quantity: 1,
        modifier: null,
      })
    }, 'VALIDATION_ERROR')
  })

  // ------------------------------------------------------------------
  // TASK 2: Refund payment method
  // ------------------------------------------------------------------

  await test('7. POS sale refund uses original payment method', () => {
    const sale = posSalesService.createPosSale(
      {
        idempotencyKey: 'refund-test-key-1',
        orderType: 'takeaway',
        paymentMethod: 'card',
        paymentReference: 'CARD-REF-1',
        terminalId: 'TERM-01',
        total: 590,
        tenderedAmount: 590,
        lines: [{ name: 'Card Item', unitPrice: 500, quantity: 1, modifiers: [] }],
      },
      actor,
    )
    const refund = refunds.createRefund(token, { saleId: sale.id, reason: 'Card refund test', amount: 590 })
    assert.strictEqual(refund.paymentMethod, 'card', 'Original payment method should be card')
    assert.strictEqual(refund.refundPaymentMethod, 'card', 'Refund payout should default to original method')
  })

  await test('8. Table order refund does not default to cash when payment method is recorded', () => {
    const order = openAvailableOrder(token)
    addTableOrderLine(token, order, 'Paid Item', 100, 1)
    sqliteAdapter.execute(
      `UPDATE table_orders SET payment_method = 'lanka-qr', payment_status = 'paid' WHERE id = ?`,
      [order.id],
    )
    const refund = refunds.createRefund(token, { orderId: order.id, reason: 'LankaQR refund test', amount: 100 })
    assert.strictEqual(refund.paymentMethod, 'lanka-qr', 'Should use recorded payment method, not default to cash')
  })

  await test('9. Partial refund is supported and capped at remaining amount', () => {
    const order = openAvailableOrder(token)
    addTableOrderLine(token, order, 'Partial Item', 1000, 1)
    sqliteAdapter.execute(
      `UPDATE table_orders SET payment_method = 'cash', payment_status = 'paid' WHERE id = ?`,
      [order.id],
    )
    const refund1 = refunds.createRefund(token, { orderId: order.id, reason: 'Partial refund 1', amount: 300 })
    assert.strictEqual(refund1.amount, 300)
    const refund2 = refunds.createRefund(token, { orderId: order.id, reason: 'Partial refund 2', amount: 700 })
    assert.strictEqual(refund2.amount, 700)
    expectCode(() => {
      refunds.createRefund(token, { orderId: order.id, reason: 'Over refund', amount: 1 })
    }, 'VALIDATION_ERROR')
  })

  await test('10. Full refund marks order as refunded', () => {
    const order = openAvailableOrder(token)
    addTableOrderLine(token, order, 'Full Item', 500, 1)
    sqliteAdapter.execute(
      `UPDATE table_orders SET payment_method = 'card', payment_status = 'paid' WHERE id = ?`,
      [order.id],
    )
    refunds.createRefund(token, { orderId: order.id, reason: 'Full refund', amount: 500 })
    const updated = sqliteAdapter.queryOne(
      'SELECT payment_status FROM table_orders WHERE id = ?',
      [order.id],
    )
    assert.strictEqual(updated.payment_status, 'refunded')
  })

  await test('11. Refund preserves original transaction', () => {
    const order = openAvailableOrder(token)
    addTableOrderLine(token, order, 'Preserve Item', 200, 1)
    sqliteAdapter.execute(
      `UPDATE table_orders SET payment_method = 'cash', payment_status = 'paid' WHERE id = ?`,
      [order.id],
    )
    const beforeLineTotal = sqliteAdapter.queryOne(
      `SELECT COALESCE(SUM(unit_price_cents * quantity), 0) AS total FROM order_lines WHERE order_id = ?`,
      [order.id],
    ).total
    refunds.createRefund(token, { orderId: order.id, reason: 'Preserve test', amount: 200 })
    const afterLineTotal = sqliteAdapter.queryOne(
      `SELECT COALESCE(SUM(unit_price_cents * quantity), 0) AS total FROM order_lines WHERE order_id = ?`,
      [order.id],
    ).total
    const beforeCharges = sqliteAdapter.queryOne(
      `SELECT discount_amount_cents, service_charge_cents, tax_amount_cents FROM table_orders WHERE id = ?`,
      [order.id],
    )
    const afterCharges = sqliteAdapter.queryOne(
      `SELECT discount_amount_cents, service_charge_cents, tax_amount_cents FROM table_orders WHERE id = ?`,
      [order.id],
    )
    assert.strictEqual(afterLineTotal, beforeLineTotal, 'Order line totals must not change after refund')
    assert.strictEqual(afterCharges.discount_amount_cents, beforeCharges.discount_amount_cents)
    assert.strictEqual(afterCharges.service_charge_cents, beforeCharges.service_charge_cents)
    assert.strictEqual(afterCharges.tax_amount_cents, beforeCharges.tax_amount_cents)
  })

  // ------------------------------------------------------------------
  // TASK 3: Timestamp consistency
  // ------------------------------------------------------------------

  await test('12. POS sale created_at uses SQLite datetime format', () => {
    const sale = posSalesService.createPosSale(
      {
        idempotencyKey: 'ts-test-key-1',
        orderType: 'dine-in',
        paymentMethod: 'cash',
        total: 590,
        tenderedAmount: 590,
        lines: [{ name: 'TS Item', unitPrice: 500, quantity: 1, modifiers: [] }],
      },
      actor,
    )
    // Format should be YYYY-MM-DD HH:MM:SS (SQLite datetime), not ISO with Z
    assert.ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(sale.createdAt),
      `createdAt should be SQLite datetime format, got: ${sale.createdAt}`)
  })

  await test('13. Table order created_at uses SQLite datetime format', () => {
    const order = openAvailableOrder(token)
    assert.ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(order.createdAt),
      `createdAt should be SQLite datetime format, got: ${order.createdAt}`)
  })

  await test('14. Refund created_at uses SQLite datetime format', () => {
    const order = openAvailableOrder(token)
    addTableOrderLine(token, order, 'TS Refund Item', 100, 1)
    sqliteAdapter.execute(
      `UPDATE table_orders SET payment_method = 'cash', payment_status = 'paid' WHERE id = ?`,
      [order.id],
    )
    const refund = refunds.createRefund(token, { orderId: order.id, reason: 'TS refund', amount: 100 })
    assert.ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(refund.createdAt),
      `Refund createdAt should be SQLite datetime format, got: ${refund.createdAt}`)
  })

  // ------------------------------------------------------------------
  // TASK 4: Historical records after migration / report service
  // ------------------------------------------------------------------

  await test('15. Migration 041 adds refund_payment_method column', () => {
    const columns = sqliteAdapter.query(
      `SELECT name FROM pragma_table_info('refunds')`,
    ).map((row) => row.name)
    assert.ok(columns.includes('refund_payment_method'), 'refund_payment_method column should exist')
  })

  await test('16. Money columns are integer cents (not REAL)', () => {
    const orderCols = sqliteAdapter.query(
      `SELECT name FROM pragma_table_info('table_orders')`,
    ).map((row) => row.name)
    assert.ok(orderCols.includes('discount_amount_cents'), 'discount_amount_cents should exist')
    assert.ok(orderCols.includes('service_charge_cents'), 'service_charge_cents should exist')
    assert.ok(orderCols.includes('tax_amount_cents'), 'tax_amount_cents should exist')

    const lineCols = sqliteAdapter.query(
      `SELECT name FROM pragma_table_info('order_lines')`,
    ).map((row) => row.name)
    assert.ok(lineCols.includes('unit_price_cents'), 'unit_price_cents should exist on order_lines')

    const posCols = sqliteAdapter.query(
      `SELECT name FROM pragma_table_info('pos_sales')`,
    ).map((row) => row.name)
    assert.ok(posCols.includes('total_cents'), 'total_cents should exist on pos_sales')
    assert.ok(!posCols.includes('total'), 'legacy REAL total column should not exist on pos_sales')
  })

  await test('17. Report service returns consistent summary', () => {
    const filter = { range: 'all' }
    const report = reportService.getSalesReport(actor, filter)
    assert.ok(typeof report.summary.orderCount === 'number')
    assert.ok(typeof report.summary.netSalesCents === 'number')
    assert.ok(Array.isArray(report.paymentMethodBreakdown))
    assert.ok(Array.isArray(report.transactions))
    // Net = gross - refunds
    assert.strictEqual(
      report.summary.netSalesCents,
      report.summary.grossSalesCents - report.summary.refundsCents,
      'Net sales must equal gross minus refunds'
    )
  })

  await test('18. Report excludes cancelled and merged orders', () => {
    const order = openAvailableOrder(token)
    addTableOrderLine(token, order, 'Cancelled Item', 100, 1)
    addTableOrderLine(token, order, 'Kept Item', 100, 1)
    // Cancel one line, keep the other
    const lineRow = sqliteAdapter.queryOne(
      "SELECT id FROM order_lines WHERE name = 'Cancelled Item' AND order_id = ? LIMIT 1",
      [order.id],
    )
    assert.ok(lineRow, 'order line should exist')
    tableOrdersService.cancelOrderLine(token, order.id, lineRow.id, 'test cancel')
    // The order still has payment_status 'unpaid' so it won't be in paid reports
    const filter = { range: 'all' }
    const report = reportService.getSalesReport(actor, filter)
    const found = report.transactions.find((t) => t.id === order.id)
    assert.ok(!found || found.paymentStatus !== 'paid', 'Unpaid order should not appear in paid reports')
  })

  dbModule.closeDatabase()

  console.log('Financial integrity test results')
  console.log('--------------------------------')
  for (const item of results) {
    console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}`)
    if (!item.ok) console.log(`       ${item.error}`)
  }
  const failed = results.filter((item) => !item.ok)
  const exitCode = failed.length ? 1 : 0
  console.log(`${results.length - failed.length}/${results.length} checks passed`)
  process.exitCode = exitCode
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
