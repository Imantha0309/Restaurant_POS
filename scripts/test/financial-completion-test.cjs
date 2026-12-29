/**
 * Financial completion regression suite.
 *
 * Covers split POS payments, table-order payment capture, refund payout
 * handling, SQL reporting improvements and shift reconciliation against a
 * disposable SQLite database. Never touches the production database.
 */

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const auth = require('../../dist-electron/services/auth-service.js')
const rbac = require('../../dist-electron/services/rbac-service.js')
const cashService = require('../../dist-electron/services/cash-service.js')
const pos = require('../../dist-electron/services/pos-sales-service.js')
const refunds = require('../../dist-electron/services/refund-service.js')
const tableOrders = require('../../dist-electron/services/table-orders-service.js')
const tables = require('../../dist-electron/services/tables-service.js')
const settings = require('../../dist-electron/services/settings-service.js')
const reports = require('../../dist-electron/services/report-service.js')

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
  assert.equal(thrown.code, code, `Expected ${code}, got ${thrown?.code}: ${thrown?.message}`)
}

function one(sql, params = []) {
  return sqliteAdapter.queryOne(sql, params)
}

function all(sql, params = []) {
  return sqliteAdapter.query(sql, params)
}

function makeFinanceRole(ownerActor) {
  return rbac.createRole(
    {
      name: 'Financial Completion Cashier',
      permissionKeys: [
        'pos.access',
        'payments.take',
        'refunds.issue',
        'orders.create',
        'tables.view',
        'tables.operate',
        'billing.print',
        'shifts.view',
        'shifts.manage',
        'cash.view',
        'cash.manage',
        'reports.view',
        'reports.viewShift',
      ],
    },
    ownerActor,
  )
}

function addUser(ownerActor, username, fullName, roleKeys, branchId) {
  const created = auth.createUser(
    {
      username,
      fullName,
      password: 'FinancePass123!',
      roleKeys,
      branchId,
    },
    ownerActor,
  )
  return created
}

function createTable(ownerToken, number) {
  const zoneId = one('SELECT id FROM zones ORDER BY id LIMIT 1').id
  return tables.createTable(ownerToken, {
    number,
    shape: 'square',
    seats: 4,
    zoneId,
    status: 'available',
    x: 20,
    y: 20,
    width: 84,
    height: 84,
  })
}

function posSalePayload(overrides) {
  return {
    orderType: 'takeaway',
    total: 100,
    tenderedAmount: 100,
    lines: [{ name: 'Test item', unitPrice: 100, quantity: 1, modifiers: [] }],
    ...overrides,
  }
}

