import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { app, BrowserWindow, safeStorage } from 'electron'

import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { replacePoliciesFromSync } from './policy-service'
import { imageReferenceForSync, storeImageReference } from './products-service'
import { requirePermission as requireContextPermission, type ActorContext } from './rbac-service'

type SyncOp = 'upsert' | 'delete'

interface OutboxRow {
  seq: number
  table_name: string
  row_uid: string
  op: SyncOp
}

interface SyncConnectionRow {
  server_url: string | null
  branch_id: string | null
  branch_code: string | null
  branch_name: string | null
  connected_at: string | null
  updated_at: string | null
  enabled: number
}

interface SyncStateRow {
  applying: number
  pull_cursor: string | null
  last_success_at: string | null
  last_error: string | null
  last_push_attempt_at: string | null
  failed_count: number
}

export type ConnectionStatus = 'connected' | 'disconnected' | 'checking' | 'not-configured'

export interface SyncStatus {
  enabled: boolean
  connected: boolean
  connectionStatus: ConnectionStatus
  serverUrl: string | null
  branchCode: string | null
  branchName: string | null
  lastSuccessAt: string | null
  lastError: string | null
  pendingCount: number
  failedCount: number
  lastPushAttemptAt: string | null
  syncing: boolean
}

interface TableSpec {
  table: string
  columns: string[]
  refs?: Record<string, string>
}

const TABLE_SPECS: TableSpec[] = [
  {
    table: 'users',
    columns: [
      'uid',
      'username',
      'full_name',
      'password_hash',
      'password_salt',
      'is_active',
      'created_at',
      'updated_at',
      'origin',
      'origin_branch_uid',
      'role_keys_json',
    ],
  },
  { table: 'zones', columns: ['uid', 'key', 'name', 'description', 'sort_order', 'is_archived', 'created_at', 'updated_at'] },
  {
    table: 'product_categories',
    columns: ['uid', 'key', 'name', 'description', 'sort_order', 'is_archived', 'origin_branch_uid', 'created_at', 'updated_at'],
  },
  {
    table: 'products',
    columns: [
      'uid',
      'category_id',
      'sku',
      'name',
      'description',
      'price_cents',
      'cost_price_cents',
      'image_ref',
      'badge',
      'tags_json',
      'modifiers_json',
      'is_available',
      'stock_tracked',
      'stock_qty',
      'is_archived',
      'sort_order',
      'origin_branch_uid',
      'created_at',
      'updated_at',
    ],
    refs: { category_id: 'product_categories' },
  },
  {
    table: 'branch_product_state',
    columns: ['uid', 'product_uid', 'is_sold_out', 'price_override_cents'],
  },
  { table: 'inventory_items', columns: ['uid', 'sku', 'name', 'category', 'unit', 'stock_tracked', 'stock_qty', 'reorder_level', 'created_at', 'updated_at'] },
  { table: 'customers', columns: ['uid', 'name', 'phone', 'email', 'notes', 'created_at', 'updated_at'] },
  { table: 'dining_tables', columns: ['uid', 'zone_id', 'waiter_user_id', 'active_reservation_id', 'number', 'shape', 'seats', 'status', 'x', 'y', 'width', 'height', 'waiter_name', 'guests', 'occupancy_started_at', 'last_order_at', 'min_charge_cents', 'notes', 'is_active', 'created_at', 'updated_at'], refs: { zone_id: 'zones', waiter_user_id: 'users', active_reservation_id: 'reservations' } },
  { table: 'waiter_sections', columns: ['uid', 'user_id', 'zone_id', 'created_at'], refs: { user_id: 'users', zone_id: 'zones' } },
  { table: 'reservations', columns: ['uid', 'customer_id', 'table_id', 'preferred_zone_id', 'reservation_at', 'guests', 'status', 'payment_status', 'notes', 'special_requests', 'created_at', 'updated_at'], refs: { customer_id: 'customers', table_id: 'dining_tables', preferred_zone_id: 'zones' } },
  { table: 'table_orders', columns: ['uid', 'order_no', 'table_id', 'customer_id', 'reservation_id', 'merged_into_order_id', 'order_type', 'status', 'payment_status', 'payment_method', 'cashier_name', 'discount_amount_cents', 'service_charge_cents', 'tax_amount_cents', 'note', 'is_split', 'bill_printed_at', 'created_at', 'updated_at', 'completed_at'], refs: { table_id: 'dining_tables', customer_id: 'customers', reservation_id: 'reservations', merged_into_order_id: 'table_orders' } },
  { table: 'order_lines', columns: ['uid', 'order_id', 'name', 'unit_price_cents', 'quantity', 'modifier', 'image_ref', 'sort_order'], refs: { order_id: 'table_orders' } },
  { table: 'table_merges', columns: ['uid', 'merge_no', 'primary_table_id', 'order_id', 'status', 'created_at', 'closed_at'], refs: { primary_table_id: 'dining_tables', order_id: 'table_orders' } },
  { table: 'table_merge_members', columns: ['uid', 'merge_id', 'table_id'], refs: { merge_id: 'table_merges', table_id: 'dining_tables' } },
  { table: 'bill_splits', columns: ['uid', 'split_no', 'order_id', 'customer_label', 'amount_cents', 'status', 'created_at'], refs: { order_id: 'table_orders' } },
  { table: 'bill_split_lines', columns: ['uid', 'split_id', 'order_line_id', 'quantity', 'amount_cents'], refs: { split_id: 'bill_splits', order_line_id: 'order_lines' } },
  { table: 'pos_sales', columns: ['uid', 'receipt_no', 'barcode', 'order_type', 'payment_method', 'payment_status', 'subtotal_cents', 'service_charge_cents', 'tax_amount_cents', 'discount_amount_cents', 'total_cents', 'tendered_amount_cents', 'change_amount_cents', 'payment_reference', 'terminal_id', 'cashier_user_id', 'cashier_name', 'note', 'created_at'], refs: { cashier_user_id: 'users' } },
  { table: 'pos_sale_lines', columns: ['uid', 'sale_id', 'product_id', 'name', 'unit_price_cents', 'quantity', 'modifiers_json', 'line_total_cents', 'sort_order'], refs: { sale_id: 'pos_sales' } },
  { table: 'table_activity', columns: ['uid', 'table_id', 'order_id', 'actor_id', 'action', 'from_status', 'to_status', 'detail_json', 'created_at'], refs: { table_id: 'dining_tables', order_id: 'table_orders', actor_id: 'users' } },
  { table: 'audit_logs', columns: ['uid', 'user_id', 'action', 'module', 'record_ref', 'before_json', 'after_json', 'created_at'], refs: { user_id: 'users' } },
]

