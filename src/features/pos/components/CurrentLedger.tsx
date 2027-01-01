import type { OrderLine } from '../types'
import { OrderItem } from './OrderItem'
import { PosIcon } from './PosIcon'

interface CurrentLedgerProps {
  lines: OrderLine[]
  itemCount: number
  orderTypeLabel?: string
  onIncrease: (id: string) => void
  onDecrease: (id: string) => void
  onRemove: (id: string) => void
  onClear: () => void
  onUpdateModifier: (id: string, modifier: string) => void
}

export function CurrentLedger({
  lines,
  itemCount,
  orderTypeLabel,
  onIncrease,
  onDecrease,
  onRemove,
  onClear,
  onUpdateModifier,
}: CurrentLedgerProps) {
  return (
    <section className="ledger-section ledger-lines">
      <header className="ledger-header">
        <div>
          <h2>Current Order</h2>
          <span className="order-number">#R-34562</span>
          <span>{itemCount} items</span>
        </div>
        <div className="ledger-header-actions">
          {orderTypeLabel ? <span className="order-type-chip">{orderTypeLabel}</span> : null}
          <span className="kitchen-status">Kitchen · Ready</span>
          <button
            type="button"
            className="clear-button"
            onClick={onClear}
            disabled={lines.length === 0}
            title="Clear current order"
          >
            Clear
          </button>
        </div>
      </header>

      <div className="order-lines">
        {lines.length === 0 ? (
          <div className="empty-ledger">
            <PosIcon name="layers" size={18} />
            <strong>Order ledger is empty</strong>
            <span>Add dishes from the menu to start a new ticket.</span>
          </div>
        ) : (
          lines.map((line) => (
            <OrderItem
              key={line.id}
              line={line}
              onIncrease={onIncrease}
              onDecrease={onDecrease}
              onRemove={onRemove}
              onUpdateModifier={onUpdateModifier}
            />
          ))
        )}
      </div>
    </section>
  )
}
