import { formatLkr } from '../../../utils/currency'
import type { PaymentMethodKey } from '../types'
import { PosIcon, type PosIconName } from './PosIcon'

interface PaymentMethodsProps {
  value: PaymentMethodKey
  onChange: (key: PaymentMethodKey) => void
  onRecall: () => void
  onHold: () => void
  onVoid: () => void
  onSendToKitchen: () => void
  onCheckout: () => void
  hasItems: boolean
  canSend: boolean
  heldCount: number
  total: number
}

const METHODS: Array<{ key: PaymentMethodKey; label: string; icon: PosIconName }> = [
  { key: 'cash', label: 'Cash Tender', icon: 'cash' },
  { key: 'lanka-qr', label: 'LankaQR', icon: 'qr' },
  { key: 'card', label: 'Card', icon: 'card' },
]

/** Bottom of the ledger: secondary order actions, then the large Pay button. */
export function PaymentMethods({
  value,
  onChange,
  onRecall,
  onHold,
  onVoid,
  onSendToKitchen,
  onCheckout,
  hasItems,
  canSend,
  heldCount,
  total,
}: PaymentMethodsProps) {
  return (
    <section className="ledger-section payment-section" aria-label="Order actions">
      <div className="payment-methods" role="group" aria-label="Payment method">
        {METHODS.map((method) => (
          <button
            key={method.key}
            type="button"
            className={`payment-method${value === method.key ? ' is-selected' : ''}`}
            onClick={() => onChange(method.key)}
            aria-pressed={value === method.key}
          >
            <PosIcon name={method.icon} size={16} />
            <span>{method.label}</span>
          </button>
        ))}
      </div>

      <div className="payment-actions">
        <button
          type="button"
          className="payment-action payment-action-send"
          title="Send the new items to the kitchen"
          aria-label="Send to kitchen"
          onClick={onSendToKitchen}
          disabled={!canSend}
        >
          <PosIcon name="kitchen" size={14} />
          <span>Send</span>
        </button>
        <button
          type="button"
          className="payment-action payment-action-recall"
          title="Recall a held ticket"
          aria-label="Recall a held ticket"
          onClick={onRecall}
          disabled={heldCount === 0}
        >
          <PosIcon name="clock" size={14} />
          <span>Recall{heldCount > 0 ? ` (${heldCount})` : ''}</span>
        </button>
        <button
          type="button"
          className="payment-action payment-action-hold"
          title="Hold current order"
          aria-label="Hold current order"
          onClick={onHold}
          disabled={!hasItems}
        >
          <PosIcon name="layers" size={14} />
          <span>Hold</span>
        </button>
        <button
          type="button"
          className="payment-action payment-action-void"
          title="Void current order"
          aria-label="Void current order"
          onClick={onVoid}
          disabled={!hasItems}
        >
          <PosIcon name="close" size={14} />
          <span>Void</span>
        </button>
      </div>

      <button
        type="button"
        className="charge-button"
        onClick={onCheckout}
        disabled={!hasItems}
        title={hasItems ? 'Continue to payment' : 'Add items to continue'}
      >
        <PosIcon name="arrowRight" size={18} />
        Pay {formatLkr(total)}
      </button>
    </section>
  )
}
