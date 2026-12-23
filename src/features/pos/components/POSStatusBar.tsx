import { PosIcon } from './PosIcon'

interface DeviceStatusView {
  state: 'connected' | 'disconnected' | 'checking' | 'not_configured'
  label: string
  detail: string
}

interface POSStatusBarProps {
  sessionId: string
  terminalId: string
  bufferCount: number
  kds: DeviceStatusView
  printer: DeviceStatusView
}

function stateText(status: DeviceStatusView): string {
  if (status.state === 'connected') return status.label
  if (status.state === 'checking') return 'Checking'
  if (status.state === 'not_configured') return 'Not configured'
  return 'Disconnected'
}

export function POSStatusBar({ sessionId, terminalId, bufferCount, kds, printer }: POSStatusBarProps) {
  return (
    <footer className="pos-status-bar">
      <span className="status-bar-item" title={`Terminal ${terminalId}`}>
        Terminal <strong>{terminalId}</strong>
      </span>
      <span className="status-bar-item">
        Session <strong>{sessionId}</strong>
      </span>
      <span className="status-bar-divider" />
      <span className="status-bar-item" title={printer.detail}>
        <PosIcon name="printer" size={12} />
        Receipt Printer <i className={`status-state is-${printer.state}`}>{stateText(printer)}</i>
      </span>
      <span className="status-bar-item" title={kds.detail}>
        <PosIcon name="wifi" size={12} />
        KDS Gateway <i className={`status-state is-${kds.state}`}>{stateText(kds)}</i>
      </span>
      <span className="status-bar-item">
        Offline Buffer <strong>{bufferCount}</strong>
      </span>
      <span className="status-bar-spacer" />
      <span className="status-bar-shortcuts">
        <kbd>F1</kbd> Dine-In <kbd>F2</kbd> Takeaway <kbd>F4</kbd> Express <kbd>F8</kbd> Fish Roll
      </span>
    </footer>
  )
}
