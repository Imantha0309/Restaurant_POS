const { spawnSync } = require('node:child_process')
const path = require('node:path')

// Electron's own binary in Node mode matches the runtime used by the app.
const electronExecutable = require('electron')
const script = path.join(__dirname, 'demo-accounts.cjs')

const result = spawnSync(electronExecutable, [script, ...process.argv.slice(2)], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  stdio: 'inherit',
})

process.exitCode = result.status ?? 1
