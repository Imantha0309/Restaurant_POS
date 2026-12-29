/**
 * Cashier shift management and cash drawer ledger.
 *
 * All monetary values are integer cents. Every state-changing operation runs
 * inside a single `sqliteAdapter.transaction` so shift opening, closing and
 * cash movements are atomic: a failure rolls back the shift number, the
 * movement and the audit entry together.
 *
 * Branch isolation: shifts and movements are scoped to the actor's branch.
 * Global-role actors (owner / system_admin) must select an operating branch
 * explicitly when more than one branch exists.
 *
 * Reconciliation: expected cash is always derived from the append-only
 * `cash_movements` ledger, so every movement is counted exactly once and a
 * closed shift cannot be edited afterwards.
 */

import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { nextCounter } from './counters-service'
import {
  assertBranchAccess,
  branchFilterClause,
  getAccessibleBranchIds,
  isManagerActor,
  requireAnyPermission,
  requirePermission,
  resolveFinancialBranchId,
  type ActorContext,
} from './rbac-service'
import { toRupees } from './money'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ShiftStatus = 'open' | 'closed'
export type ShiftReviewStatus = 'pending' | 'accepted' | 'resolved'

export type MovementType =
  | 'cash_in'
  | 'cash_out'
  | 'float_top_up'
  | 'refund_payout'
  | 'sale_deposit'
  | 'adjustment'

export interface CashShiftRecord {
  id: number
  shiftNo: string
  cashierUserId: number | null
  cashierName: string
  branchId: number | null
  status: ShiftStatus
  openedAt: string
  closedAt: string | null
  openingCashCents: number
  expectedCashCents: number
  actualCashCents: number | null
  discrepancyCents: number | null
  closedBy: number | null
  closeNote: string | null
  reviewStatus: ShiftReviewStatus
  reviewedBy: number | null
  reviewedAt: string | null
  reviewNote: string | null
}

export interface CashMovementRecord {
  id: number
  shiftId: number
  movementType: MovementType
  amountCents: number
  balanceAfterCents: number
  sourceType: string | null
  sourceId: string | null
  reason: string
  createdBy: number | null
  createdAt: string
}

export interface ShiftCashSummary {
  shift: CashShiftRecord
  openingCashCents: number
  /** Total cash taken by POS sales (split cash components included). */
  cashSalesCents: number
  /** Cash portion of POS sales. */
  cashPosSalesCents: number
  /** Cash portion of table-order payments. */
  cashTableSalesCents: number
  cashInCents: number
  floatTopUpCents: number
  cashOutCents: number
  refundPayoutCents: number
  adjustmentsCents: number
  expectedCashCents: number
  actualCashCents: number | null
  discrepancyCents: number | null
  movementCount: number
}

interface CashShiftRow {
  id: number
  shift_no: string
  cashier_user_id: number | null
  cashier_name: string
  branch_id: number | null
  status: string
  opened_at: string
  closed_at: string | null
  opening_cash_cents: number
  expected_cash_cents: number
  actual_cash_cents: number | null
  discrepancy_cents: number | null
  closed_by: number | null
  close_note: string | null
  review_status: string
  reviewed_by: number | null
  reviewed_at: string | null
  review_note: string | null
}

interface CashMovementRow {
  id: number
  shift_id: number
  movement_type: string
  amount_cents: number
  balance_after_cents: number
  source_type: string | null
  source_id: string | null
  reason: string
  created_by: number | null
  created_at: string
}

/**
 * Movement types a caller may record manually. `sale_deposit` is system-only
 * and `refund_payout` is written only by the refund service. `adjustment` is
 * a manager override.
 */
const BASE_MANUAL_MOVEMENT_TYPES = new Set(['cash_in', 'cash_out', 'float_top_up'])
const MANAGER_MANUAL_MOVEMENT_TYPES = new Set([
  'cash_in',
  'cash_out',
  'float_top_up',
  'adjustment',
])

const NEGATIVE_MOVEMENT_TYPES = new Set(['cash_out', 'refund_payout'])

/** System sources protected by the one-movement-per-source unique index. */
const SYSTEM_SOURCE_TYPES = new Set(['pos_sale', 'table_order_payment', 'refund'])

