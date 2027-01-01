import { AppIcon } from '../../../components/common/AppIcon'
import { formatLkr } from '../../../utils/currency'
import type { OrderRecord } from '../types'
import { statusClass, statusTone } from '../utils/orderStatus'

interface OrdersTableProps {
  orders: OrderRecord[]
  selectedId: string | null
  onSelect: (id: string) => void
}

function itemSummary(order: OrderRecord): string {
  const names = order.lines.slice(0, 2).map((line) => line.name)
  if (order.lines.length > 2) names.push(`+${order.lines.length - 2} more`)
  return names.join(', ')
}

/** Short table time: date and hour:minute when the value is an ISO date. */
function tableTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function OrdersTable({ orders, selectedId, onSelect }: OrdersTableProps) {
  return (
    <section className="orders-card orders-table-card">
      <header className="orders-card-header">
        <div>
          <h2>Order Queue</h2>
          <span>Select a ticket to inspect its lines and totals</span>
        </div>
        <span className="orders-card-count">{orders.length} tickets</span>
      </header>

      {orders.length === 0 ? (
        <div className="orders-empty">No orders match the current filters.</div>
      ) : (
        <div className="orders-table-scroll">
          <table className="orders-table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Customer</th>
                <th>Type</th>
                <th>Items</th>
                <th>Total</th>
                <th>Payment</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((order) => {
                const selected = order.id === selectedId
                return (
                  <tr
                    key={order.id}
                    className={selected ? 'is-selected' : undefined}
                    aria-selected={selected}
                    tabIndex={0}
                    onClick={() => onSelect(order.id)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        onSelect(order.id)
                      }
                    }}
                  >
                    <td>
                      <span className="orders-order-id">
                        <span className="orders-order-icon">
                          <AppIcon name="receipt" size={12} />
                        </span>
                        <span>
                          <strong>{order.id}</strong>
                          <span className="orders-secondary">{tableTime(order.time)}</span>
                        </span>
                      </span>
                    </td>
                    <td>
                      <strong>{order.customer}</strong>
                      <span className="orders-secondary">{order.table}</span>
                    </td>
                    <td className="orders-type-cell">{order.orderType}</td>
                    <td>
                      <span className="orders-order-items">
                        <span className="orders-order-items-text">{itemSummary(order)}</span>
                        <span className="orders-secondary">
                          {order.lines.reduce((count, line) => count + line.quantity, 0)} items
                        </span>
                      </span>
                    </td>
                    <td className="orders-amount">{formatLkr(order.totals.payable)}</td>
                    <td className="orders-payment-cell">{order.paymentMethod}</td>
                    <td>
                      <span
                        className={`orders-status-badge is-${statusTone(order.status)} ${statusClass(order.status)}`}
                      >
                        {order.status}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
