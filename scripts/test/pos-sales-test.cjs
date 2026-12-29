const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const auth = require('../../dist-electron/services/auth-service.js')
const pos = require('../../dist-electron/services/pos-sales-service.js')
const products = require('../../dist-electron/services/products-service.js')
const settings = require('../../dist-electron/services/settings-service.js')
const cashService = require('../../dist-electron/services/cash-service.js')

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

function sale(overrides = {}) {
  return {
    orderType: 'takeaway',
    paymentMethod: 'cash',
    subtotal: 0.3,
    serviceCharge: 0,
    taxAmount: 0,
    discountAmount: 0,
    total: 0.3,
    tenderedAmount: 1,
    terminalId: 'TERM-01',
    lines: [{ name: 'Ten cent item', unitPrice: 0.1, quantity: 3, modifiers: [] }],
    ...overrides,
  }
}

async function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_pos_tests', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const db = dbModule.openDatabase(path.join(root, 'pos.db'))
  dbModule.runMigrations(db)
  dbModule.runSeeds(db, { includeDemo: true })

  const owner = auth.setupOwner({
    username: 'pos_owner',
    fullName: 'POS Owner',
    password: 'PosOwnerPass123!',
  })
  const token = auth.login('pos_owner', 'PosOwnerPass123!').token
  const actor = auth.validateSession(token)
  assert.equal(owner.username, 'pos_owner')
  // These cases exercise money, numbering and audit rules, not the default bill.
  settings.updateSettings(
    { 'billing.taxEnabled': false, 'billing.serviceChargeEnabled': false },
    actor,
  )
  // Cash sales require an active cashier shift; these cases exercise money,
  // numbering and audit rules, so keep one shift open for the whole run.
  cashService.openShift(actor, 50000, 'POS sales test shift', 1)

  await test('1. Money is stored as whole cents and returned as rupees', () => {
    const created = pos.createPosSale(sale(), actor)
    assert.equal(created.total, 0.3, 'renderer keeps receiving rupees')

    const row = sqliteAdapter.queryOne(
      `SELECT subtotal_cents, total_cents, tendered_amount_cents, change_amount_cents
         FROM pos_sales WHERE id = ?`,
      [created.id],
    )
    assert.equal(row.subtotal_cents, 30)
    assert.equal(row.total_cents, 30)
    assert.equal(row.tendered_amount_cents, 100)
    assert.equal(row.change_amount_cents, 70)

    const line = sqliteAdapter.queryOne(
      'SELECT unit_price_cents, line_total_cents FROM pos_sale_lines WHERE sale_id = ?',
      [created.id],
    )
    assert.equal(line.unit_price_cents, 10)
    assert.equal(line.line_total_cents, 30)
  })

  await test('2. A large rupee amount round-trips without drift', () => {
    const created = pos.createPosSale(
      sale({
        subtotal: 1250.5,
        total: 1250.5,
        tenderedAmount: 1300,
        lines: [{ name: 'Rice packet', unitPrice: 1250.5, quantity: 1, modifiers: [] }],
      }),
      actor,
    )
    const row = sqliteAdapter.queryOne(
      'SELECT total_cents, change_amount_cents FROM pos_sales WHERE id = ?',
      [created.id],
    )
    assert.equal(row.total_cents, 125050)
    assert.equal(row.change_amount_cents, 4950)
    assert.equal(created.total, 1250.5)
  })

  await test('3. Cash tendered below the total is rejected', () => {
    expectCode(() => pos.createPosSale(sale({ tenderedAmount: 0.2 }), actor), 'VALIDATION_ERROR')
  })

  await test('4. Receipt numbers never collide and carry the branch prefix', () => {
    const numbering = require('../../dist-electron/services/numbering.js')
    const numbers = new Set()
    for (let index = 0; index < 10000; index += 1) {
      numbers.add(numbering.nextReceiptNo())
    }
    assert.equal(numbers.size, 10000, '10,000 numbers must all differ')
    for (const value of numbers) {
      assert.match(value, /^BR1-TERM-01-\d{6}$/)
    }
    const created = pos.createPosSale(sale({ total: 0.3, tenderedAmount: 1 }), actor)
    assert.match(created.receiptNo, /^BR1-TERM-01-\d{6}$/)
  })

  await test('5. A rejected sale does not consume a number', () => {
    const before = sqliteAdapter.queryOne(
      "SELECT value FROM counters WHERE name = 'receipt'",
    ).value
    expectCode(() => pos.createPosSale(sale({ tenderedAmount: 0.1 }), actor), 'VALIDATION_ERROR')
    const after = sqliteAdapter.queryOne(
      "SELECT value FROM counters WHERE name = 'receipt'",
    ).value
    assert.equal(after, before)
  })

  await test('6. The backend rejects a tampered total', () => {
    let thrown = null
    try {
      pos.createPosSale(sale({ total: 0.1 }), actor)
    } catch (error) {
      thrown = error
    }
    assert.ok(thrown)
    assert.equal(thrown.code, 'VALIDATION_ERROR')
    assert.equal(thrown.message, 'The total has changed. Please review the bill.')
  })

  await test('7. Tax on: the backend computes tax and ignores the screen breakdown', () => {
    settings.updateSettings({ 'billing.taxEnabled': true, 'billing.taxRate': 10 }, actor)
    const created = pos.createPosSale(
      sale({
        subtotal: 0,
        taxAmount: 999,
        discountAmount: 50,
        total: 330,
        tenderedAmount: 1000,
        lines: [{ name: 'Rice packet', unitPrice: 100, quantity: 3, modifiers: [] }],
      }),
      actor,
    )
    const row = sqliteAdapter.queryOne(
      'SELECT subtotal_cents, tax_amount_cents, discount_amount_cents, total_cents FROM pos_sales WHERE id = ?',
      [created.id],
    )
    assert.equal(row.subtotal_cents, 30000)
    assert.equal(row.tax_amount_cents, 3000)
    assert.equal(row.discount_amount_cents, 0, 'the screen cannot grant a discount')
    assert.equal(row.total_cents, 33000)
  })

  await test('8. Tax off: no tax is added', () => {
    settings.updateSettings({ 'billing.taxEnabled': false }, actor)
    const created = pos.createPosSale(
      sale({
        total: 300,
        tenderedAmount: 500,
        lines: [{ name: 'Rice packet', unitPrice: 100, quantity: 3, modifiers: [] }],
      }),
      actor,
    )
    const row = sqliteAdapter.queryOne(
      'SELECT tax_amount_cents, total_cents FROM pos_sales WHERE id = ?',
      [created.id],
    )
    assert.equal(row.tax_amount_cents, 0)
    assert.equal(row.total_cents, 30000)
  })

  await test('9. Each cash rounding mode is applied', () => {
    const expectations = { none: 100.5, up: 101, down: 100, nearest: 101 }
    for (const [mode, expected] of Object.entries(expectations)) {
      settings.updateSettings({ 'billing.cashRounding': mode }, actor)
      const created = pos.createPosSale(
        sale({
          total: expected,
          tenderedAmount: 500,
          lines: [{ name: 'Half rupee item', unitPrice: 100.5, quantity: 1, modifiers: [] }],
        }),
        actor,
      )
      assert.equal(created.total, expected, `rounding ${mode}`)
    }
    settings.updateSettings({ 'billing.cashRounding': 'none' }, actor)
  })

  await test('10. Audit is written with the sale, and not for a rejected one', () => {
    const before = sqliteAdapter.queryOne(
      "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'pos.sale.completed'",
    ).count
    const created = pos.createPosSale(sale({ total: 0.3, tenderedAmount: 1 }), actor)
    const after = sqliteAdapter.queryOne(
      "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'pos.sale.completed'",
    ).count
    assert.equal(after, before + 1)
    const entry = sqliteAdapter.queryOne(
      "SELECT record_ref FROM audit_logs WHERE action = 'pos.sale.completed' ORDER BY id DESC LIMIT 1",
    )
    assert.equal(entry.record_ref, String(created.id))

    expectCode(() => pos.createPosSale(sale({ total: 9 }), actor), 'VALIDATION_ERROR')
    const unchanged = sqliteAdapter.queryOne(
      "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'pos.sale.completed'",
    ).count
    assert.equal(unchanged, after, 'a failed sale must not log')
  })

  await test('11. Sizes and options are priced by the backend', () => {
    const burger = products.createProduct(
      {
        name: 'QA Burger',
        code: 'QA-BURGER-1',
        price: 20,
        image: '',
        categoryKey: 'hot-dishes',
        variants: [
          { name: 'Single', priceDelta: 0 },
          { name: 'Double', priceDelta: 5 },
        ],
        optionGroups: [
          {
            name: 'Extras',
            minSelect: 1,
            maxSelect: 2,
            choices: [
              { name: 'Extra cheese', priceDelta: 1.5 },
              { name: 'No onion', priceDelta: 0 },
            ],
          },
        ],
      },
      actor,
    )
    const doubleId = burger.variants.find((variant) => variant.name === 'Double').id
    const cheeseId = burger.optionGroups[0].choices.find((choice) => choice.name === 'Extra cheese').id
    const line = {
      productId: burger.uid,
      name: burger.name,
      unitPrice: 26.5,
      quantity: 1,
      modifiers: [],
      variantId: doubleId,
      optionChoiceIds: [cheeseId],
    }

    const created = pos.createPosSale(
      sale({ total: 26.5, tenderedAmount: 30, lines: [line] }),
      actor,
    )
    const stored = sqliteAdapter.queryOne(
      'SELECT unit_price_cents, modifiers_json FROM pos_sale_lines WHERE sale_id = ?',
      [created.id],
    )
    assert.equal(stored.unit_price_cents, 2650, 'base 20 + double 5 + cheese 1.5')
    assert.deepEqual(JSON.parse(stored.modifiers_json), ['Double', 'Extra cheese'])

    expectCode(
      () =>
        pos.createPosSale(
          sale({ total: 21.5, tenderedAmount: 30, lines: [{ ...line, unitPrice: 21.5 }] }),
          actor,
        ),
      'PRICE_CHANGED',
    )
    expectCode(
      () =>
        pos.createPosSale(
          sale({ total: 25, tenderedAmount: 30, lines: [{ ...line, unitPrice: 25, optionChoiceIds: [] }] }),
          actor,
        ),
      'VALIDATION_ERROR',
    )
  })

  await test('12. Refunds are separate records and never exceed the bill', () => {
    const refunds = require('../../dist-electron/services/refund-service.js')
    const created = pos.createPosSale(
      sale({
        total: 10,
        tenderedAmount: 20,
        lines: [{ name: 'Refund item', unitPrice: 10, quantity: 1, modifiers: [] }],
      }),
      actor,
    )
    expectCode(() => refunds.createRefund(token, { saleId: created.id, reason: '' }), 'VALIDATION_ERROR')

    const partial = refunds.createRefund(token, { saleId: created.id, amount: 4, reason: 'Cold food' })
    assert.equal(partial.amount, 4)
    assert.equal(partial.saleId, created.id)
    assert.equal(partial.reason, 'Cold food')

    const rest = refunds.createRefund(token, { saleId: created.id, reason: 'Rest of it' })
    assert.equal(rest.amount, 6, 'the remaining amount is refunded')
    assert.equal(
      sqliteAdapter.queryOne('SELECT payment_status FROM pos_sales WHERE id = ?', [created.id]).payment_status,
      'refunded',
    )
    expectCode(() => refunds.createRefund(token, { saleId: created.id, reason: 'Again' }), 'VALIDATION_ERROR')

    assert.equal(
      sqliteAdapter.queryOne('SELECT total_cents FROM pos_sales WHERE id = ?', [created.id]).total_cents,
      1000,
      'the original sale is never edited',
    )
    assert.equal(refunds.listRefunds(token, { saleId: created.id }).length, 2)
  })

  dbModule.closeDatabase()

  console.log('\nPOS sales test results')
  console.log('----------------------')
  for (const result of results) {
    console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name}`)
    if (!result.ok) console.log(`       ${result.error}`)
  }
  const failures = results.filter((result) => !result.ok).length
  console.log(`\n${results.length - failures}/${results.length} checks passed`)
  process.exitCode = failures === 0 ? 0 : 1
}

main().catch((error) => {
  console.error('POS sales test setup failed:', error)
  process.exitCode = 1
})