function toShiftRecord(row: CashShiftRow): CashShiftRecord {
  return {
    id: row.id,
    shiftNo: row.shift_no,
    cashierUserId: row.cashier_user_id,
    cashierName: row.cashier_name,
    branchId: row.branch_id,
    status: row.status as ShiftStatus,
    openedAt: row.opened_at,
    closedAt: row.closed_at,
    openingCashCents: row.opening_cash_cents,
    expectedCashCents: row.expected_cash_cents,
    actualCashCents: row.actual_cash_cents,
    discrepancyCents: row.discrepancy_cents,
    closedBy: row.closed_by,
    closeNote: row.close_note,
    reviewStatus: (row.review_status ?? 'pending') as ShiftReviewStatus,
    reviewedBy: row.reviewed_by ?? null,
    reviewedAt: row.reviewed_at ?? null,
    reviewNote: row.review_note ?? null,
  }
}

function toMovementRecord(row: CashMovementRow): CashMovementRecord {
  return {
    id: row.id,
    shiftId: row.shift_id,
    movementType: row.movement_type as MovementType,
    amountCents: row.amount_cents,
    balanceAfterCents: row.balance_after_cents,
    sourceType: row.source_type,
    sourceId: row.source_id,
    reason: row.reason,
    createdBy: row.created_by,
    createdAt: row.created_at,
  }
}

function requireShiftOrCashView(actor: ActorContext): void {
  requireAnyPermission(actor, ['shifts.view', 'cash.view'])
}

function requireShiftManage(actor: ActorContext): void {
  requirePermission(actor, 'shifts.manage')
}

function requireCashManage(actor: ActorContext): void {
  requirePermission(actor, 'cash.manage')
}

function parseShiftId(value: unknown): number {
  const id = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid shift id is required.')
  }
  return id
}

