import { useCallback, useDeferredValue, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'

import { getElectronApi, unwrap } from '../../services/ipc'
import type { PosSaleRecord } from '../../types/electron-api'
import { formatLkr } from '../../utils/currency'
import { ratesFromSettings } from '../../../electron/shared/billing'
import { settingString } from '../shell/hooks/useAppSettings'
import type { DeviceStatuses } from '../shell/hooks/useDeviceStatus'
import {
  BillScanDialog,
  BillSummary,
  CategorySidebar,
  CurrentLedger,
  MenuSearch,
  OrderTypeSelector,
  POSStatusBar,
  POSTopBar,
  PaymentMethods,
  PrintReceiptDialog,
  ProductGrid,
  QRScanDialog,
  QuickServe,
  useDeliveryPlatformSelection,
  VoiceOrderDialog,
} from './components'
import { CheckoutDialog, type CheckoutPayload } from './components/CheckoutDialog'
import { ProductOptionsDialog } from './components/ProductOptionsDialog'
import { RecallDialog } from './components/RecallDialog'
import { FILTER_CHIPS, ORDER_TYPES } from './data/sampleData'
import { filterProducts } from './filterProducts'
import { archiveBill, findArchivedBill } from './bill-archive'
import {
  ACTIVE_ORDER_VERSION,
  clearActiveOrderFor,
  readActiveOrderFor,
  writeActiveOrder,
  type ActiveOrderDraft,
} from './active-order'
import {
  newSaleIdempotencyKey,
  readPendingCheckout,
  writePendingCheckout,
  type PendingCheckout,
  type PendingSalePayload,
} from './pending-checkout'
import { usePosOrder } from './hooks/usePosOrder'
import type { AddProductInput } from './hooks/usePosOrder'
import { usePosUi } from './hooks/usePosUi'
import { useProductCatalog } from './hooks/useProductCatalog'
import type { CategoryKey, HeldOrder, Product, QuickServeItem } from './types'

interface POSPageProps {
  token?: string | null
  settings?: Record<string, unknown>
  devices: DeviceStatuses
  cashierName?: string
  registerBeforeSignOut?: (handler: (() => void) | null) => void
}

const HELD_ORDERS_KEY = 'lankaserve.pos.held-orders'

function readHeldOrders(): HeldOrder[] {
  try {
    const raw = localStorage.getItem(HELD_ORDERS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? (parsed as HeldOrder[]) : []
  } catch {
    return []
  }
}

function writeHeldOrders(orders: HeldOrder[]) {
  try {
    // Photo data URLs would exhaust the quota and lose held orders.
    const json = JSON.stringify(orders, (key, value: unknown) =>
      key === 'image' && typeof value === 'string' && value.startsWith('data:') ? '' : value,
    )
    localStorage.setItem(HELD_ORDERS_KEY, json)
  } catch {
    // ignore storage failures
  }
}

function createHeldLabel(orderType: string, count: number) {
  const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(new Date())
  return `${orderType} · ${count} item${count === 1 ? '' : 's'} · ${time}`
}

export function POSPage({ token = null, settings = {}, devices, cashierName = '', registerBeforeSignOut }: POSPageProps) {
  const billing = useMemo(() => ratesFromSettings(settings), [settings])
  const terminalId = settingString(settings, 'terminal.id', 'TERM-01')
  const [restoredDraft] = useState<ActiveOrderDraft | null>(() =>
    readActiveOrderFor({ terminalId, cashierName }),
  )
  const order = usePosOrder(billing, restoredDraft?.lines)
  const ui = usePosUi(
    restoredDraft
      ? { orderType: restoredDraft.orderType, paymentMethod: restoredDraft.paymentMethod }
      : undefined,
  )
  const orderTypeLabel = useMemo(
    () => ORDER_TYPES.find((type) => type.key === ui.orderType)?.label ?? 'Dine-In',
    [ui.orderType],
  )
  const { products, categories: menuCategories } = useProductCatalog(token)
  const categoryOptions = useMemo(
    () => [
      { key: 'all' as CategoryKey, label: 'All Dishes' },
      ...menuCategories
        .filter((category) => !category.isArchived)
        .map((category) => ({ key: category.key as CategoryKey, label: category.name })),
    ],
    [menuCategories],
  )
  const quickServeItems = useMemo<QuickServeItem[]>(
    () =>
      products
        .filter((product) => product.tags.includes('quick') && product.isSoldOut !== true)
        .slice(0, 4)
        .map((product, index) => ({
          id: product.id,
          name: product.name,
          price: product.price,
          image: product.image,
          shortcut: `F${8 - index}`,
        })),
    [products],
  )
  const searchRef = useRef<HTMLInputElement>(null)
  const checkoutSubmissionRef = useRef<{ key: string; signature: string } | null>(null)
  const setOrderType = ui.setOrderType
  const addQuickServe = order.addQuickServe
  const { selectedPlatform, selectPlatform } = useDeliveryPlatformSelection()

  const [heldOrders, setHeldOrders] = useState<HeldOrder[]>(readHeldOrders)
  const [choosingProduct, setChoosingProduct] = useState<Product | null>(null)
  const [voiceOrderOpen, setVoiceOrderOpen] = useState(false)
  const [sentLineIds, setSentLineIds] = useState<Set<string>>(
    () => new Set(restoredDraft?.sentLineIds ?? []),
  )
  const [recallOpen, setRecallOpen] = useState(false)
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [pendingRecovery, setPendingRecovery] = useState<PendingCheckout | null>(() => readPendingCheckout())
  const [recoveryBusy, setRecoveryBusy] = useState(false)
  const [recoveryError, setRecoveryError] = useState<string | null>(null)
  const [completedSale, setCompletedSale] = useState<PosSaleRecord | null>(null)
  const [printSale, setPrintSale] = useState<PosSaleRecord | null>(null)
  const [printIsReprint, setPrintIsReprint] = useState(false)
  const [scanOpen, setScanOpen] = useState(false)
  const [qrScanOpen, setQrScanOpen] = useState(false)
  const [notice, setNotice] = useState<string | null>(() =>
    restoredDraft ? 'Restored saved order.' : null,
  )
  const restaurantName = settingString(settings, 'restaurant.name', 'LankaServe RMS')
  const branchName = settingString(settings, 'branch.name', 'Main Branch')
  const thankYouMessage = settingString(settings, 'printer.receiptFooter', 'Thank you! Please come again.')
  const { kds, printer } = devices

  useEffect(() => {
    writeHeldOrders(heldOrders)
  }, [heldOrders])

  useEffect(() => {
    if (order.lines.length === 0) {
      clearActiveOrderFor({ terminalId, cashierName })
      return
    }
    writeActiveOrder({
      version: ACTIVE_ORDER_VERSION,
      terminalId,
      cashierName,
      orderType: ui.orderType,
      paymentMethod: ui.paymentMethod,
      lines: order.lines,
      sentLineIds: [...sentLineIds],
      updatedAt: new Date().toISOString(),
    })
  }, [cashierName, order.lines, sentLineIds, terminalId, ui.orderType, ui.paymentMethod])

  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => setNotice(null), 2400)
    return () => window.clearTimeout(t)
  }, [notice])

  const search = useDeferredValue(ui.search)
  const filteredProducts = useMemo(
    () => filterProducts(products, { search, category: ui.category, activeChip: ui.activeChip }),
    [products, ui.activeChip, ui.category, search],
  )

  const handleVoiceOrderConfirm = (items: AddProductInput[]) => {
    order.addProducts(items)
    const totalItems = items.reduce((sum, item) => sum + (item.quantity ?? 1), 0)
    setNotice(
      totalItems === 1
        ? 'Added 1 item from voice order'
        : `Added ${totalItems} items from voice order`,
    )
    setVoiceOrderOpen(false)
  }

  const selectedProductIds = useMemo(
    () => new Set(order.lines.map((line) => line.productId)),
    [order.lines],
  )

  // Stable, so memoised product cards skip re-rendering on cart changes and typing.
  const addProduct = order.addProduct
  const addProductToOrder = useCallback((product: Product) => {
    if (product.sizes.length > 0 || product.optionGroups.length > 0) {
      setChoosingProduct(product)
      return
    }
    addProduct(product)
  }, [addProduct])

  const unsentLines = order.lines.filter((line) => !sentLineIds.has(line.id))

  const checkoutSignature = useMemo(
    () =>
      JSON.stringify({
        orderType: ui.orderType,
        paymentMethod: ui.paymentMethod,
        total: order.totals.payable,
        lines: order.lines.map((line) => ({
          productId: line.productId,
          name: line.name,
          unitPrice: line.unitPrice,
          quantity: line.quantity,
          modifiers: line.modifiers,
          variantId: line.variantId ?? null,
          optionChoiceIds: line.optionChoiceIds ?? [],
        })),
      }),
    [ui.orderType, ui.paymentMethod, order.lines, order.totals.payable],
  )

  const beginCheckout = () => {
    // An unconfirmed submission from a previous session must be resolved before
    // starting another checkout, so a lost response cannot become a second sale.
    const pending = readPendingCheckout()
    if (
      pending &&
      (pending.signature !== checkoutSignature ||
        pending.idempotencyKey !== checkoutSubmissionRef.current?.key)
    ) {
      setPendingRecovery(pending)
      setRecoveryError(null)
      return
    }
    // Keep the same key while the same cart is being retried; issue a fresh key
    // once the cart, order type or payment method has changed.
    if (checkoutSubmissionRef.current?.signature !== checkoutSignature) {
      checkoutSubmissionRef.current = {
        key: newSaleIdempotencyKey(),
        signature: checkoutSignature,
      }
    }
    setCheckoutOpen(true)
  }

  const sendToKitchen = async (stockOverride?: { allowShortage: boolean; reason: string }) => {
    if (!token) {
      setNotice('Sign in to send items to the kitchen.')
      return
    }
    if (unsentLines.length === 0) {
      setNotice('Everything in this order was already sent.')
      return
    }
    try {
      const ticket = unwrap(
        await getElectronApi().tables.orders.sendFromPos(token, {
          orderType: ui.orderType,
          stockOverride,
          lines: unsentLines.map((line) => ({
            productId: line.productId,
            name: line.name,
            unitPrice: line.unitPrice,
            quantity: line.quantity,
            modifier: line.modifiers.join(', ') || null,
            station: 'kitchen',
          })),
        }),
      )
      setSentLineIds(
        (current) => new Set([...current, ...unsentLines.map((line) => line.id)]),
      )
      setNotice(
        `Sent ${unsentLines.length} item${unsentLines.length === 1 ? '' : 's'} to the kitchen (${ticket.orderNo}).`,
      )
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Unable to send to the kitchen.'
      setNotice(message)
      if (message.startsWith('Insufficient stock:')) {
        const reason = window.prompt(`${message}\n\nManager override reason (requires authorization):`)
        if (reason && reason.trim()) {
          await sendToKitchen({ allowShortage: true, reason: reason.trim() })
        }
      }
    }
  }

  const holdCurrentOrder = (source: 'hold' | 'save') => {
    if (order.lines.length === 0) {
      setNotice('No items to hold.')
      return
    }
    const entry: HeldOrder = {
      id: `hold-${Date.now()}`,
      label: createHeldLabel(ui.orderType, order.itemCount),
      orderType: ui.orderType,
      paymentMethod: ui.paymentMethod,
      lines: order.lines.map((line) => ({ ...line, modifiers: [...line.modifiers] })),
      createdAt: new Date().toISOString(),
      createdBy: cashierName || 'Unknown',
    }
    setHeldOrders((current) => [entry, ...current])
    writeActiveOrder(null)
    order.clearOrder()
    setSentLineIds(new Set())
    setNotice(source === 'save' ? 'Order saved to held tickets.' : 'Order moved to held tickets.')
  }

  // Switching user or locking the terminal must never lose an unfinished order.
  const holdOnSignOut = useEffectEvent(() => {
    if (order.lines.length > 0) holdCurrentOrder('hold')
  })

  useEffect(() => {
    registerBeforeSignOut?.(() => holdOnSignOut())
    return () => registerBeforeSignOut?.(null)
  }, [registerBeforeSignOut])

  const handleRecall = (held: HeldOrder) => {
    if (order.lines.length > 0) {
      const ok = window.confirm('Replace the current order with the selected held ticket?')
      if (!ok) return
    }
    // Held tickets are saved without photo data, so take the picture from the menu again.
    const images = new Map(products.map((product) => [product.id, product.image]))
    order.replaceLines(
      held.lines.map((line) => ({ ...line, image: line.image || (images.get(line.productId) ?? '') })),
    )
    setSentLineIds(new Set())
    ui.setOrderType(held.orderType)
    ui.setPaymentMethod(held.paymentMethod)
    setHeldOrders((current) => current.filter((item) => item.id !== held.id))
    setRecallOpen(false)
    setNotice('Held ticket recalled.')
  }

  const handleDeleteHeld = (id: string) => {
    setHeldOrders((current) => current.filter((item) => item.id !== id))
  }

  const handleVoid = () => {
    if (order.lines.length === 0) {
      setNotice('No items to void.')
      return
    }
    const ok = window.confirm('Void the current order? This will clear all items.')
    if (!ok) return
    writeActiveOrder(null)
    order.clearOrder()
    setSentLineIds(new Set())
    setNotice('Current order voided.')
  }

  const handleClear = () => {
    if (order.lines.length === 0) return
    const ok = window.confirm('Clear all items from the current order?')
    if (!ok) return
    writeActiveOrder(null)
    order.clearOrder()
    setSentLineIds(new Set())
    setNotice('Order cleared.')
  }

  const submitSalePayload = async (payload: PendingSalePayload) => {
    const result = await getElectronApi().pos.createSale(token ?? '', payload)
    const sale = unwrap(result)
    checkoutSubmissionRef.current = null
    writePendingCheckout(null)
    writeActiveOrder(null)
    setPendingRecovery(null)
    setRecoveryError(null)
    archiveBill(sale)
    // Close the payment modal only after the backend confirms payment. Then open
    // the receipt dialog so the receipt prints automatically.
    setPrintSale(sale)
    setPrintIsReprint(false)
    order.clearOrder()
    setSentLineIds(new Set())
    setCheckoutOpen(false)
    setNotice(`Payment completed. Receipt ${sale.receiptNo} — printing…`)
  }

  const handleAutoPrintResult = useCallback(
    (result: { printed: boolean; reason: string | null }) => {
      if (result.printed) {
        setPrintSale(null)
        setCompletedSale(printSale ?? null)
        setNotice('Receipt printed successfully.')
      } else {
        setNotice(
          result.reason ? `Receipt printing failed: ${result.reason}` : 'Receipt printing was cancelled.',
        )
      }
    },
    [printSale],
  )

  const handleCheckoutComplete = async (payload: CheckoutPayload) => {
    const idempotencyKey = checkoutSubmissionRef.current?.key ?? newSaleIdempotencyKey()
    const signature = checkoutSubmissionRef.current?.signature ?? checkoutSignature
    checkoutSubmissionRef.current = { key: idempotencyKey, signature }
    const salePayload: PendingSalePayload = {
      idempotencyKey,
      orderType: ui.orderType,
      paymentMethod: ui.paymentMethod,
      total: order.totals.payable,
      tenderedAmount: payload.tenderedAmount,
      paymentReference: payload.paymentReference,
      terminalId,
      lines: order.lines.map((line) => ({
        productId: line.productId,
        name: line.name,
        unitPrice: line.unitPrice,
        quantity: line.quantity,
        modifiers: line.modifiers,
        variantId: line.variantId,
        optionChoiceIds: line.optionChoiceIds ?? [],
      })),
    }
    // Persist before the IPC call so a crash or lost response can be replayed
    // with the same key after restart.
    writePendingCheckout({
      idempotencyKey,
      signature,
      createdAt: new Date().toISOString(),
      payload: salePayload,
    })
    await submitSalePayload(salePayload)
  }

  const discardPendingCheckout = () => {
    writePendingCheckout(null)
    setPendingRecovery(null)
    setRecoveryError(null)
    checkoutSubmissionRef.current = null
    setNotice('Unconfirmed payment discarded.')
  }

  const retryPendingCheckout = async (pending: PendingCheckout) => {
    setRecoveryBusy(true)
    setRecoveryError(null)
    try {
      checkoutSubmissionRef.current = { key: pending.idempotencyKey, signature: pending.signature }
      await submitSalePayload(pending.payload)
    } catch (cause) {
      setRecoveryError(cause instanceof Error ? cause.message : 'Unable to confirm payment.')
    } finally {
      setRecoveryBusy(false)
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
        return
      }

      if (event.key === 'F1') {
        event.preventDefault()
        setOrderType('dine-in')
      } else if (event.key === 'F2') {
        event.preventDefault()
        setOrderType('takeaway')
      } else if (event.key === 'F3') {
        event.preventDefault()
        setOrderType('delivery')
      } else if (event.key === 'F4') {
        event.preventDefault()
        setOrderType('express-bar')
      } else if (event.key === 'F5' || event.key === 'F6' || event.key === 'F7' || event.key === 'F8') {
        const item = quickServeItems.find((quickItem) => quickItem.shortcut === event.key)
        if (item) {
          event.preventDefault()
          addQuickServe(item)
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [addQuickServe, setOrderType, quickServeItems])

  return (
    <div className="pos-shell">
      <div className="pos-app">
        <header className="pos-command-header">
          <POSTopBar onScanBill={() => setScanOpen(true)} onScanQR={() => setQrScanOpen(true)} />
          <OrderTypeSelector
            value={ui.orderType}
            onChange={ui.setOrderType}
            onPlatformSelect={(platform) => selectPlatform(platform)}
            selectedPlatform={selectedPlatform === 'pos' ? undefined : selectedPlatform}
          />
          <MenuSearch
            value={ui.search}
            onChange={ui.setSearch}
            voiceActive={voiceOrderOpen}
            onVoiceToggle={() => setVoiceOrderOpen(true)}
            inputRef={searchRef}
          />
        </header>

        {notice ? <div className="pos-notice" role="status" aria-live="polite">{notice}</div> : null}

        <div className="pos-workspace">
          <div className="pos-menu-column">
            <CategorySidebar
              categories={categoryOptions}
              activeCategory={ui.category}
              onCategoryChange={ui.setCategory}
            />

            <main className="pos-menu-pane">
            <div className="pos-menu-pane-head">
              <div>
                <h2 className="pos-menu-title">Menu</h2>
                <p className="pos-menu-subtitle">{filteredProducts.length} items available</p>
              </div>
            </div>

            <div className="pos-filter-row" role="group" aria-label="Quick filters">
              {FILTER_CHIPS.map((chip) => {
                const active = ui.activeChip === chip.key
                return (
                  <button
                    key={chip.key}
                    type="button"
                    className={`pos-filter-chip${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => ui.setActiveChip(active ? null : chip.key)}
                  >
                    {chip.label}
                  </button>
                )
              })}
            </div>

            <ProductGrid products={filteredProducts} onAdd={addProductToOrder} selectedIds={selectedProductIds} />
              <QuickServe items={quickServeItems} onAdd={order.addQuickServe} />
            </main>
          </div>

          <aside className="pos-ledger pos-order-column" aria-label="Current order">
            <CurrentLedger
              lines={order.lines}
              itemCount={order.itemCount}
              orderTypeLabel={orderTypeLabel}
              onIncrease={order.increaseQuantity}
              onDecrease={order.decreaseQuantity}
              onRemove={order.removeLine}
              onClear={handleClear}
              onUpdateModifier={order.updateModifier}
            />
          </aside>

          <aside className="pos-ledger pos-billing-column" aria-label="Bill summary and payment">
            <BillSummary
              totals={order.totals}
              serviceChargeLabel={billing.serviceChargeEnabled ? `${billing.serviceChargeRate}%` : 'Disabled'}
              taxLabel={billing.taxEnabled ? `${billing.taxRate}%` : 'Disabled'}
            />
            <PaymentMethods
              value={ui.paymentMethod}
              onChange={ui.setPaymentMethod}
              onRecall={() => setRecallOpen(true)}
              onHold={() => holdCurrentOrder('hold')}
              onVoid={handleVoid}
              onSendToKitchen={() => void sendToKitchen()}
              onCheckout={beginCheckout}
              hasItems={order.lines.length > 0}
              canSend={unsentLines.length > 0}
              heldCount={heldOrders.length}
              total={order.totals.payable}
            />
          </aside>
        </div>

        <POSStatusBar
          sessionId={`SES-${terminalId}`}
          terminalId={terminalId}
          bufferCount={heldOrders.length}
          kds={{ state: kds.state, label: kds.label, detail: kds.detail }}
          printer={{ state: printer.state, label: printer.label, detail: printer.detail }}
        />

        <RecallDialog
          open={recallOpen}
          orders={heldOrders}
          onClose={() => setRecallOpen(false)}
          onRecall={handleRecall}
          onDelete={handleDeleteHeld}
        />

        {pendingRecovery ? (
          <div className="pos-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Unconfirmed payment">
            <div className="pos-dialog">
              <header className="pos-dialog-header">
                <div>
                  <h2>Unconfirmed payment</h2>
                  <p>A previous checkout may have completed before the response was received.</p>
                </div>
              </header>
              <div className="pos-dialog-body">
                <div className="pos-checkout-summary">
                  <div className="pos-checkout-row"><span>Amount</span><strong>{formatLkr(pendingRecovery.payload.total)}</strong></div>
                  <div className="pos-checkout-row"><span>Method</span><strong>{pendingRecovery.payload.paymentMethod}</strong></div>
                  <div className="pos-checkout-row"><span>Key</span><strong>{pendingRecovery.idempotencyKey}</strong></div>
                </div>
                <p className="pos-print-status">Retrying uses the original key: a completed sale reopens its receipt instead of charging twice.</p>
                {recoveryError ? <div className="pos-checkout-error" role="alert">{recoveryError}</div> : null}
              </div>
              <footer className="pos-dialog-footer">
                <button type="button" className="pos-dialog-btn" onClick={discardPendingCheckout} disabled={recoveryBusy}>Discard</button>
                <button type="button" className="pos-dialog-btn primary" onClick={() => void retryPendingCheckout(pendingRecovery)} disabled={recoveryBusy}>
                  {recoveryBusy ? 'Checking...' : 'Check payment / retry'}
                </button>
              </footer>
            </div>
          </div>
        ) : null}

        {checkoutOpen ? (
          <CheckoutDialog
            totals={order.totals}
            method={ui.paymentMethod}
            onClose={() => setCheckoutOpen(false)}
            onComplete={handleCheckoutComplete}
          />
        ) : null}

        {completedSale ? (
          <div className="pos-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Payment receipt">
            <div className="pos-dialog">
              <header className="pos-dialog-header">
                <div>
                  <h2>Payment Complete</h2>
                  <p>Receipt {completedSale.receiptNo}</p>
                </div>
                <button type="button" className="pos-dialog-close" onClick={() => setCompletedSale(null)} aria-label="Close receipt">Close</button>
              </header>
              <div className="pos-dialog-body">
                <div className="pos-checkout-summary">
                  <div className="pos-checkout-row"><span>Receipt</span><strong>{completedSale.receiptNo}</strong></div>
                  <div className="pos-checkout-row"><span>Method</span><strong>{completedSale.paymentMethod}</strong></div>
                  <div className="pos-checkout-row"><span>Terminal</span><strong>{completedSale.terminalId ?? terminalId}</strong></div>
                  <div className="pos-checkout-row"><span>Cashier</span><strong>{completedSale.cashierName ?? '—'}</strong></div>
                  <div className="pos-checkout-row is-total"><span>Total paid</span><strong>{formatLkr(completedSale.total)}</strong></div>
                  {completedSale.paymentMethod === 'cash' ? (
                    <>
                      <div className="pos-checkout-row"><span>Tendered</span><strong>{formatLkr(completedSale.tenderedAmount)}</strong></div>
                      <div className="pos-checkout-row"><span>Change</span><strong>{formatLkr(completedSale.changeAmount)}</strong></div>
                    </>
                  ) : (
                    <div className="pos-checkout-row"><span>Reference</span><strong>{completedSale.paymentReference ?? '—'}</strong></div>
                  )}
                </div>
                <div className="pos-held-list">
                  {completedSale.lines.map((line, idx) => (
                    <div key={`${line.name}-${idx}`} className="pos-held-item">
                      <div className="pos-held-meta">
                        <strong>{line.name}</strong>
                        <span>{line.quantity} × {formatLkr(line.unitPrice)}{line.modifiers.length ? ` · ${line.modifiers.join(', ')}` : ''}</span>
                      </div>
                      <strong>{formatLkr(line.lineTotal)}</strong>
                    </div>
                  ))}
                </div>
              </div>
              <footer className="pos-dialog-footer">
                <button type="button" className="pos-dialog-btn" onClick={() => setCompletedSale(null)}>New Order</button>
                <button type="button" className="pos-dialog-btn primary" onClick={() => {
                  setPrintIsReprint(true)
                  setPrintSale(completedSale)
                }}>Print Receipt</button>
              </footer>
            </div>
          </div>
        ) : null}

        {printSale ? (
          <PrintReceiptDialog
            sale={printSale}
            restaurantName={restaurantName}
            branchName={branchName}
            terminalId={terminalId}
            thankYouMessage={thankYouMessage}
            initialReprint={printIsReprint}
            autoPrint={!printIsReprint}
            onPrintResult={handleAutoPrintResult}
            onClose={() => {
              setPrintSale(null)
              // If the auto-print dialog is dismissed without a successful print,
              // still show the payment summary so the cashier can reprint later.
              if (!printIsReprint && printSale) {
                setCompletedSale(printSale)
                setNotice('Receipt not printed. You can reprint it later from the bill archive.')
              }
            }}
          />
        ) : null}

        {choosingProduct ? (
          <ProductOptionsDialog
            product={choosingProduct}
            onClose={() => setChoosingProduct(null)}
            onConfirm={(selection) => {
              order.addProduct(choosingProduct, selection)
              setChoosingProduct(null)
            }}
          />
        ) : null}

        {voiceOrderOpen ? (
          <VoiceOrderDialog
            products={products}
            onClose={() => setVoiceOrderOpen(false)}
            onConfirm={handleVoiceOrderConfirm}
          />
        ) : null}

        {scanOpen ? (
          <BillScanDialog
            onClose={() => setScanOpen(false)}
            onFound={(bill) => {
              setScanOpen(false)
              setPrintIsReprint(true)
              setPrintSale(bill)
            }}
          />
        ) : null}

        {qrScanOpen ? (
          <QRScanDialog
            open={qrScanOpen}
            onClose={() => setQrScanOpen(false)}
            onScanResult={(value) => {
              setQrScanOpen(false)
              const bill = findArchivedBill(value)
              if (!bill) {
                setNotice(`No bill found for "${value}".`)
                return
              }
              setPrintIsReprint(true)
              setPrintSale(bill)
            }}
          />
        ) : null}
      </div>
    </div>
  )
}
