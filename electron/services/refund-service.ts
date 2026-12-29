import { createHash } from 'node:crypto'

import { recordAudit } from './audit-service'
import { appendShiftCashMovement, findOpenShiftForCashier } from './cash-service'
import { requirePermission as requireSessionPermission } from './auth-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import {
  assertBranchAccess,
  branchFilterClause,
  isManagerActor,
  type ActorContext,
} from './rbac-service'

export interface RefundRecord {
  id: number
  saleId: number | null
  orderId: number | null
  receiptNo: string | null
  amount: number
  paymentMethod: string
  refundPaymentMethod: string | null
  reason: string
  createdBy: number | null
  createdByName: string | null
  shiftId: number | null
  supervisorPayout: boolean
  createdAt: string
}

interface RefundRow {
  id: number
  sale_id: number | null
  order_id: number | null
  receipt_no: string | null
  amount_cents: number
  payment_method: string
  refund_payment_method: string | null
  reason: string
  created_by: number | null
  created_by_name: string | null
  shift_id: number | null
  supervisor_payout: number
  idempotency_key: string | null
  idempotency_request_hash: string | null
  created_at: string
}

const IDEMPOTENCY_KEY_MAX_LENGTH = 200
const IDEMPOTENCY_CONFLICT_MESSAGE =
  'This refund was already submitted with different details. Please start a new refund.'
const PAYOUT_METHODS = ['cash', 'card', 'lanka-qr', 'other'] as const

function toRefundRecord(row: RefundRow): RefundRecord {
  return {
    id: row.id,
    saleId: row.sale_id,
    orderId: row.order_id,
    receiptNo: row.receipt_no,
    amount: row.amount_cents / 100,
    paymentMethod: row.payment_method,
    refundPaymentMethod: row.refund_payment_method,
    reason: row.reason,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
    shiftId: row.shift_id ?? null,
    supervisorPayout: row.supervisor_payout === 1,
    createdAt: row.created_at,
  }
}

function integerOrNull(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null
  const id = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid id is required.')
  }
  return id
}