async function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_financial_completion', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const dbPath = path.join(root, 'financial_completion.db')
  const db = dbModule.openDatabase(dbPath)
  dbModule.runMigrations(db)
  dbModule.runSeeds(db)

  auth.setupOwner({
    username: 'fin_owner',
    fullName: 'Finance Owner',
    password: 'FinanceOwnerPass123!',
  })
  const ownerToken = auth.login('fin_owner', 'FinanceOwnerPass123!').token
  const ownerActor = auth.validateSession(ownerToken)
  settings.updateSettings(
    {
      'billing.taxEnabled': false,
      'billing.serviceChargeEnabled': false,
      'billing.cashRounding': 'none',
    },
    ownerActor,
  )

  const branchRows = all('SELECT id FROM branches ORDER BY id')
  const branch1 = branchRows[0].id
  const branch2 = branchRows[1].id

  const financeRole = makeFinanceRole(ownerActor)
  const finCashier = addUser(ownerActor, 'fin_cashier', 'Fin Cashier', ['cashier'], branch1)
  const noShiftCashier = addUser(
    ownerActor,
    'no_shift_cashier',
    'No Shift Cashier',
    ['cashier'],
    branch1,
  )
  const mgr1 = addUser(ownerActor, 'fin_mgr1', 'Branch One Manager', ['branch_manager'], branch1)
  addUser(ownerActor, 'fin_mgr2', 'Branch Two Manager', ['branch_manager'], branch2)

  rbac.assignRoleToUser(finCashier.id, financeRole.key, ownerActor)
  rbac.assignRoleToUser(noShiftCashier.id, financeRole.key, ownerActor)

  const finToken = auth.login('fin_cashier', 'FinancePass123!').token
  const noShiftToken = auth.login('no_shift_cashier', 'FinancePass123!').token
  const mgr1Token = auth.login('fin_mgr1', 'FinancePass123!').token
  const mgr2Token = auth.login('fin_mgr2', 'FinancePass123!').token
  const finActor = auth.validateSession(finToken)
  const mgr1Actor = auth.validateSession(mgr1Token)
  const mgr2Actor = auth.validateSession(mgr2Token)

  const finShift = cashService.openShift(finActor, 50000, 'Finance cashier shift')
  assert.equal(finShift.status, 'open')
  assert.equal(finShift.branchId, branch1)

  let splitSale = null
  let splitIdemSale = null

  // ------------------------------------------------------------------
  // Split POS payments
  // ------------------------------------------------------------------

  await test('1. Split POS sale stores immutable tender rows and deposits only cash', () => {
    splitSale = pos.createPosSale(
      posSalePayload({
        idempotencyKey: 'split-pos-1',
        total: 300,
        tenderedAmount: 300,
        lines: [{ name: 'Family platter', unitPrice: 300, quantity: 1, modifiers: [] }],
        payments: [
          { paymentMethod: 'cash', amount: 100 },
          { paymentMethod: 'card', amount: 100, paymentReference: 'CARD-100' },
          { paymentMethod: 'lanka-qr', amount: 100, paymentReference: 'QR-100' },
        ],
      }),
      finActor,
    )
    assert.equal(splitSale.paymentMethod, 'split')
    assert.equal(splitSale.payments.length, 3)
    assert.deepEqual(
      splitSale.payments.map((p) => [p.paymentMethod, p.amount]),
      [
        ['cash', 100],
        ['card', 100],
        ['lanka-qr', 100],
      ],
    )
    assert.equal(splitSale.payments.find((p) => p.paymentMethod === 'card').paymentReference, 'CARD-100')

    const movements = all(
      `SELECT * FROM cash_movements WHERE source_type = 'pos_sale' AND source_id = ?`,
      [String(splitSale.id)],
    )
    assert.equal(movements.length, 1)
    assert.equal(movements[0].amount_cents, 10000, 'only the cash component enters the drawer')
    assert.equal(movements[0].shift_id, finShift.id)
    assert.equal(movements[0].movement_type, 'sale_deposit')

    const summary = cashService.getShiftCashSummary(finActor, finShift.id)
    assert.equal(summary.openingCashCents, 50000)
    assert.equal(summary.cashPosSalesCents, 10000)
    assert.equal(summary.expectedCashCents, 60000)
  })

  await test('2. Split POS payments reject mismatched, zero, negative, unsafe and oversized lists', () => {
    const before = one('SELECT COUNT(*) AS count FROM pos_sales').count
    expectCode(
      () =>
        pos.createPosSale(
          posSalePayload({
            total: 100,
            tenderedAmount: 100,
            payments: [{ paymentMethod: 'cash', amount: 60 }],
          }),
          finActor,
        ),
      'VALIDATION_ERROR',
    )
    expectCode(
      () =>
        pos.createPosSale(
          posSalePayload({
            total: 100,
            tenderedAmount: 100,
            payments: [
              { paymentMethod: 'cash', amount: 0 },
              { paymentMethod: 'card', amount: 100 },
            ],
          }),
          finActor,
        ),
      'VALIDATION_ERROR',
    )
    expectCode(
      () =>
        pos.createPosSale(
          posSalePayload({
            total: 100,
            tenderedAmount: 100,
            payments: [
              { paymentMethod: 'cash', amount: -10 },
              { paymentMethod: 'card', amount: 110 },
            ],
          }),
          finActor,
        ),
      'VALIDATION_ERROR',
    )
    expectCode(
      () =>
        pos.createPosSale(
          posSalePayload({
            total: 100,
            tenderedAmount: 100,
            payments: [{ paymentMethod: 'cash', amount: 1e15 }],
          }),
          finActor,
        ),
      'VALIDATION_ERROR',
    )
    expectCode(
      () =>
        pos.createPosSale(
          posSalePayload({
            total: 11,
            tenderedAmount: 11,
            payments: Array.from({ length: 11 }, () => ({ paymentMethod: 'cash', amount: 1 })),
          }),
          finActor,
        ),
      'VALIDATION_ERROR',
    )
    expectCode(
      () =>
        pos.createPosSale(
          posSalePayload({
            total: 100,
            tenderedAmount: 100,
            payments: [{ paymentMethod: 'cheque', amount: 100 }],
          }),
          finActor,
        ),
      'VALIDATION_ERROR',
    )
    assert.equal(one('SELECT COUNT(*) AS count FROM pos_sales').count, before)
  })

  await test('3. Split payment idempotency replays without duplicate rows or drawer movements', () => {
    const payload = posSalePayload({
      idempotencyKey: 'split-pos-idem',
      total: 100,
      tenderedAmount: 100,
      payments: [
        { paymentMethod: 'cash', amount: 40 },
        { paymentMethod: 'card', amount: 60, paymentReference: 'CARD-60' },
      ],
    })
    splitIdemSale = pos.createPosSale(payload, finActor)
    const replay = pos.createPosSale({ ...payload }, finActor)
    assert.equal(replay.id, splitIdemSale.id)
    assert.equal(replay.receiptNo, splitIdemSale.receiptNo)
    assert.equal(
      one('SELECT COUNT(*) AS count FROM pos_sale_payments WHERE sale_id = ?', [splitIdemSale.id])
        .count,
      2,
    )
    const movements = all(
      `SELECT * FROM cash_movements WHERE source_type = 'pos_sale' AND source_id = ?`,
      [String(splitIdemSale.id)],
    )
    assert.equal(movements.length, 1)
    assert.equal(movements[0].amount_cents, 4000)

    expectCode(
      () =>
        pos.createPosSale(
          posSalePayload({
            idempotencyKey: 'split-pos-idem',
            total: 100,
            tenderedAmount: 100,
            payments: [{ paymentMethod: 'card', amount: 100 }],
          }),
          finActor,
        ),
      'IDEMPOTENCY_CONFLICT',
    )
    assert.equal(
      one('SELECT COUNT(*) AS count FROM pos_sale_payments WHERE sale_id = ?', [splitIdemSale.id])
        .count,
      2,
    )
  })

  // ------------------------------------------------------------------
  // Refunds
  // ------------------------------------------------------------------

  await test('4. Split-bill refunds require an explicit payout method and preserve originals', () => {
    expectCode(
      () =>
        refunds.createRefund(finToken, {
          saleId: splitSale.id,
          amount: 50,
          reason: 'Missing payout method',
        }),
      'VALIDATION_ERROR',
    )
    const cardRefund = refunds.createRefund(finToken, {
      saleId: splitSale.id,
      amount: 50,
      reason: 'Card refund portion',
      refundPaymentMethod: 'card',
    })
    assert.equal(cardRefund.paymentMethod, 'split')
    assert.equal(cardRefund.refundPaymentMethod, 'card')
    assert.equal(cardRefund.shiftId, null)
    assert.equal(cardRefund.supervisorPayout, false)
    assert.equal(
      all(
        `SELECT * FROM cash_movements WHERE source_type = 'refund' AND source_id = ?`,
        [String(cardRefund.id)],
      ).length,
      0,
    )
    assert.equal(
      one('SELECT COUNT(*) AS count FROM pos_sale_payments WHERE sale_id = ?', [splitSale.id])
        .count,
      3,
      'original tender rows are untouched by refunds',
    )
    // The original split sale is still paid (partial refund).
    assert.equal(one('SELECT payment_status FROM pos_sales WHERE id = ?', [splitSale.id]).payment_status, 'paid')
  })

  await test('5. Cash refund reduces the active drawer; card/LankaQR do not; over-refund is rejected', () => {
    const before = cashService.getShiftCashSummary(finActor, finShift.id)
    const cashRefund = refunds.createRefund(finToken, {
      saleId: splitSale.id,
      amount: 30,
      reason: 'Cash payout portion',
      refundPaymentMethod: 'cash',
    })
    assert.equal(cashRefund.refundPaymentMethod, 'cash')
    assert.equal(cashRefund.shiftId, finShift.id)
    assert.equal(cashRefund.supervisorPayout, false)
    const movement = one(
      `SELECT * FROM cash_movements WHERE source_type = 'refund' AND source_id = ?`,
      [String(cashRefund.id)],
    )
    assert.equal(movement.movement_type, 'refund_payout')
    assert.equal(movement.amount_cents, -3000)
    assert.equal(movement.shift_id, finShift.id)
    const after = cashService.getShiftCashSummary(finActor, finShift.id)
    assert.equal(after.refundPayoutCents, before.refundPayoutCents + 3000)
    assert.equal(after.expectedCashCents, before.expectedCashCents - 3000)

    // 300 - 50 - 30 = 220 left.
    expectCode(
      () =>
        refunds.createRefund(finToken, {
          saleId: splitSale.id,
          amount: 221,
          reason: 'Too much',
          refundPaymentMethod: 'card',
        }),
      'VALIDATION_ERROR',
    )
    const finalRefund = refunds.createRefund(finToken, {
      saleId: splitSale.id,
      amount: 220,
      reason: 'Remaining refund',
      refundPaymentMethod: 'card',
    })
    assert.equal(finalRefund.refundPaymentMethod, 'card')
    assert.equal(finalRefund.shiftId, null)
    assert.equal(
      one('SELECT payment_status FROM pos_sales WHERE id = ?', [splitSale.id]).payment_status,
      'refunded',
    )
    expectCode(
      () =>
        refunds.createRefund(finToken, {
          saleId: splitSale.id,
          amount: 1,
          reason: 'Nothing left',
          refundPaymentMethod: 'cash',
        }),
      'VALIDATION_ERROR',
    )
    // Three original rows remain; refunds never rewrite or delete them.
    assert.equal(
      one('SELECT COUNT(*) AS count FROM pos_sale_payments WHERE sale_id = ?', [splitSale.id])
        .count,
      3,
    )
  })

  await test('6. Refund idempotency, supervisor payout, non-cash no-shift and cashier no-shift rule', () => {
    // Refund idempotency: card refund 20 on the second split sale.
    const refundPayload = {
      idempotencyKey: 'refund-idem-1',
      saleId: splitIdemSale.id,
      amount: 20,
      reason: 'Partial card refund',
      refundPaymentMethod: 'card',
    }
    const first = refunds.createRefund(finToken, refundPayload)
    const replay = refunds.createRefund(finToken, { ...refundPayload })
    assert.equal(replay.id, first.id)
    assert.equal(
      one('SELECT COUNT(*) AS count FROM refunds WHERE sale_id = ?', [splitIdemSale.id]).count,
      1,
    )
    expectCode(
      () =>
        refunds.createRefund(finToken, {
          ...refundPayload,
          amount: 25,
        }),
      'IDEMPOTENCY_CONFLICT',
    )

    // Manager without an open shift: audited supervisor cash payout, no drawer movement.
    assert.equal(cashService.getActiveShift(mgr1Actor), undefined)
    const supervisor = refunds.createRefund(mgr1Token, {
      saleId: splitIdemSale.id,
      amount: 10,
      reason: 'Supervisor cash payout',
      refundPaymentMethod: 'cash',
    })
    assert.equal(supervisor.supervisorPayout, true)
    assert.equal(supervisor.shiftId, null)
    assert.equal(
      all(
        `SELECT * FROM cash_movements WHERE source_type = 'refund' AND source_id = ?`,
        [String(supervisor.id)],
      ).length,
      0,
    )

    // LankaQR refund on the active cashier shift still never touches the drawer.
    const lankaRefund = refunds.createRefund(finToken, {
      saleId: splitIdemSale.id,
      amount: 5,
      reason: 'LankaQR refund',
      refundPaymentMethod: 'lanka-qr',
    })
    assert.equal(lankaRefund.shiftId, null)
    assert.equal(
      all(
        `SELECT * FROM cash_movements WHERE source_type = 'refund' AND source_id = ?`,
        [String(lankaRefund.id)],
      ).length,
      0,
    )

    // Cashier without an open shift can issue a card refund, but not a cash payout.
    const noShiftCard = refunds.createRefund(noShiftToken, {
      saleId: splitIdemSale.id,
      amount: 5,
      reason: 'Card refund without shift',
      refundPaymentMethod: 'card',
    })
    assert.equal(noShiftCard.refundPaymentMethod, 'card')
    assert.equal(noShiftCard.shiftId, null)
    const refundCountBefore = one('SELECT COUNT(*) AS count FROM refunds').count
    expectCode(
      () =>
        refunds.createRefund(noShiftToken, {
          saleId: splitIdemSale.id,
          amount: 5,
          reason: 'Cash refund without shift',
          refundPaymentMethod: 'cash',
        }),
      'VALIDATION_ERROR',
    )
    assert.equal(one('SELECT COUNT(*) AS count FROM refunds').count, refundCountBefore)
    // 100 - 20 - 10 - 5 - 5 = 60 left, sale still paid.
    assert.equal(
      one('SELECT payment_status FROM pos_sales WHERE id = ?', [splitIdemSale.id]).payment_status,
      'paid',
    )
    const remaining = one(
      'SELECT COALESCE(SUM(amount_cents), 0) AS total FROM refunds WHERE sale_id = ?',
      [splitIdemSale.id],
    ).total
    assert.equal(remaining, 4000)
  })

  // ------------------------------------------------------------------
  // Table order payments
  // ------------------------------------------------------------------

  await test('7. Table order partial cash then card payment, status sync, settle and table cleaning', () => {
    const table = createTable(ownerToken, 'T-FIN-1')
    let order = tableOrders.openTableOrder(finToken, { tableId: table.id, guests: 2 })
    order = tableOrders.addOrderLine(finToken, order.id, {
      name: 'Table Rice',
      unitPrice: 100,
      quantity: 1,
      modifier: null,
    })
    assert.equal(order.paymentStatus, 'unpaid')
    assert.equal(order.status, 'new')

    const partial = tableOrders.recordOrderPayment(finToken, order.id, {
      paymentMethod: 'cash',
      amount: 50,
      paymentReference: 'CASH-T1',
      idempotencyKey: 'table-pay-1',
    })
    assert.equal(partial.paymentStatus, 'partial')
    assert.equal(partial.paymentMethod, 'cash')
    assert.equal(partial.status, 'new')
    const firstRows = all(
      'SELECT * FROM table_order_payments WHERE order_id = ? ORDER BY id',
      [order.id],
    )
    assert.equal(firstRows.length, 1)
    assert.equal(firstRows[0].amount_cents, 5000)
    assert.equal(firstRows[0].payment_reference, 'CASH-T1')
    assert.equal(firstRows[0].shift_id, finShift.id)
    assert.equal(firstRows[0].cashier_user_id, finCashier.id)
    assert.ok(firstRows[0].created_at, 'payment timestamp recorded')
    const cashMoves = all(
      `SELECT * FROM cash_movements WHERE source_type = 'table_order_payment' AND source_id = ?`,
      [String(firstRows[0].id)],
    )
    assert.equal(cashMoves.length, 1)
    assert.equal(cashMoves[0].amount_cents, 5000)
    assert.equal(cashMoves[0].movement_type, 'sale_deposit')

    const paid = tableOrders.recordOrderPayment(finToken, order.id, {
      paymentMethod: 'card',
      amount: 50,
      paymentReference: 'CARD-T1',
    })
    assert.equal(paid.paymentStatus, 'paid')
    assert.equal(paid.paymentMethod, 'split')
    assert.equal(paid.status, 'new')
    const rows = all('SELECT * FROM table_order_payments WHERE order_id = ? ORDER BY id', [order.id])
    assert.equal(rows.length, 2)
    assert.equal(rows[1].payment_reference, 'CARD-T1')
    assert.equal(rows[1].shift_id, null, 'card row is not tied to a drawer shift')
    assert.equal(rows.reduce((sum, row) => sum + row.amount_cents, 0), 10000)
    assert.equal(
      one(
        `SELECT COUNT(*) AS count FROM cash_movements
          WHERE source_type = 'table_order_payment'
            AND source_id IN (?, ?)`,
        [String(rows[0].id), String(rows[1].id)],
      ).count,
      1,
      'only the cash row deposits',
    )
    expectCode(
      () =>
        tableOrders.recordOrderPayment(finToken, order.id, {
          paymentMethod: 'cash',
          amount: 1,
        }),
      'VALIDATION_ERROR',
    )

    const settled = tableOrders.settleOrder(finToken, order.id)
    assert.equal(settled.status, 'completed')
    assert.equal(settled.paymentStatus, 'paid')
    assert.equal(
      one('SELECT status FROM dining_tables WHERE id = ?', [table.id]).status,
      'cleaning',
    )
  })

  await test('8. Table payment idempotency replays and conflicts; omitted amount pays remaining', () => {
    const table = createTable(ownerToken, 'T-FIN-2')
    let order = tableOrders.openTableOrder(finToken, { tableId: table.id, guests: 2 })
    order = tableOrders.addOrderLine(finToken, order.id, {
      name: 'Kottu',
      unitPrice: 80,
      quantity: 1,
      modifier: null,
    })
    const payload = {
      idempotencyKey: 'table-pay-idem',
      paymentMethod: 'card',
      amount: 30,
      paymentReference: 'CARD-IDEM',
    }
    const first = tableOrders.recordOrderPayment(finToken, order.id, payload)
    assert.equal(first.paymentStatus, 'partial')
    const replay = tableOrders.recordOrderPayment(finToken, order.id, { ...payload })
    assert.equal(replay.paymentStatus, 'partial')
    assert.equal(
      one('SELECT COUNT(*) AS count FROM table_order_payments WHERE order_id = ?', [order.id]).count,
      1,
    )
    const moved = all(
      `SELECT * FROM cash_movements WHERE source_type = 'table_order_payment'
        AND source_id IN (SELECT CAST(id AS TEXT) FROM table_order_payments WHERE order_id = ?)`,
      [order.id],
    )
    assert.equal(moved.length, 0, 'card-only payments never touch the drawer')

    expectCode(
      () =>
        tableOrders.recordOrderPayment(finToken, order.id, {
          ...payload,
          amount: 35,
        }),
      'IDEMPOTENCY_CONFLICT',
    )
    assert.equal(
      one('SELECT COUNT(*) AS count FROM table_order_payments WHERE order_id = ?', [order.id]).count,
      1,
    )

    const remainder = tableOrders.recordOrderPayment(finToken, order.id, {
      paymentMethod: 'lanka-qr',
      paymentReference: 'QR-REMAINDER',
    })
    assert.equal(remainder.paymentStatus, 'paid')
    const rows = all('SELECT * FROM table_order_payments WHERE order_id = ? ORDER BY id', [order.id])
    assert.equal(rows.length, 2)
    assert.equal(rows[1].amount_cents, 5000, 'omitted amount defaults to the remaining balance')
    assert.equal(rows.reduce((sum, row) => sum + row.amount_cents, 0), 8000)
  })

  await test('9. No-shift cash table payment is rejected while card/LankaQR proceed; completed is not paid', () => {
    const table = createTable(ownerToken, 'T-FIN-3')
    let order = tableOrders.openTableOrder(finToken, { tableId: table.id, guests: 2 })
    order = tableOrders.addOrderLine(finToken, order.id, {
      name: 'No shift dish',
      unitPrice: 60,
      quantity: 1,
      modifier: null,
    })
    expectCode(
      () =>
        tableOrders.recordOrderPayment(noShiftToken, order.id, {
          paymentMethod: 'cash',
          amount: 20,
        }),
      'VALIDATION_ERROR',
    )
    assert.equal(
      one('SELECT COUNT(*) AS count FROM table_order_payments WHERE order_id = ?', [order.id]).count,
      0,
    )
    const card = tableOrders.recordOrderPayment(noShiftToken, order.id, {
      paymentMethod: 'card',
      amount: 20,
      paymentReference: 'CARD-NOSHIFT',
    })
    assert.equal(card.paymentStatus, 'partial')
    const lanka = tableOrders.recordOrderPayment(noShiftToken, order.id, {
      paymentMethod: 'lanka-qr',
      paymentReference: 'QR-NOSHIFT',
    })
    assert.equal(lanka.paymentStatus, 'paid')
    assert.equal(
      all(
        `SELECT * FROM cash_movements
          WHERE source_type = 'table_order_payment'
            AND source_id IN (SELECT CAST(id AS TEXT) FROM table_order_payments WHERE order_id = ?)`,
        [order.id],
      ).length,
      0,
    )

    // Completed order with no captured payment is not paid and cannot settle.
    const table2 = createTable(ownerToken, 'T-FIN-4')
    let unpaid = tableOrders.openTableOrder(finToken, { tableId: table2.id, guests: 2 })
    unpaid = tableOrders.addOrderLine(finToken, unpaid.id, {
      name: 'Unpaid dish',
      unitPrice: 30,
      quantity: 1,
      modifier: null,
    })
    const completed = tableOrders.advanceOrderStatus(finToken, unpaid.id, 'completed')
    assert.equal(completed.status, 'completed')
    assert.equal(completed.paymentStatus, 'unpaid')
    expectCode(() => tableOrders.settleOrder(finToken, unpaid.id), 'VALIDATION_ERROR')
    assert.equal(
      one('SELECT COUNT(*) AS count FROM table_order_payments WHERE order_id = ?', [unpaid.id]).count,
      0,
    )
    assert.equal(
      one(
        `SELECT COUNT(*) AS count FROM cash_movements
          WHERE source_type = 'table_order_payment'
            AND source_id IN (SELECT CAST(id AS TEXT) FROM table_order_payments WHERE order_id = ?)`,
        [unpaid.id],
      ).count,
      0,
    )
  })

  // ------------------------------------------------------------------
  // Reconciliation
  // ------------------------------------------------------------------

  await test('10. Shift reconciliation sums every movement exactly once in integer cents', () => {
    const recCashier = addUser(
      ownerActor,
      'rec_cashier',
      'Reconciliation Cashier',
      ['cashier'],
      branch1,
    )
    rbac.assignRoleToUser(recCashier.id, financeRole.key, ownerActor)
    const recToken = auth.login('rec_cashier', 'FinancePass123!').token
    const recActor = auth.validateSession(recToken)
    const shift = cashService.openShift(recActor, 50000, 'Reconciliation shift')
    assert.equal(shift.openingCashCents, 50000)

    // + POS cash sale 100.00
    pos.createPosSale(
      posSalePayload({
        idempotencyKey: 'rec-pos-cash-1',
        total: 100,
        tenderedAmount: 100,
        paymentMethod: 'cash',
      }),
      recActor,
    )
    // + POS split sale: cash 30.00 + card 20.00 (only cash hits drawer)
    pos.createPosSale(
      posSalePayload({
        idempotencyKey: 'rec-pos-split-1',
        total: 50,
        tenderedAmount: 50,
        lines: [{ name: 'Split dish', unitPrice: 50, quantity: 1, modifiers: [] }],
        payments: [
          { paymentMethod: 'cash', amount: 30 },
          { paymentMethod: 'card', amount: 20, paymentReference: 'CARD-REC' },
        ],
      }),
      recActor,
    )
    // + table order cash payment 60.00
    const recTable = createTable(ownerToken, 'T-REC-1')
    let recOrder = tableOrders.openTableOrder(recToken, { tableId: recTable.id, guests: 2 })
    recOrder = tableOrders.addOrderLine(recToken, recOrder.id, {
      name: 'Rec dish',
      unitPrice: 60,
      quantity: 1,
      modifier: null,
    })
    tableOrders.recordOrderPayment(recToken, recOrder.id, {
      paymentMethod: 'cash',
      amount: 60,
      paymentReference: 'CASH-REC',
    })
    // + POS cash sale 40.00, then - cash refund payout 10.00
    const refundable = pos.createPosSale(
      posSalePayload({
        idempotencyKey: 'rec-pos-cash-2',
        total: 40,
        tenderedAmount: 40,
        lines: [{ name: 'Cash dish', unitPrice: 40, quantity: 1, modifiers: [] }],
        paymentMethod: 'cash',
      }),
      recActor,
    )
    refunds.createRefund(recToken, {
      saleId: refundable.id,
      amount: 10,
      reason: 'Cash refund in reconciliation',
      refundPaymentMethod: 'cash',
    })

    // Manual movements.
    cashService.recordCashMovement(recActor, shift.id, 'cash_in', 2500, null, null, 'Cash in')
    cashService.recordCashMovement(recActor, shift.id, 'float_top_up', 1500, null, null, 'Float top up')
    cashService.recordCashMovement(recActor, shift.id, 'cash_out', 1200, null, null, 'Cash out')
    // Manager override adjustment on another cashier's shift.
    cashService.recordCashMovement(
      mgr1Actor,
      shift.id,
      'adjustment',
      200,
      null,
      null,
      'Manager adjustment',
    )

    const summary = cashService.getShiftCashSummary(recActor, shift.id)
    assert.equal(summary.openingCashCents, 50000)
    assert.equal(summary.cashPosSalesCents, 17000, '10000 + 3000 + 4000')
    assert.equal(summary.cashTableSalesCents, 6000)
    assert.equal(summary.cashInCents, 2500)
    assert.equal(summary.floatTopUpCents, 1500)
    assert.equal(summary.cashOutCents, 1200)
    assert.equal(summary.refundPayoutCents, 1000)
    assert.equal(summary.adjustmentsCents, 200)
    assert.equal(summary.movementCount, 9)
    assert.equal(summary.expectedCashCents, 75000)
    assert.equal(
      summary.expectedCashCents,
      summary.openingCashCents +
        summary.cashPosSalesCents +
        summary.cashTableSalesCents +
        summary.cashInCents +
        summary.floatTopUpCents -
        summary.cashOutCents -
        summary.refundPayoutCents +
        summary.adjustmentsCents,
    )
    assert.equal(summary.actualCashCents, null)
    assert.equal(summary.discrepancyCents, null)
    assert.equal(
      cashService.expectedCashForShift(shift.id),
      75000,
      'expected cash from the shift helper matches the summary',
    )

    // Close with 749.00 counted: discrepancy = actual - expected = -100 cents.
    const closed = cashService.closeShift(recActor, 74900, 'End of reconciliation shift')
    assert.equal(closed.status, 'closed')
    assert.equal(closed.expectedCashCents, 75000)
    assert.equal(closed.actualCashCents, 74900)
    assert.equal(closed.discrepancyCents, -100)
    assert.equal(closed.closedBy, recCashier.id)
  })

  await test('11. Closed shifts are immutable, reviewable by branch managers only, and close override is audited', () => {
    const rec = one("SELECT id, shift_no FROM cash_shifts WHERE cashier_user_id = (SELECT id FROM users WHERE username = 'rec_cashier') ORDER BY id DESC LIMIT 1")
    expectCode(
      () =>
        cashService.recordCashMovement(
          auth.validateSession(auth.login('rec_cashier', 'FinancePass123!').token),
          rec.id,
          'cash_in',
          100,
          null,
          null,
          'Late movement',
        ),
      'VALIDATION_ERROR',
    )
    let thrown = null
    try {
      sqliteAdapter.execute('UPDATE cash_shifts SET opening_cash_cents = 1 WHERE id = ?', [rec.id])
    } catch (error) {
      thrown = error
    }
    assert.ok(thrown && /immutable/i.test(thrown.message), 'financial fields on closed shifts are frozen')
    thrown = null
    try {
      sqliteAdapter.execute('DELETE FROM cash_shifts WHERE id = ?', [rec.id])
    } catch (error) {
      thrown = error
    }
    assert.ok(thrown && /cannot be deleted/i.test(thrown.message))

    const reviewed = cashService.reviewShift(mgr1Actor, rec.id, 'accepted', 'Discrepancy reviewed')
    assert.equal(reviewed.reviewStatus, 'accepted')
    assert.equal(reviewed.reviewedBy, mgr1.id)
    assert.ok(reviewed.reviewedAt)
    assert.equal(reviewed.discrepancyCents, -100)
    assert.equal(reviewed.reviewNote, 'Discrepancy reviewed')

    expectCode(() => cashService.reviewShift(mgr2Actor, rec.id, 'resolved', 'Cross branch'), 'FORBIDDEN')
    expectCode(
      () => cashService.reviewShift(auth.validateSession(auth.login('rec_cashier', 'FinancePass123!').token), rec.id, 'resolved'),
      'FORBIDDEN',
    )
    expectCode(() => cashService.reviewShift(mgr1Actor, rec.id, 'bogus', 'Bad status'), 'VALIDATION_ERROR')

    // Manager override close of another cashier's shift, with audit trail.
    const recToken = auth.login('rec_cashier', 'FinancePass123!').token
    const recActor = auth.validateSession(recToken)
    const open = cashService.openShift(recActor, 1000, 'Override shift')
    expectCode(() => cashService.reviewShift(mgr1Actor, open.id, 'accepted', 'Too early'), 'VALIDATION_ERROR')
    expectCode(() => cashService.closeShiftById(recActor, open.id, 900, 'Not a manager'), 'FORBIDDEN')
    const closed = cashService.closeShiftById(mgr1Actor, open.id, 900, 'Manager override close')
    assert.equal(closed.status, 'closed')
    assert.equal(closed.expectedCashCents, 1000)
    assert.equal(closed.actualCashCents, 900)
    assert.equal(closed.discrepancyCents, -100)
    assert.equal(closed.closedBy, mgr1.id)
    const audit = one(
      `SELECT * FROM audit_logs WHERE action = 'shift.closed_override' AND record_ref = ? ORDER BY id DESC LIMIT 1`,
      [`shift:${open.shiftNo}`],
    )
    assert.ok(audit, 'manager override close writes an audit entry')
    assert.equal(audit.user_id, mgr1.id)
    assert.equal(JSON.parse(audit.after_json).override, true)
    assert.equal(JSON.parse(audit.before_json).cashierUserId, recActor.userId)
  })

  // ------------------------------------------------------------------
  // Reporting on a fresh database
  // ------------------------------------------------------------------

  let rpt = null

  await test('12. Reports on all-range use split payment breakdown, real cashier ids and exclude unpaid orders', () => {
    dbModule.closeDatabase()
    const rptPath = path.join(root, 'financial_completion_report.db')
    const rptDb = dbModule.openDatabase(rptPath)
    dbModule.runMigrations(rptDb)
    dbModule.runSeeds(rptDb)

    auth.setupOwner({
      username: 'rpt_owner',
      fullName: 'Report Owner',
      password: 'ReportOwnerPass123!',
    })
    const rptOwnerToken = auth.login('rpt_owner', 'ReportOwnerPass123!').token
    const rptOwner = auth.validateSession(rptOwnerToken)
    settings.updateSettings(
      {
        'billing.taxEnabled': false,
        'billing.serviceChargeEnabled': false,
        'billing.cashRounding': 'none',
      },
      rptOwner,
    )
    const rptBranches = all('SELECT id FROM branches ORDER BY id')
    const rBranch1 = rptBranches[0].id
    const rBranch2 = rptBranches[1].id

    const rRole = makeFinanceRole(rptOwner)
    const c1 = addUser(rptOwner, 'rpt_cashier1', 'Report Cashier One', ['cashier'], rBranch1)
    const c2 = addUser(rptOwner, 'rpt_cashier2', 'Report Cashier Two', ['cashier'], rBranch2)
    addUser(rptOwner, 'rpt_mgr1', 'Report Manager One', ['branch_manager'], rBranch1)
    addUser(rptOwner, 'rpt_mgr2', 'Report Manager Two', ['branch_manager'], rBranch2)
    rbac.assignRoleToUser(c1.id, rRole.key, rptOwner)
    rbac.assignRoleToUser(c2.id, rRole.key, rptOwner)

    const c1Token = auth.login('rpt_cashier1', 'FinancePass123!').token
    const c2Token = auth.login('rpt_cashier2', 'FinancePass123!').token
    const m1Token = auth.login('rpt_mgr1', 'FinancePass123!').token
    const m2Token = auth.login('rpt_mgr2', 'FinancePass123!').token
    const c1Actor = auth.validateSession(c1Token)
    const c2Actor = auth.validateSession(c2Token)
    const m1Actor = auth.validateSession(m1Token)
    const m2Actor = auth.validateSession(m2Token)

    cashService.openShift(c1Actor, 10000, 'Report shift')

    // POS split sale 300.00: cash 100, card 100, LankaQR 100.
    const rptSplit = pos.createPosSale(
      posSalePayload({
        idempotencyKey: 'rpt-split-1',
        total: 300,
        tenderedAmount: 300,
        lines: [{ name: 'Report platter', unitPrice: 300, quantity: 1, modifiers: [] }],
        payments: [
          { paymentMethod: 'cash', amount: 100 },
          { paymentMethod: 'card', amount: 100, paymentReference: 'RPT-CARD' },
          { paymentMethod: 'lanka-qr', amount: 100, paymentReference: 'RPT-QR' },
        ],
      }),
      c1Actor,
    )
    // Refund 30.00 cash and 10.00 other against the split sale.
    refunds.createRefund(c1Token, {
      saleId: rptSplit.id,
      amount: 30,
      reason: 'Cash report refund',
      refundPaymentMethod: 'cash',
    })
    refunds.createRefund(c1Token, {
      saleId: rptSplit.id,
      amount: 10,
      reason: 'Other report refund',
      refundPaymentMethod: 'other',
    })

    // Table order 100.00 paid cash 50 + card 50, then settled.
    const rTable1 = createTable(rptOwnerToken, 'T-RPT-1')
    let rOrder = tableOrders.openTableOrder(c1Token, { tableId: rTable1.id, guests: 2 })
    rOrder = tableOrders.addOrderLine(c1Token, rOrder.id, {
      name: 'Report Rice',
      unitPrice: 100,
      quantity: 1,
      modifier: null,
    })
    tableOrders.recordOrderPayment(c1Token, rOrder.id, {
      paymentMethod: 'cash',
      amount: 50,
      paymentReference: 'RPT-TCASH',
    })
    tableOrders.recordOrderPayment(c1Token, rOrder.id, {
      paymentMethod: 'card',
      amount: 50,
      paymentReference: 'RPT-TCARD',
    })
    tableOrders.settleOrder(c1Token, rOrder.id)

    // Completed but unpaid table order: must not be counted.
    const rTable2 = createTable(rptOwnerToken, 'T-RPT-2')
    let rUnpaid = tableOrders.openTableOrder(c1Token, { tableId: rTable2.id, guests: 2 })
    rUnpaid = tableOrders.addOrderLine(c1Token, rUnpaid.id, {
      name: 'Unpaid completed dish',
      unitPrice: 70,
      quantity: 1,
      modifier: null,
    })
    tableOrders.advanceOrderStatus(c1Token, rUnpaid.id, 'completed')

    // Partially paid table order: must not be counted either.
    const rTable3 = createTable(rptOwnerToken, 'T-RPT-3')
    let rPartial = tableOrders.openTableOrder(c1Token, { tableId: rTable3.id, guests: 2 })
    rPartial = tableOrders.addOrderLine(c1Token, rPartial.id, {
      name: 'Partial dish',
      unitPrice: 40,
      quantity: 1,
      modifier: null,
    })
    tableOrders.recordOrderPayment(c1Token, rPartial.id, {
      paymentMethod: 'card',
      amount: 10,
      paymentReference: 'RPT-PARTIAL',
    })

    const allReport = reports.getSalesReport(rptOwner, { range: 'all' })
    const branchReport = reports.getSalesReport(rptOwner, { range: 'all', branchId: rBranch1 })

    assert.equal(allReport.summary.grossSalesCents, 40000)
    assert.equal(allReport.summary.refundsCents, 4000)
    assert.equal(allReport.summary.netSalesCents, 36000)
    assert.equal(allReport.summary.orderCount, 2)
    assert.deepEqual(allReport.summary, branchReport.summary)
    assert.equal(allReport.transactions.length, 2)
    assert.ok(allReport.transactions.every((t) => t.cashierUserId === c1.id))
    assert.ok(allReport.transactions.some((t) => t.source === 'pos' && t.id === rptSplit.id))
    assert.ok(allReport.transactions.some((t) => t.source === 'table' && t.id === rOrder.id))
    assert.ok(
      !allReport.transactions.some((t) => t.id === rUnpaid.id || t.id === rPartial.id),
      'unpaid and partially paid table orders are excluded',
    )

    assert.equal(allReport.cashierPerformance.length, 1)
    const cashierRow = allReport.cashierPerformance[0]
    assert.equal(cashierRow.cashierUserId, c1.id)
    assert.equal(cashierRow.cashierName, 'Report Cashier One')
    assert.equal(cashierRow.orderCount, 2)
    assert.equal(cashierRow.grossCents, 40000)
    assert.equal(cashierRow.refundedCents, 4000)
    assert.equal(cashierRow.netCents, 36000)

    const byMethod = new Map(allReport.paymentMethodBreakdown.map((b) => [b.paymentMethod, b]))
    assert.deepEqual(
      { ...byMethod.get('cash') },
      {
        paymentMethod: 'cash',
        orderCount: 2,
        grossCents: 15000,
        refundedCents: 3000,
        payoutCents: 3000,
        netCents: 12000,
      },
    )
    assert.deepEqual(
      { ...byMethod.get('card') },
      {
        paymentMethod: 'card',
        orderCount: 2,
        grossCents: 15000,
        refundedCents: 0,
        payoutCents: 0,
        netCents: 15000,
      },
    )
    assert.deepEqual(
      { ...byMethod.get('lanka-qr') },
      {
        paymentMethod: 'lanka-qr',
        orderCount: 1,
        grossCents: 10000,
        refundedCents: 0,
        payoutCents: 0,
        netCents: 10000,
      },
    )
    assert.deepEqual(
      { ...byMethod.get('other') },
      {
        paymentMethod: 'other',
        orderCount: 0,
        grossCents: 0,
        refundedCents: 1000,
        payoutCents: 1000,
        netCents: -1000,
      },
    )
    const breakdown = allReport.paymentMethodBreakdown
    assert.equal(breakdown.reduce((s, b) => s + b.grossCents, 0), allReport.summary.grossSalesCents)
    assert.equal(breakdown.reduce((s, b) => s + b.refundedCents, 0), allReport.summary.refundsCents)
    assert.equal(breakdown.reduce((s, b) => s + b.netCents, 0), allReport.summary.netSalesCents)

    const daily = allReport.dailySalesTrend
    assert.ok(daily.length >= 1)
    assert.equal(daily.reduce((s, d) => s + d.grossCents, 0), 40000)
    assert.equal(daily.reduce((s, d) => s + d.netCents, 0), 36000)
    assert.equal(daily.reduce((s, d) => s + d.orderCount, 0), 2)

    assert.equal(allReport.branchPerformance.length, 1)
    const branchRow = allReport.branchPerformance[0]
    assert.equal(branchRow.branchId, rBranch1)
    assert.equal(branchRow.orderCount, 2)
    assert.equal(branchRow.grossCents, 40000)
    assert.equal(branchRow.refundedCents, 4000)
    assert.equal(branchRow.netCents, 36000)

    rpt = {
      ownerToken: rptOwnerToken,
      owner: rptOwner,
      c1,
      c2,
      c1Token,
      c2Token,
      m1Token,
      m2Token,
      c1Actor,
      c2Actor,
      m1Actor,
      m2Actor,
      rBranch1,
      rBranch2,
    }
  })

  await test('13. Report branch isolation holds for owner, branch managers and cashiers', () => {
    assert.ok(rpt, 'report setup must complete first')
    // Branch 2 card sale (no shift needed) so the global report has two branches.
    const b2Sale = pos.createPosSale(
      posSalePayload({
        idempotencyKey: 'rpt-branch2-card',
        paymentMethod: 'card',
        total: 20,
        tenderedAmount: 20,
        lines: [{ name: 'Branch 2 item', unitPrice: 20, quantity: 1, modifiers: [] }],
      }),
      rpt.c2Actor,
    )
    assert.equal(b2Sale.paymentMethod, 'card')

    const ownerAll = reports.getSalesReport(rpt.owner, { range: 'all' })
    assert.equal(ownerAll.summary.orderCount, 3)
    assert.equal(ownerAll.summary.grossSalesCents, 42000)
    assert.equal(ownerAll.summary.refundsCents, 4000)
    assert.equal(ownerAll.summary.netSalesCents, 38000)
    assert.equal(ownerAll.branchPerformance.length, 2)
    const b1Perf = ownerAll.branchPerformance.find((b) => b.branchId === rpt.rBranch1)
    const b2Perf = ownerAll.branchPerformance.find((b) => b.branchId === rpt.rBranch2)
    assert.equal(b1Perf.grossCents, 40000)
    assert.equal(b1Perf.netCents, 36000)
    assert.equal(b2Perf.grossCents, 2000)
    assert.equal(b2Perf.netCents, 2000)
    assert.equal(b2Perf.orderCount, 1)

    const ownerBranch1 = reports.getSalesReport(rpt.owner, { range: 'all', branchId: rpt.rBranch1 })
    assert.equal(ownerBranch1.summary.orderCount, 2)
    assert.equal(ownerBranch1.summary.grossSalesCents, 40000)
    assert.ok(ownerBranch1.transactions.every((t) => t.branchId === rpt.rBranch1))
    const ownerBranch2 = reports.getSalesReport(rpt.owner, { range: 'all', branchId: rpt.rBranch2 })
    assert.equal(ownerBranch2.summary.orderCount, 1)
    assert.equal(ownerBranch2.summary.grossSalesCents, 2000)

    // Branch manager sees only their branch and cannot select another branch.
    const m1All = reports.getSalesReport(rpt.m1Actor, { range: 'all' })
    assert.equal(m1All.summary.orderCount, 2)
    assert.ok(m1All.transactions.every((t) => t.branchId === rpt.rBranch1))
    expectCode(
      () => reports.getSalesReport(rpt.m1Actor, { range: 'all', branchId: rpt.rBranch2 }),
      'FORBIDDEN',
    )
    const m2All = reports.getSalesReport(rpt.m2Actor, { range: 'all' })
    assert.equal(m2All.summary.orderCount, 1)
    assert.equal(m2All.summary.grossSalesCents, 2000)
    expectCode(
      () => reports.getSalesReport(rpt.m2Actor, { range: 'all', branchId: rpt.rBranch1 }),
      'FORBIDDEN',
    )

    // Cashier with report access is scoped to their branch and blocked from another.
    const c1All = reports.getSalesReport(rpt.c1Actor, { range: 'all' })
    assert.equal(c1All.summary.orderCount, 2)
    assert.ok(c1All.transactions.every((t) => t.branchId === rpt.rBranch1))
    expectCode(
      () => reports.getSalesReport(rpt.c1Actor, { range: 'all', branchId: rpt.rBranch2 }),
      'FORBIDDEN',
    )
    const c2All = reports.getSalesReport(rpt.c2Actor, { range: 'all' })
    assert.equal(c2All.summary.orderCount, 1)
    assert.equal(c2All.summary.grossSalesCents, 2000)
    expectCode(
      () => reports.getSalesReport(rpt.c2Actor, { range: 'all', branchId: rpt.rBranch1 }),
      'FORBIDDEN',
    )
  })

  dbModule.closeDatabase()
  const failed = results.filter((r) => !r.ok)
  for (const r of results) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.ok ? '' : `: ${r.error}`}`)
  }
  console.log(`${results.length - failed.length}/${results.length} financial completion checks passed`)
  if (failed.length > 0) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
