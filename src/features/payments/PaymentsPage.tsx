import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'

import type {
  AuthIdentity,
  PosSaleRecord,
  RefundRecord,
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

interface PaymentsPageProps {
  token: string | null
  identity: AuthIdentity | null
}

const PAGE_SIZE = 10

interface PaymentEntry {
  id: number | string
  method: string
  amount: number
  reference: string | null
}

function paymentEntriesFor(
  row: SalesReportRow,
  sale: PosSaleRecord | undefined,
  order: TableOrderRecord | undefined,
): PaymentEntry[] {
  const source = sale?.payments ?? order?.payments ?? []
  if (source.length > 0) {
    return source.map((payment) => ({
      id: payment.id,
      method: payment.paymentMethod,
      amount: payment.amount,
      reference: payment.paymentReference,
    }))
  }
  const rowPayments: PaymentEntry[] = []
  if (row.paymentMethod && row.paymentMethod !== 'split') {
    rowPayments.push({ id: 'row', method: row.paymentMethod, amount: row.grossCents / 100, reference: null })
  }
  return rowPayments
}

function refundsFor(
  row: SalesReportRow,
  refundsBySale: Map<number, RefundRecord[]>,
  refundsByOrder: Map<number, RefundRecord[]>,
): RefundRecord[] {
  return row.source === 'pos'
    ? refundsBySale.get(row.id) ?? []
    : refundsByOrder.get(row.id) ?? []
}

export function PaymentsPage({ token, identity }: PaymentsPageProps) {
  const permissions = identity?.permissions ?? []
  const cashierScoped = isCashierScoped(identity, permissions)
  const branchScope = useBranchScope(token, identity)
  const [range, setRange] = useState<ReportRangeKey>('last30d')
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [methodFilter, setMethodFilter] = useState('all')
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

  const methodOptions = useMemo(() => {
    const set = new Set<string>()
    for (const row of scopedTransactions) {
      if (row.paymentMethod) set.add(row.paymentMethod)
      const sale = row.source === 'pos' ? support.posById.get(row.id) : undefined
      const order = row.source === 'table' ? support.orderById.get(row.id) : undefined
      for (const payment of sale?.payments ?? order?.payments ?? []) set.add(payment.paymentMethod)
    }
    return [...set].sort()
  }, [scopedTransactions, support.posById, support.orderById])

  const statusOptions = useMemo(() => {
    const set = new Set<string>()
    for (const row of scopedTransactions) if (row.paymentStatus) set.add(row.paymentStatus)
    return [...set].sort()
  }, [scopedTransactions])

  const filteredRows = useMemo(() => {
    const term = search.trim().toLowerCase()
    return scopedTransactions.filter((row) => {
      if (statusFilter !== 'all' && row.paymentStatus !== statusFilter) return false
      if (methodFilter !== 'all') {
        const sale = row.source === 'pos' ? support.posById.get(row.id) : undefined
        const order = row.source === 'table' ? support.orderById.get(row.id) : undefined
        const entries = paymentEntriesFor(row, sale, order)
        const matches =
          row.paymentMethod === methodFilter || entries.some((entry) => entry.method === methodFilter)
        if (!matches) return false
      }
      if (!term) return true
      const metadata = [
        row.receiptNo,
        row.orderType,
        row.paymentMethod,
        row.paymentStatus,
        row.cashierName ?? '',
        row.branchName ?? '',
        row.source,
        ...refundsFor(row, support.refundsBySale, support.refundsByOrder).map((refund) => refund.reason),
      ]
        .join(' ')
        .toLowerCase()
      return metadata.includes(term)
    })
  }, [
    scopedTransactions,
    statusFilter,
    methodFilter,
    search,
    support.posById,
    support.orderById,
    support.refundsBySale,
    support.refundsByOrder,
  ])

  const totals = useMemo(() => summarizeTransactions(filteredRows), [filteredRows])

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE))
  const pageKey = `${range}|${branchId ?? 'all'}|${methodFilter}|${statusFilter}|${search}|${customStart}|${customEnd}`
  const safePage = pageState.key === pageKey ? Math.min(pageState.page, pageCount) : 1
  const pagedRows = filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const rangeLabel = bounds
    ? formatReportRangeLabel(range, bounds.startDate, bounds.endDate)
    : 'Custom range'

  return (
    <div className="fin-page payments-page">
      <PageHeader
        eyebrow="Finance"
        title="Payments"
        subtitle="Payment methods, references, split tenders and refunds across POS sales and table orders."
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
          <span>Method</span>
          <select className="fin-select" value={methodFilter} onChange={(event) => setMethodFilter(event.target.value)}>
            <option value="all">All methods</option>
            {methodOptions.map((method) => (
              <option key={method} value={method}>
                {humanizeKey(method)}
              </option>
            ))}
          </select>
        </label>
        <label className="fin-filter">
          <span>Status</span>
          <select className="fin-select" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="all">All statuses</option>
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
              placeholder="Receipt, cashier, reference, refund reason…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </label>
      </div>

      {customInvalid ? (
        <div className="fin-alert is-warning">Choose a valid start date and end date, with the start on or before the end.</div>
      ) : null}
      {branchScope.error ? <ErrorState message={branchScope.error} onRetry={branchScope.reload} /> : null}
      {loading && !report ? <LoadingState label="Loading payments…" /> : null}
      {error ? <ErrorState message={error} onRetry={reload} /> : null}

      {report ? (
        <>
          <div className="fin-kpi-grid">
            <KpiCard label="Payments collected" value={formatCents(totals.grossSalesCents)} hint={`${totals.orderCount} transactions`} />
            <KpiCard label="Refunds" value={formatCents(totals.refundsCents)} tone={totals.refundsCents > 0 ? 'danger' : 'default'} hint="Against filtered payments" />
            <KpiCard label="Net collected" value={formatCents(totals.netSalesCents)} tone="success" hint={rangeLabel} />
            <KpiCard label="Cash refunds" value={formatCents(support.refunds.filter((r) => (r.refundPaymentMethod ?? r.paymentMethod) === 'cash').reduce((sum, r) => sum + Math.round(r.amount * 100), 0))} tone="warning" hint={support.refundsDenied ? 'Refund list not permitted' : `${support.refunds.length} refund records loaded`} />
          </div>

          {cashierScoped ? (
            <div className="fin-alert is-info">Cashier view: payments are scoped to transactions you processed.</div>
          ) : null}
          {support.refundsDenied ? (
            <div className="fin-alert is-info">
              Refund records need the refunds.issue permission. Refunded totals on rows still come from the sales report.
            </div>
          ) : null}

          <FinancePanel
            title="Payment transactions"
            subtitle={`${filteredRows.length} transaction${filteredRows.length === 1 ? '' : 's'} · ${rangeLabel}`}
          >
            {loading ? <LoadingState label="Refreshing…" /> : null}
            {filteredRows.length === 0 ? (
              <EmptyState title="No payments" message="No payments match the current filters." />
            ) : (
              <>
                <div className="fin-table-wrap">
                  <table className="fin-table">
                    <thead>
                      <tr>
                        <th>Transaction</th>
                        <th>Branch</th>
                        <th>Cashier</th>
                        <th>Payment method &amp; reference</th>
                        <th className="is-num">Amount</th>
                        <th className="is-num">Refunded</th>
                        <th>Status</th>
                        <th>Date / time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedRows.map((row) => {
                        const sale = row.source === 'pos' ? support.posById.get(row.id) : undefined
                        const order = row.source === 'table' ? support.orderById.get(row.id) : undefined
                        const entries = paymentEntriesFor(row, sale, order)
                        const refunds = refundsFor(row, support.refundsBySale, support.refundsByOrder)
                        const isSplit = entries.length > 1 || row.paymentMethod === 'split'
                        return (
                          <tr key={`${row.source}-${row.id}`} className="is-clickable" onClick={() => setDetailRow(row)}>
                            <td className="is-strong is-nowrap">
                              {row.receiptNo}
                              <span className="fin-subtle">
                                {row.source === 'pos' ? 'POS' : 'Table'} · {humanizeKey(row.orderType)}
                              </span>
                            </td>
                            <td>{row.branchName ?? '—'}</td>
                            <td>{row.cashierName ?? 'Unassigned'}</td>
                            <td>
                              {entries.length > 0 ? (
                                <div className="fin-method-list">
                                  {entries.map((entry) => (
                                    <span key={entry.id}>
                                      <strong>{humanizeKey(entry.method)}</strong>
                                      {entry.reference ? ` · ref ${entry.reference}` : ''}
                                      {isSplit ? ` · ${formatRupees(entry.amount)}` : ''}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span>{humanizeKey(row.paymentMethod)}</span>
                              )}
                              {isSplit ? (
                                <span className="fin-badge-stack" style={{ marginTop: 4 }}>
                                  <Badge tone="primary">Split payment</Badge>
                                </span>
                              ) : null}
                              {refunds.length > 0 ? (
                                <span className="fin-subtle">
                                  {refunds.length} refund{refunds.length === 1 ? '' : 's'}: {refunds.map((r) => r.reason).join('; ')}
                                </span>
                              ) : null}
                            </td>
                            <td className="is-num is-strong">{formatCents(row.grossCents)}</td>
                            <td className="is-num">
                              {row.refundedCents > 0 ? (
                                <span style={{ color: 'var(--danger)' }}>-{formatCents(row.refundedCents)}</span>
                              ) : (
                                formatCents(0)
                              )}
                            </td>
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
                  label="payments"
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
