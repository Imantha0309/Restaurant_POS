/**
 * Unified sales reporting service.
 *
 * Combines POS sales (`pos_sales` + `pos_sale_lines` + `pos_sale_payments`)
 * and restaurant table orders (`table_orders` + `order_lines` +
 * `table_order_payments`) into a single report without double-counting. All
 * monetary values are stored and computed as integer cents internally;
 * renderer-facing values are converted to rupees via `toRupees()`.
 *
 * Timestamps are stored in SQLite `datetime('now')` format (UTC, no zone
 * marker). Report date filtering compares in UTC; presentation to the user
 * is in Asia/Colombo local time.
 *
 * Scope rules:
 * - Include POS sales with payment_status = 'paid' or 'refunded'.
 * - Include table orders with payment_status = 'paid' or 'refunded'.
 * - Exclude table orders with status = 'cancelled' or 'merged'.
 * - Unpaid and partially paid table orders never count as revenue.
 * - For refunded transactions, net revenue subtracts the refunded amount.
 * - Payment breakdown reads tender rows from both payment ledgers and falls
 *   back to the legacy single `payment_method` column only when a transaction
 *   has no payment rows.
 * - Branch isolation via `branchFilterClause`; an explicit `filter.branchId`
 *   narrows (and is validated against) the actor's accessible branches.
 */

import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import {
  assertBranchAccess,
  branchFilterClause,
  getAccessibleBranchIds,
  requirePermission,
  type ActorContext,
} from './rbac-service'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type ReportRange =
  | 'all'
  | 'today'
  | 'yesterday'
  | 'last7d'
  | 'last30d'
  | 'thisWeek'
  | 'thisMonth'
  | 'previousMonth'
  | 'custom'

export interface ReportDateFilter {
  range: ReportRange
  startDate?: string // 'YYYY-MM-DD' inclusive, local date
  endDate?: string // 'YYYY-MM-DD' inclusive, local date
  branchId?: number | string | null
}

export interface SalesSummary {
  /** Total collected before refunds, tax, service charge (integer cents). */
  grossSalesCents: number
  /** Total discounts applied (integer cents). */
  discountsCents: number
  /** Net revenue after refunds (integer cents). Includes tax and service charge. */
  netSalesCents: number
  /** Total refunded amount (integer cents). */
  refundsCents: number
  /** Total tax collected (integer cents). */
  taxCents: number
  /** Total service charge collected (integer cents). */
  serviceChargeCents: number
  /** Number of completed/paid transactions. */
  orderCount: number
  /** Average order value in cents (net). */
  averageOrderValueCents: number
}

export interface SalesReportRow {
  /** 'pos' or 'table' indicating the source. */
  source: 'pos' | 'table'
  id: number
  receiptNo: string
  orderType: string
  paymentMethod: string
  paymentStatus: string
  cashierUserId: number | null
  cashierName: string | null
  branchId: number | null
  branchName: string | null
  grossCents: number
  discountsCents: number
  taxCents: number
  serviceChargeCents: number
  refundedCents: number
  netCents: number
  createdAt: string
}

export interface PaymentMethodBreakdown {
  paymentMethod: string
  orderCount: number
  grossCents: number
  netCents: number
  refundedCents: number
  /** Refund payouts made through this method (same value as refundedCents). */
  payoutCents: number
}

export interface CashierPerformance {
  cashierName: string
  cashierUserId: number | null
  orderCount: number
  grossCents: number
  netCents: number
  refundedCents: number
}

export interface TopSellingProduct {
  productId: string | null
  productName: string
  quantitySold: number
  grossCents: number
  netCents: number
}

export interface CategoryPerformance {
  categoryId: number | null
  categoryName: string
  quantitySold: number
  grossCents: number
  netCents: number
}

export interface DailySalesTrend {
  date: string // 'YYYY-MM-DD' in Asia/Colombo local time
  grossCents: number
  netCents: number
  orderCount: number
}

export interface BranchPerformance {
  branchId: number
  branchName: string
  branchCode: string | null
  orderCount: number
  grossCents: number
  netCents: number
  refundedCents: number
}

