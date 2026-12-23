import { formatLkr } from '../../../utils/currency'
import type { HeldOrder } from '../types'

interface RecallDialogProps {
  open: boolean
  orders: HeldOrder[]
  onClose: () => void
  onRecall: (order: HeldOrder) => void
  onDelete: (id: string) => void
}

function orderTotal(order: HeldOrder): number {
  return order.lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
}

export function RecallDialog({ open, orders, onClose, onRecall, onDelete }: RecallDialogProps) {
  if (!open) return null

  return (
    <div className="pos-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Recall held ticket">
      <div className="pos-dialog">
        <header className="pos-dialog-header">
          <div>
            <h2>Recall Held Ticket</h2>
            <p>Select a held ticket to restore it to the active order.</p>
          </div>
          <button type="button" className="pos-dialog-close" onClick={onClose} aria-label="Close recall dialog">Close</button>
        </header>

        <div className="pos-dialog-body">
          {orders.length === 0 ? (
            <div className="pos-dialog-empty">No held tickets.</div>
          ) : (
            <div className="pos-held-list">
              {orders.map((order) => (
                <article key={order.id} className="pos-held-item">
                  <div className="pos-held-meta">
                    <strong>{order.label}</strong>
                    <span>{order.orderType} · {order.paymentMethod} · {formatLkr(orderTotal(order))}{order.createdBy ? ` · by ${order.createdBy}` : ''}</span>
                  </div>
                  <div className="pos-held-actions">
                    <button type="button" className="pos-dialog-btn primary" onClick={() => onRecall(order)}>Recall</button>
                    <button type="button" className="pos-dialog-btn" onClick={() => onDelete(order.id)}>Delete</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