const SPEC_BY_TABLE = new Map(TABLE_SPECS.map((spec) => [spec.table, spec]))
const BATCH_SIZE = 500
// Photos travel inline, so a batch is also limited by size.
const MAX_PUSH_BYTES = 4 * 1024 * 1024
const PULL_PAGE_LIMIT = 200
const MAX_PULL_PAGES = 500
const SYNC_INTERVAL_MS = 15_000
const MAX_BACKOFF_MS = 5 * 60 * 1000

let syncTimer: NodeJS.Timeout | null = null
let syncing = false
let pulling = false
let backoffMs = 0
let nextAllowedAt = 0

function nowIso(): string {
  return new Date().toISOString()
}

function tokenPath(): string {
  let dir: string
  try {
    dir = app.getPath('userData')
  } catch {
    dir = process.env.LANKASERVE_USER_DATA || path.join(os.tmpdir(), 'lankaserve-pos')
  }
  return path.join(dir, 'sync-token.bin')
}

function encryptionAvailable(): boolean {
  try {
    return Boolean(safeStorage && safeStorage.isEncryptionAvailable())
  } catch {
    return false
  }
}

function readConnection(): SyncConnectionRow | null {
  try {
    return (
      sqliteAdapter.queryOne<SyncConnectionRow>(
        `SELECT server_url, branch_id, branch_code, branch_name, connected_at, updated_at, enabled
           FROM sync_connection WHERE id = 1`,
      ) ?? null
    )
  } catch {
    return null
  }
}

function readState(): SyncStateRow {
  try {
    return (
      sqliteAdapter.queryOne<SyncStateRow>(
        `SELECT applying, pull_cursor, last_success_at, last_error, last_push_attempt_at, failed_count
           FROM sync_state WHERE id = 1`,
      ) ?? { applying: 0, pull_cursor: null, last_success_at: null, last_error: null, last_push_attempt_at: null, failed_count: 0 }
    )
  } catch {
    return { applying: 0, pull_cursor: null, last_success_at: null, last_error: null, last_push_attempt_at: null, failed_count: 0 }
  }
}

function saveToken(token: string): void {
  const file = tokenPath()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (encryptionAvailable()) {
    const encrypted = safeStorage.encryptString(token)
    fs.writeFileSync(file, encrypted)
    return
  }
  fs.writeFileSync(file, Buffer.from(token, 'utf8'), { mode: 0o600 })
}

function loadToken(): string | null {
  try {
    const file = tokenPath()
    if (!fs.existsSync(file)) return null
    const buf = fs.readFileSync(file)
    if (buf.length === 0) return null
    if (encryptionAvailable()) {
      try {
        return safeStorage.decryptString(buf)
      } catch {
        return buf.toString('utf8').trim() || null
      }
    }
    return buf.toString('utf8').trim() || null
  } catch {
    return null
  }
}

function clearToken(): void {
  try {
    const file = tokenPath()
    if (fs.existsSync(file)) fs.rmSync(file, { force: true })
  } catch {
    // ignore
  }
}

function normalizeServerUrl(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Server URL is required.')
  }
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    throw new AppError('VALIDATION_ERROR', 'Server URL is not valid.')
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new AppError('VALIDATION_ERROR', 'Server URL must start with https:// or http://')
  }
  url.pathname = url.pathname.replace(/\/+$/, '')
  return url.toString().replace(/\/$/, '')
}

function setConnection(fields: Partial<SyncConnectionRow>): void {
  const current = readConnection() ?? {
    server_url: null,
    branch_id: null,
    branch_code: null,
    branch_name: null,
    connected_at: null,
    updated_at: null,
  }
  const next = { ...current, ...fields, updated_at: nowIso() }
  sqliteAdapter.execute(
    `UPDATE sync_connection
        SET server_url = ?, branch_id = ?, branch_code = ?, branch_name = ?,
            connected_at = ?, updated_at = ?, enabled = ?
      WHERE id = 1`,
    [next.server_url, next.branch_id, next.branch_code, next.branch_name, next.connected_at, next.updated_at, next.enabled],
  )
}

function setSyncState(fields: Partial<SyncStateRow>): void {
  const current = readState()
  const next = { ...current, ...fields }
  sqliteAdapter.execute(
    `UPDATE sync_state
        SET applying = ?, pull_cursor = ?, last_success_at = ?, last_error = ?, last_push_attempt_at = ?
      WHERE id = 1`,
    [next.applying, next.pull_cursor, next.last_success_at, next.last_error, next.last_push_attempt_at],
  )
}

function notifyRenderer(): void {
  try {
    if (typeof BrowserWindow === 'undefined' || !BrowserWindow) return
    for (const window of BrowserWindow.getAllWindows()) {
      if (!window.isDestroyed()) {
        window.webContents.send('sync:applied', { at: nowIso() })
      }
    }
  } catch {
    // Headless tests have no windows.
  }
}

export function getSyncStatus(): SyncStatus {
  const connection = readConnection()
  const state = readState()
  let pendingCount = 0
  let failedCount = 0
  try {
    pendingCount = sqliteAdapter.queryOne<{ count: number }>('SELECT COUNT(*) AS count FROM sync_outbox')?.count ?? 0
    failedCount = state.failed_count ?? 0
  } catch {
    pendingCount = 0
    failedCount = 0
  }
  const configured = Boolean(connection?.server_url && connection?.branch_id)
  const hasToken = Boolean(loadToken())
  const enabled = Boolean(connection?.enabled)
  let connectionStatus: ConnectionStatus = 'not-configured'
  if (!configured) {
    connectionStatus = 'not-configured'
  } else if (!hasToken) {
    connectionStatus = 'disconnected'
  } else {
    connectionStatus = 'connected'
  }
  return {
    enabled,
    connected: Boolean(connection?.server_url && connection?.branch_id && hasToken),
    connectionStatus,
    serverUrl: connection?.server_url ?? null,
    branchCode: connection?.branch_code ?? null,
    branchName: connection?.branch_name ?? null,
    lastSuccessAt: state.last_success_at,
    lastError: state.last_error,
    pendingCount,
    failedCount,
    lastPushAttemptAt: state.last_push_attempt_at,
    syncing: syncing || pulling,
  }
}