function parseIdempotencyKey(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', 'Idempotency key must be text.')
  }
  const key = value.trim()
  const hasControlChar = Array.from(key).some((char) => {
    const code = char.charCodeAt(0)
    return code < 32 || code === 127
  })
  if (key.length === 0 || key.length > IDEMPOTENCY_KEY_MAX_LENGTH || hasControlChar) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Idempotency key must be 1-${IDEMPOTENCY_KEY_MAX_LENGTH} printable characters.`,
    )
  }
  return key
}

function refundFingerprint(
  actor: ActorContext,
  input: {
    saleId: number | null
    orderId: number | null
    amount: unknown
    reason: string
    refundPaymentMethod: string | null
    payoutShiftId: number | null
  },
): string {
  const canonical = {
    actorUserId: actor.userId ?? null,
    saleId: input.saleId,
    orderId: input.orderId,
    amount:
      input.amount === undefined || input.amount === null
        ? null
        : typeof input.amount === 'number'
          ? input.amount
          : Number(input.amount),
    reason: input.reason,
    refundPaymentMethod: input.refundPaymentMethod,
    payoutShiftId: input.payoutShiftId,
  }
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}

/** Total of a table order: its lines plus the saved charges. */
function tableOrderTotalCents(orderId: number): number {
  return sqliteAdapter.queryOne<{ total: number }>(
    `SELECT COALESCE(SUM(unit_price_cents * quantity), 0) AS total FROM order_lines WHERE order_id = ?`,
    [orderId],
  )!.total
    + sqliteAdapter.queryOne<{ total: number }>(
      `SELECT COALESCE(service_charge_cents, 0) + COALESCE(tax_amount_cents, 0) - COALESCE(discount_amount_cents, 0) AS total
         FROM table_orders WHERE id = ?`,
      [orderId],
    )!.total
}

function saleOriginalMethods(saleId: number, fallback: string): {
  methods: string[]
  originalMethod: string
  paidCents: number
  hasRows: boolean
} {
  const rows = sqliteAdapter.query<{ payment_method: string; amount_cents: number }>(
    'SELECT payment_method, amount_cents FROM pos_sale_payments WHERE sale_id = ? ORDER BY id',
    [saleId],
  )
  if (rows.length === 0) {
    return {
      methods: [fallback],
      originalMethod: fallback,
      paidCents: 0,
      hasRows: false,
    }
  }
  const methods = Array.from(new Set(rows.map((row) => row.payment_method)))
  return {
    methods,
    originalMethod: methods.length > 1 ? 'split' : methods[0]!,
    paidCents: rows.reduce((sum, row) => sum + row.amount_cents, 0),
    hasRows: true,
  }
}

function orderOriginalMethods(orderId: number, fallback: string | null): {
  methods: string[]
  originalMethod: string
  paidCents: number
  hasRows: boolean
} {
  const rows = sqliteAdapter.query<{ payment_method: string; amount_cents: number }>(
    'SELECT payment_method, amount_cents FROM table_order_payments WHERE order_id = ? ORDER BY id',
    [orderId],
  )
  if (rows.length === 0) {
    return {
      methods: fallback ? [fallback] : [],
      originalMethod: fallback ?? 'cash',
      paidCents: 0,
      hasRows: false,
    }
  }
  const methods = Array.from(new Set(rows.map((row) => row.payment_method)))
  return {
    methods,
    originalMethod: methods.length > 1 ? 'split' : methods[0]!,
    paidCents: rows.reduce((sum, row) => sum + row.amount_cents, 0),
    hasRows: true,
  }
}

/**
 * Refunds part or all of a paid sale or order. The original payment rows stay
 * untouched; the refunds table is the record and it is always audited with a
 * reason.
 *
 * Split-payment allocation rule (documented in FINANCIAL_COMPLETION.md):
 * refunds are bill-level. The caller supplies `refundPaymentMethod` whenever
 * the original bill used more than one tender, and the total refund is capped
 * at the bill's paid amount less all prior refunds. No per-tender allocation
 * is invented.
 *
 * Cash payouts enter the actor's open shift, or — for a manager/owner — are
 * recorded as an audited supervisor payout when no shift is available or an
 * explicit payout shift is named.
 */
export function createRefund(
  token: unknown,
  inputValue: unknown,
): RefundRecord {
  const actor: ActorContext = requireSessionPermission(token, 'refunds.issue')
  if (!inputValue || typeof inputValue !== 'object' || Array.isArray(inputValue)) {
    throw new AppError('VALIDATION_ERROR', 'Refund details are required.')
  }
  const input = inputValue as Record<string, unknown>
  const saleId = integerOrNull(input.saleId)
  const orderId = integerOrNull(input.orderId)
  if ((saleId === null) === (orderId === null)) {
    throw new AppError('VALIDATION_ERROR', 'Refund either a POS sale or a table order.')
  }
  if (typeof input.reason !== 'string' || input.reason.trim().length < 3) {
    throw new AppError('VALIDATION_ERROR', 'A refund reason is required.')
  }
  const reason = input.reason.trim().slice(0, 500)

  const refundPaymentMethodInput =
    typeof input.refundPaymentMethod === 'string' && input.refundPaymentMethod.trim()
      ? input.refundPaymentMethod.trim()
      : null
  if (
    refundPaymentMethodInput !== null &&
    !(PAYOUT_METHODS as readonly string[]).includes(refundPaymentMethodInput)
  ) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Refund payment method must be cash, card, lanka-qr or other.',
    )
  }

  const payoutShiftIdInput = integerOrNull(input.payoutShiftId)
  const idempotencyKey = parseIdempotencyKey(input.idempotencyKey)
  const fingerprint = refundFingerprint(actor, {
    saleId,
    orderId,
    amount: input.amount,
    reason,
    refundPaymentMethod: refundPaymentMethodInput,
    payoutShiftId: payoutShiftIdInput,
  })

  return sqliteAdapter.transaction(() => {
    if (idempotencyKey !== null) {
      const existing = sqliteAdapter.queryOne<RefundRow>(
        'SELECT * FROM refunds WHERE idempotency_key = ?',
        [idempotencyKey],
      )
      if (existing) {
        if (existing.idempotency_request_hash !== fingerprint) {
          throw new AppError('IDEMPOTENCY_CONFLICT', IDEMPOTENCY_CONFLICT_MESSAGE)
        }
        if (existing.sale_id !== null) assertBranchAccess(actor, branchOfSale(existing.sale_id))
        else if (existing.order_id !== null) assertBranchAccess(actor, branchOfOrder(existing.order_id))
        return toRefundRecord(existing)
      }
    }

    let paidCents = 0
    let alreadyRefunded = 0
    let receiptNo: string | null = null
    let paymentMethod: string
    let refundPaymentMethod: string | null = refundPaymentMethodInput
    let sourceBranchId: number | null = null
    let allowedMethods: string[] = []
    let isSplitSource = false

    if (saleId !== null) {
      const sale = sqliteAdapter.queryOne<{
        receipt_no: string
        total_cents: number
        payment_method: string
        branch_id: number | null
      }>(
        'SELECT receipt_no, total_cents, payment_method, branch_id FROM pos_sales WHERE id = ?',
        [saleId],
      )
      if (!sale) throw new AppError('NOT_FOUND', 'POS sale not found.')
      assertBranchAccess(actor, sale.branch_id)
      receiptNo = sale.receipt_no
      sourceBranchId = sale.branch_id
      const original = saleOriginalMethods(saleId, sale.payment_method)
      allowedMethods = original.methods
      isSplitSource = original.originalMethod === 'split' || original.methods.length > 1
      paymentMethod = original.originalMethod
      paidCents = sale.total_cents
      alreadyRefunded = sqliteAdapter.queryOne<{ total: number }>(
        'SELECT COALESCE(SUM(amount_cents), 0) AS total FROM refunds WHERE sale_id = ?',
        [saleId],
      )!.total
    } else {
      const order = sqliteAdapter.queryOne<{
        order_no: string
        status: string
        payment_status: string
        payment_method: string | null
        branch_id: number | null
      }>(
        'SELECT order_no, status, payment_status, payment_method, branch_id FROM table_orders WHERE id = ?',
        [orderId!],
      )
      if (!order) throw new AppError('NOT_FOUND', 'Table order not found.')
      assertBranchAccess(actor, order.branch_id)
      receiptNo = order.order_no
      sourceBranchId = order.branch_id
      const original = orderOriginalMethods(orderId!, order.payment_method)
      allowedMethods = original.methods
      isSplitSource = original.originalMethod === 'split' || original.methods.length > 1
      paymentMethod = original.originalMethod
      if (original.hasRows) {
        paidCents = original.paidCents
      } else {
        // Legacy paid/refunded orders written before payment rows existed.
        if (order.payment_status !== 'paid' && order.payment_status !== 'refunded') {
          throw new AppError('VALIDATION_ERROR', 'Only a paid order can be refunded.')
        }
        paidCents = tableOrderTotalCents(orderId!)
      }
      if (paidCents <= 0) {
        throw new AppError('VALIDATION_ERROR', 'This order has no captured payment to refund.')
      }
      alreadyRefunded = sqliteAdapter.queryOne<{ total: number }>(
        'SELECT COALESCE(SUM(amount_cents), 0) AS total FROM refunds WHERE order_id = ?',
        [orderId],
      )!.total
    }

    if (refundPaymentMethod === null) {
      if (isSplitSource || allowedMethods.length > 1) {
        throw new AppError(
          'VALIDATION_ERROR',
          'This bill was paid with more than one method. Choose the refund payout method.',
        )
      }
      refundPaymentMethod = allowedMethods[0] ?? paymentMethod ?? 'cash'
    }
    if (!(PAYOUT_METHODS as readonly string[]).includes(refundPaymentMethod)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Refund payment method must be cash, card, lanka-qr or other.',
      )
    }

    const remaining = paidCents - alreadyRefunded
    if (remaining <= 0) {
      throw new AppError('VALIDATION_ERROR', 'This bill has already been fully refunded.')
    }
    const requested =
      input.amount === undefined
        ? remaining / 100
        : typeof input.amount === 'number'
          ? input.amount
          : Number(input.amount)
    if (!Number.isFinite(requested) || requested <= 0) {
      throw new AppError('VALIDATION_ERROR', 'Enter a refund amount greater than zero.')
    }
    const amountCents = Math.round(requested * 100)
    if (!Number.isSafeInteger(amountCents)) {
      throw new AppError('VALIDATION_ERROR', 'Enter a valid refund amount.')
    }
    if (amountCents > remaining) {
      throw new AppError(
        'VALIDATION_ERROR',
        `The refund cannot be more than the remaining ${(remaining / 100).toFixed(2)}.`,
      )
    }

    const user = sqliteAdapter.queryOne<{ full_name: string | null; username: string | null }>(
      'SELECT full_name, username FROM users WHERE id = ?',
      [actor.userId],
    )
    const createdByName = user?.full_name ?? user?.username ?? null

    // Resolve the cash payout destination before writing the refund row.
    let payoutShiftId: number | null = null
    let supervisorPayout = false
    if (refundPaymentMethod === 'cash') {
      const manager = isManagerActor(actor)
      const ownActiveShift = findOpenShiftForCashier(actor.userId, sourceBranchId)
      if (payoutShiftIdInput !== null) {
        const target = sqliteAdapter.queryOne<{ id: number; status: string; branch_id: number | null }>(
          'SELECT id, status, branch_id FROM cash_shifts WHERE id = ?',
          [payoutShiftIdInput],
        )
        if (!target) throw new AppError('NOT_FOUND', 'Payout shift was not found.')
        if (!manager && target.id !== ownActiveShift?.id) {
          throw new AppError('FORBIDDEN', 'You can only pay out cash from your own open shift.')
        }
        assertBranchAccess(actor, target.branch_id)
        if (target.status !== 'open') {
          throw new AppError('VALIDATION_ERROR', 'Cash refunds cannot be paid out from a closed shift.')
        }
        if (target.branch_id !== sourceBranchId) {
          throw new AppError('VALIDATION_ERROR', 'The payout shift belongs to a different branch.')
        }
        payoutShiftId = target.id
        if (manager && target.id !== ownActiveShift?.id) supervisorPayout = true
      } else if (ownActiveShift) {
        payoutShiftId = ownActiveShift.id
      } else if (manager) {
        // Authorised supervisor payout with no open shift: audited, does not
        // touch any drawer.
        supervisorPayout = true
      } else {
        throw new AppError(
          'VALIDATION_ERROR',
          'Open a cashier shift before issuing a cash refund.',
        )
      }
    }

    const inserted = sqliteAdapter.execute(
      `INSERT INTO refunds
        (sale_id, order_id, receipt_no, amount_cents, payment_method, refund_payment_method,
         reason, created_by, created_by_name, branch_id, shift_id, idempotency_key,
         idempotency_request_hash, supervisor_payout)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        saleId,
        orderId,
        receiptNo,
        amountCents,
        paymentMethod,
        refundPaymentMethod,
        reason,
        actor.userId,
        createdByName,
        sourceBranchId,
        payoutShiftId,
        idempotencyKey,
        fingerprint,
        supervisorPayout ? 1 : 0,
      ],
    )
    const refundId = Number(inserted.lastInsertRowid)

    // Only a cash payout leaves the drawer. Card / LankaQR / other payouts do
    // not touch the till.
    if (refundPaymentMethod === 'cash' && payoutShiftId !== null) {
      appendShiftCashMovement({
        shiftId: payoutShiftId,
        movementType: 'refund_payout',
        amountCents,
        sourceType: 'refund',
        sourceId: String(refundId),
        reason: `Refund ${receiptNo ?? ''}: ${reason}`.trim(),
        createdBy: actor.userId,
      })
    }

    // Mark the source as refunded once nothing is left.
    if (amountCents === remaining) {
      if (saleId !== null) {
        sqliteAdapter.execute(
          `UPDATE pos_sales SET payment_status = 'refunded' WHERE id = ?`,
          [saleId],
        )
      } else {
        sqliteAdapter.execute(
          `UPDATE table_orders SET payment_status = 'refunded', updated_at = datetime('now') WHERE id = ?`,
          [orderId],
        )
      }
    }

    recordAudit({
      userId: actor.userId,
      branchId: sourceBranchId,
      action: saleId !== null ? 'pos.sale.refunded' : 'tables.order.refunded',
      module: 'refunds',
      recordRef: `${saleId !== null ? 'sale' : 'order'}:${saleId ?? orderId}`,
      after: {
        amountCents,
        reason,
        receiptNo,
        paymentMethod,
        refundPaymentMethod,
        payoutShiftId,
        supervisorPayout,
        idempotencyKey,
      },
    })

    return toRefundRecord(
      sqliteAdapter.queryOne<RefundRow>('SELECT * FROM refunds WHERE id = ?', [inserted.lastInsertRowid])!,
    )
  })
}

