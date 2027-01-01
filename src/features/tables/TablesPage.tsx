import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'

import { AppIcon } from '../../components/common/AppIcon'
import { usingBrowserMock } from '../../services/ipc'
import type { AuthIdentity } from '../../types/electron-api'
import type { AppView } from '../shell/navigation'
import {
  CatalogPickerDialog,
  ConfirmDialog,
  MergeDialog,
  ReservationDialog,
  SplitDialog,
  TableDialog,
  TableSelectionDialog,
  ZoneDialog,
} from './components/Dialogs'
import { FloorPlan, type PositionDraft } from './components/FloorPlan'
import { ReservationsPanel } from './components/ReservationsPanel'
import { TableDetails } from './components/TableDetails'
import { WaiterTableSheet } from './components/WaiterTableSheet'
import { useTablesData } from './hooks/useTablesData'
import { FLOOR_STATUS_META, deriveFloorStatus } from './tableStatus'
import * as api from './services/tablesApi'
import type {
  DiningTableRecord,
  ReservationRecord,
  SplitBillInput,
  TableFormInput,
  TableMergeRecord,
  TableOrderRecord,
  TableStatus,
  ToastMessage,
  ZoneFormInput,
} from './types'
import { STATUS_LABELS } from './utils'
import { useProductCatalog } from '../pos/hooks/useProductCatalog'
import './tables.css'
import './waiter.css'
import './tables-solid.css'

interface TablesPageProps {
  token: string | null
  identity: AuthIdentity | null
  onNavigate: (view: AppView, module?: string) => void
  onRequestSignIn: () => void
  initialStatus?: string | null
  focusReservations?: boolean
  timersEnabled?: boolean
  minChargeEnabled?: boolean
}

type ModalState =
  | { kind: 'table'; table: DiningTableRecord | null }
  | { kind: 'zones' }
  | { kind: 'reservation'; reservation?: ReservationRecord | null }
  | { kind: 'transfer'; table: DiningTableRecord }
  | { kind: 'merge'; table: DiningTableRecord }
  | { kind: 'split'; order: TableOrderRecord }
  | { kind: 'catalog'; order: TableOrderRecord }
  | { kind: 'assign'; reservation: ReservationRecord }
  | {
      kind: 'confirm'
      title: string
      message: string
      confirmLabel: string
      action: () => Promise<void>
    }
  | null

const EMPTY_PERMISSIONS: string[] = []

/** Loads the menu only while the picker is open. */
function MenuPicker({ token, ...props }: { token: string | null } & Omit<ComponentProps<typeof CatalogPickerDialog>, 'products'>) {
  const { products } = useProductCatalog(token)
  return <CatalogPickerDialog {...props} products={products.filter((product) => !product.isSoldOut)} />
}

function positionsFrom(tables: DiningTableRecord[]): Record<number, PositionDraft> {
  return Object.fromEntries(
    tables.map((table) => [
      table.id,
      { x: table.x, y: table.y, width: table.width, height: table.height },
    ]),
  )
}

