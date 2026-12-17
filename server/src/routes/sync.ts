import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { ensureAuthTables, generateToken, hashToken, requireBranch } from '../auth.js'
import { isUploadAllowed, POLICY_KEYS, type PolicyKey } from '../policies.js'
import {
  branchStatePayload,
  emitBranchState,
  emitCategory,
  emitProduct,
  emitUser,
  HEAD_OFFICE_BRANCH,
  type BranchProductStateRow,
  type CategoryRow,
  type ProductRow,
  type UserRow,
} from '../sync-payloads.js'

interface ConnectBody {
  code?: unknown
}

interface PushBody {
  batchId?: unknown
  sentAt?: unknown
  pullCursor?: unknown
  entries?: unknown
}

interface SyncEntry {
  seq: number
  table: string
  uid: string
  op: 'upsert' | 'delete'
  row?: Record<string, unknown> | null
}

interface DbLike {
  query: <R = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ rows: R[]; rowCount?: number | null }>
}

class SyncError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const ALLOWED_TABLES = new Set([
  'audit_logs',
  'bill_split_lines',
  'bill_splits',
  'branch_product_state',
  'customers',
  'dining_tables',
  'inventory_items',
  'order_lines',
  'pos_sale_lines',
  'pos_sales',
  'product_categories',
  'products',
  'reservations',
  'table_activity',
  'table_merge_members',
  'table_merges',
  'table_orders',
  'users',
  'waiter_sections',
  'zones',
])

function parseEntries(value: unknown): SyncEntry[] {
  if (!Array.isArray(value)) throw new Error('entries must be an array')
  return value.map((entry, index) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`entries[${index}] must be an object`)
    }
    const row = entry as Record<string, unknown>
    const seq = row.seq
    const table = row.table
    const uid = row.uid
    const op = row.op
    if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 0) {
      throw new Error(`entries[${index}].seq must be a non-negative integer`)
    }
    if (typeof table !== 'string' || !ALLOWED_TABLES.has(table)) {
      throw new Error(`entries[${index}].table is not supported`)
    }
    if (typeof uid !== 'string' || uid.length < 8) {
      throw new Error(`entries[${index}].uid is required`)
    }
    if (op !== 'upsert' && op !== 'delete') {
      throw new Error(`entries[${index}].op must be upsert or delete`)
    }
    const payload = row.row
    if (op === 'upsert' && (!payload || typeof payload !== 'object' || Array.isArray(payload))) {
      throw new Error(`entries[${index}].row is required for upsert`)
    }
    return {
      seq,
      table,
      uid,
      op,
      row:
        payload && typeof payload === 'object' && !Array.isArray(payload)
          ? (payload as Record<string, unknown>)
          : null,
    }
  })
}

class PolicyChecker {
  private cache = new Map<string, boolean>()

  private db: DbLike
  private branchId: string
  private pullCursor: number

  constructor(db: DbLike, branchId: string, pullCursor: number) {
    this.db = db
    this.branchId = branchId
    this.pullCursor = pullCursor
  }

  async allowed(key: PolicyKey): Promise<boolean> {
    const cached = this.cache.get(key)
    if (cached !== undefined) return cached
    const result = await isUploadAllowed(this.db as never, this.branchId, key, this.pullCursor)
    this.cache.set(key, result)
    return result
  }

  async assert(key: PolicyKey): Promise<void> {
    if (!(await this.allowed(key))) {
      throw new SyncError(403, `Branch is not allowed to change ${key}`)
    }
  }
}

function parseRoleKeys(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string')
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value)
      if (Array.isArray(parsed)) return parsed.filter((item): item is string => typeof item === 'string')
    } catch {
      return []
    }
  }
  return []
}

async function upsertRow(db: DbLike, table: string, row: Record<string, unknown>): Promise<void> {
  const columns = Object.keys(row).filter((key) => /^[a-z_][a-z0-9_]*$/i.test(key))
  if (!columns.includes('uid') || !columns.includes('branch_id')) {
    throw new SyncError(400, 'row must include uid')
  }
  const values = columns.map((key) => row[key] ?? null)
  const placeholders = columns.map((_, index) => `$${index + 1}`)
  const updates = columns
    .filter((column) => column !== 'uid' && column !== 'branch_id')
    .map((column) => `${column} = EXCLUDED.${column}`)
  const updateSql =
    updates.length > 0 ? `DO UPDATE SET ${updates.join(', ')}, received_at = now()` : 'DO NOTHING'
  await db.query(
    `INSERT INTO ${table} (${columns.join(', ')})
     VALUES (${placeholders.join(', ')})
     ON CONFLICT (uid) ${updateSql}`,
    values,
  )
}

