import { app, BrowserWindow, Menu, MenuItem } from 'electron'
import path from 'node:path'

import { closeDatabase, openDatabase, runMigrations, runSeeds } from '../database/index'
import { registerIpcHandlers } from '../ipc/index'
import { startSyncScheduler, stopSyncScheduler } from '../services/sync-service'

// The name decides the userData folder, which holds the database. It must be
// set before anything reads app.getPath('userData').
const APP_NAME = 'LankaServe RMS'
app.setName(APP_NAME)

const DEV_URL = process.env.ELECTRON_START_URL ?? 'http://localhost:5173'
const isDev = !app.isPackaged
const APP_ICON = path.join(__dirname, '../..', isDev ? 'assets/icons/icon.png' : 'dist', 'assets/icons/icon.png')

function initializeDatabase(): void {
  const dbPath = path.join(app.getPath('userData'), 'restaurant_pos.db')
  const db = openDatabase(dbPath)
  runMigrations(db)
  runSeeds(db, { includeDemo: !app.isPackaged })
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
    void mainWindow.loadURL(DEV_URL)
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
