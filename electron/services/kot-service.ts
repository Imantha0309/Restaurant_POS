import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { nextCounter } from './counters-service'
import {
  assertBranchAccess,
  requirePermission,
  type ActorContext,
} from './rbac-service'

export type KotType = 'new' | 'reprint' | 'cancellation'

export interface KotTicketRecord {
  id: number
  kotNo: string
  orderId: number
  lineIds: number[]
  kotType: KotType
  isReprint: boolean
  printedAt: string
  printedBy: number | null
  branchId: number | null
  paperWidth: '58' | '80'
  contentHash: string
  reason: string
}

export interface RecordKotTicketInput {
  orderId: number
  lineIds: number[]
  kotType: KotType
  paperWidth: '58' | '80'
  contentHash: string
  reason?: string
}

interface KotTicketRow {
  id: number
  kot_no: string
  order_id: number
  line_ids: string
  kot_type: string
  is_reprint: number
  printed_at: string
  printed_by: number | null
  branch_id: number | null
  paper_width: string
  content_hash: string
  reason: string
}

function toKotTicket(row: KotTicketRow): KotTicketRecord {
  return {
    id: row.id,
    kotNo: row.kot_no,
    orderId: row.order_id,
    lineIds: row.line_ids ? JSON.parse(row.line_ids) : [],
    kotType: row.kot_type as KotType,
    isReprint: row.is_reprint === 1,
    printedAt: row.printed_at,
    printedBy: row.printed_by,
    branchId: row.branch_id,
    paperWidth: row.paper_width as '58' | '80',
    contentHash: row.content_hash,
    reason: row.reason,
  }
}

/** Unique, clock-free KOT number from the `kot` counter: KOT-000001, KOT-000002, ... */
export function generateKotNo(): string {
  const seq = nextCounter('kot')
  return `KOT-${String(seq).padStart(6, '0')}`
}

/** Stable content hash used to detect duplicate 'new' KOTs for the same send batch. */
export function kotContentHash(orderId: number, lineIds: number[], kotType: KotType): string {
  const sorted = [...lineIds].sort((a, b) => a - b).join(',')
  return `${kotType}|${orderId}|${sorted}`
}

const KOT_PERMISSION: Record<KotType, string> = {
  new: 'kitchen.printKot',
  reprint: 'kitchen.reprintKot',
  cancellation: 'kitchen.printKot',
}

function readOrderBranch(orderId: number): number | null {
  const row = sqliteAdapter.queryOne<{ branch_id: number | null }>(
    'SELECT branch_id FROM table_orders WHERE id = ?',
    [orderId],
  )
  return row?.branch_id ?? null
}

/**
 * Record a printed KOT ticket. For `kot_type = 'new'` a duplicate ticket for
 * the same order and line set is rejected — reprints must be requested
 * explicitly and are marked `is_reprint = 1`.
 */
export function recordKotTicket(actor: ActorContext, input: RecordKotTicketInput): KotTicketRecord {
  const { orderId, lineIds, kotType, paperWidth, contentHash, reason } = input
  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid order id is required.')
  }
  if (!Array.isArray(lineIds) || lineIds.length === 0 || !lineIds.every(Number.isInteger)) {
    throw new AppError('VALIDATION_ERROR', 'At least one order line id is required.')
  }
  if (paperWidth !== '58' && paperWidth !== '80') {
    throw new AppError('VALIDATION_ERROR', 'Paper width must be 58 or 80.')
  }
  if (typeof contentHash !== 'string' || contentHash.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'A content hash is required.')
  }

  const orderBranch = readOrderBranch(orderId)
  if (orderBranch === null) {
    throw new AppError('NOT_FOUND', 'Order was not found.')
  }

  requirePermission(actor, KOT_PERMISSION[kotType])
  assertBranchAccess(actor, orderBranch)

  // Duplicate suppression: a 'new' ticket for the same order + line set must
  // not already exist — reprints must be requested explicitly.
  if (kotType === 'new') {
    const existing = sqliteAdapter.queryOne<{ id: number }>(
      `SELECT id FROM kot_tickets
       WHERE order_id = ? AND kot_type = 'new' AND is_reprint = 0 AND content_hash = ?`,
      [orderId, contentHash],
    )
    if (existing) {
      throw new AppError(
        'VALIDATION_ERROR',
        'A KOT for this order and items has already been printed. Use Reprint to print again.',
      )
    }
  }

  const kotNo = generateKotNo()
  const result = sqliteAdapter.execute(
    `INSERT INTO kot_tickets
      (kot_no, order_id, line_ids, kot_type, is_reprint, printed_at, printed_by, branch_id,
       paper_width, content_hash, reason)
     VALUES (?, ?, ?, ?, ?, datetime('now'), ?, ?, ?, ?, ?)`,
    [
      kotNo,
      orderId,
      JSON.stringify(lineIds.slice().sort((a, b) => a - b)),
      kotType,
      kotType === 'reprint' ? 1 : 0,
      actor.userId ?? null,
      orderBranch,
      paperWidth,
      contentHash,
      reason ?? '',
    ],
  )
  const row = sqliteAdapter.queryOne<KotTicketRow>(
    'SELECT * FROM kot_tickets WHERE id = ?',
    [Number(result.lastInsertRowid)],
  )!
  recordAudit({
    userId: actor.userId,
    branchId: orderBranch,
    action: `kot.${kotType}`,
    module: 'kitchen',
    recordRef: `kot:${kotNo}`,
    before: null,
    after: {
      kotNo,
      orderId,
      lineIds,
      kotType,
      isReprint: kotType === 'reprint',
      paperWidth,
      branchId: orderBranch,
    },
  })
  return toKotTicket(row)
}

export function listKotTickets(actor: ActorContext, orderIdValue?: unknown): KotTicketRecord[] {
  requirePermission(actor, 'kitchen.view')
  let orderId: number | null = null
  if (orderIdValue !== undefined && orderIdValue !== null && orderIdValue !== '') {
    orderId = Number(orderIdValue)
    if (!Number.isInteger(orderId) || orderId <= 0) {
      throw new AppError('VALIDATION_ERROR', 'A valid order id is required.')
    }
  }
  const rows = sqliteAdapter.query<KotTicketRow>(
    orderId === null
      ? `SELECT * FROM kot_tickets ORDER BY id DESC LIMIT 200`
      : `SELECT * FROM kot_tickets WHERE order_id = ? ORDER BY id DESC LIMIT 200`,
    orderId === null ? [] : [orderId],
  )
  return rows.map(toKotTicket)
}

export function getKotTicket(kotNoValue: unknown): KotTicketRecord | undefined {
  const kotNo = typeof kotNoValue === 'string' ? kotNoValue.trim() : ''
  if (!kotNo) return undefined
  const row = sqliteAdapter.queryOne<KotTicketRow>(
    'SELECT * FROM kot_tickets WHERE kot_no = ?',
    [kotNo],
  )
  return row ? toKotTicket(row) : undefined
}
