import { useMemo, useState } from 'react'

import { AppIcon } from '../../../components/common/AppIcon'
import type { DiningTableRecord, ReservationRecord } from '../types'
import { formatTime, initials } from '../utils'

type FilterKey = 'reserved' | 'checked_in' | 'upcoming' | 'seated' | 'cancelled' | 'completed'

interface ReservationsPanelProps {
  reservations: ReservationRecord[]
  tables: DiningTableRecord[]
  canManage: boolean
  onNew: () => void
  onEdit: (reservation: ReservationRecord) => void
  onAssign: (reservation: ReservationRecord) => void
  onCheckIn: (reservation: ReservationRecord) => void
  onSeat: (reservation: ReservationRecord) => void
  onComplete: (reservation: ReservationRecord) => void
  onCancel: (reservation: ReservationRecord) => void
}

function displayStatus(reservation: ReservationRecord): { label: string; tone: string } {
  if (reservation.status === 'seated') return { label: 'Seated', tone: 'seated' }
  if (reservation.status === 'completed') return { label: 'Completed', tone: 'completed' }
  if (reservation.status === 'cancelled') return { label: 'Cancelled', tone: 'cancelled' }
  if (reservation.status === 'no_show') return { label: 'No-show', tone: 'cancelled' }
  if (reservation.checkedInAt) return { label: 'Checked-in', tone: 'checkedin' }
  return { label: 'Reserved', tone: 'upcoming' }
}

function matchesFilter(reservation: ReservationRecord, filter: FilterKey | null): boolean {
  if (filter === null) return true
  switch (filter) {
    case 'reserved':
    case 'upcoming':
      return reservation.status === 'upcoming' && !reservation.checkedInAt
    case 'checked_in':
      return reservation.status === 'upcoming' && !!reservation.checkedInAt
    case 'seated':
      return reservation.status === 'seated'
    case 'cancelled':
      return reservation.status === 'cancelled' || reservation.status === 'no_show'
    case 'completed':
      return reservation.status === 'completed'
  }
}