function parseCents(value: unknown, label: string): number {
  const cents = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(cents) || cents < 0) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a whole number of cents >= 0.`)
  }
  return cents
}

/**
 * A cashier may only inspect their own shifts; managers and global actors may
 * inspect any shift in a branch they can access.
 */
function assertShiftViewAccess(actor: ActorContext, row: CashShiftRow): void {
  assertBranchAccess(actor, row.branch_id)
  if (isManagerActor(actor)) return
  if (row.cashier_user_id !== actor.userId) {
    throw new AppError('FORBIDDEN', 'You can only view your own shifts.')
  }
}

// ---------------------------------------------------------------------------
// Shift lifecycle
// ---------------------------------------------------------------------------

/**
 * Open a new cashier shift. Requires `shifts.manage`. Rejects when the
 * cashier already has an open shift on their branch. The partial unique index
 * on cash_shifts backs this up for concurrent opens; a constraint violation
 * is translated to the same validation error.
 */
export function openShift(
  actor: ActorContext,
  openingCashCents: number,
  note?: string,
  branchIdInput?: unknown,
): CashShiftRecord {
  requireShiftManage(actor)
  const opening = parseCents(openingCashCents, 'Opening cash')
  const branchId = resolveFinancialBranchId(actor, branchIdInput)
  assertBranchAccess(actor, branchId)

  const user = sqliteAdapter.queryOne<{ full_name: string | null; username: string | null }>(
    'SELECT full_name, username FROM users WHERE id = ?',
    [actor.userId],
  )
  const cashierName = user?.full_name ?? user?.username ?? `User ${actor.userId}`

  try {
    return sqliteAdapter.transaction(() => {
      const existing = sqliteAdapter.queryOne<{ id: number }>(
        `SELECT id FROM cash_shifts
         WHERE cashier_user_id = ? AND branch_id = ? AND status = 'open'
         LIMIT 1`,
        [actor.userId, branchId],
      )
      if (existing) {
        throw new AppError(
          'VALIDATION_ERROR',
          'This cashier already has an open shift on this branch. Close it first.',
        )
      }

      const shiftNo = `SHIFT-${String(nextCounter('shift')).padStart(6, '0')}`
      const openedAt = new Date().toISOString()
      const inserted = sqliteAdapter.execute(
        `INSERT INTO cash_shifts
          (shift_no, cashier_user_id, cashier_name, branch_id, status, opened_at,
           opening_cash_cents, expected_cash_cents)
         VALUES (?, ?, ?, ?, 'open', ?, ?, ?)`,
        [shiftNo, actor.userId, cashierName, branchId, openedAt, opening, opening],
      )
      const shiftId = Number(inserted.lastInsertRowid)

      recordAudit({
        userId: actor.userId,
        branchId,
        action: 'shift.opened',
        module: 'cash',
        recordRef: `shift:${shiftNo}`,
        before: null,
        after: {
          shiftNo,
          cashierName,
          branchId,
          openingCashCents: opening,
          note: note ?? null,
        },
      })

      const row = sqliteAdapter.queryOne<CashShiftRow>(
        'SELECT * FROM cash_shifts WHERE id = ?',
        [shiftId],
      )!
      return toShiftRecord(row)
    })
  } catch (error) {
    if (error instanceof AppError) throw error
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'This cashier already has an open shift on this branch. Close it first.',
      )
    }
    throw error
  }
}

function closeShiftRow(
  actor: ActorContext,
  shift: CashShiftRow,
  actual: number,
  note: string | undefined,
  override: boolean,
): CashShiftRecord {
  if (shift.status !== 'open') {
    throw new AppError('VALIDATION_ERROR', 'This shift is already closed.')
  }

  const expected = expectedCashForShiftUnchecked(shift.id)
  const discrepancy = actual - expected
  const closedAt = new Date().toISOString()

  sqliteAdapter.execute(
    `UPDATE cash_shifts
       SET status = 'closed', closed_at = ?, expected_cash_cents = ?,
           actual_cash_cents = ?, discrepancy_cents = ?, closed_by = ?,
           close_note = ?
     WHERE id = ? AND status = 'open'`,
    [closedAt, expected, actual, discrepancy, actor.userId, note ?? null, shift.id],
  )

  recordAudit({
    userId: actor.userId,
    branchId: shift.branch_id,
    action: override ? 'shift.closed_override' : 'shift.closed',
    module: 'cash',
    recordRef: `shift:${shift.shift_no}`,
    before: {
      openingCashCents: shift.opening_cash_cents,
      expectedCashCents: shift.expected_cash_cents,
      cashierUserId: shift.cashier_user_id,
      status: shift.status,
    },
    after: {
      actualCashCents: actual,
      expectedCashCents: expected,
      discrepancy,
      note: note ?? null,
      override,
    },
  })

  const row = sqliteAdapter.queryOne<CashShiftRow>(
    'SELECT * FROM cash_shifts WHERE id = ?',
    [shift.id],
  )!
  return toShiftRecord(row)
}

/**
 * Close the actor's own active shift on their branch. Requires
 * `shifts.manage`. Records the actual counted cash, computes the discrepancy
 * against expected cash, and writes an audit entry. A discrepancy never blocks
 * closure.
 */
export function closeShift(
  actor: ActorContext,
  actualCashCents: number,
  note?: string,
  branchIdInput?: unknown,
): CashShiftRecord {
  requireShiftManage(actor)
  const actual = parseCents(actualCashCents, 'Actual cash')
  const branchId = resolveFinancialBranchId(actor, branchIdInput)
  assertBranchAccess(actor, branchId)

  return sqliteAdapter.transaction(() => {
    const shift = sqliteAdapter.queryOne<CashShiftRow>(
      `SELECT * FROM cash_shifts
       WHERE cashier_user_id = ? AND branch_id = ? AND status = 'open'
       ORDER BY opened_at DESC LIMIT 1`,
      [actor.userId, branchId],
    )
    if (!shift) {
      throw new AppError('NOT_FOUND', 'No open shift found for this cashier on this branch.')
    }
    return closeShiftRow(actor, shift, actual, note, false)
  })
}

/**
 * Manager override: close any open shift in an accessible branch. Requires
 * `shifts.manage` and a manager/global role, and writes an explicit
 * `shift.closed_override` audit entry naming the cashier whose shift closed.
 */
export function closeShiftById(
  actor: ActorContext,
  shiftIdValue: unknown,
  actualCashCents: number,
  note?: string,
): CashShiftRecord {
  requireShiftManage(actor)
  if (!isManagerActor(actor)) {
    throw new AppError('FORBIDDEN', 'Only a manager can close another cashier’s shift.')
  }
  const shiftId = parseShiftId(shiftIdValue)
  const actual = parseCents(actualCashCents, 'Actual cash')

  return sqliteAdapter.transaction(() => {
    const shift = sqliteAdapter.queryOne<CashShiftRow>(
      'SELECT * FROM cash_shifts WHERE id = ?',
      [shiftId],
    )
    if (!shift) throw new AppError('NOT_FOUND', 'Shift was not found.')
    assertBranchAccess(actor, shift.branch_id)
    return closeShiftRow(actor, shift, actual, note, true)
  })
}

/** Return the actor's currently open shift on their branch, or undefined. */
export function getActiveShift(
  actor: ActorContext,
  branchIdInput?: unknown,
): CashShiftRecord | undefined {
  requireShiftOrCashView(actor)
  const branchId = resolveFinancialBranchId(actor, branchIdInput)
  const row = sqliteAdapter.queryOne<CashShiftRow>(
    `SELECT * FROM cash_shifts
     WHERE cashier_user_id = ? AND branch_id = ? AND status = 'open'
     ORDER BY opened_at DESC LIMIT 1`,
    [actor.userId, branchId],
  )
  return row ? toShiftRecord(row) : undefined
}

/** Fetch a single shift by id with branch and ownership checks. */
export function getShift(actor: ActorContext, shiftIdValue: unknown): CashShiftRecord | undefined {
  requireShiftOrCashView(actor)
  const shiftId = parseShiftId(shiftIdValue)
  const row = sqliteAdapter.queryOne<CashShiftRow>('SELECT * FROM cash_shifts WHERE id = ?', [
    shiftId,
  ])
  if (!row) return undefined
  assertShiftViewAccess(actor, row)
  return toShiftRecord(row)
}

/**
 * List shifts newest first. Cashiers see only their own shifts; branch
 * managers and global actors see every accessible branch (optionally narrowed
 * to one branch).
 */
export function listShifts(actor: ActorContext, branchIdInput?: unknown): CashShiftRecord[] {
  requireShiftOrCashView(actor)
  const fragments: { clause: string; params: unknown[] }[] = []
  const branchFilter = branchFilterClause('branch_id', actor)
  if (branchFilter.clause) fragments.push(branchFilter)

  const requestedBranch =
    branchIdInput === undefined || branchIdInput === null || branchIdInput === ''
      ? null
      : Number(branchIdInput)
  if (requestedBranch !== null) {
    if (!Number.isInteger(requestedBranch) || requestedBranch <= 0) {
      throw new AppError('VALIDATION_ERROR', 'A valid branch id is required.')
    }
    assertBranchAccess(actor, requestedBranch)
    fragments.push({ clause: 'branch_id = ?', params: [requestedBranch] })
  }

  const accessible = getAccessibleBranchIds(actor)
  if (!isManagerActor(actor)) {
    fragments.push({ clause: 'cashier_user_id = ?', params: [actor.userId] })
  } else if (accessible !== null && accessible.length === 0) {
    fragments.push({ clause: '1 = 0', params: [] })
  }

  const where = fragments.length > 0 ? `WHERE ${fragments.map((f) => `(${f.clause})`).join(' AND ')}` : ''
  const rows = sqliteAdapter.query<CashShiftRow>(
    `SELECT * FROM cash_shifts ${where} ORDER BY opened_at DESC, id DESC`,
    fragments.flatMap((f) => f.params),
  )
  return rows.map(toShiftRecord)
}

/**
 * Review a closed shift's discrepancy. Requires `shifts.review` and manager
 * access to the shift's branch. Only review columns change; the closed-shift
 * immutability trigger keeps every financial field frozen.
 */
export function reviewShift(
  actor: ActorContext,
  shiftIdValue: unknown,
  reviewStatusValue: unknown,
  note?: string,
): CashShiftRecord {
  requirePermission(actor, 'shifts.review')
  if (!isManagerActor(actor)) {
    throw new AppError('FORBIDDEN', 'Only a manager can review a shift discrepancy.')
  }
  const shiftId = parseShiftId(shiftIdValue)
  const status = String(reviewStatusValue ?? '')
  if (!['pending', 'accepted', 'resolved'].includes(status)) {
    throw new AppError('VALIDATION_ERROR', 'Review status must be pending, accepted or resolved.')
  }

  return sqliteAdapter.transaction(() => {
    const shift = sqliteAdapter.queryOne<CashShiftRow>(
      'SELECT * FROM cash_shifts WHERE id = ?',
      [shiftId],
    )
    if (!shift) throw new AppError('NOT_FOUND', 'Shift was not found.')
    assertBranchAccess(actor, shift.branch_id)
    if (shift.status !== 'closed') {
      throw new AppError('VALIDATION_ERROR', 'Open shifts cannot be reviewed before closure.')
    }

    sqliteAdapter.execute(
      `UPDATE cash_shifts
          SET review_status = ?, reviewed_by = ?, reviewed_at = datetime('now'), review_note = ?
        WHERE id = ?`,
      [status, actor.userId, note?.trim() ? note.trim().slice(0, 500) : null, shiftId],
    )

    recordAudit({
      userId: actor.userId,
      branchId: shift.branch_id,
      action: 'shift.reviewed',
      module: 'cash',
      recordRef: `shift:${shift.shift_no}`,
      before: {
        reviewStatus: shift.review_status,
        discrepancyCents: shift.discrepancy_cents,
      },
      after: { reviewStatus: status, note: note ?? null },
    })

    return toShiftRecord(
      sqliteAdapter.queryOne<CashShiftRow>('SELECT * FROM cash_shifts WHERE id = ?', [shiftId])!,
    )
  })
}

// ---------------------------------------------------------------------------
// Cash movement helpers (also used by POS and refunds inside their own tx)
// ---------------------------------------------------------------------------

/** Locate the open shift a cashier is currently working, if any. */
export function findOpenShiftForCashier(
  userId: number,
  branchId: number | null,
): { id: number; openingCashCents: number } | undefined {
  if (branchId === null) return undefined
  const row = sqliteAdapter.queryOne<{ id: number; opening_cash_cents: number }>(
    `SELECT id, opening_cash_cents FROM cash_shifts
     WHERE cashier_user_id = ? AND branch_id = ? AND status = 'open'
     ORDER BY opened_at DESC LIMIT 1`,
    [userId, branchId],
  )
  return row ? { id: row.id, openingCashCents: row.opening_cash_cents } : undefined
}

/**
 * Append one signed movement and update the running balance. Caller owns the
 * transaction and has already checked permissions and shift state. Amount sign
 * is derived from the movement type so callers cannot flip a payout into a
 * deposit by accident.
 *
 * System sources are idempotent: if a movement already exists for the same
 * (source_type, source_id) pair it is returned instead of inserting a second
 * one. The unique index backs this up at the schema level.
 */
export function appendShiftCashMovement(input: {
  shiftId: number
  movementType: MovementType
  amountCents: number
  sourceType: string | null
  sourceId: string | null
  reason: string
  createdBy: number | null
}): CashMovementRecord {
  const signed = NEGATIVE_MOVEMENT_TYPES.has(input.movementType)
    ? -Math.abs(input.amountCents)
    : input.movementType === 'adjustment'
      ? input.amountCents
      : Math.abs(input.amountCents)
  if (signed === 0) {
    throw new AppError('VALIDATION_ERROR', 'Amount must be a non-zero whole number of cents.')
  }

  if (
    input.sourceType !== null &&
    input.sourceId !== null &&
    SYSTEM_SOURCE_TYPES.has(input.sourceType)
  ) {
    const existing = sqliteAdapter.queryOne<CashMovementRow>(
      'SELECT * FROM cash_movements WHERE source_type = ? AND source_id = ? LIMIT 1',
      [input.sourceType, input.sourceId],
    )
    if (existing) return toMovementRecord(existing)
  }

  const shift = sqliteAdapter.queryOne<{ opening_cash_cents: number; status: string; branch_id: number | null }>(
    'SELECT opening_cash_cents, status, branch_id FROM cash_shifts WHERE id = ?',
    [input.shiftId],
  )
  if (!shift || shift.status !== 'open') {
    throw new AppError(
      'NOT_FOUND',
      'No open shift found for that id, or the shift is already closed.',
    )
  }
  const previous = sqliteAdapter.queryOne<{ balance: number }>(
    `SELECT balance_after_cents AS balance FROM cash_movements
     WHERE shift_id = ? ORDER BY id DESC LIMIT 1`,
    [input.shiftId],
  )
  const priorBalance = previous?.balance ?? shift.opening_cash_cents
  const balanceAfter = priorBalance + signed

  let movementId: number
  try {
    const inserted = sqliteAdapter.execute(
      `INSERT INTO cash_movements
        (shift_id, movement_type, amount_cents, balance_after_cents,
         source_type, source_id, reason, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.shiftId,
        input.movementType,
        signed,
        balanceAfter,
        input.sourceType,
        input.sourceId,
        input.reason,
        input.createdBy,
      ],
    )
    movementId = Number(inserted.lastInsertRowid)
  } catch (error) {
    // Concurrent insert for the same system source: return the winning row.
    if (
      input.sourceType !== null &&
      input.sourceId !== null &&
      SYSTEM_SOURCE_TYPES.has(input.sourceType) &&
      error instanceof Error &&
      /UNIQUE constraint failed/i.test(error.message)
    ) {
      const existing = sqliteAdapter.queryOne<CashMovementRow>(
        'SELECT * FROM cash_movements WHERE source_type = ? AND source_id = ? LIMIT 1',
        [input.sourceType, input.sourceId],
      )
      if (existing) return toMovementRecord(existing)
    }
    throw error
  }

  recordAudit({
    userId: input.createdBy,
    branchId: shift.branch_id,
    action: `cash.${input.movementType}`,
    module: 'cash',
    recordRef: `movement:${movementId}`,
    before: { shiftId: input.shiftId, balanceBefore: priorBalance },
    after: {
      movementType: input.movementType,
      amountCents: signed,
      balanceAfter,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      reason: input.reason,
    },
  })

  const row = sqliteAdapter.queryOne<CashMovementRow>(
    'SELECT * FROM cash_movements WHERE id = ?',
    [movementId],
  )!
  return toMovementRecord(row)
}

