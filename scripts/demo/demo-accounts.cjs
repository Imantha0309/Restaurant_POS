/**
 * Creates one demo account per role in a development database.
 *
 * Run with `npm run demo:accounts` (add `-- --db <path>` to target another
 * database, `-- --force` to allow a database that already has real records).
 * The accounts themselves come from electron/services/demo-accounts-service.ts.
 */
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const {
  DEMO_PASSWORD,
  seedDemoAccounts,
} = require('../../dist-electron/services/demo-accounts-service.js')

const APP_NAME = 'LankaServe RMS'

/** Electron's userData location for this app, per platform. */
function defaultDatabasePath() {
  if (process.platform === 'win32') {
    const appData = process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming')
    return path.join(appData, APP_NAME, 'restaurant_pos.db')
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', APP_NAME, 'restaurant_pos.db')
  }
  const configHome = process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config')
  return path.join(configHome, APP_NAME, 'restaurant_pos.db')
}

function main() {
  const args = process.argv.slice(2)
  const dbFlag = args.indexOf('--db')
  const dbPath = dbFlag >= 0 ? args[dbFlag + 1] : defaultDatabasePath()
  const force = args.includes('--force')
  if (!dbPath) {
    console.error('--db needs a path.')
    process.exitCode = 1
    return
  }

  fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  const db = dbModule.openDatabase(dbPath)
  dbModule.runMigrations(db)
  dbModule.runSeeds(db)

  const accounts = seedDemoAccounts({ force })
  console.log(`\nDemo accounts in ${dbPath}`)
  console.log('--------------------------------')
  console.log(`Password for every account: ${DEMO_PASSWORD}`)
  for (const account of accounts) {
    console.log(
      `${account.username.padEnd(10)} PIN ${account.pin}  ${account.created ? 'created' : 'already existed'}`,
    )
  }
}

try {
  main()
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  dbModule.closeDatabase()
}
