import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'

import type {
  AuthIdentity,
  PosSaleRecord,
  SalesReportRow,
} from '../../types/electron-api'
import type { TableOrderRecord } from '../tables/types'
import {
  Badge,
  BranchSelect,
  EmptyState,
  ErrorState,
  FinancePanel,
  KpiCard,
  LoadingState,
  PageHeader,
  Pagination,
} from '../finance/components/FinanceUi'
import { TransactionDetailModal } from '../finance/components/TransactionDetailModal'
import { formatCents, formatDateTime, formatRupees, humanizeKey } from '../finance/format'
import {
  REPORT_RANGE_OPTIONS,
  buildReportFilter,
  formatReportRangeLabel,
  isCashierScoped,
  resolveReportBounds,
  summarizeTransactions,
  type ReportRangeKey,
} from '../finance/reporting'
import { useBranchScope } from '../finance/useBranchScope'
import { useSalesReport } from '../finance/useSalesReport'
import { useSupportingTransactions } from '../finance/useSupportingTransactions'
import '../finance/finance.css'

interface SalesPageProps {
  token: string | null
  identity: AuthIdentity | null
}

const PAGE_SIZE = 10

type SourceFilter = 'all' | 'pos' | 'table'

export function SalesPage({ token, identity }: SalesPageProps) {
  const permissions = identity?.permissions ?? []
  const cashierScoped = isCashierScoped(identity, permissions)
  const branchScope = useBranchScope(token, identity)
  const [range, setRange] = useState<ReportRangeKey>('last30d')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [source, setSource] = useState<SourceFilter>('all')
  const [statusFilter, setStatusFilter] = useState('all')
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
  const support = useSupportingTransactions(token, permissions, Boolean(report))

  const scopedTransactions = useMemo(() => {
    if (!report) return []
    if (!cashierScoped || !identity) return report.transactions
    return report.transactions.filter((row) => row.cashierUserId === identity.userId)
  }, [report, cashierScoped, identity])

  const statusOptions = useMemo(() => {
    const set = new Set<string>()
    for (const row of scopedTransactions) if (row.paymentStatus) set.add(row.paymentStatus)
    return [...set].sort()
  }, [scopedTransactions])

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase()
    return scopedTransactions.filter((row) => {
      if (source !== 'all' && row.source !== source) return false
      if (statusFilter !== 'all' && row.paymentStatus !== statusFilter) return false
      if (!term) return true
      const haystack = [
        row.receiptNo,
        row.orderType,
        row.paymentMethod,
        row.paymentStatus,
        row.cashierName ?? '',
        row.branchName ?? '',
        row.source === 'pos' ? 'pos' : 'table order',
        String(row.id),
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(term)
    })
  }, [scopedTransactions, source, statusFilter, search])

  const totals = useMemo(() => summarizeTransactions(filteredRows), [filteredRows])
  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE))
  const pageKey = `${range}|${branchId ?? 'all'}|${source}|${statusFilter}|${search}|${customStart}|${customEnd}`
  const safePage = pageState.key === pageKey ? Math.min(pageState.page, pageCount) : 1
  const pagedRows = filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const rangeLabel = bounds
    ? formatReportRangeLabel(range, bounds.startDate, bounds.endDate)
    : 'Custom range'

  const posCount = filteredRows.filter((row) => row.source === 'pos').length
  const tableCount = filteredRows.filter((row) => row.source === 'table').length

  const paymentSummary = (row: SalesReportRow, sale?: PosSaleRecord, order?: TableOrderRecord) => {
    const payments = sale?.payments ?? order?.payments ?? []
    if (payments.length > 1) {
      return (
        <div className="fin-method-list">
          {payments.map((payment) => (
            <span key={payment.id}>
              <strong>{humanizeKey(payment.paymentMethod)}</strong> · {formatRupees(payment.amount)}
              {payment.paymentReference ? ` · ref ${payment.paymentReference}` : ''}
            </span>
          ))}
        </div>
      )
    }
    if (payments.length === 1) {
      const payment = payments[0]
      return (
        <div className="fin-method-list">
          <span>
            <strong>{humanizeKey(payment.paymentMethod)}</strong>
            {payment.paymentReference ? ` · ref ${payment.paymentReference}` : ''}
          </span>
        </div>
      )
    }
    return <span>{humanizeKey(row.paymentMethod)}</span>
  }

  return (
    <div className="fin-page sales-page">
      <PageHeader
        eyebrow="Finance"
        title="Sales & Transactions"
        subtitle="Completed POS sales and table orders with receipts, tenders, discounts, taxes and refunds."
      />

      <div className="fin-filters">
        <label className="fin-filter">
          <span>Date range</span>
          <select className="fin-select" value={range} onChange={(event) => setRange(event.target.value as ReportRangeKey)}>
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
              <input type="date" className="fin-input" value={customStart} onChange={(event) => setCustomStart(event.target.value)} />
            </label>
            <label className="fin-filter">
              <span>End date</span>
              <input type="date" className="fin-input" value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} />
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
                {branchScope.branches.find((branch) => branch.id === branchId)?.name ?? branchScope.fixedBranchId ?? 'Assigned branch'}
              </div>
            </div>
          )
        ) : null}
        <label className="fin-filter">
          <span>Status</span>
          <select className="fin-select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="all">All payment statuses</option>
            {statusOptions.map((status) => (
              <option key={status} value={status}>
                {humanizeKey(status)}
              </option>
            ))}
          </select>
        </label>
        <label className="fin-filter is-grow">
          <span>Search</span>
          <div className="fin-search">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              className="fin-input"
              placeholder="Receipt/order no, cashier, branch, method…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </label>
      </div>

      <div className="fin-tabs" role="tablist" aria-label="Transaction source">
        {([
          { value: 'all' as const, label: `All (${filteredRows.length})` },
          { value: 'pos' as const, label: `POS sales (${posCount})` },
          { value: 'table' as const, label: `Table orders (${tableCount})` },
        ]).map((tab) => (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={source === tab.value}
            className={`fin-tab${source === tab.value ? ' is-active' : ''}`}
            onClick={() => setSource(tab.value)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {customInvalid ? (
        <div className="fin-alert is-warning">Choose a valid start date and end date, with the start on or before the end.</div>
      ) : null}
      {branchScope.error ? <ErrorState message={branchScope.error} onRetry={branchScope.reload} /> : null}
      {loading && !report ? <LoadingState label="Loading sales…" /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}

      {report ? (
        <>
          <div className="fin-kpi-grid">
            <KpiCard label="Gross sales" value={formatCents(totals.grossSalesCents)} hint={`${totals.orderCount} transactions`} />
            <KpiCard label="Net sales" value={formatCents(totals.netSalesCents)} tone="success" hint="After refunds" />
            <KpiCard label="Discounts" value={formatCents(totals.discountsCents)} tone="warning" hint="Applied discounts" />
            <KpiCard label="Tax" value={formatCents(totals.taxCents)} hint="Tax collected" />
            <KpiCard label="Service charge" value={formatCents(totals.serviceChargeCents)} hint="Service charges" />
            <KpiCard label="Refunds" value={formatCents(totals.refundsCents)} tone={totals.refundsCents > 0 ? 'danger' : 'default'} hint="Refunded amount" />
            <KpiCard label="Average order value" value={formatCents(totals.averageOrderValueCents)} hint="Net per transaction" />
            <KpiCard label="Range" value={String(totals.orderCount)} hint={rangeLabel} />
          </div>

          {cashierScoped ? (
            <div className="fin-alert is-info">Cashier view: transactions are scoped to sales and table orders you processed.</div>
          ) : null}
          {support.posDenied || support.tablesDenied ? (
            <div className="fin-alert is-info">
              Some supporting sale or table details need POS or table permissions; breakdowns fall back to report row totals.
            </div>
          ) : null}

          <FinancePanel
            title="Transactions"
            subtitle={`${filteredRows.length} record${filteredRows.length === 1 ? '' : 's'} · ${rangeLabel} · click a row for details`}
          >
            {loading ? <LoadingState label="Refreshing…" /> : null}
            {filteredRows.length === 0 ? (
              <EmptyState title="No transactions" message="No POS sales or table orders match the current filters." />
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
                        <th>Payment breakdown</th>
                        <th className="is-num">Gross</th>
                        <th className="is-num">Discount</th>
                        <th className="is-num">Tax</th>
                        <th className="is-num">Refunded</th>
                        <th className="is-num">Net</th>
                        <th>Status</th>
                        <th>Date / time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedRows.map((row) => {
                        const sale = row.source === 'pos' ? support.posById.get(row.id) : undefined
                        const order = row.source === 'table' ? support.orderById.get(row.id) : undefined
                        return (
                          <tr key={`${row.source}-${row.id}`} className="is-clickable" onClick={() => setDetailRow(row)}>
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
                            <td>{paymentSummary(row, sale, order)}</td>
                            <td className="is-num">{formatCents(row.grossCents)}</td>
                            <td className="is-num">{formatCents(row.discountsCents)}</td>
                            <td className="is-num">{formatCents(row.taxCents)}</td>
                            <td className="is-num" style={row.refundedCents > 0 ? { color: 'var(--danger)' } : undefined}>
                              {row.refundedCents > 0 ? `-${formatCents(row.refundedCents)}` : formatCents(0)}
                            </td>
                            <td className="is-num is-strong">{formatCents(row.netCents)}</td>
                            <td>
                              <Badge
                                tone={
                                  row.paymentStatus === 'paid'
                                    ? 'success'
                                    : row.paymentStatus === 'refunded'
                                      ? 'warning'
                                      : row.paymentStatus === 'partial'
                                        ? 'info'
                                        : 'neutral'
                                }
                              >
                                {humanizeKey(row.paymentStatus)}
                              </Badge>
                            </td>
                            <td className="is-nowrap">{formatDateTime(row.createdAt)}</td>
                          </tr>
                        )
                      })}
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
