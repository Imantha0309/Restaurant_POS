const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const {
  getSyncStatus,
  enableSync,
  disableSync,
  checkConnection,
  setSyncEnabled,
  pushPending,
} = require('../../dist-electron/services/sync-service.js')
const { AppError } = require('../../dist-electron/services/error-handling.js')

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

async function expectAppError(work, code) {
  let thrown = null
  try {
    await work()
  } catch (error) {
    thrown = error
  }
  assert.ok(thrown, `Expected an AppError with code ${code}`)
  assert.ok(thrown instanceof AppError, `Expected AppError, got ${thrown.constructor.name}`)
  assert.equal(thrown.code, code)
  return thrown
}

function countOutbox() {
  return sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM sync_outbox').count
}

function insertOutboxRow(tableName, rowUid, op = 'upsert') {
  sqliteAdapter.execute(
    'INSERT INTO sync_outbox (table_name, row_uid, op) VALUES (?, ?, ?)',
    [tableName, rowUid, op],
  )
}

function createOwnerUser() {
  sqliteAdapter.execute(
    `INSERT INTO users (uid, username, full_name, password_hash, password_salt, is_active, origin, origin_branch_uid, role_keys_json, created_at, updated_at)
     VALUES ('uid-owner', 'owner', 'Owner', 'hash', 'salt', 1, 'branch', 'branch-1', '["owner"]', datetime('now'), datetime('now'))`,
  )
  const row = sqliteAdapter.queryOne('SELECT id FROM users WHERE username = ?', ['owner'])
  return row.id
}

function enabledFlag() {
  const row = sqliteAdapter.queryOne('SELECT enabled FROM sync_connection WHERE id = 1')
  return row ? row.enabled : 0
}

function makeActor(userId) {
  return { userId, permissions: ['settings.manage'], roles: ['owner'] }
}

