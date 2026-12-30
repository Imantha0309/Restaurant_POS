import type {
  AuthIdentity,
  CashierPerformance,
  CategoryPerformance,
  DailySalesTrend,
  PaymentMethodBreakdown,
  SalesReport,
  SalesReportRow,
  SalesSummary,
  TopSellingProduct,
  BranchPerformance,
} from '../../types/electron-api'
import { parseUtcDate } from './format'

export type ReportRangeKey =
  | 'today'
  | 'yesterday'
  | 'last7d'
  | 'last30d'
  | 'thisWeek'
  | 'thisMonth'
  | 'previousMonth'
  | 'custom'
  | 'all'

export const REPORT_RANGE_OPTIONS: Array<{ value: ReportRangeKey; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last7d', label: 'Last 7 days' },
  { value: 'last30d', label: 'Last 30 days' },
  { value: 'thisWeek', label: 'This week' },
  { value: 'thisMonth', label: 'This month' },
  { value: 'previousMonth', label: 'Previous month' },
  { value: 'custom', label: 'Custom range' },
  { value: 'all', label: 'All time' },
]

export interface ReportDateBounds {
  startDate: string | null
  endDate: string | null
}

const COLOMBO_OFFSET_MS = (5 * 60 + 30) * 60 * 1000

/** Convert a timestamp into the Asia/Colombo calendar key YYYY-MM-DD. */
export function toColomboDateKey(value: string | Date): string {
  const date = typeof value === 'string' ? parseUtcDate(value) : value
  if (Number.isNaN(date.getTime())) return ''
  return new Date(date.getTime() + COLOMBO_OFFSET_MS).toISOString().slice(0, 10)
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000)
}

/** Mirror the backend Colombo-local date range rules. */
export function resolveReportBounds(
  range: ReportRangeKey,
  startDate?: string | null,
  endDate?: string | null,
): ReportDateBounds | null {
  if (range === 'all') return { startDate: null, endDate: null }
  const now = new Date()
  const colomboNow = new Date(now.getTime() + COLOMBO_OFFSET_MS)
  const localToday = colomboNow.toISOString().slice(0, 10)
  const pad = (value: number) => String(value).padStart(2, '0')

  switch (range) {
    case 'today':
      return { startDate: localToday, endDate: localToday }
    case 'yesterday': {
      const yesterday = addDays(colomboNow, -1).toISOString().slice(0, 10)
      return { startDate: yesterday, endDate: yesterday }
    }
    case 'last7d':
      return { startDate: addDays(colomboNow, -6).toISOString().slice(0, 10), endDate: localToday }
    case 'last30d':
      return { startDate: addDays(colomboNow, -29).toISOString().slice(0, 10), endDate: localToday }
    case 'thisWeek': {
      const dayOfWeek = colomboNow.getUTCDay()
      return { startDate: addDays(colomboNow, -dayOfWeek).toISOString().slice(0, 10), endDate: localToday }
    }
    case 'thisMonth':
      return {
        startDate: `${colomboNow.getUTCFullYear()}-${pad(colomboNow.getUTCMonth() + 1)}-01`,
        endDate: localToday,
      }
    case 'previousMonth': {
      const firstOfThisMonth = new Date(Date.UTC(colomboNow.getUTCFullYear(), colomboNow.getUTCMonth(), 1))
      const lastOfPrevMonth = new Date(firstOfThisMonth.getTime() - 1)
      const firstOfPrevMonth = new Date(
        Date.UTC(lastOfPrevMonth.getUTCFullYear(), lastOfPrevMonth.getUTCMonth(), 1),
      )
      return {
        startDate: firstOfPrevMonth.toISOString().slice(0, 10),
        endDate: lastOfPrevMonth.toISOString().slice(0, 10),
      }
    }
    case 'custom': {
      const start = (startDate ?? '').trim()
      const end = (endDate ?? '').trim()
      if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end)) return null
      if (start > end) return null
      return { startDate: start, endDate: end }
    }
  }
}

export function isWithinReportBounds(iso: string, bounds: ReportDateBounds): boolean {
  const key = toColomboDateKey(iso)
  if (!key) return false
  if (bounds.startDate !== null && key < bounds.startDate) return false
  if (bounds.endDate !== null && key > bounds.endDate) return false
  return true
}

export function buildReportFilter(
  range: ReportRangeKey,
  startDate: string | null,
  endDate: string | null,
  branchId: number | null,
): Record<string, unknown> {
  const filter: Record<string, unknown> = { range }
  if (range === 'custom') {
    filter.startDate = startDate
    filter.endDate = endDate
  }
  if (branchId !== null) filter.branchId = branchId
  return filter
}

export function summarizeTransactions(transactions: SalesReportRow[]): SalesSummary {
  let grossSalesCents = 0
  let discountsCents = 0
  let refundsCents = 0
  let taxCents = 0
  let serviceChargeCents = 0
  for (const row of transactions) {
    grossSalesCents += row.grossCents
    discountsCents += row.discountsCents
    refundsCents += row.refundedCents
    taxCents += row.taxCents
    serviceChargeCents += row.serviceChargeCents
  }
  const orderCount = transactions.length
  const netSalesCents = grossSalesCents - refundsCents
  return {
    grossSalesCents,
    discountsCents,
    netSalesCents,
    refundsCents,
    taxCents,
    serviceChargeCents,
    orderCount,
    averageOrderValueCents: orderCount > 0 ? Math.round(netSalesCents / orderCount) : 0,
  }
}

