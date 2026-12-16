import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { app, safeStorage } from 'electron'

import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { requirePermission as requireContextPermission, type ActorContext } from './rbac-service'
import { recordAudit } from './audit-service'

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
}

interface SyncStateRow {
  applying: number
  pull_cursor: string | null
  last_success_at: string | null
  last_error: string | null
  last_push_attempt_at: string | null
}

export interface SyncStatus {
  connected: boolean
  serverUrl: string | null
  branchCode: string | null
  branchName: string | null
  lastSuccessAt: string | null
  lastError: string | null
  pendingCount: number
  lastPushAttemptAt: string | null
  syncing: boolean
}

interface TableSpec {
  table: string
  columns: string[]
  refs?: Record<string, string>
}

const TABLE_SPECS: TableSpec[] = [
  { table: 'users', columns: ['uid', 'username', 'full_name', 'password_hash', 'password_salt', 'is_active', 'created_at', 'updated_at', 'last_login_at'] },
  { table: 'zones', columns: ['uid', 'key', 'name', 'description', 'sort_order', 'is_archived', 'created_at', 'updated_at'] },
  { table: 'product_categories', columns: ['uid', 'key', 'name', 'description', 'sort_order', 'is_archived', 'created_at', 'updated_at'] },
  { table: 'products', columns: ['uid', 'category_id', 'sku', 'name', 'description', 'price_cents', 'cost_price_cents', 'image_ref', 'badge', 'tags_json', 'modifiers_json', 'is_available', 'stock_tracked', 'stock_qty', 'is_archived', 'sort_order', 'created_at', 'updated_at'], refs: { category_id: 'product_categories' } },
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
const SYNC_INTERVAL_MS = 15_000
const MAX_BACKOFF_MS = 5 * 60 * 1000

let syncTimer: NodeJS.Timeout | null = null
let syncing = false
let backoffMs = 0
let nextAllowedAt = 0

function nowIso(): string {
  return new Date().toISOString()
}

function tokenPath(): string {
  return path.join(app.getPath('userData'), 'sync-token.bin')
}

function readConnection(): SyncConnectionRow | null {
  try {
    return (
      sqliteAdapter.queryOne<SyncConnectionRow>(
        `SELECT server_url, branch_id, branch_code, branch_name, connected_at, updated_at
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
        `SELECT applying, pull_cursor, last_success_at, last_error, last_push_attempt_at
           FROM sync_state WHERE id = 1`,
      ) ?? { applying: 0, pull_cursor: null, last_success_at: null, last_error: null, last_push_attempt_at: null }
    )
  } catch {
    return { applying: 0, pull_cursor: null, last_success_at: null, last_error: null, last_push_attempt_at: null }
  }
}

function saveToken(token: string): void {
  const file = tokenPath()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (safeStorage.isEncryptionAvailable()) {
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
    if (safeStorage.isEncryptionAvailable()) {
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
        SET server_url = ?, branch_id = ?, branch_code = ?, branch_name = ?, connected_at = ?, updated_at = ?
      WHERE id = 1`,
    [next.server_url, next.branch_id, next.branch_code, next.branch_name, next.connected_at, next.updated_at],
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

export function getSyncStatus(): SyncStatus {
  const connection = readConnection()
  const state = readState()
  let pendingCount = 0
  try {
    pendingCount = sqliteAdapter.queryOne<{ count: number }>('SELECT COUNT(*) AS count FROM sync_outbox')?.count ?? 0
  } catch {
    pendingCount = 0
  }
  return {
    connected: Boolean(connection?.server_url && connection?.branch_id && loadToken()),
    serverUrl: connection?.server_url ?? null,
    branchCode: connection?.branch_code ?? null,
    branchName: connection?.branch_name ?? null,
    lastSuccessAt: state.last_success_at,
    lastError: state.last_error,
    pendingCount,
    lastPushAttemptAt: state.last_push_attempt_at,
    syncing,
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
  void pushPending()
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
  if (typeof value === 'number' && (column === 'is_active' || column === 'is_archived' || column === 'is_available' || column === 'stock_tracked' || column === 'is_split')) {
    return value === 1
  }
  return value
}

function lookupUid(table: string, id: unknown): string | null {
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0) return null
  const row = sqliteAdapter.queryOne<{ uid: string | null }>(`SELECT uid FROM ${table} WHERE id = ?`, [id])
  return row?.uid ?? null
}

function buildRowPayload(spec: TableSpec, raw: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const column of spec.columns) {
    const value = raw[column]
    if (spec.refs && spec.refs[column]) {
      const refTable = spec.refs[column]
      const uidColumn = column === 'merged_into_order_id' ? 'merged_into_order_uid' : `${column.replace(/_id$/, '')}_uid`
      out[uidColumn] = lookupUid(refTable, value)
      continue
    }
    out[column] = normalizeValueForSync(column, value)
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

export async function pushPending(): Promise<SyncStatus> {
  const connection = readConnection()
  const token = loadToken()
  if (!connection?.server_url || !connection.branch_id || !token) {
    return getSyncStatus()
  }
  if (syncing) return getSyncStatus()
  const now = Date.now()
  if (now < nextAllowedAt) return getSyncStatus()

  syncing = true
  setSyncState({ last_push_attempt_at: nowIso() })
  try {
    const outbox = sqliteAdapter.query<OutboxRow>(
      `SELECT seq, table_name, row_uid, op FROM sync_outbox ORDER BY seq ASC LIMIT ?`,
      [BATCH_SIZE],
    )
    if (outbox.length === 0) {
      setSyncState({ last_error: null, last_success_at: readState().last_success_at ?? nowIso() })
      backoffMs = 0
      nextAllowedAt = 0
      return getSyncStatus()
    }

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
        payloadEntries.push({ seq: entry.seq, table: entry.table, uid: entry.uid, op: 'delete' })
        continue
      }
      const raw = rowsByTable.get(entry.table)?.get(entry.uid)
      if (!raw) {
        // Row no longer exists locally; treat as delete to converge.
        payloadEntries.push({ seq: entry.seq, table: entry.table, uid: entry.uid, op: 'delete' })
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

    const batchId = randomUUID()
    const response = await fetch(`${connection.server_url}/v1/sync/push`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ batchId, sentAt: nowIso(), entries: payloadEntries }),
      signal: AbortSignal.timeout(20_000),
    })
    const body = (await response.json().catch(() => null)) as
      | { ok: true; ackedSeq: number }
      | { ok: false; error?: string }
      | null

    if (!response.ok || !body || !('ok' in body) || !body.ok) {
      const message = body && 'error' in body && typeof body.error === 'string' ? body.error : `Push failed (${response.status})`
      throw new Error(message)
    }

    const ackedSeq = typeof body.ackedSeq === 'number' ? body.ackedSeq : maxSeq
    sqliteAdapter.execute('DELETE FROM sync_outbox WHERE seq <= ?', [ackedSeq])
    setSyncState({ last_success_at: nowIso(), last_error: null })
    backoffMs = 0
    nextAllowedAt = 0
    return getSyncStatus()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    setSyncState({ last_error: message })
    backoffMs = backoffMs === 0 ? 5_000 : Math.min(MAX_BACKOFF_MS, Math.round(backoffMs * 1.8))
    nextAllowedAt = Date.now() + backoffMs
    return getSyncStatus()
  } finally {
    syncing = false
  }
}

export function startSyncScheduler(): void {
  if (syncTimer) return
  // Best effort: don't crash app startup if sync tables are missing yet.
  try {
    getSyncStatus()
  } catch {
    return
  }
  syncTimer = setInterval(() => {
    void pushPending()
  }, SYNC_INTERVAL_MS)
  // Kick once shortly after startup.
  setTimeout(() => void pushPending(), 3_000)
}

export function stopSyncScheduler(): void {
  if (syncTimer) {
    clearInterval(syncTimer)
    syncTimer = null
  }
}

export function scheduleSyncSoon(): void {
  // Called after a local sale/change; never blocks caller.
  setTimeout(() => void pushPending(), 1_000)
}
