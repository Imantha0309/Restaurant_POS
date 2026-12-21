const { spawnSync } = require('node:child_process')
const path = require('node:path')
const electron = require('electron')
const result = spawnSync(electron, [path.join(__dirname, 'tables-order-lines-test.cjs')], {
  stdio: 'inherit',
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
})
process.exit(result.status ?? 1)
