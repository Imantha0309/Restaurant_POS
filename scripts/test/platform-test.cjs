const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Database = require('better-sqlite3')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const {
  getLocalDeviceIdentity,
  createSqliteDeviceIdentityProvider,
} = require('../../dist-electron/services/device-identity-service.js')
const { getPlatform, setPlatformRuntime } = require('../../dist-electron/platform/runtime.js')
const { createElectronPlatformRuntime } = require('../../dist-electron/platform/electron-runtime.js')

const results = []
const NEW_UID_TABLES = [
  'devices',
  'refunds',
  'delivery_webhook_events',
  'employees',
  'employee_attendance',
  'product_variants',
  'product_option_groups',
  'product_option_choices',
  'product_recipes',
  'bill_barcodes',
]
const UID_HEX = /^[a-f0-9]{32}$/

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

function assertUidSchema(db, tables) {
  for (const table of tables) {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all()
    assert.ok(columns.some((column) => column.name === 'uid'), `${table} has uid`)
    const index = db
      .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = ?`)
      .get(`idx_${table}_uid`)
    assert.ok(index, `${table} has unique uid index`)
    const trigger = db
      .prepare(`SELECT 1 FROM sqlite_master WHERE type = 'trigger' AND name = ?`)
      .get(`trg_${table}_uid`)
    assert.ok(trigger, `${table} has uid insert trigger`)
  }
}

function assertExistingSyncOutboxUntouched(db) {
  const syncTriggers = db
    .prepare(
      `SELECT name FROM sqlite_master
        WHERE type = 'trigger' AND name LIKE 'trg_%_sync_%'`,
    )
    .all()
  assert.equal(syncTriggers.length, 60, 'the 60 cloud outbox triggers remain unchanged')
  for (const table of NEW_UID_TABLES) {
    assert.ok(
      !syncTriggers.some((row) => row.name.startsWith(`trg_${table}_sync_`)),
      `${table} has no cloud outbox trigger`,
    )
  }
  const placeholders = NEW_UID_TABLES.map(() => '?').join(', ')
  const outboxRows = db
    .prepare(`SELECT COUNT(*) AS count FROM sync_outbox WHERE table_name IN (${placeholders})`)
    .get(...NEW_UID_TABLES).count
  assert.equal(outboxRows, 0, 'migration 037 creates no cloud outbox entries')
}

function prepareLegacyDatabase(dbPath, migrationsDir) {
  const db = new Database(dbPath)
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`)
  const files = fs
    .readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .filter(
      (file) =>
        file !== '037_multi_device_readiness.sql' &&
        file !== '038_pos_sale_idempotency.sql' &&
        file !== '039_inventory_deduction.sql',
    )

  for (const file of files) {
    const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8')
    db.transaction(() => {
      db.exec(sql)
      db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(file)
    })()
  }

  // Rows that existed before migration 037 must keep their ids and gain uids.
  db.pragma('foreign_keys = OFF')
  db.prepare('INSERT INTO devices (id, name) VALUES (7, ?)').run('Legacy Device')
  db.prepare('INSERT INTO pos_sales (id, receipt_no, order_type, payment_method) VALUES (9, ?, ?, ?)')
    .run('LEGACY-001', 'takeaway', 'cash')
  db.prepare(
    `INSERT INTO refunds (id, sale_id, amount_cents, payment_method, reason)
     VALUES (3, 9, 500, 'cash', 'Legacy refund')`,
  ).run()
  db.prepare(
    `INSERT INTO delivery_webhook_events (id, platform, external_order_id, event_type, webhook_data)
     VALUES (4, 'ubereats', 'legacy-ext-1', 'order.created', '{}')`,
  ).run()
  db.prepare('INSERT INTO employees (id, employee_id, full_name) VALUES (5, ?, ?)')
    .run('EMP-LEGACY', 'Legacy Employee')
  db.prepare(
    `INSERT INTO employee_attendance (id, employee_id, clock_in_time, date)
     VALUES (6, 5, '2026-01-01 09:00:00', '2026-01-01')`,
  ).run()
  db.prepare('INSERT INTO product_variants (id, product_id, name) VALUES (8, 1, ?)').run('Large')
  db.prepare('INSERT INTO product_option_groups (id, product_id, name) VALUES (8, 1, ?)').run('Size')
  db.prepare('INSERT INTO product_option_choices (id, group_id, name) VALUES (8, 8, ?)').run('Extra')
  db.prepare('INSERT INTO product_recipes (product_id, inventory_item_id, quantity) VALUES (1, 1, 0.25)').run()
  db.prepare('INSERT INTO bill_barcodes (id, sale_id, barcode) VALUES (8, 9, ?)').run('LEGACY-BARCODE')
  db.close()
}