function branchOfSale(saleId: number): number | null {
  return (
    sqliteAdapter.queryOne<{ branch_id: number | null }>(
      'SELECT branch_id FROM pos_sales WHERE id = ?',
      [saleId],
    )?.branch_id ?? null
  )
}

function branchOfOrder(orderId: number): number | null {
  return (
    sqliteAdapter.queryOne<{ branch_id: number | null }>(
      'SELECT branch_id FROM table_orders WHERE id = ?',
      [orderId],
    )?.branch_id ?? null
  )
}

export function listRefunds(
  token: unknown,
  filter: { saleId?: unknown; orderId?: unknown } = {},
): RefundRecord[] {
  const actor: ActorContext = requireSessionPermission(token, 'refunds.issue')
  const saleId = integerOrNull(filter.saleId)
  const orderId = integerOrNull(filter.orderId)
  const scope = branchFilterClause('branch_id', actor)
  if (saleId !== null) {
    return sqliteAdapter
      .query<RefundRow>(
        `SELECT * FROM refunds WHERE sale_id = ? ${scope.clause ? `AND ${scope.clause}` : ''} ORDER BY id DESC`,
        [saleId, ...scope.params],
      )
      .map(toRefundRecord)
  }
  if (orderId !== null) {
    return sqliteAdapter
      .query<RefundRow>(
        `SELECT * FROM refunds WHERE order_id = ? ${scope.clause ? `AND ${scope.clause}` : ''} ORDER BY id DESC`,
        [orderId, ...scope.params],
      )
      .map(toRefundRecord)
  }
  return sqliteAdapter
    .query<RefundRow>(
      `SELECT * FROM refunds ${scope.clause ? `WHERE ${scope.clause}` : ''} ORDER BY id DESC LIMIT 200`,
      scope.params,
    )
    .map(toRefundRecord)
}
