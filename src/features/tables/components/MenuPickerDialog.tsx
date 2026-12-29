import { useMemo, useState } from 'react'

import { AppIcon } from '../../../components/common/AppIcon'
import { formatLkr } from '../../../utils/currency'
import { useProductCatalog } from '../../pos/hooks/useProductCatalog'
import type { Product } from '../../pos/types'
import * as api from '../services/tablesApi'
import type { DiningTableRecord, TableOrderRecord } from '../types'

interface MenuPickerDialogProps {
  token: string
  table: DiningTableRecord
  guests: number
  order: TableOrderRecord | null
  onClose: () => void
  onAdded: () => void
}

/**
 * Part 1 menu picker: tap a dish, pick an option/quantity, add it.
 * There are no free-text name or price fields - the price comes from the menu.
 */
export function MenuPickerDialog({
  token,
  table,
  guests,
  order,
  onClose,
  onAdded,
}: MenuPickerDialogProps) {
  const { products, categories, loading } = useProductCatalog(token)
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [selected, setSelected] = useState<Product | null>(null)
  const [quantity, setQuantity] = useState(1)
  const [option, setOption] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return products.filter(
      (product) =>
        (category === 'all' || product.categories.includes(category as Product['categories'][number])) &&
        (!query ||
          product.name.toLowerCase().includes(query) ||
          product.code.toLowerCase().includes(query)),
    )
  }, [products, search, category])

  const add = async () => {
    if (!selected || busy) return
    setBusy(true)
    setError(null)
    try {
      let orderId = order?.id
      if (orderId === undefined) {
        const opened = await api.openTableOrder(token, {
          tableId: table.id,
          customerId: null,
          reservationId: null,
          guests,
          note: '',
        })
        orderId = opened.id
      }
      const modifier = [option, note.trim()].filter(Boolean).join(' · ') || null
      await api.addOrderLine(token, orderId, {
        productId: selected.id,
        name: selected.name,
        unitPrice: selected.price,
        quantity,
        modifier,
        station: 'kitchen',
      })
      onAdded()
      setSelected(null)
      setQuantity(1)
      setOption(null)
      setNote('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to add the item.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="pos-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Add menu items">
      <div className="pos-dialog waiter-menu-dialog">
        <header className="pos-dialog-header">
          <div>
            <h2>Add items</h2>
            <p>
              Table {table.number} · {guests} guest{guests === 1 ? '' : 's'}
            </p>
          </div>
          <button type="button" className="pos-dialog-close" onClick={onClose}>
            Close
          </button>
        </header>

        <div className="pos-dialog-body waiter-menu-body">
          <div className="waiter-menu-tools">
            <label className="waiter-menu-search">
              <AppIcon name="search" size={16} />
              <input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search dishes or item code..."
                aria-label="Search menu"
                autoFocus
              />
            </label>
            <div className="waiter-menu-categories" role="group" aria-label="Categories">
              <button
                type="button"
                className={category === 'all' ? 'is-active' : ''}
                onClick={() => setCategory('all')}
              >
                All
              </button>
              {categories
                .filter((item) => !item.isArchived)
                .map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    className={category === item.key ? 'is-active' : ''}
                    onClick={() => setCategory(item.key)}
                  >
                    {item.name}
                  </button>
                ))}
            </div>
          </div>

          <div className="waiter-menu-grid">
            {loading ? <p className="tables-muted">Loading menu…</p> : null}
            {!loading && filtered.length === 0 ? (
              <p className="tables-muted">No matching dishes.</p>
            ) : null}
            {filtered.map((product) => (
              <button
                key={product.id}
                type="button"
                className={`waiter-menu-card${product.isSoldOut ? ' is-sold-out' : ''}`}
                disabled={product.isSoldOut}
                onClick={() => {
                  setSelected(product)
                  setQuantity(1)
                  setOption(null)
                  setNote('')
                  setError(null)
                }}
              >
                {product.image ? (
                  <img src={product.image} alt="" />
                ) : (
                  <span className="waiter-menu-placeholder" aria-hidden="true">
                    <AppIcon name="menu" size={20} />
                  </span>
                )}
                <strong>{product.name}</strong>
                <span>{formatLkr(product.price)}</span>
                {product.isSoldOut ? <em>Sold out</em> : null}
              </button>
            ))}
          </div>

          {selected ? (
            <section className="waiter-menu-customise" aria-label={`Customise ${selected.name}`}>
              <header>
                <strong>{selected.name}</strong>
                <span>{formatLkr(selected.price)}</span>
              </header>

              {selected.modifiers.length > 0 ? (
                <div className="waiter-menu-options">
                  <span>Options</span>
                  <div>
                    {selected.modifiers.map((item) => (
                      <button
                        key={item}
                        type="button"
                        className={option === item ? 'is-active' : ''}
                        onClick={() => setOption(option === item ? null : item)}
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              <label className="waiter-menu-note">
                <span>Add note</span>
                <input
                  value={note}
                  onChange={(event) => setNote(event.target.value)}
                  placeholder="Optional note for the kitchen"
                />
              </label>

              <div className="waiter-menu-bottom">
                <div className="waiter-menu-qty">
                  <button
                    type="button"
                    onClick={() => setQuantity((value) => Math.max(1, value - 1))}
                    aria-label="Fewer"
                  >
                    −
                  </button>
                  <strong>{quantity}</strong>
                  <button
                    type="button"
                    onClick={() => setQuantity((value) => Math.min(99, value + 1))}
                    aria-label="More"
                  >
                    +
                  </button>
                </div>
                <span className="waiter-menu-price">{formatLkr(selected.price * quantity)}</span>
                <button
                  type="button"
                  className="waiter-menu-add"
                  onClick={() => void add()}
                  disabled={busy}
                >
                  {busy ? 'Adding…' : 'Add to order'}
                </button>
              </div>
              {error ? (
                <p className="waiter-sheet-error" role="alert">
                  {error}
                </p>
              ) : null}
            </section>
          ) : null}
        </div>
      </div>
    </div>
  )
}