export async function connectSync(input: unknown, actor: ActorContext): Promise<SyncStatus> {
  requireContextPermission(actor, 'settings.manage')
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('VALIDATION_ERROR', 'Connection details are required.')
  }
  const value = input as Record<string, unknown>
  const serverUrl = normalizeServerUrl(value.serverUrl)
  const code = typeof value.code === 'string' ? value.code.trim() : ''
  if (!code) {
    throw new AppError('VALIDATION_ERROR', 'Connection code is required.')
  }

  const response = await fetch(`${serverUrl}/v1/branches/connect`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code }),
    signal: AbortSignal.timeout(15_000),
  })
  const payload = (await response.json().catch(() => null)) as
    | { ok: true; token: string; branch: { id: string; code: string; name: string } }
    | { ok: false; error?: string }
    | null

  if (!response.ok || !payload || !('ok' in payload) || !payload.ok) {
    const message =
      payload && 'error' in payload && typeof payload.error === 'string'
        ? payload.error
        : 'Unable to connect this branch.'
    throw new AppError('SYNC_CONNECT_FAILED', message)
  }

  saveToken(payload.token)
  setConnection({
    server_url: serverUrl,
    branch_id: payload.branch.id,
    branch_code: payload.branch.code,
    branch_name: payload.branch.name,
    connected_at: nowIso(),
  })
  // Local items created before connecting were marked "local"; they now belong
  // to this branch so head office can attribute them.
  sqliteAdapter.execute(
    `UPDATE products SET origin_branch_uid = ? WHERE origin_branch_uid = 'local'`,
    [payload.branch.id],
  )
  sqliteAdapter.execute(
    `UPDATE product_categories SET origin_branch_uid = ? WHERE origin_branch_uid = 'local'`,
    [payload.branch.id],
  )
  sqliteAdapter.execute(
    `UPDATE users SET origin_branch_uid = ? WHERE origin_branch_uid = 'local'`,
    [payload.branch.id],
  )
  setSyncState({ last_error: null })
  backoffMs = 0
  nextAllowedAt = 0
  recordAudit({
    userId: actor.userId,
    action: 'sync.connected',
    module: 'settings',
    recordRef: `branch:${payload.branch.code}`,
    after: { serverUrl, branchCode: payload.branch.code, branchName: payload.branch.name },
  })
  void syncNow()
  return getSyncStatus()
}

export function disconnectSync(actor: ActorContext): SyncStatus {
  requireContextPermission(actor, 'settings.manage')
  const before = readConnection()
  clearToken()
  setConnection({
    server_url: before?.server_url ?? null,
    branch_id: null,
    branch_code: null,
    branch_name: null,
    connected_at: null,
  })
  recordAudit({
    userId: actor.userId,
    action: 'sync.disconnected',
    module: 'settings',
    recordRef: before?.branch_code ? `branch:${before.branch_code}` : null,
    before: { branchCode: before?.branch_code ?? null },
    after: { connected: false },
  })
  return getSyncStatus()
}

function isSyncEnabled(): boolean {
  const connection = readConnection()
  return Boolean(connection?.enabled)
}

export function setSyncEnabled(enabled: boolean, actor: ActorContext): SyncStatus {
  requireContextPermission(actor, 'settings.manage')
  const before = readConnection()
  setConnection({ enabled: enabled ? 1 : 0 })
  recordAudit({
    userId: actor.userId,
    action: enabled ? 'sync.enabled' : 'sync.disabled',
    module: 'settings',
    recordRef: before?.branch_code ? `branch:${before.branch_code}` : null,
    before: { enabled: Boolean(before?.enabled) },
    after: { enabled },
  })
  if (enabled) {
    startSyncScheduler()
  } else {
    stopSyncScheduler()
  }
  return getSyncStatus()
}

/** Check whether the configured Head Office server is reachable. */
export async function checkConnection(): Promise<{ status: ConnectionStatus; serverUrl: string | null }> {
  const connection = readConnection()
  const serverUrl = connection?.server_url ?? null
  if (!serverUrl) {
    return { status: 'not-configured', serverUrl: null }
  }
  try {
    const response = await fetch(`${serverUrl}/health`, {
      method: 'GET',
      signal: AbortSignal.timeout(8_000),
    })
    if (response.ok) {
      return { status: 'connected', serverUrl }
    }
    return { status: 'disconnected', serverUrl }
  } catch {
    return { status: 'disconnected', serverUrl }
  }
}

export async function enableSync(token: unknown, actor: ActorContext): Promise<SyncStatus> {
  requireContextPermission(actor, 'settings.manage')
  if (typeof token !== 'string' || !token) {
    throw new AppError('VALIDATION_ERROR', 'Session token is required.')
  }

  const connection = readConnection()
  if (!connection?.server_url) {
    throw new AppError('SYNC_NOT_CONFIGURED', 'Head Office server is not configured.')
  }
  if (!connection.branch_id) {
    throw new AppError('SYNC_NOT_CONFIGURED', 'Branch identity is not set. Connect to Head Office first.')
  }
  const hasToken = Boolean(loadToken())
  if (!hasToken) {
    throw new AppError('SYNC_NOT_CONFIGURED', 'Authentication credentials are missing. Connect to Head Office first.')
  }

  // Check network / server availability without throwing on transient failure.
  const connectionCheck = await checkConnection()
  if (connectionCheck.status === 'not-configured') {
    throw new AppError('SYNC_NOT_CONFIGURED', 'Head Office server is not configured.')
  }

  setConnection({ enabled: 1 })
  recordAudit({
    userId: actor.userId,
    action: 'sync.enabled',
    module: 'settings',
    recordRef: `branch:${connection.branch_code ?? 'unknown'}`,
    before: { enabled: false },
    after: { enabled: true, serverUrl: connection.server_url },
  })
  startSyncScheduler()
  // Kick off an initial push in the background; never block the caller.
  void pushPending()
  return getSyncStatus()
}

export function disableSync(actor: ActorContext): SyncStatus {
  requireContextPermission(actor, 'settings.manage')
  const before = readConnection()
  setConnection({ enabled: 0 })
  stopSyncScheduler()
  recordAudit({
    userId: actor.userId,
    action: 'sync.disabled',
    module: 'settings',
    recordRef: before?.branch_code ? `branch:${before.branch_code}` : null,
    before: { enabled: Boolean(before?.enabled) },
    after: { enabled: false },
  })
  return getSyncStatus()
}

function toIsoUtc(value: unknown): unknown {
  if (typeof value !== 'string') return value
  const v = value.trim()
  if (!v) return v
  // SQLite datetime('now') -> "YYYY-MM-DD HH:MM:SS" (UTC). Convert to ISO UTC.
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(v)) return v.replace(' ', 'T') + 'Z'
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(v)) return v + 'Z'
  return v
}

function normalizeValueForSync(column: string, value: unknown): unknown {
  if (value === undefined) return null
  if (typeof column === 'string' && (column.endsWith('_at') || column === 'reservation_at' || column === 'expires_at')) {
    return toIsoUtc(value)
  }
  // booleans are stored as 0/1 in SQLite for some columns
  if (
    typeof value === 'number' &&
    (
      column === 'is_active' ||
      column === 'is_archived' ||
      column === 'is_available' ||
      column === 'stock_tracked' ||
      column === 'is_split' ||
      column === 'is_sold_out'
    )
  ) {
    return value === 1
  }
  if (column === 'role_keys_json' && typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return value
}

function lookupUid(table: string, id: unknown): string | null {
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) return null
  const row = sqliteAdapter.queryOne<{ uid: string | null }>(`SELECT uid FROM ${table} WHERE id = ?`, [id])
  return row?.uid ?? null
}