async function applyProductEntry(
  db: DbLike,
  branchId: string,
  entry: SyncEntry,
  policies: PolicyChecker,
): Promise<void> {
  if (entry.op === 'delete') {
    const existing = await db.query<{ branch_id: string; origin_branch_uid: string }>(
      'SELECT branch_id, origin_branch_uid FROM products WHERE uid = $1',
      [entry.uid],
    )
    if (!existing.rows[0]) return
    if (existing.rows[0].branch_id !== branchId || existing.rows[0].origin_branch_uid !== branchId) {
      throw new SyncError(403, 'Branch cannot delete a head-office menu item')
    }
    await policies.assert('menu.editLocalItems')
    await db.query(
      `UPDATE products SET is_archived = TRUE, received_at = now() WHERE uid = $1 AND branch_id = $2`,
      [entry.uid, branchId],
    )
    const updated = await db.query<ProductRow>('SELECT * FROM products WHERE uid = $1', [entry.uid])
    if (updated.rows[0]) await emitProduct(db, branchId, updated.rows[0])
    return
  }
  const raw = entry.row ?? {}
  const originBranch = typeof raw.origin_branch_uid === 'string' ? raw.origin_branch_uid : ''
  if (!originBranch || originBranch !== branchId) {
    throw new SyncError(403, 'Branch can only upload its own local menu items')
  }
  const existing = await db.query<{ branch_id: string; origin_branch_uid: string }>(
    'SELECT branch_id, origin_branch_uid FROM products WHERE uid = $1',
    [entry.uid],
  )
  if (existing.rows[0]) {
    if (existing.rows[0].branch_id !== branchId || existing.rows[0].origin_branch_uid !== branchId) {
      throw new SyncError(403, 'Branch cannot edit a head-office menu item here')
    }
    await policies.assert('menu.editLocalItems')
  } else {
    await policies.assert('menu.addLocalItems')
  }
  await upsertRow(db, 'products', {
    ...raw,
    uid: entry.uid,
    branch_id: branchId,
    origin_branch_uid: branchId,
  })
  const saved = await db.query<ProductRow>('SELECT * FROM products WHERE uid = $1', [entry.uid])
  if (saved.rows[0]) await emitProduct(db, branchId, saved.rows[0])
}

async function applyCategoryEntry(
  db: DbLike,
  branchId: string,
  entry: SyncEntry,
  policies: PolicyChecker,
): Promise<void> {
  if (entry.op === 'delete') {
    const existing = await db.query<{ branch_id: string; origin_branch_uid: string }>(
      'SELECT branch_id, origin_branch_uid FROM product_categories WHERE uid = $1',
      [entry.uid],
    )
    if (!existing.rows[0]) return
    if (existing.rows[0].branch_id !== branchId || existing.rows[0].origin_branch_uid !== branchId) {
      throw new SyncError(403, 'Branch cannot delete a head-office category')
    }
    await policies.assert('menu.editLocalItems')
    await db.query(
      `UPDATE product_categories SET is_archived = TRUE, received_at = now() WHERE uid = $1 AND branch_id = $2`,
      [entry.uid, branchId],
    )
    const updated = await db.query<CategoryRow>('SELECT * FROM product_categories WHERE uid = $1', [entry.uid])
    if (updated.rows[0]) await emitCategory(db, branchId, updated.rows[0])
    return
  }
  const raw = entry.row ?? {}
  const originBranch = typeof raw.origin_branch_uid === 'string' ? raw.origin_branch_uid : ''
  if (!originBranch || originBranch !== branchId) {
    throw new SyncError(403, 'Branch can only upload its own local categories')
  }
  const existing = await db.query<{ branch_id: string; origin_branch_uid: string }>(
    'SELECT branch_id, origin_branch_uid FROM product_categories WHERE uid = $1',
    [entry.uid],
  )
  if (existing.rows[0]) {
    if (existing.rows[0].branch_id !== branchId || existing.rows[0].origin_branch_uid !== branchId) {
      throw new SyncError(403, 'Branch cannot edit a head-office category here')
    }
    await policies.assert('menu.editLocalItems')
  } else {
    await policies.assert('menu.addLocalItems')
  }
  await upsertRow(db, 'product_categories', {
    ...raw,
    uid: entry.uid,
    branch_id: branchId,
    origin_branch_uid: branchId,
  })
  const saved = await db.query<CategoryRow>('SELECT * FROM product_categories WHERE uid = $1', [entry.uid])
  if (saved.rows[0]) await emitCategory(db, branchId, saved.rows[0])
}

