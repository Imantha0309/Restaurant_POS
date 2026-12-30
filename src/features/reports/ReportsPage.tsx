import { useEffect, useMemo, useState } from 'react'
import { FileDown, Search } from 'lucide-react'

import { getElectronApi, unwrap } from '../../services/ipc'
import type {
  AuthIdentity,
  CategoryPerformance,
  SalesReportRow,
  TopSellingProduct,
} from '../../types/electron-api'
import {
  Badge,
  BranchSelect,
  DailyBarChart,
  EmptyState,
  ErrorState,
  FinancePanel,
  KpiCard,
  LoadingState,
  PageHeader,
  Pagination,
} from '../finance/components/FinanceUi'
import { TransactionDetailModal } from '../finance/components/TransactionDetailModal'
import {
  formatCents,
  formatDateTime,
  formatTime,
  humanizeKey,
} from '../finance/format'
import {
  REPORT_RANGE_OPTIONS,
  aggregateProductSales,
  buildReportFilter,
  formatReportRangeLabel,
  isCashierScoped,
  resolveReportBounds,
  scopeReportTransactions,
  type ReportRangeKey,
} from '../finance/reporting'
import { useBranchScope } from '../finance/useBranchScope'
import { useSalesReport } from '../finance/useSalesReport'
import '../finance/finance.css'
import './reports.css'

interface ReportsPageProps {
  token: string | null
  identity: AuthIdentity | null
}

const PAGE_SIZE = 10

interface DerivedProducts {
  loading: boolean
  note: string | null
  topSellingProducts: TopSellingProduct[]
  categoryPerformance: CategoryPerformance[]
}

const EMPTY_DERIVED: DerivedProducts = {
  loading: false,
  note: null,
  topSellingProducts: [],
  categoryPerformance: [],
}

