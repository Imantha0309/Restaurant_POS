const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const auth = require('../../dist-electron/services/auth-service.js')
const {
  DEMO_ACCOUNTS,
  DEMO_PASSWORD,
  seedDemoAccounts,
} = require('../../dist-electron/services/demo-accounts-service.js')

const results = []

function test(name, work) {
  try {
    work()
    results.push({ name, ok: true })
  } catch (error) {
    results.push({ name, ok: false, error: error instanceof Error ? error.stack || error.message : String(error) })
  }
}

function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_demo_accounts_tests', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const dbPath = path.join(root, 'demo.db')
  const db = dbModule.openDatabase(dbPath)
  dbModule.runMigrations(db)
  dbModule.runSeeds(db)

  test('1. Every demo role can sign in with password and PIN', () => {
    const accounts = seedDemoAccounts()
    assert.equal(accounts.length, DEMO_ACCOUNTS.length)
    for (const account of DEMO_ACCOUNTS) {
      const login = auth.login(account.username, DEMO_PASSWORD)
      for (const role of account.roles) {
        assert.ok(login.identity.roles.includes(role), `${account.username} has ${role}`)
      }
      const pinLogin = auth.loginWithPin(login.identity.userId, account.pin)
      assert.ok(pinLogin.token, `${account.username} signs in with a PIN`)
      assert.equal(pinLogin.mustChangePin, false, 'demo PINs are permanent')
    }
  })

  test('2. Running it again creates no duplicates', () => {
    const before = sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM users').count
    const accounts = seedDemoAccounts()
    const after = sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM users').count
    assert.equal(after, before)
    assert.equal(
      accounts.every((account) => !account.created),
      true,
      'every account already existed',
    )
  })

  test('3. It refuses a database with real records unless forced', () => {
    sqliteAdapter.execute("INSERT INTO customers (name) VALUES ('Real Customer')")
    assert.throws(() => seedDemoAccounts(), /Refusing to add demo accounts/)
    const accounts = seedDemoAccounts({ force: true })
    assert.equal(accounts.length, DEMO_ACCOUNTS.length)
  })

  console.log('\nDemo accounts test results')
  console.log('--------------------------')
  for (const result of results) {
    console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name}`)
    if (!result.ok) console.log(`       ${result.error}`)
  }
  const failures = results.filter((result) => !result.ok).length
  console.log(`\n${results.length - failures}/${results.length} checks passed`)
  process.exitCode = failures === 0 ? 0 : 1
}

try {
  main()
} finally {
  dbModule.closeDatabase()
}
