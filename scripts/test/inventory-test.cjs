const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const auth = require('../../dist-electron/services/auth-service.js')
const inventory = require('../../dist-electron/services/inventory-service.js')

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

function itemInput(overrides = {}) {
  return {
    sku: 'RM-100',
    name: 'Basmati Rice',
    category: 'Raw Materials',
    unit: 'kg',
    stockTracked: true,
    stockQty: 10,
    reorderLevel: 3,
    ...overrides,
  }
}

async function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_inventory_tests', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const db = dbModule.openDatabase(path.join(root, 'inventory.db'))
  dbModule.runMigrations(db)
  dbModule.runSeeds(db, { includeDemo: true })

  auth.setupOwner({
    username: 'stock_owner',
    fullName: 'Stock Owner',
    password: 'StockOwnerPass123!',
  })
  const actor = auth.validateSession(auth.login('stock_owner', 'StockOwnerPass123!').token)

  await test('1. Seed grants inventory.manage to the owner role', () => {
    const row = sqliteAdapter.queryOne(
      `SELECT 1 AS found
         FROM role_permissions rp
         JOIN roles r ON r.id = rp.role_id
         JOIN permissions p ON p.id = rp.permission_id
        WHERE r.key = 'owner' AND p.key = 'inventory.manage'`,
    )
    assert.ok(row?.found)
    assert.deepEqual(inventory.listInventoryItems(actor), [])
  })

  await test('2. Creating an item persists it with decimal quantities and an audit entry', () => {
    const before = sqliteAdapter.queryOne(
      "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'inventory.created'",
    ).count
    const created = inventory.createInventoryItem(
      itemInput({ stockQty: 12.5, reorderLevel: 4.25 }),
      actor,
    )
    assert.equal(created.sku, 'RM-100')
    assert.equal(created.stockQty, 12.5)
    assert.equal(created.reorderLevel, 4.25)
    assert.equal(created.stockTracked, true)
    const stored = sqliteAdapter.queryOne('SELECT * FROM inventory_items WHERE id = ?', [created.id])
    assert.equal(stored.stock_qty, 12.5)
    assert.ok(stored.uid)
    const after = sqliteAdapter.queryOne(
      "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'inventory.created'",
    ).count
    assert.equal(after, before + 1)
  })

  await test('3. Invalid items and duplicate SKUs are rejected', () => {
    expectCode(() => inventory.createInventoryItem({ ...itemInput(), sku: '' }, actor), 'VALIDATION_ERROR')
    expectCode(() => inventory.createInventoryItem({ ...itemInput(), name: '  ' }, actor), 'VALIDATION_ERROR')
    expectCode(
      () => inventory.createInventoryItem(itemInput({ stockQty: -1 }), actor),
      'VALIDATION_ERROR',
    )
    expectCode(
      () => inventory.createInventoryItem(itemInput({ sku: 'rm-100', name: 'Duplicate' }), actor),
      'VALIDATION_ERROR',
    )
  })

  await test('4. Updating an item changes its fields and records the change', () => {
    const item = inventory.listInventoryItems(actor).find((row) => row.sku === 'RM-100')
    assert.ok(item)
    const before = sqliteAdapter.queryOne(
      "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'inventory.updated'",
    ).count
    const updated = inventory.updateInventoryItem(
      item.id,
      itemInput({ name: 'Basmati Rice 5kg', stockQty: 7.75, reorderLevel: 5 }),
      actor,
    )
    assert.equal(updated.name, 'Basmati Rice 5kg')
    assert.equal(updated.stockQty, 7.75)
    assert.equal(updated.reorderLevel, 5)
    assert.ok(updated.updatedAt >= item.updatedAt)
    const after = sqliteAdapter.queryOne(
      "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'inventory.updated'",
    ).count
    assert.equal(after, before + 1)
  })

  await test('5. Untracked items zero their quantities', () => {
    const item = inventory.listInventoryItems(actor).find((row) => row.sku === 'RM-100')
    const updated = inventory.updateInventoryItem(
      item.id,
      itemInput({ stockTracked: false, stockQty: 99, reorderLevel: 99 }),
      actor,
    )
    assert.equal(updated.stockTracked, false)
    assert.equal(updated.stockQty, 0)
    assert.equal(updated.reorderLevel, 0)
  })

  await test('6. Removing an item deletes it and records the deletion', () => {
    const item = inventory.listInventoryItems(actor).find((row) => row.sku === 'RM-100')
    const before = sqliteAdapter.queryOne(
      "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'inventory.deleted'",
    ).count
    const result = inventory.removeInventoryItem(item.id, actor)
    assert.deepEqual(result, { deleted: true, id: item.id })
    assert.equal(
      inventory.listInventoryItems(actor).some((row) => row.id === item.id),
      false,
    )
    const after = sqliteAdapter.queryOne(
      "SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'inventory.deleted'",
    ).count
    assert.equal(after, before + 1)
    expectCode(() => inventory.removeInventoryItem(item.id, actor), 'NOT_FOUND')
  })

  await test('7. A disabled inventory feature blocks writes but allows reads', () => {
    sqliteAdapter.execute("UPDATE feature_definitions SET enabled = 0 WHERE key = 'inventory'")
    try {
      expectCode(() => inventory.createInventoryItem(itemInput(), actor), 'FEATURE_DISABLED')
      assert.deepEqual(inventory.listInventoryItems(actor), [])
    } finally {
      sqliteAdapter.execute("UPDATE feature_definitions SET enabled = 1 WHERE key = 'inventory'")
    }
  })

  await test('8. Preview does not require a session', () => {
    const created = inventory.createInventoryItem(itemInput({ sku: 'PREVIEW-1' }), actor)
    assert.ok(inventory.previewInventoryItems().some((row) => row.id === created.id))
  })

  dbModule.closeDatabase()

  console.log('\nInventory test results')
  console.log('----------------------')
  for (const result of results) {
    console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name}`)
    if (!result.ok) console.log(`       ${result.error}`)
  }
  const failures = results.filter((result) => !result.ok).length
  console.log(`\n${results.length - failures}/${results.length} checks passed`)
  process.exitCode = failures === 0 ? 0 : 1
}

main()
