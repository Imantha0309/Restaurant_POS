const { spawnSync } = require('node:child_process')
const path = require('node:path')

// Electron's own binary in Node mode matches the runtime used by the app, so
// the compiled services load the same better-sqlite3 native module.
const electronExecutable = require('electron')
const testScript = path.join(__dirname, 'pos-sales-test.cjs')

const result = spawnSync(electronExecutable, [testScript], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  stdio: 'inherit',
})

process.exitCode = result.status ?? 1
