import { sqliteAdapter } from './database-adapter'

export interface AuditEntryInput {
  userId?: number | null
  branchId?: number | null
  action: string
  module: string
  recordRef?: string | null
  before?: unknown
  after?: unknown
  context?: unknown
}

export interface AuditRow {
  id: number
  user_id: number | null
  actor_name: string | null
  branch_id: number | null
  branch_name: string | null
  action: string
  module: string
  record_ref: string | null
  before_json: string | null
  after_json: string | null
  context_json: string | null
  created_at: string
}

/** Insert-only: there is deliberately no update or delete function. */
export function recordAudit(entry: AuditEntryInput): void {
  sqliteAdapter.execute(
    `INSERT INTO audit_logs
      (user_id, branch_id, action, module, record_ref, before_json, after_json, context_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      entry.userId ?? null,
      entry.branchId ?? null,
      entry.action,
      entry.module,
      entry.recordRef ?? null,
      entry.before === undefined ? null : JSON.stringify(entry.before),
      entry.after === undefined ? null : JSON.stringify(entry.after),
      entry.context === undefined ? null : JSON.stringify(entry.context),
    ],
  )
}

export function listAudit(limit = 100, branchIds: number[] | null = null): AuditRow[] {
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 500)
  const branchClause =
    branchIds === null
      ? ''
      : branchIds.length === 0
        ? 'WHERE a.branch_id IS NULL'
        : 'WHERE a.branch_id IN (SELECT value FROM json_each(?))'
  const params: unknown[] = branchIds === null ? [safeLimit] : [JSON.stringify(branchIds), safeLimit]
  return sqliteAdapter.query<AuditRow>(
    `SELECT a.id, a.user_id, u.full_name AS actor_name, a.branch_id,
            b.name AS branch_name, a.action, a.module, a.record_ref,
            a.before_json, a.after_json, a.context_json, a.created_at
       FROM audit_logs a
       LEFT JOIN users u ON u.id = a.user_id
       LEFT JOIN branches b ON b.id = a.branch_id
       ${branchClause}
      ORDER BY a.id DESC LIMIT ?`,
    params,
  )
}
