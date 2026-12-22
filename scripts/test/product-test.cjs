const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const products = require('../../dist-electron/services/products-service.js')

const results = []

async function test(name, work) {
  try {
    await work()
    results.push({ name, ok: true })
  } catch (error) {
    results.push({
      name,
      ok: false,
      error: error instanceof Error ? error.stack || error.message : String(error),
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
  assert.equal(thrown.code, code, thrown.message)
}

function openFresh() {
  const dir = path.join(os.tmpdir(), 'restaurant_pos_product_tests', String(Date.now()))
  fs.mkdirSync(dir, { recursive: true })
  const db = dbModule.openDatabase(path.join(dir, 'branch.db'))
  dbModule.runMigrations(db)
  return db
}

function createActor(userId = 1) {
  return {
    userId,
    permissions: ['menu.manage', 'settings.manage'],
    roles: ['owner'],
  }
}

function createOwnerUser() {
  sqliteAdapter.execute(
    `INSERT INTO users (uid, username, full_name, password_hash, password_salt, is_active, origin, origin_branch_uid, role_keys_json, created_at, updated_at)
     VALUES ('uid-owner', 'owner', 'Owner', 'hash', 'salt', 1, 'branch', 'branch-1', '["owner"]', datetime('now'), datetime('now'))`,
  )
}

async function main() {
  // Seed a default category for product creation tests
  openFresh()
  createOwnerUser()

  // Insert a default category
  sqliteAdapter.execute(
    `INSERT OR IGNORE INTO product_categories (uid, key, name, description, sort_order, is_archived, origin_branch_uid, created_at, updated_at)
     VALUES ('cat-hot-dishes', 'hot-dishes', 'Hot Dishes', 'Hot dishes', 0, 0, 'branch-1', datetime('now'), datetime('now'))`,
  )

  // --------------------------------------------------------------------------
  // 1. Create a valid local product
  // --------------------------------------------------------------------------
  await test('1. Create a valid local product', () => {
    const actor = createActor()
    const result = products.createProduct(
      {
        name: 'Chicken Kottu',
        code: 'KT-201',
        description: 'Spicy chicken kottu roti',
        price: 12.50,
        costPrice: 7.00,
        image: '',
        categoryKey: 'hot-dishes',
        badge: 'New',
        tags: ['chicken', 'spicy'],
        modifiers: [],
        isAvailable: true,
      },
      actor,
    )
    assert.equal(result.name, 'Chicken Kottu')
    assert.equal(result.code, 'KT-201')
    assert.equal(result.price, 12.50) // 12.50 LKR
    assert.equal(result.costPrice, 7.00) // 7.00 LKR
    assert.equal(result.badge, 'New')
    assert.ok(result.uid, 'Product should have a uid')
    // origin_branch_uid defaults to 'local' when sync_connection has no branch_id
    assert.ok(['branch', 'local'].includes(result.origin))
    assert.ok(result.isArchived === 0 || result.isArchived === false)
    assert.ok(result.isAvailable === 1 || result.isAvailable === true)

    // Verify in database
    const row = sqliteAdapter.queryOne('SELECT * FROM products WHERE sku = ?', ['KT-201'])
    assert.ok(row, 'Product should exist in database')
    assert.equal(row.name, 'Chicken Kottu')
    assert.equal(row.price_cents, 1250) // 12.50 LKR * 100 = 1250 cents
    assert.equal(row.cost_price_cents, 700) // 7.00 LKR * 100 = 700 cents
    assert.equal(row.badge, 'New')
  })

  // --------------------------------------------------------------------------
  // 2. Reject missing product name
  // --------------------------------------------------------------------------
  await test('2. Reject missing product name', () => {
    const actor = createActor()
    expectCode(
      () =>
        products.createProduct(
          { name: '', code: 'KT-202', price: 500, image: '', categoryKey: 'hot-dishes' },
          actor,
        ),
      'VALIDATION_ERROR',
    )
  })

  // --------------------------------------------------------------------------
  // 3. Reject missing item code (SKU)
  // --------------------------------------------------------------------------
  await test('3. Reject missing item code', () => {
    const actor = createActor()
    expectCode(
      () =>
        products.createProduct(
          { name: 'Test Item', code: '', price: 500, image: '', categoryKey: 'hot-dishes' },
          actor,
        ),
      'VALIDATION_ERROR',
    )
  })

  // --------------------------------------------------------------------------
  // 4. Reject duplicate SKU
  // --------------------------------------------------------------------------
  await test('4. Reject duplicate SKU', () => {
    const actor = createActor()
    expectCode(
      () =>
        products.createProduct(
          { name: 'Duplicate', code: 'KT-201', price: 500, image: '', categoryKey: 'hot-dishes' },
          actor,
        ),
      'VALIDATION_ERROR',
    )
  })

  // --------------------------------------------------------------------------
  // 5. Reject invalid price (zero)
  // --------------------------------------------------------------------------
  await test('5. Reject zero price', () => {
    const actor = createActor()
    expectCode(
      () =>
        products.createProduct(
          { name: 'Free Item', code: 'KT-203', price: 0, image: '', categoryKey: 'hot-dishes' },
          actor,
        ),
      'VALIDATION_ERROR',
    )
  })

  // --------------------------------------------------------------------------
  // 6. Reject negative price
  // --------------------------------------------------------------------------
  await test('6. Reject negative price', () => {
    const actor = createActor()
    expectCode(
      () =>
        products.createProduct(
          { name: 'Negative Item', code: 'KT-204', price: -1.00, image: '', categoryKey: 'hot-dishes' },
          actor,
        ),
      'VALIDATION_ERROR',
    )
  })

  // --------------------------------------------------------------------------
  // 7. Product without category falls back to default
  // --------------------------------------------------------------------------
  await test('7. Product without category uses default', () => {
    const actor = createActor()
    const result = products.createProduct(
      {
        name: 'No Category Item',
        code: 'KT-205',
        price: 5.00,
        image: '',
      },
      actor,
    )
    assert.ok(result.categoryId, 'Should have a category ID from fallback')
    assert.ok(result.categoryKey, 'Should have a category key from fallback')
  })

  // --------------------------------------------------------------------------
  // 8. Product appears in the product list (via getProduct)
  // --------------------------------------------------------------------------
  await test('8. Created product is retrievable by UID', () => {
    const row = sqliteAdapter.queryOne("SELECT uid FROM products WHERE sku = 'KT-201'")
    const fetched = products.getProduct(row.uid)
    assert.equal(fetched.name, 'Chicken Kottu')
    assert.equal(fetched.sku, 'KT-201')
    assert.equal(fetched.code, 'KT-201')
    assert.ok(fetched.isAvailable === 1 || fetched.isAvailable === true)
    assert.ok(['branch', 'local'].includes(fetched.origin))
  })

  // --------------------------------------------------------------------------
  // 9. Product is findable by POS lookup
  // --------------------------------------------------------------------------
  await test('9. Available product found by POS lookup', () => {
    const row = sqliteAdapter.queryOne("SELECT uid FROM products WHERE sku = 'KT-201'")
    const found = products.findProductForSale(row.uid)
    assert.ok(found, 'Product should be findable for sale')
    assert.equal(found.name, 'Chicken Kottu')
    assert.equal(found.priceCents, 1250) // 12.50 LKR * 100 = 1250 cents
  })

  // --------------------------------------------------------------------------
  // 10. Product with isAvailable=false stored correctly in database
  // --------------------------------------------------------------------------
  await test('10. Unavailable product stored correctly', () => {
    const actor = createActor()
    const result = products.createProduct(
      {
        name: 'Unavailable Item',
        code: 'KT-206',
        price: 5.00,
        image: '',
        categoryKey: 'hot-dishes',
        isAvailable: false,
      },
      actor,
    )
    assert.ok(result.isAvailable === 0 || result.isAvailable === false)
    // Verify in database
    const dbRow = sqliteAdapter.queryOne('SELECT is_available FROM products WHERE sku = ?', ['KT-206'])
    assert.equal(dbRow.is_available, 0)
  })

  console.log('Product creation test results')
  console.log('----------------------')
  for (const item of results) {
    console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}`)
    if (!item.ok) console.log(`       ${item.error}`)
  }
  const failed = results.filter((item) => !item.ok)
  process.exitCode = failed.length === 0 ? 0 : 1
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