async function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_sync_tests', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const db = dbModule.openDatabase(path.join(root, 'sync.db'))
  dbModule.runMigrations(db)
  sqliteAdapter.execute('DELETE FROM sync_outbox')
  const ownerId = createOwnerUser()
  const actor = makeActor(ownerId)
  // Clear any outbox entries created by the seed insert trigger.
  sqliteAdapter.execute('DELETE FROM sync_outbox')

  // --------------------------------------------------------------------------
  // 1. Sync initially disabled
  // --------------------------------------------------------------------------
  await test('1. Sync initially disabled', () => {
    const status = getSyncStatus()
    assert.equal(status.enabled, false)
    assert.equal(status.connectionStatus, 'not-configured')
    assert.equal(status.pendingCount, 0)
    assert.equal(status.failedCount, 0)
    assert.equal(enabledFlag(), 0)
  })

  // --------------------------------------------------------------------------
  // 2. Enable Sync requires server configuration
  // --------------------------------------------------------------------------
  await test('2. Enable Sync requires server configuration', async () => {
    sqliteAdapter.execute(
      "UPDATE sync_connection SET server_url = NULL, branch_id = NULL, branch_code = NULL, branch_name = NULL, enabled = 0 WHERE id = 1",
    )
    await expectAppError(() => enableSync('dummy-token', actor), 'SYNC_NOT_CONFIGURED')
    assert.equal(enabledFlag(), 0)
  })

  // --------------------------------------------------------------------------
  // 3. Enable Sync requires branch identity
  // --------------------------------------------------------------------------
  await test('3. Enable Sync requires branch identity', async () => {
    sqliteAdapter.execute(
      "UPDATE sync_connection SET server_url = 'https://headoffice.example.com', branch_id = NULL, enabled = 0 WHERE id = 1",
    )
    await expectAppError(() => enableSync('dummy-token', actor), 'SYNC_NOT_CONFIGURED')
    assert.equal(enabledFlag(), 0)
  })

  // --------------------------------------------------------------------------
  // 4. Enable Sync requires authentication token
  // --------------------------------------------------------------------------
  await test('4. Enable Sync requires authentication token', async () => {
    sqliteAdapter.execute(
      "UPDATE sync_connection SET server_url = 'https://headoffice.example.com', branch_id = 'branch-1', branch_code = 'BR1', branch_name = 'Main Branch', enabled = 0 WHERE id = 1",
    )
    await expectAppError(() => enableSync('dummy-token', actor), 'SYNC_NOT_CONFIGURED')
    assert.equal(enabledFlag(), 0)
  })

  // --------------------------------------------------------------------------
  // 5. Disable Sync while idle
  // --------------------------------------------------------------------------
  await test('5. Disable Sync while idle', async () => {
    sqliteAdapter.execute(
      "UPDATE sync_connection SET server_url = 'https://headoffice.example.com', branch_id = 'branch-1', enabled = 1 WHERE id = 1",
    )
    const result = disableSync(actor)
    assert.equal(result.enabled, false)
    assert.equal(enabledFlag(), 0)
  })

  // --------------------------------------------------------------------------
  // 6. Push pending when disabled returns early and preserves records
  // --------------------------------------------------------------------------
  await test('6. Push pending when disabled preserves outbox', async () => {
    sqliteAdapter.execute("UPDATE sync_connection SET enabled = 0 WHERE id = 1")
    sqliteAdapter.execute('DELETE FROM sync_outbox')
    insertOutboxRow('zones', 'uid-zone-1')
    insertOutboxRow('zones', 'uid-zone-2')
    assert.equal(countOutbox(), 2)

    const status = await pushPending()
    assert.equal(status.enabled, false)
    assert.equal(countOutbox(), 2, 'outbox must be preserved when sync is disabled')
  })

  // --------------------------------------------------------------------------
  // 7. setSyncEnabled toggles flag
  // --------------------------------------------------------------------------
  await test('7. setSyncEnabled toggles flag', async () => {
    sqliteAdapter.execute("UPDATE sync_connection SET enabled = 0 WHERE id = 1")
    let result = setSyncEnabled(true, actor)
    assert.equal(result.enabled, true)
    assert.equal(enabledFlag(), 1)

    result = setSyncEnabled(false, actor)
    assert.equal(result.enabled, false)
    assert.equal(enabledFlag(), 0)
  })

  // --------------------------------------------------------------------------
  // 8. getSyncStatus returns correct fields
  // --------------------------------------------------------------------------
  await test('8. getSyncStatus returns correct fields', () => {
    sqliteAdapter.execute(
      "UPDATE sync_connection SET server_url = 'https://headoffice.example.com', branch_id = 'branch-1', branch_code = 'BR1', branch_name = 'Main Branch', enabled = 1 WHERE id = 1",
    )
    sqliteAdapter.execute("UPDATE sync_state SET last_success_at = '2026-12-22T10:00:00Z', failed_count = 3 WHERE id = 1")
    sqliteAdapter.execute('DELETE FROM sync_outbox')
    insertOutboxRow('zones', 'uid-1')
    insertOutboxRow('zones', 'uid-2')

    const status = getSyncStatus()
    assert.equal(status.enabled, true)
    assert.equal(status.serverUrl, 'https://headoffice.example.com')
    assert.equal(status.branchCode, 'BR1')
    assert.equal(status.branchName, 'Main Branch')
    assert.equal(status.lastSuccessAt, '2026-12-22T10:00:00Z')
    assert.equal(status.pendingCount, 2)
    assert.equal(status.failedCount, 3)
    assert.equal(status.syncing, false)
  })

  // --------------------------------------------------------------------------
  // 9. POS operations work when sync is disabled (outbox still records)
  // --------------------------------------------------------------------------
  await test('9. POS operations work when sync is disabled', () => {
    sqliteAdapter.execute("UPDATE sync_connection SET enabled = 0 WHERE id = 1")
    sqliteAdapter.execute('DELETE FROM sync_outbox')
    sqliteAdapter.execute("INSERT INTO zones (uid, key, name) VALUES ('uid-pos-test', 'z-pos', 'POS Test Zone')")
    assert.equal(countOutbox(), 1, 'outbox entry recorded even with sync disabled')
    assert.equal(enabledFlag(), 0)
  })

  // --------------------------------------------------------------------------
  // 10. Sync status: configured + no token = disconnected
  // --------------------------------------------------------------------------
  await test('10. Sync status reflects disconnected when no token', () => {
    sqliteAdapter.execute(
      "UPDATE sync_connection SET server_url = 'https://headoffice.example.com', branch_id = 'branch-1', branch_code = 'BR1', enabled = 1 WHERE id = 1",
    )
    const status = getSyncStatus()
    assert.equal(status.enabled, true)
    assert.equal(status.connectionStatus, 'disconnected', 'no token means disconnected')
    assert.equal(status.connected, false)
  })

  // --------------------------------------------------------------------------
  // 11. checkConnection returns not-configured when no server
  // --------------------------------------------------------------------------
  await test('11. checkConnection returns not-configured when no server', async () => {
    sqliteAdapter.execute(
      "UPDATE sync_connection SET server_url = NULL, enabled = 0 WHERE id = 1",
    )
    const result = await checkConnection()
    assert.equal(result.status, 'not-configured')
    assert.equal(result.serverUrl, null)
  })

  // --------------------------------------------------------------------------
  // 12. pushPending when no server config returns early (preserves outbox)
  // --------------------------------------------------------------------------
  await test('12. pushPending with no config preserves outbox', async () => {
    sqliteAdapter.execute(
      "UPDATE sync_connection SET server_url = NULL, branch_id = NULL, enabled = 1 WHERE id = 1",
    )
    sqliteAdapter.execute('DELETE FROM sync_outbox')
    insertOutboxRow('customers', 'uid-customer-1')
    const before = countOutbox()
    await pushPending()
    const after = countOutbox()
    assert.equal(after, before, 'outbox entries must be preserved with no config')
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
