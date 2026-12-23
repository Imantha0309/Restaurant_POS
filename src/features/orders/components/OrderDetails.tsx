import { AppIcon } from '../../../components/common/AppIcon'
import { formatLkr } from '../../../utils/currency'
import type { OrderRecord } from '../types'
import {
  isTerminalStatus,
  STATUS_TIMELINE,
  statusClass,
  statusTone,
} from '../utils/orderStatus'

interface OrderDetailsProps {
  order: OrderRecord | null
  onCancel: (order: OrderRecord) => void
  onRefund: (order: OrderRecord) => void
  onReprint: (order: OrderRecord) => void
}

export function OrderDetails({ order, onCancel, onRefund, onReprint }: OrderDetailsProps) {
  if (!order) {
    return (
      <aside className="orders-card orders-details" aria-label="Order details">
        <div className="orders-empty">Select an order to view its details.</div>
      </aside>
    )
  }

  const canCancel = order.source === 'table' && !isTerminalStatus(order.status)
  const canRefund = order.status === 'Completed' && order.totals.payable > 0
  const canReprint = order.source === 'pos'
  const currentStage = STATUS_TIMELINE.indexOf(order.status)

  return (
    <aside className="orders-card orders-details" aria-label="Order details">
      <header className="orders-detail-header">
        <div>
          <span className="orders-secondary">Selected ticket</span>
          <h2>{order.id}</h2>
        </div>
        <span className={`orders-status-badge is-${statusTone(order.status)} ${statusClass(order.status)}`}>
          {order.status}
        </span>
      </header>

      <div className="orders-detail-meta">
        <div>
          <span>Customer</span>
          <strong>{order.customer}</strong>
        </div>
        <div>
          <span>Table / Channel</span>
          <strong>{order.table}</strong>
        </div>
        <div>
          <span>Order type</span>
          <strong>{order.orderType}</strong>
        </div>
        <div>
          <span>Placed</span>
          <strong>{order.time}</strong>
        </div>
        <div>
          <span>Cashier</span>
          <strong>{order.cashier}</strong>
        </div>
        <div>
          <span>Payment</span>
          <strong>{order.paymentMethod}</strong>
        </div>
      </div>

      <section className="orders-detail-section" aria-label="Progress">
        <h3>Progress</h3>
        <div className="orders-status-timeline">
          {STATUS_TIMELINE.map((stage, index) => (
            <span
              key={stage}
              className={`orders-timeline-step${index <= currentStage ? ' is-current' : ''}`}
            >
              {stage}
            </span>
          ))}
        </div>
      </section>

      <section className="orders-detail-section" aria-label="Line items">
        <h3>Line items</h3>
        <div className="orders-detail-items">
          {order.lines.map((line) => (
            <div className="orders-detail-item" key={line.id}>
              <img src={line.image} alt="" />
              <div>
                <strong>{line.name}</strong>
                <span>
                  {line.modifier ? `${line.modifier} · ` : ''}
                  {formatLkr(line.unitPrice)} × {line.quantity}
                </span>
              </div>
              <strong>{formatLkr(line.unitPrice * line.quantity)}</strong>
            </div>
          ))}
        </div>
      </section>

      <section className="orders-detail-section" aria-label="Totals">
        <h3>Totals</h3>
        <div className="orders-total-row">
          <span>Subtotal</span>
          <strong>{formatLkr(order.totals.subtotal)}</strong>
        </div>
        <div className="orders-total-row">
          <span>Service charge</span>
          <strong>{formatLkr(order.totals.serviceCharge)}</strong>
        </div>
        <div className="orders-total-row">
          <span>Government tax</span>
          <strong>{formatLkr(order.totals.governmentTax)}</strong>
        </div>
        <div className="orders-total-row">
          <span>Loyalty reward</span>
          <strong>-{formatLkr(order.totals.discount)}</strong>
        </div>
        <div className="orders-total-row is-payable">
          <span>Payable</span>
          <strong>{formatLkr(order.totals.payable)}</strong>
        </div>
      </section>

      {order.note ? <p className="orders-detail-note">{order.note}</p> : null}

      <div className="orders-detail-actions">
        {canReprint ? (
          <button
            type="button"
            className="orders-secondary-button"
            onClick={() => onReprint(order)}
          >
            <AppIcon name="receipt" size={14} />
            Reprint
          </button>
        ) : null}
        {canRefund ? (
          <button
            type="button"
            className="orders-secondary-button"
            onClick={() => onRefund(order)}
          >
            <AppIcon name="cash" size={14} />
            Refund
          </button>
        ) : null}
        {canCancel ? (
          <button
            type="button"
            className="orders-secondary-button orders-danger-button"
            onClick={() => onCancel(order)}
          >
            <AppIcon name="close" size={14} />
            Cancel Order
          </button>
        ) : null}
        {!canReprint && !canRefund && !canCancel ? (
          <span className="orders-secondary">No actions left for this order.</span>
        ) : null}
      </div>
    </aside>
  )
}