const SPECIAL_TARGET_COLUMNS: Record<string, string> = {
  'products.category_id': 'product_category_uid',
  'pos_sale_lines.product_id': 'product_uid',
  'audit_logs.user_id': 'actor_user_uid',
  'table_activity.actor_id': 'actor_user_uid',
}

function buildRowPayload(spec: TableSpec, raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const column of spec.columns) {
    const key = `${spec.table}.${column}`
    let value: unknown
    if (SPECIAL_TARGET_COLUMNS[key]) {
      const target = SPECIAL_TARGET_COLUMNS[key]
      if (key === 'pos_sale_lines.product_id') {
        // product_id is already a global product uid on the sale line.
        value = typeof raw[column] === 'string' ? raw[column] : null
      } else {
        const refTable = spec.refs?.[column] ?? column.replace(/_id$/, 's')
        value = lookupUid(refTable, raw[column])
      }
      out[target] = value
      continue
    }
    if (spec.refs && spec.refs[column]) {
      const refTable = spec.refs[column]
      const uidColumn = column === 'merged_into_order_id' ? 'merged_into_order_uid' : `${column.replace(/_id$/, '')}_uid`
      out[uidColumn] = lookupUid(refTable, raw[column])
      continue
    }
    if (spec.table === 'products' && column === 'image_ref') {
      out[column] = imageReferenceForSync(typeof raw[column] === 'string' ? (raw[column] as string) : null)
      continue
    }
    out[column] = normalizeValueForSync(column, raw[column])
  }
  return out
}

function readRowsForUids(spec: TableSpec, uids: string[]): Map<string, Record<string, unknown>> {
  const result = new Map<string, Record<string, unknown>>()
  if (uids.length === 0) return result
  const placeholders = uids.map(() => '?').join(', ')
  const sql = `SELECT ${spec.columns.join(', ')} FROM ${spec.table} WHERE uid IN (${placeholders})`
  const rows = sqliteAdapter.query<Record<string, unknown>>(sql, uids)
  for (const row of rows) {
    const uid = row.uid
    if (typeof uid === 'string' && uid) result.set(uid, row)
  }
  return result
}

function coalesceOutbox(rows: OutboxRow[]): { entries: Array<{ seq: number; table: string; uid: string; op: SyncOp }>; maxSeq: number } {
  const byKey = new Map<string, { seq: number; table: string; uid: string; op: SyncOp }>()
  let maxSeq = 0
  for (const row of rows) {
    if (row.seq > maxSeq) maxSeq = row.seq
    const key = `${row.table_name}::${row.row_uid}`
    const prev = byKey.get(key)
    if (!prev || row.seq >= prev.seq) {
      byKey.set(key, { seq: row.seq, table: row.table_name, uid: row.row_uid, op: row.op })
    }
  }
  return { entries: [...byKey.values()].sort((a, b) => a.seq - b.seq), maxSeq }
}

function isSkippedHeadOfficeRow(table: string, raw: Record<string, unknown>): boolean {
  if (table === 'products' || table === 'product_categories') {
    const origin = raw.origin_branch_uid
    return typeof origin !== 'string' || origin.length === 0
  }
  if (table === 'users') {
    if (raw.origin === 'head_office') return true
    try {
      const roles: unknown = raw.role_keys_json ? JSON.parse(String(raw.role_keys_json)) : []
      if (Array.isArray(roles) && (roles.includes('owner') || roles.includes('system_admin'))) {
        return true
      }
    } catch {
      // keep the user if roles cannot be parsed
    }
  }
  return false
}

function skippedDeleteTable(table: string): boolean {
  // Branch edits never delete head-office-owned rows; local menu items are archived.
  return table === 'products' || table === 'product_categories' || table === 'users'
}

function buildPushEntries(outbox: OutboxRow[]): { payloadEntries: Array<Record<string, unknown>>; maxSeq: number } {
  const { entries, maxSeq } = coalesceOutbox(outbox)
  const grouped = new Map<string, string[]>()
  for (const entry of entries) {
    if (entry.op !== 'upsert') continue
    const list = grouped.get(entry.table) ?? []
    list.push(entry.uid)
    grouped.set(entry.table, list)
  }

  const rowsByTable = new Map<string, Map<string, Record<string, unknown>>>()
  for (const [table, uids] of grouped) {
    const spec = SPEC_BY_TABLE.get(table)
    if (!spec) continue
    rowsByTable.set(table, readRowsForUids(spec, uids))
  }

  const payloadEntries: Array<Record<string, unknown>> = []
  for (const entry of entries) {
    const spec = SPEC_BY_TABLE.get(entry.table)
    if (!spec) continue
    if (entry.op === 'delete') {
      if (skippedDeleteTable(entry.table)) continue
      payloadEntries.push({ seq: entry.seq, table: entry.table, uid: entry.uid, op: 'delete' })
      continue
    }
    const raw = rowsByTable.get(entry.table)?.get(entry.uid)
    if (!raw) {
      // Row no longer exists locally; treat as delete to converge.
      if (skippedDeleteTable(entry.table)) continue
      payloadEntries.push({ seq: entry.seq, table: entry.table, uid: entry.uid, op: 'delete' })
      continue
    }
    if (isSkippedHeadOfficeRow(entry.table, raw)) {
      // Head-office menu and account rows are not uploaded by a branch.
      continue
    }
    payloadEntries.push({
      seq: entry.seq,
      table: entry.table,
      uid: entry.uid,
      op: 'upsert',
      row: buildRowPayload(spec, raw),
    })
  }
  return { payloadEntries, maxSeq }
}

