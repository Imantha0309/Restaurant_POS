import { recordAudit } from './audit-service'
import { requirePermission as requireSessionPermission } from './auth-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import {
  assertBranchAccess,
  branchFilterClause,
  resolveWriteBranchId,
  type ActorContext,
} from './rbac-service'

export interface RefundRecord {
  id: number
  saleId: number | null
  orderId: number | null
  receiptNo: string | null
  amount: number
  paymentMethod: string
  reason: string
  createdBy: number | null
  createdByName: string | null
  createdAt: string
}

interface RefundRow {
  id: number
  sale_id: number | null
  order_id: number | null
  receipt_no: string | null
  amount_cents: number
  payment_method: string
  reason: string
  created_by: number | null
  created_by_name: string | null
  created_at: string
}

function toRefundRecord(row: RefundRow): RefundRecord {
  return {
    id: row.id,
    saleId: row.sale_id,
    orderId: row.order_id,
    receiptNo: row.receipt_no,
    amount: row.amount_cents / 100,
    paymentMethod: row.payment_method,
    reason: row.reason,
    createdBy: row.created_by,
    createdByName: row.created_by_name,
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

/** Total of a paid table order: its lines plus the saved charges. */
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

/**
 * Refunds part or all of a paid sale or order. The original stays untouched;
 * the refunds table is the record and it is always audited with a reason.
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

  return sqliteAdapter.transaction(() => {
    let paidCents = 0
    let alreadyRefunded = 0
    let receiptNo: string | null = null
    let paymentMethod = 'cash'

    if (saleId !== null) {
      const sale = sqliteAdapter.queryOne<{ receipt_no: string; total_cents: number; payment_method: string; branch_id: number | null }>(
        'SELECT receipt_no, total_cents, payment_method, branch_id FROM pos_sales WHERE id = ?',
        [saleId],
      )
      if (!sale) throw new AppError('NOT_FOUND', 'POS sale not found.')
      assertBranchAccess(actor, sale.branch_id)
      paidCents = sale.total_cents
      receiptNo = sale.receipt_no
      paymentMethod = sale.payment_method
      alreadyRefunded = sqliteAdapter.queryOne<{ total: number }>(
        'SELECT COALESCE(SUM(amount_cents), 0) AS total FROM refunds WHERE sale_id = ?',
        [saleId],
      )!.total
    } else {
      const order = sqliteAdapter.queryOne<{ order_no: string; payment_status: string; payment_method: string | null; branch_id: number | null }>(
        'SELECT order_no, payment_status, payment_method, branch_id FROM table_orders WHERE id = ?',
        [orderId!],
      )
      if (!order) throw new AppError('NOT_FOUND', 'Table order not found.')
      assertBranchAccess(actor, order.branch_id)
      if (order.payment_status !== 'paid') {
        throw new AppError('VALIDATION_ERROR', 'Only a paid order can be refunded.')
      }
      paidCents = Math.round(tableOrderTotalCents(orderId!) * 100)
      receiptNo = order.order_no
      paymentMethod = order.payment_method ?? 'cash'
      alreadyRefunded = sqliteAdapter.queryOne<{ total: number }>(
        'SELECT COALESCE(SUM(amount_cents), 0) AS total FROM refunds WHERE order_id = ?',
        [orderId],
      )!.total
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
    const inserted = sqliteAdapter.execute(
      `INSERT INTO refunds (sale_id, order_id, receipt_no, amount_cents, payment_method, reason, created_by, created_by_name, branch_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [saleId, orderId, receiptNo, amountCents, paymentMethod, reason, actor.userId, createdByName, resolveWriteBranchId(actor)],
    )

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
      action: saleId !== null ? 'pos.sale.refunded' : 'tables.order.refunded',
      module: 'refunds',
      recordRef: `${saleId !== null ? 'sale' : 'order'}:${saleId ?? orderId}`,
      after: { amountCents, reason, receiptNo, paymentMethod },
    })

    return toRefundRecord(
      sqliteAdapter.queryOne<RefundRow>('SELECT * FROM refunds WHERE id = ?', [inserted.lastInsertRowid])!,
    )
  })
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
