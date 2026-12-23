import { useState } from 'react'

import { AppIcon } from '../../../components/common/AppIcon'
import { formatLkr } from '../../../utils/currency'
import * as api from '../services/tablesApi'
import { minutesSince, type FloorStatus } from '../tableStatus'
import type { DiningTableRecord, TableOrderRecord } from '../types'
import { MenuPickerDialog } from './MenuPickerDialog'

interface WaiterTableSheetProps {
  token: string
  table: DiningTableRecord
  order: TableOrderRecord | null
  status: FloorStatus | null
  canOperate: boolean
  onClose: () => void
  onChanged: () => void
}

const LINE_STATUS_LABELS: Record<string, string> = {
  new: 'Not sent',
  sent: 'Sent',
  preparing: 'Preparing',
  ready: 'Ready',
  served: 'Served',
  cancelled: 'Cancelled',
}

function orderSubtotal(order: TableOrderRecord): number {
  return order.lines
    .filter((line) => line.kitchenStatus !== 'cancelled')
    .reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
}

/** Waiter side sheet: what is on the table and the one next action. */
export function WaiterTableSheet({
  token,
  table,
  order,
  status,
  canOperate,
  onClose,
  onChanged,
}: WaiterTableSheetProps) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [guests, setGuests] = useState(() => Math.min(Math.max(table.guests || 2, 1), table.seats))

  const lines = order?.lines ?? []
  const activeLines = lines.filter((line) => line.kitchenStatus !== 'cancelled')
  const unsent = activeLines.filter((line) => (line.kitchenStatus ?? 'new') === 'new')
  const ready = activeLines.filter((line) => line.kitchenStatus === 'ready')
  const waiting = activeLines.filter(
    (line) => line.kitchenStatus === 'sent' || line.kitchenStatus === 'preparing',
  )
  const allServed = activeLines.length > 0 && activeLines.every((line) => line.kitchenStatus === 'served')
  const seated = table.status === 'occupied'
  const minutes = minutesSince(status?.since ?? null)
  const subtotal = order ? orderSubtotal(order) : 0

  const run = async (work: () => Promise<unknown>, message: string) => {
    if (busy) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await work()
      onChanged()
      setNotice(message)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update the table.')
    } finally {
      setBusy(false)
    }
  }

  const seatGuests = () =>
    run(() => api.seatGuests(token, table.id, guests), `${guests} guests seated.`)

  const primary = (() => {
    if (!canOperate) return null
    if (!seated && !order) return { label: 'Seat guests', action: seatGuests }
    if (!order) return { label: 'Add items', action: async () => setMenuOpen(true) }
    if (order.billRequestedAt) return null
    if (unsent.length > 0) {
      return {
        label: 'Send to Kitchen',
        action: () => run(() => api.sendOrderToKitchen(token, order.id), 'Sent to the kitchen.'),
      }
    }
    if (ready.length > 0) {
      return {
        label: 'Mark served',
        action: () =>
          run(async () => {
            for (const line of ready) {
              await api.setOrderLineKitchenStatus(token, order.id, line.id, 'served')
            }
          }, 'Marked served.'),
      }
    }
    if (waiting.length > 0) return null
    if (allServed) {
      return {
        label: 'Request bill',
        action: () => run(() => api.requestOrderBill(token, order.id), 'Bill requested.'),
      }
    }
    return { label: 'Add items', action: async () => setMenuOpen(true) }
  })()

  return (
    <>
      <div className="waiter-sheet-backdrop" onMouseDown={onClose} />
      <aside
        className="waiter-sheet"
        onMouseDown={(event) => event.stopPropagation()}
        aria-label={`Table ${table.number}`}
      >
        <header className="waiter-sheet-head">
          <div>
            <span className="waiter-sheet-eyebrow">Table</span>
            <h2>{table.number}</h2>
            <p>
              {status ? status.key.replace(/_/g, ' ') : table.status}
              {minutes !== null ? ` · ${minutes} min` : ''}
              {table.zoneName ? ` · ${table.zoneName}` : ''}
            </p>
          </div>
          <button type="button" className="tables-icon-button" onClick={onClose} aria-label="Close">
            <AppIcon name="close" size={16} />
          </button>
        </header>

        <div className="waiter-sheet-body">
          {!seated && !order ? (
            <div className="waiter-seat">
              <span>Guests</span>
              <div className="waiter-seat-controls">
                <button type="button" onClick={() => setGuests((value) => Math.max(1, value - 1))} aria-label="Fewer guests">
                  −
                </button>
                <strong>{guests}</strong>
                <button type="button" onClick={() => setGuests((value) => Math.min(table.seats, value + 1))} aria-label="More guests">
                  +
                </button>
              </div>
              <small>Up to {table.seats} seats</small>
            </div>
          ) : null}

          <section className="waiter-sheet-items" aria-label="Order items">
            {lines.length === 0 ? (
              <p className="tables-muted">No items yet.</p>
            ) : (
              lines.map((line) => {
                const lineStatus = line.kitchenStatus ?? 'new'
                const canEdit = lineStatus === 'new' && !busy
                return (
                  <article key={line.id} className={`waiter-line is-${lineStatus}`}>
                    <div className="waiter-line-main">
                      <strong>{line.name}</strong>
                      {line.modifier ? <small>{line.modifier}</small> : null}
                      <span className="waiter-line-meta">
                        {formatLkr(line.unitPrice)} × {line.quantity}
                      </span>
                    </div>
                    <span className={`waiter-line-status is-${lineStatus}`}>
                      {LINE_STATUS_LABELS[lineStatus] ?? lineStatus}
                    </span>
                    {canEdit ? (
                      <div className="waiter-line-controls">
                        <button
                          type="button"
                          onClick={() =>
                            void run(
                              () =>
                                line.quantity > 1
                                  ? api.updateOrderLine(token, order!.id, line.id, {
                                      quantity: line.quantity - 1,
                                    })
                                  : api.removeOrderLine(token, order!.id, line.id),
                              'Item updated.',
                            )
                          }
                          aria-label={`Remove one ${line.name}`}
                        >
                          −
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void run(
                              () =>
                                api.updateOrderLine(token, order!.id, line.id, {
                                  quantity: line.quantity + 1,
                                }),
                              'Item updated.',
                            )
                          }
                          aria-label={`Add one ${line.name}`}
                        >
                          +
                        </button>
                      </div>
                    ) : null}
                  </article>
                )
              })
            )}
          </section>

          {order ? (
            <section className="waiter-sheet-totals" aria-label="Totals">
              <div><span>Subtotal</span><strong>{formatLkr(subtotal)}</strong></div>
              <div><span>Service charge</span><strong>{formatLkr(order.serviceCharge)}</strong></div>
              <div><span>Tax</span><strong>{formatLkr(order.taxAmount)}</strong></div>
              <div><span>Discount</span><strong>− {formatLkr(order.discountAmount)}</strong></div>
              <div className="is-total">
                <span>Total</span>
                <strong>
                  {formatLkr(
                    Math.max(0, subtotal + order.serviceCharge + order.taxAmount - order.discountAmount),
                  )}
                </strong>
              </div>
            </section>
          ) : null}

          {notice ? <p className="waiter-sheet-notice">{notice}</p> : null}
          {error ? (
            <p className="waiter-sheet-error" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <footer className="waiter-sheet-foot">
          {order && !order.billRequestedAt && canOperate ? (
            <button
              type="button"
              className="waiter-sheet-secondary"
              onClick={() => setMenuOpen(true)}
              disabled={busy}
            >
              <AppIcon name="plus" size={14} /> Add items
            </button>
          ) : null}
          {primary ? (
            <button
              type="button"
              className="waiter-sheet-primary"
              onClick={() => void primary.action()}
              disabled={busy}
            >
              {busy ? 'Please wait…' : primary.label}
            </button>
          ) : (
            <p className="waiter-sheet-waiting">
              {order?.billRequestedAt
                ? 'Bill requested - the cashier will settle it.'
                : 'Waiting for the kitchen.'}
            </p>
          )}
        </footer>
      </aside>

      {menuOpen ? (
        <MenuPickerDialog
          token={token}
          table={table}
          guests={guests}
          order={order}
          onClose={() => setMenuOpen(false)}
          onAdded={() => {
            onChanged()
            setNotice('Items added.')
          }}
        />
      ) : null}
    </>
  )
}