function groupPaymentMethods(transactions: SalesReportRow[]): PaymentMethodBreakdown[] {
  const buckets = new Map<string, PaymentMethodBreakdown>()
  for (const row of transactions) {
    const method = row.paymentMethod.trim() || 'other'
    const current = buckets.get(method) ?? {
      paymentMethod: method,
      orderCount: 0,
      grossCents: 0,
      netCents: 0,
      refundedCents: 0,
      payoutCents: 0,
    }
    current.orderCount += 1
    current.grossCents += row.grossCents
    current.refundedCents += row.refundedCents
    current.netCents += row.netCents
    current.payoutCents += row.refundedCents
    buckets.set(method, current)
  }
  return [...buckets.values()].sort((a, b) => b.netCents - a.netCents)
}

function groupCashiers(transactions: SalesReportRow[]): CashierPerformance[] {
  const buckets = new Map<string, CashierPerformance>()
  for (const row of transactions) {
    const key = `${row.cashierUserId ?? 'none'}:${row.cashierName ?? 'Unassigned'}`
    const current = buckets.get(key) ?? {
      cashierName: row.cashierName ?? 'Unassigned',
      cashierUserId: row.cashierUserId,
      orderCount: 0,
      grossCents: 0,
      netCents: 0,
      refundedCents: 0,
    }
    current.orderCount += 1
    current.grossCents += row.grossCents
    current.netCents += row.netCents
    current.refundedCents += row.refundedCents
    buckets.set(key, current)
  }
  return [...buckets.values()].sort((a, b) => b.netCents - a.netCents)
}

function groupDailyTrend(transactions: SalesReportRow[]): DailySalesTrend[] {
  const buckets = new Map<string, DailySalesTrend>()
  for (const row of transactions) {
    const date = toColomboDateKey(row.createdAt)
    if (!date) continue
    const current = buckets.get(date) ?? { date, grossCents: 0, netCents: 0, orderCount: 0 }
    current.grossCents += row.grossCents
    current.netCents += row.netCents
    current.orderCount += 1
    buckets.set(date, current)
  }
  return [...buckets.values()].sort((a, b) => a.date.localeCompare(b.date))
}

function groupBranches(transactions: SalesReportRow[]): BranchPerformance[] {
  const buckets = new Map<string, BranchPerformance>()
  for (const row of transactions) {
    const key = `${row.branchId ?? 'none'}:${row.branchName ?? 'Unassigned'}`
    const current = buckets.get(key) ?? {
      branchId: row.branchId ?? 0,
      branchName: row.branchName ?? 'Unassigned',
      branchCode: null,
      orderCount: 0,
      grossCents: 0,
      netCents: 0,
      refundedCents: 0,
    }
    current.orderCount += 1
    current.grossCents += row.grossCents
    current.netCents += row.netCents
    current.refundedCents += row.refundedCents
    buckets.set(key, current)
  }
  return [...buckets.values()].sort((a, b) => b.netCents - a.netCents)
}

/** Rebuild report aggregates from a filtered transaction subset. */
export function scopeReportTransactions(
  report: SalesReport,
  transactions: SalesReportRow[],
): SalesReport {
  return {
    summary: summarizeTransactions(transactions),
    paymentMethodBreakdown: groupPaymentMethods(transactions),
    cashierPerformance: groupCashiers(transactions),
    topSellingProducts: report.topSellingProducts,
    categoryPerformance: report.categoryPerformance,
    dailySalesTrend: groupDailyTrend(transactions),
    branchPerformance: groupBranches(transactions),
    transactions,
  }
}

/** Cashier-scoped views filter branch-wide report responses to own rows. */
export function isCashierScoped(identity: AuthIdentity | null, permissions: string[]): boolean {
  if (!identity) return false
  if (permissions.includes('reports.viewAll') || permissions.includes('reports.viewBranch')) return false
  return permissions.includes('reports.viewShift') || identity.roles.includes('cashier')
}

export interface ProductLineInput {
  name: string
  quantity: number
  grossCents: number
}

export function aggregateProductSales(
  lines: ProductLineInput[],
  categoryForName: (name: string) => { id: number | null; name: string },
): { topSellingProducts: TopSellingProduct[]; categoryPerformance: CategoryPerformance[] } {
  const productMap = new Map<string, TopSellingProduct>()
  const categoryMap = new Map<string, CategoryPerformance>()
  for (const line of lines) {
    if (!line.name.trim() || line.quantity <= 0) continue
    const product = productMap.get(line.name) ?? {
      productId: null,
      productName: line.name,
      quantitySold: 0,
      grossCents: 0,
      netCents: 0,
    }
    product.quantitySold += line.quantity
    product.grossCents += line.grossCents
    product.netCents += line.grossCents
    productMap.set(line.name, product)

    const category = categoryForName(line.name)
    const categoryKey = `${category.id ?? 'none'}:${category.name}`
    const categoryRow = categoryMap.get(categoryKey) ?? {
      categoryId: category.id,
      categoryName: category.name,
      quantitySold: 0,
      grossCents: 0,
      netCents: 0,
    }
    categoryRow.quantitySold += line.quantity
    categoryRow.grossCents += line.grossCents
    categoryRow.netCents += line.grossCents
    categoryMap.set(categoryKey, categoryRow)
  }
  return {
    topSellingProducts: [...productMap.values()].sort((a, b) => b.grossCents - a.grossCents).slice(0, 10),
    categoryPerformance: [...categoryMap.values()].sort((a, b) => b.grossCents - a.grossCents),
  }
}

export function formatReportRangeLabel(
  range: ReportRangeKey,
  startDate: string | null,
  endDate: string | null,
): string {
  if (range === 'custom' && startDate && endDate) {
    return `${startDate} to ${endDate}`
  }
  return REPORT_RANGE_OPTIONS.find((option) => option.value === range)?.label ?? range
}
