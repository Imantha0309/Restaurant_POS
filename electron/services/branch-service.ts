import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import {
  getAccessibleBranchIds,
  isGlobalActor,
  requirePermission,
  type ActorContext,
} from './rbac-service'

export interface BranchView {
  id: number
  uid: string | null
  name: string
  code: string
  address: string
  phone: string
  isActive: boolean
  createdAt: string
  updatedAt: string
}

interface BranchRow {
  id: number
  uid: string | null
  name: string
  code: string
  address: string
  phone: string
  is_active: number
  created_at: string
  updated_at: string
}

function toBranch(row: BranchRow): BranchView {
  return {
    id: row.id,
    uid: row.uid,
    name: row.name,
    code: row.code,
    address: row.address ?? '',
    phone: row.phone ?? '',
    isActive: row.is_active !== 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function parseText(value: unknown, label: string, max: number, required = true): string {
  if (value === undefined || value === null) {
    if (!required) return ''
    throw new AppError('VALIDATION_ERROR', `${label} is required.`)
  }
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', `${label} must be text.`)
  }
  const trimmed = value.trim()
  if (required && trimmed.length === 0) {
    throw new AppError('VALIDATION_ERROR', `${label} is required.`)
  }
  if (trimmed.length > max) {
    throw new AppError('VALIDATION_ERROR', `${label} must be ${max} characters or fewer.`)
  }
  return trimmed
}

function requireBranchManagerAccess(actor: ActorContext): void {
  requirePermission(actor, 'branches.manage')
  if (!isGlobalActor(actor)) {
    throw new AppError('FORBIDDEN', 'Only an owner can manage branches.')
  }
}

/** Owner sees every branch; branch staff only see their assigned branch. */
export function listBranchesForActor(actor: ActorContext): BranchView[] {
  requirePermission(actor, 'branches.view')
  const accessible = getAccessibleBranchIds(actor)
  const rows = sqliteAdapter.query<BranchRow>('SELECT * FROM branches ORDER BY id')
  const filtered =
    accessible === null ? rows : rows.filter((row) => accessible.includes(row.id))
  return filtered.map(toBranch)
}

export function createBranch(inputValue: unknown, actor: ActorContext): BranchView {
  requireBranchManagerAccess(actor)
  if (!inputValue || typeof inputValue !== 'object' || Array.isArray(inputValue)) {
    throw new AppError('VALIDATION_ERROR', 'Branch details are required.')
  }
  const input = inputValue as Record<string, unknown>
  const name = parseText(input.name, 'Branch name', 120)
  const code = parseText(input.code, 'Branch code', 20).toUpperCase()
  const address = parseText(input.address, 'Address', 240, false)
  const phone = parseText(input.phone, 'Phone', 40, false)

  if (sqliteAdapter.queryOne('SELECT id FROM branches WHERE lower(name) = lower(?)', [name])) {
    throw new AppError('VALIDATION_ERROR', 'That branch name is already in use.')
  }
  if (sqliteAdapter.queryOne('SELECT id FROM branches WHERE upper(code) = upper(?)', [code])) {
    throw new AppError('VALIDATION_ERROR', 'That branch code is already in use.')
  }
  const created = sqliteAdapter.execute(
    `INSERT INTO branches (name, code, address, phone, is_active, updated_at)
     VALUES (?, ?, ?, ?, 1, datetime('now'))`,
    [name, code, address, phone],
  )
  const row = sqliteAdapter.queryOne<BranchRow>('SELECT * FROM branches WHERE id = ?', [
    created.lastInsertRowid,
  ])!
  recordAudit({
    userId: actor.userId,
    branchId: row.id,
    action: 'branch.created',
    module: 'branches',
    recordRef: `branch:${row.id}`,
    after: { name: row.name, code: row.code },
  })
  return toBranch(row)
}

export function updateBranch(
  branchIdInput: unknown,
  inputValue: unknown,
  actor: ActorContext,
): BranchView {
  requireBranchManagerAccess(actor)
  const branchId = positiveInt(branchIdInput)
  const before = sqliteAdapter.queryOne<BranchRow>('SELECT * FROM branches WHERE id = ?', [branchId])
  if (!before) throw new AppError('NOT_FOUND', 'Branch was not found.')
  if (!inputValue || typeof inputValue !== 'object' || Array.isArray(inputValue)) {
    throw new AppError('VALIDATION_ERROR', 'Branch details are required.')
  }
  const input = inputValue as Record<string, unknown>
  const name = input.name === undefined ? before.name : parseText(input.name, 'Branch name', 120)
  const code =
    input.code === undefined ? before.code : parseText(input.code, 'Branch code', 20).toUpperCase()
  const address =
    input.address === undefined ? before.address : parseText(input.address, 'Address', 240, false)
  const phone =
    input.phone === undefined ? before.phone : parseText(input.phone, 'Phone', 40, false)
  if (
    sqliteAdapter.queryOne('SELECT id FROM branches WHERE lower(name) = lower(?) AND id <> ?', [
      name,
      branchId,
    ])
  ) {
    throw new AppError('VALIDATION_ERROR', 'That branch name is already in use.')
  }
  if (
    sqliteAdapter.queryOne('SELECT id FROM branches WHERE upper(code) = upper(?) AND id <> ?', [
      code,
      branchId,
    ])
  ) {
    throw new AppError('VALIDATION_ERROR', 'That branch code is already in use.')
  }
  sqliteAdapter.execute(
    `UPDATE branches SET name = ?, code = ?, address = ?, phone = ?, updated_at = datetime('now')
      WHERE id = ?`,
    [name, code, address, phone, branchId],
  )
  const after = sqliteAdapter.queryOne<BranchRow>('SELECT * FROM branches WHERE id = ?', [
    branchId,
  ])!
  recordAudit({
    userId: actor.userId,
    branchId,
    action: 'branch.updated',
    module: 'branches',
    recordRef: `branch:${branchId}`,
    before: { name: before.name, code: before.code, address: before.address, phone: before.phone },
    after: { name: after.name, code: after.code, address: after.address, phone: after.phone },
  })
  return toBranch(after)
}

export function setBranchActive(
  branchIdInput: unknown,
  isActiveInput: unknown,
  actor: ActorContext,
): BranchView {
  requireBranchManagerAccess(actor)
  if (typeof isActiveInput !== 'boolean') {
    throw new AppError('VALIDATION_ERROR', 'Active flag must be true or false.')
  }
  const branchId = positiveInt(branchIdInput)
  const branch = sqliteAdapter.queryOne<BranchRow>('SELECT * FROM branches WHERE id = ?', [
    branchId,
  ])
  if (!branch) throw new AppError('NOT_FOUND', 'Branch was not found.')
  if (!isActiveInput) {
    const activeCount = sqliteAdapter.queryOne<{ count: number }>(
      'SELECT COUNT(*) AS count FROM branches WHERE is_active <> 0',
    )!.count
    if (branch.is_active !== 0 && activeCount <= 1) {
      throw new AppError('VALIDATION_ERROR', 'At least one active branch must remain.')
    }
  }
  sqliteAdapter.execute(
    `UPDATE branches SET is_active = ?, updated_at = datetime('now') WHERE id = ?`,
    [isActiveInput ? 1 : 0, branchId],
  )
  const after = sqliteAdapter.queryOne<BranchRow>('SELECT * FROM branches WHERE id = ?', [
    branchId,
  ])!
  recordAudit({
    userId: actor.userId,
    branchId,
    action: isActiveInput ? 'branch.activated' : 'branch.deactivated',
    module: 'branches',
    recordRef: `branch:${branchId}`,
    before: { isActive: branch.is_active !== 0 },
    after: { isActive: isActiveInput },
  })
  return toBranch(after)
}

function positiveInt(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid branch id is required.')
  }
  return parsed
}