export function ReservationsPanel({
  reservations,
  canManage,
  onNew,
  onEdit,
  onAssign,
  onCheckIn,
  onSeat,
  onComplete,
  onCancel,
}: ReservationsPanelProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [activeFilter, setActiveFilter] = useState<FilterKey | null>(null)
  const [selectedReservationId, setSelectedReservationId] = useState<number | null>(null)

  const counts = useMemo(() => {
    let reserved = 0
    let checkedIn = 0
    let seated = 0
    let cancelled = 0
    let completed = 0
    for (const r of reservations) {
      const s = displayStatus(r)
      if (s.tone === 'upcoming') reserved += 1
      else if (s.tone === 'checkedin') checkedIn += 1
      else if (s.tone === 'seated') seated += 1
      else if (s.tone === 'completed') completed += 1
      else if (s.tone === 'cancelled') cancelled += 1
    }
    return { reserved, checkedIn, seated, cancelled, completed }
  }, [reservations])

  const visible = useMemo(() => {
    const term = searchTerm.trim().toLowerCase()
    return reservations
      .filter((r) => {
        if (!matchesFilter(r, activeFilter)) return false
        // Default view: hide closed reservations unless a closed filter is selected.
        if (activeFilter === null && (r.status === 'cancelled' || r.status === 'completed' || r.status === 'no_show')) {
          return false
        }
        if (term !== '') {
          const haystack = `res-${r.id} ${r.id} ${r.customerName} ${r.customerPhone ?? ''} ${r.tableName ?? ''}`.toLowerCase()
          if (!haystack.includes(term)) return false
        }
        return true
      })
      .sort((a, b) => a.reservationAt.localeCompare(b.reservationAt))
  }, [reservations, activeFilter, searchTerm])

  const groups = useMemo(() => {
    const map = new Map<string, ReservationRecord[]>()
    for (const r of visible) {
      const key = formatTime(r.reservationAt)
      const bucket = map.get(key) ?? []
      bucket.push(r)
      map.set(key, bucket)
    }
    return map
  }, [visible])

  const selectedReservation =
    selectedReservationId !== null
      ? reservations.find((r) => r.id === selectedReservationId) ?? null
      : null

  const filters: Array<{ key: FilterKey; label: string; count: number }> = [
    { key: 'reserved', label: 'Reserved', count: counts.reserved },
    { key: 'checked_in', label: 'Checked-in', count: counts.checkedIn },
    { key: 'upcoming', label: 'Upcoming', count: counts.reserved },
    { key: 'seated', label: 'Seated', count: counts.seated },
    { key: 'cancelled', label: 'Cancelled', count: counts.cancelled },
    { key: 'completed', label: 'Completed', count: counts.completed },
  ]

  return (
    <section className="tables-panel tables-reservations" aria-label="Reservations">
      <header className="tables-panel-header">
        <div>
          <h2>Reservations</h2>
          <span>{counts.reserved} upcoming · {counts.seated} seated</span>
        </div>
        <button
          type="button"
          className="tables-primary-button tables-primary-compact"
          onClick={onNew}
          disabled={!canManage}
          title={canManage ? 'Create a reservation' : 'Sign in to create reservations'}
        >
          <AppIcon name="plus" size={14} />
          New Reservation
        </button>
      </header>

      <div className="tables-res-search">
        <AppIcon name="search" size={14} />
        <input
          type="search"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Guest, phone, reservation #, or table"
          aria-label="Search reservations"
        />
      </div>

      <div className="tables-res-filter-pills">
        {filters.map((filter) => (
          <button
            key={filter.key}
            type="button"
            className={`tables-res-pill${activeFilter === filter.key ? ' is-active' : ''}`}
            onClick={() => setActiveFilter(activeFilter === filter.key ? null : filter.key)}
            aria-pressed={activeFilter === filter.key}
          >
            {filter.label} ({filter.count})
          </button>
        ))}
      </div>

      <div className="tables-res-list">
        {visible.length === 0 ? (
          <div className="tables-empty tables-empty-small">
            <AppIcon name="calendar" size={20} />
            <strong>No reservations</strong>
            <span>Try another filter or create a new reservation.</span>
          </div>
        ) : (
          Array.from(groups.entries()).map(([timeLabel, rows]) => (
            <div key={timeLabel}>
              <div className="tables-res-time-group">{timeLabel}</div>
              {rows.map((r) => {
                const status = displayStatus(r)
                const isSelected = selectedReservationId === r.id
                return (
                  <div
                    key={r.id}
                    className={`tables-res-row${isSelected ? ' is-selected' : ''}`}
                    role="button"
                    tabIndex={0}
                    onClick={() => setSelectedReservationId(isSelected ? null : r.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        setSelectedReservationId(isSelected ? null : r.id)
                      }
                    }}
                    aria-pressed={isSelected}
                  >
                    <span className="tables-res-badge" title={`Reservation #${r.id}`}>
                      {r.tableName ? `T${r.tableName.replace(/\D/g, '') || r.tableName}` : initials(r.customerName)}
                    </span>
                    <span className="tables-res-row-info">
                      <strong title={r.customerName}>{r.customerName}</strong>
                      <span>
                        {formatTime(r.reservationAt)} · {r.guests} guest{r.guests !== 1 ? 's' : ''} ·{' '}
                        {r.tableName ? `Table ${r.tableName}` : 'No table'}
                      </span>
                      {isSelected && r.customerPhone ? <span>{r.customerPhone}</span> : null}
                    </span>
                    <span className={`tables-reservation-status is-${status.tone}`}>{status.label}</span>
                  </div>
                )
              })}
            </div>
          ))
        )}
      </div>

      {selectedReservation && canManage ? (
        <div className="tables-res-actions">
          <button
            type="button"
            className="tables-secondary-button"
            onClick={() => {
              onEdit(selectedReservation)
              setSelectedReservationId(null)
            }}
          >
            Edit
          </button>
          {selectedReservation.status === 'upcoming' && !selectedReservation.checkedInAt ? (
            <button
              type="button"
              className="tables-secondary-button"
              onClick={() => {
                if (selectedReservation.tableId === null) onAssign(selectedReservation)
                else onCheckIn(selectedReservation)
                setSelectedReservationId(null)
              }}
            >
              Check in
            </button>
          ) : null}
          {selectedReservation.status === 'upcoming' ? (
            <button
              type="button"
              className="tables-primary-button"
              onClick={() => {
                if (selectedReservation.tableId === null) onAssign(selectedReservation)
                else onSeat(selectedReservation)
                setSelectedReservationId(null)
              }}
            >
              {selectedReservation.tableId === null ? 'Assign table' : 'Seat'}
            </button>
          ) : null}
          {selectedReservation.status === 'seated' ? (
            <button
              type="button"
              className="tables-primary-button"
              onClick={() => {
                onComplete(selectedReservation)
                setSelectedReservationId(null)
              }}
            >
              Complete
            </button>
          ) : null}
          {(selectedReservation.status === 'upcoming' || selectedReservation.status === 'seated') ? (
            <button
              type="button"
              className="tables-secondary-button"
              onClick={() => {
                onCancel(selectedReservation)
                setSelectedReservationId(null)
              }}
            >
              Cancel
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