async function applyBranchStateEntry(
  db: DbLike,
  branchId: string,
  entry: SyncEntry,
  policies: PolicyChecker,
): Promise<void> {
  if (entry.op === 'delete') {
    await db.query('DELETE FROM branch_product_state WHERE uid = $1 AND branch_id = $2', [
      entry.uid,
      branchId,
    ])
    return
  }
  const raw = entry.row ?? {}
  const productUid = typeof raw.product_uid === 'string' ? raw.product_uid : ''
  if (!productUid) throw new SyncError(400, 'product_uid is required')
  const nextSoldOut = raw.is_sold_out === true || raw.is_sold_out === 1 || raw.is_sold_out === 'true'
  const rawOverride = raw.price_override_cents
  const nextOverride =
    rawOverride === null || rawOverride === undefined || rawOverride === ''
      ? null
      : Number(rawOverride)
  if (nextOverride !== null && (!Number.isFinite(nextOverride) || nextOverride < 0)) {
    throw new SyncError(400, 'price_override_cents is invalid')
  }

  const existing = await db.query<{
    uid: string
    is_sold_out: boolean
    price_override_cents: string | number | null
  }>(
    `SELECT uid, is_sold_out, price_override_cents FROM branch_product_state
      WHERE branch_id = $1 AND (uid = $2 OR product_uid = $3)
      LIMIT 1`,
    [branchId, entry.uid, productUid],
  )
  const prev = existing.rows[0]
  const prevOverride =
    prev && prev.price_override_cents !== null && prev.price_override_cents !== undefined
      ? Number(prev.price_override_cents)
      : null
  const soldOutChanged = !prev || (prev.is_sold_out === true) !== nextSoldOut
  const overrideChanged = !prev || prevOverride !== nextOverride
  if (soldOutChanged) await policies.assert('menu.markSoldOut')
  if (overrideChanged) await policies.assert('menu.overridePrices')

  const uid = prev?.uid ?? entry.uid
  await db.query(
    `INSERT INTO branch_product_state (uid, branch_id, product_uid, is_sold_out, price_override_cents)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (uid) DO UPDATE SET
       product_uid = EXCLUDED.product_uid,
       is_sold_out = EXCLUDED.is_sold_out,
       price_override_cents = EXCLUDED.price_override_cents,
       received_at = now()`,
    [uid, branchId, productUid, nextSoldOut, nextOverride],
  )
  const saved = await db.query<BranchProductStateRow>('SELECT * FROM branch_product_state WHERE uid = $1', [uid])
  if (saved.rows[0]) await emitBranchState(db, branchId, saved.rows[0])
}

async function applyUserEntry(
  db: DbLike,
  branchId: string,
  entry: SyncEntry,
  policies: PolicyChecker,
): Promise<void> {
  if (entry.op === 'delete') {
    const existing = await db.query<{ origin: string }>('SELECT origin FROM users WHERE uid = $1', [entry.uid])
    if (!existing.rows[0] || existing.rows[0].origin === 'head_office') {
      throw new SyncError(403, 'Branch cannot delete a head-office account')
    }
    await policies.assert('staff.manageLocal')
    await db.query('DELETE FROM users WHERE uid = $1 AND branch_id = $2', [entry.uid, branchId])
    return
  }
  const raw = entry.row ?? {}
  const roles = parseRoleKeys(raw.role_keys_json)
  if (roles.includes('owner') || roles.includes('system_admin')) {
    throw new SyncError(403, 'Branch cannot create an owner or system administrator')
  }
  const existing = await db.query<{ origin: string }>('SELECT origin FROM users WHERE uid = $1', [entry.uid])
  if (existing.rows[0]?.origin === 'head_office') {
    throw new SyncError(403, 'Branch cannot edit a head-office account')
  }
  await policies.assert('staff.manageLocal')
  const username = typeof raw.username === 'string' ? raw.username.trim() : ''
  if (!username) throw new SyncError(400, 'username is required')
  await upsertRow(db, 'users', {
    ...raw,
    uid: entry.uid,
    branch_id: branchId,
    origin: 'branch',
    origin_branch_uid: branchId,
    role_keys_json: JSON.stringify(roles),
  })
  const saved = await db.query<UserRow>('SELECT * FROM users WHERE uid = $1', [entry.uid])
  if (saved.rows[0]) await emitUser(db, branchId, saved.rows[0])
}

