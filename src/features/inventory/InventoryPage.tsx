import { useCallback, useEffect, useMemo, useState } from 'react'

import { AppIcon } from '../../components/common/AppIcon'
import { getElectronApi, unwrap, usingBrowserMock } from '../../services/ipc'
import type {
  AuthIdentity,
  InventoryItemInput,
  InventoryItemRecord,
  InventoryMovementRecord,
  InventoryUnitConversionRecord,
} from '../../types/electron-api'
import './inventory.css'

interface InventoryPageProps {
  token: string | null
  identity: AuthIdentity | null
}

type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock' | 'not_tracked'

interface Draft {
  sku: string
  name: string
  category: string
  unit: string
  stockTracked: boolean
  stockQty: string
  reorderLevel: string
}

const EMPTY_DRAFT: Draft = {
  sku: '',
  name: '',
  category: '',
  unit: 'pcs',
  stockTracked: true,
  stockQty: '0',
  reorderLevel: '0',
}

function getStatus(item: InventoryItemRecord): StockStatus {
  if (!item.stockTracked) return 'not_tracked'
  if (item.stockQty <= 0) return 'out_of_stock'
  if (item.stockQty <= item.reorderLevel) return 'low_stock'
  return 'in_stock'
}

function statusLabel(status: StockStatus): string {
  switch (status) {
    case 'in_stock':
      return 'In stock'
    case 'low_stock':
      return 'Low stock'
    case 'out_of_stock':
      return 'Out of stock'
    case 'not_tracked':
      return 'Not tracked'
  }
}

function formatDate(value: string): string {
  const d = new Date(value.includes('T') ? value : `${value}Z`)
  if (Number.isNaN(d.getTime())) return value
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(d)
}

function draftFrom(item: InventoryItemRecord): Draft {
  return {
    sku: item.sku,
    name: item.name,
    category: item.category,
    unit: item.unit,
    stockTracked: item.stockTracked,
    stockQty: String(item.stockQty),
    reorderLevel: String(item.reorderLevel),
  }
}

function parseQty(value: string, label: string): number {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) throw new Error(`${label} must be 0 or more.`)
  return Math.round(n * 1000) / 1000
}

function toInput(draft: Draft): InventoryItemInput {
  const sku = draft.sku.trim()
  const name = draft.name.trim()
  if (!sku) throw new Error('SKU is required.')
  if (!name) throw new Error('Name is required.')
  const stockTracked = draft.stockTracked
  return {
    sku,
    name,
    category: draft.category.trim(),
    unit: draft.unit.trim() || 'pcs',
    stockTracked,
    stockQty: stockTracked ? parseQty(draft.stockQty || '0', 'Quantity') : 0,
    reorderLevel: stockTracked ? parseQty(draft.reorderLevel || '0', 'Reorder level') : 0,
  }
}

