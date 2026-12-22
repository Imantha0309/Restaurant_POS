const fs = require('node:fs')
const path = require('node:path')

const dir = path.join(__dirname, '..', '..', 'dist-electron')

fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(
  path.join(dir, 'package.json'),
  `${JSON.stringify({ type: 'commonjs' }, null, 2)}\n`,
)

console.log('Prepared dist-electron/package.json (CommonJS)')
