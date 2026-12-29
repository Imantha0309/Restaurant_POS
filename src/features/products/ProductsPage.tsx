import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { AppIcon } from '../../components/common/AppIcon'
import { FILTER_CHIPS } from '../pos/data/sampleData'
import { filterProducts } from '../pos/filterProducts'
import { resolveMenuImage } from '../pos/menuImages'
import { usePosUi } from '../pos/hooks/usePosUi'
import { useProductCatalog } from '../pos/hooks/useProductCatalog'
import { FilterRail } from '../pos/components/FilterRail'
import { MenuSearch } from '../pos/components/MenuSearch'
import { ProductGrid } from '../pos/components/ProductGrid'
import type { CategoryKey, CategoryOption } from '../pos/types'
import type { InventoryItemRecord, MenuProduct } from '../../types/electron-api'
import { getElectronApi, unwrap } from '../../services/ipc'
import { AddMenuItemDialog } from './AddMenuItemDialog'
import './ProductsPage.css'

interface ProductsPageProps {
  token?: string | null
}

function PriceOverrideControl({
  product,
  disabled,
  onSave,
}: {
  product: MenuProduct
  disabled: boolean
  onSave: (id: number, price: number | null) => Promise<unknown>
}) {
  const [value, setValue] = useState(product.priceOverride === null ? '' : String(product.priceOverride))
  const [saving, setSaving] = useState(false)

  return (
    <span className="products-price-override">
      <input
        type="number"
        min="0"
        step="0.01"
        value={value}
        placeholder={String(product.basePrice)}
        disabled={disabled || saving}
        aria-label={`Branch price for ${product.name}`}
        onChange={(event) => setValue(event.target.value)}
      />
      <button
        type="button"
        className="products-mini-btn"
        disabled={disabled || saving}
        onClick={() => {
          const price = value.trim() === '' ? null : Number(value)
          if (price !== null && (!Number.isFinite(price) || price <= 0)) return
          setSaving(true)
          void Promise.resolve(onSave(product.id, price)).finally(() => setSaving(false))
        }}
      >
        Save
      </button>
    </span>
  )
}