function insertSecondRows() {
  sqliteAdapter.execute('PRAGMA foreign_keys = OFF')
  sqliteAdapter.execute(
    `INSERT INTO pos_sales (id, receipt_no, order_type, payment_method) VALUES (?, ?, ?, ?)`,
    [10, 'SECOND-001', 'takeaway', 'card'],
  )
  sqliteAdapter.execute('INSERT INTO devices (name) VALUES (?)', ['Second Device'])
  sqliteAdapter.execute(
    `INSERT INTO refunds (sale_id, amount_cents, payment_method, reason) VALUES (?, ?, ?, ?)`,
    [9, 250, 'card', 'Second refund'],
  )
  sqliteAdapter.execute(
    `INSERT INTO delivery_webhook_events (platform, external_order_id, event_type, webhook_data)
     VALUES (?, ?, ?, ?)`,
    ['pickme', 'legacy-ext-2', 'order.created', '{}'],
  )
  sqliteAdapter.execute('INSERT INTO employees (employee_id, full_name) VALUES (?, ?)', [
    'EMP-LEGACY-2',
    'Second Employee',
  ])
  sqliteAdapter.execute(
    `INSERT INTO employee_attendance (employee_id, clock_in_time, date) VALUES (?, ?, ?)`,
    [5, '2026-01-02 09:00:00', '2026-01-02'],
  )
  sqliteAdapter.execute('INSERT INTO product_variants (product_id, name) VALUES (?, ?)', [1, 'Small'])
  sqliteAdapter.execute('INSERT INTO product_option_groups (product_id, name) VALUES (?, ?)', [1, 'Add-ons'])
  sqliteAdapter.execute('INSERT INTO product_option_choices (group_id, name) VALUES (?, ?)', [8, 'Cheese'])
  sqliteAdapter.execute(
    'INSERT INTO product_recipes (product_id, inventory_item_id, quantity) VALUES (?, ?, ?)',
    [2, 1, 0.5],
  )
  sqliteAdapter.execute('INSERT INTO bill_barcodes (sale_id, barcode) VALUES (?, ?)', [10, 'SECOND-BARCODE'])
}

