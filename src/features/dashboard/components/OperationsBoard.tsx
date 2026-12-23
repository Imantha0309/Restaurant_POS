import { toRupees } from '../../../../electron/shared/billing'
import type { OperationsSnapshot } from '../../../types/electron-api'
import { formatLkr } from '../../../utils/currency'
import type { AppView } from '../../shell/navigation'

interface OperationsBoardProps {
  snapshot: OperationsSnapshot | null
  error: string | null
  onNavigate: (view: AppView) => void
}

interface Card {
  key: string
  label: string
  value: string | number
  hint: string
  view: AppView
  tone?: 'danger' | 'warning'
}

export function OperationsBoard({ snapshot, error, onNavigate }: OperationsBoardProps) {
  const cards: Card[] = [
    {
      key: 'orders',
      label: 'Open orders',
      value: snapshot?.openOrders ?? '—',
      hint: 'Active table orders',
      view: 'orders',
    },
    {
      key: 'late',
      label: 'Late tickets',
      value: snapshot?.lateTickets ?? '—',
      hint: 'Past the kitchen time limit',
      view: 'kitchen',
      tone: snapshot && snapshot.lateTickets > 0 ? 'danger' : undefined,
    },
    {
      key: 'tables',
      label: 'Occupied tables',
      value: snapshot?.occupiedTables ?? '—',
      hint: 'Guests seated now',
      view: 'tables',
    },
    {
      key: 'sales',
      label: "Today's sales",
      value: formatLkr(toRupees(snapshot?.todaySalesCents ?? 0)),
      hint: `${snapshot?.todayOrderCount ?? 0} paid order${snapshot?.todayOrderCount === 1 ? '' : 's'}`,
      view: 'reports',
    },
    {
      key: 'stock',
      label: 'Low stock',
      value: snapshot?.lowStock.length ?? '—',
      hint: 'At or below the reorder level',
      view: 'inventory',
      tone: snapshot && snapshot.lowStock.length > 0 ? 'warning' : undefined,
    },
    {
      key: 'sync',
      label: 'Sync',
      value: snapshot?.sync.lastError
        ? 'Problem'
        : snapshot?.sync.connected
          ? 'Connected'
          : 'Offline',
      hint: snapshot?.sync.lastError ?? `${snapshot?.sync.pendingCount ?? 0} waiting to upload`,
      view: 'settings',
      tone: snapshot?.sync.lastError ? 'danger' : undefined,
    },
  ]

  return (
    <section className="dash-ops-board" aria-label="Live operations">
      <div className="dash-ops-grid">
        {cards.map((card) => (
          <button
            key={card.key}
            type="button"
            className={`dash-ops-card${card.tone ? ` is-${card.tone}` : ''}`}
            onClick={() => onNavigate(card.view)}
          >
            <span className="dash-ops-label">{card.label}</span>
            <strong className="dash-ops-value">{card.value}</strong>
            <span className="dash-ops-hint">{card.hint}</span>
          </button>
        ))}
      </div>

      {error ? (
        <div className="dash-ops-error" role="alert">
          {error}
        </div>
      ) : null}

      {snapshot && snapshot.lowStock.length > 0 ? (
        <div className="dash-ops-lowstock">
          <strong>Low stock</strong>
          <ul>
            {snapshot.lowStock.map((item) => (
              <li key={item.id}>
                {item.name}: {item.stockQty} {item.unit} (reorder at {item.reorderLevel})
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {snapshot ? (
        <p className="dash-ops-updated">
          Live as of {new Date(snapshot.generatedAt).toLocaleTimeString()}
        </p>
      ) : null}
    </section>
  )
}