export function ProductsPage({ token = null }: ProductsPageProps) {
  const navigate = useNavigate()
  const ui = usePosUi()
  const searchRef = useRef<HTMLInputElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)
  const {
    products,
    menuProducts,
    categories,
    loading,
    error,
    policyEnabled,
    addProduct,
    archiveProduct,
    setSoldOut,
    setPriceOverride,
  } = useProductCatalog(token)
  const [addOpen, setAddOpen] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [showScrollTop, setShowScrollTop] = useState(false)
  const [showScrollDown, setShowScrollDown] = useState(false)
  const [isScrollable, setIsScrollable] = useState(false)
  const [inventoryItems, setInventoryItems] = useState<InventoryItemRecord[]>([])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const items = unwrap(await getElectronApi().inventory.list(token ?? ''))
        if (active) setInventoryItems(items)
      } catch {
        // Recipe editing stays empty when stock cannot be read.
      }
    })()
    return () => {
      active = false
    }
  }, [token])

  const canAddLocal = policyEnabled('menu.addLocalItems')
  const canEditLocal = policyEnabled('menu.editLocalItems')
  const canSoldOut = policyEnabled('menu.markSoldOut')
  const canOverride = policyEnabled('menu.overridePrices')

  const categoryOptions = useMemo<CategoryOption[]>(
    () => [
      { key: 'all', label: 'All Dishes' },
      ...categories
        .filter((category) => !category.isArchived)
        .map((category) => ({ key: category.key as CategoryKey, label: category.name })),
    ],
    [categories],
  )

  const filteredProducts = useMemo(
    () => filterProducts(products, { search: ui.search, category: ui.category, activeChip: ui.activeChip }),
    [products, ui.activeChip, ui.category, ui.search],
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    const el = gridRef.current
    if (!el) return
    const update = () => {
      const canScroll = el.scrollHeight > el.clientHeight + 8
      setIsScrollable(canScroll)
      setShowScrollTop(el.scrollTop > 40)
      setShowScrollDown(el.scrollTop + el.clientHeight < el.scrollHeight - 40)
    }
    update()
    const raf = window.requestAnimationFrame(update)
    window.addEventListener('resize', update)
    return () => {
      window.cancelAnimationFrame(raf)
      window.removeEventListener('resize', update)
    }
  }, [filteredProducts.length])

  const runAction = async (work: () => Promise<unknown>) => {
    setActionError(null)
    try {
      await work()
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : 'Unable to update the menu item.')
    }
  }

  const canAdd = Boolean(token) && canAddLocal

  return (
    <div className="products-page">
      <div className="products-header">
        <div className="products-header-copy">
          <h1>Products / Menu</h1>
          <p>Browse, filter, and manage the menu catalog with a clean POS-ready layout.</p>
        </div>
        <div className="products-header-actions">
          <button
            type="button"
            className="products-add-btn"
            onClick={() => setAddOpen(true)}
            disabled={!canAdd}
            title={
              !token
                ? 'Sign in to add a menu item'
                : !canAddLocal
                  ? 'Controlled by head office'
                  : 'Add a branch-local menu item'
            }
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
            Add New Menu Item
          </button>
        </div>
      </div>

      {!canAddLocal ? (
        <div className="products-policy-note" role="status">Controlled by head office</div>
      ) : null}
      {error ? <div className="products-policy-note" role="alert">{error}</div> : null}
      {actionError ? <div className="products-policy-note" role="alert">{actionError}</div> : null}

      <div className="products-body">
        <div className="products-controls">
          <FilterRail
            categories={categoryOptions}
            activeCategory={ui.category}
            onCategoryChange={ui.setCategory}
            chips={FILTER_CHIPS}
            activeChip={ui.activeChip}
            onChipChange={ui.setActiveChip}
            showChips={ui.showFilters}
            onToggleChips={() => ui.setShowFilters((current) => !current)}
            itemCount={filteredProducts.length}
          />

          <MenuSearch
            value={ui.search}
            onChange={ui.setSearch}
            voiceActive={ui.voiceActive}
            onVoiceToggle={() => ui.setVoiceActive((current) => !current)}
            inputRef={searchRef}
            showVoiceButton={false}
          />
        </div>

        <div
          className="products-grid-wrap"
          ref={gridRef}
          onScroll={(e) => {
            const el = e.currentTarget
            const canScroll = el.scrollHeight > el.clientHeight + 8
            setIsScrollable(canScroll)
            setShowScrollTop(el.scrollTop > 40)
            setShowScrollDown(el.scrollTop + el.clientHeight < el.scrollHeight - 40)
          }}
        >
          <ProductGrid
            products={filteredProducts}
            onAdd={() => {
              navigate('/pos')
            }}
          />

          {!loading && menuProducts.length > 0 ? (
            <section className="products-manage" aria-label="Menu management">
              <h2>Manage menu</h2>
              {!canSoldOut || !canOverride || !canEditLocal ? (
                <p className="products-policy-note">Controlled by head office</p>
              ) : null}
              <div className="products-manage-table-wrap">
                <table className="products-manage-table">
                  <thead>
                    <tr>
                      <th>Item</th>
                      <th>Origin</th>
                      <th>Base price</th>
                      <th>Branch price</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {menuProducts.map((product) => (
                      <tr key={product.id}>
                        <td>
                          <span className="products-manage-item">
                            {product.image ? <img src={resolveMenuImage(product.image)} alt="" /> : (
                              <div className="products-manage-item-image-fallback">
                                <AppIcon name="menu" size={16} />
                              </div>
                            )}
                            <span className="products-manage-item-text">
                              <span className="products-manage-item-name">{product.name}</span>
                              <span className="products-manage-item-code">{product.code}</span>
                            </span>
                          </span>
                        </td>
                        <td>
                          <span className={`products-origin-badge ${
                            product.origin === 'local'
                              ? 'products-origin-local'
                              : 'products-origin-headoffice'
                          }`}>
                            {product.origin === 'local' ? 'Branch' : 'Head office'}
                          </span>
                        </td>
                        <td className="products-manage-price">
                          {product.basePrice.toFixed(2)}
                        </td>
                        <td className="products-manage-price products-manage-price-override">
                          <PriceOverrideControl
                            key={`${product.id}-${product.priceOverride ?? 'base'}`}
                            product={product}
                            disabled={!token || !canOverride}
                            onSave={(id, price) => runAction(() => setPriceOverride(id, price))}
                          />
                        </td>
                        <td>
                          <span className={`products-status-badge ${
                            product.isArchived
                              ? 'products-status-archived'
                              : product.isSoldOut
                                ? 'products-status-sold-out'
                                : 'products-status-available'
                          }`}>
                            {product.isArchived ? 'Archived' : product.isSoldOut ? 'Sold out' : 'Available'}
                          </span>
                        </td>
                        <td>
                          <div className="products-actions">
                            <button
                              type="button"
                              className={`products-action-btn products-action-sold-out`}
                              disabled={!token || !canSoldOut}
                              title={!canSoldOut ? 'Controlled by head office' : undefined}
                              onClick={() =>
                                void runAction(() => setSoldOut(product.id, !product.isSoldOut))
                              }
                            >
                              {product.isSoldOut ? 'Available' : 'Sold out'}
                            </button>
                            {product.origin === 'local' ? (
                              <button
                                type="button"
                                className={`products-action-btn ${
                                  product.isArchived
                                    ? 'products-action-restore'
                                    : 'products-action-archive'
                                }`}
                                disabled={!token || !canEditLocal}
                                title={!canEditLocal ? 'Controlled by head office' : undefined}
                                onClick={() =>
                                  void runAction(() => archiveProduct(product.id, !product.isArchived))
                                }
                              >
                                {product.isArchived ? 'Restore' : 'Archive'}
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : !loading ? (
            <div className="products-manage-empty" aria-label="No menu items to manage">
              <div className="products-manage-empty-icon">
                <AppIcon name="package" size={32} />
              </div>
              <strong>No menu items to manage</strong>
              <span>Add branch-local items to start managing your menu.</span>
              {canAddLocal && (
                <button type="button" className="products-add-btn" onClick={() => setAddOpen(true)}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <line x1="12" y1="5" x2="12" y2="19" />
                    <line x1="5" y1="12" x2="19" y2="12" />
                  </svg>
                  Add First Item
                </button>
              )}
            </div>
          ) : null}
        </div>
      </div>

      {isScrollable ? (
        <div className="products-scroll-controls" aria-label="Scroll controls">
          <button
            type="button"
            className="products-scroll-btn"
            aria-label="Scroll up"
            title="Scroll up"
            onClick={() => gridRef.current?.scrollBy({ top: -360, behavior: 'smooth' })}
            disabled={!showScrollTop}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="18 15 12 9 6 15" />
            </svg>
          </button>
          <button
            type="button"
            className="products-scroll-btn"
            aria-label="Scroll down"
            title="Scroll down"
            onClick={() => gridRef.current?.scrollBy({ top: 360, behavior: 'smooth' })}
            disabled={!showScrollDown}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="6 9 12 15 18 9" />
            </svg>
          </button>
        </div>
      ) : null}

      <AddMenuItemDialog
        open={addOpen}
        token={token}
        categories={categories.filter((category) => !category.isArchived).map((category) => ({ key: category.key, name: category.name }))}
        inventoryItems={inventoryItems.map((item) => ({ id: item.id, name: item.name, unit: item.unit }))}
        existingCodes={menuProducts.map((product) => product.code)}
        onClose={() => setAddOpen(false)}
        onAdd={addProduct}
      />
    </div>
  )
}
