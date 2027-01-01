// Cashier Menu & Ordering — visual three-column ordering screen for the Cashier role.
// Menu, modifiers, pricing, tables, kitchen sending and payment all use existing IPC services.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Coffee,
  CreditCard,
  Drumstick,
  Fish,
  Flame,
  History,
  IceCream,
  LayoutGrid,
  Minus,
  NotebookPen,
  Pause,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Send,
  ShoppingBag,
  Snowflake,
  Soup,
  Star,
  StickyNote,
  Table2,
  Trash2,
  Truck,
  UtensilsCrossed,
  X,
} from 'lucide-react'

import { computeTotals, ratesFromSettings } from '../../../electron/shared/billing'
import { formatLkr } from '../../utils/currency'
import { getElectronApi, unwrap } from '../../services/ipc'
import { FoodImage } from '../pos/components/FoodImage'
import { useProductCatalog } from '../pos/hooks/useProductCatalog'
import type { BillTotals, PaymentMethodKey, Product } from '../pos/types'
import type { AuthIdentity } from '../../types/electron-api'
import { CheckoutDialog, type CheckoutPayload } from '../pos/components/CheckoutDialog'
import type { DiningTableRecord, TableOrderRecord, TablesSnapshot } from '../tables/types'
import './cashier-menu.css'

interface CashierMenuPageProps {
  token: string | null
  settings: Record<string, unknown>
  cashierName: string
  permissions: string[]
  identity: AuthIdentity | null
}

type OrderTypeKey = 'dine-in' | 'takeaway' | 'delivery'
type QuickFilter = 'all' | 'most-ordered' | 'popular' | 'recent' | 'available'

interface CartLine {
  key: string
  product: Product
  quantity: number
  variantId?: number
  optionChoiceIds: number[]
  legacyModifiers: string[]
  note: string
}

interface HeldDraft {
  id: string
  label: string
  orderType: OrderTypeKey
  table: DiningTableRecord | null
  guests: number
  cart: CartLine[]
  note: string
  createdAt: string
}

const QUICK_NOTES = [
  'No onions',
  'Less spicy',
  'Extra spicy',
  'No sugar',
  'Less sugar',
  'Extra crispy',
  'Serve separately',
]

const HELD_KEY = 'lankaserve.cashier-menu.held'
const RECENT_KEY = 'lankaserve.cashier-menu.recent'
const TABLE_STATUS_LABEL: Record<string, string> = {
  available: 'Available',
  occupied: 'Occupied',
  reserved: 'Reserved',
  cleaning: 'Cleaning',
}

function readStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function lineUnitPrice(line: Pick<CartLine, 'product' | 'variantId' | 'optionChoiceIds'>): number {
  const variant = line.product.sizes.find((size) => size.id === line.variantId)
  const choices = new Set(line.optionChoiceIds)
  const options = line.product.optionGroups.flatMap((group) =>
    group.choices.filter((choice) => choices.has(choice.id)),
  )
  return (
    line.product.price +
    (variant?.priceDelta ?? 0) +
    options.reduce((sum, choice) => sum + choice.priceDelta, 0)
  )
}

function lineLabels(line: CartLine): string[] {
  const variant = line.product.sizes.find((size) => size.id === line.variantId)
  const choices = new Set(line.optionChoiceIds)
  const optionLabels = line.product.optionGroups.flatMap((group) =>
    group.choices.filter((choice) => choices.has(choice.id)).map((choice) => choice.name),
  )
  return [...(variant ? [variant.name] : []), ...optionLabels, ...line.legacyModifiers]
}

function lineKey(
  product: Product,
  quantity: number,
  variantId: number | undefined,
  optionChoiceIds: number[],
  legacyModifiers: string[],
  note: string,
): string {
  void quantity
  return [
    product.id,
    variantId ?? 'base',
    [...optionChoiceIds].sort((a, b) => a - b).join('_'),
    [...legacyModifiers].sort().join('+'),
    note.trim().toLowerCase(),
  ].join(':')
}

function categoryIcon(key: string, name: string) {
  const text = `${key} ${name}`.toLowerCase()
  if (key === 'all') return LayoutGrid
  if (text.includes('cold') || text.includes('salad')) return Snowflake
  if (text.includes('soup')) return Soup
  if (text.includes('sea') || text.includes('fish')) return Fish
  if (text.includes('grill') || text.includes('bbq')) return Drumstick
  if (text.includes('dessert') || text.includes('sweet')) return IceCream
  if (text.includes('beverage') || text.includes('drink') || text.includes('coffee')) return Coffee
  if (text.includes('hot') || text.includes('rice') || text.includes('kottu') || text.includes('biryani')) return Flame
  return UtensilsCrossed
}

function NoteDialog({
  initialValue,
  onSave,
  onClose,
}: {
  initialValue: string
  onSave: (value: string) => void
  onClose: () => void
}) {
  const [value, setValue] = useState(initialValue)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => inputRef.current?.focus(), 40)
    return () => window.clearTimeout(timer)
  }, [])

  const toggleQuick = (note: string) => {
    setValue((current) => {
      const parts = current
        .split(/[\n,]/)
        .map((part) => part.trim())
        .filter(Boolean)
      const index = parts.findIndex((part) => part.toLowerCase() === note.toLowerCase())
      if (index >= 0) parts.splice(index, 1)
      else parts.push(note)
      return parts.join(', ')
    })
  }

  const hasNote = (note: string) =>
    value
      .toLowerCase()
      .split(/[\n,]/)
      .map((part) => part.trim())
      .includes(note.toLowerCase())

  return (
    <div className="cm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Special instructions">
      <div className="cm-modal cm-note-modal">
        <header className="cm-modal-head">
          <div>
            <h2>Special Instructions</h2>
            <p>Use the keyboard, on-screen keyboard or a stylus.</p>
          </div>
          <button type="button" className="cm-modal-close" onClick={onClose} aria-label="Close note editor">
            <X size={20} />
          </button>
        </header>
        <div className="cm-modal-body">
          <textarea
            ref={inputRef}
            className="cm-note-input"
            value={value}
            onChange={(event) => setValue(event.target.value)}
            placeholder="Write a note for the kitchen…"
            rows={5}
            autoFocus
            inputMode="text"
            enterKeyHint="done"
          />
          <div className="cm-note-quick" role="group" aria-label="Quick notes">
            {QUICK_NOTES.map((note) => (
              <button
                key={note}
                type="button"
                className={`cm-quick-chip${hasNote(note) ? ' is-active' : ''}`}
                onClick={() => toggleQuick(note)}
              >
                {note}
              </button>
            ))}
          </div>
        </div>
        <footer className="cm-modal-foot">
          <button type="button" className="cm-btn cm-btn-ghost" onClick={() => setValue('')}>
            Clear
          </button>
          <div className="cm-foot-right">
            <button type="button" className="cm-btn cm-btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="cm-btn cm-btn-primary" onClick={() => onSave(value.trim())}>
              Save Note
            </button>
          </div>
        </footer>
      </div>
    </div>
  )
}

