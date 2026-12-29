const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const root = path.join(__dirname, '..', '..')
const tempRoot = path.join(os.tmpdir(), 'restaurant_pos_step5_ipc', String(Date.now()))
fs.mkdirSync(tempRoot, { recursive: true })
app.setPath('userData', tempRoot)

const dbModule = require(path.join(root, 'dist-electron/database/index.js'))
const { registerIpcHandlers } = require(path.join(root, 'dist-electron/ipc/index.js'))

app.whenReady().then(async () => {
  try {
    const connection = dbModule.openDatabase(path.join(tempRoot, 'ipc.db'))
    dbModule.runMigrations(connection)
    dbModule.runSeeds(connection, { includeDemo: true })
    registerIpcHandlers()

    const window = new BrowserWindow({
      show: false,
      webPreferences: {
        preload: path.join(root, 'dist-electron/preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    await window.loadURL('data:text/html,<html><body>IPC smoke test</body></html>')

    const evaluate = (script) => window.webContents.executeJavaScript(script)
    const apiPresent = await evaluate('typeof window.electronAPI === "object"')
    const policy = await evaluate('window.electronAPI.auth.hashPolicy()')
    const setup = await evaluate(
      `window.electronAPI.auth.setupOwner({
        username: 'ipc_owner', fullName: 'IPC Owner', password: 'IpcTestPass123!'
      })`,
    )
    const login = await evaluate(
      `window.electronAPI.auth.login('ipc_owner', 'IpcTestPass123!')`,
    )
    const token = login.ok ? login.data.token : ''
    const featureList = await evaluate(
      `window.electronAPI.features.list(${JSON.stringify(token)})`,
    )
    const rejected = await evaluate(`window.electronAPI.settings.get('invalid-token')`)

    const summary = {
      preloadApiExposed: apiPresent,
      hashPolicy: policy.ok ? policy.data.algorithm : policy.error,
      ownerSetup: setup.ok,
      login: login.ok,
      featuresReturned: featureList.ok ? featureList.data.length : 0,
      invalidTokenRejected: rejected.ok === false,
    }
    console.log(JSON.stringify(summary, null, 2))

    const passed =
      apiPresent === true &&
      summary.hashPolicy === 'scrypt' &&
      setup.ok === true &&
      login.ok === true &&
      summary.featuresReturned >= 12 &&
      summary.invalidTokenRejected === true

    dbModule.closeDatabase()
    app.exit(passed ? 0 : 1)
  } catch (error) {
    console.error('IPC smoke test failed:', error)
    app.exit(1)
  }
})