export function ReportsPage({ token, identity }: ReportsPageProps) {
  const permissions = useMemo(() => identity?.permissions ?? [], [identity])
  const cashierScoped = isCashierScoped(identity, permissions)
  const branchScope = useBranchScope(token, identity)
  const [range, setRange] = useState<ReportRangeKey>('today')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [search, setSearch] = useState('')
  const [pageState, setPageState] = useState<{ key: string; page: number }>({ key: '', page: 1 })
  const [detailRow, setDetailRow] = useState<SalesReportRow | null>(null)

  const bounds = useMemo(
    () => resolveReportBounds(range, customStart, customEnd),
    [range, customStart, customEnd],
  )
  const branchId = branchScope.financialBranchId
  const customInvalid = range === 'custom' && bounds === null

  const filter = useMemo(() => {
    if (!bounds) return null
    return buildReportFilter(range, bounds.startDate, bounds.endDate, branchId)
  }, [bounds, range, branchId])

  const { report, loading, error, reload } = useSalesReport(token, filter)
  const [derivedState, setDerivedState] = useState<{ key: string; data: DerivedProducts } | null>(null)

  const scopedTransactions = useMemo(() => {
    if (!report) return []
    if (!cashierScoped || !identity) return report.transactions
    return report.transactions.filter((row) => row.cashierUserId === identity.userId)
  }, [report, cashierScoped, identity])

  // Cashiers only see their own transactions; branch aggregates from the API
  // include other cashiers, so recompute from the own-row subset.
  const scopedReport = useMemo(() => {
    if (!report) return null
    if (!cashierScoped) return report
    return scopeReportTransactions(report, scopedTransactions)
  }, [report, cashierScoped, scopedTransactions])

  const ownRowKey = scopedTransactions.map((row) => `${row.source}:${row.id}`).join(',')
  const derivedKey = `${token ?? ''}|${identity?.userId ?? ''}|${filter ? JSON.stringify(filter) : ''}|${ownRowKey}`
  const shouldDerive =
    cashierScoped &&
    Boolean(token) &&
    Boolean(identity) &&
    Boolean(bounds) &&
    filter !== null &&
    scopedTransactions.length > 0
  const ownEmpty =
    cashierScoped && filter !== null && bounds !== null && scopedTransactions.length === 0

  // Derive product/category performance for cashier-scoped views from own rows.
  useEffect(() => {
    if (!shouldDerive || !token || !filter) return
    let cancelled = false
    const key = derivedKey
    const ownRows = scopedTransactions
    const api = getElectronApi()
    void (async () => {
      try {
        const ownSaleIds = new Set(ownRows.filter((row) => row.source === 'pos').map((row) => row.id))
        const ownOrderIds = new Set(ownRows.filter((row) => row.source === 'table').map((row) => row.id))
        const lines: Array<{ name: string; quantity: number; grossCents: number }> = []

        if (permissions.includes('pos.access')) {
          const sales = unwrap(await api.pos.listSales(token, 500))
          for (const sale of sales) {
            if (!ownSaleIds.has(sale.id)) continue
            for (const line of sale.lines) {
              lines.push({
                name: line.name,
                quantity: line.quantity,
                grossCents: Math.round(line.lineTotal * 100),
              })
            }
          }
        }
        if (permissions.includes('tables.view')) {
          const snapshot = unwrap(await api.tables.list(token))
          for (const order of snapshot.orders) {
            if (!ownOrderIds.has(order.id)) continue
            for (const line of order.lines) {
              if (line.kitchenStatus === 'cancelled') continue
              lines.push({
                name: line.name,
                quantity: line.quantity,
                grossCents: Math.round(line.unitPrice * line.quantity * 100),
              })
            }
          }
        }

        let categoryByName = new Map<string, { id: number | null; name: string }>()
        let note: string | null = null
        try {
          const menu = await api.menu.products(token)
          if (menu.ok) {
            categoryByName = new Map(
              menu.data.map((product) => [
                product.name.toLowerCase(),
                { id: product.categoryId ?? null, name: product.categoryLabel || 'Uncategorised' },
              ]),
            )
          } else {
            note = 'Menu metadata unavailable — categories derived as uncategorised.'
          }
        } catch {
          note = 'Menu metadata unavailable — categories derived as uncategorised.'
        }

        const aggregated = aggregateProductSales(lines, (name) => {
          return categoryByName.get(name.toLowerCase()) ?? { id: null, name: 'Uncategorised' }
        })
        if (!cancelled) {
          setDerivedState({
            key,
            data: {
              loading: false,
              note,
              topSellingProducts: aggregated.topSellingProducts,
              categoryPerformance: aggregated.categoryPerformance,
            },
          })
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setDerivedState({
            key,
            data: {
              loading: false,
              note: err instanceof Error ? err.message : 'Could not derive product performance.',
              topSellingProducts: [],
              categoryPerformance: [],
            },
          })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [shouldDerive, derivedKey, token, filter, scopedTransactions, permissions])

  const derived: DerivedProducts = useMemo(() => {
    if (!cashierScoped) return EMPTY_DERIVED
    if (!shouldDerive) {
      return ownEmpty ? { ...EMPTY_DERIVED, note: 'No own transactions in this range.' } : EMPTY_DERIVED
    }
    if (derivedState?.key === derivedKey) return derivedState.data
    return { ...EMPTY_DERIVED, loading: true }
  }, [cashierScoped, shouldDerive, ownEmpty, derivedState, derivedKey])

  const pageKey = `${range}|${branchId ?? 'all'}|${search}|${customStart}|${customEnd}`
  const summary = scopedReport?.summary
  const dailyTrend = scopedReport?.dailySalesTrend ?? []
  const payments = scopedReport?.paymentMethodBreakdown ?? []
  const cashiers = scopedReport?.cashierPerformance ?? []
  const branches = scopedReport?.branchPerformance ?? []
  const topProducts = cashierScoped ? derived.topSellingProducts : scopedReport?.topSellingProducts ?? []
  const categories = cashierScoped ? derived.categoryPerformance : scopedReport?.categoryPerformance ?? []

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return scopedTransactions
    return scopedTransactions.filter((row) => {
      const haystack = [
        row.receiptNo,
        row.orderType,
        row.paymentMethod,
        row.paymentStatus,
        row.cashierName ?? '',
        row.branchName ?? '',
        row.source,
        String(row.id),
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(term)
    })
  }, [scopedTransactions, search])

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE))
  const safePage = pageState.key === pageKey ? Math.min(pageState.page, pageCount) : 1
  const pagedRows = filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const rangeLabel = bounds
    ? formatReportRangeLabel(range, bounds.startDate, bounds.endDate)
    : 'Custom range'

  const exportCsv = () => {
    const header = [
      'Source',
      'Receipt/Order',
      'Type',
      'Payment Method',
      'Status',
      'Cashier',
      'Branch',
      'Gross (LKR)',
      'Discounts (LKR)',
      'Tax (LKR)',
      'Service (LKR)',
      'Refunded (LKR)',
      'Net (LKR)',
      'Created At',
    ]
    const body = filteredRows.map((row) => [
      row.source,
      row.receiptNo,
      row.orderType,
      row.paymentMethod,
      row.paymentStatus,
      row.cashierName ?? '',
      row.branchName ?? '',
      (row.grossCents / 100).toFixed(2),
      (row.discountsCents / 100).toFixed(2),
      (row.taxCents / 100).toFixed(2),
      (row.serviceChargeCents / 100).toFixed(2),
      (row.refundedCents / 100).toFixed(2),
      (row.netCents / 100).toFixed(2),
      row.createdAt,
    ])
    const csv = [header, ...body]
      .map((cells) => cells.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
      .join('\r\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `sales-report-${range}.csv`
    link.click()
    URL.revokeObjectURL(url)
  }

  const isOwnerView = !cashierScoped

  return (
    <div className="fin-page reports-page">
      <PageHeader
        eyebrow="Reports & Analytics"
        title="Sales Report"
        subtitle="Live financial performance from completed POS sales, table orders, refunds and cash shifts."
        actions={
          <button
            type="button"
            className="fin-btn"
            onClick={exportCsv}
            disabled={filteredRows.length === 0}
          >
            <FileDown size={15} aria-hidden="true" />
            Export CSV
          </button>
        }
      />

      <div className="fin-filters">
        <label className="fin-filter">
          <span>Date range</span>
          <select
            className="fin-select"
            value={range}
            onChange={(event) => setRange(event.target.value as ReportRangeKey)}
          >
            {REPORT_RANGE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        {range === 'custom' ? (
          <>
            <label className="fin-filter">
              <span>Start date</span>
              <input
                type="date"
                className="fin-input"
                value={customStart}
                max={customEnd || undefined}
                onChange={(event) => setCustomStart(event.target.value)}
              />
            </label>
            <label className="fin-filter">
              <span>End date</span>
              <input
                type="date"
                className="fin-input"
                value={customEnd}
                min={customStart || undefined}
                onChange={(event) => setCustomEnd(event.target.value)}
              />
            </label>
          </>
        ) : null}

        {branchScope.branches.length > 0 ? (
          branchScope.isGlobal ? (
            <BranchSelect
              branches={branchScope.branches}
              value={branchId}
              onChange={branchScope.setSelectedBranchId}
              allowAll
              label="Branch"
            />
          ) : (
            <div className="fin-filter">
              <span>Branch</span>
              <div className="fin-select is-static">
                {branchScope.branches.find((branch) => branch.id === branchId)?.name ??
                  branchScope.fixedBranchId ??
                  'Assigned branch'}
              </div>
            </div>
          )
        ) : null}
      </div>

      {customInvalid ? (
        <div className="fin-alert is-warning">
          Choose a valid start date and end date. The start date must be on or before the end date.
        </div>
      ) : null}

      {branchScope.error ? <ErrorState message={branchScope.error} onRetry={branchScope.reload} /> : null}

      {loading && !scopedReport ? <LoadingState label="Loading sales report…" /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}

      {scopedReport && summary ? (
        <>
          <div className="fin-kpi-grid">
            <KpiCard label="Gross sales" value={formatCents(summary.grossSalesCents)} hint={`${summary.orderCount} transactions`} />
            <KpiCard label="Net sales" value={formatCents(summary.netSalesCents)} tone="success" hint="Gross minus refunds" />
            <KpiCard label="Refunds" value={formatCents(summary.refundsCents)} tone={summary.refundsCents > 0 ? 'danger' : 'default'} hint="Approved refund payouts" />
            <KpiCard label="Discounts" value={formatCents(summary.discountsCents)} tone="warning" hint="Applied on bills" />
            <KpiCard label="Tax collected" value={formatCents(summary.taxCents)} hint="Government tax" />
            <KpiCard label="Service charge" value={formatCents(summary.serviceChargeCents)} hint="Service charges" />
            <KpiCard label="Transactions" value={summary.orderCount.toLocaleString()} hint={rangeLabel} />
            <KpiCard label="Average order value" value={formatCents(summary.averageOrderValueCents)} hint="Net per transaction" />
          </div>

          {cashierScoped ? (
            <div className="fin-alert is-info">
              Cashier view: totals, payment breakdown and daily trend are scoped to your own transactions.
              {derived.loading ? ' Loading your product lines…' : ''}
              {derived.note ? ` ${derived.note}` : ''}
            </div>
          ) : null}

          <FinancePanel
            title="Daily sales trend"
            subtitle={`${rangeLabel} · ${isOwnerView && branchId === null ? 'All branches' : 'Selected branch'}`}
          >
            {dailyTrend.length === 0 ? (
              <EmptyState title="No daily data" message="No completed sales in this range." />
            ) : (
              <DailyBarChart data={dailyTrend} />
            )}
          </FinancePanel>

          <div className="fin-grid">
            <FinancePanel title="Payment method breakdown" subtitle="Gross, net and refunds per method">
              {payments.length === 0 ? (
                <EmptyState title="No payments" message="No payments recorded in range." />
              ) : (
                <div className="fin-table-wrap">
                  <table className="fin-table">
                    <thead>
                      <tr>
                        <th>Method</th>
                        <th className="is-num">Orders</th>
                        <th className="is-num">Gross</th>
                        <th className="is-num">Refunded</th>
                        <th className="is-num">Net</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payments.map((method) => (
                        <tr key={method.paymentMethod}>
                          <td className="is-strong">{humanizeKey(method.paymentMethod)}</td>
                          <td className="is-num">{method.orderCount}</td>
                          <td className="is-num">{formatCents(method.grossCents)}</td>
                          <td className="is-num">{formatCents(method.refundedCents)}</td>
                          <td className="is-num is-strong">{formatCents(method.netCents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </FinancePanel>

            <FinancePanel title="Top selling products" subtitle="By gross revenue">
              {topProducts.length === 0 ? (
                <EmptyState title="No product data" message="Product line data is not available for this selection." />
              ) : (
                <div className="fin-table-wrap">
                  <table className="fin-table">
                    <thead>
                      <tr>
                        <th>Product</th>
                        <th className="is-num">Qty</th>
                        <th className="is-num">Gross</th>
                        <th className="is-num">Net</th>
                      </tr>
                    </thead>
                    <tbody>
                      {topProducts.slice(0, 8).map((product) => (
                        <tr key={`${product.productId ?? product.productName}`}>
                          <td className="is-strong">{product.productName}</td>
                          <td className="is-num">{product.quantitySold}</td>
                          <td className="is-num">{formatCents(product.grossCents)}</td>
                          <td className="is-num">{formatCents(product.netCents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </FinancePanel>

            <FinancePanel title="Category performance" subtitle="Sales by menu category">
              {categories.length === 0 ? (
                <EmptyState title="No category data" message="Category data is not available for this selection." />
              ) : (
                <div className="fin-table-wrap">
                  <table className="fin-table">
                    <thead>
                      <tr>
                        <th>Category</th>
                        <th className="is-num">Qty</th>
                        <th className="is-num">Gross</th>
                        <th className="is-num">Net</th>
                      </tr>
                    </thead>
                    <tbody>
                      {categories.map((category) => (
                        <tr key={`${category.categoryId ?? category.categoryName}`}>
                          <td className="is-strong">{category.categoryName}</td>
                          <td className="is-num">{category.quantitySold}</td>
                          <td className="is-num">{formatCents(category.grossCents)}</td>
                          <td className="is-num">{formatCents(category.netCents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </FinancePanel>

            <FinancePanel title="Cashier performance" subtitle="Completed sales by cashier">
              {cashiers.length === 0 ? (
                <EmptyState title="No cashier data" message="No completed sales by cashier in range." />
              ) : (
                <div className="fin-table-wrap">
                  <table className="fin-table">
                    <thead>
                      <tr>
                        <th>Cashier</th>
                        <th className="is-num">Orders</th>
                        <th className="is-num">Gross</th>
                        <th className="is-num">Refunded</th>
                        <th className="is-num">Net</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cashiers.map((cashier) => (
                        <tr key={`${cashier.cashierUserId ?? 'none'}-${cashier.cashierName}`}>
                          <td className="is-strong">{cashier.cashierName}</td>
                          <td className="is-num">{cashier.orderCount}</td>
                          <td className="is-num">{formatCents(cashier.grossCents)}</td>
                          <td className="is-num">{formatCents(cashier.refundedCents)}</td>
                          <td className="is-num is-strong">{formatCents(cashier.netCents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </FinancePanel>

            {isOwnerView ? (
              <FinancePanel className="is-wide" title="Branch performance" subtitle="Sales by branch">
                {branches.length === 0 ? (
                  <EmptyState title="No branch data" message="No branch sales in range." />
                ) : (
                  <div className="fin-table-wrap">
                    <table className="fin-table">
                      <thead>
                        <tr>
                          <th>Branch</th>
                          <th className="is-num">Orders</th>
                          <th className="is-num">Gross</th>
                          <th className="is-num">Refunded</th>
                          <th className="is-num">Net</th>
                        </tr>
                      </thead>
                      <tbody>
                        {branches.map((branch) => (
                          <tr key={branch.branchId}>
                            <td className="is-strong">
                              {branch.branchName}
                              {branch.branchCode ? <span className="fin-subtle">{branch.branchCode}</span> : null}
                            </td>
                            <td className="is-num">{branch.orderCount}</td>
                            <td className="is-num">{formatCents(branch.grossCents)}</td>
                            <td className="is-num">{formatCents(branch.refundedCents)}</td>
                            <td className="is-num is-strong">{formatCents(branch.netCents)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </FinancePanel>
            ) : null}
          </div>

          <FinancePanel
            title="Transactions"
            subtitle={`${filteredRows.length} matching transaction${filteredRows.length === 1 ? '' : 's'} · click a row for details`}
            className="is-flush-body"
            actions={
              <div className="fin-toolbar">
                <div className="fin-filter is-grow">
                  <span>Search</span>
                  <div className="fin-search">
                    <Search size={14} aria-hidden="true" />
                    <input
                      type="search"
                      className="fin-input"
                      placeholder="Receipt, cashier, method, status…"
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                    />
                  </div>
                </div>
              </div>
            }
          >
            {filteredRows.length === 0 ? (
              <EmptyState title="No transactions" message="No transactions match the current filters." />
            ) : (
              <>
                <div className="fin-table-wrap">
                  <table className="fin-table">
                    <thead>
                      <tr>
                        <th>Receipt / Order</th>
                        <th>Source</th>
                        <th>Branch</th>
                        <th>Cashier</th>
                        <th>Payment</th>
                        <th>Status</th>
                        <th className="is-num">Gross</th>
                        <th className="is-num">Net</th>
                        <th>Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedRows.map((row) => (
                        <tr
                          key={`${row.source}-${row.id}`}
                          className="is-clickable"
                          onClick={() => setDetailRow(row)}
                        >
                          <td className="is-strong is-nowrap">
                            {row.receiptNo}
                            <span className="fin-subtle">{humanizeKey(row.orderType)}</span>
                          </td>
                          <td>
                            <Badge tone={row.source === 'pos' ? 'primary' : 'info'}>
                              {row.source === 'pos' ? 'POS' : 'Table'}
                            </Badge>
                          </td>
                          <td>{row.branchName ?? '—'}</td>
                          <td>{row.cashierName ?? 'Unassigned'}</td>
                          <td>{humanizeKey(row.paymentMethod)}</td>
                          <td>
                            <Badge
                              tone={
                                row.paymentStatus === 'paid'
                                  ? 'success'
                                  : row.paymentStatus === 'refunded'
                                    ? 'warning'
                                    : 'neutral'
                              }
                            >
                              {humanizeKey(row.paymentStatus)}
                            </Badge>
                          </td>
                          <td className="is-num">{formatCents(row.grossCents)}</td>
                          <td className="is-num is-strong">{formatCents(row.netCents)}</td>
                          <td className="is-nowrap">
                            {formatTime(row.createdAt)}
                            <span className="fin-subtle">{formatDateTime(row.createdAt).split(',')[0]}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  page={safePage}
                  pageCount={pageCount}
                  total={filteredRows.length}
                  onPageChange={(next) => setPageState({ key: pageKey, page: next })}
                  label="transactions"
                />
              </>
            )}
          </FinancePanel>
        </>
      ) : null}

      {detailRow ? (
        <TransactionDetailModal
          token={token}
          row={detailRow}
          permissions={permissions}
          onClose={() => setDetailRow(null)}
        />
      ) : null}
    </div>
  )
}