export async function pushPending(policyCursor?: number): Promise<SyncStatus> {
  const connection = readConnection()
  const token = loadToken()
  if (!connection?.server_url || !connection.branch_id || !token) {
    return getSyncStatus()
  }
  if (!isSyncEnabled()) {
    return getSyncStatus()
  }
  if (syncing) return getSyncStatus()
  const now = Date.now()
  if (now < nextAllowedAt) return getSyncStatus()

  syncing = true
  setSyncState({ last_push_attempt_at: nowIso() })
  try {
    let outbox = sqliteAdapter.query<OutboxRow>(
      `SELECT seq, table_name, row_uid, op FROM sync_outbox ORDER BY seq ASC LIMIT ?`,
      [BATCH_SIZE],
    )
    if (outbox.length === 0) {
      setSyncState({ last_error: null, last_success_at: readState().last_success_at ?? nowIso(), failed_count: 0 })
      backoffMs = 0
      nextAllowedAt = 0
      return getSyncStatus()
    }

    let batch = buildPushEntries(outbox)
    // Halve the outbox window, not the entries, so what is acknowledged stays a plain prefix.
    while (outbox.length > 1 && JSON.stringify(batch.payloadEntries).length > MAX_PUSH_BYTES) {
      outbox = outbox.slice(0, Math.ceil(outbox.length / 2))
      batch = buildPushEntries(outbox)
    }
    const { payloadEntries, maxSeq } = batch

    if (payloadEntries.length === 0) {
      sqliteAdapter.execute('DELETE FROM sync_outbox WHERE seq <= ?', [maxSeq])
      setSyncState({ last_success_at: nowIso(), last_error: null, failed_count: 0 })
      backoffMs = 0
      nextAllowedAt = 0
      return getSyncStatus()
    }

    const batchId = randomUUID()
    const state = readState()
    const currentCursor = Number.isFinite(Number(state.pull_cursor)) ? Number(state.pull_cursor) : 0
    const pullCursor =
      policyCursor !== undefined && Number.isFinite(policyCursor) ? policyCursor : currentCursor
    const response = await fetch(`${connection.server_url}/v1/sync/push`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ batchId, sentAt: nowIso(), pullCursor, entries: payloadEntries }),
      signal: AbortSignal.timeout(20_000),
    })
    const body = (await response.json().catch(() => null)) as
      | { ok: true; ackedSeq: number }
      | { ok: false; error?: string; code?: string }
      | null

    if (!response.ok || !body || !('ok' in body) || !body.ok) {
      const message = body && 'error' in body && typeof body.error === 'string' ? body.error : `Push failed (${response.status})`
      throw new Error(message)
    }

    const ackedSeq = typeof body.ackedSeq === 'number' ? body.ackedSeq : maxSeq
    sqliteAdapter.execute('DELETE FROM sync_outbox WHERE seq <= ?', [ackedSeq])
    setSyncState({ last_success_at: nowIso(), last_error: null, failed_count: 0 })
    backoffMs = 0
    nextAllowedAt = 0
    return getSyncStatus()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const state = readState()
    setSyncState({ last_error: message, failed_count: Number(state.failed_count) + 1 })
    backoffMs = backoffMs === 0 ? 5_000 : Math.min(MAX_BACKOFF_MS, Math.round(backoffMs * 1.8))
    nextAllowedAt = Date.now() + backoffMs
    return getSyncStatus()
  } finally {
    syncing = false
  }
}

// ---------------------------------------------------------------------------
// Pull from head office
// ---------------------------------------------------------------------------

interface PullChange {
  seq: number
  kind?: string
  table?: string
  uid?: string | null
  op?: string
  data?: Record<string, unknown> | null
  row?: Record<string, unknown> | null
}

interface PullResponse {
  ok: true
  changes: PullChange[]
  nextCursor?: number
  cursor?: number
  hasMore?: boolean
}

function asText(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : value === null || value === undefined ? fallback : String(value)
}

function asNullableText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const text = String(value)
  return text.length > 0 ? text : null
}

function asInt(value: unknown, fallback = 0): number {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.trunc(value)
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    if (Number.isFinite(parsed)) return Math.trunc(parsed)
  }
  return fallback
}

function asBoolInt(value: unknown, fallback = 0): number {
  if (typeof value === 'boolean') return value ? 1 : 0
  if (typeof value === 'number') return value === 1 ? 1 : 0
  if (typeof value === 'string') return value === '1' || value.toLowerCase() === 'true' ? 1 : 0
  return fallback
}

function jsonList(value: unknown): string {
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      return JSON.stringify(Array.isArray(parsed) ? parsed : [])
    } catch {
      return '[]'
    }
  }
  return JSON.stringify(Array.isArray(value) ? value : [])
}