export function InventoryPage({ token, identity }: InventoryPageProps) {
  const [items, setItems] = useState<InventoryItemRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StockStatus | 'all'>('all')

  const [adjustingId, setAdjustingId] = useState<number | null>(null)
  const [adjustDelta, setAdjustDelta] = useState(0)

  const [editorOpen, setEditorOpen] = useState(false)
  const [editing, setEditing] = useState<InventoryItemRecord | null>(null)
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const [detailId, setDetailId] = useState<number | null>(null)
  const [detailMovements, setDetailMovements] = useState<InventoryMovementRecord[]>([])
  const [detailConversions, setDetailConversions] = useState<InventoryUnitConversionRecord[]>([])
  const [convUnit, setConvUnit] = useState('')
  const [convFactorNum, setConvFactorNum] = useState('1')
  const [convFactorDen, setConvFactorDen] = useState('1')

  // Browser demo mode is fully interactive via localStorage; Electron's
  // signed-out preview shows live SQLite data but is read-only (no actor).
  const isDemoMode = usingBrowserMock()
  const canManage = isDemoMode || (token !== null && (identity?.permissions.includes('inventory.manage') ?? false))
  const canInspect = isDemoMode || token !== null
  const canOverride = isDemoMode || (token !== null && (identity?.permissions.includes('inventory.override') ?? false))
  const canRestore = canManage && canOverride

  const load = useCallback(async () => {
    try {
      const api = getElectronApi().inventory
      const data = unwrap(token ? await api.list(token) : await api.preview())
      setItems(data)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load inventory.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const api = getElectronApi().inventory
        const data = unwrap(token ? await api.list(token) : await api.preview())
        if (!active) return
        setItems(data)
        setError(null)
      } catch (cause) {
        if (!active) return
        setError(cause instanceof Error ? cause.message : 'Unable to load inventory.')
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [token])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return items.filter((item) => {
      const status = getStatus(item)
      if (statusFilter !== 'all' && status !== statusFilter) return false
      if (!q) return true
      return [item.sku, item.name, item.category, item.unit].some((f) => f.toLowerCase().includes(q))
    })
  }, [items, query, statusFilter])

  const stats = useMemo(() => {
    const tracked = items.filter((i) => i.stockTracked)
    return {
      total: items.length,
      tracked: tracked.length,
      low: tracked.filter((i) => getStatus(i) === 'low_stock').length,
      out: tracked.filter((i) => getStatus(i) === 'out_of_stock').length,
    }
  }, [items])

  const openCreate = () => {
    setEditing(null)
    setDraft(EMPTY_DRAFT)
    setFormError(null)
    setEditorOpen(true)
  }

  const openEdit = (item: InventoryItemRecord) => {
    setEditing(item)
    setDraft(draftFrom(item))
    setFormError(null)
    setEditorOpen(true)
  }

  const closeEditor = () => {
    if (saving) return
    setEditorOpen(false)
    setEditing(null)
    setFormError(null)
  }

  const saveItem = async () => {
    if (!canManage || (!isDemoMode && !token)) return
    setFormError(null)
    setNotice(null)
    let input: InventoryItemInput
    try {
      input = toInput(draft)
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'Invalid item details.')
      return
    }
    setSaving(true)
    try {
      if (editing) {
        const updated = unwrap(await getElectronApi().inventory.update(token ?? '', editing.id, input))
        setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)))
        setNotice(`"${updated.name}" updated.`)
      } else {
        const created = unwrap(await getElectronApi().inventory.create(token ?? '', input))
        setItems((prev) => [...prev, created].sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id))
        setNotice(`"${created.name}" added.`)
      }
      setEditorOpen(false)
      setEditing(null)
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'Unable to save item.')
    } finally {
      setSaving(false)
    }
  }

  const removeItem = async (item: InventoryItemRecord) => {
    if (!canManage || (!isDemoMode && !token)) return
    const confirmed = window.confirm(`Remove "${item.name}" (${item.sku}) from stock? This cannot be undone.`)
    if (!confirmed) return
    setError(null)
    setNotice(null)
    try {
      unwrap(await getElectronApi().inventory.remove(token ?? '', item.id))
      setItems((prev) => prev.filter((i) => i.id !== item.id))
      if (adjustingId === item.id) {
        setAdjustingId(null)
        setAdjustDelta(0)
      }
      setNotice(`"${item.name}" removed.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to remove item.')
    }
  }

  const applyAdjust = async (item: InventoryItemRecord) => {
    if (!canManage || (!isDemoMode && !token) || adjustDelta === 0) return
    setError(null)
    setNotice(null)
    const nextQty = Math.max(0, Math.round((item.stockQty + adjustDelta) * 1000) / 1000)
    try {
      const api = getElectronApi().inventory
      const updated = unwrap(
        await api.adjust(token ?? '', item.id, {
          movementType: 'MANUAL_ADJUSTMENT',
          reason: 'Manual adjustment from stock editor',
          quantity: nextQty,
        }),
      )
      setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)))
      setNotice(`"${updated.name}" adjusted to ${updated.stockQty} ${updated.unit}.`)
      setAdjustingId(null)
      setAdjustDelta(0)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to adjust stock.')
    }
  }

  const loadDetail = useCallback(
    async (itemId: number) => {
      if (!canInspect) return
      try {
        const api = getElectronApi().inventory
        const movements = unwrap(await api.movements(token ?? '', itemId))
        const conversions = unwrap(await api.conversions(token ?? '', itemId))
        setDetailMovements(movements)
        setDetailConversions(conversions)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Unable to load item movements.')
      }
    },
    [token, canInspect],
  )

  const openDetail = async (item: InventoryItemRecord) => {
    if (!canInspect) return
    setDetailId(item.id)
    setDetailMovements([])
    setDetailConversions([])
    await loadDetail(item.id)
  }

  const closeDetail = () => {
    setDetailId(null)
  }

  const restoreMovement = async (movement: InventoryMovementRecord) => {
    if (!canRestore || detailId === null || !token) return
    const reason = window.prompt('Reason for the manual restoration:')
    if (reason === null || reason.trim() === '') return
    setError(null)
    setNotice(null)
    try {
      const api = getElectronApi().inventory
      unwrap(await api.restore(token, { movementId: movement.id, reason: reason.trim() }))
      await loadDetail(detailId)
      await load()
      setNotice(`Stock restored for movement #${movement.id}.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to restore stock.')
    }
  }

  const addConversion = async () => {
    if (!canManage || detailId === null || !token) return
    const unit = convUnit.trim()
    const factorNum = Number(convFactorNum)
    const factorDen = Number(convFactorDen)
    if (!unit || !Number.isInteger(factorNum) || factorNum <= 0 || !Number.isInteger(factorDen) || factorDen <= 0) {
      setError('Conversion needs a unit and positive whole-number factors.')
      return
    }
    try {
      const api = getElectronApi().inventory
      unwrap(await api.setConversion(token, { inventoryItemId: detailId, unit, factorNum, factorDen }))
      setConvUnit('')
      await loadDetail(detailId)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to set conversion.')
    }
  }

  const removeConversionFor = async (conversion: InventoryUnitConversionRecord) => {
    if (!canManage || detailId === null || !token) return
    try {
      const api = getElectronApi().inventory
      unwrap(await api.removeConversion(token, detailId, conversion.unit))
      await loadDetail(detailId)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to remove conversion.')
    }
  }

  const detailItem = detailId === null ? null : (items.find((i) => i.id === detailId) ?? null)

  return (
    <div className="inventory-page">
      <header className="inventory-header inventory-header-row">
        <div>
          <h1>Inventory / Stock</h1>
          <p>
            Track stock levels, spot low inventory, and adjust quantities.
            {isDemoMode
              ? ' Browser demo mode uses local sample data.'
              : !token
                ? ' Preview mode is read-only. Sign in to manage stock.'
                : !canManage
                  ? ' View-only access.'
                  : ''}
          </p>
        </div>
        <div className="inventory-header-actions">
          <button
            type="button"
            className="inventory-action"
            onClick={() => {
              setLoading(true)
              setError(null)
              void load()
            }}
            disabled={loading}
          >
            <AppIcon name="refresh" size={14} />
            Refresh
          </button>
          <button type="button" className="inventory-action primary" onClick={openCreate} disabled={!canManage}>
            <AppIcon name="plus" size={14} />
            Add item
          </button>
        </div>
      </header>

      {error ? <div className="inventory-banner is-error" role="alert">{error}</div> : null}
      {notice ? <div className="inventory-banner is-success" role="status">{notice}</div> : null}

      <section className="inventory-stats" aria-label="Inventory summary">
        <div className="inventory-stat"><span>Total items</span><strong>{stats.total}</strong></div>
        <div className="inventory-stat"><span>Tracked</span><strong>{stats.tracked}</strong></div>
        <div className="inventory-stat is-warn"><span>Low stock</span><strong>{stats.low}</strong></div>
        <div className="inventory-stat is-danger"><span>Out of stock</span><strong>{stats.out}</strong></div>
      </section>

      <div className="inventory-toolbar">
        <label className="inventory-search">
          <AppIcon name="search" size={16} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search SKU, name, category..." />
        </label>
        <select className="inventory-filter" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StockStatus | 'all')}>
          <option value="all">All statuses</option>
          <option value="in_stock">In stock</option>
          <option value="low_stock">Low stock</option>
          <option value="out_of_stock">Out of stock</option>
          <option value="not_tracked">Not tracked</option>
        </select>
      </div>

      <div className="inventory-table-wrap">
        <table className="inventory-table">
          <thead>
            <tr>
              <th>Item</th>
              <th>Category</th>
              <th>Qty</th>
              <th>Reorder</th>
              <th>Status</th>
              <th>Updated</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} className="inventory-empty">Loading inventory...</td></tr>
            ) : filtered.length === 0 ? (
              <tr><td colSpan={7} className="inventory-empty">No inventory items match your filters.</td></tr>
            ) : filtered.map((item) => {
              const status = getStatus(item)
              const adjusting = adjustingId === item.id
              return (
                <tr key={item.id}>
                  <td>
                    <div className="inventory-item-name">
                      <strong>{item.name}</strong>
                      <span>{item.sku}</span>
                    </div>
                  </td>
                  <td>{item.category || <span className="inventory-muted">—</span>}</td>
                  <td>{item.stockTracked ? `${item.stockQty} ${item.unit}` : '—'}</td>
                  <td>{item.stockTracked ? `${item.reorderLevel} ${item.unit}` : '—'}</td>
                  <td><span className={`inventory-badge is-${status}`}>{statusLabel(status)}</span></td>
                  <td>{formatDate(item.updatedAt)}</td>
                  <td>
                    <div className="inventory-row-actions">
                      {item.stockTracked && adjusting ? (
                        <div className="inventory-adjust">
                          <input
                            type="number"
                            value={adjustDelta}
                            onChange={(e) => setAdjustDelta(Number(e.target.value))}
                            aria-label={`Adjust ${item.name}`}
                          />
                          <button type="button" className="inventory-action" onClick={() => void applyAdjust(item)} disabled={!canManage || adjustDelta === 0}>Apply</button>
                          <button type="button" className="inventory-action ghost" onClick={() => { setAdjustingId(null); setAdjustDelta(0) }}>Cancel</button>
                        </div>
                      ) : item.stockTracked ? (
                        <button
                          type="button"
                          className="inventory-action"
                          onClick={() => { setAdjustingId(item.id); setAdjustDelta(0) }}
                          disabled={!canManage}
                          title={canManage ? 'Adjust stock' : 'Requires inventory.manage permission'}
                        >
                          Adjust
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="inventory-action"
                        onClick={() => void openDetail(item)}
                        disabled={!canInspect}
                        title={canInspect ? 'Item details and movement history' : 'Sign in to view item details'}
                      >
                        Details
                      </button>
                      <button type="button" className="inventory-action" onClick={() => openEdit(item)} disabled={!canManage}>Edit</button>
                      <button type="button" className="inventory-action danger" onClick={() => void removeItem(item)} disabled={!canManage}>Remove</button>
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {detailItem ? (
        <section className="inventory-detail" aria-label="Item details">
          <header className="inventory-detail-head">
            <div>
              <h2>{detailItem.name} ({detailItem.sku})</h2>
              <p>
                {detailItem.unit} · current qty{' '}
                {detailItem.stockTracked ? `${detailItem.stockQty} ${detailItem.unit}` : '—'}
              </p>
            </div>
            <button type="button" className="inventory-action ghost" onClick={closeDetail}>Close</button>
          </header>

          <h3>Movement history</h3>
          {detailMovements.length === 0 ? (
            <p className="inventory-muted">No movements recorded.</p>
          ) : (
            <div className="inventory-table-wrap">
              <table className="inventory-table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Quantity</th>
                    <th>Balance</th>
                    <th>Source</th>
                    <th>Reason</th>
                    <th>When</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {detailMovements.map((movement) => {
                    const reversed = detailMovements.some((m) => m.reversesMovementId === movement.id)
                    const restoreable = movement.movementType === 'SALE_DEDUCTION' && !reversed && canRestore
                    return (
                      <tr key={movement.id}>
                        <td>{movement.movementType}</td>
                        <td>{movement.quantity}</td>
                        <td>{movement.balanceAfter}</td>
                        <td>
                          {movement.sourceType ?? '—'}
                          {movement.sourceId ? ` (${movement.sourceId})` : ''}
                        </td>
                        <td>{movement.reason || '—'}</td>
                        <td>{formatDate(movement.createdAt)}</td>
                        <td>
                          {restoreable ? (
                            <button type="button" className="inventory-action" onClick={() => void restoreMovement(movement)}>Restore</button>
                          ) : null}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <h3>Unit conversions</h3>
          {canManage ? (
            <div className="inventory-conv-form">
              <input value={convUnit} onChange={(e) => setConvUnit(e.target.value)} placeholder="Unit (e.g. g)" aria-label="Conversion unit" />
              <input value={convFactorNum} onChange={(e) => setConvFactorNum(e.target.value)} placeholder="factorNum" aria-label="Conversion factor numerator" />
              <input value={convFactorDen} onChange={(e) => setConvFactorDen(e.target.value)} placeholder="factorDen" aria-label="Conversion factor denominator" />
              <button type="button" className="inventory-action" onClick={() => void addConversion()} disabled={!token}>Add conversion</button>
            </div>
          ) : null}
          {detailConversions.length === 0 ? (
            <p className="inventory-muted">No conversions.</p>
          ) : (
            <div className="inventory-table-wrap">
              <table className="inventory-table">
                <thead>
                  <tr><th>Unit</th><th>Factor</th><th /></tr>
                </thead>
                <tbody>
                  {detailConversions.map((conversion) => (
                    <tr key={conversion.id}>
                      <td>{conversion.unit}</td>
                      <td>{conversion.factorNum}/{conversion.factorDen}</td>
                      <td>{canManage ? <button type="button" className="inventory-action ghost" onClick={() => void removeConversionFor(conversion)}>Remove</button> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {editorOpen ? (
        <div className="inventory-modal-backdrop" role="dialog" aria-modal="true" aria-label={editing ? 'Edit stock item' : 'Add stock item'}>
          <div className="inventory-modal">
            <header className="inventory-modal-head">
              <div>
                <h2>{editing ? 'Edit stock item' : 'Add stock item'}</h2>
                <p>{editing ? `Update ${editing.name}.` : 'Add a new item to track in stock.'}</p>
              </div>
              <button type="button" className="inventory-action ghost" onClick={closeEditor} disabled={saving}>Close</button>
            </header>

            {formError ? <div className="inventory-banner is-error" role="alert">{formError}</div> : null}

            <div className="inventory-form-grid">
              <label className="inventory-field">
                <span>SKU *</span>
                <input value={draft.sku} onChange={(e) => setDraft((d) => ({ ...d, sku: e.target.value }))} placeholder="e.g. RM-001" />
              </label>
              <label className="inventory-field">
                <span>Name *</span>
                <input value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="Item name" />
              </label>
              <label className="inventory-field">
                <span>Category</span>
                <input value={draft.category} onChange={(e) => setDraft((d) => ({ ...d, category: e.target.value }))} placeholder="e.g. Raw Materials" />
              </label>
              <label className="inventory-field">
                <span>Unit</span>
                <input value={draft.unit} onChange={(e) => setDraft((d) => ({ ...d, unit: e.target.value }))} placeholder="pcs / kg / L" />
              </label>
              <label className="inventory-field inventory-field-check">
                <input type="checkbox" checked={draft.stockTracked} onChange={(e) => setDraft((d) => ({ ...d, stockTracked: e.target.checked }))} />
                <span>Track stock quantity</span>
              </label>
              <label className="inventory-field">
                <span>Quantity</span>
                <input type="number" min={0} step="any" value={draft.stockQty} disabled={!draft.stockTracked} onChange={(e) => setDraft((d) => ({ ...d, stockQty: e.target.value }))} />
              </label>
              <label className="inventory-field">
                <span>Reorder level</span>
                <input type="number" min={0} step="any" value={draft.reorderLevel} disabled={!draft.stockTracked} onChange={(e) => setDraft((d) => ({ ...d, reorderLevel: e.target.value }))} />
              </label>
            </div>

            <footer className="inventory-modal-foot">
              <button type="button" className="inventory-action ghost" onClick={closeEditor} disabled={saving}>Cancel</button>
              <button type="button" className="inventory-action primary" onClick={() => void saveItem()} disabled={saving}>
                {saving ? 'Saving...' : editing ? 'Save changes' : 'Add item'}
              </button>
            </footer>
          </div>
        </div>
      ) : null}
    </div>
  )
}