export interface SalesReport {
  summary: SalesSummary
  paymentMethodBreakdown: PaymentMethodBreakdown[]
  cashierPerformance: CashierPerformance[]
  topSellingProducts: TopSellingProduct[]
  categoryPerformance: CategoryPerformance[]
  dailySalesTrend: DailySalesTrend[]
  branchPerformance: BranchPerformance[]
  transactions: SalesReportRow[]
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Convert a local date 'YYYY-MM-DD' to a UTC SQLite datetime range (start, end inclusive). */
function localDateRangeToUtc(
  startDate: string,
  endDate: string,
): { startUtc: string; endUtc: string } {
  const offsetMs = 5 * 60 * 60 * 1000 + 30 * 60 * 1000
  const startLocal = new Date(startDate + 'T00:00:00')
  const endLocal = new Date(endDate + 'T23:59:59')
  if (Number.isNaN(startLocal.getTime()) || Number.isNaN(endLocal.getTime())) {
    throw new AppError('VALIDATION_ERROR', 'Invalid date range.')
  }
  const startUtc = new Date(startLocal.getTime() - offsetMs)
  const endUtc = new Date(endLocal.getTime() - offsetMs)
  const pad = (n: number) => String(n).padStart(2, '0')
  const fmt = (d: Date) =>
    `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
  return { startUtc: fmt(startUtc), endUtc: fmt(endUtc) }
}

/** Build a WHERE clause + params for date filtering on a timestamp column. */
function dateFilterSql(
  column: string,
  filter: ReportDateFilter,
): { clause: string; params: unknown[] } {
  const now = new Date()
  const offsetMs = 5 * 60 * 60 * 1000 + 30 * 60 * 1000 // Asia/Colombo
  const colomboNow = new Date(now.getTime() + offsetMs)
  const pad = (n: number) => String(n).padStart(2, '0')
  const localToday = colomboNow.toISOString().slice(0, 10)

  let startDate: string | null = null
  let endDate: string | null = null

  switch (filter.range) {
    case 'all':
      return { clause: '', params: [] }
    case 'today':
      startDate = localToday
      endDate = localToday
      break
    case 'yesterday': {
      const yesterday = new Date(colomboNow.getTime() - 24 * 60 * 60 * 1000)
      startDate = yesterday.toISOString().slice(0, 10)
      endDate = startDate
      break
    }
    case 'last7d': {
      const start = new Date(colomboNow.getTime() - 6 * 24 * 60 * 60 * 1000)
      startDate = start.toISOString().slice(0, 10)
      endDate = localToday
      break
    }
    case 'last30d': {
      const start = new Date(colomboNow.getTime() - 29 * 24 * 60 * 60 * 1000)
      startDate = start.toISOString().slice(0, 10)
      endDate = localToday
      break
    }
    case 'thisWeek': {
      const dayOfWeek = colomboNow.getUTCDay()
      const start = new Date(colomboNow.getTime() - dayOfWeek * 24 * 60 * 60 * 1000)
      startDate = start.toISOString().slice(0, 10)
      endDate = localToday
      break
    }
    case 'thisMonth': {
      startDate = `${colomboNow.getUTCFullYear()}-${pad(colomboNow.getUTCMonth() + 1)}-01`
      endDate = localToday
      break
    }
    case 'previousMonth': {
      const firstOfThisMonth = new Date(
        Date.UTC(colomboNow.getUTCFullYear(), colomboNow.getUTCMonth(), 1),
      )
      const lastOfPrevMonth = new Date(firstOfThisMonth.getTime() - 1)
      const firstOfPrevMonth = new Date(
        Date.UTC(lastOfPrevMonth.getUTCFullYear(), lastOfPrevMonth.getUTCMonth(), 1),
      )
      startDate = firstOfPrevMonth.toISOString().slice(0, 10)
      endDate = lastOfPrevMonth.toISOString().slice(0, 10)
      break
    }
    case 'custom':
      if (!filter.startDate || !filter.endDate) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Custom range requires startDate and endDate.',
        )
      }
      startDate = filter.startDate
      endDate = filter.endDate
      break
  }

  if (startDate === null || endDate === null) {
    return { clause: '', params: [] }
  }

  const { startUtc, endUtc } = localDateRangeToUtc(startDate, endDate)
  return {
    clause: `${column} >= ? AND ${column} <= ?`,
    params: [startUtc, endUtc],
  }
}

/** Combine multiple WHERE fragments with AND. */
function combineWhere(fragments: { clause: string; params: unknown[] }[]): {
  clause: string
  params: unknown[]
} {
  const nonEmpty = fragments.filter((f) => f.clause.length > 0)
  if (nonEmpty.length === 0) return { clause: '', params: [] }
  return {
    clause: nonEmpty.map((f) => `(${f.clause})`).join(' AND '),
    params: nonEmpty.flatMap((f) => f.params),
  }
}

function resolveExplicitBranchId(actor: ActorContext, filter: ReportDateFilter): number | null {
  if (filter.branchId === undefined || filter.branchId === null || filter.branchId === '') {
    return null
  }
  const branchId = Number(filter.branchId)
  if (!Number.isInteger(branchId) || branchId <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid branch id is required.')
  }
  assertBranchAccess(actor, branchId)
  return branchId
}

function scopeWhere(
  actor: ActorContext,
  filter: ReportDateFilter,
  alias: string,
  timeExpression: string,
  explicitBranchId: number | null,
): { clause: string; params: unknown[] } {
  const fragments = [branchFilterClause(`${alias}.branch_id`, actor)]
  if (explicitBranchId !== null) {
    fragments.push({ clause: `${alias}.branch_id = ?`, params: [explicitBranchId] })
  }
  fragments.push(dateFilterSql(timeExpression, filter))
  return combineWhere(fragments)
}

interface PosSaleReportRow {
  id: number
  receipt_no: string
  order_type: string
  payment_method: string
  payment_status: string
  subtotal_cents: number
  service_charge_cents: number
  tax_amount_cents: number
  discount_amount_cents: number
  total_cents: number
  cashier_user_id: number | null
  cashier_name: string | null
  branch_id: number | null
  branch_name: string | null
  refunded_cents: number
  created_at: string
}

interface TableOrderReportRow {
  id: number
  order_no: string
  order_type: string
  payment_method: string | null
  payment_status: string
  status: string
  discount_amount_cents: number
  service_charge_cents: number
  tax_amount_cents: number
  cashier_user_id: number | null
  cashier_name: string | null
  branch_id: number | null
  branch_name: string | null
  line_subtotal_cents: number
  refunded_cents: number
  tx_time: string
}

// ---------------------------------------------------------------------------
// Core data loading
// ---------------------------------------------------------------------------

/**
 * Load all POS sales and table orders within scope, with refund totals and
 * branch names joined in SQL (no per-row lookups). Returns unified rows.
 */
function loadTransactions(
  actor: ActorContext,
  filter: ReportDateFilter,
  explicitBranchId: number | null,
): SalesReportRow[] {
  const posWhere = scopeWhere(actor, filter, 's', 's.created_at', explicitBranchId)
  const tableWhere = scopeWhere(
    actor,
    filter,
    'o',
    'COALESCE(o.completed_at, o.created_at)',
    explicitBranchId,
  )

  const posRows = sqliteAdapter.query<PosSaleReportRow>(
    `SELECT s.id, s.receipt_no, s.order_type, s.payment_method, s.payment_status,
            s.subtotal_cents, s.service_charge_cents, s.tax_amount_cents,
            s.discount_amount_cents, s.total_cents, s.cashier_user_id, s.cashier_name,
            s.branch_id, b.name AS branch_name,
            COALESCE(r.refunded, 0) AS refunded_cents, s.created_at
       FROM pos_sales s
       LEFT JOIN branches b ON b.id = s.branch_id
       LEFT JOIN (
         SELECT sale_id, SUM(amount_cents) AS refunded
           FROM refunds WHERE sale_id IS NOT NULL GROUP BY sale_id
       ) r ON r.sale_id = s.id
      ${posWhere.clause ? `WHERE ${posWhere.clause} AND s.payment_status IN ('paid', 'refunded')` : "WHERE s.payment_status IN ('paid', 'refunded')"}`,
    posWhere.params,
  )

  const tableRows = sqliteAdapter.query<TableOrderReportRow>(
    `SELECT o.id, o.order_no, o.order_type, o.payment_method, o.payment_status, o.status,
            o.discount_amount_cents, o.service_charge_cents, o.tax_amount_cents,
            o.cashier_user_id, o.cashier_name, o.branch_id, b.name AS branch_name,
            COALESCE(l.subtotal, 0) AS line_subtotal_cents,
            COALESCE(r.refunded, 0) AS refunded_cents,
            COALESCE(o.completed_at, o.created_at) AS tx_time
       FROM table_orders o
       LEFT JOIN branches b ON b.id = o.branch_id
       LEFT JOIN (
         SELECT order_id, SUM(unit_price_cents * quantity) AS subtotal
           FROM order_lines GROUP BY order_id
       ) l ON l.order_id = o.id
       LEFT JOIN (
         SELECT order_id, SUM(amount_cents) AS refunded
           FROM refunds WHERE order_id IS NOT NULL GROUP BY order_id
       ) r ON r.order_id = o.id
      ${tableWhere.clause ? `WHERE ${tableWhere.clause}` : 'WHERE 1 = 1'}
        AND o.status NOT IN ('cancelled', 'merged')
        AND o.payment_status IN ('paid', 'refunded')`,
    tableWhere.params,
  )

  const transactions: SalesReportRow[] = []
  for (const row of posRows) {
    transactions.push({
      source: 'pos',
      id: row.id,
      receiptNo: row.receipt_no,
      orderType: row.order_type,
      paymentMethod: row.payment_method,
      paymentStatus: row.payment_status,
      cashierUserId: row.cashier_user_id ?? null,
      cashierName: row.cashier_name,
      branchId: row.branch_id,
      branchName: row.branch_name,
      grossCents: row.total_cents,
      discountsCents: row.discount_amount_cents,
      taxCents: row.tax_amount_cents,
      serviceChargeCents: row.service_charge_cents,
      refundedCents: row.refunded_cents,
      netCents: row.total_cents - row.refunded_cents,
      createdAt: row.created_at,
    })
  }
  for (const row of tableRows) {
    const grossCents =
      row.line_subtotal_cents +
      row.service_charge_cents +
      row.tax_amount_cents -
      row.discount_amount_cents
    transactions.push({
      source: 'table',
      id: row.id,
      receiptNo: row.order_no,
      orderType: row.order_type,
      paymentMethod: row.payment_method ?? '',
      paymentStatus: row.payment_status,
      cashierUserId: row.cashier_user_id ?? null,
      cashierName: row.cashier_name,
      branchId: row.branch_id,
      branchName: row.branch_name,
      grossCents,
      discountsCents: row.discount_amount_cents,
      taxCents: row.tax_amount_cents,
      serviceChargeCents: row.service_charge_cents,
      refundedCents: row.refunded_cents,
      netCents: grossCents - row.refunded_cents,
      createdAt: row.tx_time,
    })
  }
  return transactions
}

interface TenderAggregateRow {
  tx_id: number
  payment_method: string
  amount_cents: number
}

/**
 * Payment method breakdown from the split payment ledgers. Falls back to the
 * legacy single payment_method + transaction gross only when a transaction has
 * no payment rows. Refund payouts are grouped by their actual payout method.
 */
function buildPaymentBreakdown(
  transactions: SalesReportRow[],
): PaymentMethodBreakdown[] {
  const posIds = transactions.filter((t) => t.source === 'pos').map((t) => t.id)
  const tableIds = transactions.filter((t) => t.source === 'table').map((t) => t.id)

  const posRows =
    posIds.length > 0
      ? sqliteAdapter.query<TenderAggregateRow>(
          `SELECT sale_id AS tx_id, payment_method,
                  SUM(amount_cents) AS amount_cents
             FROM pos_sale_payments
            WHERE sale_id IN (SELECT value FROM json_each(?))
            GROUP BY sale_id, payment_method`,
          [JSON.stringify(posIds)],
        )
      : []
  const tableRows =
    tableIds.length > 0
      ? sqliteAdapter.query<TenderAggregateRow>(
          `SELECT order_id AS tx_id, payment_method,
                  SUM(amount_cents) AS amount_cents
             FROM table_order_payments
            WHERE order_id IN (SELECT value FROM json_each(?))
            GROUP BY order_id, payment_method`,
          [JSON.stringify(tableIds)],
        )
      : []
  const refundRows =
    posIds.length > 0 || tableIds.length > 0
      ? sqliteAdapter.query<{ source: string; tx_id: number; payment_method: string; amount_cents: number }>(
          `SELECT 'pos' AS source, sale_id AS tx_id,
                  COALESCE(refund_payment_method, payment_method) AS payment_method,
                  SUM(amount_cents) AS amount_cents
             FROM refunds
            WHERE sale_id IN (SELECT value FROM json_each(?))
            GROUP BY sale_id, COALESCE(refund_payment_method, payment_method)
           UNION ALL
           SELECT 'table' AS source, order_id AS tx_id,
                  COALESCE(refund_payment_method, payment_method) AS payment_method,
                  SUM(amount_cents) AS amount_cents
             FROM refunds
            WHERE order_id IN (SELECT value FROM json_each(?))
            GROUP BY order_id, COALESCE(refund_payment_method, payment_method)`,
          [JSON.stringify(posIds), JSON.stringify(tableIds)],
        )
      : []

  const posBySale = new Map<number, TenderAggregateRow[]>()
  for (const row of posRows) {
    const list = posBySale.get(row.tx_id) ?? []
    list.push(row)
    posBySale.set(row.tx_id, list)
  }
  const tableByOrder = new Map<number, TenderAggregateRow[]>()
  for (const row of tableRows) {
    const list = tableByOrder.get(row.tx_id) ?? []
    list.push(row)
    tableByOrder.set(row.tx_id, list)
  }

  interface Bucket {
    paymentMethod: string
    txKeys: Set<string>
    grossCents: number
    refundedCents: number
  }
  const buckets = new Map<string, Bucket>()
  const bucketFor = (method: string): Bucket => {
    const current = buckets.get(method) ?? {
      paymentMethod: method,
      txKeys: new Set<string>(),
      grossCents: 0,
      refundedCents: 0,
    }
    buckets.set(method, current)
    return current
  }

  for (const t of transactions) {
    const key = `${t.source}:${t.id}`
    const rows =
      t.source === 'pos' ? posBySale.get(t.id) : tableByOrder.get(t.id)
    if (rows && rows.length > 0) {
      for (const row of rows) {
        const bucket = bucketFor(row.payment_method)
        bucket.txKeys.add(key)
        bucket.grossCents += row.amount_cents
      }
    } else {
      const method = t.paymentMethod || (t.source === 'table' ? 'cash' : 'other')
      const bucket = bucketFor(method)
      bucket.txKeys.add(key)
      bucket.grossCents += t.grossCents
    }
  }
  for (const row of refundRows) {
    const bucket = bucketFor(row.payment_method)
    bucket.refundedCents += row.amount_cents
  }

  return Array.from(buckets.values())
    .map((bucket) => ({
      paymentMethod: bucket.paymentMethod,
      orderCount: bucket.txKeys.size,
      grossCents: bucket.grossCents,
      refundedCents: bucket.refundedCents,
      payoutCents: bucket.refundedCents,
      netCents: bucket.grossCents - bucket.refundedCents,
    }))
    .sort((a, b) => b.grossCents - a.grossCents)
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Build a complete sales report for the given actor and date filter. */
export function getSalesReport(
  actor: ActorContext,
  filter: ReportDateFilter,
): SalesReport {
  requirePermission(actor, 'reports.view')
  if (!filter || typeof filter !== 'object') {
    throw new AppError('VALIDATION_ERROR', 'A report range is required.')
  }
  const accessibleBranchIds = getAccessibleBranchIds(actor)
  const explicitBranchId = resolveExplicitBranchId(actor, filter)

  const transactions = loadTransactions(actor, filter, explicitBranchId)

  // --- Summary (aggregated from scoped transactions, one pass) ---
  let grossSalesCents = 0
  let discountsCents = 0
  let refundsCents = 0
  let taxCents = 0
  let serviceChargeCents = 0
  for (const t of transactions) {
    grossSalesCents += t.grossCents
    discountsCents += t.discountsCents
    refundsCents += t.refundedCents
    taxCents += t.taxCents
    serviceChargeCents += t.serviceChargeCents
  }
  const orderCount = transactions.length
  const netSalesCents = grossSalesCents - refundsCents
  const averageOrderValueCents =
    orderCount > 0 ? Math.round(netSalesCents / orderCount) : 0

  const summary: SalesSummary = {
    grossSalesCents,
    discountsCents,
    netSalesCents,
    refundsCents,
    taxCents,
    serviceChargeCents,
    orderCount,
    averageOrderValueCents,
  }

  // --- Payment method breakdown ---
  const paymentMethodBreakdown = buildPaymentBreakdown(transactions)

  // --- Cashier performance (real user ids) ---
  const cashierMap = new Map<string, CashierPerformance>()
  for (const t of transactions) {
    const key =
      t.cashierUserId !== null
        ? `u:${t.cashierUserId}`
        : `n:${t.cashierName ?? 'Unknown'}`
    const current = cashierMap.get(key) ?? {
      cashierName: t.cashierName ?? 'Unknown',
      cashierUserId: t.cashierUserId,
      orderCount: 0,
      grossCents: 0,
      netCents: 0,
      refundedCents: 0,
    }
    current.orderCount += 1
    current.grossCents += t.grossCents
    current.netCents += t.netCents
    current.refundedCents += t.refundedCents
    cashierMap.set(key, current)
  }
  const cashierPerformance = Array.from(cashierMap.values()).sort(
    (a, b) => b.grossCents - a.grossCents,
  )

  // --- Transaction lookup for proportional refund allocation ---
  const txByKey = new Map<string, SalesReportRow>()
  for (const t of transactions) txByKey.set(`${t.source}:${t.id}`, t)

  // --- Top selling products (two batched line queries, no per-row refund query) ---
  const productMap = new Map<
    string | null,
    { productId: string | null; productName: string; quantitySold: number; grossCents: number; netCents: number }
  >()
  const posSaleIds = transactions.filter((t) => t.source === 'pos').map((t) => t.id)
  if (posSaleIds.length > 0) {
    const posLines = sqliteAdapter.query<{
      sale_id: number
      name: string
      product_id: string | null
      quantity: number
      line_total_cents: number
    }>(
      `SELECT sale_id, name, product_id, quantity, line_total_cents
         FROM pos_sale_lines
        WHERE sale_id IN (SELECT value FROM json_each(?))`,
      [JSON.stringify(posSaleIds)],
    )
    for (const line of posLines) {
      const key = line.product_id ?? null
      const current = productMap.get(key) ?? {
        productId: key,
        productName: line.name,
        quantitySold: 0,
        grossCents: 0,
        netCents: 0,
      }
      const sale = txByKey.get(`pos:${line.sale_id}`)
      const saleGross = sale?.grossCents ?? 0
      const saleRefunded = sale?.refundedCents ?? 0
      current.quantitySold += line.quantity
      current.grossCents += line.line_total_cents
      current.netCents +=
        saleGross > 0
          ? Math.round((line.line_total_cents * (saleGross - saleRefunded)) / saleGross)
          : line.line_total_cents
      productMap.set(key, current)
    }
  }

  const tableOrderIds = transactions.filter((t) => t.source === 'table').map((t) => t.id)
  if (tableOrderIds.length > 0) {
    const tableLines = sqliteAdapter.query<{
      order_id: number
      name: string
      product_id: number | null
      quantity: number
      unit_price_cents: number
    }>(
      `SELECT order_id, name, product_id, quantity, unit_price_cents
         FROM order_lines
        WHERE order_id IN (SELECT value FROM json_each(?))`,
      [JSON.stringify(tableOrderIds)],
    )
    for (const line of tableLines) {
      const key = line.product_id !== null ? String(line.product_id) : null
      const current = productMap.get(key) ?? {
        productId: key,
        productName: line.name,
        quantitySold: 0,
        grossCents: 0,
        netCents: 0,
      }
      const order = txByKey.get(`table:${line.order_id}`)
      const orderGross = order?.grossCents ?? 0
      const orderRefunded = order?.refundedCents ?? 0
      const lineGross = line.unit_price_cents * line.quantity
      current.quantitySold += line.quantity
      current.grossCents += lineGross
      current.netCents +=
        orderGross > 0
          ? Math.round((lineGross * (orderGross - orderRefunded)) / orderGross)
          : lineGross
      productMap.set(key, current)
    }
  }

  const topSellingProducts = Array.from(productMap.values())
    .sort((a, b) => b.quantitySold - a.quantitySold)
    .slice(0, 20)
    .map((p) => ({
      productId: p.productId,
      productName: p.productName,
      quantitySold: p.quantitySold,
      grossCents: p.grossCents,
      netCents: p.netCents,
    }))

  // --- Category performance ---
  const categoryMap = new Map<
    number | null,
    { categoryId: number | null; categoryName: string; quantitySold: number; grossCents: number; netCents: number }
  >()
  const numericProductIds = new Set<number>()
  for (const p of productMap.values()) {
    if (p.productId !== null) {
      const parsed = Number(p.productId)
      if (!Number.isNaN(parsed) && Number.isInteger(parsed)) {
        numericProductIds.add(parsed)
      }
    }
  }
  if (numericProductIds.size > 0) {
    const productCategoryRows = sqliteAdapter.query<{ id: number; category_id: number }>(
      `SELECT id, category_id FROM products WHERE id IN (SELECT value FROM json_each(?))`,
      [JSON.stringify([...numericProductIds])],
    )
    const productToCategory = new Map<number, number>()
    for (const row of productCategoryRows) {
      productToCategory.set(row.id, row.category_id)
    }
    const categoryIds = [...new Set(productToCategory.values())]
    const categoryNameRows =
      categoryIds.length > 0
        ? sqliteAdapter.query<{ id: number; name: string }>(
            `SELECT id, name FROM product_categories WHERE id IN (SELECT value FROM json_each(?))`,
            [JSON.stringify(categoryIds)],
          )
        : []
    const categoryNameById = new Map<number, string>()
    for (const row of categoryNameRows) {
      categoryNameById.set(row.id, row.name)
    }

    for (const p of productMap.values()) {
      if (p.productId === null) continue
      const parsed = Number(p.productId)
      if (Number.isNaN(parsed) || !Number.isInteger(parsed)) continue
      const categoryId = productToCategory.get(parsed)
      if (categoryId === undefined) continue
      const current = categoryMap.get(categoryId) ?? {
        categoryId,
        categoryName: categoryNameById.get(categoryId) ?? 'Unknown',
        quantitySold: 0,
        grossCents: 0,
        netCents: 0,
      }
      current.quantitySold += p.quantitySold
      current.grossCents += p.grossCents
      current.netCents += p.netCents
      categoryMap.set(categoryId, current)
    }
  }

  const categoryPerformance = Array.from(categoryMap.values())
    .sort((a, b) => b.grossCents - a.grossCents)
    .slice(0, 20)
    .map((c) => ({
      categoryId: c.categoryId,
      categoryName: c.categoryName,
      quantitySold: c.quantitySold,
      grossCents: c.grossCents,
      netCents: c.netCents,
    }))

  // --- Daily sales trend: one SQL UNION grouped by Colombo local date ---
  const posWhere = scopeWhere(actor, filter, 's', 's.created_at', explicitBranchId)
  const tableWhere = scopeWhere(
    actor,
    filter,
    'o',
    'COALESCE(o.completed_at, o.created_at)',
    explicitBranchId,
  )
  const posClause = posWhere.clause
    ? `WHERE ${posWhere.clause} AND s.payment_status IN ('paid', 'refunded')`
    : "WHERE s.payment_status IN ('paid', 'refunded')"
  const tableClause = `${tableWhere.clause ? `WHERE ${tableWhere.clause}` : 'WHERE 1 = 1'}
      AND o.status NOT IN ('cancelled', 'merged')
      AND o.payment_status IN ('paid', 'refunded')`
  const scopedUnion = `
    SELECT s.branch_id AS branch_id,
           s.created_at AS tx_time,
           s.total_cents AS gross_cents,
           COALESCE(r.refunded, 0) AS refunded_cents
      FROM pos_sales s
      LEFT JOIN (
        SELECT sale_id, SUM(amount_cents) AS refunded
          FROM refunds WHERE sale_id IS NOT NULL GROUP BY sale_id
      ) r ON r.sale_id = s.id
      ${posClause}
    UNION ALL
    SELECT o.branch_id AS branch_id,
           COALESCE(o.completed_at, o.created_at) AS tx_time,
           COALESCE(l.subtotal, 0) + o.service_charge_cents + o.tax_amount_cents - o.discount_amount_cents AS gross_cents,
           COALESCE(r.refunded, 0) AS refunded_cents
      FROM table_orders o
      LEFT JOIN (
        SELECT order_id, SUM(unit_price_cents * quantity) AS subtotal
          FROM order_lines GROUP BY order_id
      ) l ON l.order_id = o.id
      LEFT JOIN (
        SELECT order_id, SUM(amount_cents) AS refunded
          FROM refunds WHERE order_id IS NOT NULL GROUP BY order_id
      ) r ON r.order_id = o.id
      ${tableClause}`
  const unionParams = [...posWhere.params, ...tableWhere.params]

  const dailySalesTrend = sqliteAdapter
    .query<{ date: string; gross_cents: number; net_cents: number; order_count: number }>(
      `SELECT date(tx_time, '+5 hours', '+30 minutes') AS date,
              SUM(gross_cents) AS gross_cents,
              SUM(gross_cents - refunded_cents) AS net_cents,
              COUNT(*) AS order_count
         FROM (${scopedUnion}) t
        GROUP BY date(tx_time, '+5 hours', '+30 minutes')
        ORDER BY date ASC`,
      unionParams,
    )
    .filter((row) => !!row.date)
    .map((row) => ({
      date: row.date,
      grossCents: row.gross_cents,
      netCents: row.net_cents,
      orderCount: row.order_count,
    }))

  // --- Branch performance: one SQL UNION aggregated per branch, joined once ---
  const branchPerformance = sqliteAdapter
    .query<{
      branch_id: number
      branch_name: string | null
      branch_code: string | null
      order_count: number
      gross_cents: number
      net_cents: number
      refunded_cents: number
    }>(
      `SELECT t.branch_id AS branch_id,
              b.name AS branch_name,
              b.code AS branch_code,
              COUNT(*) AS order_count,
              SUM(t.gross_cents) AS gross_cents,
              SUM(t.gross_cents - t.refunded_cents) AS net_cents,
              SUM(t.refunded_cents) AS refunded_cents
         FROM (${scopedUnion}) t
         LEFT JOIN branches b ON b.id = t.branch_id
        GROUP BY t.branch_id, b.name, b.code
        ORDER BY gross_cents DESC`,
      unionParams,
    )
    .map((row) => ({
      branchId: row.branch_id ?? 0,
      branchName: row.branch_name ?? 'Unknown',
      branchCode: row.branch_code,
      orderCount: row.order_count,
      grossCents: row.gross_cents,
      netCents: row.net_cents,
      refundedCents: row.refunded_cents,
    }))

  const primaryBranchId =
    explicitBranchId ??
    (accessibleBranchIds === null ? null : accessibleBranchIds[0] ?? null)
  recordAudit({
    userId: actor.userId,
    branchId: primaryBranchId,
    action: 'reports.sales_viewed',
    module: 'reports',
    recordRef: `report:${filter.range}`,
    before: null,
    after: { filter, orderCount, netSalesCents },
  })

  return {
    summary,
    paymentMethodBreakdown,
    cashierPerformance,
    topSellingProducts,
    categoryPerformance,
    dailySalesTrend,
    branchPerformance,
    transactions: transactions.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  }
}

/** Sales summary only (lighter than full report). */
export function getSalesSummary(
  actor: ActorContext,
  filter: ReportDateFilter,
): SalesSummary {
  return getSalesReport(actor, filter).summary
}

/** Payment method breakdown only. */
export function getPaymentMethodBreakdown(
  actor: ActorContext,
  filter: ReportDateFilter,
): PaymentMethodBreakdown[] {
  return getSalesReport(actor, filter).paymentMethodBreakdown
}

/** Cashier performance only. */
export function getCashierPerformance(
  actor: ActorContext,
  filter: ReportDateFilter,
): CashierPerformance[] {
  return getSalesReport(actor, filter).cashierPerformance
}

/** Top selling products only. */
export function getTopSellingProducts(
  actor: ActorContext,
  filter: ReportDateFilter,
): TopSellingProduct[] {
  return getSalesReport(actor, filter).topSellingProducts
}

/** Category performance only. */
export function getCategoryPerformance(
  actor: ActorContext,
  filter: ReportDateFilter,
): CategoryPerformance[] {
  return getSalesReport(actor, filter).categoryPerformance
}

/** Daily sales trend only. */
export function getDailySalesTrend(
  actor: ActorContext,
  filter: ReportDateFilter,
): DailySalesTrend[] {
  return getSalesReport(actor, filter).dailySalesTrend
}

/** Branch performance only. */
export function getBranchPerformance(
  actor: ActorContext,
  filter: ReportDateFilter,
): BranchPerformance[] {
  return getSalesReport(actor, filter).branchPerformance
}
