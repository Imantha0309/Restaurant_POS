import type { DbPool } from '../db.js'
import type { ReportPeriod } from './periods.js'

export interface ReportData {
  period: ReportPeriod
  branchId: string
  branchName: string
  generatedAt: Date
  salesCount: number
  subtotalCents: number
  serviceChargeCents: number
  taxCents: number
  discountCents: number
  totalCents: number
  payments: Array<{ method: string; sales: number; totalCents: number }>
  topItems: Array<{ name: string; quantity: number; totalCents: number }>
}

function cents(value: unknown): number {
  const n = Number(value ?? 0)
  return Number.isFinite(n) ? Math.round(n) : 0
}

async function branchName(pool: DbPool, branchId: string): Promise<string> {
  if (!branchId) return 'All branches'
  const result = await pool.query<{ name: string; code: string }>(
    'SELECT name, code FROM branches WHERE id = $1 LIMIT 1',
    [branchId],
  )
  const row = result.rows[0]
  return row ? `${row.name} (${row.code})` : branchId
}

/** Builds a report from synced Postgres sales data. Works even when no POS terminal is online. */
export async function buildReportData(
  pool: DbPool,
  period: ReportPeriod,
  branchId: string,
  now = new Date(),
): Promise<ReportData> {
  const branchFilter = branchId || null
  const totalsResult = await pool.query<{
    sales_count: number
    subtotal_cents: string
    service_charge_cents: string
    tax_cents: string
    discount_cents: string
    total_cents: string
  }>(
    `SELECT COUNT(*)::int AS sales_count,
            COALESCE(SUM(subtotal_cents), 0)::bigint AS subtotal_cents,
            COALESCE(SUM(service_charge_cents), 0)::bigint AS service_charge_cents,
            COALESCE(SUM(tax_amount_cents), 0)::bigint AS tax_cents,
            COALESCE(SUM(discount_amount_cents), 0)::bigint AS discount_cents,
            COALESCE(SUM(total_cents), 0)::bigint AS total_cents
       FROM pos_sales
      WHERE created_at >= $1::timestamptz
        AND created_at < $2::timestamptz
        AND ($3::text IS NULL OR branch_id = $3)`,
    [period.from.toISOString(), period.to.toISOString(), branchFilter],
  )
  const totals = totalsResult.rows[0]

  const paymentsResult = await pool.query<{ payment_method: string; sales: number; total_cents: string }>(
    `SELECT COALESCE(payment_method, 'unknown') AS payment_method,
            COUNT(*)::int AS sales,
            COALESCE(SUM(total_cents), 0)::bigint AS total_cents
       FROM pos_sales
      WHERE created_at >= $1::timestamptz
        AND created_at < $2::timestamptz
        AND ($3::text IS NULL OR branch_id = $3)
      GROUP BY payment_method
      ORDER BY total_cents DESC`,
    [period.from.toISOString(), period.to.toISOString(), branchFilter],
  )

  const itemsResult = await pool.query<{ name: string; quantity: string; total_cents: string }>(
    `SELECT COALESCE(l.name, 'Item') AS name,
            COALESCE(SUM(l.quantity), 0)::bigint AS quantity,
            COALESCE(SUM(l.line_total_cents), 0)::bigint AS total_cents
       FROM pos_sale_lines l
       JOIN pos_sales s ON s.uid = l.sale_uid
      WHERE s.created_at >= $1::timestamptz
        AND s.created_at < $2::timestamptz
        AND ($3::text IS NULL OR s.branch_id = $3)
      GROUP BY COALESCE(l.name, 'Item')
      ORDER BY total_cents DESC
      LIMIT 10`,
    [period.from.toISOString(), period.to.toISOString(), branchFilter],
  )

  return {
    period,
    branchId,
    branchName: await branchName(pool, branchId),
    generatedAt: now,
    salesCount: Number(totals?.sales_count ?? 0),
    subtotalCents: cents(totals?.subtotal_cents),
    serviceChargeCents: cents(totals?.service_charge_cents),
    taxCents: cents(totals?.tax_cents),
    discountCents: cents(totals?.discount_cents),
    totalCents: cents(totals?.total_cents),
    payments: paymentsResult.rows.map((row) => ({
      method: row.payment_method,
      sales: Number(row.sales),
      totalCents: cents(row.total_cents),
    })),
    topItems: itemsResult.rows.map((row) => ({
      name: row.name,
      quantity: Number(row.quantity),
      totalCents: cents(row.total_cents),
    })),
  }
}