function applyCategoryChange(change: PullChange): void {
  const data = { ...(change.row ?? {}), ...(change.data ?? {}) }
  const uid = asText(change.uid ?? data.uid)
  if (!uid) return
  const key = asText(data.key)
  const name = asText(data.name, key || 'Menu category')
  const description = asNullableText(data.description)
  const sortOrder = asInt(data.sort_order ?? data.sortOrder, 0)
  const isArchived = asBoolInt(data.is_archived ?? data.isArchived, 0)
  const originBranch = asText(data.origin_branch_uid ?? data.originBranchUid)
  const op = change.op ?? 'upsert'
  const existingByUid = sqliteAdapter.queryOne<{ id: number }>(
    'SELECT id FROM product_categories WHERE uid = ?',
    [uid],
  )
  if (existingByUid) {
    if (op === 'delete') {
      sqliteAdapter.execute(
        `UPDATE product_categories SET is_archived = 1, updated_at = datetime('now') WHERE id = ?`,
        [existingByUid.id],
      )
      return
    }
    sqliteAdapter.execute(
      `UPDATE product_categories
          SET key = ?, name = ?, description = ?, sort_order = ?, is_archived = ?,
              origin_branch_uid = ?, updated_at = datetime('now')
        WHERE id = ?`,
      [key, name, description, sortOrder, isArchived, originBranch, existingByUid.id],
    )
    return
  }
  if (op === 'delete') return
  const clash = sqliteAdapter.queryOne<{ id: number; origin_branch_uid: string }>(
    'SELECT id, origin_branch_uid FROM product_categories WHERE key = ?',
    [key],
  )
  if (clash) {
    if (clash.origin_branch_uid) {
      sqliteAdapter.execute(
        `UPDATE product_categories SET key = ?, updated_at = datetime('now') WHERE id = ?`,
        [`${key}-local-${clash.id}`, clash.id],
      )
    } else {
      sqliteAdapter.execute(
        `UPDATE product_categories
            SET uid = ?, key = ?, name = ?, description = ?, sort_order = ?,
                is_archived = ?, origin_branch_uid = ?, updated_at = datetime('now')
          WHERE id = ?`,
        [uid, key, name, description, sortOrder, isArchived, originBranch, clash.id],
      )
      return
    }
  }
  sqliteAdapter.execute(
    `INSERT INTO product_categories
       (uid, key, name, description, sort_order, is_archived, origin_branch_uid, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
    [uid, key, name, description, sortOrder, isArchived, originBranch],
  )
}

function applyProductChange(change: PullChange): void {
  const data = { ...(change.row ?? {}), ...(change.data ?? {}) }
  const uid = asText(change.uid ?? data.uid)
  if (!uid) return
  const op = change.op ?? 'upsert'
  if (op === 'delete') {
    const existing = sqliteAdapter.queryOne<{ id: number }>('SELECT id FROM products WHERE uid = ?', [uid])
    if (existing) {
      // Sold history references the product: archive instead of deleting.
      sqliteAdapter.execute(
        `UPDATE products SET is_archived = 1, updated_at = datetime('now') WHERE id = ?`,
        [existing.id],
      )
    }
    return
  }
  const sku = asText(data.sku ?? data.code)
  const name = asText(data.name, sku || 'Menu item')
  const description = asNullableText(data.description)
  const categoryUid = asText(data.category_uid ?? data.product_category_uid)
  const categoryKey = asText(data.category_key)
  let categoryId: number | null = null
  if (categoryUid) {
    categoryId =
      sqliteAdapter.queryOne<{ id: number }>('SELECT id FROM product_categories WHERE uid = ?', [categoryUid])?.id ??
      null
  }
  if (categoryId === null && categoryKey) {
    categoryId =
      sqliteAdapter.queryOne<{ id: number }>('SELECT id FROM product_categories WHERE key = ?', [categoryKey])?.id ??
      null
  }
  if (categoryId === null) {
    categoryId =
      sqliteAdapter.queryOne<{ id: number }>(
        'SELECT id FROM product_categories ORDER BY sort_order ASC, id ASC LIMIT 1',
      )?.id ?? null
  }
  if (categoryId === null) {
    const catId = sqliteAdapter.execute(
      `INSERT INTO product_categories (key, name, sort_order, is_archived, origin_branch_uid)
       VALUES ('uncategorised', 'Menu', 0, 0, '')`,
    ).lastInsertRowid
    categoryId = catId
  }
  const priceCents = asInt(data.price_cents ?? data.priceCents, 0)
  const costPriceCents = asInt(data.cost_price_cents ?? data.costPriceCents, 0)
  const imageRaw = asNullableText(data.image_ref ?? data.imageRef)
  const imageRef = imageRaw ? storeImageReference(imageRaw, uid) : null
  const badge = asNullableText(data.badge)
  const tagsJson = jsonList(data.tags_json ?? data.tags ?? [])
  const modifiersJson = jsonList(data.modifiers_json ?? data.modifiers ?? [])
  const isAvailable = asBoolInt(data.is_available ?? data.isAvailable, 1)
  const stockTracked = asBoolInt(data.stock_tracked ?? data.stockTracked, 0)
  const stockQty = typeof data.stock_qty === 'number' ? data.stock_qty : Number(data.stock_qty ?? 0) || 0
  const isArchived = asBoolInt(data.is_archived ?? data.isArchived, 0)
  const sortOrder = asInt(data.sort_order ?? data.sortOrder, 0)
  const originBranch = asText(data.origin_branch_uid ?? data.originBranchUid)

  const existingByUid = sqliteAdapter.queryOne<{ id: number; uid: string }>(
    'SELECT id, uid FROM products WHERE uid = ?',
    [uid],
  )
  if (existingByUid) {
    sqliteAdapter.execute(
      `UPDATE products
          SET sku = ?, name = ?, description = ?, category_id = ?, price_cents = ?,
              cost_price_cents = ?, image_ref = ?, badge = ?, tags_json = ?, modifiers_json = ?,
              is_available = ?, stock_tracked = ?, stock_qty = ?, is_archived = ?,
              sort_order = ?, origin_branch_uid = ?, updated_at = datetime('now')
        WHERE id = ?`,
      [
        sku,
        name,
        description,
        categoryId,
        priceCents,
        costPriceCents,
        imageRef,
        badge,
        tagsJson,
        modifiersJson,
        isAvailable,
        stockTracked,
        stockQty,
        isArchived,
        sortOrder,
        originBranch,
        existingByUid.id,
      ],
    )
    return
  }
  const clash = sku
    ? sqliteAdapter.queryOne<{ id: number; uid: string; origin_branch_uid: string }>(
        'SELECT id, uid, origin_branch_uid FROM products WHERE sku = ?',
        [sku],
      )
    : undefined
  if (clash) {
    if (clash.origin_branch_uid) {
      sqliteAdapter.execute(
        `UPDATE products SET sku = ?, updated_at = datetime('now') WHERE id = ?`,
        [`${sku}-local-${clash.id}`, clash.id],
      )
    } else {
      // The branch's seeded copy of a head-office item adopts the cloud uid.
      const oldUid = clash.uid
      sqliteAdapter.execute('UPDATE products SET uid = ? WHERE id = ?', [uid, clash.id])
      if (oldUid && oldUid !== uid) {
        const state = sqliteAdapter.queryOne<{ uid: string }>(
          'SELECT uid FROM branch_product_state WHERE product_uid = ?',
          [oldUid],
        )
        if (state) {
          sqliteAdapter.execute('UPDATE branch_product_state SET product_uid = ? WHERE uid = ?', [
            uid,
            state.uid,
          ])
        }
      }
      sqliteAdapter.execute(
        `UPDATE products
            SET name = ?, description = ?, category_id = ?, price_cents = ?, cost_price_cents = ?,
                image_ref = ?, badge = ?, tags_json = ?, modifiers_json = ?, is_available = ?,
                stock_tracked = ?, stock_qty = ?, is_archived = ?, sort_order = ?,
                origin_branch_uid = ?, updated_at = datetime('now')
          WHERE id = ?`,
        [
          name,
          description,
          categoryId,
          priceCents,
          costPriceCents,
          imageRef,
          badge,
          tagsJson,
          modifiersJson,
          isAvailable,
          stockTracked,
          stockQty,
          isArchived,
          sortOrder,
          originBranch,
          clash.id,
        ],
      )
      return
    }
  }
  sqliteAdapter.execute(
    `INSERT INTO products
       (uid, sku, name, description, category_id, price_cents, cost_price_cents, image_ref,
        badge, tags_json, modifiers_json, is_available, stock_tracked, stock_qty, is_archived,
        sort_order, origin_branch_uid, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
    [
      uid,
      sku,
      name,
      description,
      categoryId,
      priceCents,
      costPriceCents,
      imageRef,
      badge,
      tagsJson,
      modifiersJson,
      isAvailable,
      stockTracked,
      stockQty,
      isArchived,
      sortOrder,
      originBranch,
    ],
  )
}

function applySettingsChange(change: PullChange): void {
  const data = { ...(change.data ?? {}), ...(change.row ?? {}) }
  const settings =
    data.settings && typeof data.settings === 'object' && !Array.isArray(data.settings)
      ? (data.settings as Record<string, unknown>)
      : data
  for (const [key, value] of Object.entries(settings)) {
    if (key === 'uid' || key === 'seq' || key === 'kind') continue
    if (value === undefined) continue
    sqliteAdapter.execute(
      `INSERT INTO head_office_settings (key, value_json, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET
         value_json = excluded.value_json,
         updated_at = excluded.updated_at`,
      [key, JSON.stringify(value)],
    )
  }
}

function applyPoliciesChange(change: PullChange): void {
  const data = { ...(change.data ?? {}), ...(change.row ?? {}) }
  const policies =
    data.policies && typeof data.policies === 'object' && !Array.isArray(data.policies)
      ? (data.policies as Record<string, unknown>)
      : data
  replacePoliciesFromSync(policies)
}

function applyFeaturesChange(change: PullChange): void {
  const data = { ...(change.data ?? {}), ...(change.row ?? {}) }
  const features =
    data.features && typeof data.features === 'object' && !Array.isArray(data.features)
      ? (data.features as Record<string, unknown>)
      : data
  for (const [key, value] of Object.entries(features)) {
    if (value === undefined || key === 'uid' || key === 'seq' || key === 'kind') continue
    const enabled = typeof value === 'boolean' ? value : Boolean(value)
    sqliteAdapter.execute(
      `INSERT INTO branch_features (key, enabled, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`,
      [key, enabled ? 1 : 0],
    )
    sqliteAdapter.execute(
      `UPDATE feature_definitions SET enabled = ?, updated_at = datetime('now') WHERE key = ?`,
      [enabled ? 1 : 0, key],
    )
  }
}

function roleKeysFromUserData(data: Record<string, unknown>): string[] {
  const raw = data.role_keys ?? data.roleKeys ?? data.role_keys_json
  if (Array.isArray(raw)) return raw.filter((item): item is string => typeof item === 'string')
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed.filter((item): item is string => typeof item === 'string')
    } catch {
      // ignore
    }
  }
  if (typeof data.roles === 'string') return data.roles.split(',').map((s) => s.trim()).filter(Boolean)
  if (Array.isArray(data.roles)) return data.roles.filter((item): item is string => typeof item === 'string')
  return []
}

