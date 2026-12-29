import { app, BrowserWindow, Menu, MenuItem } from 'electron'
import path from 'node:path'

import { closeDatabase, openDatabase, runMigrations, runSeeds } from '../database/index'
import { registerIpcHandlers } from '../ipc/index'
import { createElectronPlatformRuntime } from '../platform/electron-runtime'
import { getPlatform, setPlatformRuntime } from '../platform/runtime'
import { seedDemoAccounts } from '../services/demo-accounts-service'
import { startSyncScheduler, stopSyncScheduler } from '../services/sync-service'

// The name decides the userData folder, which holds the database. It must be
// set before anything reads app.getPath('userData').
const APP_NAME = 'LankaServe RMS'
app.setName(APP_NAME)

const DEV_URL = process.env.ELECTRON_START_URL ?? 'http://localhost:5173'
const isDev = !app.isPackaged
// --demo uses a separate database and seeds dev accounts into it only.
const isDemoMode = !app.isPackaged && process.argv.includes('--demo')
const APP_ICON = path.join(__dirname, '../..', isDev ? 'assets/icons/icon.png' : 'dist', 'assets/icons/icon.png')

setPlatformRuntime(
  createElectronPlatformRuntime({
    isPackaged: app.isPackaged,
    demoMode: isDemoMode,
  }),
)

function initializeDatabase(): void {
  const platform = getPlatform()
  const dbPath = platform.paths.databaseFile(isDemoMode)
  const db = openDatabase(dbPath)
  runMigrations(db)
  runSeeds(db, { includeDemo: !platform.config.isPackaged })
  if (isDemoMode) {
    try {
      // The demo database is separate from the real one, so its seeded demo
      // data must not block the demo accounts.
      seedDemoAccounts({ force: true })
    } catch (error) {
      console.error('Demo accounts could not be created:', error)
    }
  }
}

/** Windows has no app-name menu by default; add one so the real name is visible. */
function setApplicationMenu(): void {
  if (process.platform === 'darwin') return
  const menu = app.applicationMenu ?? new Menu()
  if (!menu.items.some((item) => item.label === APP_NAME)) {
    menu.insert(0, new MenuItem({
      label: APP_NAME,
      submenu: [{ role: 'quit' }],
    }))
  }
  app.applicationMenu = menu
}

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    icon: APP_ICON,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })

  if (isDev) {
    mainWindow.loadURL(DEV_URL)
    // Dev only: mirror the renderer console to the terminal so errors are visible.
    mainWindow.webContents.on('console-message', (...args: unknown[]) => {
      let level: unknown
      let message: unknown
      if (args.length >= 3 && typeof args[1] === 'number') {
        level = args[1]
        message = args[2]
      } else {
        const details = (args[1] ?? args[0]) as { level?: unknown; message?: unknown } | undefined
        level = details?.level
        message = details?.message
      }
      const text = typeof message === 'string' ? message : ''
      const tag = typeof level === 'number' ? String(level) : 'log'
      try {
        process.stdout.write(`[renderer:${tag}] ${text}\n`)
      } catch {
        // The terminal pipe can close; never crash the app for a log line.
      }
    })
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'))
  }
}

app.whenReady().then(() => {
  try {
    initializeDatabase()
  } catch (error) {
    console.error('Database initialization failed:', error)
    app.quit()
    return
  }

  // macOS ignores the window icon; the dock has its own.
  app.dock?.setIcon(APP_ICON)
  registerIpcHandlers()
  startSyncScheduler()
  setApplicationMenu()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow()
    }
  })
})

app.on('before-quit', () => {
  stopSyncScheduler()
  closeDatabase()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
