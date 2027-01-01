import { useMemo, useState } from 'react'

import { AppIcon, type AppIconName } from '../../../components/common/AppIcon'
import type { AppView } from '../../shell/navigation'
import type {
  DiningTableRecord,
  ReservationRecord,
  TableActivityRecord,
  TableMergeRecord,
  TableOrderRecord,
  TableStaffRecord,
  TableStatus,
} from '../types'
import {
  formatCurrency,
  formatDateTime,
  formatElapsed,
  formatTime,
  lineTotal,
  orderSubtotal,
  orderTotal,
  serviceStatusFor,
  SERVICE_STATUS_LABELS,
  STATUS_LABELS,
  TABLE_STATUSES,
} from '../utils'
import { useMinuteTick } from '../hooks/useMinuteTick'
import { useProductCatalog } from '../../pos/hooks/useProductCatalog'
import { ServiceStatusPill, StatusPill } from './StatusPill'

type DetailsTab = 'order' | 'details' | 'history'

interface TableDetailsProps {
  token: string | null
  table: DiningTableRecord | null
  orders: TableOrderRecord[]
  reservations: ReservationRecord[]
  activities: TableActivityRecord[]
  staff: TableStaffRecord[]
  activeMerge: TableMergeRecord | null
  canManage: boolean
  canOperate: boolean
  canAssignWaiter: boolean
  canPrint: boolean
  timersEnabled: boolean
  minChargeEnabled: boolean
  busy: boolean
  onNavigate: (view: AppView, module?: string) => void
  onEdit: (table: DiningTableRecord) => void
  onOpenOrder: (table: DiningTableRecord) => void
  onAdvanceOrder: (order: TableOrderRecord, status: string) => void
  onReopenOrder: (order: TableOrderRecord) => void
  onTransfer: (table: DiningTableRecord) => void
  onMerge: (table: DiningTableRecord) => void
  onSplit: (order: TableOrderRecord) => void
  onStatus: (table: DiningTableRecord, status: TableStatus) => void
  onAssignWaiter: (table: DiningTableRecord, userId: number | null) => void
  onSetGuests: (table: DiningTableRecord, guests: number) => void
  onPrintBill: (order: TableOrderRecord) => void
  onSendToKds: (order: TableOrderRecord) => void
  onAddLine: (order: TableOrderRecord, line: { name: string; unitPrice: number; quantity: number; modifier: string | null; productId?: string | null }) => void
  onAddFromCatalog: (order: TableOrderRecord) => void
  onUpdateLineQty: (order: TableOrderRecord, lineId: number, quantity: number) => void
  onRemoveLine: (order: TableOrderRecord, lineId: number) => void
  onSetNote: (order: TableOrderRecord, note: string | null) => void
  onSettle: (order: TableOrderRecord) => void
  onUnmerge: (merge: TableMergeRecord) => void
}

const TABS: Array<{ key: DetailsTab; label: string }> = [
  { key: 'order', label: 'Current Order' },
  { key: 'history', label: 'History' },
  { key: 'details', label: 'Details' },
]

const NEXT_STATUS: Record<string, { label: string; status: string; icon: AppIconName }[]> = {
  new: [
    { label: 'Start Preparing', status: 'preparing', icon: 'bolt' },
    { label: 'Mark Ready', status: 'ready', icon: 'check' },
    { label: 'Complete', status: 'completed', icon: 'receipt' },
    { label: 'Cancel', status: 'cancelled', icon: 'close' },
  ],
  preparing: [
    { label: 'Mark Ready', status: 'ready', icon: 'check' },
    { label: 'Complete', status: 'completed', icon: 'receipt' },
  ],
  ready: [
    { label: 'Complete', status: 'completed', icon: 'receipt' },
    { label: 'Cancel', status: 'cancelled', icon: 'close' },
  ],
}

const ORDER_STATUS_LABELS: Record<string, string> = {
  new: 'New order',
  preparing: 'Preparing in kitchen',
  ready: 'Ready to serve',
  completed: 'Completed',
  cancelled: 'Cancelled',
}


