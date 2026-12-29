/**
 * Platform-neutral contracts for the main process.
 *
 * Nothing in this file imports Electron or Node modules. Business services can
 * depend on these shapes without knowing whether they run inside Electron, a
 * future Android host or a dedicated local restaurant server.
 */

export type AppMode = 'development' | 'production'

export interface AppConfig {
  readonly appName: string
  readonly mode: AppMode
  readonly platform: string
  readonly demoMode: boolean
  readonly isPackaged: boolean
}

export interface AppPaths {
  /** Directory for local state such as the database and sync token. */
  readonly dataDir: string
  /** Offline menu images. */
  readonly menuImagesDir: string
  /** Default backup output directory. */
  readonly backupsDir: string
  /** Location of the primary or --demo database file. */
  databaseFile(demoMode: boolean): string
}

export interface SecretCipher {
  isAvailable(): boolean
  encrypt(value: string): Buffer
  decrypt(value: Buffer): string
}

/** Named secret storage (for example the branch head-office sync token). */
export interface CredentialStore {
  read(name: string): string | null
  write(name: string, value: string): void
  remove(name: string): void
}

/** Platform-to-renderer notifications; the Node fallback is a no-op. */
export interface AppEventSink {
  publish(channel: string, payload?: unknown): void
}

export interface ReceiptPrintRequest {
  paperWidth: '58' | '80'
  heightMm: number
}

export interface ReceiptPrintResult {
  printed: boolean
  reason: string | null
  paperWidth: '58' | '80'
  heightMm: number
}

export interface KotPrintRequest extends ReceiptPrintRequest {
  /** HTML content already rendered into the invoking window's print portal. */
  content?: string
}

export interface KotPrintResult extends ReceiptPrintResult {
  kotNo: string | null
  isReprint: boolean
}

/**
 * Optional platform origin for a print job. Electron passes the invoking
 * webContents; hosts without per-window printing ignore it.
 */
export interface ReceiptPrintContext {
  origin?: unknown
}

export interface ReceiptPrinter {
  printReceipt(input: unknown, context?: ReceiptPrintContext): Promise<ReceiptPrintResult>
  printKot(input: unknown, context?: ReceiptPrintContext): Promise<KotPrintResult>
}

export type BackupFileValidation =
  | { ok: true; migrations: number }
  | { ok: false; reason: 'missing' | 'invalid' }

/**
 * SQLite lifecycle used by backup/restore. Business services use this instead
 * of importing the concrete database singleton directly.
 */
export interface LocalDatabaseMaintenance {
  backupTo(filePath: string): Promise<void>
  validateBackupFile(filePath: string): BackupFileValidation
  getActiveDatabasePath(): string
  close(): void
  open(databasePath: string): void
  migrateAndSeed(): void
}

export type DeviceType =
  | 'unknown'
  | 'windows_pos'
  | 'android_tablet'
  | 'windows_kds'
  | 'android_kds'
  | 'server'

export interface DeviceIdentity {
  deviceUid: string
  terminalId: string | null
  displayName: string
  deviceType: DeviceType
  createdAt: string
  updatedAt: string
}

export interface DeviceIdentityProvider {
  getIdentity(): DeviceIdentity
}

export interface PlatformRuntime {
  readonly config: AppConfig
  readonly paths: AppPaths
  readonly credentials: CredentialStore
  readonly events: AppEventSink
  readonly printer: ReceiptPrinter
  readonly database: LocalDatabaseMaintenance
  readonly deviceIdentity: DeviceIdentityProvider
}

// ---------------------------------------------------------------------------
// Future local-network contracts (Step 2+). These are intentionally types only:
// no server, WebSocket connection or LAN sync engine is implemented in Step 1.
// None of them assumes a Windows-only server; a dedicated host can implement
// the same shapes later.
// ---------------------------------------------------------------------------

export interface LocalServerEndpoint {
  protocol: 'http' | 'https'
  host: string
  port: number
}

export interface LocalApiRequest {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  path: string
  body?: unknown
  headers?: Record<string, string>
}

export interface LocalApiResponse<T = unknown> {
  status: number
  data: T
}

/** REST client for a LAN waiter tablet, KDS or manager device. */
export interface LocalApiClient {
  request<T = unknown>(request: LocalApiRequest): Promise<LocalApiResponse<T>>
}

export interface RealtimeEvent<T = unknown> {
  topic: string
  payload: T
  emittedAt: string
  sequence?: number
}

/** WebSocket/SSE-style real-time client for kitchen and floor updates. */
export interface RealtimeClient {
  connect(): Promise<void>
  disconnect(): void
  getStatus(): 'disconnected' | 'connecting' | 'connected'
  subscribe<T = unknown>(topic: string, handler: (event: RealtimeEvent<T>) => void): () => void
}

/**
 * LAN synchronization is deliberately separate from the existing head-office
 * cloud sync. Step 2 will define mutation records and idempotent apply rules.
 */
export interface LanSyncTransport {
  push(batchId: string, records: unknown[]): Promise<{ acknowledgedIds: string[] }>
  pull(since: string | null): Promise<{ records: unknown[]; nextCursor: string | null }>
}
