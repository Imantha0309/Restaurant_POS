const { spawnSync } = require('node:child_process')
const path = require('node:path')

const electronExecutable = require('electron')
const testScript = path.join(__dirname, 'rbac-test.cjs')

const result = spawnSync(electronExecutable, [testScript], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  stdio: 'inherit',
})

process.exitCode = result.status ?? 1
