// Waiter Menu Page — dedicated order-taking screen for the Waiter role.
// Browse the menu, build an order on a table, and send it to the kitchen.
// Payment is NOT handled here — that remains the cashier's responsibility at
// the POS. All business logic flows through existing IPC services.

import { useCallback, useEffect, useMemo, useState } from 'react'

import { formatLkr } from '../../utils/currency'
import { getElectronApi, unwrap } from '../../services/ipc'
import type { BillTotals } from '../pos/types'

import './WaiterMenuPage.css'

interface WaiterMenuPageProps {
  token: string | null
  settings: Record<string, unknown>
  cashierName: string
}

interface MenuItem {
  id: string
  code: string
  name: string
  description: string
  price: number
  image: string
  badge: string | null
  categories: string[]
  tags: string[]
  modifiers: string[]
  isSoldOut: boolean
}

interface CartLine {
  id: string
  productId: string
  name: string
  unitPrice: number
  quantity: number
  modifiers: string[]
  notes: string | null
}

interface CategoryOption {
  key: string
  name: string
}

interface WaiterTable {
  id: number
  number: string
  status: string
  seats: number
}

export function WaiterMenuPage({ token, settings, cashierName }: WaiterMenuPageProps) {
  const api = getElectronApi()

  const [products, setProducts] = useState<MenuItem[]>([])
  const [categories, setCategories] = useState<CategoryOption[]>([])
  const [tables, setTables] = useState<WaiterTable[]>([])
  const [activeCategory, setActiveCategory] = useState<string>('all')
  const [search, setSearch] = useState('')
  const [cart, setCart] = useState<CartLine[]>([])
  const [selectedTableId, setSelectedTableId] = useState<number | null>(null)
  const [selectedTableNumber, setSelectedTableNumber] = useState<string>('')
  const [orderId, setOrderId] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [submitBusy, setSubmitBusy] = useState(false)
  const [kitchenSubmitOpen, setKitchenSubmitOpen] = useState(false)

  // Billing rates from settings
  const billing = useMemo(() => {
    const numberSetting = (key: string): number => {
      const value = settings[key]
      return typeof value === 'number' && Number.isFinite(value) ? value : 0
    }
    const rounding = String(settings['billing.cashRounding'] ?? 'none')
    return {
      serviceChargeEnabled: settings['billing.serviceChargeEnabled'] === true,
      serviceChargeRate: numberSetting('billing.serviceChargeRate'),
      taxEnabled: settings['billing.taxEnabled'] === true,
      taxRate: numberSetting('billing.taxRate'),
      cashRounding: rounding === 'up' || rounding === 'down' || rounding === 'nearest' ? rounding : 'none',
    }
  }, [settings])

  const subtotalCents = useMemo(() => {
    return cart.reduce((s, l) => s + Math.round(l.unitPrice * 100) * Math.round(l.quantity), 0)
  }, [cart])

  const serviceChargeCents = useMemo(() => {
    return billing.serviceChargeEnabled
      ? Math.round((subtotalCents * billing.serviceChargeRate) / 100)
      : 0
  }, [subtotalCents, billing])

  const taxCents = useMemo(() => {
    return billing.taxEnabled ? Math.round((subtotalCents * billing.taxRate) / 100) : 0
  }, [subtotalCents, billing])

  const payableCents = useMemo(() => {
    let total = subtotalCents + serviceChargeCents + taxCents
    if (billing.cashRounding === 'up') total = Math.ceil(total / 100) * 100
    else if (billing.cashRounding === 'down') total = Math.floor(total / 100) * 100
    else if (billing.cashRounding === 'nearest') total = Math.round(total / 100) * 100
    return total
  }, [subtotalCents, serviceChargeCents, taxCents, billing.cashRounding])

  const billTotals: BillTotals = {
    subtotal: subtotalCents / 100,
    serviceCharge: serviceChargeCents / 100,
    governmentTax: taxCents / 100,
    loyaltyReward: 0,
    payable: payableCents / 100,
  }

  const itemCount = useMemo(() => cart.reduce((s, l) => s + l.quantity, 0), [cart])

  const filteredProducts = useMemo(() => {
    const term = search.trim().toLowerCase()
    return products.filter((p) => {
      const matchCat = activeCategory === 'all' || p.categories.includes(activeCategory)
      const matchSearch =
        term === '' ||
        p.name.toLowerCase().includes(term) ||
        p.description.toLowerCase().includes(term)
      return matchCat && matchSearch && !p.isSoldOut
    })
  }, [products, activeCategory, search])

  // Load menu and tables on mount
  useEffect(() => {
    let active = true
    void (async () => {
      try {
        setLoading(true)
        setError(null)
        const [productsResult, categoriesResult, tablesResult] = await Promise.all([
          api.menu.products(token!),
          api.menu.categories(token!),
          api.tables.list(token!),
        ])
        if (!active) return
        const menuProducts = unwrap(productsResult) as unknown as Array<{
          id: number | string
          code: string
          name: string
          description: string
          price: number
          image: string
          badge: string | null
          categories: string[]
          tags: string[]
          modifiers: string[]
          isSoldOut: boolean
        }>
        setProducts(
          menuProducts.map((p) => ({
            id: String(p.id),
            code: p.code,
            name: p.name,
            description: p.description,
            price: p.price,
            image: p.image,
            badge: p.badge,
            categories: p.categories,
            tags: p.tags,
            modifiers: p.modifiers,
            isSoldOut: p.isSoldOut,
          })),
        )
        const catList = unwrap(categoriesResult) as Array<{ key: string; name: string }>
        setCategories(catList.map((c) => ({ key: c.key, name: c.name })))
        const snapshot = unwrap(tablesResult) as { tables: Array<{ id: number; number: string; status: string; seats: number }> }
        setTables(
          snapshot.tables.filter((t) => t.status !== 'cleaning'),
        )
      } catch (cause) {
        if (!active) return
        setError(cause instanceof Error ? cause.message : 'Unable to load menu and tables.')
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [token, api])

  const addProduct = useCallback((product: MenuItem) => {
    setCart((current) => {
      const existing = current.find((line) => line.productId === product.id)
      if (existing) {
        return current.map((line) =>
          line.productId === product.id ? { ...line, quantity: line.quantity + 1 } : line,
        )
      }
      return [
        ...current,
        {
          id: product.id,
          productId: product.id,
          name: product.name,
          unitPrice: product.price,
          quantity: 1,
          modifiers: [],
          notes: null,
        },
      ]
    })
  }, [])

  const increaseQty = useCallback((productId: string) => {
    setCart((current) =>
      current.map((line) =>
        line.productId === productId ? { ...line, quantity: line.quantity + 1 } : line,
      ),
    )
  }, [])

  const decreaseQty = useCallback((productId: string) => {
    setCart((current) =>
      current
        .map((line) =>
          line.productId === productId ? { ...line, quantity: Math.max(0, line.quantity - 1) } : line,
        )
        .filter((line) => line.quantity > 0),
    )
  }, [])

  const removeLine = useCallback((productId: string) => {
    setCart((current) => current.filter((line) => line.productId !== productId))
  }, [])

  const clearCart = useCallback(() => {
    setCart([])
  }, [])

  const openTable = useCallback(async (tableId: number, tableNumber: string) => {
    setError(null)
    try {
      const result = await api.tables.orders.open(token!, {
        tableId,
        orderType: 'dine_in',
        guests: 1,
        note: '',
      })
      const order = unwrap(result)
      setOrderId(order.id)
      setSelectedTableId(tableId)
      setSelectedTableNumber(tableNumber)
      setNotice(`Order ${order.orderNo} opened on table ${tableNumber}.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to open table order.')
    }
  }, [token, api])

  const sendToKitchen = useCallback(async () => {
    if (!orderId || cart.length === 0) return
    setSubmitBusy(true)
    setError(null)
    try {
      await api.tables.orders.sendToKitchen(token!, orderId, { allowShortage: false, reason: '' })
      setNotice('Order sent to the kitchen.')
      setKitchenSubmitOpen(false)
      setOrderId(null)
      setSelectedTableId(null)
      setSelectedTableNumber('')
      setCart([])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Failed to send order to kitchen.')
    } finally {
      setSubmitBusy(false)
    }
  }, [token, api, orderId, cart.length])

  const canCreateOrder = cart.length > 0 && selectedTableId !== null && orderId !== null

  return (
    <div className="wm-page">
      <header className="wm-header">
        <div className="wm-header-brand">
          <span className="wm-brand-mark">LS</span>
          <div className="wm-brand-info">
            <h1 className="wm-title">Waiter Menu</h1>
            <p className="wm-subtitle">Take orders and send to the kitchen</p>
          </div>
        </div>

        <div className="wm-header-actions">
          <div className="wm-table-chip">
            {selectedTableNumber ? (
              <>
                <span className="wm-table-label">Table</span>
                <span className="wm-table-number">{selectedTableNumber}</span>
              </>
            ) : (
              <span className="wm-table-label wm-table-label-empty">No table selected</span>
            )}
          </div>
          {cart.length > 0 && (
            <button
              type="button"
              className="wm-btn wm-btn-primary wm-btn-print"
              onClick={() => setKitchenSubmitOpen(true)}
              disabled={submitBusy}
            >
              {submitBusy ? 'Sending…' : 'Send to Kitchen'}
            </button>
          )}
        </div>
      </header>

      {error ? <div className="wm-banner wm-banner-error" role="alert">{error}</div> : null}
      {notice ? <div className="wm-banner wm-banner-notice" role="status">{notice}</div> : null}

      {loading ? (
        <div className="wm-loading">Loading menu and tables…</div>
      ) : (
        <div className="wm-body">
          <aside className="wm-sidebar">
            <div className="wm-section">
              <label className="wm-section-label">Search</label>
              <div className="wm-search-wrap">
                <span className="wm-search-icon">🔍</span>
                <input
                  className="wm-search-input"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search items…"
                />
              </div>
            </div>

            <div className="wm-section">
              <label className="wm-section-label">Categories</label>
              <div className="wm-category-filter">
                {categories.map((cat) => (
                  <button
                    key={cat.key}
                    type="button"
                    className={`wm-category-chip${activeCategory === cat.key ? ' is-active' : ''}`}
                    onClick={() => setActiveCategory(cat.key)}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="wm-section wm-section-tables">
              <label className="wm-section-label">Available Tables</label>
              <div className="wm-table-selector">
                {tables.map((table) => {
                  const isSelected = selectedTableId === table.id
                  const isOccupied = table.status === 'occupied'
                  const isAvailable = table.status === 'available'
                  const isDisabled = isOccupied || table.status === 'cleaning' || table.status === 'reserved'
                  return (
                    <button
                      key={table.id}
                      type="button"
                      className={`wm-table-chip${isSelected ? ' is-selected' : ''}${isDisabled ? ' is-disabled' : ''}${isAvailable ? ' is-available' : ''}`}
                      onClick={() => (isDisabled ? undefined : openTable(table.id, table.number))}
                      disabled={isDisabled}
                      title={
                        isDisabled
                          ? `${table.number} is ${table.status}`
                          : `Select table ${table.number}`
                      }
                    >
                      <span className="wm-table-number">{table.number}</span>
                      <span className="wm-table-seats">{table.seats}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          </aside>

          <main className="wm-main">
            <div className="wm-products">
              {filteredProducts.length === 0 ? (
                <div className="wm-empty-state">
                  <span className="wm-empty-icon">🍽️</span>
                  <h3 className="wm-empty-title">No matching dishes</h3>
                  <p className="wm-empty-text">Try a different search or clear the current filter.</p>
                </div>
              ) : (
                <div className="wm-product-grid">
                  {filteredProducts.map((product) => {
                    const inCart = cart.some((l) => l.productId === product.id)
                    return (
                      <button
                        key={product.id}
                        type="button"
                        className={`wm-product-card${product.isSoldOut ? ' is-sold-out' : ''}${inCart ? ' is-selected' : ''}`}
                        disabled={product.isSoldOut}
                        onClick={() => {
                          if (!product.isSoldOut) addProduct(product)
                        }}
                        aria-label={product.isSoldOut ? `${product.name} is sold out` : `Add ${product.name} to order`}
                      >
                        <div className="wm-product-image-wrap">
                          {product.image ? (
                            <img
                              className="wm-product-image"
                              src={product.image}
                              alt=""
                              loading="lazy"
                            />
                          ) : (
                            <div className="wm-product-image-placeholder">
                              <span className="wm-product-image-icon">🍽️</span>
                            </div>
                          )}
                          {product.badge ? (
                            <span className={`wm-product-badge wm-badge-${product.badge.toLowerCase().replace(/\s+/g, '-')}`}>
                              {product.badge}
                            </span>
                          ) : null}
                          {product.isSoldOut ? (
                            <span className="wm-sold-out-badge">Sold out</span>
                          ) : null}
                        </div>
                        <div className="wm-product-info">
                          <span className="wm-product-name">{product.name}</span>
                          <span className="wm-product-price">{formatLkr(product.price)}</span>
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="wm-order-panel">
              <div className="wm-order-panel-header">
                <h2 className="wm-order-panel-title">Current Order</h2>
                <span className="wm-order-panel-item-count">{itemCount} item{itemCount === 1 ? '' : 's'}</span>
              </div>

              <div className="wm-order-items">
                {cart.length === 0 ? (
                  <div className="wm-order-empty">
                    <span className="wm-empty-icon">🍽️</span>
                    <p className="wm-empty-text">No items added yet</p>
                  </div>
                ) : (
                  cart.map((line) => (
                    <div key={line.id} className="wm-order-item">
                      <div className="wm-order-item-info">
                        <strong className="wm-order-item-name">{line.name}</strong>
                        {line.modifiers.length > 0 ? (
                          <span className="wm-order-item-modifiers">{line.modifiers.join(', ')}</span>
                        ) : null}
                        <div className="wm-order-item-qty-controls">
                          <button
                            type="button"
                            className="wm-qty-btn wm-qty-btn-decrease"
                            onClick={() => decreaseQty(line.productId)}
                            aria-label={`Decrease ${line.name}`}
                          >
                            −
                          </button>
                          <span className="wm-qty-value">{line.quantity}</span>
                          <button
                            type="button"
                            className="wm-qty-btn wm-qty-btn-increase"
                            onClick={() => increaseQty(line.productId)}
                            aria-label={`Increase ${line.name}`}
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <div className="wm-order-item-price">
                        <span className="wm-order-item-line-total">{formatLkr(line.unitPrice * line.quantity)}</span>
                        <button
                          type="button"
                          className="wm-order-item-remove"
                          onClick={() => removeLine(line.productId)}
                          aria-label={`Remove ${line.name}`}
                        >
                          ✕
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="wm-order-totals">
                <div className="wm-total-row">
                  <span className="wm-total-label">Subtotal</span>
                  <span className="wm-total-value">{formatLkr(billTotals.subtotal)}</span>
                </div>
                {billTotals.serviceCharge > 0 && (
                  <div className="wm-total-row wm-total-row-service">
                    <span className="wm-total-label">Service charge</span>
                    <span className="wm-total-value">{formatLkr(billTotals.serviceCharge)}</span>
                  </div>
                )}
                {billTotals.governmentTax > 0 && (
                  <div className="wm-total-row wm-total-row-tax">
                    <span className="wm-total-label">Government tax</span>
                    <span className="wm-total-value">{formatLkr(billTotals.governmentTax)}</span>
                  </div>
                )}
                <div className="wm-total-row wm-total-row-grand">
                  <span className="wm-total-label wm-total-label-grand">Total payable</span>
                  <span className="wm-total-value wm-total-value-grand">{formatLkr(billTotals.payable)}</span>
                </div>
              </div>

              <div className="wm-order-actions">
                <button
                  type="button"
                  className="wm-btn wm-btn-secondary"
                  onClick={clearCart}
                  disabled={cart.length === 0 || submitBusy}
                >
                  Clear Order
                </button>
                <button
                  type="button"
                  className="wm-btn wm-btn-primary wm-btn-print"
                  onClick={() => setKitchenSubmitOpen(true)}
                  disabled={!canCreateOrder || submitBusy}
                >
                  {submitBusy ? 'Sending…' : 'Send to Kitchen'}
                </button>
              </div>
            </div>
          </main>
        </div>
      )}

      {kitchenSubmitOpen && orderId !== null && cart.length > 0 && (
        <div className="wm-modal-backdrop" role="dialog" aria-modal="true" aria-label="Send to kitchen">
          <div className="wm-modal">
            <div className="wm-modal-header">
              <h2>Send to Kitchen</h2>
              <button type="button" className="wm-modal-close" onClick={() => setKitchenSubmitOpen(false)} aria-label="Close">
                ✕
              </button>
            </div>
            <div className="wm-modal-body">
              <div className="wm-kitchen-summary">
                <div className="wm-kitchen-row">
                  <span className="wm-kitchen-label">Order</span>
                  <span className="wm-kitchen-value">#{orderId}</span>
                </div>
                <div className="wm-kitchen-row">
                  <span className="wm-kitchen-label">Table</span>
                  <span className="wm-kitchen-value">{selectedTableNumber}</span>
                </div>
                <div className="wm-kitchen-row">
                  <span className="wm-kitchen-label">Cashier</span>
                  <span className="wm-kitchen-value">{cashierName}</span>
                </div>
                <div className="wm-kitchen-row wm-kitchen-row-total">
                  <span className="wm-kitchen-label">Total</span>
                  <span className="wm-kitchen-value">{formatLkr(billTotals.payable)}</span>
                </div>
                <div className="wm-kitchen-row">
                  <span className="wm-kitchen-label">Items</span>
                  <span className="wm-kitchen-value">{itemCount}</span>
                </div>
              </div>
            </div>
            <div className="wm-modal-footer">
              <button type="button" className="wm-btn wm-btn-secondary" onClick={() => setKitchenSubmitOpen(false)}>
                Cancel
              </button>
              <button type="button" className="wm-btn wm-btn-primary" onClick={sendToKitchen} disabled={submitBusy}>
                {submitBusy ? 'Sending…' : 'Confirm & Send'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