export function TablesPage({
  token,
  identity,
  onNavigate,
  onRequestSignIn,
  initialStatus,
  focusReservations = false,
  timersEnabled = false,
  minChargeEnabled = false,
}: TablesPageProps) {
  const { snapshot, loading, busy, error, load, mutate, clearError } = useTablesData(token)
  const [zoneKey, setZoneKey] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [myTablesOnly, setMyTablesOnly] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilters, setStatusFilters] = useState<TableStatus[]>(() => {
    const status = initialStatus as TableStatus
    return initialStatus && STATUS_LABELS[status] ? [status] : []
  })
  const [viewMode, setViewMode] = useState<'floor' | 'list'>('floor')
  const [zoom, setZoom] = useState(0.9)
  const [editMode, setEditMode] = useState(false)
  const [positions, setPositions] = useState<Record<number, PositionDraft>>({})
  const [modal, setModal] = useState<ModalState>(null)
  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const toastId = useRef(0)

  // Browser-only demo mode keeps the sample-data page interactive in `npm run dev`.
  // In Electron, a missing session is preview mode: read-only, with a sign-in prompt.
  const isDemoMode = usingBrowserMock()
  const permissions = identity?.permissions ?? EMPTY_PERMISSIONS
  const canManage = isDemoMode || permissions.includes('tables.manage')
  const canOperate = isDemoMode || canManage || permissions.includes('tables.operate')
  const canAssignWaiter = isDemoMode || canManage || permissions.includes('tables.assign_waiter')
  const canReserve = isDemoMode || permissions.includes('reservations.manage')
  const canPrint = canOperate
  const signedIn = isDemoMode || (token !== null && identity !== null)

  const pushToast = useCallback((tone: ToastMessage['tone'], message: string) => {
    toastId.current += 1
    setToasts((current) => [...current, { id: toastId.current, tone, message }])
  }, [])

  useEffect(() => {
    if (toasts.length === 0) return
    const timer = window.setTimeout(() => {
      setToasts((current) => current.slice(1))
    }, 4500)
    return () => window.clearTimeout(timer)
  }, [toasts])

  const activeZoneKey = zoneKey || snapshot?.zones[0]?.key || ''
  const defaultTable =
    snapshot?.tables.find((table) => table.status === 'occupied') ?? snapshot?.tables[0] ?? null
  const selectedTable = snapshot?.tables.find((table) => table.id === selectedId) ?? defaultTable
  const effectiveSelectedId = selectedTable?.id ?? null
  const effectivePositions = useMemo(
    () => (editMode ? positions : positionsFrom(snapshot?.tables ?? [])),
    [editMode, positions, snapshot?.tables],
  )

  const activeOrders = useMemo(() => {
    const map = new Map<number, TableOrderRecord>()
    for (const order of snapshot?.orders ?? []) {
      if (['new', 'preparing', 'ready'].includes(order.status) && order.tableId !== null) {
        map.set(order.tableId, order)
      }
    }
    return map
  }, [snapshot?.orders])

  const activeOrderFor = useCallback(
    (tableId: number) => activeOrders.get(tableId) ?? null,
    [activeOrders],
  )

  // One derived status per table (color is never the only signal).
  const floorStatuses = useMemo(() => {
    const map = new Map<number, ReturnType<typeof deriveFloorStatus>>()
    for (const table of snapshot?.tables ?? []) {
      map.set(
        table.id,
        deriveFloorStatus({
          tableStatus: table.status,
          guests: table.guests,
          occupancyStartedAt: table.occupancyStartedAt,
          order: activeOrderFor(table.id),
        }),
      )
    }
    return map
  }, [snapshot?.tables, activeOrderFor])

  const statusCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const status of floorStatuses.values()) {
      counts.set(status.key, (counts.get(status.key) ?? 0) + 1)
    }
    return counts
  }, [floorStatuses])

  const myTableCount = useMemo(
    () =>
      identity
        ? (snapshot?.tables ?? []).filter((table) => table.waiterUserId === identity.userId).length
        : 0,
    [snapshot?.tables, identity],
  )

  const floorTables = useMemo(() => {
    const tables = snapshot?.tables ?? []
    if (!myTablesOnly || !identity) return tables
    return tables.filter((table) => table.waiterUserId === identity.userId)
  }, [snapshot?.tables, myTablesOnly, identity])

  const requireWrite = useCallback(
    (permission: string, work: () => Promise<unknown>, success: string, close = true) => {
      if (!signedIn || (!isDemoMode && !permissions.includes(permission))) {
        pushToast('info', 'Sign in with the required access to manage tables.')
        onRequestSignIn()
        return
      }
      void mutate(work).then((result) => {
        if (result.ok) {
          if (close) setModal(null)
          pushToast('success', success)
        } else {
          pushToast('error', result.error ?? 'Unable to save changes.')
        }
      })
    },
    [isDemoMode, mutate, onRequestSignIn, permissions, pushToast, signedIn],
  )

  function toggleStatus(status: TableStatus) {
    setStatusFilters((current) =>
      current.includes(status) ? current.filter((item) => item !== status) : [...current, status],
    )
  }

  function openEditor() {
    if (!canManage) {
      pushToast('info', 'Sign in with table management access to edit the floor plan.')
      onRequestSignIn()
      return
    }
    if (!snapshot) return
    setPositions(positionsFrom(snapshot.tables))
    setEditMode(true)
  }

  async function saveLayout() {
    if (!canManage || (!isDemoMode && !token)) {
      pushToast('info', 'Sign in with table management access to save the floor plan.')
      onRequestSignIn()
      return
    }
    const result = await mutate(() =>
      api.saveTableLayout(
        token ?? 'demo',
        Object.entries(positions).map(([id, position]) => ({ id: Number(id), ...position })),
      ),
    )
    if (result.ok) {
      setEditMode(false)
      pushToast('success', 'Floor layout saved.')
    } else {
      pushToast('error', result.error ?? 'Unable to save the floor layout.')
    }
  }

  const transferCandidates = useMemo(
    () =>
      (snapshot?.tables ?? []).filter(
        (table) =>
          table.status === 'available' &&
          table.activeReservationId === null &&
          !activeOrders.has(table.id),
      ),
    [activeOrders, snapshot?.tables],
  )

  function mergeCandidates(table: DiningTableRecord) {
    return (snapshot?.tables ?? []).filter(
      (candidate) =>
        candidate.id !== table.id &&
        activeOrders.has(candidate.id) &&
        !activeOrders.get(candidate.id)?.isSplit &&
        activeOrders.get(candidate.id)?.mergedIntoOrderId === null,
    )
  }

  function assignCandidates(reservation: ReservationRecord) {
    return (snapshot?.tables ?? []).filter(
      (table) =>
        (table.status === 'available' ||
          (table.status === 'reserved' && table.activeReservationId === null)) &&
        table.activeReservationId === null &&
        !activeOrders.has(table.id) &&
        table.seats >= reservation.guests,
    )
  }

  function openOrder(table: DiningTableRecord) {
    const reservation = snapshot?.reservations.find((item) => item.id === table.activeReservationId)
    requireWrite(
      'tables.operate',
      () =>
        api.openTableOrder(token!, {
          tableId: table.id,
          customerId: reservation?.customerId ?? null,
          reservationId: reservation?.id ?? null,
          guests: table.guests > 0 ? table.guests : reservation?.guests ?? 1,
          note: '',
        }),
      `Order opened for ${table.number}.`,
      false,
    )
  }

  function printBill(order: TableOrderRecord) {
    if (!signedIn || !canPrint) {
      pushToast('info', 'Sign in with table service access to print a bill.')
      onRequestSignIn()
      return
    }
    void mutate(() => api.printOrderBill(token!, order.id)).then((result) => {
      if (result.ok) {
        pushToast('success', `${order.orderNo} marked Bill Printed.`)
        window.setTimeout(() => window.print(), 80)
      } else {
        pushToast('error', result.error ?? 'Unable to print the bill.')
      }
    })
  }

  function sendToKds(order: TableOrderRecord) {
    if (!signedIn || !canOperate) {
      pushToast('info', 'Sign in with table service access to send orders to KDS.')
      onRequestSignIn()
      return
    }
    void mutate(() => api.sendOrderToKds(token!, order.id)).then((result) => {
      if (result.ok) {
        pushToast('success', `${order.orderNo} sent to KDS.`)
      } else {
        pushToast('error', result.error ?? 'Unable to send order to KDS.')
      }
    })
  }

  function addLine(
    order: TableOrderRecord,
    line: { name: string; unitPrice: number; quantity: number; modifier: string | null; productId?: string | null },
  ) {
    void requireWrite(
      'tables.operate',
      () => api.addOrderLine(token!, order.id, line),
      `Item added to ${order.orderNo}.`,
      false,
    )
  }

  function updateLineQty(order: TableOrderRecord, lineId: number, quantity: number) {
    void requireWrite(
      'tables.operate',
      () => api.updateOrderLine(token!, order.id, lineId, { quantity }),
      `Order ${order.orderNo} updated.`,
      false,
    )
  }

  function removeLine(order: TableOrderRecord, lineId: number) {
    void requireWrite(
      'tables.operate',
      () => api.removeOrderLine(token!, order.id, lineId),
      `Item removed from ${order.orderNo}.`,
      false,
    )
  }

  function saveOrderNote(order: TableOrderRecord, note: string | null) {
    void requireWrite(
      'tables.operate',
      () => api.setOrderNote(token!, order.id, note),
      `Note saved for ${order.orderNo}.`,
      false,
    )
  }

  function settle(order: TableOrderRecord) {
    setModal({
      kind: 'confirm',
      title: 'Settle bill',
      message: `Settle ${order.orderNo}? This will mark the order as paid and move the table to cleaning.`,
      confirmLabel: 'Settle bill',
      action: async () => {
        await api.settleOrder(token!, order.id)
      },
    })
  }

  function activeMergeFor(table: DiningTableRecord | null): TableMergeRecord | null {
    if (!table) return null
    return (
      snapshot?.merges.find(
        (merge) => merge.status === 'active' && merge.tableIds.includes(table.id),
      ) ?? null
    )
  }

  return (
    <div className="tables-page">
      <header className="tables-page-header">
        <div>
          <span className="tables-page-eyebrow">Operations</span>
          <h1>Tables &amp; Floor Plan</h1>
          <span className="tables-page-subtitle">
            Live seating, reservations and table service from the restaurant database.
          </span>
        </div>
        <div className="tables-header-actions">
          {snapshot ? (
            <div className="tables-summary" aria-label="Table summary">
              <span className="is-total">
                <strong>{snapshot.summary.total}</strong>
                Tables
              </span>
              <span className="is-available">
                <strong>{snapshot.summary.available}</strong>
                Available
              </span>
              <span className="is-occupied">
                <strong>{snapshot.summary.occupied}</strong>
                Occupied
              </span>
              <span className="is-reserved">
                <strong>{snapshot.summary.reserved}</strong>
                Reserved
              </span>
              <span className="is-cleaning">
                <strong>{snapshot.summary.cleaning}</strong>
                Cleaning
              </span>
            </div>
          ) : null}
          <button
            type="button"
            className={`tables-secondary-button${myTablesOnly ? ' is-active' : ''}`}
            aria-pressed={myTablesOnly}
            onClick={() => setMyTablesOnly((value) => !value)}
            title="Show only tables assigned to me"
          >
            <AppIcon name="users" size={14} /> My tables{myTableCount > 0 ? ` (${myTableCount})` : ''}
          </button>
          <button
            type="button"
            className="tables-icon-button"
            onClick={() => void load()}
            disabled={loading}
            aria-label="Refresh tables"
            title="Refresh tables"
          >
            <AppIcon name="refresh" size={16} />
          </button>
          {!signedIn ? (
            <button type="button" className="tables-secondary-button" onClick={onRequestSignIn}>
              <AppIcon name="signIn" size={14} /> Sign in to manage
            </button>
          ) : null}
        </div>
      </header>

      <div className="tables-status-strip" aria-label="Tables by status">
        {Object.values(FLOOR_STATUS_META).map((meta) => (
          <span key={meta.key} className={`tables-status-chip is-tone-${meta.tone}`}>
            <span className="tables-status-dot" aria-hidden="true" />
            {meta.label}
            <strong>{statusCounts.get(meta.key) ?? 0}</strong>
          </span>
        ))}
      </div>

      {!signedIn ? (
        <div className="tables-notice" role="status">
          <AppIcon name="info" size={14} />
          <span>
            Preview mode shows live SQLite data. Sign in to create reservations, open orders and edit the floor plan.
          </span>
          <button type="button" onClick={onRequestSignIn}>
            Sign in
          </button>
        </div>
      ) : null}

      {error ? (
        <div className="tables-alert" role="alert">
          <AppIcon name="info" size={14} />
          <span>{error}</span>
          <button type="button" onClick={clearError} aria-label="Dismiss error">
            <AppIcon name="close" size={13} />
          </button>
        </div>
      ) : null}

      {loading && !snapshot ? (
        <div className="tables-loading" role="status" aria-live="polite">
          <span className="tables-loading-spinner" />
          Loading floor plan…
        </div>
      ) : snapshot ? (
        <div
          className={`tables-workspace${focusReservations ? ' is-reservations-focused' : ''}${canManage ? '' : ' is-waiter'}`}
        >
          {focusReservations || canManage ? (
          <ReservationsPanel
            reservations={snapshot.reservations}
            tables={snapshot.tables}
            canManage={canReserve}
            onNew={() => setModal({ kind: 'reservation' })}
            onEdit={(reservation) => setModal({ kind: 'reservation', reservation })}
            onAssign={(reservation) => setModal({ kind: 'assign', reservation })}
            onCheckIn={(reservation) =>
              requireWrite(
                'reservations.manage',
                () => api.checkInReservation(token!, reservation.id),
                `${reservation.customerName} checked in.`,
              )
            }
            onSeat={(reservation) =>
              requireWrite(
                'reservations.manage',
                () => api.seatReservation(token!, reservation.id),
                `${reservation.customerName} seated.`,
              )
            }
            onComplete={(reservation) =>
              requireWrite(
                'reservations.manage',
                () => api.completeReservation(token!, reservation.id),
                `Reservation for ${reservation.customerName} completed.`,
              )
            }
            onCancel={(reservation) =>
              setModal({
                kind: 'confirm',
                title: 'Cancel reservation',
                message: `Cancel the reservation for ${reservation.customerName}?`,
                confirmLabel: 'Cancel reservation',
                action: async () => {
                  await api.cancelReservation(token!, reservation.id)
                },
              })
            }
          />
          ) : null}

          <FloorPlan
            zones={snapshot.zones.filter((zone) => !zone.isArchived)}
            tables={floorTables}
            orders={snapshot.orders}
            reservations={snapshot.reservations}
            activeZoneKey={activeZoneKey}
            onZoneChange={setZoneKey}
            selectedId={effectiveSelectedId}
            onSelect={(id) => {
              setSelectedId(id)
              setSheetOpen(id !== null)
            }}
            search={search}
            onSearchChange={setSearch}
            statusFilters={statusFilters}
            onToggleStatus={toggleStatus}
            onClearFilters={() => setStatusFilters([])}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            zoom={zoom}
            onZoomChange={setZoom}
            editMode={editMode}
            onEditModeChange={(enabled) => (enabled ? openEditor() : setEditMode(false))}
            positions={effectivePositions}
            onPositionChange={(id, position) =>
              setPositions((current) => ({ ...current, [id]: position }))
            }
            canEdit={canManage}
            busy={busy}
            timersEnabled={timersEnabled}
            onAddTable={() => setModal({ kind: 'table', table: null })}
            onEditTable={(table) => setModal({ kind: 'table', table })}
            onManageZones={() => setModal({ kind: 'zones' })}
            onDeleteTable={(table) =>
              setModal({
                kind: 'confirm',
                title: `Delete table ${table.number}`,
                message: `Remove ${table.number} from the floor plan? Active orders and reservations must be moved first.`,
                confirmLabel: 'Delete table',
                action: async () => {
                  await api.deleteTable(token!, table.id)
                  setSelectedId(null)
                },
              })
            }
            onSaveLayout={saveLayout}
          />

          {canManage ? (
          <TableDetails
            token={token}
            table={selectedTable}
            orders={snapshot.orders}
            reservations={snapshot.reservations}
            activities={snapshot.activities}
            staff={snapshot.staff}
            activeMerge={activeMergeFor(selectedTable)}
            canManage={canManage && !editMode}
            canOperate={canOperate && !editMode}
            canAssignWaiter={canAssignWaiter && !editMode}
            canPrint={canPrint}
            timersEnabled={timersEnabled}
            minChargeEnabled={minChargeEnabled}
            busy={busy}
            onNavigate={onNavigate}
            onEdit={(table) => setModal({ kind: 'table', table })}
            onOpenOrder={openOrder}
            onAdvanceOrder={(order, status) => {
              if (status === 'cancelled') {
                setModal({
                  kind: 'confirm',
                  title: `Cancel order ${order.orderNo}`,
                  message: `Cancel ${order.orderNo}? The order is closed and the table stays occupied until you set its status.`,
                  confirmLabel: 'Cancel order',
                  action: async () => {
                    await api.advanceOrder(token!, order.id, status)
                  },
                })
                return
              }
              requireWrite(
                'tables.operate',
                () => api.advanceOrder(token!, order.id, status),
                `${order.orderNo} updated.`,
              )
            }}
            onReopenOrder={(order) =>
              requireWrite(
                'billing.reopen',
                () => api.reopenOrder(token!, order.id),
                `${order.orderNo} reopened.`,
              )
            }
            onTransfer={(table) => setModal({ kind: 'transfer', table })}
            onMerge={(table) => setModal({ kind: 'merge', table })}
            onSplit={(order) => setModal({ kind: 'split', order })}
            onStatus={(table, status) =>
              requireWrite(
                'tables.manage',
                () => api.setTableStatus(token!, table.id, status),
                `${table.number} marked ${STATUS_LABELS[status].toLowerCase()}.`,
              )
            }
            onAssignWaiter={(table, userId) =>
              requireWrite(
                'tables.assign_waiter',
                () => api.assignTableWaiter(token!, table.id, userId),
                userId === null
                  ? `${table.number} waiter cleared.`
                  : `${table.number} assigned to ${snapshot?.staff.find((member) => member.id === userId)?.fullName ?? 'waiter'}.`,
                false,
              )
            }
            onSetGuests={(table, guests) =>
              requireWrite(
                'tables.operate',
                () => api.setTableGuests(token!, table.id, guests),
                `${table.number} set to ${guests} guest${guests === 1 ? '' : 's'}.`,
                false,
              )
            }
            onPrintBill={printBill}
            onSendToKds={sendToKds}
            onAddLine={addLine}
            onAddFromCatalog={(order) => setModal({ kind: 'catalog', order })}
            onUpdateLineQty={updateLineQty}
            onRemoveLine={removeLine}
            onSetNote={saveOrderNote}
            onSettle={settle}
            onUnmerge={(merge) =>
              setModal({
                kind: 'confirm',
                title: `Unmerge ${merge.mergeNo}`,
                message:
                  'Restore the original orders for each table? The merged bill is closed and cannot be paid afterwards.',
                confirmLabel: 'Unmerge tables',
                action: async () => {
                  await api.unmergeTables(token!, merge.id)
                },
              })
            }
          />
          ) : null}

          {!canManage && sheetOpen && selectedTable ? (
            <WaiterTableSheet
              token={token ?? ''}
              table={selectedTable}
              order={activeOrderFor(selectedTable.id)}
              status={floorStatuses.get(selectedTable.id) ?? null}
              canOperate={canOperate}
              onClose={() => setSheetOpen(false)}
              onChanged={() => void load()}
            />
          ) : null}
        </div>
      ) : (
        <div className="tables-empty">
          <AppIcon name="tables" size={24} />
          <strong>Floor plan unavailable</strong>
          <button type="button" className="tables-secondary-button" onClick={() => void load()}>
            Try again
          </button>
        </div>
      )}

      <div className="tables-toast-stack" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`tables-toast is-${toast.tone}`}>
            <AppIcon name={toast.tone === 'error' ? 'info' : 'check'} size={14} />
            <span>{toast.message}</span>
          </div>
        ))}
      </div>

      {modal?.kind === 'zones' ? (
        <ZoneDialog
          zones={snapshot?.zones ?? []}
          staff={snapshot?.staff ?? []}
          waiterSections={snapshot?.waiterSections ?? []}
          canAssignWaiter={canAssignWaiter}
          busy={busy}
          onClose={() => setModal(null)}
          onSave={(input: ZoneFormInput) =>
            requireWrite(
              'tables.manage',
              () =>
                input.id
                  ? api.updateZone(token!, input)
                  : api.createZone(token!, input),
              input.id ? `Area ${input.name} updated.` : `Area ${input.name} added.`,
              false,
            )
          }
          onDelete={(zone) =>
            setModal({
              kind: 'confirm',
              title: `Delete ${zone.name}`,
              message: `Delete the ${zone.name} area? Move its tables to another area first.`,
              confirmLabel: 'Delete area',
              action: async () => {
                await api.deleteZone(token!, zone.id)
              },
            })
          }
          onArchive={(zone, archived) =>
            requireWrite(
              'tables.manage',
              () => api.archiveZone(token!, zone.id, archived),
              archived ? `${zone.name} archived.` : `${zone.name} restored.`,
              false,
            )
          }
          onAssignWaiter={(zone, userId) =>
            requireWrite(
              'tables.assign_waiter',
              () => api.assignZoneWaiter(token!, zone.id, userId),
              userId === null
                ? `${zone.name} section waiter cleared.`
                : `${zone.name} assigned to ${snapshot?.staff.find((member) => member.id === userId)?.fullName ?? 'waiter'}.`,
              false,
            )
          }
        />
      ) : null}

      {modal?.kind === 'table' ? (
        <TableDialog
          table={modal.table}
          zones={snapshot?.zones ?? []}
          staff={snapshot?.staff ?? []}
          tableCount={snapshot?.tables.length ?? 0}
          minChargeEnabled={minChargeEnabled}
          busy={busy}
          onClose={() => setModal(null)}
          onSave={(input: TableFormInput) =>
            requireWrite(
              'tables.manage',
              () =>
                modal.table
                  ? api.updateTable(token!, input)
                  : api.createTable(token!, input),
              modal.table ? `Table ${input.number} updated.` : `Table ${input.number} added.`,
            )
          }
        />
      ) : null}

      {modal?.kind === 'reservation' ? (
        <ReservationDialog
          reservation={modal.reservation ?? null}
          customers={snapshot?.customers ?? []}
          tables={snapshot?.tables ?? []}
          zones={snapshot?.zones ?? []}
          busy={busy}
          onClose={() => setModal(null)}
          onSave={(input) =>
            modal.reservation
              ? requireWrite(
                  'reservations.manage',
                  () => api.updateReservation(token!, { ...input, id: modal.reservation!.id }),
                  `Reservation for ${input.customerName} updated.`,
                )
              : requireWrite(
                  'reservations.manage',
                  () => api.createReservation(token!, input),
                  `Reservation for ${input.customerName} created.`,
                )
          }
        />
      ) : null}

      {modal?.kind === 'transfer' ? (
        <TableSelectionDialog
          title="Transfer table"
          subtitle="The active order moves with the guest"
          sourceLabel={`Transfer order from ${modal.table.number}`}
          candidates={transferCandidates}
          busy={busy}
          onClose={() => setModal(null)}
          onConfirm={(tableId) =>
            requireWrite(
              'tables.operate',
              () => api.transferTable(token!, modal.table.id, tableId),
              `Order transferred to ${snapshot?.tables.find((table) => table.id === tableId)?.number ?? 'new table'}.`,
            )
          }
        />
      ) : null}

      {modal?.kind === 'merge' ? (
        <MergeDialog
          primary={modal.table}
          candidates={mergeCandidates(modal.table)}
          busy={busy}
          onClose={() => setModal(null)}
          onConfirm={(tableIds) =>
            requireWrite(
              'tables.manage',
              () => api.mergeTables(token!, modal.table.id, tableIds),
              `Orders merged onto ${modal.table.number}.`,
            )
          }
        />
      ) : null}

      {modal?.kind === 'catalog' ? (
        <MenuPicker
          token={token}
          busy={busy}
          onClose={() => setModal(null)}
          onPick={(item) =>
            requireWrite(
              'tables.operate',
              () => api.addOrderLine(token!, modal.order.id, item),
              `${item.name} added to ${modal.order.orderNo}.`,
            )
          }
        />
      ) : null}

      {modal?.kind === 'split' ? (
        <SplitDialog
          order={modal.order}
          busy={busy}
          onClose={() => setModal(null)}
          onConfirm={(splits: SplitBillInput) =>
            requireWrite(
              'tables.manage',
              () => api.splitBill(token!, modal.order.id, splits),
              `Bill split created.`,
            )
          }
        />
      ) : null}

      {modal?.kind === 'assign' ? (
        <TableSelectionDialog
          title="Assign reservation"
          subtitle={`${modal.reservation.customerName} · ${modal.reservation.guests} guests`}
          sourceLabel={`Reservation for ${modal.reservation.customerName}`}
          candidates={assignCandidates(modal.reservation)}
          busy={busy}
          onClose={() => setModal(null)}
          onConfirm={(tableId) =>
            requireWrite(
              'reservations.manage',
              () => api.assignReservation(token!, modal.reservation.id, tableId),
              `Reservation assigned to ${snapshot?.tables.find((table) => table.id === tableId)?.number ?? 'table'}.`,
            )
          }
        />
      ) : null}

      {modal?.kind === 'confirm' ? (
        <ConfirmDialog
          title={modal.title}
          message={modal.message}
          confirmLabel={modal.confirmLabel}
          busy={busy}
          onClose={() => setModal(null)}
          onConfirm={() => {
            if (!signedIn) {
              pushToast('info', 'Sign in to make changes.')
              onRequestSignIn()
              return
            }
            void mutate(modal.action).then((result) => {
              if (result.ok) {
                setModal(null)
                pushToast('success', 'Change saved.')
              } else {
                pushToast('error', result.error ?? 'Unable to save changes.')
              }
            })
          }}
        />
      ) : null}
    </div>
  )
}
