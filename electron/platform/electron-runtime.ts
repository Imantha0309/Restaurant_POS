import { app, BrowserWindow, safeStorage } from 'electron'
import type { WebContents } from 'electron'
import path from 'node:path'

import { createSqliteDeviceIdentityProvider } from '../services/device-identity-service'
import type {
  AppConfig,
  AppPaths,
  KotPrintResult,
  PlatformRuntime,
  ReceiptPrinter,
  ReceiptPrintResult,
  SecretCipher,
} from './contracts'
import { createFileCredentialStore } from './credential-store'
import { normalizeKotPrintInput, normalizeReceiptPrintInput } from './receipt-print'
import { fallbackDataDir, fallbackMenuImagesDir } from './node-paths'
import { sqliteMaintenance } from './sqlite-maintenance'

function electronUserData(): string | null {
  try {
    return app.getPath('userData')
  } catch {
    return null
  }
}

const electronPaths: AppPaths = {
  get dataDir() {
    return electronUserData() ?? fallbackDataDir()
  },
  get menuImagesDir() {
    const userData = electronUserData()
    return userData ? path.join(userData, 'menu-images') : fallbackMenuImagesDir()
  },
  get backupsDir() {
    const userData = electronUserData()
    return userData ? path.join(userData, 'backups') : path.join(fallbackDataDir(), 'backups')
  },
  databaseFile(demoMode: boolean) {
    return path.join(
      this.dataDir,
      demoMode ? 'restaurant_pos.demo.db' : 'restaurant_pos.db',
    )
  },
}

const electronCipher: SecretCipher = {
  isAvailable(): boolean {
    try {
      return Boolean(safeStorage && safeStorage.isEncryptionAvailable())
    } catch {
      return false
    }
  },
  encrypt(value: string): Buffer {
    return safeStorage.encryptString(value)
  },
  decrypt(value: Buffer): string {
    return safeStorage.decryptString(value)
  },
}

const electronPrinter: ReceiptPrinter = {
  async printReceipt(input: unknown, context): Promise<ReceiptPrintResult> {
    const request = normalizeReceiptPrintInput(input)
    const sender = context?.origin as WebContents | undefined
    if (!sender || typeof sender.print !== 'function') {
      return {
        printed: false,
        reason: 'No window is available for printing.',
        paperWidth: request.paperWidth,
        heightMm: request.heightMm,
      }
    }
    const outcome = await new Promise<{ printed: boolean; reason: string | null }>((resolve) => {
      sender.print(
        {
          silent: false,
          printBackground: true,
          margins: { marginType: 'none' },
          pageSize: { width: request.widthMm * 1000, height: request.heightMm * 1000 },
        },
        (success: boolean, failureReason: string) => {
          resolve({ printed: success, reason: success ? null : failureReason || null })
        },
      )
    })
    return { ...outcome, paperWidth: request.paperWidth, heightMm: request.heightMm }
  },
  async printKot(input: unknown, context): Promise<KotPrintResult> {
    const request = normalizeKotPrintInput(input)
    const sender = context?.origin as WebContents | undefined
    if (!sender || typeof sender.print !== 'function') {
      return {
        printed: false,
        reason: 'No window is available for printing.',
        paperWidth: request.paperWidth,
        heightMm: request.heightMm,
        kotNo: null,
        isReprint: false,
      }
    }
    const outcome = await new Promise<{ printed: boolean; reason: string | null }>((resolve) => {
      sender.print(
        {
          silent: false,
          printBackground: true,
          margins: { marginType: 'none' },
          pageSize: { width: request.widthMm * 1000, height: request.heightMm * 1000 },
        },
        (success: boolean, failureReason: string) => {
          resolve({ printed: success, reason: success ? null : failureReason || null })
        },
      )
    })
    return { ...outcome, paperWidth: request.paperWidth, heightMm: request.heightMm, kotNo: null, isReprint: false }
  },
}

export interface ElectronRuntimeOptions {
  isPackaged: boolean
  demoMode: boolean
}

/** Electron main-process implementation of the platform runtime. */
export function createElectronPlatformRuntime(
  options: ElectronRuntimeOptions,
): PlatformRuntime {
  const config: AppConfig = {
    appName: 'LankaServe RMS',
    mode: options.isPackaged ? 'production' : 'development',
    platform: process.platform,
    demoMode: options.demoMode,
    isPackaged: options.isPackaged,
  }

  return {
    config,
    paths: electronPaths,
    credentials: createFileCredentialStore(() => electronPaths.dataDir, electronCipher),
    events: {
      publish(channel: string, payload?: unknown): void {
        try {
          if (typeof BrowserWindow === 'undefined' || !BrowserWindow) return
          for (const window of BrowserWindow.getAllWindows()) {
            if (!window.isDestroyed()) {
              window.webContents.send(channel, payload)
            }
          }
        } catch {
          // Headless tests have no windows.
        }
      },
    },
    printer: electronPrinter,
    database: sqliteMaintenance,
    deviceIdentity: createSqliteDeviceIdentityProvider(),
  }
}
