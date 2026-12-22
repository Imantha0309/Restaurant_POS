import type { PosSaleRecord } from '../../../types/electron-api'
import { formatLkr } from '../../../utils/currency'
import { ReceiptBarcode } from './ReceiptBarcode'
import { ReceiptQRCode } from './ReceiptQRCode'

export type PaperWidth = '58' | '80'

const ORDER_TYPE_LABELS: Record<string, string> = {
  'dine-in': 'Dine In',
  takeaway: 'Takeaway',
  delivery: 'Delivery',
  'express-bar': 'Express Bar',
}

const PAYMENT_LABELS: Record<string, string> = {
  cash: 'Cash',
  card: 'Card',
  'lanka-qr': 'LankaQR',
}

const DATE_FORMAT = new Intl.DateTimeFormat('en-LK', {
  timeZone: 'Asia/Colombo',
  year: 'numeric',
  month: 'short',
  day: '2-digit',
})

const TIME_FORMAT = new Intl.DateTimeFormat('en-LK', {
  timeZone: 'Asia/Colombo',
  hour: '2-digit',
  minute: '2-digit',
})

function parseStamp(value: string): Date {
  // `datetime('now')` values arrive without a zone marker; treat them as UTC.
  const hasZone = /Z$|[+-]\d{2}:?\d{2}$/.test(value)
  const date = new Date(hasZone || value.includes('T') ? value : `${value}Z`)
  return Number.isNaN(date.getTime()) ? new Date() : date
}

interface ReceiptViewProps {
  sale: PosSaleRecord
  restaurantName: string
  branchName: string
  terminalId: string
  paperWidth: PaperWidth
  thankYouMessage: string
  /** Extra line under the barcode explaining that a scan opens the bill. */
  scanHint?: string
}

export function ReceiptView({
  sale,
  restaurantName,
  branchName,
  terminalId,
  paperWidth,
  thankYouMessage,
  scanHint,
}: ReceiptViewProps) {
  const created = parseStamp(sale.createdAt)
  const barcode = sale.barcode || sale.receiptNo
  const totalDiscount =
    sale.discountAmount > 0 ? sale.discountAmount : Math.max(0, sale.subtotal - sale.total)
  const itemCount = sale.lines.reduce((total, line) => total + line.quantity, 0)

  return (
    <article className={`pos-receipt is-${paperWidth}mm`}>
      <header className="pos-receipt-head">
        <h1>{restaurantName}</h1>
        <p>{branchName}</p>
      </header>

      <div className="pos-receipt-rule" />

      <dl className="pos-receipt-meta">
        <div>
          <dt>Receipt</dt>
          <dd>{sale.receiptNo}</dd>
        </div>
        <div>
          <dt>Date</dt>
          <dd>
            {DATE_FORMAT.format(created)} {TIME_FORMAT.format(created)}
          </dd>
        </div>
        <div>
          <dt>Order type</dt>
          <dd>{ORDER_TYPE_LABELS[sale.orderType] ?? sale.orderType}</dd>
        </div>
        <div>
          <dt>Terminal</dt>
          <dd>{sale.terminalId ?? terminalId}</dd>
        </div>
        <div>
          <dt>Cashier</dt>
          <dd>{sale.cashierName ?? '—'}</dd>
        </div>
        <div>
          <dt>Payment</dt>
          <dd>{PAYMENT_LABELS[sale.paymentMethod] ?? sale.paymentMethod}</dd>
        </div>
      </dl>

      <div className="pos-receipt-rule" />

      <table className="pos-receipt-items">
        <thead>
          <tr>
            <th scope="col">Item</th>
            <th scope="col">Qty</th>
            <th scope="col">Amount</th>
          </tr>
        </thead>
        <tbody>
          {sale.lines.map((line, index) => (
            <tr key={`${line.name}-${index}`}>
              <td>
                <span className="pos-receipt-item-name">{line.name}</span>
                <span className="pos-receipt-item-unit">
                  {line.quantity} × {formatLkr(line.unitPrice)}
                  {line.modifiers.length > 0 ? ` · ${line.modifiers.join(', ')}` : ''}
                </span>
              </td>
              <td className="pos-receipt-num">{line.quantity}</td>
              <td className="pos-receipt-num">{formatLkr(line.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="pos-receipt-rule" />

      <dl className="pos-receipt-totals">
        <div>
          <dt>Subtotal</dt>
          <dd>{formatLkr(sale.subtotal)}</dd>
        </div>
        {totalDiscount > 0 ? (
          <div>
            <dt>Discount</dt>
            <dd>- {formatLkr(totalDiscount)}</dd>
          </div>
        ) : null}
        <div>
          <dt>Service charge</dt>
          <dd>{formatLkr(sale.serviceCharge)}</dd>
        </div>
        <div>
          <dt>Government tax</dt>
          <dd>{formatLkr(sale.taxAmount)}</dd>
        </div>
        <div className="pos-receipt-grand">
          <dt>Total</dt>
          <dd>{formatLkr(sale.total)}</dd>
        </div>
        {sale.paymentMethod === 'cash' ? (
          <>
            <div>
              <dt>Tendered</dt>
              <dd>{formatLkr(sale.tenderedAmount)}</dd>
            </div>
            <div>
              <dt>Change</dt>
              <dd>{formatLkr(sale.changeAmount)}</dd>
            </div>
          </>
        ) : sale.paymentReference ? (
          <div>
            <dt>Reference</dt>
            <dd>{sale.paymentReference}</dd>
          </div>
        ) : null}
      </dl>

      <div className="pos-receipt-rule" />

      <footer className="pos-receipt-foot">
        <div className="pos-receipt-barcode-wrap">
          <ReceiptBarcode value={barcode} height={paperWidth === '58' ? 42 : 54} moduleWidth={paperWidth === '58' ? 1.1 : 1.5} />
          <ReceiptQRCode value={barcode} moduleSize={paperWidth === '58' ? 2.5 : 3.5} />
        </div>
        <p className="pos-receipt-barcode-value">{barcode}</p>
        {scanHint ? <p className="pos-receipt-hint">{scanHint}</p> : null}
        <p className="pos-receipt-items-count">{itemCount} item{itemCount === 1 ? '' : 's'}</p>
        <p className="pos-receipt-thanks">{thankYouMessage}</p>
      </footer>
    </article>
  )
}
