const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const auth = require('../../dist-electron/services/auth-service.js')
const pos = require('../../dist-electron/services/pos-sales-service.js')
const refunds = require('../../dist-electron/services/refund-service.js')
const numbering = require('../../dist-electron/services/numbering.js')
const settings = require('../../dist-electron/services/settings-service.js')
const cashService = require('../../dist-electron/services/cash-service.js')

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

function idemSale(idempotencyKey, overrides = {}) {
  return {
    idempotencyKey,
    orderType: 'takeaway',
    paymentMethod: 'cash',
    total: 100,
    tenderedAmount: 100,
    terminalId: 'TERM-01',
    lines: [{ name: 'Idempotent item', unitPrice: 100, quantity: 1, modifiers: [] }],
    ...overrides,
  }
}

async function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_production_regression', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const dbPath = path.join(root, 'regression.db')
  const db = dbModule.openDatabase(dbPath)
  dbModule.runMigrations(db)
  dbModule.runSeeds(db)

  const owner = auth.setupOwner({
    username: 'prod_owner',
    fullName: 'Production Owner',
    password: 'ProdOwnerPass123!',
  })
  const ownerActor = { userId: owner.userId, roles: owner.roles, permissions: owner.permissions }
  const token = auth.login('prod_owner', 'ProdOwnerPass123!').token
  settings.updateSettings(
    {
      'billing.taxEnabled': false,
      'billing.serviceChargeEnabled': false,
      'billing.cashRounding': 'none',
    },
    ownerActor,
  )
  const firstBranchId = sqliteAdapter.queryOne('SELECT id FROM branches ORDER BY id LIMIT 1').id
  cashService.openShift(ownerActor, 0, 'Regression owner shift', firstBranchId)

  await test('1. Table order refunds are capped at the paid amount in cents', () => {
    const branchA = sqliteAdapter.queryOne('SELECT id FROM branches ORDER BY id LIMIT 1').id
    const branchB = sqliteAdapter.queryOne('SELECT id FROM branches ORDER BY id DESC LIMIT 1').id
    const inserted = sqliteAdapter.execute(
      `INSERT INTO table_orders
         (order_no, order_type, status, payment_status, payment_method, branch_id)
       VALUES (?, 'dine_in', 'completed', 'paid', 'cash', ?)`,
      ['REG-ORDER-1', branchB],
    )
    const orderId = Number(inserted.lastInsertRowid)
    sqliteAdapter.execute(
      `INSERT INTO order_lines (order_id, name, unit_price_cents, quantity)
       VALUES (?, 'Rice', 10000, 1)`,
      [orderId],
    )

    expectCode(
      () => refunds.createRefund(token, { orderId, amount: 500, reason: 'Over refund' }),
      'VALIDATION_ERROR',
    )
    const partial = refunds.createRefund(token, { orderId, amount: 40, reason: 'Partial refund' })
    assert.equal(partial.amount, 40)
    const row = sqliteAdapter.queryOne('SELECT amount_cents, branch_id FROM refunds WHERE id = ?', [partial.id])
    assert.equal(row.amount_cents, 4000)
    assert.equal(row.branch_id, branchB, 'refund belongs to the source order branch')

    const rest = refunds.createRefund(token, { orderId, reason: 'Rest of bill' })
    assert.equal(rest.amount, 60)
    assert.equal(
      sqliteAdapter.queryOne('SELECT payment_status FROM table_orders WHERE id = ?', [orderId]).payment_status,
      'refunded',
    )
    expectCode(
      () => refunds.createRefund(token, { orderId, amount: 1, reason: 'Once more' }),
      'VALIDATION_ERROR',
    )
    assert.equal(branchA > 0, true)
  })

  await test('2. POS sales reject negative line prices', () => {
    const payload = {
      orderType: 'takeaway',
      paymentMethod: 'cash',
      total: 50,
      tenderedAmount: 100,
      lines: [
        { name: 'Positive item', unitPrice: 100, quantity: 1, modifiers: [] },
        { name: 'Negative item', unitPrice: -50, quantity: 1, modifiers: [] },
      ],
    }
    expectCode(() => pos.createPosSale(payload, ownerActor), 'VALIDATION_ERROR')
    assert.equal(
      sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM pos_sales').count,
      0,
      'no sale is stored',
    )
  })

  await test('3. Branch managers cannot set PINs or unlock accounts in another branch', () => {
    const branchA = sqliteAdapter.queryOne('SELECT id FROM branches ORDER BY id LIMIT 1').id
    const branchB = sqliteAdapter.queryOne('SELECT id FROM branches ORDER BY id DESC LIMIT 1').id
    const manager = auth.createUser(
      {
        username: 'reg_manager_a',
        fullName: 'Branch A Manager',
        password: 'ManagerPass123!',
        roleKeys: ['branch_manager'],
        branchId: branchA,
      },
      ownerActor,
    )
    const cashierB = auth.createUser(
      {
        username: 'reg_cashier_b',
        fullName: 'Branch B Cashier',
        password: 'CashierPass123!',
        roleKeys: ['cashier'],
        branchId: branchB,
      },
      ownerActor,
    )
    auth.setPin(manager.id, '2468', ownerActor)
    const managerIdentity = auth.login('reg_manager_a', 'ManagerPass123!').identity
    expectCode(() => auth.setPin(cashierB.id, '1357', managerIdentity), 'FORBIDDEN')
    expectCode(() => auth.unlockUser(cashierB.id, manager.id, '2468'), 'FORBIDDEN')
  })

  await test('4. A rolled-back transaction does not consume a receipt number', () => {
    const before = sqliteAdapter.queryOne("SELECT value FROM counters WHERE name = 'receipt'")?.value ?? 0
    assert.throws(() =>
      sqliteAdapter.transaction(() => {
        numbering.nextReceiptNo()
        throw new Error('simulated crash')
      }),
    )
    const after = sqliteAdapter.queryOne("SELECT value FROM counters WHERE name = 'receipt'")?.value ?? 0
    assert.equal(after, before, 'the counter is rolled back with the sale')
  })

  const distinctKeys = []

  await test('5. Three identical submissions with one key create one sale', () => {
    const payload = idemSale('idem-three-times')
    const first = pos.createPosSale(payload, ownerActor)
    const counterAfterFirst = sqliteAdapter.queryOne("SELECT value FROM counters WHERE name = 'receipt'").value
    const auditAfterFirst = sqliteAdapter.queryOne(
      "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'pos.sale.completed'",
    ).count

    const second = pos.createPosSale({ ...payload }, ownerActor)
    const third = pos.createPosSale({ ...payload }, ownerActor)

    for (const replay of [second, third]) {
      assert.equal(replay.id, first.id)
      assert.equal(replay.receiptNo, first.receiptNo)
      assert.equal(replay.barcode, first.barcode)
      assert.equal(replay.total, first.total)
    }
    assert.equal(
      sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM pos_sales WHERE idempotency_key = ?', [
        'idem-three-times',
      ]).count,
      1,
    )
    assert.equal(
      sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM bill_barcodes WHERE sale_id = ?', [
        first.id,
      ]).count,
      1,
    )
    assert.equal(
      sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM pos_sale_lines WHERE sale_id = ?', [
        first.id,
      ]).count,
      1,
    )
    assert.equal(sqliteAdapter.queryOne("SELECT value FROM counters WHERE name = 'receipt'").value, counterAfterFirst)
    assert.equal(
      sqliteAdapter.queryOne(
        "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'pos.sale.completed'",
      ).count,
      auditAfterFirst,
    )
  })

  await test('6. Two simultaneous identical requests create one sale', async () => {
    const payload = idemSale('idem-simultaneous')
    const [first, second] = await Promise.all([
      Promise.resolve().then(() => pos.createPosSale(payload, ownerActor)),
      Promise.resolve().then(() => pos.createPosSale({ ...payload }, ownerActor)),
    ])
    assert.equal(first.id, second.id)
    assert.equal(first.receiptNo, second.receiptNo)
    assert.equal(
      sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM pos_sales WHERE idempotency_key = ?', [
        'idem-simultaneous',
      ]).count,
      1,
    )
  })

  await test('7. Reusing a key with different contents returns a clear conflict', () => {
    const before = sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM pos_sales').count
    expectCode(
      () =>
        pos.createPosSale(
          idemSale('idem-three-times', { total: 200, tenderedAmount: 200 }),
          ownerActor,
        ),
      'IDEMPOTENCY_CONFLICT',
    )
    expectCode(
      () =>
        pos.createPosSale(
          idemSale('idem-three-times', {
            lines: [{ name: 'Different item', unitPrice: 100, quantity: 1, modifiers: [] }],
          }),
          ownerActor,
        ),
      'IDEMPOTENCY_CONFLICT',
    )
    assert.equal(sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM pos_sales').count, before)
  })

  await test('8. Branch isolation and actor identity are enforced on replay', () => {
    const branchA = sqliteAdapter.queryOne('SELECT id FROM branches ORDER BY id LIMIT 1').id
    const branchB = sqliteAdapter.queryOne('SELECT id FROM branches ORDER BY id DESC LIMIT 1').id
    const cashierA = auth.createUser(
      {
        username: 'idem_cashier_a',
        fullName: 'Branch A Cashier',
        password: 'CashierPass123!',
        roleKeys: ['cashier'],
        branchId: branchA,
      },
      ownerActor,
    )
    const cashierB = auth.createUser(
      {
        username: 'idem_cashier_b',
        fullName: 'Branch B Cashier',
        password: 'CashierPass123!',
        roleKeys: ['cashier'],
        branchId: branchB,
      },
      ownerActor,
    )
    auth.createUser(
      {
        username: 'idem_cashier_a2',
        fullName: 'Second Branch A Cashier',
        password: 'CashierPass123!',
        roleKeys: ['cashier'],
        branchId: branchA,
      },
      ownerActor,
    )
    const actorA = auth.login('idem_cashier_a', 'CashierPass123!').identity
    const actorA2 = auth.login('idem_cashier_a2', 'CashierPass123!').identity
    const actorB = auth.login('idem_cashier_b', 'CashierPass123!').identity
    cashService.openShift(actorA, 0, 'Branch A shift')
    cashService.openShift(actorB, 0, 'Branch B shift')
    const payload = idemSale('idem-branch-scoped')
    const created = pos.createPosSale(payload, actorA)
    assert.equal(created.total, 100)

    expectCode(() => pos.createPosSale(payload, actorB), 'FORBIDDEN')
    expectCode(() => pos.createPosSale(payload, actorA2), 'IDEMPOTENCY_CONFLICT')
    expectCode(() => pos.createPosSale(payload, ownerActor), 'IDEMPOTENCY_CONFLICT')
    assert.ok(cashierA.id > 0 && cashierB.id > 0)
    assert.equal(
      sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM pos_sales WHERE idempotency_key = ?', [
        'idem-branch-scoped',
      ]).count,
      1,
    )
  })

  await test('9. Two different sales by the same cashier remain distinct', () => {
    const first = pos.createPosSale(idemSale('idem-distinct-1'), ownerActor)
    const second = pos.createPosSale(idemSale('idem-distinct-2'), ownerActor)
    assert.notEqual(first.id, second.id)
    assert.notEqual(first.receiptNo, second.receiptNo)
    assert.notEqual(first.barcode, second.barcode)
    distinctKeys.push(['idem-distinct-1', first.id], ['idem-distinct-2', second.id])
  })

  await test('10. Mid-transaction failure rolls back the key and allows a clean retry', () => {
    const counterBefore = sqliteAdapter.queryOne("SELECT value FROM counters WHERE name = 'receipt'").value
    sqliteAdapter.execute(
      `CREATE TRIGGER test_abort_pos_sale_audit BEFORE INSERT ON audit_logs
         WHEN NEW.module = 'pos'
       BEGIN
         SELECT RAISE(ABORT, 'simulated mid-transaction failure');
       END`,
    )
    let failure = null
    try {
      pos.createPosSale(idemSale('idem-failed-attempt'), ownerActor)
    } catch (error) {
      failure = error
    } finally {
      sqliteAdapter.execute('DROP TRIGGER IF EXISTS test_abort_pos_sale_audit')
    }
    assert.ok(failure, 'the forced failure must propagate')
    assert.equal(
      sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM pos_sales WHERE idempotency_key = ?', [
        'idem-failed-attempt',
      ]).count,
      0,
      'no partial sale is stored',
    )
    assert.equal(
      sqliteAdapter.queryOne("SELECT value FROM counters WHERE name = 'receipt'").value,
      counterBefore,
      'the receipt counter rolls back with the sale',
    )

    const retry = pos.createPosSale(idemSale('idem-failed-attempt'), ownerActor)
    assert.ok(retry.id > 0)
    assert.equal(
      sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM pos_sales WHERE idempotency_key = ?', [
        'idem-failed-attempt',
      ]).count,
      1,
    )
  })

  await test('11. The database unique index rejects a duplicate key', () => {
    const [firstKey, firstId] = distinctKeys[0]
    const [, secondId] = distinctKeys[1]
    let thrown = null
    try {
      sqliteAdapter.execute(
        'UPDATE pos_sales SET idempotency_key = ? WHERE id = ?',
        [firstKey, secondId],
      )
    } catch (error) {
      thrown = error
    }
    assert.ok(thrown, 'duplicate idempotency_key must be rejected by SQLite')
    assert.equal(thrown.code, 'SQLITE_CONSTRAINT_UNIQUE')
    assert.equal(
      sqliteAdapter.queryOne('SELECT idempotency_key FROM pos_sales WHERE id = ?', [secondId])
        .idempotency_key,
      'idem-distinct-2',
    )
    assert.equal(
      sqliteAdapter.queryOne('SELECT idempotency_key FROM pos_sales WHERE id = ?', [firstId])
        .idempotency_key,
      firstKey,
    )
  })

  await test('12. A successful sale replays after app restart even if settings changed', () => {
    const payload = idemSale('idem-after-restart')
    const created = pos.createPosSale(payload, ownerActor)
    settings.updateSettings({ 'billing.taxEnabled': true }, ownerActor)
    dbModule.closeDatabase()

    dbModule.openDatabase(dbPath)
    const replay = pos.createPosSale(payload, ownerActor)
    assert.equal(replay.id, created.id)
    assert.equal(replay.receiptNo, created.receiptNo)
    assert.equal(replay.barcode, created.barcode)
    assert.equal(replay.total, created.total)
    assert.equal(
      sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM pos_sales WHERE idempotency_key = ?', [
        'idem-after-restart',
      ]).count,
      1,
    )
    settings.updateSettings({ 'billing.taxEnabled': false }, ownerActor)
  })

  dbModule.closeDatabase()

  console.log('\nProduction regression test results')
  console.log('---------------------------------')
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