export function TableDetails({
  token,
  table,
  orders,
  reservations,
  activities: _activities,
  staff,
  activeMerge,
  canManage,
  canOperate,
  canAssignWaiter,
  canPrint,
  timersEnabled,
  minChargeEnabled,
  busy,
  onNavigate,
  onEdit,
  onOpenOrder,
  onAdvanceOrder,
  onReopenOrder,
  onTransfer,
  onMerge,
  onSplit,
  onStatus,
  onAssignWaiter,
  onSetGuests,
  onPrintBill,
  onSendToKds,
  onAddLine,
  onAddFromCatalog,
  onUpdateLineQty,
  onRemoveLine,
  onSetNote,
  onSettle,
  onUnmerge,
}: TableDetailsProps) {
  const [tab, setTab] = useState<DetailsTab>('order')

  useMinuteTick()
  const tableOrders = useMemo(
    () => orders.filter((order) => order.tableId === table?.id),
    [orders, table?.id],
  )
  const activeOrder = tableOrders.find((order) =>
    ['new', 'preparing', 'ready'].includes(order.status),
  )
  const recentOrder = activeOrder ?? tableOrders[0] ?? null
  void _activities
  const tableReservation = reservations.find(
    (reservation) => reservation.id === table?.activeReservationId,
  )
  const [itemQuery, setItemQuery] = useState('')
  const [itemDropdownOpen, setItemDropdownOpen] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState<{
    id: string
    name: string
    price: number
    category: string
  } | null>(null)
  const [newItemQty, setNewItemQty] = useState(1)
  const [noteDraft, setNoteDraft] = useState<string | null>(null)
  const { menuProducts, loading: menuLoading } = useProductCatalog(token)
  const menuOptions = useMemo(
    () =>
      menuProducts
        .filter((product) => !product.isArchived)
        .map((product) => ({
          id: product.uid,
          numericId: product.id,
          name: product.name,
          price: product.effectivePrice ?? product.price,
          category: product.categoryLabel || product.categoryKey,
          code: product.code,
          available: product.isAvailable && !product.isSoldOut,
        })),
    [menuProducts],
  )
  const filteredOptions = useMemo(() => {
    const query = itemQuery.trim().toLowerCase()
    if (!query) return menuOptions
    return menuOptions.filter(
      (option) =>
        option.name.toLowerCase().includes(query) ||
        option.category.toLowerCase().includes(query) ||
        option.code.toLowerCase().includes(query),
    )
  }, [menuOptions, itemQuery])
  const orderProductIds = useMemo(
    () => new Set((activeOrder?.lines ?? []).map((line) => line.productId).filter(Boolean).map(String)),
    [activeOrder],
  )
  const serviceStatus = table ? serviceStatusFor(table, activeOrder) : null
  const sectionWaiterId =
    table !== null
      ? staff.find((member) => member.id === table.waiterUserId)?.id ?? table.waiterUserId
      : null

  if (!table) {
    return (
      <section className="tables-panel tables-details" aria-label="Table details">
        <div className="tables-empty">
          <AppIcon name="tables" size={22} />
          <strong>Select a table</strong>
          <span>Choose a table from the floor plan to see its order and history.</span>
        </div>
      </section>
    )
  }

  return (
    <section className="tables-panel tables-details" aria-label="Table details">
      <header className="tables-panel-header tables-details-header">
        <div>
          <span className="tables-eyebrow">Selected table</span>
          <h2>
            {table.number}
            <StatusPill status={table.status} compact />
            {serviceStatus ? <ServiceStatusPill status={serviceStatus} compact /> : null}
          </h2>
          <span>
            {table.zoneName} · {table.guests} / {table.seats} guests
            {table.waiterName ? ` · ${table.waiterName}` : ' · Unassigned waiter'}
          </span>
        </div>
        <button
          type="button"
          className="tables-icon-button"
          onClick={() => onEdit(table)}
          disabled={!canManage}
          aria-label={`Edit table ${table.number}`}
          title={canManage ? 'Edit table' : 'Sign in to edit tables'}
        >
          <AppIcon name="edit" size={15} />
        </button>
      </header>

      <div className="tables-details-tabs" role="tablist" aria-label="Table details sections">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            className={tab === item.key ? 'is-active' : ''}
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="tables-status-controls" role="group" aria-label="Set table status">
        <span>Status</span>
        <div>
          {TABLE_STATUSES.map((status) => {
            const active = table.status === status
            const blocked =
              (status === 'occupied' && !activeOrder) ||
              (status === 'reserved' && !tableReservation) ||
              ((status === 'available' || status === 'cleaning') && Boolean(activeOrder))
            const reason =
              status === 'occupied' && !activeOrder
                ? 'Open an order before marking a table occupied'
                : status === 'reserved' && !tableReservation
                  ? 'Assign a reservation before marking a table reserved'
                  : status === 'available' || status === 'cleaning'
                    ? activeOrder
                      ? 'Complete or transfer the active order first'
                      : `Mark table ${status}`
                    : `Mark table ${status}`
            return (
              <button
                key={status}
                type="button"
                className={`is-${status}${active ? ' is-current' : ''}`}
                aria-pressed={active}
                disabled={!canManage || busy || active || blocked}
                onClick={() => onStatus(table, status)}
                title={reason}
              >
                <span />
                {STATUS_LABELS[status]}
              </button>
            )
          })}
        </div>
      </div>

      <div className="tables-details-body">
        {tab === 'order' ? (
          recentOrder ? (
            <>
              <div className="tables-order-card">
                <div className="tables-order-card-head">
                  <div>
                    <strong>{recentOrder.orderNo}</strong>
                    <span title={recentOrder.note ?? undefined}>
                      {recentOrder.customerName ?? 'Walk-in guest'} · {formatTime(recentOrder.createdAt)} · {recentOrder.orderType.replace('_', ' ')}
                      {recentOrder.note ? ` · Note: ${recentOrder.note}` : ''}
                    </span>
                  </div>
                  <span className={`tables-order-status is-${recentOrder.status}`}>
                    {ORDER_STATUS_LABELS[recentOrder.status] ?? recentOrder.status}
                  </span>
                </div>
                <div className="tables-order-lines">
                  {recentOrder.lines.length === 0 ? (
                    <span className="tables-muted">No items recorded for this order.</span>
                  ) : (
                    recentOrder.lines.map((line) => (
                      <div key={line.id} className="tables-order-line">
                        <span>
                          <strong>{line.name}</strong>
                          {line.modifier ? <small>{line.modifier}</small> : null}
                          <small>
                            {line.quantity} x {formatCurrency(line.unitPrice)}
                          </small>
                          {line.kitchenStatus && line.kitchenStatus !== 'new' ? (
                            <small className={`tables-kitchen-badge is-${line.kitchenStatus}`}>
                              {line.kitchenStatus}
                            </small>
                          ) : null}
                        </span>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {activeOrder && canOperate ? (
                            <>
                              <button
                                type="button"
                                className="tables-secondary-button"
                                disabled={busy || line.quantity <= 1}
                                onClick={() => onUpdateLineQty(recentOrder, line.id, line.quantity - 1)}
                                title="Decrease quantity"
                              >
                                -
                              </button>
                              <button
                                type="button"
                                className="tables-secondary-button"
                                disabled={busy}
                                onClick={() => onUpdateLineQty(recentOrder, line.id, line.quantity + 1)}
                                title="Increase quantity"
                              >
                                +
                              </button>
                              <button
                                type="button"
                                className="tables-secondary-button"
                                disabled={busy || recentOrder.lines.length <= 1}
                                onClick={() => onRemoveLine(recentOrder, line.id)}
                                title={recentOrder.lines.length <= 1 ? 'An order must keep at least one item' : 'Remove item'}
                              >
                                Remove
                              </button>
                            </>
                          ) : null}
                          <span>{formatCurrency(lineTotal(line))}</span>
                        </span>
                      </div>
                    ))
                  )}
                </div>
                {activeOrder && canOperate ? (
                  <div className="tables-add-line">
                    <div className="tables-menu-picker" onBlur={(event) => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setItemDropdownOpen(false)
                    }}>
                      <label className="tables-field">
                        <span>Item name</span>
                        <input
                          value={itemQuery}
                          onChange={(e) => {
                            setItemQuery(e.target.value)
                            setSelectedProduct(null)
                            setItemDropdownOpen(true)
                          }}
                          onFocus={() => setItemDropdownOpen(true)}
                          onClick={() => setItemDropdownOpen(true)}
                          placeholder={menuLoading ? 'Loading menu…' : 'Search menu item'}
                          aria-label="Search menu item"
                          role="combobox"
                          aria-expanded={itemDropdownOpen}
                          aria-autocomplete="list"
                          autoComplete="off"
                        />
                      </label>
                      {itemDropdownOpen ? (
                        <div className="tables-menu-options" role="listbox" aria-label="Menu items">
                          {filteredOptions.length === 0 ? (
                            <span className="tables-menu-option-empty">
                              {menuLoading ? 'Loading menu…' : 'No menu items match your search.'}
                            </span>
                          ) : (
                            filteredOptions.map((option) => {
                              const inOrder =
                                orderProductIds.has(option.id) || orderProductIds.has(String(option.numericId))
                              const disabled = !option.available || inOrder
                              return (
                                <button
                                  key={option.id}
                                  type="button"
                                  role="option"
                                  aria-selected={selectedProduct?.id === option.id}
                                  className={`tables-menu-option${disabled ? ' is-disabled' : ''}`}
                                  disabled={disabled}
                                  onClick={() => {
                                    setSelectedProduct(option)
                                    setItemQuery(option.name)
                                    setItemDropdownOpen(false)
                                    setNewItemQty(1)
                                  }}
                                >
                                  <span className="tables-menu-option-main">
                                    <strong>{option.name}</strong>
                                    <small>{option.category}</small>
                                  </span>
                                  <span className="tables-menu-option-side">
                                    <strong>{formatCurrency(option.price)}</strong>
                                    <small>{inOrder ? 'In order' : option.available ? 'Available' : 'Unavailable'}</small>
                                  </span>
                                </button>
                              )
                            })
                          )}
                        </div>
                      ) : null}
                    </div>
                    <div className="tables-add-line-grid">
                      <label className="tables-field">
                        <span>Price (LKR)</span>
                        <input
                          value={selectedProduct ? selectedProduct.price.toFixed(2) : ''}
                          readOnly
                          placeholder="Auto"
                          aria-label="Item price"
                          tabIndex={-1}
                        />
                      </label>
                      <label className="tables-field">
                        <span>Quantity</span>
                        <input
                          type="number"
                          min={1}
                          max={99}
                          value={newItemQty}
                          onChange={(e) => setNewItemQty(Number(e.target.value))}
                          aria-label="Item quantity"
                        />
                      </label>
                      <button
                        type="button"
                        className="tables-primary-button tables-add-line-submit"
                        disabled={busy || !selectedProduct}
                        onClick={() => {
                          if (!selectedProduct) return
                          onAddLine(recentOrder, {
                            name: selectedProduct.name,
                            unitPrice: selectedProduct.price,
                            quantity: Math.max(1, Math.min(99, Math.floor(newItemQty || 1))),
                            modifier: noteDraft?.trim() || null,
                            productId: selectedProduct.id,
                          })
                          setSelectedProduct(null)
                          setItemQuery('')
                          setNewItemQty(1)
                        }}
                      >
                        <AppIcon name="plus" size={13} /> Add Item
                      </button>
                    </div>
                    <div className="tables-add-line-note">
                      <label className="tables-field">
                        <span>Order note (optional)</span>
                        <input
                          value={noteDraft ?? recentOrder.note ?? ''}
                          onChange={(e) => setNoteDraft(e.target.value)}
                          placeholder="Order / item note (optional)"
                          aria-label="Order note"
                        />
                      </label>
                      <button
                        type="button"
                        className="tables-secondary-button tables-add-line-full"
                        disabled={busy}
                        onClick={() => onAddFromCatalog(recentOrder)}
                        title="Open the full menu list"
                      >
                        Full menu
                      </button>
                      <button
                        type="button"
                        className="tables-secondary-button"
                        disabled={busy}
                        onClick={() => onSetNote(recentOrder, (noteDraft ?? recentOrder.note ?? '').trim() || null)}
                      >
                        Save Note
                      </button>
                    </div>
                  </div>
                ) : null}
                <h3 className="tables-section-title">Bill Summary</h3>
                <div className="tables-order-totals">
                  <div>
                    <span>Subtotal</span>
                    <span>{formatCurrency(orderSubtotal(recentOrder))}</span>
                  </div>
                  <div>
                    <span>Service charge</span>
                    <span>{formatCurrency(recentOrder.serviceCharge)}</span>
                  </div>
                  <div>
                    <span>Tax</span>
                    <span>{formatCurrency(recentOrder.taxAmount)}</span>
                  </div>
                  <div>
                    <span>Discount</span>
                    <span>− {formatCurrency(recentOrder.discountAmount)}</span>
                  </div>
                  <div className="is-grand">
                    <span>Grand total</span>
                    <span>{formatCurrency(orderTotal(recentOrder))}</span>
                  </div>
                </div>
                <div className="tables-order-card-foot">
                  <button
                    type="button"
                    className="tables-secondary-button"
                    onClick={() => onNavigate('orders', recentOrder.orderNo)}
                    title="Open this order in Orders"
                  >
                    <AppIcon name="arrowUpRight" size={13} /> View Order
                  </button>
                  <button
                    type="button"
                    className="tables-secondary-button"
                    onClick={() => onSendToKds(recentOrder)}
                    disabled={!canOperate || busy || recentOrder.lines.length === 0}
                    title={canOperate ? 'Send this order to KDS' : 'Sign in with table service access'}
                  >
                    <AppIcon name="kitchen" size={13} /> Send to Kitchen
                  </button>
                  {activeOrder ? (
                    <button
                      type="button"
                      className="tables-primary-button"
                      onClick={() => onSettle(activeOrder)}
                      disabled={!canOperate || busy || activeOrder.lines.length === 0}
                      title={canOperate ? 'Settle bill and mark order as paid' : 'Sign in with table service access'}
                    >
                      <AppIcon name="check" size={13} /> Settle bill
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="tables-secondary-button"
                    onClick={() => onPrintBill(recentOrder)}
                    disabled={!canPrint || busy || Boolean(recentOrder.billPrintedAt)}
                    title={
                      recentOrder.billPrintedAt
                        ? `Bill printed at ${formatTime(recentOrder.billPrintedAt)}`
                        : canPrint
                          ? 'Print bill and mark the table Bill Printed'
                          : 'Sign in with table service access'
                    }
                  >
                    <AppIcon name="printer" size={13} />{' '}
                    {recentOrder.billPrintedAt ? 'Bill Printed' : 'Print Bill'}
                  </button>
                </div>
              </div>

              <h3 className="tables-section-title">Table Actions</h3>
              <div className="tables-detail-actions">
                {activeOrder ? (
                  <>
                    {NEXT_STATUS[activeOrder.status]?.map((action) => (
                      <button
                        key={action.status}
                        type="button"
                        className="tables-action-button"
                        onClick={() => onAdvanceOrder(activeOrder, action.status)}
                        disabled={!canOperate || busy}
                        title={action.label}
                      >
                        <AppIcon name={action.icon} size={14} />
                        {action.label}
                      </button>
                    ))}
                    <details className="tables-more-actions">
                      <summary className="tables-action-button">
                        <AppIcon name="list" size={14} /> More Actions
                      </summary>
                      <div className="tables-more-menu">
                        <button
                          type="button"
                          className="tables-action-button"
                          onClick={() => onTransfer(table)}
                          disabled={!canOperate || busy}
                          title="Transfer order to another table"
                        >
                          <AppIcon name="transfer" size={14} /> Transfer Table
                        </button>
                        <button
                          type="button"
                          className="tables-action-button"
                          onClick={() => onMerge(table)}
                          disabled={!canManage || busy}
                          title="Merge with another occupied table"
                        >
                          <AppIcon name="merge" size={14} /> Merge Tables
                        </button>
                        {!activeOrder.isSplit ? (
                          <button
                            type="button"
                            className="tables-action-button"
                            onClick={() => onSplit(activeOrder)}
                            disabled={!canManage || busy}
                            title="Split this bill"
                          >
                            <AppIcon name="split" size={14} /> Split Bill
                          </button>
                        ) : null}
                      </div>
                    </details>
                  </>
                ) : (
                  <button
                    type="button"
                    className="tables-action-button is-primary"
                    onClick={() => onOpenOrder(table)}
                    disabled={!canOperate || busy}
                    title="Open a new dine-in order for this table"
                  >
                    <AppIcon name="plus" size={14} /> Open Order
                  </button>
                )}
                {!activeOrder && ['completed', 'refunded', 'cancelled'].includes(recentOrder.status) ? (
                  <button
                    type="button"
                    className="tables-action-button"
                    onClick={() => onReopenOrder(recentOrder)}
                    disabled={!canManage || busy}
                    title="Reopen this closed order"
                  >
                    <AppIcon name="refresh" size={14} /> Reopen Order
                  </button>
                ) : null}
              </div>
            </>
          ) : (
            <div className="tables-empty tables-empty-small">
              <AppIcon name="receipt" size={20} />
              <strong>No order yet</strong>
              <span>Open a dine-in order to start service for {table.number}.</span>
              <button
                type="button"
                className="tables-primary-button tables-primary-compact"
                onClick={() => onOpenOrder(table)}
                disabled={!canOperate || busy}
                title="Open order"
              >
                <AppIcon name="plus" size={14} /> Open Order
              </button>
            </div>
          )
        ) : null}

        {tab === 'details' ? (
          <>
            <div className="tables-detail-grid">
              <div>
                <span>Table</span>
                <strong>{table.number}</strong>
              </div>
              <div>
                <span>Area</span>
                <strong>{table.zoneName}</strong>
              </div>
              <div>
                <span>Capacity</span>
                <strong>{table.seats} guests</strong>
              </div>
              <div>
                <span>Shape</span>
                <strong className="tables-capitalize">{table.shape}</strong>
              </div>
              <div>
                <span>Physical status</span>
                <StatusPill status={table.status} compact />
              </div>
              <div>
                <span>Service state</span>
                {serviceStatus ? <ServiceStatusPill status={serviceStatus} compact /> : null}
              </div>
              <div>
                <span>Waiter</span>
                <strong>{table.waiterName ?? 'Unassigned'}</strong>
              </div>
              <div>
                <span>Guest</span>
                <strong>{tableReservation?.customerName ?? '—'}</strong>
              </div>
              <div>
                <span>Seated</span>
                <strong>
                  {timersEnabled ? formatElapsed(table.occupancyStartedAt) : table.occupancyStartedAt ? formatTime(table.occupancyStartedAt) : '—'}
                </strong>
              </div>
              <div>
                <span>Last order</span>
                <strong>
                  {timersEnabled
                    ? formatElapsed(table.lastOrderAt)
                    : table.lastOrderAt
                      ? formatTime(table.lastOrderAt)
                      : '—'}
                </strong>
              </div>
              {minChargeEnabled ? (
                <div>
                  <span>Minimum charge</span>
                  <strong>{table.minCharge > 0 ? formatCurrency(table.minCharge) : 'Not set'}</strong>
                </div>
              ) : null}
              <div className="tables-detail-wide">
                <span>Notes</span>
                <strong>{table.notes ?? 'No notes'}</strong>
              </div>
            </div>

            {canAssignWaiter ? (
              <div className="tables-detail-control">
                <label>
                  <span>Assigned waiter</span>
                  <select
                    value={sectionWaiterId ?? ''}
                    disabled={busy}
                    onChange={(event) =>
                      onAssignWaiter(
                        table,
                        event.target.value === '' ? null : Number(event.target.value),
                      )
                    }
                  >
                    <option value="">Unassigned</option>
                    {staff.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.fullName}
                        {member.roles.length > 0 ? ` · ${member.roles.join(', ')}` : ''}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            ) : null}

            {canOperate && (table.status === 'occupied' || table.status === 'reserved') ? (
              <div className="tables-detail-control">
                <span>Guests seated</span>
                <div className="tables-stepper">
                  <button
                    type="button"
                    onClick={() => onSetGuests(table, Math.max(1, table.guests - 1))}
                    disabled={busy || table.guests <= 1}
                    aria-label="Remove a guest"
                  >
                    <AppIcon name="minus" size={13} />
                  </button>
                  <strong>{table.guests}</strong>
                  <button
                    type="button"
                    onClick={() => onSetGuests(table, Math.min(table.seats, table.guests + 1))}
                    disabled={busy || table.guests >= table.seats}
                    aria-label="Add a guest"
                  >
                    <AppIcon name="plus" size={13} />
                  </button>
                  <small>of {table.seats}</small>
                </div>
              </div>
            ) : null}

            {activeMerge ? (
              <div className="tables-detail-control">
                <span>
                  Merged group {activeMerge.mergeNo} · {activeMerge.tableIds.length} tables
                </span>
                <button
                  type="button"
                  className="tables-secondary-button"
                  onClick={() => onUnmerge(activeMerge)}
                  disabled={!canManage || busy}
                  title={canManage ? 'Restore the original table orders' : 'Manager access required'}
                >
                  <AppIcon name="split" size={13} /> Unmerge tables
                </button>
              </div>
            ) : null}

            {serviceStatus ? (
              <p className="tables-form-hint">
                Service state: {SERVICE_STATUS_LABELS[serviceStatus]}. Physical status stays{' '}
                {STATUS_LABELS[table.status].toLowerCase()} until the order or reservation changes it.
              </p>
            ) : null}
          </>
        ) : null}

        {tab === 'history' ? (
          tableOrders.length === 0 ? (
            <div className="tables-empty tables-empty-small">
              <AppIcon name="activity" size={20} />
              <strong>No orders yet</strong>
              <span>Previous orders for this table will appear here.</span>
            </div>
          ) : (
            <ol className="tables-timeline">
              {tableOrders.map((order) => (
                <li key={order.id}>
                  <span className={`tables-timeline-dot is-${order.status === 'completed' ? 'available' : order.status === 'cancelled' ? 'occupied' : 'reserved'}`} />
                  <div>
                    <strong>{order.orderNo} · {formatCurrency(orderTotal(order))}</strong>
                    <span>
                      {formatDateTime(order.createdAt)} · {order.lines.length} item{order.lines.length === 1 ? '' : 's'} · {order.paymentStatus}
                    </span>
                    <small>
                      {order.lines.slice(0, 3).map((l) => `${l.quantity}x ${l.name}`).join(', ')}
                      {order.lines.length > 3 ? ` +${order.lines.length - 3} more` : ''}
                    </small>
                  </div>
                </li>
              ))}
            </ol>
          )
        ) : null}
      </div>

      <div className="tables-print-receipt" aria-hidden="true">
        <h1>LankaServe RMS</h1>
        <p>Table {table.number} · {table.zoneName}</p>
        {recentOrder ? (
          <>
            <p>
              Order {recentOrder.orderNo} · {formatDateTime(recentOrder.createdAt)}
            </p>
            <p>{recentOrder.customerName ?? 'Walk-in guest'}</p>
            <hr />
            {recentOrder.lines.map((line) => (
              <p key={line.id}>
                {line.quantity} × {line.name} — {formatCurrency(lineTotal(line))}
              </p>
            ))}
            <hr />
            <p>
              <strong>Total {formatCurrency(orderTotal(recentOrder))}</strong>
            </p>
          </>
        ) : (
          <p>No order recorded</p>
        )}
      </div>
    </section>
  )
}
