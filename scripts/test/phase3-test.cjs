const assert = require('node:assert/strict')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const auth = require('../../dist-electron/services/auth-service.js')
const products = require('../../dist-electron/services/products-service.js')
const policies = require('../../dist-electron/services/policy-service.js')
const settings = require('../../dist-electron/services/settings-service.js')
const features = require('../../dist-electron/services/feature-service.js')
const pos = require('../../dist-electron/services/pos-sales-service.js')
const sync = require('../../dist-electron/services/sync-service.js')

const results = []
const OWNER_PASSWORD = 'OwnerPass123!'
const ROOT = path.join(os.tmpdir(), 'restaurant_pos_phase3_tests', String(Date.now()))
const BRANCH_ID = 'branch-a'
const POLICY_KEYS = [
  'menu.markSoldOut',
  'menu.addLocalItems',
  'menu.editLocalItems',
  'menu.overridePrices',
  'staff.manageLocal',
  'billing.overrideRates',
  'features.manageLocal',
]

async function test(name, work) {
  try {
    await work()
    results.push({ name, ok: true })
  } catch (error) {
    results.push({ name, ok: false, error: error instanceof Error ? error.stack || error.message : String(error) })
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

function queryOne(sql, params = []) {
  return sqliteAdapter.queryOne(sql, params)
}

function openFresh(name) {
  dbModule.closeDatabase()
  const dir = path.join(ROOT, name)
  fs.mkdirSync(dir, { recursive: true })
  const db = dbModule.openDatabase(path.join(dir, 'branch.db'))
  dbModule.runMigrations(db)
  dbModule.runSeeds(db)
  auth.setupOwner({ username: 'owner', fullName: 'Test Owner', password: OWNER_PASSWORD })
  const actor = auth.validateSession(auth.login('owner', OWNER_PASSWORD).token)
  sqliteAdapter.execute('DELETE FROM sync_outbox')
  process.env.LANKASERVE_USER_DATA = path.join(dir, 'userData')
  fs.mkdirSync(process.env.LANKASERVE_USER_DATA, { recursive: true })
  fs.writeFileSync(path.join(process.env.LANKASERVE_USER_DATA, 'sync-token.bin'), 'branch-token-secret')
  return { dir, actor }
}

function connectTo(serverUrl, branchId = BRANCH_ID) {
  sqliteAdapter.execute(
    `UPDATE sync_connection
        SET server_url = ?, branch_id = ?, branch_code = ?, branch_name = ?,
            enabled = 1, connected_at = datetime('now'), updated_at = datetime('now')
      WHERE id = 1`,
    [serverUrl, branchId, branchId.toUpperCase(), `Branch ${branchId}`],
  )
  sqliteAdapter.execute(
    `UPDATE sync_state SET applying = 0, pull_cursor = '0', last_error = NULL WHERE id = 1`,
  )
}

function setPolicies(values) {
  for (const key of POLICY_KEYS) {
    sqliteAdapter.execute(
      `INSERT INTO branch_policies (key, enabled) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET enabled = excluded.enabled`,
      [key, values[key] ? 1 : 0],
    )
  }
}

function allPolicies(enabled, overrides = {}) {
  return { ...Object.fromEntries(POLICY_KEYS.map((key) => [key, enabled])), ...overrides }
}

function outboxCount() {
  return queryOne('SELECT COUNT(*) AS count FROM sync_outbox').count
}

async function serve(resolver) {
  const calls = []
  const server = http.createServer((request, response) => {
    let raw = ''
    request.on('data', (chunk) => {
      raw += chunk
    })
    request.on('end', () => {
      const call = {
        method: request.method,
        url: request.url,
        headers: request.headers,
        body: raw ? JSON.parse(raw) : null,
      }
      calls.push(call)
      Promise.resolve()
        .then(() => resolver(call))
        .then((result) => {
          response.writeHead(result.status ?? 200, { 'content-type': 'application/json' })
          response.end(JSON.stringify(result.body))
        })
        .catch((error) => {
          response.writeHead(500, { 'content-type': 'application/json' })
          response.end(JSON.stringify({ ok: false, error: error instanceof Error ? error.message : String(error) }))
        })
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  return {
    url: `http://127.0.0.1:${address.port}`,
    calls,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

function pullResolver(pages) {
  return (call) => {
    const url = new URL(call.url, 'http://127.0.0.1')
    const since = Number(url.searchParams.get('since') ?? '0')
    let changes = []
    let nextCursor = since
    let hasMore = false
    for (const page of pages) {
      if (since < page.cursor) {
        changes = page.changes.filter((change) => change.seq > since)
        nextCursor = page.cursor
        hasMore = false
        break
      }
    }
    return { body: { ok: true, changes, nextCursor, hasMore } }
  }
}

function productChange(seq, row) {
  return { seq, kind: 'product', uid: row.uid, op: 'upsert', data: row }
}

function categoryChange(seq, row) {
  return { seq, kind: 'category', uid: row.uid, op: 'upsert', data: row }
}

function policyChange(seq, enabledMap) {
  return { seq, kind: 'policies', uid: `policies:${BRANCH_ID}`, op: 'upsert', data: { policies: enabledMap } }
}

function findProductBySku(sku) {
  return queryOne('SELECT * FROM products WHERE sku = ?', [sku])
}

function makeLocalProduct(actor, overrides = {}) {
  return products.createProduct(
    {
      name: 'Branch Special',
      code: 'LOCAL-1',
      description: 'Only at this branch',
      price: 500,
      costPrice: 200,
      categoryId: null,
      categoryKey: 'hot-dishes',
      ...overrides,
    },
    actor,
  )
}

async function main() {
  await test('1. Head-office price change while offline applies after reconnect; earlier sale keeps its price', async () => {
    const { actor } = openFresh('case1')
    // Configure billing before connecting so the branch tree only exercises sync price rules.
    settings.updateSettings({ 'billing.taxEnabled': false, 'billing.serviceChargeEnabled': false }, actor)
    const branchId = queryOne('SELECT id FROM branches ORDER BY id LIMIT 1').id
    require('../../dist-electron/services/cash-service.js').openShift(actor, 0, 'Phase3 test shift', branchId)
    const seeded = findProductBySku('KT-101')
    assert.ok(seeded, 'seeded head-office product exists')
    assert.equal(seeded.price_cents, 245000)

    const oldSale = pos.createPosSale(
      {
        orderType: 'takeaway',
        paymentMethod: 'cash',
        subtotal: 2450,
        serviceCharge: 0,
        taxAmount: 0,
        discountAmount: 0,
        total: 2450,
        tenderedAmount: 3000,
        terminalId: 'TERM-01',
        lines: [
          {
            productId: seeded.uid,
            name: 'Seafood Cheese Kottu',
            unitPrice: 2450,
            quantity: 1,
            modifiers: [],
          },
        ],
      },
      actor,
    )

    const cloudUid = 'product-cloud-price-change'
    const server = await serve(
      pullResolver([
        {
          cursor: 1,
          changes: [
            productChange(1, {
              uid: cloudUid,
              product_category_uid: '',
              sku: 'KT-101',
              name: 'Seafood Cheese Kottu',
              description: 'Head office updated',
              price_cents: 300000,
              cost_price_cents: 90000,
              image_ref: null,
              badge: null,
              tags_json: [],
              modifiers_json: [],
              is_available: true,
              stock_tracked: false,
              stock_qty: 0,
              is_archived: false,
              sort_order: 1,
              origin_branch_uid: '',
            }),
          ],
        },
      ]),
    )
    try {
      connectTo(server.url)
      setPolicies(allPolicies(true))
      sqliteAdapter.execute('DELETE FROM sync_outbox')
      await sync.pullPending()
      assert.equal(sync.getSyncStatus().lastError, null)
      const updated = queryOne('SELECT * FROM products WHERE uid = ?', [cloudUid])
      assert.ok(updated, 'cloud uid was adopted by the branch row')
      assert.equal(updated.price_cents, 300000)
      assert.equal(products.getProduct(cloudUid).price, 3000)
      assert.equal(outboxCount(), 0, 'pulling a page does not queue uploads')

      const line = queryOne('SELECT name, unit_price_cents, line_total_cents FROM pos_sale_lines WHERE sale_id = ?', [oldSale.id])
      assert.equal(line.name, 'Seafood Cheese Kottu')
      assert.equal(line.unit_price_cents, 245000, 'old receipt line keeps the price from the day of sale')
      assert.equal(line.line_total_cents, 245000)

      expectCode(
        () =>
          pos.createPosSale(
            {
              orderType: 'takeaway',
              paymentMethod: 'cash',
              subtotal: 2450,
              serviceCharge: 0,
              taxAmount: 0,
              discountAmount: 0,
              total: 2450,
              tenderedAmount: 3000,
              lines: [
                { productId: cloudUid, name: 'Seafood Cheese Kottu', unitPrice: 2450, quantity: 1, modifiers: [] },
              ],
            },
            actor,
          ),
        'PRICE_CHANGED',
      )
    } finally {
      await server.close()
    }
  })

  await test('2. Branch sold-out flag stays when head office later edits the item', async () => {
    const { actor } = openFresh('case2')
    const seeded = findProductBySku('KT-101')
    const server = await serve(
      pullResolver([
        {
          cursor: 2,
          changes: [
            productChange(1, {
              uid: seeded.uid,
              sku: seeded.sku,
              name: 'Head Office Renamed Kottu',
              description: 'Changed at head office',
              price_cents: 260000,
              cost_price_cents: 85000,
              image_ref: null,
              badge: 'Chef',
              tags_json: ['spiced'],
              modifiers_json: [],
              is_available: true,
              stock_tracked: false,
              stock_qty: 0,
              is_archived: false,
              sort_order: 1,
              origin_branch_uid: '',
            }),
          ],
        },
      ]),
    )
    try {
      connectTo(server.url)
      setPolicies(allPolicies(true))
      products.setProductSoldOut(seeded.id, true, actor)
      assert.equal(queryOne('SELECT is_sold_out FROM branch_product_state WHERE product_uid = ?', [seeded.uid]).is_sold_out, 1)

      await sync.pullPending()
      const updated = products.getProduct(seeded.id)
      assert.equal(updated.name, 'Head Office Renamed Kottu')
      assert.equal(updated.price, 2600)
      assert.equal(updated.isSoldOut, true, 'head office edit must not clear the branch sold-out flag')
      assert.equal(queryOne('SELECT is_sold_out FROM branch_product_state WHERE product_uid = ?', [seeded.uid]).is_sold_out, 1)
    } finally {
      await server.close()
    }
  })

  await test('3. Every branch switch is enforced in the service layer when off', async () => {
    const { actor } = openFresh('case3')
    connectTo('http://127.0.0.1:9')
    setPolicies(allPolicies(false))
    const headOffice = findProductBySku('KT-101')
    const category = queryOne('SELECT * FROM product_categories WHERE key = ?', ['hot-dishes'])
    const localInsert = sqliteAdapter.execute(
      `INSERT INTO products
         (sku, name, description, category_id, price_cents, cost_price_cents, is_available,
          stock_tracked, stock_qty, is_archived, sort_order, origin_branch_uid)
       VALUES ('LOCAL-EXISTING', 'Existing Local', '', ?, 50000, 0, 1, 0, 0, 0, 0, ?)`,
      [category.id, BRANCH_ID],
    )
    const localId = localInsert.lastInsertRowid

    const localCatInsert = sqliteAdapter.execute(
      `INSERT INTO product_categories (key, name, description, sort_order, is_archived, origin_branch_uid)
       VALUES ('local-cat', 'Local Cat', '', 0, 0, ?)`,
      [BRANCH_ID],
    )
    const localCatId = localCatInsert.lastInsertRowid

    expectCode(() => makeLocalProduct(actor, { code: 'LOCAL-NEW' }), 'POLICY_DISABLED')
    expectCode(() => products.createCategory({ key: 'local-cat-2', name: 'Local Cat 2' }, actor), 'POLICY_DISABLED')
    expectCode(() => products.updateCategory(category.id, { key: 'hot-dishes', name: 'X' }, actor), 'FORBIDDEN')
    expectCode(() => products.updateCategory(localCatId, { key: 'local-cat', name: 'X' }, actor), 'POLICY_DISABLED')
    expectCode(() => products.updateProduct(localId, { name: 'Changed' }, actor), 'POLICY_DISABLED')
    expectCode(() => products.archiveProduct(localId, true, actor), 'POLICY_DISABLED')
    expectCode(() => products.archiveCategory(localCatId, true, actor), 'POLICY_DISABLED')
    expectCode(() => products.setProductSoldOut(headOffice.id, true, actor), 'POLICY_DISABLED')
    expectCode(() => products.setProductPriceOverride(headOffice.id, 2600, actor), 'POLICY_DISABLED')
    expectCode(
      () =>
        auth.createUser(
          { username: 'cashier_blocked', fullName: 'Blocked Cashier', password: 'CashierPass123!', roleKeys: ['cashier'] },
          actor,
        ),
      'POLICY_DISABLED',
    )
    expectCode(() => auth.setUserActive(actor.userId, false, actor), 'POLICY_DISABLED')
    expectCode(() => settings.updateSettings({ 'billing.taxRate': 15 }, actor), 'POLICY_DISABLED')
    expectCode(() => features.setFeatureEnabled('menu_management', false, actor), 'POLICY_DISABLED')

    for (const item of policies.listPolicies()) {
      assert.equal(item.enabled, false, `${item.key} is off`)
      assert.equal(item.lockedByHeadOffice, true, `${item.key} is locked by head office`)
    }
  })

  await test('4. Switch turned off while offline: existing local items still sell, new writes blocked after sync', async () => {
    const { actor } = openFresh('case4')
    const server = await serve(
      pullResolver([
        {
          cursor: 3,
          changes: [
            policyChange(
              3,
              allPolicies(true, {
                'menu.addLocalItems': false,
                'menu.editLocalItems': false,
                'menu.markSoldOut': false,
              }),
            ),
          ],
        },
      ]),
    )
    try {
      connectTo(server.url)
      setPolicies(allPolicies(true))
      // Branch has not pulled the head-office switch-off yet: it keeps working offline.
      const beforePull = makeLocalProduct(actor, { code: 'LOCAL-BEFORE-PULL' })
      products.updateProduct(beforePull.id, { name: 'Edited While Offline' }, actor)
      assert.equal(products.getProduct(beforePull.id).name, 'Edited While Offline')

      await sync.pullPending()
      const stillThere = products.getProduct(beforePull.id)
      assert.equal(stillThere.isArchived, false)
      assert.equal(stillThere.name, 'Edited While Offline', 'offline work done before the switch stays')
      const sellable = products.findProductForSale(beforePull.uid)
      assert.ok(sellable, 'existing local item remains sellable')
      // Existing local items are untouched by addLocalItems turning off.
      assert.equal(queryOne('SELECT is_archived FROM products WHERE id = ?', [beforePull.id]).is_archived, 0)

      expectCode(() => makeLocalProduct(actor, { code: 'LOCAL-NEW', name: 'New Item' }), 'POLICY_DISABLED')
      expectCode(() => products.updateProduct(beforePull.id, { name: 'Changed Again' }, actor), 'POLICY_DISABLED')
      expectCode(() => products.setProductSoldOut(beforePull.id, true, actor), 'POLICY_DISABLED')
      assert.equal(products.getProduct(beforePull.id).name, 'Edited While Offline')
      assert.equal(products.getProduct(beforePull.id).isSoldOut, false)
    } finally {
      await server.close()
    }
  })

  await test('5. Price override off returns head-office price and keeps the override; on restores it', async () => {
    const { actor } = openFresh('case5')
    const product = findProductBySku('KT-101')
    const server = await serve(
      pullResolver([
        { cursor: 20, changes: [policyChange(20, allPolicies(true, { 'menu.overridePrices': false }))] },
        { cursor: 30, changes: [policyChange(30, allPolicies(true, { 'menu.overridePrices': true }))] },
      ]),
    )
    try {
      connectTo(server.url)
      setPolicies(allPolicies(true))
      products.setProductPriceOverride(product.id, 2600, actor)
      assert.equal(products.getProduct(product.id).price, 2600)
      assert.equal(products.findProductForSale(product.uid).priceCents, 260000)

      // Server now reports overridePrices off at seq 20.
      await sync.pullPending()
      assert.equal(products.getProduct(product.id).price, 2450, 'head-office price returns')
      assert.equal(products.findProductForSale(product.uid).priceCents, 245000)
      const kept = queryOne('SELECT price_override_cents FROM branch_product_state WHERE product_uid = ?', [product.uid])
      assert.equal(kept.price_override_cents, 260000, 'override is kept while ignored')
      assert.equal(products.getProduct(product.id).priceOverride, 2600)

      // Pull cursor is now 20; the next page at seq 30 turns the switch back on.
      await sync.pullPending()
      assert.equal(products.getProduct(product.id).price, 2600, 'override is used again')
      assert.equal(products.findProductForSale(product.uid).priceCents, 260000)
    } finally {
      await server.close()
    }
  })

  await test('6. A new PC receives menu, settings, permissions and offline head-office staff', async () => {
    const { actor } = openFresh('case6')
    const managerHash = auth.hashPassword('ManagerPass123!')
    const managerUid = 'user-ho-manager-1'
    const server = await serve(
      pullResolver([
        {
          cursor: 6,
          changes: [
            categoryChange(1, {
              uid: 'category-cloud-hot',
              key: 'hot-dishes',
              name: 'Cloud Hot Dishes',
              description: 'From head office',
              sort_order: 9,
              is_archived: false,
              origin_branch_uid: '',
            }),
            productChange(2, {
              uid: 'product-cloud-kottu',
              product_category_uid: 'category-cloud-hot',
              sku: 'KT-101',
              name: 'Cloud Cheese Kottu',
              description: 'Head office menu',
              price_cents: 275000,
              cost_price_cents: 90000,
              image_ref: null,
              badge: 'Chef',
              tags_json: ['most-ordered'],
              modifiers_json: ['Extra cheese'],
              is_available: true,
              stock_tracked: false,
              stock_qty: 0,
              is_archived: false,
              sort_order: 1,
              origin_branch_uid: '',
            }),
            {
              seq: 3,
              kind: 'settings',
              uid: 'head_office_settings',
              op: 'upsert',
              data: {
                settings: {
                  'billing.taxEnabled': true,
                  'billing.taxRate': 12,
                  'billing.serviceChargeEnabled': true,
                  'billing.serviceChargeRate': 7,
                  'billing.cashRounding': 'nearest',
                },
              },
            },
            policyChange(4, allPolicies(true, { 'billing.overrideRates': false, 'menu.addLocalItems': false })),
            {
              seq: 5,
              kind: 'features',
              uid: `features:${BRANCH_ID}`,
              op: 'upsert',
              data: { features: { menu_management: false } },
            },
            {
              seq: 6,
              kind: 'user',
              uid: managerUid,
              op: 'upsert',
              data: {
                uid: managerUid,
                username: 'manager1',
                full_name: 'Head Office Manager',
                password_hash: managerHash.hash,
                password_salt: managerHash.salt,
                is_active: true,
                origin: 'head_office',
                origin_branch_uid: '',
                role_keys_json: ['branch_manager'],
              },
            },
          ],
        },
      ]),
    )
    try {
      connectTo(server.url)
      sqliteAdapter.execute('DELETE FROM sync_outbox')
      await sync.pullPending()
      assert.equal(sync.getSyncStatus().lastError, null)
      assert.equal(queryOne('SELECT pull_cursor FROM sync_state WHERE id = 1').pull_cursor, '6')
      assert.equal(outboxCount(), 0, 'pulled records must not queue back up')

      const category = queryOne('SELECT id, uid, name FROM product_categories WHERE key = ?', ['hot-dishes'])
      assert.equal(category.uid, 'category-cloud-hot')
      assert.equal(category.name, 'Cloud Hot Dishes')
      const product = queryOne('SELECT * FROM products WHERE uid = ?', ['product-cloud-kottu'])
      assert.ok(product)
      assert.equal(product.category_id, category.id, 'pulled item points at the pulled category')
      assert.equal(product.price_cents, 275000)

      const mergedSettings = settings.getSettings()
      assert.equal(mergedSettings['billing.taxRate'], 12)
      assert.equal(mergedSettings['billing.serviceChargeRate'], 7)
      assert.equal(mergedSettings['billing.cashRounding'], 'nearest')

      const policyViews = policies.listPolicies()
      const overrideRates = policyViews.find((item) => item.key === 'billing.overrideRates')
      assert.equal(overrideRates.enabled, false)
      assert.equal(overrideRates.lockedByHeadOffice, true)
      assert.equal(policies.isPolicyEnabled('menu.addLocalItems'), false)
      assert.equal(queryOne("SELECT enabled FROM feature_definitions WHERE key = 'menu_management'").enabled, 0)

      const login = auth.login('manager1', 'ManagerPass123!')
      assert.ok(login.identity.roles.includes('branch_manager'), 'head-office manager can sign in offline')
      const manager = queryOne('SELECT id, origin FROM users WHERE uid = ?', [managerUid])
      assert.equal(manager.origin, 'head_office')
      expectCode(() => auth.setUserActive(manager.id, false, actor), 'FORBIDDEN')
      expectCode(
        () =>
          auth.createUser(
            { username: 'wannabe', fullName: 'Wannabe Owner', password: 'WannabePass123!', roleKeys: ['owner'] },
            actor,
          ),
        'FORBIDDEN',
      )

      // Second pull starts from the saved cursor and receives nothing new.
      await sync.pullPending()
      const secondCall = server.calls.find((call) => call.url.includes('/v1/sync/pull?since=6'))
      assert.ok(secondCall, 'second pull asked from cursor 6')
      assert.equal(queryOne('SELECT pull_cursor FROM sync_state WHERE id = 1').pull_cursor, '6')
    } finally {
      await server.close()
    }
  })

  await test('7. Branch-created staff and local items upload; head-office rows are not uploaded', async () => {
    const { actor } = openFresh('case7')
    let pushed = null
    const server = await serve((call) => {
      if (call.url === '/v1/sync/push') {
        pushed = call.body
        const ackedSeq = Math.max(...call.body.entries.map((entry) => entry.seq))
        return { body: { ok: true, ackedSeq } }
      }
      return { status: 404, body: { ok: false, error: 'Not found' } }
    })
    try {
      connectTo(server.url)
      setPolicies(allPolicies(true))
      const local = makeLocalProduct(actor)
      const cashier = auth.createUser(
        {
          username: 'cashier_up',
          fullName: 'Cashier Upload',
          password: 'CashierPass123!',
          roleKeys: ['cashier'],
        },
        actor,
      )
      await sync.pushPending()
      assert.ok(
        pushed,
        `push happened: calls=${JSON.stringify(server.calls.map((call) => call.url))} status=${JSON.stringify(sync.getSyncStatus())} outbox=${outboxCount()}`,
      )
      const productEntry = pushed.entries.find((entry) => entry.table === 'products' && entry.uid === local.uid)
      assert.ok(productEntry, 'local item is uploaded')
      assert.equal(productEntry.row.origin_branch_uid, BRANCH_ID)
      const cashierRow = queryOne('SELECT uid FROM users WHERE id = ?', [cashier.id])
      const userEntry = pushed.entries.find((entry) => entry.table === 'users' && entry.uid === cashierRow.uid)
      assert.ok(userEntry, 'branch staff account is uploaded')
      assert.equal(userEntry.row.origin, 'branch')
      assert.deepEqual(userEntry.row.role_keys_json, ['cashier'])
      assert.ok(userEntry.row.password_hash, 'hash travels over HTTPS so a new PC can sign staff in offline')
      assert.equal(pushed.entries.some((entry) => entry.table === 'users' && entry.row.username === 'owner'), false, 'owner account is not uploaded')
      assert.equal(pushed.entries.some((entry) => entry.table === 'products' && entry.row.sku === 'FR-204'), false, 'untouched head-office seeds are not uploaded')
      assert.equal(outboxCount(), 0)
    } finally {
      await server.close()
    }
  })

  await test('7b. A cloud disable blocks the branch account at the next sync, not before', async () => {
    openFresh('case7b')
    const staffHash = auth.hashPassword('WaiterPass123!')
    const staffUid = 'user-ho-waiter-1'
    const userChange = (seq, isActive) => ({
      seq,
      kind: 'user',
      uid: staffUid,
      op: 'upsert',
      data: {
        uid: staffUid,
        username: 'waiter1',
        full_name: 'Head Office Waiter',
        password_hash: staffHash.hash,
        password_salt: staffHash.salt,
        is_active: isActive,
        origin: 'head_office',
        origin_branch_uid: '',
        role_keys_json: ['waiter'],
      },
    })
    const server = await serve(
      pullResolver([
        { cursor: 1, changes: [userChange(1, true)] },
        { cursor: 2, changes: [userChange(2, false)] },
      ]),
    )
    try {
      connectTo(server.url)
      sqliteAdapter.execute('DELETE FROM sync_outbox')

      // The head-office account arrives and can sign in offline.
      await sync.pullPending()
      const session = auth.login('waiter1', 'WaiterPass123!')
      assert.ok(session.token)
      assert.equal(queryOne('SELECT is_active FROM users WHERE uid = ?', [staffUid]).is_active, 1)

      // The cloud disables it, but the branch has not synced: it still works.
      assert.ok(auth.validateSession(session.token).userId)

      // After the next pull the account is disabled and its session revoked.
      await sync.pullPending()
      assert.equal(queryOne('SELECT is_active FROM users WHERE uid = ?', [staffUid]).is_active, 0)
      expectCode(() => auth.login('waiter1', 'WaiterPass123!'), 'UNAUTHORIZED')
      expectCode(() => auth.validateSession(session.token), 'SESSION_EXPIRED')
    } finally {
      await server.close()
    }
  })

  // -------------------------------------------------------------------------
  // Server module checks (compiled on the fly because server/node_modules is
  // not installed in this environment).
  // -------------------------------------------------------------------------

  const compiledRoot = path.join(ROOT, 'server-compiled')
  fs.mkdirSync(compiledRoot, { recursive: true })
  fs.writeFileSync(path.join(compiledRoot, 'package.json'), JSON.stringify({ type: 'module' }))
    // Node 24 strips TypeScript types directly; rewrite the NodeNext `.js`
    // relative specifiers to `.ts` so the sources can be imported as-is.
    for (const relative of [
      'auth.ts',
      'policies.ts',
      'sync-payloads.ts',
      'admin-auth.ts',
      'routes/sync.ts',
      'routes/admin.ts',
    ]) {
      const sourcePath = path.join(__dirname, '..', '..', 'server', 'src', relative)
      const source = fs
        .readFileSync(sourcePath, 'utf8')
        .replace(/from '(\.[^']+)\.js'/g, "from '$1.ts'")
      const targetPath = path.join(compiledRoot, 'src', relative)
      fs.mkdirSync(path.dirname(targetPath), { recursive: true })
      fs.writeFileSync(targetPath, source)
    }

  const serverSync = await import(pathToFileURL(path.join(compiledRoot, 'src/routes/sync.ts')).href)
  const serverAdminAuth = await import(pathToFileURL(path.join(compiledRoot, 'src/admin-auth.ts')).href)
  const serverPolicies = await import(pathToFileURL(path.join(compiledRoot, 'src/policies.ts')).href)
  const serverAdminRoutes = await import(pathToFileURL(path.join(compiledRoot, 'src/routes/admin.ts')).href)

  function routeApp(db) {
    const routes = []
    const createScope = () => {
      const hooks = []
      const app = {
        db,
        log: { error() {} },
        addHook(name, handler) {
          if (name === 'preHandler') hooks.push(handler)
        },
        get(path, handler) {
          routes.push({ method: 'GET', path, handler, hooks: [...hooks] })
        },
        post(path, handler) {
          routes.push({ method: 'POST', path, handler, hooks: [...hooks] })
        },
        put(path, handler) {
          routes.push({ method: 'PUT', path, handler, hooks: [...hooks] })
        },
        register(plugin) {
          const child = createScope()
          return Promise.resolve(plugin(child))
        },
      }
      return app
    }
    return { app: createScope(), routes }
  }

  async function invokeRoute(route, input = {}) {
    let status = 200
    let payload = null
    const responseHeaders = {}
    let sent = false
    const reply = {
      code(value) {
        status = value
        return reply
      },
      send(value) {
        payload = value
        sent = true
        return reply
      },
      header(key, value) {
        responseHeaders[key.toLowerCase()] = value
        return reply
      },
    }
    const request = {
      headers: input.headers ?? {},
      body: input.body ?? {},
      query: input.query ?? {},
      params: input.params ?? {},
    }
    for (const hook of route.hooks) {
      const value = await hook(request, reply)
      if (sent || value === reply) return { status, payload, headers: responseHeaders }
    }
    await route.handler(request, reply)
    return { status, payload, headers: responseHeaders }
  }

  await test('8. Branch A token asking for branch B data is refused by the sync route', async () => {
    const tokenA = 'token-branch-a'
    const tokenAHash = require('node:crypto').createHash('sha256').update(tokenA, 'utf8').digest('hex')
    const recorded = []
    const fakeDb = {
      async query(sql, params = []) {
        recorded.push({ sql, params })
        if (sql.includes('FROM branch_tokens')) {
          return {
            rows: [
              {
                token_hash: tokenAHash,
                branch_id: 'branch-a',
                branch_code: 'BRA',
                branch_name: 'Branch A',
              },
            ],
          }
        }
        if (sql.includes('FROM sync_changes')) {
          return {
            rows: [
              { seq: '7', kind: 'settings', uid: 'head_office_settings', op: 'upsert', data: { settings: { 'billing.taxRate': 10 } } },
              { seq: '8', kind: 'product', uid: 'prod-a', op: 'upsert', data: { uid: 'prod-a', name: 'Branch A only' } },
            ],
          }
        }
        return { rows: [], rowCount: 0 }
      },
    }
    const { app, routes } = routeApp(fakeDb)
    serverSync.registerSyncRoutes(app)
    const pull = routes.find((route) => route.method === 'GET' && route.path === '/v1/sync/pull')
    assert.ok(pull, 'pull route registered')

    const refusedById = await invokeRoute(pull, {
      headers: { authorization: `Bearer ${tokenA}` },
      query: { since: '0', branchId: 'branch-b' },
    })
    assert.equal(refusedById.status, 403)
    assert.equal(refusedById.payload.ok, false)

    const refusedByCode = await invokeRoute(pull, {
      headers: { authorization: `Bearer ${tokenA}` },
      query: { since: '0', branch: 'BRB' },
    })
    assert.equal(refusedByCode.status, 403)

    recorded.length = 0
    const allowed = await invokeRoute(pull, {
      headers: { authorization: `Bearer ${tokenA}` },
      query: { since: '0' },
    })
    assert.equal(allowed.status, 200)
    assert.equal(allowed.payload.changes.length, 2)
    const changesQuery = recorded.find((item) => item.sql.includes('FROM sync_changes'))
    assert.ok(changesQuery, 'pull queried sync_changes')
    assert.equal(changesQuery.params[1], 'branch-a', 'query is scoped to the token branch')
    assert.ok(changesQuery.sql.includes('branch_id IS NULL OR branch_id = $2'), 'global changes plus token branch only')

    const unauthenticated = await invokeRoute(pull, { headers: {}, query: { since: '0' } })
    assert.equal(unauthenticated.status, 401)
  })

  await test('9. Server accepts offline work done before a policy change, refuses work after it', async () => {
    const makeDb = ({ enabled, latestOffSeq }) => ({
      async query(sql) {
        if (sql.includes('FROM policy_defaults')) {
          return { rows: POLICY_KEYS.map((key) => ({ key, enabled: key === 'menu.editLocalItems' })) }
        }
        if (sql.includes('FROM branch_policies')) return { rows: [{ branch_id: 'branch-a', key: 'menu.editLocalItems', enabled }] }
        if (sql.includes('FROM sync_changes')) {
          return { rows: latestOffSeq ? [{ seq: latestOffSeq }] : [] }
        }
        return { rows: [] }
      },
    })
    const offNow = makeDb({ enabled: false, latestOffSeq: 10 })
    assert.equal(await serverPolicies.isUploadAllowed(offNow, 'branch-a', 'menu.editLocalItems', 5), true, 'branch had not pulled seq 10 yet')
    assert.equal(await serverPolicies.isUploadAllowed(offNow, 'branch-a', 'menu.editLocalItems', 10), false, 'branch already knows the switch is off')
    const onNow = makeDb({ enabled: true, latestOffSeq: 10 })
    assert.equal(await serverPolicies.isUploadAllowed(onNow, 'branch-a', 'menu.editLocalItems', 10), true)
  })

  await test('10. Web-admin sessions: scrypt matches desktop, cookie flags, every protected endpoint refuses no session', async () => {
    const hashed = serverAdminAuth.hashPassword('AdminPass123!')
    assert.equal(hashed.salt.length, 32, '16-byte hex salt')
    assert.equal(auth.verifyPassword('AdminPass123!', hashed.salt, hashed.hash), true, 'desktop verifies server hash')
    assert.equal(auth.verifyPassword('WrongPass123!', hashed.salt, hashed.hash), false)
    const cookie = serverAdminAuth.sessionCookie('token-value')
    assert.ok(cookie.includes('HttpOnly'))
    assert.ok(cookie.includes('Secure'))
    assert.ok(cookie.includes('SameSite=Strict'))
    assert.equal(serverAdminAuth.parseCookies('admin_session=abc%20def; other=1').admin_session, 'abc def')

    const fakeDb = {
      async query() {
        return { rows: [], rowCount: 0 }
      },
      async connect() {
        throw new Error('No session means no handler should reach the database transaction')
      },
    }
    const { app, routes } = routeApp(fakeDb)
    serverAdminRoutes.registerAdminRoutes(app)
    await new Promise((resolve) => setImmediate(resolve))
    assert.ok(routes.length >= 20, `expected admin routes, got ${routes.length}`)
    const publicPaths = new Set(['/v1/admin/auth/login', '/v1/admin/auth/logout'])
    let protectedCount = 0
    for (const route of routes) {
      if (publicPaths.has(route.path)) continue
      protectedCount += 1
      const result = await invokeRoute(route, {
        headers: {},
        params: { id: 'x', uid: 'x', key: 'x', branchId: 'x' },
      })
      assert.equal(result.status, 401, `${route.method} ${route.path} must require a session`)
      assert.ok(route.hooks.length > 0, `${route.path} has the session hook`)
    }
    assert.ok(protectedCount >= 18, `protected endpoint count ${protectedCount}`)

    const loginRoute = routes.find((route) => route.path === '/v1/admin/auth/login')
    assert.ok(loginRoute)
    const loginResult = await invokeRoute(loginRoute, { body: {} })
    assert.equal(loginResult.status, 400, 'login endpoint is reachable without a session')
  })

  dbModule.closeDatabase()

  console.log('\nPhase 3 test results')
  console.log('--------------------')
  for (const item of results) {
    console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}`)
    if (!item.ok) console.log(`       ${item.error}`)
  }
  const failures = results.filter((item) => !item.ok).length
  console.log(`\n${results.length - failures}/${results.length} checks passed`)
  process.exitCode = failures === 0 ? 0 : 1
}

main().catch((error) => {
  console.error('Phase 3 test setup failed:', error)
  process.exitCode = 1
})
