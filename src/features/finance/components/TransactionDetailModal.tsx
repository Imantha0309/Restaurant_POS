import { useEffect, useState } from 'react'

import { getElectronApi, unwrap } from '../../../services/ipc'
import type {
  PosSaleRecord,
  RefundRecord,
  SalesReportRow,
} from '../../../types/electron-api'
import type { TableOrderRecord } from '../../tables/types'
import { formatCents, formatDateTime, formatRupees, humanizeKey } from '../format'
import { Badge, ErrorState, LoadingState, Modal } from './FinanceUi'

interface TransactionDetailModalProps {
  token: string | null
  row: SalesReportRow
  permissions: string[]
  onClose: () => void
}

interface DetailState {
  loading: boolean
  error: string | null
  sale: PosSaleRecord | null
  order: TableOrderRecord | null
  refunds: RefundRecord[]
  refundsDenied: boolean
}

export function TransactionDetailModal({ token, row, permissions, onClose }: TransactionDetailModalProps) {
  const canListRefunds = permissions.includes('refunds.issue')
  const canLoadTables = permissions.includes('tables.view')
  const [state, setState] = useState<DetailState>({
    loading: true,
    error: null,
    sale: null,
    order: null,
    refunds: [],
    refundsDenied: false,
  })

  useEffect(() => {
    let cancelled = false
    async function load() {
      if (!token) {
        setState({ loading: false, error: 'Not signed in.', sale: null, order: null, refunds: [], refundsDenied: false })
        return
      }
      setState((prev) => ({ ...prev, loading: true, error: null }))
      const api = getElectronApi()
      try {
        let sale: PosSaleRecord | null = null
        let order: TableOrderRecord | null = null
        if (row.source === 'pos') {
          sale = unwrap(await api.pos.getSale(token, row.id))
        } else if (canLoadTables) {
          const snapshot = unwrap(await api.tables.list(token))
          order = snapshot.orders.find((entry) => entry.id === row.id) ?? null
        }
        let refunds: RefundRecord[] = []
        let refundsDenied = false
        if (canListRefunds) {
          try {
            refunds = unwrap(
              await api.refunds.list(
                token,
                row.source === 'pos' ? { saleId: row.id } : { orderId: row.id },
              ),
            )
          } catch {
            refundsDenied = true
          }
        } else {
          refundsDenied = true
        }
        if (cancelled) return
        setState({ loading: false, error: null, sale, order, refunds, refundsDenied })
      } catch (err: unknown) {
        if (cancelled) return
        setState({
          loading: false,
          error: err instanceof Error ? err.message : 'Could not load transaction details.',
          sale: null,
          order: null,
          refunds: [],
          refundsDenied: !canListRefunds,
        })
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [token, row, canListRefunds, canLoadTables])

  const payments = state.sale?.payments ?? state.order?.payments ?? []
  const lines = state.sale
    ? state.sale.lines.map((line) => ({
        name: line.name,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        lineTotal: line.lineTotal,
        modifier: line.modifiers.length > 0 ? line.modifiers.join(', ') : null,
      }))
    : (state.order?.lines ?? []).map((line) => ({
        name: line.name,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        lineTotal: line.unitPrice * line.quantity,
        modifier: line.modifier,
      }))
  const refundedTotalCents = row.refundedCents

  return (
    <Modal
      title={row.receiptNo}
      subtitle={`${humanizeKey(row.source)} · ${humanizeKey(row.orderType)} · ${formatDateTime(row.createdAt)}`}
      onClose={onClose}
      size="lg"
      footer={
        <button type="button" className="fin-btn is-primary" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="fin-detail-grid">
        <div className="fin-detail-item">
          <span>Source</span>
          <strong>{row.source === 'pos' ? 'POS Sale' : 'Table Order'}</strong>
        </div>
        <div className="fin-detail-item">
          <span>Branch</span>
          <strong>{row.branchName ?? '—'}</strong>
        </div>
        <div className="fin-detail-item">
          <span>Cashier</span>
          <strong>{row.cashierName ?? 'Unassigned'}</strong>
        </div>
        <div className="fin-detail-item">
          <span>Payment Method</span>
          <strong>{humanizeKey(row.paymentMethod)}</strong>
        </div>
        <div className="fin-detail-item">
          <span>Payment Status</span>
          <strong>
            <Badge tone={row.paymentStatus === 'paid' ? 'success' : row.paymentStatus === 'refunded' ? 'warning' : 'neutral'}>
              {humanizeKey(row.paymentStatus)}
            </Badge>
          </strong>
        </div>
        <div className="fin-detail-item">
          <span>Date / Time</span>
          <strong>{formatDateTime(row.createdAt)}</strong>
        </div>
      </div>

      {state.loading ? <LoadingState label="Loading transaction detail…" /> : null}
      {!state.loading && state.error ? <ErrorState message={state.error} /> : null}

      {!state.loading && !state.error ? (
        <>
          {row.source === 'table' && !state.order ? (
            <div className="fin-alert is-info">
              Table order details are not available for this session. Report totals below come from the sales report.
            </div>
          ) : null}

          <div className="fin-panel">
            <header className="fin-panel-head">
              <div>
                <h2>Amount breakdown</h2>
                <span>Cents converted to LKR at the display boundary</span>
              </div>
            </header>
            <div className="fin-panel-body">
              <div className="fin-ledger">
                <div className="fin-ledger-row">
                  <span>Gross</span>
                  <strong>{formatCents(row.grossCents)}</strong>
                </div>
                <div className="fin-ledger-row is-negative">
                  <span>Discounts</span>
                  <strong>-{formatCents(row.discountsCents)}</strong>
                </div>
                <div className="fin-ledger-row">
                  <span>Tax</span>
                  <strong>{formatCents(row.taxCents)}</strong>
                </div>
                <div className="fin-ledger-row">
                  <span>Service charge</span>
                  <strong>{formatCents(row.serviceChargeCents)}</strong>
                </div>
                <div className="fin-ledger-row is-negative">
                  <span>Refunded</span>
                  <strong>-{formatCents(refundedTotalCents)}</strong>
                </div>
                <div className="fin-ledger-row is-total">
                  <span>Net</span>
                  <strong>{formatCents(row.netCents)}</strong>
                </div>
              </div>
            </div>
          </div>

          {payments.length > 0 ? (
            <div className="fin-panel">
              <header className="fin-panel-head">
                <div>
                  <h2>Payments</h2>
                  <span>{payments.length > 1 ? 'Split payment across methods' : 'Single payment'}</span>
                </div>
              </header>
              <div className="fin-panel-body is-flush">
                <div className="fin-table-wrap">
                  <table className="fin-table">
                    <thead>
                      <tr>
                        <th>Method</th>
                        <th>Reference</th>
                        <th className="is-num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payments.map((payment) => (
                        <tr key={payment.id}>
                          <td>{humanizeKey(payment.paymentMethod)}</td>
                          <td>{payment.paymentReference ?? '—'}</td>
                          <td className="is-num">{formatRupees(payment.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : null}

          {lines.length > 0 ? (
            <div className="fin-panel">
              <header className="fin-panel-head">
                <div>
                  <h2>Items</h2>
                  <span>{lines.length} line{lines.length === 1 ? '' : 's'}</span>
                </div>
              </header>
              <div className="fin-panel-body is-flush">
                <div className="fin-table-wrap">
                  <table className="fin-table">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th className="is-num">Qty</th>
                        <th className="is-num">Unit price</th>
                        <th className="is-num">Line total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((line, index) => (
                        <tr key={`${line.name}-${index}`}>
                          <td>
                            {line.name}
                            {'modifier' in line && line.modifier ? (
                              <span className="fin-subtle">{line.modifier}</span>
                            ) : null}
                          </td>
                          <td className="is-num">{line.quantity}</td>
                          <td className="is-num">{formatRupees(line.unitPrice)}</td>
                          <td className="is-num">{formatRupees(line.lineTotal)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : null}

          <div className="fin-panel">
            <header className="fin-panel-head">
              <div>
                <h2>Refunds</h2>
                <span>
                  {state.refundsDenied
                    ? 'Refund records need the refunds.issue permission'
                    : `${state.refunds.length} record${state.refunds.length === 1 ? '' : 's'}`}
                </span>
              </div>
            </header>
            <div className="fin-panel-body">
              {state.refundsDenied && refundedTotalCents === 0 ? (
                <p className="fin-notice">No refund list access for this role. Report row shows no refunded amount.</p>
              ) : null}
              {state.refundsDenied && refundedTotalCents > 0 ? (
                <div className="fin-ledger">
                  <div className="fin-ledger-row is-negative">
                    <span>Refunded (from report)</span>
                    <strong>-{formatCents(refundedTotalCents)}</strong>
                  </div>
                </div>
              ) : null}
              {!state.refundsDenied && state.refunds.length === 0 ? (
                <p className="fin-notice">No refunds recorded against this transaction.</p>
              ) : null}
              {!state.refundsDenied && state.refunds.length > 0 ? (
                <div className="fin-table-wrap">
                  <table className="fin-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Method</th>
                        <th>Reason</th>
                        <th>By</th>
                        <th className="is-num">Amount</th>
                      </tr>
                    </thead>
                    <tbody>
                      {state.refunds.map((refund) => (
                        <tr key={refund.id}>
                          <td className="is-nowrap">{formatDateTime(refund.createdAt)}</td>
                          <td>{humanizeKey(refund.refundPaymentMethod ?? refund.paymentMethod)}</td>
                          <td>{refund.reason}</td>
                          <td>{refund.createdByName ?? '—'}</td>
                          <td className="is-num">{formatRupees(refund.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </div>
          </div>
        </>
      ) : null}
    </Modal>
  )
}
