import { PosIcon } from './PosIcon'

const TODAY = new Intl.DateTimeFormat('en-LK', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
}).format(new Date())

interface POSTopBarProps {
  /** Opens the bill scanner so a printed barcode can be looked up again. */
  onScanBill?: () => void
  /** Opens the QR code scanner so a printed QR code can be looked up again. */
  onScanQR?: () => void
}

export function POSTopBar({ onScanBill, onScanQR }: POSTopBarProps) {
  return (
    <div className="pos-date-strip">
      <PosIcon name="calendar" size={14} />
      <span>{TODAY}</span>
      <div className="pos-scan-group">
        {onScanBill ? (
          <button
            type="button"
            className="pos-scan-bill"
            onClick={onScanBill}
            title="Scan a printed bill barcode"
          >
            <PosIcon name="receipt" size={12} />
            <span>Scan Bill</span>
          </button>
        ) : null}
        {onScanQR ? (
          <button
            type="button"
            className="pos-scan-qr"
            onClick={onScanQR}
            title="Scan a receipt QR code"
          >
            <PosIcon name="qr" size={12} />
            <span>Scan QR</span>
          </button>
        ) : null}
      </div>
    </div>
  )
}