async function applyEntry(
  db: DbLike,
  branchId: string,
  entry: SyncEntry,
  policies: PolicyChecker,
): Promise<void> {
  switch (entry.table) {
    case 'products':
      await applyProductEntry(db, branchId, entry, policies)
      return
    case 'product_categories':
      await applyCategoryEntry(db, branchId, entry, policies)
      return
    case 'branch_product_state':
      await applyBranchStateEntry(db, branchId, entry, policies)
      return
    case 'users':
      await applyUserEntry(db, branchId, entry, policies)
      return
    default:
      break
  }
  if (entry.op === 'delete') {
    await db.query(`DELETE FROM ${entry.table} WHERE branch_id = $1 AND uid = $2`, [branchId, entry.uid])
    return
  }
  const row = { ...(entry.row ?? {}), uid: entry.uid, branch_id: branchId }
  await upsertRow(db, entry.table, row)
}

export function registerSyncRoutes(app: FastifyInstance): void {
  app.post<{ Body: ConnectBody }>('/v1/branches/connect', async (request, reply) => {
    await ensureAuthTables(app.db)
    const code = typeof request.body?.code === 'string' ? request.body.code.trim() : ''
    if (!code) return reply.code(400).send({ ok: false, error: 'code is required' })

    const codeHash = hashToken(code)
    const client = await app.db.connect()
    try {
      await client.query('BEGIN')
      const found = await client.query<{
        branch_id: string
        code: string
        name: string
        expires_at: string
        used_at: string | null
      }>(
        `SELECT c.branch_id, c.expires_at, c.used_at, b.code, b.name
           FROM branch_codes c
           JOIN branches b ON b.id = c.branch_id
          WHERE c.code_hash = $1
          FOR UPDATE`,
        [codeHash],
      )
      const row = found.rows[0]
      if (!row) {
        await client.query('ROLLBACK')
        return reply.code(401).send({ ok: false, error: 'Invalid or expired code' })
      }
      const expired = new Date(row.expires_at).getTime() <= Date.now()
      if (row.used_at || expired) {
        await client.query('ROLLBACK')
        return reply.code(401).send({ ok: false, error: 'Invalid or expired code' })
      }

      await client.query('UPDATE branch_codes SET used_at = now() WHERE code_hash = $1', [codeHash])
      const token = generateToken(32)
      const tokenHash = hashToken(token)
      await client.query(
        `INSERT INTO branch_tokens (token_hash, branch_id) VALUES ($1, $2)`,
        [tokenHash, row.branch_id],
      )
      await client.query('UPDATE branches SET is_active = TRUE WHERE id = $1', [row.branch_id])
      await client.query('COMMIT')
      return reply.code(200).send({
        ok: true,
        token,
        branch: { id: row.branch_id, code: row.code, name: row.name },
      })
    } catch (error) {
      await client.query('ROLLBACK')
      app.log.error({ err: error }, 'branch connect failed')
      return reply.code(500).send({ ok: false, error: 'Connection failed' })
    } finally {
      client.release()
    }
  })

  app.get<{ Querystring: { since?: string; limit?: string; branch?: string; branchId?: string } }>(
    '/v1/sync/pull',
    async (request, reply) => {
      await ensureAuthTables(app.db)
      const branch = await requireBranch(app, request)
      if (!branch) return reply.code(401).send({ ok: false, error: 'Unauthorized' })

      const query = request.query ?? {}
      const requestedBranch =
        typeof query.branchId === 'string'
          ? query.branchId
          : typeof query.branch === 'string'
            ? query.branch
            : null
      if (
        requestedBranch &&
        requestedBranch !== branch.branchId &&
        requestedBranch !== branch.branchCode
      ) {
        return reply.code(403).send({ ok: false, error: 'Token does not belong to that branch' })
      }

      const sinceRaw = query.since === undefined ? '0' : String(query.since)
      const since = Number(sinceRaw)
      if (!Number.isFinite(since) || since < 0) {
        return reply.code(400).send({ ok: false, error: 'since must be a non-negative number' })
      }
      const limitRaw = query.limit === undefined ? 200 : Number(query.limit)
      if (!Number.isFinite(limitRaw) || limitRaw <= 0) {
        return reply.code(400).send({ ok: false, error: 'limit must be positive' })
      }
      const limit = Math.min(500, Math.trunc(limitRaw))

      const cursorRow = await app.db.query<{ pull_cursor: string | number }>(
        'SELECT pull_cursor FROM branches WHERE id = $1',
        [branch.branchId],
      )
      const storedCursorRaw = Number(cursorRow.rows[0]?.pull_cursor ?? 0)
      const storedCursor = Number.isFinite(storedCursorRaw) && storedCursorRaw > 0 ? Math.trunc(storedCursorRaw) : 0
      // Replaying from an older cursor is fine, but a branch cannot claim to
      // have already pulled past what the server actually gave it.
      const effectiveSince = Math.min(Math.trunc(since), storedCursor)

      const result = await app.db.query<{
        seq: string | number
        kind: string
        uid: string
        op: 'upsert' | 'delete'
        data: Record<string, unknown> | null
      }>(
        `SELECT seq, kind, uid, op, data
           FROM sync_changes
          WHERE seq > $1
            AND (branch_id IS NULL OR branch_id = $2)
          ORDER BY seq ASC
          LIMIT $3`,
        [effectiveSince, branch.branchId, limit],
      )
      const changes = result.rows.map((row) => ({
        seq: Number(row.seq),
        kind: row.kind,
        uid: row.uid,
        op: row.op,
        data: row.data,
      }))
      const nextCursor =
        changes.length > 0 ? Math.max(effectiveSince, changes[changes.length - 1].seq) : effectiveSince
      await app.db.query(
        `UPDATE branches
            SET last_sync_at = now(),
                pull_cursor = GREATEST(pull_cursor, $2)
          WHERE id = $1`,
        [branch.branchId, nextCursor],
      )
      return reply.code(200).send({
        ok: true,
        changes,
        nextCursor,
        hasMore: changes.length === limit,
      })
    },
  )

  app.post<{ Body: PushBody }>('/v1/sync/push', async (request, reply) => {
    await ensureAuthTables(app.db)
    const branch = await requireBranch(app, request)
    if (!branch) return reply.code(401).send({ ok: false, error: 'Unauthorized' })

    let entries: SyncEntry[]
    try {
      entries = parseEntries(request.body?.entries)
    } catch (error) {
      return reply.code(400).send({
        ok: false,
        error: error instanceof Error ? error.message : 'Invalid payload',
      })
    }

    const batchId =
      typeof request.body?.batchId === 'string' && request.body.batchId.trim()
        ? request.body.batchId.trim()
        : randomUUID()

    const client = await app.db.connect()
    try {
      await client.query('BEGIN')
      const existing = await client.query<{ acked_seq: string | number }>(
        'SELECT acked_seq FROM sync_batches WHERE branch_id = $1 AND batch_id = $2',
        [branch.branchId, batchId],
      )
      if (existing.rows[0]) {
        await client.query('COMMIT')
        return reply.code(200).send({
          ok: true,
          ackedSeq: Number(existing.rows[0].acked_seq),
          duplicate: true,
        })
      }

      const cursorRow = await client.query<{ pull_cursor: string | number }>(
        'SELECT pull_cursor FROM branches WHERE id = $1 FOR UPDATE',
        [branch.branchId],
      )
      const pullCursorRaw = Number(cursorRow.rows[0]?.pull_cursor ?? 0)
      const pullCursor = Number.isFinite(pullCursorRaw) && pullCursorRaw > 0 ? Math.trunc(pullCursorRaw) : 0
      const policies = new PolicyChecker(client as unknown as DbLike, branch.branchId, pullCursor)
      let ackedSeq = 0
      for (const entry of entries) {
        await applyEntry(client as unknown as DbLike, branch.branchId, entry, policies)
        if (entry.seq > ackedSeq) ackedSeq = entry.seq
      }
      await client.query(
        `INSERT INTO sync_batches (branch_id, batch_id, acked_seq) VALUES ($1, $2, $3)`,
        [branch.branchId, batchId, ackedSeq],
      )
      await client.query('UPDATE branches SET last_sync_at = now() WHERE id = $1', [branch.branchId])
      await client.query('COMMIT')
      return reply.code(200).send({ ok: true, ackedSeq, duplicate: false, applied: entries.length })
    } catch (error) {
      await client.query('ROLLBACK')
      if (error instanceof SyncError) {
        return reply.code(error.status).send({ ok: false, error: error.message })
      }
      app.log.error({ err: error }, 'sync push failed')
      return reply.code(500).send({ ok: false, error: 'Sync failed' })
    } finally {
      client.release()
    }
  })
}

export { branchStatePayload, HEAD_OFFICE_BRANCH, POLICY_KEYS }
