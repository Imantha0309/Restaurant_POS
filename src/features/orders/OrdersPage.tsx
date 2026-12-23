import { useState } from 'react'

import { PrintReceiptDialog } from '../pos/components/PrintReceiptDialog'
import { settingString } from '../shell/hooks/useAppSettings'
import type { AppView } from '../shell/navigation'
import type { PosSaleRecord } from '../../types/electron-api'
import {
  OrderDetails,
  OrdersHeader,
  OrdersSummary,
  OrdersTable,
  OrdersToolbar,
} from './components'
import { useOrdersState } from './hooks/useOrdersState'
import type { OrderRecord } from './types'
import './orders.css'

interface OrdersPageProps {
  token: string | null
  settings?: Record<string, unknown>
  focusOrderId?: string | null
  onNavigate: (view: AppView, module?: string) => void
}

type PendingAction = { kind: 'cancel' | 'refund'; order: OrderRecord }

export function OrdersPage({ token, settings = {}, focusOrderId, onNavigate }: OrdersPageProps) {
  const orders = useOrdersState(token, focusOrderId)
  const [action, setAction] = useState<PendingAction | null>(null)
  const [reason, setReason] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [printSale, setPrintSale] = useState<PosSaleRecord | null>(null)

  const openAction = (kind: PendingAction['kind'], order: OrderRecord) => {
    setAction({ kind, order })
    setReason('')
    setActionError(null)
  }

  const submitAction = async () => {
    if (!action) return
    if (reason.trim().length < 3) {
      setActionError('Enter a reason (at least 3 characters).')
      return
    }
    setBusy(true)
    setActionError(null)
    try {
      if (action.kind === 'cancel') {
        await orders.cancelOrder(action.order, reason.trim())
      } else {
        await orders.refundOrder(action.order, reason.trim())
      }
      setAction(null)
      setReason('')
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Unable to complete the action.')
    } finally {
      setBusy(false)
    }
  }

  const reprint = async (order: OrderRecord) => {
    try {
      setPrintSale(await orders.reprint(order))
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Unable to reprint the receipt.')
    }
  }

  const terminalId = settingString(settings, 'terminal.id', 'TERM-01')

  return (
    <div className="orders-page">
      <OrdersHeader onNewOrder={() => onNavigate('pos')} />
      {orders.error ? (
        <div className="orders-banner" role="alert">
          {orders.error}
        </div>
      ) : null}
      <OrdersSummary summary={orders.summary} />
      <OrdersToolbar
        search={orders.search}
        onSearchChange={orders.setSearch}
        statusFilter={orders.statusFilter}
        onStatusChange={orders.setStatusFilter}
        typeFilter={orders.typeFilter}
        onTypeChange={orders.setTypeFilter}
        resultCount={orders.filteredOrders.length}
        onClear={orders.clearFilters}
      />
      {orders.loading ? (
        <div className="orders-empty">Loading orders...</div>
      ) : (
        <div className="orders-layout">
          <OrdersTable
            orders={orders.filteredOrders}
            selectedId={orders.selectedOrder?.id ?? null}
            onSelect={orders.setSelectedId}
          />
          <OrderDetails
            order={orders.selectedOrder}
            onCancel={(order) => openAction('cancel', order)}
            onRefund={(order) => openAction('refund', order)}
            onReprint={(order) => void reprint(order)}
          />
        </div>
      )}

      {action ? (
        <div className="pos-dialog-backdrop" role="dialog" aria-modal="true" aria-label={`${action.kind} order`}>
          <div className="pos-dialog">
            <header className="pos-dialog-header">
              <div>
                <h2>{action.kind === 'cancel' ? 'Cancel order' : 'Refund order'}</h2>
                <p>
                  {action.order.id} · {action.kind === 'cancel' ? 'The order will be closed as cancelled.' : 'A refund record is kept; the original bill is not changed.'}
                </p>
              </div>
              <button type="button" className="pos-dialog-close" onClick={() => setAction(null)} disabled={busy}>
                Close
              </button>
            </header>
            <div className="pos-dialog-body">
              <label className="add-menu-field">
                <span>Reason *</span>
                <textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  rows={3}
                  placeholder={action.kind === 'cancel' ? 'Why is this order cancelled?' : 'Why is this being refunded?'}
                  autoFocus
                />
              </label>
              {actionError ? (
                <div className="pos-checkout-error" role="alert">
                  {actionError}
                </div>
              ) : null}
            </div>
            <footer className="pos-dialog-footer">
              <button type="button" className="pos-dialog-btn" onClick={() => setAction(null)} disabled={busy}>
                Cancel
              </button>
              <button type="button" className="pos-dialog-btn primary" onClick={() => void submitAction()} disabled={busy}>
                {busy ? 'Saving...' : action.kind === 'cancel' ? 'Cancel order' : 'Refund'}
              </button>
            </footer>
          </div>
        </div>
      ) : null}

      {printSale ? (
        <PrintReceiptDialog
          sale={printSale}
          restaurantName={settingString(settings, 'restaurant.name', 'LankaServe RMS')}
          branchName={settingString(settings, 'branch.name', 'Main Branch')}
          terminalId={printSale.terminalId ?? terminalId}
          thankYouMessage={settingString(settings, 'printer.receiptFooter', 'Thank you! Please come again.')}
          initialReprint
          onClose={() => setPrintSale(null)}
        />
      ) : null}
    </div>
  )
}
