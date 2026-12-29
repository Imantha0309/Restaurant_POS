const { spawnSync } = require('node:child_process')
const path = require('node:path')

// Electron's binary in Node mode matches the runtime used by the app, so
// better-sqlite3 loads the same native module.
const electronExecutable = require('electron')
const testScript = path.join(__dirname, 'production-regression-test.cjs')

const result = spawnSync(electronExecutable, [testScript], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  stdio: 'inherit',
})

process.exitCode = result.status ?? 1
