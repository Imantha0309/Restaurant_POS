/**
 * Cashier shift and cash drawer management regression tests.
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
const cashService = require('../../dist-electron/services/cash-service.js')
const posSalesService = require('../../dist-electron/services/pos-sales-service.js')
const refunds = require('../../dist-electron/services/refund-service.js')
const settings = require('../../dist-electron/services/settings-service.js')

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

async function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_cash_tests', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const dbPath = path.join(root, 'cash_tests.db')
  const db = dbModule.openDatabase(dbPath)
  dbModule.runMigrations(db)
  dbModule.runSeeds(db, { includeDemo: true })

  auth.setupOwner({
    username: 'cash_owner',
    fullName: 'Cash Owner',
    password: 'CashOwnerPass123!',
  })
  const ownerToken = auth.login('cash_owner', 'CashOwnerPass123!').token
  const ownerActor = auth.validateSession(ownerToken)
  // Keep the bill deterministic for the drawer arithmetic tests.
  settings.updateSettings(
    { 'billing.taxEnabled': false, 'billing.serviceChargeEnabled': false },
    ownerActor,
  )

  const branches = sqliteAdapter.query('SELECT id FROM branches ORDER BY id')
  const branch1 = branches[0].id
  const branch2 = branches[1].id

  // Cashier role gets cash/shift permissions from seed 040.
  const cashierId = auth.createUser(
    {
      username: 'cashier_one',
      fullName: 'Cashier One',
      email: null,
      password: 'CashierPass123!',
      roleKeys: ['cashier'],
      branchId: branch1,
      phone: null,
      employeeId: null,
      employmentStatus: 'active',
    },
    ownerActor,
  ).id
  const cashierToken = auth.login('cashier_one', 'CashierPass123!').token
  const cashierActor = auth.validateSession(cashierToken)

  const cashier2Id = auth.createUser(
    {
      username: 'cashier_two',
      fullName: 'Cashier Two',
      email: null,
      password: 'Cashier2Pass123!',
      roleKeys: ['cashier'],
      branchId: branch2,
      phone: null,
      employeeId: null,
      employmentStatus: 'active',
    },
    ownerActor,
  ).id
  const cashier2Token = auth.login('cashier_two', 'Cashier2Pass123!').token
  const cashier2Actor = auth.validateSession(cashier2Token)

  // Branch manager: holds refunds.issue (cashier role does not) so refund
  // payouts can be exercised against the manager's own open shift.
  auth.createUser(
    {
      username: 'branch_mgr',
      fullName: 'Branch Manager',
      email: null,
      password: 'ManagerPass123!',
      roleKeys: ['branch_manager'],
      branchId: branch1,
      phone: null,
      employeeId: null,
      employmentStatus: 'active',
    },
    ownerActor,
  )
  const managerToken = auth.login('branch_mgr', 'ManagerPass123!').token
  const managerActor = auth.validateSession(managerToken)

  // Waiter role has no cash/shift permissions.
  const waiterId = auth.createUser(
    {
      username: 'waiter_one',
      fullName: 'Waiter One',
      email: null,
      password: 'WaiterPass123!',
      roleKeys: ['waiter'],
      branchId: branch1,
      phone: null,
      employeeId: null,
      employmentStatus: 'active',
    },
    ownerActor,
  ).id
  const waiterToken = auth.login('waiter_one', 'WaiterPass123!').token
  const waiterActor = auth.validateSession(waiterToken)

  function closeIfActive(actor) {
    const active = cashService.getActiveShift(actor)
    if (active) cashService.closeShift(actor, active.openingCashCents, 'cleanup')
  }

  // Sanity: branch assignments built by createUser.
  assert.ok(cashierId > 0 && cashier2Id > 0 && waiterId > 0)

  // ------------------------------------------------------------------
  // Shift opening / closing
  // ------------------------------------------------------------------

  await test('1. Cashier can open a shift with opening cash', () => {
    const shift = cashService.openShift(cashierActor, 50000, 'Morning float')
    assert.strictEqual(shift.status, 'open')
    assert.strictEqual(shift.openingCashCents, 50000)
    assert.strictEqual(shift.expectedCashCents, 50000)
    assert.strictEqual(shift.actualCashCents, null)
    assert.strictEqual(shift.discrepancyCents, null)
    assert.ok(/^SHIFT-\d{6}$/.test(shift.shiftNo), 'shiftNo format: ' + shift.shiftNo)
    assert.strictEqual(shift.cashierUserId, cashierId)
    assert.strictEqual(shift.branchId, branch1)
  })

  await test('2. Closing a shift records actual cash and discrepancy', () => {
    const closed = cashService.closeShift(cashierActor, 50075, 'End of day')
    assert.strictEqual(closed.status, 'closed')
    assert.strictEqual(closed.actualCashCents, 50075)
    assert.strictEqual(closed.expectedCashCents, 50000)
    assert.strictEqual(closed.discrepancyCents, 75)
    assert.ok(closed.closedAt, 'closedAt set')
    assert.strictEqual(closed.closedBy, cashierId)
    assert.strictEqual(closed.closeNote, 'End of day')
  })

  await test('3. Discrepancy (short or over) does not prevent shift closure', () => {
    cashService.openShift(cashierActor, 10000, 'Short drawer')
    const short = cashService.closeShift(cashierActor, 9900, 'Short by 100')
    assert.strictEqual(short.status, 'closed')
    assert.strictEqual(short.discrepancyCents, -100)
    cashService.openShift(cashierActor, 5000, 'Over drawer')
    const over = cashService.closeShift(cashierActor, 5100, 'Over by 100')
    assert.strictEqual(over.discrepancyCents, 100)
  })

  await test('4. Duplicate active shift for same cashier+branch is rejected', () => {
    cashService.openShift(cashierActor, 10000, 'First shift')
    expectCode(() => {
      cashService.openShift(cashierActor, 10000, 'Second shift')
    }, 'VALIDATION_ERROR')
    closeIfActive(cashierActor)
  })

  await test('5. Schema-level unique index rejects a duplicate open row', () => {
    cashService.openShift(cashierActor, 10000, 'Index check')
    let thrown = null
    try {
      sqliteAdapter.execute(
        `INSERT INTO cash_shifts
          (shift_no, cashier_user_id, cashier_name, branch_id, status, opening_cash_cents, expected_cash_cents)
         VALUES ('SHIFT-RAW-DUP', ?, 'Cashier One', ?, 'open', 0, 0)`,
        [cashierId, branch1],
      )
    } catch (error) {
      thrown = error
    }
    assert.ok(thrown, 'raw duplicate open shift must violate the unique index')
    assert.match(String(thrown.message), /UNIQUE constraint failed/i)
    closeIfActive(cashierActor)
  })

  await test('6. Closing without an open shift is rejected', () => {
    expectCode(() => {
      cashService.closeShift(cashierActor, 0, 'No shift')
    }, 'NOT_FOUND')
  })

  await test('7. getActiveShift returns the open shift', () => {
    const opened = cashService.openShift(cashierActor, 20000, 'Active check')
    const active = cashService.getActiveShift(cashierActor)
    assert.ok(active, 'active shift should exist')
    assert.strictEqual(active.id, opened.id)
    assert.strictEqual(active.status, 'open')
    closeIfActive(cashierActor)
  })

  await test('8. getShift retrieves a shift by id with branch access; listShifts includes it', () => {
    const opened = cashService.openShift(cashierActor, 30000, 'By id')
    const fetched = cashService.getShift(cashierActor, opened.id)
    assert.ok(fetched)
    assert.strictEqual(fetched.shiftNo, opened.shiftNo)
    const list = cashService.listShifts(cashierActor)
    assert.ok(list.some((s) => s.id === opened.id))
    closeIfActive(cashierActor)
  })

  // ------------------------------------------------------------------
  // Cash movements
  // ------------------------------------------------------------------

  await test('9. Cash-in movement increases drawer balance', () => {
    const shift = cashService.openShift(cashierActor, 10000, 'Movement test')
    const movement = cashService.recordCashMovement(
      cashierActor,
      shift.id,
      'cash_in',
      5000,
      null,
      null,
      'Float top-up',
    )
    assert.strictEqual(movement.movementType, 'cash_in')
    assert.strictEqual(movement.amountCents, 5000)
    assert.strictEqual(movement.balanceAfterCents, 15000)
    assert.strictEqual(movement.reason, 'Float top-up')
    closeIfActive(cashierActor)
  })

  await test('10. Cash-out movement decreases drawer balance (sign normalised)', () => {
    const shift = cashService.openShift(cashierActor, 10000, 'Cash out')
    cashService.recordCashMovement(cashierActor, shift.id, 'cash_in', 5000, null, null, 'in')
    const movement = cashService.recordCashMovement(
      cashierActor,
      shift.id,
      'cash_out',
      2000,
      null,
      null,
      'Petty cash',
    )
    assert.strictEqual(movement.amountCents, -2000)
    assert.strictEqual(movement.balanceAfterCents, 13000)
    closeIfActive(cashierActor)
  })

  await test('11. Movements on a closed shift are rejected', () => {
    const shift = cashService.openShift(cashierActor, 10000, 'To close')
    cashService.closeShift(cashierActor, 10000, 'Done')
    expectCode(() => {
      cashService.recordCashMovement(
        cashierActor,
        shift.id,
        'cash_in',
        1000,
        null,
        null,
        'After close',
      )
    }, 'VALIDATION_ERROR')
  })

  await test('12. Zero/negative amount and missing reason are rejected', () => {
    const shift = cashService.openShift(cashierActor, 10000, 'Validation')
    expectCode(() => {
      cashService.recordCashMovement(cashierActor, shift.id, 'cash_in', 0, null, null, 'zero')
    }, 'VALIDATION_ERROR')
    expectCode(() => {
      cashService.recordCashMovement(cashierActor, shift.id, 'cash_in', 100, null, null, '   ')
    }, 'VALIDATION_ERROR')
    // Cashiers cannot record adjustments; only managers may.
    expectCode(() => {
      cashService.recordCashMovement(cashierActor, shift.id, 'adjustment', -500, null, null, 'correction')
    }, 'VALIDATION_ERROR')
    closeIfActive(cashierActor)

    const managerShift = cashService.openShift(managerActor, 10000, 'Manager adjustment')
    const neg = cashService.recordCashMovement(managerActor, managerShift.id, 'adjustment', -500, null, null, 'correction')
    assert.strictEqual(neg.amountCents, -500)
    closeIfActive(managerActor)
  })

  await test('13. Invalid movement type or system-only sale_deposit is rejected', () => {
    const shift = cashService.openShift(cashierActor, 10000, 'Bad type')
    expectCode(() => {
      cashService.recordCashMovement(cashierActor, shift.id, 'bogus', 1000, null, null, 'x')
    }, 'VALIDATION_ERROR')
    expectCode(() => {
      cashService.recordCashMovement(cashierActor, shift.id, 'sale_deposit', 1000, null, null, 'manual sale')
    }, 'VALIDATION_ERROR')
    closeIfActive(cashierActor)
  })

  await test('14. getShiftCashSummary aggregates movement categories', () => {
    const shift = cashService.openShift(cashierActor, 10000, 'Summary')
    cashService.recordCashMovement(cashierActor, shift.id, 'cash_in', 3000, null, null, 'in')
    cashService.recordCashMovement(cashierActor, shift.id, 'cash_out', 1000, null, null, 'out')
    cashService.recordCashMovement(cashierActor, shift.id, 'float_top_up', 2000, null, null, 'float')
    const summary = cashService.getShiftCashSummary(cashierActor, shift.id)
    assert.strictEqual(summary.openingCashCents, 10000)
    assert.strictEqual(summary.cashInCents, 3000)
    assert.strictEqual(summary.cashOutCents, 1000)
    assert.strictEqual(summary.floatTopUpCents, 2000)
    assert.strictEqual(summary.movementCount, 3)
    assert.strictEqual(summary.expectedCashCents, 14000) // 10000 + 3000 - 1000 + 2000
    assert.strictEqual(cashService.expectedCashForShift(shift.id), 14000)
    closeIfActive(cashierActor)
  })

  // ------------------------------------------------------------------
  // POS integration: cash vs card vs LankaQR
  // ------------------------------------------------------------------

  await test('15. Cash sale links to shift and deposits to the drawer', () => {
    const shift = cashService.openShift(cashierActor, 10000, 'POS cash')
    const sale = posSalesService.createPosSale(
      {
        idempotencyKey: 'pos-cash-key-1',
        orderType: 'takeaway',
        paymentMethod: 'cash',
        terminalId: 'TERM-01',
        total: 50,
        tenderedAmount: 50,
        lines: [{ name: 'Cash Item', unitPrice: 50, quantity: 1, modifiers: [] }],
      },
      cashierActor,
    )
    assert.strictEqual(sale.paymentMethod, 'cash')
    const saleRow = sqliteAdapter.queryOne('SELECT total_cents, shift_id FROM pos_sales WHERE id = ?', [sale.id])
    assert.strictEqual(saleRow.total_cents, 5000)
    assert.strictEqual(saleRow.shift_id, shift.id)
    const summary = cashService.getShiftCashSummary(cashierActor, shift.id)
    assert.strictEqual(summary.cashSalesCents, 5000)
    assert.strictEqual(summary.expectedCashCents, 15000)
    closeIfActive(cashierActor)
  })

  await test('16. Card sale does not deposit to the drawer', () => {
    const shift = cashService.openShift(cashierActor, 10000, 'POS card')
    const sale = posSalesService.createPosSale(
      {
        idempotencyKey: 'pos-card-key-1',
        orderType: 'takeaway',
        paymentMethod: 'card',
        paymentReference: 'CARD-REF-1',
        terminalId: 'TERM-01',
        total: 50,
        tenderedAmount: 50,
        lines: [{ name: 'Card Item', unitPrice: 50, quantity: 1, modifiers: [] }],
      },
      cashierActor,
    )
    assert.strictEqual(sale.paymentMethod, 'card')
    const summary = cashService.getShiftCashSummary(cashierActor, shift.id)
    assert.strictEqual(summary.cashSalesCents, 0)
    assert.strictEqual(summary.expectedCashCents, 10000)
    closeIfActive(cashierActor)
  })

  await test('17. LankaQR sale does not deposit to the drawer', () => {
    const shift = cashService.openShift(cashierActor, 10000, 'POS LankaQR')
    const sale = posSalesService.createPosSale(
      {
        idempotencyKey: 'pos-qr-key-1',
        orderType: 'takeaway',
        paymentMethod: 'lanka-qr',
        paymentReference: 'QR-REF-1',
        terminalId: 'TERM-01',
        total: 50,
        tenderedAmount: 50,
        lines: [{ name: 'QR Item', unitPrice: 50, quantity: 1, modifiers: [] }],
      },
      cashierActor,
    )
    assert.strictEqual(sale.paymentMethod, 'lanka-qr')
    const summary = cashService.getShiftCashSummary(cashierActor, shift.id)
    assert.strictEqual(summary.cashSalesCents, 0)
    assert.strictEqual(summary.expectedCashCents, 10000)
    closeIfActive(cashierActor)
  })

  await test('18. Duplicate POS request (idempotency) does not double the deposit', () => {
    const shift = cashService.openShift(cashierActor, 10000, 'Idempotent')
    const key = 'pos-idem-key-1'
    const payload = {
      idempotencyKey: key,
      orderType: 'dine-in',
      paymentMethod: 'cash',
      total: 40,
      tenderedAmount: 40,
      lines: [{ name: 'Idem Item', unitPrice: 40, quantity: 1, modifiers: [] }],
    }
    const sale1 = posSalesService.createPosSale(payload, cashierActor)
    const sale2 = posSalesService.createPosSale(payload, cashierActor)
    assert.strictEqual(sale1.id, sale2.id, 'replay returns the same sale')
    const summary = cashService.getShiftCashSummary(cashierActor, shift.id)
    assert.strictEqual(summary.cashSalesCents, 4000, 'deposit recorded once')
    assert.strictEqual(summary.movementCount, 1, 'only one sale_deposit movement')
    closeIfActive(cashierActor)
  })

  await test('19. POS cash sale without an open shift is rejected; card still completes', () => {
    // No active shift for this cashier right now.
    expectCode(() => {
      posSalesService.createPosSale(
        {
          idempotencyKey: 'pos-noshift-key-1',
          orderType: 'takeaway',
          paymentMethod: 'cash',
          total: 30,
          tenderedAmount: 30,
          lines: [{ name: 'No Shift Item', unitPrice: 30, quantity: 1, modifiers: [] }],
        },
        cashierActor,
      )
    }, 'VALIDATION_ERROR')
    const cardSale = posSalesService.createPosSale(
      {
        idempotencyKey: 'pos-noshift-card-key-1',
        orderType: 'takeaway',
        paymentMethod: 'card',
        total: 30,
        tenderedAmount: 30,
        lines: [{ name: 'No Shift Card Item', unitPrice: 30, quantity: 1, modifiers: [] }],
      },
      cashierActor,
    )
    assert.strictEqual(cardSale.paymentMethod, 'card')
    const row = sqliteAdapter.queryOne('SELECT shift_id FROM pos_sales WHERE id = ?', [cardSale.id])
    assert.strictEqual(row.shift_id, null, 'unattributed card sale has no shift')
  })

  // ------------------------------------------------------------------
  // Refund payouts
  // ------------------------------------------------------------------

  await test('20. Cash refund payout decreases drawer; card payout does not', () => {
    const shift = cashService.openShift(managerActor, 10000, 'Refund payout')
    const sale = posSalesService.createPosSale(
      {
        idempotencyKey: 'refund-src-key-1',
        orderType: 'takeaway',
        paymentMethod: 'cash',
        total: 50,
        tenderedAmount: 50,
        lines: [{ name: 'Refund Src', unitPrice: 50, quantity: 1, modifiers: [] }],
      },
      managerActor,
    )
    const cashRefund = refunds.createRefund(managerToken, {
      saleId: sale.id,
      reason: 'Customer returned item',
      amount: 20,
      refundPaymentMethod: 'cash',
    })
    assert.strictEqual(cashRefund.refundPaymentMethod, 'cash')
    let summary = cashService.getShiftCashSummary(managerActor, shift.id)
    assert.strictEqual(summary.refundPayoutCents, 2000)
    assert.strictEqual(summary.expectedCashCents, 10000 + 5000 - 2000)

    const cardRefund = refunds.createRefund(managerToken, {
      saleId: sale.id,
      reason: 'Partial card payout',
      amount: 10,
      refundPaymentMethod: 'card',
    })
    assert.strictEqual(cardRefund.refundPaymentMethod, 'card')
    summary = cashService.getShiftCashSummary(managerActor, shift.id)
    assert.strictEqual(summary.refundPayoutCents, 2000, 'card payout leaves drawer alone')
    assert.strictEqual(summary.expectedCashCents, 10000 + 5000 - 2000)
    closeIfActive(managerActor)
  })

  // ------------------------------------------------------------------
  // Branch isolation / permissions
  // ------------------------------------------------------------------

  await test('21. Branch isolation blocks cross-branch shift access', () => {
    const shift2 = cashService.openShift(cashier2Actor, 15000, 'Branch 2 shift')
    assert.strictEqual(shift2.branchId, branch2)
    expectCode(() => {
      cashService.getShift(cashierActor, shift2.id)
    }, 'FORBIDDEN')
    expectCode(() => {
      cashService.recordCashMovement(cashierActor, shift2.id, 'cash_in', 100, null, null, 'cross branch')
    }, 'FORBIDDEN')
    const listed = cashService.listShifts(cashierActor)
    assert.ok(!listed.some((s) => s.id === shift2.id), 'branch 1 actor must not list branch 2 shifts')
    closeIfActive(cashier2Actor)
  })

  await test('22. Waiter without cash/shift permissions is refused everywhere', () => {
    expectCode(() => {
      cashService.openShift(waiterActor, 10000, 'Unauthorized open')
    }, 'FORBIDDEN')
    expectCode(() => {
      cashService.listShifts(waiterActor)
    }, 'FORBIDDEN')
    const shift = cashService.openShift(cashierActor, 10000, 'Perm check')
    expectCode(() => {
      cashService.recordCashMovement(waiterActor, shift.id, 'cash_in', 1000, null, null, 'x')
    }, 'FORBIDDEN')
    closeIfActive(cashierActor)
  })

  await test('23. Transaction rollback leaves no movement, balance or audit on failure', () => {
    const shift = cashService.openShift(cashierActor, 10000, 'Rollback')
    sqliteAdapter.execute(
      `CREATE TEMP TRIGGER fail_cash_audit BEFORE INSERT ON audit_logs
       WHEN NEW.action = 'cash.cash_in'
       BEGIN SELECT RAISE(ABORT, 'simulated audit failure'); END`,
    )
    let thrown = null
    try {
      cashService.recordCashMovement(cashierActor, shift.id, 'cash_in', 5000, null, null, 'must roll back')
    } catch (error) {
      thrown = error
    } finally {
      sqliteAdapter.execute('DROP TRIGGER IF EXISTS temp.fail_cash_audit')
    }
    assert.ok(thrown, 'expected the simulated failure to surface')
    const count = sqliteAdapter.queryOne(
      'SELECT COUNT(*) AS count FROM cash_movements WHERE shift_id = ?',
      [shift.id],
    ).count
    assert.strictEqual(count, 0, 'movement must roll back with the audit failure')
    assert.strictEqual(cashService.expectedCashForShift(shift.id), 10000)
    closeIfActive(cashierActor)
  })

  await test('24. Closing shift records audit entry with discrepancy', () => {
    cashService.openShift(cashierActor, 7000, 'Audit close')
    cashService.closeShift(cashierActor, 7050, 'Audit note')
    const audits = sqliteAdapter.query(
      "SELECT * FROM audit_logs WHERE action = 'shift.closed' AND module = 'cash' ORDER BY id DESC LIMIT 1",
    )
    assert.ok(audits.length >= 1, 'shift.closed audit entry should exist')
    const after = JSON.parse(audits[0].after_json)
    assert.strictEqual(after.discrepancy, 50)
    assert.strictEqual(after.note, 'Audit note')
  })

  await test('25. cash_movements are append-only (update/delete rejected)', () => {
    const shift = cashService.openShift(cashierActor, 10000, 'Append only')
    const movement = cashService.recordCashMovement(cashierActor, shift.id, 'cash_in', 1000, null, null, 'keep')
    let updateFailed = false
    let deleteFailed = false
    try {
      sqliteAdapter.execute('UPDATE cash_movements SET amount_cents = 9999 WHERE id = ?', [movement.id])
    } catch (error) {
      updateFailed = /append-only/i.test(String(error.message))
    }
    try {
      sqliteAdapter.execute('DELETE FROM cash_movements WHERE id = ?', [movement.id])
    } catch (error) {
      deleteFailed = /cannot be deleted/i.test(String(error.message))
    }
    assert.ok(updateFailed, 'UPDATE must be rejected by trigger')
    assert.ok(deleteFailed, 'DELETE must be rejected by trigger')
    closeIfActive(cashierActor)
  })

  dbModule.closeDatabase()

  console.log('Cash management test results')
  console.log('----------------------------')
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
