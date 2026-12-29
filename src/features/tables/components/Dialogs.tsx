import { useMemo, useState, type FormEvent } from 'react'

import { AppIcon } from '../../../components/common/AppIcon'
import type {
  CustomerRecord,
  DiningTableRecord,
  ReservationRecord,
  SplitBillInput,
  TableFormInput,
  TableOrderRecord,
  TableStaffRecord,
  WaiterSectionRecord,
  ZoneFormInput,
  ZoneRecord,
} from '../types'
import { formatCurrency, initialTimeSelection } from '../utils'
import { Modal } from './Modal'

interface TableDialogProps {
  table: DiningTableRecord | null
  zones: ZoneRecord[]
  staff: TableStaffRecord[]
  tableCount: number
  minChargeEnabled: boolean
  busy: boolean
  onSave: (input: TableFormInput) => void
  onClose: () => void
}

export function TableDialog({
  table,
  zones,
  staff,
  tableCount,
  minChargeEnabled,
  busy,
  onSave,
  onClose,
}: TableDialogProps) {
  const [number, setNumber] = useState(table?.number ?? `T-${String(tableCount + 1).padStart(2, '0')}`)
  const [shape, setShape] = useState<TableFormInput['shape']>(table?.shape ?? 'round')
  const [seats, setSeats] = useState(table?.seats ?? 4)
  const [zoneId, setZoneId] = useState(table?.zoneId ?? zones[0]?.id ?? 0)
  const [status, setStatus] = useState<TableFormInput['status']>(table?.status ?? 'available')
  const [x, setX] = useState(table?.x ?? 120 + (tableCount % 4) * 190)
  const [y, setY] = useState(table?.y ?? 120 + Math.floor((tableCount % 12) / 4) * 150)
  const [width, setWidth] = useState(table?.width ?? (shape === 'rectangle' ? 118 : 84))
  const [height, setHeight] = useState(table?.height ?? (shape === 'rectangle' ? 72 : 84))
  const [waiterUserId, setWaiterUserId] = useState<number | null>(table?.waiterUserId ?? null)
  const [minCharge, setMinCharge] = useState(table?.minCharge ?? 0)
  const [notes, setNotes] = useState(table?.notes ?? '')

  function submit(event: FormEvent) {
    event.preventDefault()
    const waiter = staff.find((member) => member.id === waiterUserId)
    onSave({
      id: table?.id,
      number,
      shape,
      seats,
      zoneId,
      status,
      x,
      y,
      width,
      height,
      waiterUserId,
      waiterName: waiter?.fullName ?? (waiterUserId === null ? table?.waiterName ?? null : null),
      minCharge: minChargeEnabled ? minCharge : 0,
      notes: notes.trim() || null,
    })
  }

  return (
    <Modal
      title={table ? `Edit table ${table.number}` : 'Add table'}
      subtitle="Persisted to the floor plan database"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="tables-secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            form="tables-table-form"
            className="tables-primary-button"
            disabled={busy || !number.trim() || zoneId === 0}
          >
            <AppIcon name="check" size={14} /> {table ? 'Save changes' : 'Add table'}
          </button>
        </>
      }
    >
      <form id="tables-table-form" className="tables-form-grid" onSubmit={submit}>
        <label>
          <span>Table number</span>
          <input value={number} onChange={(event) => setNumber(event.target.value)} required />
        </label>
        <label>
          <span>Zone</span>
          <select value={zoneId} onChange={(event) => setZoneId(Number(event.target.value))}>
            {zones.map((zone) => (
              <option key={zone.id} value={zone.id}>
                {zone.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Shape</span>
          <select
            value={shape}
            onChange={(event) => {
              const next = event.target.value as TableFormInput['shape']
              setShape(next)
              if (next === 'rectangle') {
                setWidth(118)
                setHeight(72)
              } else {
                setWidth(84)
                setHeight(84)
              }
            }}
          >
            <option value="round">Round</option>
            <option value="square">Square</option>
            <option value="rectangle">Rectangle</option>
          </select>
        </label>
        <label>
          <span>Seats</span>
          <input
            type="number"
            min={1}
            max={20}
            value={seats}
            onChange={(event) => setSeats(Number(event.target.value))}
            required
          />
        </label>
        <label>
          <span>X position</span>
          <input
            type="number"
            min={0}
            max={900}
            value={x}
            onChange={(event) => setX(Number(event.target.value))}
            required
          />
        </label>
        <label>
          <span>Y position</span>
          <input
            type="number"
            min={0}
            max={520}
            value={y}
            onChange={(event) => setY(Number(event.target.value))}
            required
          />
        </label>
        <label>
          <span>Width</span>
          <input
            type="number"
            min={56}
            max={260}
            value={width}
            onChange={(event) => setWidth(Number(event.target.value))}
            required
          />
        </label>
        <label>
          <span>Height</span>
          <input
            type="number"
            min={56}
            max={260}
            value={height}
            onChange={(event) => setHeight(Number(event.target.value))}
            required
          />
        </label>
        <label>
          <span>Status</span>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value as TableFormInput['status'])}
            disabled={Boolean(table)}
          >
            <option value="available">Available</option>
            <option value="cleaning">Cleaning</option>
            {table ? <option value={table.status}>{table.status}</option> : null}
          </select>
        </label>
        <label>
          <span>Waiter</span>
          <select
            value={waiterUserId ?? ''}
            onChange={(event) =>
              setWaiterUserId(event.target.value === '' ? null : Number(event.target.value))
            }
          >
            <option value="">Unassigned</option>
            {staff.map((member) => (
              <option key={member.id} value={member.id}>
                {member.fullName}
              </option>
            ))}
          </select>
        </label>
        {minChargeEnabled ? (
          <label>
            <span>Minimum charge (Rs.)</span>
            <input
              type="number"
              min={0}
              step="0.01"
              value={minCharge}
              onChange={(event) => setMinCharge(Number(event.target.value))}
            />
          </label>
        ) : null}
        <label className="tables-form-wide">
          <span>Notes</span>
          <input value={notes} onChange={(event) => setNotes(event.target.value)} />
        </label>
      </form>
    </Modal>
  )
}

interface ReservationDialogProps {
  reservation?: ReservationRecord | null
  customers: CustomerRecord[]
  tables: DiningTableRecord[]
  zones: ZoneRecord[]
  busy: boolean
  onSave: (input: {
    customerName: string
    phone: string | null
    tableId: number | null
    reservationAt: string
    guests: number
    notes: string | null
    preferredZoneId: number | null
    specialRequests: string | null
  }) => void
  onClose: () => void
}

function toDateTimeLocal(value: string): string {
  const date = new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z')
  if (Number.isNaN(date.getTime())) return initialTimeSelection()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function ReservationDialog({
  reservation = null,
  customers,
  tables,
  zones,
  busy,
  onSave,
  onClose,
}: ReservationDialogProps) {
  const [customerName, setCustomerName] = useState(reservation?.customerName ?? '')
  const [phone, setPhone] = useState(reservation?.customerPhone ?? '')
  const [tableId, setTableId] = useState<number | null>(reservation?.tableId ?? null)
  const [reservationAt, setReservationAt] = useState(
    reservation ? toDateTimeLocal(reservation.reservationAt) : initialTimeSelection(),
  )
  const [guests, setGuests] = useState(reservation?.guests ?? 2)
  const [preferredZoneId, setPreferredZoneId] = useState<number | null>(reservation?.preferredZoneId ?? null)
  const [specialRequests, setSpecialRequests] = useState(reservation?.specialRequests ?? '')
  const [notes, setNotes] = useState(reservation?.notes ?? '')

  function submit(event: FormEvent) {
    event.preventDefault()
    onSave({
      customerName,
      phone: phone.trim() || null,
      tableId,
      reservationAt: new Date(reservationAt).toISOString(),
      guests,
      notes: notes.trim() || null,
      preferredZoneId,
      specialRequests: specialRequests.trim() || null,
    })
  }

  return (
    <Modal
      title={reservation ? `Edit reservation #${reservation.id}` : 'New reservation'}
      subtitle={reservation ? 'Update guest, time, table or notes' : 'Guests and tables are stored in SQLite'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="tables-secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            form="tables-reservation-form"
            className="tables-primary-button"
            disabled={busy || customerName.trim() === ''}
          >
            <AppIcon name="check" size={14} /> {reservation ? 'Save changes' : 'Create reservation'}
          </button>
        </>
      }
    >
      <form id="tables-reservation-form" className="tables-form-grid" onSubmit={submit}>
        <label>
          <span>Customer</span>
          <input
            list="tables-customers"
            value={customerName}
            onChange={(event) => {
              const name = event.target.value
              setCustomerName(name)
              const match = customers.find((customer) => customer.name === name)
              if (match) setPhone(match.phone ?? '')
            }}
            placeholder="Guest name"
            required
          />
          <datalist id="tables-customers">
            {customers.map((customer) => (
              <option key={customer.id} value={customer.name} />
            ))}
          </datalist>
        </label>
        <label>
          <span>Phone</span>
          <input value={phone} onChange={(event) => setPhone(event.target.value)} />
        </label>
        <label>
          <span>Date & time</span>
          <input
            type="datetime-local"
            value={reservationAt}
            onChange={(event) => setReservationAt(event.target.value)}
            required
          />
        </label>
        <label>
          <span>Guests</span>
          <input
            type="number"
            min={1}
            max={20}
            value={guests}
            onChange={(event) => setGuests(Number(event.target.value))}
            required
          />
        </label>
        <label className="tables-form-wide">
          <span>Table</span>
          <select
            value={tableId ?? ''}
            onChange={(event) => setTableId(event.target.value === '' ? null : Number(event.target.value))}
          >
            <option value="">Assign later</option>
            {tables
              .filter((table) => table.status === 'available' || table.id === tableId)
              .map((table) => (
                <option key={table.id} value={table.id}>
                  {table.number} - {table.seats} seats
                </option>
              ))}
          </select>
        </label>
        <label>
          <span>Preferred area</span>
          <select
            value={preferredZoneId ?? ''}
            onChange={(event) => setPreferredZoneId(event.target.value === '' ? null : Number(event.target.value))}
          >
            <option value="">No preference</option>
            {zones
              .filter((zone) => !zone.isArchived)
              .map((zone) => (
                <option key={zone.id} value={zone.id}>
                  {zone.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          <span>Special requests</span>
          <input value={specialRequests} onChange={(event) => setSpecialRequests(event.target.value)} placeholder="Allergies, seating, occasion..." />
        </label>
        <label className="tables-form-wide">
          <span>Notes</span>
          <input value={notes} onChange={(event) => setNotes(event.target.value)} />
        </label>
      </form>
    </Modal>
  )
}

interface TableSelectionDialogProps {
  title: string
  subtitle: string
  sourceLabel: string
  candidates: DiningTableRecord[]
  busy: boolean
  onConfirm: (tableId: number) => void
  onClose: () => void
}

export function TableSelectionDialog({
  title,
  subtitle,
  sourceLabel,
  candidates,
  busy,
  onConfirm,
  onClose,
}: TableSelectionDialogProps) {
  const [tableId, setTableId] = useState(candidates[0]?.id ?? 0)
  return (
    <Modal
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="tables-secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="tables-primary-button"
            onClick={() => onConfirm(tableId)}
            disabled={busy || tableId === 0 || candidates.length === 0}
          >
            <AppIcon name="check" size={14} /> Confirm
          </button>
        </>
      }
    >
      <div className="tables-dialog-summary">
        <AppIcon name="transfer" size={16} />
        <span>{sourceLabel}</span>
      </div>
      {candidates.length === 0 ? (
        <div className="tables-empty tables-empty-small">
          <strong>No eligible tables</strong>
          <span>Make sure a destination table is available.</span>
        </div>
      ) : (
        <label className="tables-form-wide">
          <span>Destination table</span>
          <select value={tableId} onChange={(event) => setTableId(Number(event.target.value))}>
            {candidates.map((table) => (
              <option key={table.id} value={table.id}>
                {table.number} · {table.zoneName} · {table.seats} seats
              </option>
            ))}
          </select>
        </label>
      )}
    </Modal>
  )
}

interface MergeDialogProps {
  primary: DiningTableRecord
  candidates: DiningTableRecord[]
  busy: boolean
  onConfirm: (tableIds: number[]) => void
  onClose: () => void
}

export function MergeDialog({ primary, candidates, busy, onConfirm, onClose }: MergeDialogProps) {
  const [selected, setSelected] = useState<number[]>(candidates[0] ? [candidates[0].id] : [])
  function toggle(id: number) {
    setSelected((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    )
  }
  return (
    <Modal
      title="Merge tables"
      subtitle={`All active orders move into one bill on ${primary.number}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="tables-secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="tables-primary-button"
            onClick={() => onConfirm(selected)}
            disabled={busy || selected.length === 0}
          >
            <AppIcon name="merge" size={14} /> Merge orders
          </button>
        </>
      }
    >
      <div className="tables-dialog-summary">
        <AppIcon name="tables" size={16} />
        <span>Primary table: {primary.number}</span>
      </div>
      {candidates.length === 0 ? (
        <div className="tables-empty tables-empty-small">
          <strong>No other active tables</strong>
          <span>Open orders on at least two tables to merge them.</span>
        </div>
      ) : (
        <div className="tables-check-list">
          {candidates.map((table) => (
            <label key={table.id}>
              <input
                type="checkbox"
                checked={selected.includes(table.id)}
                onChange={() => toggle(table.id)}
              />
              <span>
                <strong>{table.number}</strong>
                <small>{table.zoneName}</small>
              </span>
            </label>
          ))}
        </div>
      )}
    </Modal>
  )
}

interface SplitDialogProps {
  order: TableOrderRecord
  busy: boolean
  onConfirm: (splits: SplitBillInput) => void
  onClose: () => void
}

const DEFAULT_LABELS = ['Guest A', 'Guest B', 'Guest C', 'Guest D', 'Guest E', 'Guest F']

function distribute(lines: TableOrderRecord['lines'], count: number): Record<number, number[]> {
  const result: Record<number, number[]> = {}
  for (const line of lines) {
    const base = Math.floor(line.quantity / count)
    const remainder = line.quantity % count
    result[line.id] = Array.from(
      { length: count },
      (_, index) => base + (index < remainder ? 1 : 0),
    )
  }
  return result
}

export function SplitDialog({ order, busy, onConfirm, onClose }: SplitDialogProps) {
  const [mode, setMode] = useState<'items' | 'equal' | 'custom'>('items')
  const [count, setCount] = useState(2)
  const [labels, setLabels] = useState(DEFAULT_LABELS.slice(0, 2))
  const [allocation, setAllocation] = useState(() => distribute(order.lines, 2))
  const [customAmounts, setCustomAmounts] = useState<number[]>(() => {
    const total = Math.round((order.lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0) + order.serviceCharge + order.taxAmount - order.discountAmount) * 100) / 100
    const base = Math.floor((total * 100) / 2) / 100
    const rem = Math.round((total - base * 2) * 100) / 100
    return [base, Math.round((base + rem) * 100) / 100]
  })

  const orderTotal = useMemo(() => orderTotalValue(order), [order])

  function changeCount(next: number) {
    setCount(next)
    const nextLabels = DEFAULT_LABELS.slice(0, next)
    setLabels(nextLabels)
    setAllocation(distribute(order.lines, next))
    const base = Math.floor((orderTotal * 100) / next) / 100
    const amounts = Array.from({ length: next }, () => base)
    const remainder = Math.round((orderTotal - amounts.reduce((s, v) => s + v, 0)) * 100) / 100
    if (amounts.length > 0) amounts[amounts.length - 1] = Math.round((amounts[amounts.length - 1] + remainder) * 100) / 100
    setCustomAmounts(amounts)
  }

  const totals = useMemo(
    () =>
      labels.map((_, billIndex) =>
        order.lines.reduce((sum, line) => sum + (allocation[line.id]?.[billIndex] ?? 0) * line.unitPrice, 0),
      ),
    [allocation, labels, order.lines],
  )

  function setQuantity(lineId: number, billIndex: number, value: number) {
    setAllocation((current) => {
      const line = order.lines.find((item) => item.id === lineId)!
      const next = [...(current[lineId] ?? [])]
      next[billIndex] = Math.max(0, Math.min(line.quantity, value))
      return { ...current, [lineId]: next }
    })
  }

  function setLabel(index: number, value: string) {
    setLabels((current) => current.map((label, i) => (i === index ? value : label)))
  }

  function setCustomAmount(index: number, value: number) {
    setCustomAmounts((current) => current.map((amount, i) => (i === index ? value : amount)))
  }

  const customSum = Math.round(customAmounts.reduce((s, v) => s + (Number.isFinite(v) ? v : 0), 0) * 100) / 100
  const customValid = mode !== 'custom' || (Math.abs(customSum - orderTotal) < 0.01 && customAmounts.every((v) => v > 0))
  const itemsInvalid = mode === 'items' && totals.some((total) => total <= 0)
  const invalid = itemsInvalid || !customValid

  function submit() {
    if (mode === 'equal') {
      onConfirm({ mode: 'equal', count, labels })
      return
    }
    if (mode === 'custom') {
      onConfirm({
        mode: 'custom',
        splits: labels.map((label, index) => ({ customerLabel: label, amount: Number(customAmounts[index] ?? 0) })),
      })
      return
    }
    const splits = labels.map((label, billIndex) => ({
      customerLabel: label,
      lines: order.lines
        .map((line) => ({
          lineId: line.id,
          quantity: allocation[line.id]?.[billIndex] ?? 0,
        }))
        .filter((line) => line.quantity > 0),
    }))
    onConfirm(splits)
  }

  return (
    <Modal
      title="Split bill"
      subtitle={`${order.orderNo} ? Total ${formatCurrency(orderTotal)}`}
      size="large"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="tables-secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="tables-primary-button"
            onClick={submit}
            disabled={busy || invalid}
          >
            <AppIcon name="split" size={14} />
            Create {count} bills
          </button>
        </>
      }
    >
      <div className="tables-split">
        <div className="tables-segmented" role="radiogroup" aria-label="Split mode">
          {(['items', 'equal', 'custom'] as const).map((value) => (
            <button
              key={value}
              type="button"
              className={`tables-segmented-button${mode === value ? ' is-active' : ''}`}
              onClick={() => setMode(value)}
            >
              {value === 'items' ? 'By items' : value === 'equal' ? 'Equal' : 'Custom amount'}
            </button>
          ))}
        </div>

        <label className="tables-field" style={{ maxWidth: 220 }}>
          <span>Number of bills</span>
          <select value={count} onChange={(event) => changeCount(Number(event.target.value))}>
            {[2, 3, 4, 5, 6].map((value) => (
              <option key={value} value={value}>{value} bills</option>
            ))}
          </select>
        </label>

        {mode === 'items' ? (
          <div className="tables-split-grid">
            <div className="tables-split-head">
              <span>Item</span>
              {labels.map((label, index) => (
                <input key={index} value={label} onChange={(e) => setLabel(index, e.target.value)} />
              ))}
            </div>
            {order.lines.map((line) => (
              <div key={line.id} className="tables-split-row">
                <span>
                  <strong>{line.name}</strong>
                  <small>{line.quantity} ? {formatCurrency(line.unitPrice)}</small>
                </span>
                {labels.map((_, billIndex) => (
                  <input
                    key={billIndex}
                    type="number"
                    min={0}
                    max={line.quantity}
                    value={allocation[line.id]?.[billIndex] ?? 0}
                    onChange={(event) => setQuantity(line.id, billIndex, Number(event.target.value))}
                  />
                ))}
              </div>
            ))}
            <div className="tables-split-foot">
              <span>Total</span>
              {totals.map((total, index) => (
                <strong key={index}>{formatCurrency(total)}</strong>
              ))}
            </div>
          </div>
        ) : null}

        {mode === 'equal' ? (
          <div className="tables-split-grid">
            <div className="tables-split-head">
              <span>Bill</span>
              <span>Amount</span>
            </div>
            {labels.map((label, index) => {
              const amounts = distributeCentsForDisplay(orderTotal, count)
              return (
                <div key={index} className="tables-split-row">
                  <input value={label} onChange={(e) => setLabel(index, e.target.value)} />
                  <strong>{formatCurrency(amounts[index] ?? 0)}</strong>
                </div>
              )
            })}
          </div>
        ) : null}

        {mode === 'custom' ? (
          <div className="tables-split-grid">
            <div className="tables-split-head">
              <span>Bill</span>
              <span>Amount</span>
            </div>
            {labels.map((label, index) => (
              <div key={index} className="tables-split-row">
                <input value={label} onChange={(e) => setLabel(index, e.target.value)} />
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={customAmounts[index] ?? 0}
                  onChange={(e) => setCustomAmount(index, Number(e.target.value))}
                />
              </div>
            ))}
            <div className="tables-split-foot">
              <span>Sum (must equal {formatCurrency(orderTotal)})</span>
              <strong className={Math.abs(customSum - orderTotal) < 0.01 ? '' : 'is-danger'}>{formatCurrency(customSum)}</strong>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  )
}

function orderTotalValue(order: TableOrderRecord): number {
  const subtotal = order.lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
  return Math.round((subtotal + order.serviceCharge + order.taxAmount - order.discountAmount) * 100) / 100
}

function distributeCentsForDisplay(total: number, count: number): number[] {
  const totalCents = Math.round(total * 100)
  const base = Math.floor(totalCents / count)
  let remainder = totalCents - base * count
  return Array.from({ length: count }, () => {
    const extra = remainder > 0 ? 1 : 0
    if (remainder > 0) remainder -= 1
    return (base + extra) / 100
  })
}

interface CatalogPickerProduct {
  id: string
  name: string
  price: number
  categories?: string[]
  category?: string
  code?: string
}

interface CatalogPickerDialogProps {
  products: CatalogPickerProduct[]
  busy: boolean
  onPick: (item: { name: string; unitPrice: number; quantity: number; modifier: string | null; productId?: string | null }) => void
  onClose: () => void
}

export function CatalogPickerDialog({ products, busy, onPick, onClose }: CatalogPickerDialogProps) {
  const [query, setQuery] = useState('')
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return products
    return products.filter((p) => {
      const cat = (p.categories ?? (p.category ? [p.category] : [])).join(' ').toLowerCase()
      return p.name.toLowerCase().includes(q) || cat.includes(q) || (p.code ?? '').toLowerCase().includes(q)
    })
  }, [products, query])

  return (
    <Modal title="Add item from menu" onClose={onClose} size="large">
      <div className="tables-catalog-picker">
        <label className="tables-field">
          <span>Search menu</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name or category" />
        </label>
        <div className="tables-catalog-list">
          {filtered.length === 0 ? (
            <span className="tables-muted">No menu items match.</span>
          ) : (
            filtered.map((product) => (
              <button
                key={product.id}
                type="button"
                className="tables-catalog-item"
                disabled={busy}
                onClick={() => onPick({ name: product.name, unitPrice: product.price, quantity: 1, modifier: null, productId: product.id })}
              >
                <span>
                  <strong>{product.name}</strong>
                  <small>{(product.categories ?? (product.category ? [product.category] : [])).join(", ")}</small>
                </span>
                <strong>{formatCurrency(product.price)}</strong>
              </button>
            ))
          )}
        </div>
      </div>
    </Modal>
  )
}

interface ZoneDialogProps {
  zones: ZoneRecord[]
  staff: TableStaffRecord[]
  waiterSections: WaiterSectionRecord[]
  canAssignWaiter: boolean
  busy: boolean
  onSave: (input: ZoneFormInput) => void
  onDelete: (zone: ZoneRecord) => void
  onArchive: (zone: ZoneRecord, archived: boolean) => void
  onAssignWaiter: (zone: ZoneRecord, userId: number | null) => void
  onClose: () => void
}

function zoneKeyPreview(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
}

export function ZoneDialog({
  zones,
  staff,
  waiterSections,
  canAssignWaiter,
  busy,
  onSave,
  onDelete,
  onArchive,
  onAssignWaiter,
  onClose,
}: ZoneDialogProps) {
  const [editing, setEditing] = useState<ZoneRecord | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [sortOrder, setSortOrder] = useState(0)
  const [sectionWaiterId, setSectionWaiterId] = useState<number | null>(null)

  function selectZone(zone: ZoneRecord | null) {
    setEditing(zone)
    setName(zone?.name ?? '')
    setDescription(zone?.description ?? '')
    setSortOrder(zone?.sortOrder ?? (zones.reduce((max, item) => Math.max(max, item.sortOrder), 0) + 1))
    const section = zone ? waiterSections.find((item) => item.zoneId === zone.id) : undefined
    setSectionWaiterId(section?.userId ?? null)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    onSave({
      id: editing?.id,
      key: editing?.key,
      name,
      description: description.trim() || null,
      sortOrder,
    })
  }

  return (
    <Modal
      title="Dining areas"
      subtitle="Areas group tables on the floor plan and can have a responsible section waiter"
      size="large"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="tables-secondary-button" onClick={onClose}>
            Close
          </button>
          <button
            type="submit"
            form="tables-zone-form"
            className="tables-primary-button"
            disabled={busy || name.trim() === ''}
          >
            <AppIcon name="check" size={14} /> {editing ? 'Save area' : 'Add area'}
          </button>
        </>
      }
    >
      <div className="tables-zone-manager">
        <div className="tables-zone-list">
          <button
            type="button"
            className={editing === null ? 'is-active' : ''}
            onClick={() => selectZone(null)}
          >
            <AppIcon name="plus" size={13} /> New area
          </button>
          {zones.map((zone) => (
            <button
              key={zone.id}
              type="button"
              className={editing?.id === zone.id ? 'is-active' : ''}
              onClick={() => selectZone(zone)}
            >
              <span>
                <strong>{zone.name}{zone.isArchived ? ' (archived)' : ''}</strong>
                <small>{zone.key}</small>
              </span>
              <AppIcon name="edit" size={12} />
            </button>
          ))}
        </div>

        <form id="tables-zone-form" className="tables-form-grid" onSubmit={submit}>
          <label>
            <span>Area name</span>
            <input value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
          <label>
            <span>Key</span>
            <input value={editing?.key ?? zoneKeyPreview(name)} readOnly />
          </label>
          <label>
            <span>Sort order</span>
            <input
              type="number"
              min={0}
              max={999}
              value={sortOrder}
              onChange={(event) => setSortOrder(Number(event.target.value))}
            />
          </label>
          <label className="tables-form-wide">
            <span>Description</span>
            <input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>

          {editing && canAssignWaiter ? (
            <label className="tables-form-wide">
              <span>Section waiter</span>
              <select
                value={sectionWaiterId ?? ''}
                disabled={busy}
                onChange={(event) => {
                  const value = event.target.value === '' ? null : Number(event.target.value)
                  setSectionWaiterId(value)
                  onAssignWaiter(editing, value)
                }}
              >
                <option value="">Unassigned</option>
                {staff.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.fullName}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          {editing ? (
            <div className="tables-form-wide tables-zone-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="tables-secondary-button"
                onClick={() => onArchive(editing, !editing.isArchived)}
                disabled={busy}
              >
                <AppIcon name="box" size={13} /> {editing.isArchived ? 'Restore area' : 'Archive area'}
              </button>
              <button
                type="button"
                className="tables-secondary-button is-danger"
                onClick={() => onDelete(editing)}
                disabled={busy}
              >
                <AppIcon name="trash" size={13} /> Delete area
              </button>
            </div>
          ) : null}
        </form>
      </div>
    </Modal>
  )
}

interface ConfirmDialogProps {
  title: string
  message: string
  confirmLabel: string
  busy: boolean
  onConfirm: () => void
  onClose: () => void
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel,
  busy,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  return (
    <Modal
      title={title}
      onClose={onClose}
      size="small"
      footer={
        <>
          <button type="button" className="tables-secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="tables-primary-button is-danger"
            onClick={onConfirm}
            disabled={busy}
          >
            <AppIcon name="trash" size={14} /> {confirmLabel}
          </button>
        </>
      }
    >
      <p className="tables-confirm-message">{message}</p>
    </Modal>
  )
}
