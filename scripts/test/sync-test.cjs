const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const { getSyncStatus } = require('../../dist-electron/services/sync-service.js')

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

function rows(sql, params) {
  return sqliteAdapter.query(sql, params)
}

async function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_sync_tests', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const db = dbModule.openDatabase(path.join(root, 'sync.db'))
  dbModule.runMigrations(db)
  // The outbox is backfilled with existing rows; clear it for trigger tests.
  sqliteAdapter.execute('DELETE FROM sync_outbox')

  await test('Sync tables exist', async () => {
    const tables = rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('sync_outbox', 'sync_state', 'sync_connection')")
    assert.equal(tables.length, 3)
  })

  await test('Inserting a zone records one outbox entry', async () => {
    sqliteAdapter.execute("INSERT INTO zones (key, name) VALUES ('z1', 'Zone One')")
    const out = rows('SELECT table_name, row_uid, op FROM sync_outbox')
    assert.equal(out.length, 1)
    assert.equal(out[0].table_name, 'zones')
    assert.equal(out[0].op, 'upsert')
    assert.ok(out[0].row_uid)
  })

  await test('Updating a zone records another upsert entry', async () => {
    sqliteAdapter.execute("UPDATE zones SET name = 'Zone One Updated' WHERE key = 'z1'")
    const out = rows('SELECT table_name, row_uid, op FROM sync_outbox')
    assert.equal(out.length, 2)
    assert.equal(out[1].op, 'upsert')
  })

  await test('Deleting a zone records a delete entry', async () => {
    sqliteAdapter.execute("DELETE FROM zones WHERE key = 'z1'")
    const out = rows('SELECT table_name, row_uid, op FROM sync_outbox')
    assert.equal(out.length, 3)
    assert.equal(out[2].op, 'delete')
  })

  await test('Nothing is recorded while applying = 1', async () => {
    sqliteAdapter.execute('UPDATE sync_state SET applying = 1 WHERE id = 1')
    sqliteAdapter.execute("INSERT INTO zones (key, name) VALUES ('z2', 'Zone Two')")
    const out = rows('SELECT table_name, row_uid, op FROM sync_outbox')
    assert.equal(out.length, 3)
    sqliteAdapter.execute('UPDATE sync_state SET applying = 0 WHERE id = 1')
  })

  await test('Sync status reports the pending count', async () => {
    const status = getSyncStatus()
    assert.equal(status.pendingCount, 3)
  })

  console.log('Sync test results')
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