// ---------------------------------------------------------------------------
// Manual cash movements
// ---------------------------------------------------------------------------

/**
 * Record a manual cash movement on an open shift. Requires `cash.manage`.
 * Movements on closed shifts are rejected. Cashiers record cash_in / cash_out
 * / float_top_up on their own open shift; adjustments require a manager.
 * System movements (`sale_deposit`, `refund_payout`) can never be faked here.
 */
export function recordCashMovement(
  actor: ActorContext,
  shiftIdValue: unknown,
  movementTypeValue: unknown,
  amountCentsValue: unknown,
  sourceTypeValue: unknown,
  sourceIdValue: unknown,
  reasonValue: unknown,
): CashMovementRecord {
  requireCashManage(actor)

  const shiftId = parseShiftId(shiftIdValue)
  const movementType = String(movementTypeValue ?? '')
  const manager = isManagerActor(actor)
  const allowed = manager ? MANAGER_MANUAL_MOVEMENT_TYPES : BASE_MANUAL_MOVEMENT_TYPES
  if (!allowed.has(movementType)) {
    throw new AppError(
      'VALIDATION_ERROR',
      manager
        ? 'Movement type must be cash_in, cash_out, float_top_up or adjustment.'
        : 'Movement type must be cash_in, cash_out or float_top_up.',
    )
  }
  const rawAmount =
    typeof amountCentsValue === 'number' ? amountCentsValue : Number(amountCentsValue)
  if (!Number.isInteger(rawAmount) || rawAmount === 0) {
    throw new AppError('VALIDATION_ERROR', 'Amount must be a non-zero whole number of cents.')
  }
  if (movementType !== 'adjustment' && rawAmount < 0) {
    throw new AppError('VALIDATION_ERROR', 'Amount must be a positive whole number of cents.')
  }
  const sourceType =
    typeof sourceTypeValue === 'string' && sourceTypeValue.trim()
      ? sourceTypeValue.trim()
      : null
  const sourceId =
    typeof sourceIdValue === 'string' && sourceIdValue.trim()
      ? sourceIdValue.trim()
      : null
  if (sourceType !== null && SYSTEM_SOURCE_TYPES.has(sourceType)) {
    throw new AppError(
      'VALIDATION_ERROR',
      'System cash movement sources cannot be recorded manually.',
    )
  }
  const reason =
    typeof reasonValue === 'string' ? reasonValue.trim() : ''
  if (!reason) {
    throw new AppError('VALIDATION_ERROR', 'A reason is required for every cash movement.')
  }

  return sqliteAdapter.transaction(() => {
    const shift = sqliteAdapter.queryOne<{
      branch_id: number | null
      status: string
      cashier_user_id: number | null
    }>(
      'SELECT branch_id, status, cashier_user_id FROM cash_shifts WHERE id = ?',
      [shiftId],
    )
    if (!shift) {
      throw new AppError('NOT_FOUND', 'Shift was not found.')
    }
    assertBranchAccess(actor, shift.branch_id)
    if (!manager && shift.cashier_user_id !== actor.userId) {
      throw new AppError('FORBIDDEN', 'You can only record movements on your own shift.')
    }
    if (shift.status !== 'open') {
      throw new AppError(
        'VALIDATION_ERROR',
        'Cash movements cannot be recorded on a closed shift.',
      )
    }
    return appendShiftCashMovement({
      shiftId,
      movementType: movementType as MovementType,
      amountCents: rawAmount,
      sourceType,
      sourceId,
      reason,
      createdBy: actor.userId,
    })
  })
}