function applyUserChange(change: PullChange, branchId: string): void {
  const data = { ...(change.row ?? {}), ...(change.data ?? {}) }
  const uid = asText(change.uid ?? data.uid)
  if (!uid) return
  if ((change.op ?? 'upsert') === 'delete') {
    const existing = sqliteAdapter.queryOne<{ id: number; origin: string }>(
      'SELECT id, origin FROM users WHERE uid = ?',
      [uid],
    )
    if (existing && existing.origin !== 'head_office') {
      sqliteAdapter.execute(
        `UPDATE users SET is_active = 0, updated_at = datetime('now') WHERE id = ?`,
        [existing.id],
      )
      sqliteAdapter.execute(
        `UPDATE user_sessions SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL`,
        [existing.id],
      )
    }
    return
  }
  let username = asText(data.username).trim()
  if (!username) return
  const fullName = asText(data.full_name ?? data.fullName, username)
  const passwordHash = asText(data.password_hash ?? data.passwordHash)
  const passwordSalt = asText(data.password_salt ?? data.passwordSalt)
  const isActive = asBoolInt(data.is_active ?? data.isActive ?? true, 1)
  const origin: 'branch' | 'head_office' = asText(data.origin) === 'branch' ? 'branch' : 'head_office'
  const originBranch = asText(data.origin_branch_uid ?? data.originBranchUid) || branchId
  const roleKeys = roleKeysFromUserData(data).filter((key) => key !== 'owner' && key !== 'system_admin')
  const rolesJson = JSON.stringify(roleKeys)
  let renameRequired = 0
  let pendingUsername: string | null = null

  const existing = sqliteAdapter.queryOne<{
    id: number
    origin: string
    is_active: number
    username: string
  }>('SELECT id, origin, is_active, username FROM users WHERE uid = ?', [uid])

  const clash = sqliteAdapter.queryOne<{ id: number; uid: string | null; origin: string }>(
    'SELECT id, uid, origin FROM users WHERE username = ? AND (uid IS NOT ? OR ? IS NULL) AND id IS NOT ?',
    [username, uid, existing ? uid : null, existing?.id ?? 0],
  )
  if (clash) {
    if (existing && clash.id === existing.id) {
      // Same row, no clash.
    } else if (clash.origin === 'head_office') {
      if (origin === 'branch') {
        // Head office account wins the username; the local branch account is renamed and flagged.
        const suffix = `__local_${clash.id}`
        username = `${username.slice(0, Math.max(1, 64 - suffix.length))}${suffix}`
        renameRequired = 1
        pendingUsername = asText(data.username).trim()
        pendingUsername = pendingUsername || null
      } else {
        return
      }
    } else {
      // Existing local branch account loses to an incoming head-office account (or duplicate).
      const suffix = `__local_${clash.id}`
      sqliteAdapter.execute(
        `UPDATE users
            SET username = ?, rename_required = 1, pending_username = ?, updated_at = datetime('now')
          WHERE id = ?`,
        [`${username.slice(0, Math.max(1, 64 - suffix.length))}${suffix}`, username, clash.id],
      )
    }
    if (!username) return
  }

  if (!existing) {
    if (!passwordHash || !passwordSalt) return
    const created = sqliteAdapter.execute(
      `INSERT INTO users
         (uid, username, full_name, password_hash, password_salt, is_active, origin,
          origin_branch_uid, role_keys_json, rename_required, pending_username, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
      [
        uid,
        username,
        fullName,
        passwordHash,
        passwordSalt,
        isActive,
        origin,
        originBranch,
        rolesJson,
        renameRequired,
        pendingUsername,
      ],
    )
    const userId = Number(created.lastInsertRowid)
    rebuildUserRoles(userId, roleKeys)
    if (isActive === 0) revokeUserSessions(userId)
    return
  }

  if (!passwordHash || !passwordSalt) {
    // Keep existing credentials if a change omitted them.
    const current = sqliteAdapter.queryOne<{ password_hash: string; password_salt: string }>(
      'SELECT password_hash, password_salt FROM users WHERE id = ?',
      [existing.id],
    )
    if (!current) return
    sqliteAdapter.execute(
      `UPDATE users
          SET username = ?, full_name = ?, is_active = ?, origin = ?, origin_branch_uid = ?,
              role_keys_json = ?, rename_required = ?, pending_username = ?, updated_at = datetime('now')
        WHERE id = ?`,
      [
        username,
        fullName,
        isActive,
        origin,
        originBranch,
        rolesJson,
        renameRequired,
        pendingUsername,
        existing.id,
      ],
    )
  } else {
    sqliteAdapter.execute(
      `UPDATE users
          SET username = ?, full_name = ?, password_hash = ?, password_salt = ?,
              is_active = ?, origin = ?, origin_branch_uid = ?,
              role_keys_json = ?, rename_required = ?, pending_username = ?, updated_at = datetime('now')
        WHERE id = ?`,
      [
        username,
        fullName,
        passwordHash,
        passwordSalt,
        isActive,
        origin,
        originBranch,
        rolesJson,
        renameRequired,
        pendingUsername,
        existing.id,
      ],
    )
  }
  if (existing.is_active === 1 && isActive === 0) {
    revokeUserSessions(existing.id)
  }
  if (isActive === 0) revokeUserSessions(existing.id)
  rebuildUserRoles(existing.id, roleKeys)
}

function revokeUserSessions(userId: number): void {
  sqliteAdapter.execute(
    `UPDATE user_sessions SET revoked_at = datetime('now')
      WHERE user_id = ? AND revoked_at IS NULL`,
    [userId],
  )
}

function rebuildUserRoles(userId: number, roleKeys: string[]): void {
  sqliteAdapter.execute('DELETE FROM user_roles WHERE user_id = ?', [userId])
  for (const roleKey of roleKeys) {
    const role = sqliteAdapter.queryOne<{ id: number }>('SELECT id FROM roles WHERE key = ?', [roleKey])
    if (role) {
      sqliteAdapter.execute('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)', [
        userId,
        role.id,
      ])
    }
  }
}

function applyBranchProductStateChange(change: PullChange): void {
  const data = { ...(change.row ?? {}), ...(change.data ?? {}) }
  const uid = asText(change.uid ?? data.uid)
  if (!uid) return
  if ((change.op ?? 'upsert') === 'delete') {
    sqliteAdapter.execute('DELETE FROM branch_product_state WHERE uid = ?', [uid])
    return
  }
  const productUid = asText(data.product_uid ?? data.productUid)
  if (!productUid) return
  const isSoldOut = asBoolInt(data.is_sold_out ?? data.isSoldOut, 0)
  const overrideRaw = data.price_override_cents ?? data.priceOverrideCents
  const override =
    overrideRaw === null || overrideRaw === undefined || overrideRaw === ''
      ? null
      : asInt(overrideRaw, 0)
  const existing = sqliteAdapter.queryOne<{ uid: string }>(
    'SELECT uid FROM branch_product_state WHERE uid = ? OR product_uid = ? LIMIT 1',
    [uid, productUid],
  )
  if (existing) {
    sqliteAdapter.execute(
      `UPDATE branch_product_state
          SET product_uid = ?, is_sold_out = ?, price_override_cents = ?
        WHERE uid = ?`,
      [productUid, isSoldOut, override, existing.uid],
    )
    return
  }
  sqliteAdapter.execute(
    `INSERT INTO branch_product_state (uid, product_uid, is_sold_out, price_override_cents)
     VALUES (?, ?, ?, ?)`,
    [uid, productUid, isSoldOut, override],
  )
}

function applyPullChange(change: PullChange, branchId: string): void {
  const kind = change.kind ?? change.table ?? ''
  switch (kind) {
    case 'category':
    case 'product_categories':
      applyCategoryChange(change)
      return
    case 'product':
    case 'products':
      applyProductChange(change)
      return
    case 'settings':
      applySettingsChange(change)
      return
    case 'policies':
    case 'permissions':
      applyPoliciesChange(change)
      return
    case 'features':
      applyFeaturesChange(change)
      return
    case 'user':
    case 'users':
      applyUserChange(change, branchId)
      return
    case 'branch_product_state':
      applyBranchProductStateChange(change)
      return
    default:
      return
  }
}

export async function pullPending(): Promise<SyncStatus> {
  const connection = readConnection()
  const token = loadToken()
  if (!connection?.server_url || !connection.branch_id || !token) {
    return getSyncStatus()
  }
  if (!isSyncEnabled()) {
    return getSyncStatus()
  }
  if (pulling || syncing) return getSyncStatus()
  pulling = true
  try {
    let cursor = Number(readState().pull_cursor ?? 0)
    if (!Number.isFinite(cursor) || cursor < 0) cursor = 0
    let appliedAny = false
    for (let page = 0; page < MAX_PULL_PAGES; page += 1) {
      const response = await fetch(
        `${connection.server_url}/v1/sync/pull?since=${encodeURIComponent(String(cursor))}&limit=${PULL_PAGE_LIMIT}`,
        {
          headers: { authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(20_000),
        },
      )
      const body = (await response.json().catch(() => null)) as
        | PullResponse
        | { ok: false; error?: string }
        | null
      if (!response.ok || !body || !('ok' in body) || !body.ok) {
        const message =
          body && 'error' in body && typeof body.error === 'string'
            ? body.error
            : `Pull failed (${response.status})`
        throw new Error(message)
      }
      const changes = Array.isArray(body.changes) ? body.changes : []
      const nextCursor =
        typeof body.nextCursor === 'number'
          ? body.nextCursor
          : typeof body.cursor === 'number'
            ? body.cursor
            : changes.reduce((max, change) => Math.max(max, asInt(change.seq, 0)), cursor)
      if (changes.length > 0) {
        sqliteAdapter.transaction(() => {
          sqliteAdapter.execute('UPDATE sync_state SET applying = 1 WHERE id = 1')
          for (const change of changes) {
            applyPullChange(change, connection.branch_id as string)
          }
          sqliteAdapter.execute(
            'UPDATE sync_state SET pull_cursor = ?, applying = 0 WHERE id = 1',
            [String(nextCursor)],
          )
        })
        appliedAny = true
      } else if (String(nextCursor) !== readState().pull_cursor && nextCursor > cursor) {
        setSyncState({ pull_cursor: String(nextCursor) })
      }
      cursor = nextCursor
      setSyncState({ last_success_at: nowIso(), last_error: null, failed_count: 0 })
      backoffMs = 0
      nextAllowedAt = 0
      if (!body.hasMore || changes.length === 0) break
    }
    if (appliedAny) notifyRenderer()
    return getSyncStatus()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const state = readState()
    setSyncState({ last_error: message, applying: 0, failed_count: Number(state.failed_count) + 1 })
    backoffMs = backoffMs === 0 ? 5_000 : Math.min(MAX_BACKOFF_MS, Math.round(backoffMs * 1.8))
    nextAllowedAt = Date.now() + backoffMs
    return getSyncStatus()
  } finally {
    pulling = false
  }
}

/** Pull head-office changes first, then upload branch changes. */
export async function syncNow(): Promise<SyncStatus> {
  const cursorBeforePull = Number(readState().pull_cursor ?? 0)
  await pullPending()
  // Work done while offline was created before this pull; let the server know
  // the policy cursor that was in force when it happened.
  return pushPending(Number.isFinite(cursorBeforePull) ? cursorBeforePull : undefined)
}

export function startSyncScheduler(): void {
  if (syncTimer) return
  // Only run automatic sync when the user has switched it on.
  if (!isSyncEnabled()) return
  // Best effort: don't crash app startup if sync tables are missing yet.
  try {
    getSyncStatus()
  } catch {
    return
  }
  syncTimer = setInterval(() => {
    void syncNow()
  }, SYNC_INTERVAL_MS)
  // Kick once shortly after startup.
  setTimeout(() => void syncNow(), 3_000)
}

export function stopSyncScheduler(): void {
  if (syncTimer) {
    clearInterval(syncTimer)
    syncTimer = null
  }
}

export function scheduleSyncSoon(): void {
  // Called after a local sale/change; never blocks caller. No-op when sync is off.
  if (!isSyncEnabled()) return
  setTimeout(() => void syncNow(), 1_000)
}