function CustomizeDialog({
  product,
  categoryLabel,
  initialLine,
  onClose,
  onSave,
}: {
  product: Product
  categoryLabel: string
  initialLine: CartLine | null
  onClose: () => void
  onSave: (selection: {
    quantity: number
    variantId?: number
    optionChoiceIds: number[]
    legacyModifiers: string[]
    note: string
  }) => void
}) {
  const [quantity, setQuantity] = useState(initialLine?.quantity ?? 1)
  const [variantId, setVariantId] = useState<number | undefined>(
    initialLine?.variantId ?? product.sizes[0]?.id,
  )
  const [choiceIds, setChoiceIds] = useState<Set<number>>(
    () => new Set(initialLine?.optionChoiceIds ?? []),
  )
  const [legacy, setLegacy] = useState<Set<string>>(
    () => new Set(initialLine?.legacyModifiers ?? []),
  )
  const [note, setNote] = useState(initialLine?.note ?? '')
  const [noteOpen, setNoteOpen] = useState(false)

  const variant = product.sizes.find((size) => size.id === variantId)
  const chosenChoices = product.optionGroups.flatMap((group) =>
    group.choices.filter((choice) => choiceIds.has(choice.id)),
  )
  const price =
    product.price +
    (variant?.priceDelta ?? 0) +
    chosenChoices.reduce((sum, choice) => sum + choice.priceDelta, 0)
  const incomplete =
    (product.sizes.length > 0 && variantId === undefined) ||
    product.optionGroups.some((group) => {
      const count = group.choices.filter((choice) => choiceIds.has(choice.id)).length
      return count < group.minSelect || count > group.maxSelect
    })

  const toggleChoice = (groupId: number, choiceId: number, maxSelect: number) => {
    const group = product.optionGroups.find((item) => item.id === groupId)
    if (!group) return
    setChoiceIds((current) => {
      const next = new Set(current)
      if (next.has(choiceId)) {
        next.delete(choiceId)
        return next
      }
      if (maxSelect <= 1) {
        for (const choice of group.choices) next.delete(choice.id)
        next.add(choiceId)
        return next
      }
      const selected = group.choices.filter((choice) => next.has(choice.id)).length
      if (selected >= maxSelect) return current
      next.add(choiceId)
      return next
    })
  }

  return (
    <div className="cm-modal-backdrop" role="dialog" aria-modal="true" aria-label={`Customise ${product.name}`}>
      <div className="cm-modal cm-custom-modal">
        <header className="cm-modal-head">
          <div className="cm-custom-title">
            <div className="cm-custom-img">
              {product.image ? <FoodImage src={product.image} alt="" /> : <UtensilsCrossed size={22} />}
            </div>
            <div>
              <h2>{product.name}</h2>
              <p>
                {categoryLabel} · Base price {formatLkr(product.price)}
              </p>
            </div>
          </div>
          <button type="button" className="cm-modal-close" onClick={onClose} aria-label="Close customisation">
            <X size={20} />
          </button>
        </header>

        <div className="cm-modal-body cm-custom-body">
          {product.sizes.length > 0 ? (
            <section className="cm-option-group">
              <div className="cm-option-head">
                <strong>Size</strong>
                <span>Required</span>
              </div>
              <div className="cm-option-grid">
                {product.sizes.map((size) => (
                  <button
                    key={size.id}
                    type="button"
                    className={`cm-option-chip${variantId === size.id ? ' is-active' : ''}`}
                    onClick={() => setVariantId(size.id)}
                  >
                    <span>{size.name}</span>
                    <span className="cm-option-price">
                      {size.priceDelta === 0 ? 'Included' : `+ ${formatLkr(size.priceDelta)}`}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ) : null}

          {product.optionGroups.map((group) => {
            const selectedCount = group.choices.filter((choice) => choiceIds.has(choice.id)).length
            const atMax = selectedCount >= group.maxSelect
            return (
              <section className="cm-option-group" key={group.id}>
                <div className="cm-option-head">
                  <strong>{group.name}</strong>
                  <span>
                    {group.minSelect > 0 ? 'Required' : 'Optional'} ·{' '}
                    {group.minSelect === group.maxSelect
                      ? `choose ${group.minSelect}`
                      : `choose ${group.minSelect}-${group.maxSelect}`}
                  </span>
                </div>
                <div className="cm-option-grid">
                  {group.choices.map((choice) => {
                    const selected = choiceIds.has(choice.id)
                    return (
                      <button
                        key={choice.id}
                        type="button"
                        className={`cm-option-chip${selected ? ' is-active' : ''}`}
                        disabled={!selected && atMax}
                        onClick={() => toggleChoice(group.id, choice.id, group.maxSelect)}
                      >
                        <span>{choice.name}</span>
                        <span className="cm-option-price">
                          {choice.priceDelta === 0 ? 'Included' : `+ ${formatLkr(choice.priceDelta)}`}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </section>
            )
          })}

          {product.optionGroups.length === 0 && product.modifiers.length > 0 ? (
            <section className="cm-option-group">
              <div className="cm-option-head">
                <strong>Add-ons</strong>
                <span>Optional</span>
              </div>
              <div className="cm-option-grid">
                {product.modifiers.map((modifier) => {
                  const selected = legacy.has(modifier)
                  return (
                    <button
                      key={modifier}
                      type="button"
                      className={`cm-option-chip${selected ? ' is-active' : ''}`}
                      onClick={() =>
                        setLegacy((current) => {
                          const next = new Set(current)
                          if (next.has(modifier)) next.delete(modifier)
                          else next.add(modifier)
                          return next
                        })
                      }
                    >
                      <span>{modifier}</span>
                    </button>
                  )
                })}
              </div>
            </section>
          ) : null}

          <section className="cm-option-group">
            <div className="cm-option-head">
              <strong>Special instructions</strong>
              <span>Optional</span>
            </div>
            <button type="button" className="cm-note-trigger" onClick={() => setNoteOpen(true)}>
              <NotebookPen size={18} />
              <span>{note ? note : 'Tap to add a note'}</span>
            </button>
          </section>
        </div>

        <footer className="cm-modal-foot cm-custom-foot">
          <div className="cm-qty-stepper">
            <button
              type="button"
              onClick={() => setQuantity((current) => Math.max(1, current - 1))}
              aria-label="Decrease quantity"
            >
              <Minus size={18} />
            </button>
            <span>{quantity}</span>
            <button
              type="button"
              onClick={() => setQuantity((current) => Math.min(99, current + 1))}
              aria-label="Increase quantity"
            >
              <Plus size={18} />
            </button>
          </div>
          <div className="cm-foot-right">
            <button type="button" className="cm-btn cm-btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="cm-btn cm-btn-primary cm-save-item"
              disabled={incomplete}
              onClick={() =>
                onSave({
                  quantity,
                  variantId,
                  optionChoiceIds: [...choiceIds],
                  legacyModifiers: [...legacy],
                  note,
                })
              }
            >
              {initialLine ? 'Update Item' : 'Add Item'} · {formatLkr(price * quantity)}
            </button>
          </div>
        </footer>

        {noteOpen ? (
          <NoteDialog initialValue={note} onSave={(value) => { setNote(value); setNoteOpen(false) }} onClose={() => setNoteOpen(false)} />
        ) : null}
      </div>
    </div>
  )
}

export function CashierMenuPage({ token, settings, cashierName, permissions, identity }: CashierMenuPageProps) {
  const api = getElectronApi()
  // Waiter-only accounts get the ordering view without cashier billing or payment controls.
  // Multi-role accounts that include a cashier/management role keep the full view.
  const roles = identity?.roles ?? []
  const isWaiter =
    roles.includes('waiter') &&
    !roles.some((role) => ['owner', 'system_admin', 'branch_manager', 'cashier'].includes(role))
  const { products, categories, loading: catalogLoading, error: catalogError } = useProductCatalog(token)
  const billing = useMemo(() => ratesFromSettings(settings), [settings])

  const [tablesSnapshot, setTablesSnapshot] = useState<TablesSnapshot | null>(null)
  const [activeCategory, setActiveCategory] = useState('all')
  const [search, setSearch] = useState('')
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all')
  const [orderType, setOrderType] = useState<OrderTypeKey>('dine-in')
  const [selectedTable, setSelectedTable] = useState<DiningTableRecord | null>(null)
  const [guests, setGuests] = useState(2)
  const [customerName, setCustomerName] = useState('')
  const [orderNote, setOrderNote] = useState('')
  const [cart, setCart] = useState<CartLine[]>([])
  const [activeOrder, setActiveOrder] = useState<TableOrderRecord | null>(null)
  const [customize, setCustomize] = useState<{ product: Product; lineKey: string | null } | null>(null)
  const [tablePickerOpen, setTablePickerOpen] = useState(false)
  const [orderNoteOpen, setOrderNoteOpen] = useState(false)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodKey>('cash')
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [heldOpen, setHeldOpen] = useState(false)
  const [held, setHeld] = useState<HeldDraft[]>(() => readStored<HeldDraft[]>(HELD_KEY, []))
  const [recentIds, setRecentIds] = useState<string[]>(() => readStored<string[]>(RECENT_KEY, []))
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [paying, setPaying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const paymentKeyRef = useRef<string | null>(null)

  const canTakeOrders = permissions.includes('tables.operate') || permissions.includes('orders.create')

  const refreshTables = useCallback(async () => {
    if (!token) return
    try {
      const snapshot = unwrap(await api.tables.list(token))
      setTablesSnapshot(snapshot)
    } catch {
      // Tables may be unavailable for a role without table access.
    }
  }, [api, token])

  useEffect(() => {
    const initial = window.setTimeout(() => void refreshTables(), 0)
    const onFocus = () => void refreshTables()
    window.addEventListener('focus', onFocus)
    const timer = window.setInterval(() => void refreshTables(), 15000)
    return () => {
      window.clearTimeout(initial)
      window.removeEventListener('focus', onFocus)
      window.clearInterval(timer)
    }
  }, [refreshTables])

  useEffect(() => {
    try {
      localStorage.setItem(HELD_KEY, JSON.stringify(held))
    } catch {
      // Ignore storage quota errors.
    }
  }, [held])

  useEffect(() => {
    try {
      localStorage.setItem(RECENT_KEY, JSON.stringify(recentIds))
    } catch {
      // Ignore storage quota errors.
    }
  }, [recentIds])

  useEffect(() => {
    if (!error && !notice) return
    const timer = window.setTimeout(() => {
      setError(null)
      setNotice(null)
    }, 6000)
    return () => window.clearTimeout(timer)
  }, [error, notice])

  const categoryNames = useMemo(() => {
    const map = new Map<string, string>()
    for (const category of categories) map.set(category.key, category.name)
    return map
  }, [categories])

  const categoryOptions = useMemo(
    () => [
      { key: 'all', name: 'All Dishes' },
      ...categories.filter((category) => !category.isArchived).map((category) => ({ key: category.key, name: category.name })),
    ],
    [categories],
  )

  const categoryCount = useCallback(
    (key: string) =>
      key === 'all'
        ? products.length
        : products.filter((product) => product.categories.includes(key as Product['categories'][number])).length,
    [products],
  )

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase()
    return products.filter((product) => {
      if (activeCategory !== 'all' && !product.categories.includes(activeCategory as Product['categories'][number])) {
        return false
      }
      if (
        term &&
        !product.name.toLowerCase().includes(term) &&
        !product.description.toLowerCase().includes(term) &&
        !product.code.toLowerCase().includes(term)
      ) {
        return false
      }
      if (quickFilter === 'most-ordered') return product.tags.includes('most-ordered')
      if (quickFilter === 'popular') return product.tags.includes('popular') || Boolean(product.badge)
      if (quickFilter === 'recent') return recentIds.includes(product.id)
      if (quickFilter === 'available') return !product.isSoldOut
      return true
    })
  }, [products, activeCategory, search, quickFilter, recentIds])

  const tableActiveOrder = useCallback(
    (tableId: number) =>
      tablesSnapshot?.orders.find(
        (order) => order.tableId === tableId && ['new', 'preparing', 'ready'].includes(order.status),
      ) ?? null,
    [tablesSnapshot],
  )

  const chooseTable = (table: DiningTableRecord) => {
    setSelectedTable(table)
    setGuests(Math.max(1, Math.min(table.seats, table.guests > 0 ? table.guests : Math.min(2, table.seats))))
    setTablePickerOpen(false)
    const existing = tableActiveOrder(table.id)
    if (existing && existing.id !== activeOrder?.id) {
      if (cart.length > 0 && activeOrder === null) {
        setNotice(`Adding these items to existing order ${existing.orderNo}.`)
      }
      setActiveOrder(existing)
    } else if (!existing && activeOrder?.tableId !== table.id) {
      setActiveOrder(null)
    }
  }

  const changeOrderType = (next: OrderTypeKey) => {
    setOrderType(next)
    if (next !== 'dine-in') {
      setSelectedTable(null)
      if (activeOrder?.tableId !== null && activeOrder !== null) setActiveOrder(null)
    }
  }

  const addLine = (
    product: Product,
    selection: { quantity: number; variantId?: number; optionChoiceIds: number[]; legacyModifiers: string[]; note: string },
    editKey: string | null,
  ) => {
    setCustomize(null)
    if (editKey) {
      setCart((current) =>
        current.map((line) =>
          line.key === editKey
            ? {
                ...line,
                quantity: selection.quantity,
                variantId: selection.variantId,
                optionChoiceIds: [...selection.optionChoiceIds],
                legacyModifiers: [...selection.legacyModifiers],
                note: selection.note,
                key: lineKey(
                  product,
                  selection.quantity,
                  selection.variantId,
                  selection.optionChoiceIds,
                  selection.legacyModifiers,
                  selection.note,
                ),
              }
            : line,
        ),
      )
      return
    }
    const key = lineKey(
      product,
      selection.quantity,
      selection.variantId,
      selection.optionChoiceIds,
      selection.legacyModifiers,
      selection.note,
    )
    setCart((current) => {
      const existing = current.find((line) => line.key === key)
      if (existing) {
        return current.map((line) =>
          line.key === key ? { ...line, quantity: Math.min(99, line.quantity + selection.quantity) } : line,
        )
      }
      return [
        ...current,
        {
          key,
          product,
          quantity: selection.quantity,
          variantId: selection.variantId,
          optionChoiceIds: [...selection.optionChoiceIds],
          legacyModifiers: [...selection.legacyModifiers],
          note: selection.note,
        },
      ]
    })
  }

  const changeCartQty = (key: string, delta: number) => {
    setCart((current) =>
      current.flatMap((line) => {
        if (line.key !== key) return [line]
        const quantity = line.quantity + delta
        return quantity > 0 ? [{ ...line, quantity: Math.min(99, quantity) }] : []
      }),
    )
  }

  const removeCartLine = (key: string) => setCart((current) => current.filter((line) => line.key !== key))

  const changeServerQty = async (lineId: number, delta: number) => {
    if (!token || !activeOrder) return
    const line = activeOrder.lines.find((item) => item.id === lineId)
    if (!line) return
    const quantity = line.quantity + delta
    try {
      if (quantity <= 0) {
        const updated = unwrap(await api.tables.orders.removeLine(token, activeOrder.id, lineId))
        setActiveOrder(updated)
      } else {
        const updated = unwrap(await api.tables.orders.updateLine(token, activeOrder.id, lineId, { quantity }))
        setActiveOrder(updated)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update the order line.')
    }
  }

  const removeServerLine = async (lineId: number) => {
    if (!token || !activeOrder) return
    try {
      const updated = unwrap(await api.tables.orders.removeLine(token, activeOrder.id, lineId))
      setActiveOrder(updated)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to remove the order line.')
    }
  }

  const linePayload = (line: CartLine) => ({
    productId: line.product.id,
    name: line.product.name,
    unitPrice: lineUnitPrice(line),
    quantity: line.quantity,
    modifier:
      [line.note.trim(), ...line.legacyModifiers].filter(Boolean).join(', ') || null,
    variantId: line.variantId,
    optionChoiceIds: line.optionChoiceIds,
    station: 'kitchen',
  })

  const sendToKitchen = async () => {
    if (sending || !token) return
    if (cart.length === 0) {
      setError('Add items to the order first.')
      return
    }
    if (orderType === 'dine-in' && !selectedTable) {
      setError('Select a table before sending a dine-in order.')
      return
    }
    if (orderType !== 'dine-in' && activeOrder) {
      setError('Complete payment for the current kitchen ticket first.')
      return
    }
    setSending(true)
    setError(null)
    try {
      let order: TableOrderRecord
      if (orderType === 'dine-in') {
        if (!selectedTable) throw new Error('Select a table first.')
        let orderId = activeOrder?.id
        if (!orderId) {
          const existing = tableActiveOrder(selectedTable.id)
          if (existing) {
            orderId = existing.id
          } else {
            if (selectedTable.status === 'occupied' || selectedTable.status === 'cleaning') {
              throw new Error(`${selectedTable.number} has no open order that can take new items.`)
            }
            const opened = unwrap(
              await api.tables.orders.open(token, {
                tableId: selectedTable.id,
                guests: Math.max(1, Math.min(selectedTable.seats, guests)),
                note: orderNote.trim(),
              }),
            )
            orderId = opened.id
          }
        }
        let latest: TableOrderRecord | null = null
        for (const line of cart) {
          latest = unwrap(await api.tables.orders.addLine(token, orderId, linePayload(line)))
        }
        if (orderNote.trim() && activeOrder) {
          latest = unwrap(await api.tables.orders.setNote(token, orderId, orderNote.trim()))
        }
        order = unwrap(await api.tables.orders.sendToKitchen(token, orderId))
        void latest
      } else {
        order = unwrap(
          await api.tables.orders.sendFromPos(token, {
            orderType,
            note: orderNote.trim() || null,
            lines: cart.map(linePayload),
          }),
        )
      }
      const recent = [...new Set([...cart.map((line) => line.product.id), ...recentIds])].slice(0, 12)
      setRecentIds(recent)
      setActiveOrder(order)
      setCart([])
      setOrderNote('')
      setNotice(`Order ${order.orderNo} sent to the kitchen.`)
      void refreshTables()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to send the order to the kitchen.')
    } finally {
      setSending(false)
    }
  }

  const holdOrder = () => {
    if (cart.length === 0 && activeOrder === null) {
      setError('There is no order to hold.')
      return
    }
    if (activeOrder) {
      setError('Send payment for the kitchen order before holding a new order.')
      return
    }
    const entry: HeldDraft = {
      id: `hold-${Date.now()}`,
      label: `${selectedTable ? `Table ${selectedTable.number}` : orderType === 'dine-in' ? 'Dine-In' : orderType === 'takeaway' ? 'Takeaway' : 'Delivery'} · ${cart.reduce((sum, line) => sum + line.quantity, 0)} items`,
      orderType,
      table: selectedTable,
      guests,
      cart,
      note: orderNote,
      createdAt: new Date().toISOString(),
    }
    setHeld((current) => [entry, ...current])
    setCart([])
    setOrderNote('')
    setSelectedTable(null)
    setNotice('Order held. Open Held Orders to continue it.')
  }

  const restoreHeld = (entry: HeldDraft) => {
    if (entry.orderType === 'dine-in') {
      const liveTable = tablesSnapshot?.tables.find((table) => table.id === entry.table?.id) ?? entry.table
      setSelectedTable(liveTable)
    } else {
      setSelectedTable(null)
    }
    setOrderType(entry.orderType)
    setGuests(entry.guests)
    setCart(entry.cart)
    setOrderNote(entry.note)
    setActiveOrder(null)
    setHeld((current) => current.filter((item) => item.id !== entry.id))
    setHeldOpen(false)
    setNotice('Held order restored.')
  }

  const clearOrder = () => {
    setCart([])
    setOrderNote('')
    setCustomerName('')
    setClearConfirmOpen(false)
    if (!activeOrder) {
      setSelectedTable(null)
    }
    setNotice(activeOrder ? 'Draft cleared. The sent kitchen order is still open.' : 'Order cleared.')
  }

  const serverLines = useMemo(
    () => (activeOrder?.lines ?? []).filter((line) => line.kitchenStatus !== 'cancelled'),
    [activeOrder],
  )

  const totals: BillTotals = useMemo(() => {
    const computed = computeTotals(
      [
        ...serverLines.map((line) => ({
          unitPriceCents: Math.round(line.unitPrice * 100),
          quantity: line.quantity,
        })),
        ...cart.map((line) => ({
          unitPriceCents: Math.round(lineUnitPrice(line) * 100),
          quantity: line.quantity,
        })),
      ],
      billing,
    )
    return {
      subtotal: computed.subtotalCents / 100,
      serviceCharge: computed.serviceChargeCents / 100,
      governmentTax: computed.taxCents / 100,
      loyaltyReward: computed.discountCents / 100,
      payable: computed.totalCents / 100,
    }
  }, [serverLines, cart, billing])

  const itemCount =
    cart.reduce((sum, line) => sum + line.quantity, 0) +
    serverLines.reduce((sum, line) => sum + line.quantity, 0)

  const canPay = Boolean(activeOrder) && cart.length === 0 && totals.payable > 0 && permissions.includes('payments.take')
  const canPrint = Boolean(activeOrder) && permissions.includes('billing.print')

  const openCheckout = () => {
    if (isWaiter || !canPay) return
    if (!paymentKeyRef.current) paymentKeyRef.current = `cm-${Date.now()}-${Math.random().toString(36).slice(2)}`
    setCheckoutOpen(true)
  }

  const completePayment = async (payload: CheckoutPayload) => {
    if (isWaiter) throw new Error('Waiters cannot take payments.')
    if (!token || !activeOrder || paying) throw new Error('Unable to start payment.')
    setPaying(true)
    try {
      const idempotencyKey = paymentKeyRef.current ?? `cm-${Date.now()}`
      unwrap(await api.tables.orders.applyCharges(token, activeOrder.id))
      unwrap(
        await api.tables.orders.recordPayment(token, activeOrder.id, {
          paymentMethod,
          paymentReference: payload.paymentReference,
          idempotencyKey,
        }),
      )
      unwrap(await api.tables.orders.settle(token, activeOrder.id))
      paymentKeyRef.current = null
      const paidNo = activeOrder.orderNo
      setCheckoutOpen(false)
      setActiveOrder(null)
      setSelectedTable(null)
      setOrderNote('')
      setCustomerName('')
      setNotice(`Payment complete for ${paidNo}.`)
      void refreshTables()
    } catch (cause) {
      throw cause instanceof Error ? cause : new Error('Unable to complete payment.')
    } finally {
      setPaying(false)
    }
  }

  const printBill = async () => {
    if (isWaiter || !token || !activeOrder) return
    try {
      unwrap(await api.tables.printBill(token, activeOrder.id))
      setNotice(`Bill for ${activeOrder.orderNo} is ready to print.`)
      window.setTimeout(() => window.print(), 80)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to print the bill.')
    }
  }

  const orderTypeLabel = orderType === 'dine-in' ? 'Dine-In' : orderType === 'takeaway' ? 'Takeaway' : 'Delivery'

  return (
    <div className="cm-page">
      <header className="cm-topbar">
        <div className="cm-brand">
          <span className="cm-brand-mark"><UtensilsCrossed size={20} /></span>
          <div>
            <h1>Menu &amp; Ordering</h1>
            <p>Take orders by tapping. {cashierName ? `${isWaiter ? 'Waiter' : 'Cashier'}: ${cashierName}` : ''}</p>
          </div>
        </div>
        <div className="cm-order-types" role="group" aria-label="Order type">
          {([
            ['dine-in', 'Dine-In', Table2],
            ['takeaway', 'Takeaway', ShoppingBag],
            ['delivery', 'Delivery', Truck],
          ] as const).map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              className={`cm-type-btn${orderType === key ? ' is-active' : ''}`}
              onClick={() => changeOrderType(key)}
            >
              <Icon size={17} />
              {label}
            </button>
          ))}
        </div>
        <div className="cm-top-actions">
          <button type="button" className="cm-btn cm-btn-ghost" onClick={() => setHeldOpen(true)}>
            <Pause size={17} /> Held ({held.length})
          </button>
          {permissions.includes('orders.view') ? (
            <button type="button" className="cm-btn cm-btn-ghost" onClick={() => void refreshTables()}>
              <RotateCcw size={17} /> Refresh
            </button>
          ) : null}
        </div>
      </header>

      {error ? <div className="cm-banner cm-banner-error" role="alert"><AlertCircle size={17} />{error}</div> : null}
      {notice ? <div className="cm-banner cm-banner-ok" role="status"><CheckCircle2 size={17} />{notice}</div> : null}
      {catalogError ? <div className="cm-banner cm-banner-error" role="alert"><AlertCircle size={17} />{catalogError}</div> : null}

      <div className={`cm-grid${isWaiter ? ' is-waiter' : ''}`}>
        {/* LEFT: categories */}
        <aside className="cm-panel cm-categories" aria-label="Food categories">
          <h2 className="cm-panel-title">Categories</h2>
          <div className="cm-category-list">
            {categoryOptions.map((category) => {
              const Icon = categoryIcon(category.key, category.name)
              return (
                <button
                  key={category.key}
                  type="button"
                  className={`cm-category-btn${activeCategory === category.key ? ' is-active' : ''}`}
                  onClick={() => setActiveCategory(category.key)}
                >
                  <Icon size={20} />
                  <span className="cm-category-name">{category.name}</span>
                  <span className="cm-category-count">{categoryCount(category.key)}</span>
                </button>
              )
            })}
          </div>
        </aside>

        {/* CENTER: menu */}
        <section className="cm-panel cm-menu" aria-label="Food menu">
          <div className="cm-menu-tools">
            <label className="cm-search">
              <Search size={18} />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search dishes or item code…"
                aria-label="Search menu"
              />
              {search ? (
                <button type="button" className="cm-search-clear" onClick={() => setSearch('')} aria-label="Clear search">
                  <X size={16} />
                </button>
              ) : null}
            </label>
            <div className="cm-quick-filters" role="group" aria-label="Menu filters">
              {([
                ['all', 'All', LayoutGrid],
                ['most-ordered', 'Most ordered', Star],
                ['popular', 'Popular', Flame],
                ['recent', 'Recently ordered', History],
                ['available', 'Available', CheckCircle2],
              ] as const).map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  className={`cm-filter-chip${quickFilter === key ? ' is-active' : ''}`}
                  onClick={() => setQuickFilter(key)}
                >
                  <Icon size={15} />
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="cm-menu-scroll">
            {catalogLoading ? <p className="cm-empty">Loading menu…</p> : null}
            {!catalogLoading && filteredProducts.length === 0 ? (
              <p className="cm-empty">No dishes match this search or filter.</p>
            ) : null}
            <div className="cm-product-grid">
              {filteredProducts.map((product) => {
                const soldOut = Boolean(product.isSoldOut)
                const category = product.categories[0] ?? ''
                return (
                  <article key={product.id} className={`cm-card${soldOut ? ' is-sold-out' : ''}`}>
                    <button
                      type="button"
                      className="cm-card-main"
                      disabled={soldOut}
                      onClick={() => setCustomize({ product, lineKey: null })}
                      aria-label={soldOut ? `${product.name} is sold out` : `Add ${product.name} to order`}
                    >
                      <div className="cm-card-img">
                        {product.image ? (
                          <FoodImage src={product.image} alt="" />
                        ) : (
                          <span className="cm-card-placeholder"><UtensilsCrossed size={26} /></span>
                        )}
                        {product.badge ? <span className="cm-card-badge">{product.badge}</span> : null}
                        {soldOut ? <span className="cm-card-soldout">Sold out</span> : null}
                      </div>
                      <div className="cm-card-info">
                        <strong className="cm-card-name">{product.name}</strong>
                        <span className="cm-card-category">{categoryNames.get(category) ?? category}</span>
                        <span className="cm-card-price">{formatLkr(product.price)}</span>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="cm-quick-add"
                      disabled={soldOut}
                      onClick={() => {
                        if (product.sizes.length > 0 || product.optionGroups.length > 0 || product.modifiers.length > 0) {
                          setCustomize({ product, lineKey: null })
                        } else {
                          addLine(product, { quantity: 1, optionChoiceIds: [], legacyModifiers: [], note: '' }, null)
                        }
                      }}
                      aria-label={`Quick add ${product.name}`}
                    >
                      <Plus size={18} /> Quick Add
                    </button>
                  </article>
                )
              })}
            </div>
          </div>
        </section>

        {/* RIGHT: order and bill */}
        <aside className={`cm-panel cm-order${isWaiter ? ' is-waiter' : ''}`} aria-label={isWaiter ? 'Current order' : 'Current order and bill'}>
          <div className="cm-order-head">
            <div>
              <h2 className="cm-panel-title">Current Order</h2>
              <p className="cm-order-no">{activeOrder ? activeOrder.orderNo : 'New order'}</p>
            </div>
            <span className="cm-count-pill">{itemCount} item{itemCount === 1 ? '' : 's'}</span>
          </div>

          <div className="cm-order-meta">
            <div className="cm-meta-row">
              <span className="cm-meta-label">Type</span>
              <span className="cm-meta-value">{orderTypeLabel}</span>
            </div>
            {orderType === 'dine-in' ? (
              <div className="cm-meta-row">
                <span className="cm-meta-label">Table</span>
                <button type="button" className="cm-table-btn" onClick={() => setTablePickerOpen(true)}>
                  {selectedTable ? `Table ${selectedTable.number} · ${selectedTable.zoneName}` : 'Select a table'}
                </button>
              </div>
            ) : null}
            <div className="cm-meta-row">
              <span className="cm-meta-label">Customer</span>
              <input
                type="text"
                className="cm-meta-input"
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
                placeholder="Walk-in customer"
                aria-label="Customer name"
              />
            </div>
            {orderType === 'dine-in' && selectedTable ? (
              <div className="cm-meta-row">
                <span className="cm-meta-label">Guests</span>
                <div className="cm-mini-stepper">
                  <button type="button" onClick={() => setGuests((n) => Math.max(1, n - 1))} aria-label="Fewer guests"><Minus size={15} /></button>
                  <span>{guests}</span>
                  <button
                    type="button"
                    onClick={() => setGuests((n) => Math.min(selectedTable.seats, n + 1))}
                    aria-label="More guests"
                  >
                    <Plus size={15} />
                  </button>
                </div>
              </div>
            ) : null}
            <button type="button" className="cm-order-note-btn" onClick={() => setOrderNoteOpen(true)}>
              <StickyNote size={16} />
              <span>{orderNote ? orderNote : 'Add whole-order note'}</span>
            </button>
          </div>

          <div className="cm-order-items">
            {serverLines.length === 0 && cart.length === 0 ? (
              <div className="cm-order-empty">
                <UtensilsCrossed size={28} />
                <p>No items yet. Tap a dish to add it.</p>
              </div>
            ) : null}
            {serverLines.map((line) => (
              <div key={`server-${line.id}`} className="cm-order-item is-sent">
                <div className="cm-order-item-main">
                  <div className="cm-order-item-top">
                    <strong>{line.name}</strong>
                    <span className="cm-order-line-total">{formatLkr(line.unitPrice * line.quantity)}</span>
                  </div>
                  <div className="cm-order-item-sub">
                    <span>{formatLkr(line.unitPrice)} each</span>
                    <span className="cm-sent-tag">{line.kitchenStatus === 'sent' ? 'Sent' : (line.kitchenStatus ?? 'Sent')}</span>
                  </div>
                  {line.modifier ? <span className="cm-order-item-note">{line.modifier}</span> : null}
                  <div className="cm-order-item-controls">
                    <div className="cm-mini-stepper">
                      <button type="button" onClick={() => void changeServerQty(line.id, -1)} aria-label={`Decrease ${line.name}`}><Minus size={15} /></button>
                      <span>{line.quantity}</span>
                      <button type="button" onClick={() => void changeServerQty(line.id, 1)} aria-label={`Increase ${line.name}`}><Plus size={15} /></button>
                    </div>
                    <button type="button" className="cm-icon-btn is-danger" onClick={() => void removeServerLine(line.id)} aria-label={`Remove ${line.name}`}>
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {cart.map((line) => {
              const labels = lineLabels(line)
              const unit = lineUnitPrice(line)
              const product = line.product
              return (
                <div key={`draft-${line.key}`} className="cm-order-item">
                  <div className="cm-order-item-main">
                    <div className="cm-order-item-top">
                      <strong>{product.name}</strong>
                      <span className="cm-order-line-total">{formatLkr(unit * line.quantity)}</span>
                    </div>
                    <div className="cm-order-item-sub">
                      <span>{formatLkr(unit)} each</span>
                    </div>
                    {labels.length > 0 ? <span className="cm-order-item-modifiers">{labels.join(', ')}</span> : null}
                    {line.note ? <span className="cm-order-item-note"><NotebookPen size={13} /> {line.note}</span> : null}
                    <div className="cm-order-item-controls">
                      <div className="cm-mini-stepper">
                        <button type="button" onClick={() => changeCartQty(line.key, -1)} aria-label={`Decrease ${product.name}`}><Minus size={15} /></button>
                        <span>{line.quantity}</span>
                        <button type="button" onClick={() => changeCartQty(line.key, 1)} aria-label={`Increase ${product.name}`}><Plus size={15} /></button>
                      </div>
                      <button
                        type="button"
                        className="cm-icon-btn"
                        onClick={() => setCustomize({ product, lineKey: line.key })}
                        aria-label={`Edit ${product.name}`}
                      >
                        <Pencil size={15} />
                      </button>
                      <button type="button" className="cm-icon-btn is-danger" onClick={() => removeCartLine(line.key)} aria-label={`Remove ${product.name}`}>
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>

          {!isWaiter ? (
            <>
              <div className="cm-bill">
                <div className="cm-bill-row"><span>Subtotal</span><span>{formatLkr(totals.subtotal)}</span></div>
                <div className="cm-bill-row"><span>Service charge</span><span>{formatLkr(totals.serviceCharge)}</span></div>
                <div className="cm-bill-row"><span>Government tax</span><span>{formatLkr(totals.governmentTax)}</span></div>
                <div className="cm-bill-row"><span>Discount / Loyalty</span><span>{totals.loyaltyReward > 0 ? `- ${formatLkr(totals.loyaltyReward)}` : formatLkr(0)}</span></div>
                <div className="cm-bill-row cm-bill-total"><span>Total payable</span><strong>{formatLkr(totals.payable)}</strong></div>
              </div>

              <div className="cm-pay-methods" role="group" aria-label="Payment method">
                {([['cash', 'Cash', CreditCard], ['card', 'Card', CreditCard], ['lanka-qr', 'LankaQR', CreditCard]] as const).map(([key, label, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    className={`cm-pay-chip${paymentMethod === key ? ' is-active' : ''}`}
                    onClick={() => setPaymentMethod(key)}
                  >
                    <Icon size={15} /> {label}
                  </button>
                ))}
              </div>
            </>
          ) : null}

          <div className="cm-actions">
            <button type="button" className="cm-btn cm-btn-primary cm-send-btn" onClick={() => void sendToKitchen()} disabled={sending || cart.length === 0 || !canTakeOrders}>
              <Send size={18} /> {sending ? 'Sending…' : 'Send to Kitchen'}
            </button>
            <div className="cm-actions-row">
              <button type="button" className="cm-btn cm-btn-ghost" onClick={holdOrder} disabled={sending || paying || (cart.length === 0 && activeOrder === null)}>
                <Pause size={16} /> Hold
              </button>
              <button type="button" className="cm-btn cm-btn-ghost" onClick={() => setClearConfirmOpen(true)} disabled={sending || (cart.length === 0 && activeOrder === null)}>
                <Trash2 size={16} /> Clear
              </button>
            </div>
            {!isWaiter ? (
              <>
                <button type="button" className="cm-btn cm-btn-pay" onClick={openCheckout} disabled={!canPay || sending || paying}>
                  <CreditCard size={18} /> Proceed to Payment
                </button>
                <button type="button" className="cm-btn cm-btn-ghost" onClick={() => void printBill()} disabled={!canPrint || sending || paying}>
                  <Printer size={16} /> Print Bill
                </button>
              </>
            ) : null}
          </div>
        </aside>
      </div>

      {customize ? (
        <CustomizeDialog
          product={customize.product}
          categoryLabel={categoryNames.get(customize.product.categories[0] ?? '') ?? customize.product.categories[0] ?? 'Dish'}
          initialLine={customize.lineKey ? cart.find((line) => line.key === customize.lineKey) ?? null : null}
          onClose={() => setCustomize(null)}
          onSave={(selection) => addLine(customize.product, selection, customize.lineKey)}
        />
      ) : null}

      {orderNoteOpen ? (
        <NoteDialog
          initialValue={orderNote}
          onSave={(value) => {
            setOrderNote(value)
            setOrderNoteOpen(false)
            if (activeOrder) {
              void api.tables.orders
                .setNote(token ?? '', activeOrder.id, value || null)
                .then((result) => {
                  if (result.ok) setActiveOrder(result.data)
                })
                .catch(() => undefined)
            }
          }}
          onClose={() => setOrderNoteOpen(false)}
        />
      ) : null}

      {tablePickerOpen ? (
        <div className="cm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Select a table">
          <div className="cm-modal cm-table-modal">
            <header className="cm-modal-head">
              <div>
                <h2>Select a Table</h2>
                <p>Choose an available table, or add items to a table with an open order.</p>
              </div>
              <button type="button" className="cm-modal-close" onClick={() => setTablePickerOpen(false)} aria-label="Close table selection">
                <X size={20} />
              </button>
            </header>
            <div className="cm-modal-body">
              <div className="cm-table-legend">
                {(['available', 'occupied', 'reserved', 'cleaning'] as const).map((status) => (
                  <span key={status} className={`cm-legend-item is-${status}`}>
                    <i /> {TABLE_STATUS_LABEL[status]}
                  </span>
                ))}
              </div>
              {!tablesSnapshot ? <p className="cm-empty">Loading tables…</p> : null}
              <div className="cm-table-grid">
                {(tablesSnapshot?.tables ?? []).map((table) => {
                  const existing = tableActiveOrder(table.id)
                  const selectable =
                    table.status === 'available' ||
                    table.status === 'reserved' ||
                    (table.status === 'occupied' && Boolean(existing))
                  return (
                    <button
                      key={table.id}
                      type="button"
                      className={`cm-table-card is-${table.status}${selectedTable?.id === table.id ? ' is-selected' : ''}`}
                      disabled={!selectable}
                      onClick={() => chooseTable(table)}
                    >
                      <span className="cm-table-number">{table.number}</span>
                      <span className="cm-table-area">{table.zoneName}</span>
                      <span className="cm-table-seats">{table.seats} seats</span>
                      <span className="cm-table-status">
                        {TABLE_STATUS_LABEL[table.status] ?? table.status}
                        {table.status === 'occupied' && existing ? ` · ${existing.orderNo}` : ''}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
            <footer className="cm-modal-foot">
              <div className="cm-foot-right">
                <button type="button" className="cm-btn cm-btn-ghost" onClick={() => setTablePickerOpen(false)}>Cancel</button>
              </div>
            </footer>
          </div>
        </div>
      ) : null}

      {heldOpen ? (
        <div className="cm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Held orders">
          <div className="cm-modal cm-held-modal">
            <header className="cm-modal-head">
              <div>
                <h2>Held Orders</h2>
                <p>Continue a held order where you left off.</p>
              </div>
              <button type="button" className="cm-modal-close" onClick={() => setHeldOpen(false)} aria-label="Close held orders"><X size={20} /></button>
            </header>
            <div className="cm-modal-body">
              {held.length === 0 ? <p className="cm-empty">No held orders.</p> : null}
              {held.map((entry) => (
                <div key={entry.id} className="cm-held-item">
                  <div>
                    <strong>{entry.label}</strong>
                    <span>{new Date(entry.createdAt).toLocaleTimeString()}</span>
                  </div>
                  <div className="cm-held-actions">
                    <button type="button" className="cm-btn cm-btn-primary" onClick={() => restoreHeld(entry)}>Resume</button>
                    <button type="button" className="cm-btn cm-btn-ghost" onClick={() => setHeld((current) => current.filter((item) => item.id !== entry.id))}>Delete</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {clearConfirmOpen ? (
        <div className="cm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Clear order">
          <div className="cm-modal cm-confirm-modal">
            <header className="cm-modal-head">
              <div>
                <h2>Clear Order?</h2>
                <p>
                  {activeOrder
                    ? 'The sent kitchen order stays open. Only the unsent draft is cleared.'
                    : 'All items in this order will be removed.'}
                </p>
              </div>
            </header>
            <footer className="cm-modal-foot">
              <div className="cm-foot-right">
                <button type="button" className="cm-btn cm-btn-ghost" onClick={() => setClearConfirmOpen(false)}>Cancel</button>
                <button type="button" className="cm-btn cm-btn-danger" onClick={clearOrder}>Clear Order</button>
              </div>
            </footer>
          </div>
        </div>
      ) : null}

      {!isWaiter && checkoutOpen && activeOrder ? (
        <CheckoutDialog
          totals={totals}
          method={paymentMethod}
          onClose={() => setCheckoutOpen(false)}
          onComplete={completePayment}
        />
      ) : null}
    </div>
  )
}