// ---------------------------------------------------------------------------
// Shift cash summary
// ---------------------------------------------------------------------------

/**
 * Expected cash for a shift: opening cash plus the signed sum of movements.
 * With sign-normalised movements this equals opening + cash sales + cash in +
 * float top-ups - cash out - cash refund payouts +/- adjustments.
 */
export function expectedCashForShift(shiftIdValue: unknown): number {
  return expectedCashForShiftUnchecked(parseShiftId(shiftIdValue))
}

function expectedCashForShiftUnchecked(shiftId: number): number {
  const row = sqliteAdapter.queryOne<{ opening: number; net: number }>(
    `SELECT opening_cash_cents AS opening,
            COALESCE(SUM(amount_cents), 0) AS net
       FROM cash_shifts s
       LEFT JOIN cash_movements m ON m.shift_id = s.id
      WHERE s.id = ?
      GROUP BY s.id, s.opening_cash_cents`,
    [shiftId],
  )
  if (!row) throw new AppError('NOT_FOUND', 'Shift was not found.')
  return row.opening + row.net
}

/**
 * Full cash summary for a shift: opening, per-category totals, expected,
 * actual and discrepancy. Requires `cash.view` or `shifts.view`; cashiers may
 * only read their own shifts.
 */
export function getShiftCashSummary(actor: ActorContext, shiftIdValue: unknown): ShiftCashSummary {
  requireShiftOrCashView(actor)
  const shiftId = parseShiftId(shiftIdValue)

  const shift = sqliteAdapter.queryOne<CashShiftRow>(
    'SELECT * FROM cash_shifts WHERE id = ?',
    [shiftId],
  )
  if (!shift) throw new AppError('NOT_FOUND', 'Shift was not found.')
  assertShiftViewAccess(actor, shift)

  const movements = sqliteAdapter.query<CashMovementRow>(
    'SELECT * FROM cash_movements WHERE shift_id = ? ORDER BY id ASC',
    [shiftId],
  )

  let cashPosSalesCents = 0
  let cashTableSalesCents = 0
  let cashInCents = 0
  let floatTopUpCents = 0
  let cashOutCents = 0
  let refundPayoutCents = 0
  let adjustmentsCents = 0

  for (const m of movements) {
    switch (m.movement_type) {
      case 'sale_deposit':
        if (m.source_type === 'table_order_payment') {
          cashTableSalesCents += m.amount_cents
        } else {
          cashPosSalesCents += m.amount_cents
        }
        break
      case 'cash_in':
        cashInCents += m.amount_cents
        break
      case 'float_top_up':
        floatTopUpCents += m.amount_cents
        break
      case 'cash_out':
        cashOutCents += -m.amount_cents
        break
      case 'refund_payout':
        refundPayoutCents += -m.amount_cents
        break
      case 'adjustment':
        adjustmentsCents += m.amount_cents
        break
    }
  }

  const cashSalesCents = cashPosSalesCents + cashTableSalesCents
  const expectedCashCents = shift.opening_cash_cents + movements.reduce((sum, m) => sum + m.amount_cents, 0)
  const actualCashCents = shift.actual_cash_cents
  const discrepancyCents =
    actualCashCents === null ? null : actualCashCents - expectedCashCents

  return {
    shift: toShiftRecord(shift),
    openingCashCents: shift.opening_cash_cents,
    cashSalesCents,
    cashPosSalesCents,
    cashTableSalesCents,
    cashInCents,
    floatTopUpCents,
    cashOutCents,
    refundPayoutCents,
    adjustmentsCents,
    expectedCashCents,
    actualCashCents,
    discrepancyCents,
    movementCount: movements.length,
  }
}

/** Format cents to rupees for display (kept for symmetry with other services). */
export function shiftCashToRupees(cents: number): number {
  return toRupees(cents)
}