async function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_platform_tests', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const freshPath = path.join(root, 'fresh.db')
  const legacyPath = path.join(root, 'legacy.db')

  await test('1. Migration 037 applies cleanly to a fresh database', () => {
    const db = dbModule.openDatabase(freshPath)
    const applied = dbModule.runMigrations(db)
    assert.ok(applied.includes('037_multi_device_readiness.sql'), '037 was applied')
    assertUidSchema(db, NEW_UID_TABLES)
    assertExistingSyncOutboxUntouched(db)
    const identity = db
      .prepare('SELECT * FROM local_device_identity WHERE id = 1')
      .get()
    assert.ok(identity, 'one identity row exists')
    assert.match(identity.device_uid, UID_HEX)
    assert.equal(identity.device_type, 'unknown')
    assert.equal(
      db.prepare('SELECT COUNT(*) AS count FROM local_device_identity').get().count,
      1,
    )
    dbModule.closeDatabase()
  })

  await test('2. Migration 037 backfills legacy rows and preserves integer ids', () => {
    const migrationsDir = path.join(__dirname, '../../database/migrations')
    prepareLegacyDatabase(legacyPath, migrationsDir)
    const db = dbModule.openDatabase(legacyPath)
    const applied = dbModule.runMigrations(db)
    assert.deepEqual(applied, [
      '037_multi_device_readiness.sql',
      '038_pos_sale_idempotency.sql',
      '039_inventory_deduction.sql',
    ])
    assert.equal(
      db.prepare('SELECT idempotency_key FROM pos_sales WHERE id = 9').get().idempotency_key,
      null,
      'legacy sales keep NULL idempotency keys',
    )
    assertUidSchema(db, NEW_UID_TABLES)
    assertExistingSyncOutboxUntouched(db)

    const expectedIds = {
      devices: 7,
      refunds: 3,
      delivery_webhook_events: 4,
      employees: 5,
      employee_attendance: 6,
      product_variants: 8,
      product_option_groups: 8,
      product_option_choices: 8,
      bill_barcodes: 8,
    }
    const legacyUids = {}
    for (const [table, expectedId] of Object.entries(expectedIds)) {
      const rows = db.prepare(`SELECT id, uid FROM ${table}`).all()
      assert.equal(rows.length, 1, `${table} kept its single row`)
      assert.equal(rows[0].id, expectedId, `${table} kept its integer id`)
      assert.match(rows[0].uid, UID_HEX, `${table} backfilled uid`)
      legacyUids[table] = rows[0].uid
    }
    const recipe = db.prepare('SELECT uid FROM product_recipes').get()
    assert.match(recipe.uid, UID_HEX, 'product_recipes backfilled uid')
    legacyUids.product_recipes = recipe.uid

    insertSecondRows()
    for (const table of NEW_UID_TABLES) {
      const uids = db.prepare(`SELECT uid FROM ${table} ORDER BY uid`).all().map((r) => r.uid)
      assert.equal(uids.length, 2, `${table} kept both rows`)
      for (const uid of uids) {
        assert.match(uid, UID_HEX, `${table} row has a generated uid`)
      }
      assert.notEqual(uids[0], uids[1], `${table} uids are distinct`)
      assert.ok(uids.includes(legacyUids[table]), `${table} legacy uid was not rewritten`)
    }
    assert.equal(db.prepare('SELECT receipt_no FROM pos_sales WHERE id = 9').get().receipt_no, 'LEGACY-001')
  })

  await test('3. Device identity service returns the stable installation identity', () => {
    const identity = getLocalDeviceIdentity()
    assert.match(identity.deviceUid, UID_HEX)
    assert.equal(identity.deviceType, 'unknown')
    assert.deepEqual(createSqliteDeviceIdentityProvider().getIdentity(), identity)
    assert.deepEqual(getLocalDeviceIdentity(), identity)
    assert.equal(
      sqliteAdapter.queryOne('SELECT device_uid FROM local_device_identity WHERE id = 1').device_uid,
      identity.deviceUid,
    )
    dbModule.closeDatabase()
  })

  await test('4. Platform runtime fallback preserves path and token conventions', async () => {
    const dataDir = path.join(root, 'userData')
    const imagesDir = path.join(root, 'menu-images')
    process.env.LANKASERVE_USER_DATA = dataDir
    process.env.LANKASERVE_MENU_IMAGES = imagesDir
    const platform = getPlatform()
    assert.equal(platform.config.appName, 'LankaServe RMS')
    assert.equal(platform.paths.dataDir, dataDir)
    assert.equal(platform.paths.menuImagesDir, imagesDir)
    assert.equal(platform.paths.backupsDir, path.join(dataDir, 'backups'))
    assert.equal(platform.paths.databaseFile(false), path.join(dataDir, 'restaurant_pos.db'))
    assert.equal(platform.paths.databaseFile(true), path.join(dataDir, 'restaurant_pos.demo.db'))

    assert.equal(platform.credentials.read('sync-token.bin'), null)
    platform.credentials.write('sync-token.bin', 'branch-token-secret')
    assert.equal(platform.credentials.read('sync-token.bin'), 'branch-token-secret')
    assert.equal(
      fs.readFileSync(path.join(dataDir, 'sync-token.bin'), 'utf8'),
      'branch-token-secret',
    )
    platform.credentials.remove('sync-token.bin')
    assert.equal(platform.credentials.read('sync-token.bin'), null)

    const printResult = await platform.printer.printReceipt({ paperWidth: '58', heightMm: 10 })
    assert.equal(printResult.printed, false)
    assert.equal(printResult.paperWidth, '58')
    assert.equal(printResult.heightMm, 40)
    assert.doesNotThrow(() => platform.events.publish('sync:applied', { at: 'now' }))
    assert.equal(platform.database.validateBackupFile(path.join(root, 'absent.db')).ok, false)
  })

  await test('5. Runtime is injectable and Electron runtime degrades safely headlessly', () => {
    const platform = getPlatform()
    const electronRuntime = createElectronPlatformRuntime({ isPackaged: false, demoMode: true })
    assert.equal(electronRuntime.config.demoMode, true)
    assert.equal(electronRuntime.config.mode, 'development')
    assert.equal(electronRuntime.config.isPackaged, false)
    assert.doesNotThrow(() => electronRuntime.events.publish('sync:applied', {}))
    assert.equal(platform.deviceIdentity, getPlatform().deviceIdentity)
    setPlatformRuntime(platform)
  })

  console.log('\nPlatform test results')
  console.log('---------------------')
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
