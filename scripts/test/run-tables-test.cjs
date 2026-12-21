const { spawnSync } = require('node:child_process')
const path = require('node:path')

// Run service tests with Electron's Node runtime so compiled main-process code
// uses the same SQLite native module as the desktop application.
const electronExecutable = require('electron')
const testScript = path.join(__dirname, 'tables-service-test.cjs')

const result = spawnSync(electronExecutable, [testScript], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  stdio: 'inherit',
})

process.exitCode = result.status ?? 1
