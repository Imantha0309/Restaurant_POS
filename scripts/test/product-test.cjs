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

  // Stock items used by the recipe tests
  sqliteAdapter.execute(
    `INSERT INTO inventory_items (sku, name, category, unit, stock_tracked, stock_qty, reorder_level)
     VALUES ('RM-100', 'Cheese', 'Raw materials', 'kg', 1, 10, 2)`,
  )
  const cheeseId = sqliteAdapter.queryOne("SELECT id FROM inventory_items WHERE sku = 'RM-100'").id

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

  // --------------------------------------------------------------------------
  // 11. Station, tax group and a recipe are saved
  // --------------------------------------------------------------------------
  await test('11. Station, tax group and a recipe are saved', () => {
    const actor = createActor()
    const result = products.createProduct(
      {
        name: 'Cheese Kottu',
        code: 'KT-207',
        price: 10,
        image: '',
        categoryKey: 'hot-dishes',
        station: 'grill',
        taxGroup: 'zero',
        recipe: [{ inventoryItemId: cheeseId, quantity: 0.25 }],
      },
      actor,
    )
    assert.equal(result.station, 'grill')
    assert.equal(result.taxGroup, 'zero')
    assert.equal(result.recipe.length, 1)
    assert.equal(result.recipe[0].name, 'Cheese')
    assert.equal(result.recipe[0].unit, 'kg')
    assert.equal(result.recipe[0].quantity, 0.25)
    const row = sqliteAdapter.queryOne('SELECT station, tax_group FROM products WHERE sku = ?', ['KT-207'])
    assert.equal(row.station, 'grill')
    assert.equal(row.tax_group, 'zero')
  })

  // --------------------------------------------------------------------------
  // 12. Updating without a recipe keeps it; sending one replaces it
  // --------------------------------------------------------------------------
  await test('12. Recipe is kept on update unless replaced', () => {
    const actor = createActor()
    const row = sqliteAdapter.queryOne("SELECT id FROM products WHERE sku = 'KT-207'")
    products.updateProduct(row.id, { name: 'Cheese Kottu', price: 11 }, actor)
    assert.equal(
      sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM product_recipes WHERE product_id = ?', [row.id]).count,
      1,
      'recipe is untouched when the input omits it',
    )
    const updated = products.updateProduct(
      row.id,
      { name: 'Cheese Kottu', price: 11, recipe: [{ inventoryItemId: cheeseId, quantity: 0.5 }] },
      actor,
    )
    assert.equal(updated.recipe.length, 1)
    assert.equal(updated.recipe[0].quantity, 0.5)
    assert.equal(products.getProduct(row.id).recipe[0].quantity, 0.5)
  })

  // --------------------------------------------------------------------------
  // 13. A recipe rejects unknown, duplicate or zero lines
  // --------------------------------------------------------------------------
  await test('13. Bad recipe lines are rejected', () => {
    const actor = createActor()
    const base = { name: 'Bad Recipe', price: 5, image: '', categoryKey: 'hot-dishes' }
    expectCode(
      () => products.createProduct({ ...base, code: 'KT-208', recipe: [{ inventoryItemId: 99999, quantity: 1 }] }, actor),
      'VALIDATION_ERROR',
    )
    expectCode(
      () =>
        products.createProduct(
          {
            ...base,
            code: 'KT-209',
            recipe: [
              { inventoryItemId: cheeseId, quantity: 1 },
              { inventoryItemId: cheeseId, quantity: 2 },
            ],
          },
          actor,
        ),
      'VALIDATION_ERROR',
    )
    expectCode(
      () => products.createProduct({ ...base, code: 'KT-210', recipe: [{ inventoryItemId: cheeseId, quantity: 0 }] }, actor),
      'VALIDATION_ERROR',
    )
  })

  // --------------------------------------------------------------------------
  // 14. Sizes and option groups are saved, kept and replaced
  // --------------------------------------------------------------------------
  await test('14. Sizes and option groups are saved, kept and replaced', () => {
    const actor = createActor()
    const created = products.createProduct(
      {
        name: 'Burger Deluxe',
        code: 'BG-301',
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
            minSelect: 0,
            maxSelect: 2,
            choices: [
              { name: 'Extra cheese', priceDelta: 1.5 },
              { name: 'No onion', priceDelta: 0 },
            ],
          },
          { name: 'Doneness', minSelect: 1, maxSelect: 1, choices: [{ name: 'Medium', priceDelta: 0 }] },
        ],
      },
      actor,
    )
    assert.equal(created.variants.length, 2)
    assert.equal(created.variants[1].priceDelta, 5)
    assert.equal(created.optionGroups.length, 2)
    assert.equal(created.optionGroups[0].choices[0].name, 'Extra cheese')
    assert.equal(products.getProduct(created.id).variants.length, 2)

    products.updateProduct(created.id, { name: 'Burger Deluxe', price: 20 }, actor)
    assert.equal(products.getProduct(created.id).variants.length, 2, 'omitted extras are kept')

    const replaced = products.updateProduct(
      created.id,
      {
        name: 'Burger Deluxe',
        price: 20,
        variants: [{ name: 'Regular', priceDelta: 0 }],
        optionGroups: [
          { name: 'Extras', minSelect: 0, maxSelect: 1, choices: [{ name: 'Bacon', priceDelta: 2 }] },
        ],
      },
      actor,
    )
    assert.equal(replaced.variants.length, 1)
    assert.equal(replaced.optionGroups.length, 1)
    assert.equal(replaced.optionGroups[0].choices[0].name, 'Bacon')
  })

  // --------------------------------------------------------------------------
  // 15. Bad sizes and option groups are rejected
  // --------------------------------------------------------------------------
  await test('15. Bad sizes and option groups are rejected', () => {
    const actor = createActor()
    const base = { name: 'Bad Extras', price: 5, image: '', categoryKey: 'hot-dishes' }
    expectCode(
      () =>
        products.createProduct(
          { ...base, code: 'BG-302', variants: [{ name: 'A' }, { name: 'a' }] },
          actor,
        ),
      'VALIDATION_ERROR',
    )
    expectCode(
      () =>
        products.createProduct(
          {
            ...base,
            code: 'BG-303',
            optionGroups: [{ name: 'Empty', minSelect: 0, maxSelect: 1, choices: [] }],
          },
          actor,
        ),
      'VALIDATION_ERROR',
    )
    expectCode(
      () =>
        products.createProduct(
          {
            ...base,
            code: 'BG-304',
            optionGroups: [
              { name: 'Too many', minSelect: 2, maxSelect: 1, choices: [{ name: 'X' }] },
            ],
          },
          actor,
        ),
      'VALIDATION_ERROR',
    )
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
