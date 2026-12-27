import {
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'

import { AppIcon } from '../../../components/common/AppIcon'
import type {
  DiningTableRecord,
  ReservationRecord,
  TableOrderRecord,
  TableStatus,
  ZoneRecord,
} from '../types'
import {
  chairPositions,
  clamp,
  formatElapsed,
  formatTime,
  serviceStatusFor,
  SERVICE_STATUS_LABELS,
  STATUS_LABELS,
} from '../utils'
import { useMinuteTick } from '../hooks/useMinuteTick'
import { FLOOR_STATUS_META, deriveFloorStatus, minutesSince } from '../tableStatus'
import { ServiceStatusPill } from './StatusPill'

export interface PositionDraft {
  x: number
  y: number
  width: number
  height: number
}

interface FloorPlanProps {
  zones: ZoneRecord[]
  tables: DiningTableRecord[]
  orders: TableOrderRecord[]
  reservations?: ReservationRecord[]
  activeZoneKey: string
  onZoneChange: (key: string) => void
  selectedId: number | null
  onSelect: (id: number) => void
  search: string
  onSearchChange: (value: string) => void
  statusFilters: TableStatus[]
  onToggleStatus: (status: TableStatus) => void
  onClearFilters: () => void
  viewMode: 'floor' | 'list'
  onViewModeChange: (mode: 'floor' | 'list') => void
  zoom: number
  onZoomChange: (zoom: number) => void
  editMode: boolean
  onEditModeChange: (enabled: boolean) => void
  positions: Record<number, PositionDraft>
  onPositionChange: (id: number, position: PositionDraft) => void
  canEdit: boolean
  busy: boolean
  timersEnabled?: boolean
  onAddTable: () => void
  onEditTable: (table: DiningTableRecord) => void
  onDeleteTable: (table: DiningTableRecord) => void
  onManageZones: () => void
  onSaveLayout: () => void
}

const CANVAS_WIDTH = 920
const CANVAS_HEIGHT = 540
const STATUS_ORDER: TableStatus[] = ['available', 'occupied', 'reserved', 'cleaning']

interface DragState {
  id: number
  mode: 'move' | 'resize'
  startX: number
  startY: number
  original: PositionDraft
}

export function FloorPlan({
  zones,
  tables,
  orders,
  reservations = [],
  activeZoneKey,
  onZoneChange,
  selectedId,
  onSelect,
  search,
  onSearchChange,
  statusFilters,
  onToggleStatus,
  onClearFilters,
  viewMode,
  onViewModeChange,
  zoom,
  onZoomChange,
  editMode,
  onEditModeChange,
  positions,
  onPositionChange,
  canEdit,
  busy,
  timersEnabled = false,
  onAddTable,
  onEditTable,
  onDeleteTable,
  onManageZones,
  onSaveLayout,
}: FloorPlanProps) {
  const canvasRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  // The dragged table is local state, so pointer moves re-render only the floor plan.
  const [dragged, setDragged] = useState<(PositionDraft & { id: number }) | null>(null)

  useMinuteTick()
  const activeOrders = useMemo(() => {
    const map = new Map<number, TableOrderRecord>()
    for (const order of orders) {
      if (['new', 'preparing', 'ready'].includes(order.status) && order.tableId !== null) {
        map.set(order.tableId, order)
      }
    }
    return map
  }, [orders])

  const visibleTables = useMemo(() => {
    const term = search.trim().toLowerCase()
    return tables.filter((table) => {
      const matchesZone = table.zoneKey === activeZoneKey
      const matchesStatus = statusFilters.length === 0 || statusFilters.includes(table.status)
      const matchesSearch =
        term === '' ||
        table.number.toLowerCase().includes(term) ||
        (table.waiterName ?? '').toLowerCase().includes(term)
      return matchesZone && matchesStatus && matchesSearch
    })
  }, [activeZoneKey, search, statusFilters, tables])

  const reservationById = useMemo(() => {
    const map = new Map<number, ReservationRecord>()
    for (const r of reservations) map.set(r.id, r)
    return map
  }, [reservations])

  const activeZone = zones.find((zone) => zone.key === activeZoneKey) ?? zones[0]

  function fitToScreen() {
    const width = canvasRef.current?.clientWidth ?? CANVAS_WIDTH
    onZoomChange(clamp(Math.round(((width - 28) / CANVAS_WIDTH) * 100) / 100, 0.5, 1.25))
  }

  function beginDrag(
    event: ReactPointerEvent<HTMLElement>,
    table: DiningTableRecord,
    mode: 'move' | 'resize',
  ) {
    if (!editMode || !canEdit) return
    event.preventDefault()
    event.stopPropagation()
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    const current = positions[table.id] ?? {
      x: table.x,
      y: table.y,
      width: table.width,
      height: table.height,
    }
    dragRef.current = {
      id: table.id,
      mode,
      startX: event.clientX,
      startY: event.clientY,
      original: { ...current },
    }
    onSelect(table.id)
  }

  function moveDrag(event: ReactPointerEvent<HTMLElement>) {
    const drag = dragRef.current
    if (!drag) return
    const deltaX = (event.clientX - drag.startX) / zoom
    const deltaY = (event.clientY - drag.startY) / zoom
    if (drag.mode === 'move') {
      setDragged({
        id: drag.id,
        ...drag.original,
        x: Math.round(clamp(drag.original.x + deltaX, 0, CANVAS_WIDTH - drag.original.width)),
        y: Math.round(clamp(drag.original.y + deltaY, 0, CANVAS_HEIGHT - drag.original.height)),
      })
    } else {
      setDragged({
        id: drag.id,
        ...drag.original,
        width: Math.round(clamp(drag.original.width + deltaX, 56, 260)),
        height: Math.round(clamp(drag.original.height + deltaY, 56, 260)),
      })
    }
  }

  function endDrag() {
    if (dragged) {
      const { id, ...position } = dragged
      onPositionChange(id, position)
      setDragged(null)
    }
    dragRef.current = null
  }

  function handleTableKey(event: ReactKeyboardEvent<HTMLDivElement>, table: DiningTableRecord) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onSelect(table.id)
      return
    }
    if (!editMode || !canEdit) return
    const step = event.shiftKey ? 20 : 5
    const current = positions[table.id] ?? {
      x: table.x,
      y: table.y,
      width: table.width,
      height: table.height,
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      onPositionChange(table.id, { ...current, x: clamp(current.x - step, 0, CANVAS_WIDTH - current.width) })
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      onPositionChange(table.id, {
        ...current,
        x: clamp(current.x + step, 0, CANVAS_WIDTH - current.width),
      })
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      onPositionChange(table.id, { ...current, y: clamp(current.y - step, 0, CANVAS_HEIGHT - current.height) })
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      onPositionChange(table.id, {
        ...current,
        y: clamp(current.y + step, 0, CANVAS_HEIGHT - current.height),
      })
    }
  }

  return (
    <section className="tables-panel tables-floor" aria-label="Floor plan">
      <header className="tables-panel-header tables-floor-header">
        <div>
          <h2>Floor Plan</h2>
          <span>
            {visibleTables.length} of {tables.filter((table) => table.zoneKey === activeZoneKey).length} tables ·{' '}
            {activeZone?.name ?? 'No zone'}
          </span>
        </div>
        <div className="tables-floor-header-actions">
          <button
            type="button"
            className="tables-tool-button"
            onClick={onManageZones}
            disabled={!canEdit}
            title={canEdit ? 'Manage dining areas and section waiters' : 'Sign in with table management access'}
          >
            <AppIcon name="layers" size={14} />
            Areas
          </button>
          <button
            type="button"
            className={`tables-tool-button${editMode ? ' is-active' : ''}`}
            onClick={() => onEditModeChange(!editMode)}
            disabled={!canEdit}
            title={canEdit ? 'Toggle floor plan editor' : 'Sign in with table management access to edit'}
          >
            <AppIcon name="edit" size={14} />
            {editMode ? 'Done' : 'Edit layout'}
          </button>
          <button
            type="button"
            className="tables-primary-button tables-primary-compact"
            onClick={onAddTable}
            disabled={!canEdit}
            title={canEdit ? 'Add a table' : 'Sign in to add tables'}
          >
            <AppIcon name="plus" size={14} /> Table
          </button>
        </div>
      </header>

      <div className="tables-zone-tabs" role="tablist" aria-label="Dining zones">
        {zones.map((zone) => (
          <button
            key={zone.key}
            type="button"
            role="tab"
            aria-selected={zone.key === activeZoneKey}
            className={zone.key === activeZoneKey ? 'is-active' : ''}
            onClick={() => onZoneChange(zone.key)}
          >
            {zone.name}
            <span>{tables.filter((table) => table.zoneKey === zone.key).length}</span>
          </button>
        ))}
      </div>

      <div className="tables-toolbar">
        <label className="tables-floor-search" title="Search tables">
          <AppIcon name="search" size={14} />
          <input
            type="search"
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder="Search table or waiter"
            aria-label="Search tables"
          />
        </label>
        <div className="tables-status-filters" role="group" aria-label="Filter by table status">
          {STATUS_ORDER.map((status) => (
            <button
              key={status}
              type="button"
              className={`tables-status-filter is-${status}${statusFilters.includes(status) ? ' is-active' : ''}`}
              aria-pressed={statusFilters.includes(status)}
              onClick={() => onToggleStatus(status)}
              title={`Filter ${STATUS_LABELS[status]}`}
            >
              <span />
              {STATUS_LABELS[status]}
            </button>
          ))}
          {statusFilters.length > 0 ? (
            <button type="button" className="tables-clear-filter" onClick={onClearFilters} title="Clear filters">
              Clear
            </button>
          ) : null}
        </div>
        <div className="tables-toolbar-divider" />
        <div className="tables-zoom" role="group" aria-label="Zoom controls">
          <button
            type="button"
            onClick={() => onZoomChange(clamp(Math.round((zoom - 0.1) * 10) / 10, 0.5, 1.5))}
            disabled={zoom <= 0.5}
            aria-label="Zoom out"
            title="Zoom out"
          >
            <AppIcon name="minus" size={14} />
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => onZoomChange(clamp(Math.round((zoom + 0.1) * 10) / 10, 0.5, 1.5))}
            disabled={zoom >= 1.5}
            aria-label="Zoom in"
            title="Zoom in"
          >
            <AppIcon name="plus" size={14} />
          </button>
          <button type="button" onClick={() => onZoomChange(1)} aria-label="Reset zoom" title="Reset zoom">
            100%
          </button>
          <button type="button" onClick={fitToScreen} aria-label="Fit floor plan" title="Fit to screen">
            <AppIcon name="fit" size={14} />
          </button>
        </div>
        <div className="tables-view-toggle" role="group" aria-label="View mode">
          <button
            type="button"
            className={viewMode === 'floor' ? 'is-active' : ''}
            onClick={() => onViewModeChange('floor')}
            title="Floor view"
            aria-label="Floor view"
          >
            <AppIcon name="tables" size={14} />
          </button>
          <button
            type="button"
            className={viewMode === 'list' ? 'is-active' : ''}
            onClick={() => onViewModeChange('list')}
            title="List view"
            aria-label="List view"
          >
            <AppIcon name="list" size={14} />
          </button>
        </div>
      </div>

      {editMode ? (
        <div className="tables-editor-bar">
          <AppIcon name="grip" size={14} />
          <span>Drag tables to move, use the corner handle to resize, or focus a table and use arrow keys.</span>
          <button
            type="button"
            className="tables-primary-button tables-primary-compact"
            onClick={onSaveLayout}
            disabled={busy}
            title="Persist floor layout"
          >
            <AppIcon name="check" size={14} /> Save layout
          </button>
        </div>
      ) : null}

      <div className="tables-canvas-wrap" ref={canvasRef}>
        {visibleTables.length === 0 ? (
          <div className="tables-empty">
            <AppIcon name="tables" size={22} />
            <strong>No tables in this view</strong>
            <span>Adjust the zone, search, or status filters.</span>
          </div>
        ) : viewMode === 'list' ? (
          <div className="tables-list-view">
            {visibleTables.map((table) => {
              const order = activeOrders.get(table.id)
              const serviceStatus = serviceStatusFor(table, order)
              return (
                <button
                  key={table.id}
                  type="button"
                  className={`tables-list-row${selectedId === table.id ? ' is-selected' : ''}`}
                  onClick={() => onSelect(table.id)}
                >
                  <span className={`tables-list-dot is-${table.status}`} />
                  <strong>{table.number}</strong>
                  <span>{table.seats} seats</span>
                  <span>{table.waiterName ?? 'No waiter'}</span>
                  <ServiceStatusPill status={serviceStatus} compact />
                  {timersEnabled && table.occupancyStartedAt ? (
                    <span className="tables-timer" title="Seated">
                      <AppIcon name="clock" size={11} /> {formatElapsed(table.occupancyStartedAt)}
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        ) : editMode ? (
          <div
            className="tables-canvas-size"
            style={{ width: CANVAS_WIDTH * zoom, height: CANVAS_HEIGHT * zoom }}
          >
            <div
              className="tables-canvas"
              style={{ width: CANVAS_WIDTH, height: CANVAS_HEIGHT, transform: `scale(${zoom})` }}
            >
              <div className="tables-canvas-grid" aria-hidden="true" />
              {visibleTables.map((table) => {
                const position = (dragged?.id === table.id ? dragged : positions[table.id]) ?? {
                  x: table.x,
                  y: table.y,
                  width: table.width,
                  height: table.height,
                }
                const order = activeOrders.get(table.id)
                const floorStatus = deriveFloorStatus({
                  tableStatus: table.status,
                  guests: table.guests,
                  occupancyStartedAt: table.occupancyStartedAt,
                  order: order ?? null,
                })
                const statusMeta = FLOOR_STATUS_META[floorStatus.key]
                const statusMinutes = minutesSince(floorStatus.since)
                return (
                  <div
                    key={table.id}
                    role="button"
                    tabIndex={0}
                    aria-label={`Table ${table.number}, ${statusMeta.label}, ${table.seats} seats`}
                    aria-pressed={selectedId === table.id}
                    title={`${table.number} · ${statusMeta.label}${table.waiterName ? ` · ${table.waiterName}` : ''}`}
                    className={`tables-table-node is-${table.status} is-${table.shape} is-tone-${statusMeta.tone}${selectedId === table.id ? ' is-selected' : ''}${editMode ? ' is-editable' : ''}`}
                    style={{
                      left: position.x,
                      top: position.y,
                      width: position.width,
                      height: position.height,
                    }}
                    onClick={() => onSelect(table.id)}
                    onKeyDown={(event) => handleTableKey(event, table)}
                    onPointerDown={(event) => beginDrag(event, table, 'move')}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                  >
                    <span className="tables-chairs" aria-hidden="true">
                      {chairPositions(table.shape, table.seats).map((chair, index) => (
                        <span
                          key={index}
                          className="tables-chair"
                          style={{ left: `${chair.x}%`, top: `${chair.y}%` }}
                        />
                      ))}
                    </span>
                    <span className="tables-table-top">
                      <strong>{table.number}</strong>
                      <small className="tables-status-text">{statusMeta.label}</small>
                      {table.guests > 0 || statusMinutes !== null ? (
                        <small className="tables-status-meta">
                          {table.guests > 0 ? `${table.guests}g` : ''}
                          {table.guests > 0 && statusMinutes !== null ? ' · ' : ''}
                          {statusMinutes !== null ? `${statusMinutes}m` : ''}
                        </small>
                      ) : null}
                      {order ? (
                        <span className="tables-order-flag" title={`Active order ${order.orderNo}`}>
                          <AppIcon name="activity" size={10} />
                        </span>
                      ) : null}
                      {!order && table.activeReservationId !== null ? (
                        <span className="tables-order-flag" title={`Reservation #${table.activeReservationId}`}>
                          <AppIcon name="calendar" size={10} />
                        </span>
                      ) : null}
                    </span>
                    {editMode ? (
                      <>
                        <button
                          type="button"
                          className="tables-resize-handle"
                          aria-label={`Resize table ${table.number}`}
                          title="Drag to resize"
                          onPointerDown={(event) => beginDrag(event, table, 'resize')}
                          onPointerMove={moveDrag}
                          onPointerUp={endDrag}
                          onPointerCancel={endDrag}
                          onClick={(event) => event.stopPropagation()}
                        />
                        <span className="tables-node-tools">
                          <button
                            type="button"
                            aria-label={`Edit table ${table.number}`}
                            title="Edit table"
                            onClick={(event) => {
                              event.stopPropagation()
                              onEditTable(table)
                            }}
                          >
                            <AppIcon name="edit" size={11} />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete table ${table.number}`}
                            title="Delete table"
                            onClick={(event) => {
                              event.stopPropagation()
                              onDeleteTable(table)
                            }}
                          >
                            <AppIcon name="trash" size={11} />
                          </button>
                        </span>
                      </>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>
        ) : (
          <div className="tables-grid-view">
            {visibleTables.map((table) => {
              const linkedReservation =
                table.activeReservationId !== null
                  ? reservationById.get(table.activeReservationId) ?? null
                  : null
              const order = activeOrders.get(table.id)
              const serviceStatus = serviceStatusFor(table, order)
              let statusLine: string
              if (serviceStatus === 'reserved') {
                statusLine = linkedReservation
                  ? `${linkedReservation.customerName} · ${formatTime(linkedReservation.reservationAt)}`
                  : table.activeReservationId !== null
                    ? `Res #${table.activeReservationId}`
                    : 'Reserved'
              } else if (serviceStatus === 'cleaning') {
                statusLine = 'Cleaning'
              } else if (serviceStatus === 'free') {
                statusLine = `${table.seats} seats · Free`
              } else if (serviceStatus === 'bill_printed') {
                statusLine = `${SERVICE_STATUS_LABELS.bill_printed} · ${table.waiterName ?? 'Unassigned'}`
              } else if (serviceStatus === 'paid') {
                statusLine = 'Paid · Awaiting cleaning'
              } else {
                const guests = table.guests > 0 ? ` · ${table.guests} guests` : ''
                statusLine = table.waiterName
                  ? `${table.waiterName}${guests}`
                  : `${SERVICE_STATUS_LABELS[serviceStatus]}${guests}`
              }
              const topCount = Math.min(table.seats, 4)
              const botCount = Math.max(0, table.seats - 4)
              return (
                <button
                  key={table.id}
                  type="button"
                  className={[
                    'tables-card',
                    `is-${table.status}`,
                    selectedId === table.id ? 'is-selected' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                  onClick={() => onSelect(table.id)}
                  aria-pressed={selectedId === table.id}
                  aria-label={`Table ${table.number}, ${STATUS_LABELS[table.status]}, ${table.seats} seats`}
                  title={`${table.number} · ${STATUS_LABELS[table.status]}${table.waiterName ? ' · ' + table.waiterName : ''}`}
                >
                  <div className="tables-card-chairs tables-card-chairs-top" aria-hidden="true">
                    {Array.from({ length: topCount }).map((_, i) => (
                      <span key={i} className="tables-card-chair" />
                    ))}
                  </div>
                  <div className="tables-card-body">
                    <strong>{table.number}</strong>
                    <span title={statusLine}>{statusLine}</span>
                    <ServiceStatusPill status={serviceStatus} compact />
                  </div>
                  {botCount > 0 && (
                    <div className="tables-card-chairs tables-card-chairs-bottom" aria-hidden="true">
                      {Array.from({ length: botCount }).map((_, i) => (
                        <span key={i} className="tables-card-chair" />
                      ))}
                    </div>
                  )}
                  {timersEnabled && table.occupancyStartedAt ? (
                    <span className="tables-card-timer" title="Seated timer">
                      <AppIcon name="clock" size={9} /> {formatElapsed(table.occupancyStartedAt)}
                    </span>
                  ) : null}
                  {activeOrders.has(table.id) ? (
                    <span
                      className="tables-card-order-badge"
                      title={`Active order ${activeOrders.get(table.id)?.orderNo ?? ''}`}
                    >
                      <AppIcon name="activity" size={9} />
                    </span>
                  ) : null}
                </button>
              )
            })}
          </div>
        )}
      </div>

      <footer className="tables-legend">
        {STATUS_ORDER.map((status) => (
          <span key={status} className={`tables-legend-item is-${status}`}>
            <span />
            {STATUS_LABELS[status]}
          </span>
        ))}
        <span className="tables-legend-note">
          <AppIcon name="activity" size={11} /> Active order
        </span>
      </footer>
    </section>
  )
}
