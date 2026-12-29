import { useEffect, useState } from 'react'

import { AppIcon, type AppIconName } from '../../../components/common/AppIcon'
import type { AppView } from '../../shell/navigation'
import { getElectronApi, unwrap } from '../../../services/ipc'

interface TableStatusPanelProps {
  onNavigate: (view: AppView, module?: string) => void
}

type StatusKey = 'total' | 'available' | 'occupied' | 'reserved' | 'cleaning'

const STATUS_CARDS: Array<{
  key: StatusKey
  label: string
  icon: AppIconName
  tone: string
}> = [
  { key: 'total', label: 'Total Tables', icon: 'tables', tone: 'total' },
  { key: 'available', label: 'Available', icon: 'check', tone: 'available' },
  { key: 'occupied', label: 'Occupied', icon: 'user', tone: 'occupied' },
  { key: 'reserved', label: 'Reserved', icon: 'clock', tone: 'reserved' },
  { key: 'cleaning', label: 'Cleaning', icon: 'sparkles', tone: 'cleaning' },
]

export function TableStatusPanel({ onNavigate }: TableStatusPanelProps) {
  const [counts, setCounts] = useState<Record<StatusKey, number> | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    getElectronApi()
      .tables.summary()
      .then((result) => {
        const data = unwrap(result)
        if (active) {
          setCounts(data)
          setError(null)
        }
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Unable to load table status.')
        }
      })
    return () => {
      active = false
    }
  }, [])

  const summary = counts ?? { total: 0, available: 0, occupied: 0, reserved: 0, cleaning: 0 }

  return (
    <section className="dash-card dash-table-panel">
      <header className="dash-panel-header">
        <div>
          <h2>Table Status</h2>
          <span>{error ?? (counts ? 'Live floor snapshot' : 'Loading floor data…')}</span>
        </div>
      </header>

      <div className="dash-table-status-grid">
        {STATUS_CARDS.map((card) => (
          <button
            key={card.key}
            type="button"
            className={`dash-table-status is-${card.tone}`}
            onClick={() => onNavigate('tables', card.key === 'total' ? undefined : card.key)}
            disabled={!counts}
            title={`Open Tables & Floor Plan${card.key === 'total' ? '' : ` filtered by ${card.label.toLowerCase()}`}`}
          >
            <AppIcon name={card.icon} size={15} />
            <strong>{summary[card.key]}</strong>
            <span>{card.label}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
