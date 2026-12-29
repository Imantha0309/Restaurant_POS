import path from 'node:path'

import { createSqliteDeviceIdentityProvider } from '../services/device-identity-service'
import type { AppConfig, AppPaths, PlatformRuntime } from './contracts'
import { createFileCredentialStore, unavailableCipher } from './credential-store'
import { fallbackDataDir, fallbackMenuImagesDir } from './node-paths'
import { unavailableReceiptPrinter } from './receipt-print'
import { sqliteMaintenance } from './sqlite-maintenance'

/**
 * Platform-neutral Node fallback used by tests and by a future headless local
 * server host. It has no Electron dependency; paths can be overridden through
 * the same environment variables the existing tests use.
 */
export function createNodePlatformRuntime(overrides: Partial<AppConfig> = {}): PlatformRuntime {
  const config: AppConfig = {
    appName: 'LankaServe RMS',
    mode: process.env.NODE_ENV === 'production' ? 'production' : 'development',
    platform: process.platform,
    demoMode: false,
    isPackaged: false,
    ...overrides,
  }

  const paths: AppPaths = {
    get dataDir() {
      return fallbackDataDir()
    },
    get menuImagesDir() {
      return fallbackMenuImagesDir()
    },
    get backupsDir() {
      return path.join(fallbackDataDir(), 'backups')
    },
    databaseFile(demoMode: boolean) {
      return path.join(
        fallbackDataDir(),
        demoMode ? 'restaurant_pos.demo.db' : 'restaurant_pos.db',
      )
    },
  }

  return {
    config,
    paths,
    credentials: createFileCredentialStore(() => paths.dataDir, unavailableCipher),
    events: { publish: () => undefined },
    printer: unavailableReceiptPrinter('Printing is not available in this environment.'),
    database: sqliteMaintenance,
    deviceIdentity: createSqliteDeviceIdentityProvider(),
  }
}
