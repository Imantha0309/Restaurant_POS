import { randomUUID } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { ensureAuthTables, generateToken, hashToken, requireBranch } from '../auth.js'

interface ConnectBody {
  code?: unknown
}

interface PushBody {
  batchId?: unknown
  sentAt?: unknown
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
  query: (sql: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }>
}

const ALLOWED_TABLES = new Set([
  'audit_logs',
  'bill_split_lines',
  'bill_splits',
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

async function applyEntry(db: DbLike, branchId: string, entry: SyncEntry): Promise<void> {
  if (entry.op === 'delete') {
    await db.query(`DELETE FROM ${entry.table} WHERE branch_id = $1 AND uid = $2`, [branchId, entry.uid])
    return
  }
  const row = { ...(entry.row ?? {}), uid: entry.uid, branch_id: branchId }
  const columns = Object.keys(row).filter((key) => /^[a-z_][a-z0-9_]*$/i.test(key))
  if (!columns.includes('uid') || !columns.includes('branch_id')) {
    throw new Error('row must include uid')
  }
  const values = columns.map((key) => row[key] ?? null)
  const placeholders = columns.map((_, index) => `$${index + 1}`)
  const updates = columns
    .filter((column) => column !== 'uid' && column !== 'branch_id')
    .map((column) => `${column} = EXCLUDED.${column}`)
  const updateSql =
    updates.length > 0 ? `DO UPDATE SET ${updates.join(', ')}, received_at = now()` : 'DO NOTHING'
  await db.query(
    `INSERT INTO ${entry.table} (${columns.join(', ')})
     VALUES (${placeholders.join(', ')})
     ON CONFLICT (uid) ${updateSql}`,
    values,
  )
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
      await client.query(`
        CREATE TABLE IF NOT EXISTS sync_batches (
          branch_id TEXT NOT NULL,
          batch_id TEXT NOT NULL,
          acked_seq BIGINT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (branch_id, batch_id)
        )
      `)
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

      let ackedSeq = 0
      for (const entry of entries) {
        await applyEntry(client as unknown as DbLike, branch.branchId, entry)
        if (entry.seq > ackedSeq) ackedSeq = entry.seq
      }
      await client.query(
        `INSERT INTO sync_batches (branch_id, batch_id, acked_seq) VALUES ($1, $2, $3)`,
        [branch.branchId, batchId, ackedSeq],
      )
      await client.query('COMMIT')
      return reply.code(200).send({ ok: true, ackedSeq, duplicate: false, applied: entries.length })
    } catch (error) {
      await client.query('ROLLBACK')
      app.log.error({ err: error }, 'sync push failed')
      return reply.code(500).send({ ok: false, error: 'Sync failed' })
    } finally {
      client.release()
    }
  })
}
