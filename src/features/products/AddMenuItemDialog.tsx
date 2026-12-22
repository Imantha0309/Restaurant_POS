import { useCallback, useRef, useState, type ChangeEvent, type FormEvent } from 'react'

import type { NewMenuItemInput } from '../pos/hooks/useProductCatalog'

interface AddMenuItemDialogProps {
  open: boolean
  categories: Array<{ key: string; name: string }>
  inventoryItems: Array<{ id: number; name: string; unit: string }>
  onClose: () => void
  onAdd: (input: NewMenuItemInput) => Promise<unknown> | unknown
}

const STATIONS = ['kitchen', 'bar', 'grill', 'cold', 'bakery']
const TAX_GROUPS = ['standard', 'zero', 'exempt']

const INITIAL_FORM = {
  name: '',
  code: '',
  description: '',
  price: '',
  costPrice: '',
  image: '',
  category: 'hot-dishes',
  badge: '',
  station: 'kitchen',
  taxGroup: 'standard',
  isAvailable: 'true',
}

interface RecipeDraft {
  inventoryItemId: string
  quantity: string
}

export function AddMenuItemDialog({
  open,
  categories,
  inventoryItems,
  onClose,
  onAdd,
}: AddMenuItemDialogProps) {
  const [form, setForm] = useState(INITIAL_FORM)
  const [recipe, setRecipe] = useState<RecipeDraft[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  const hasUnsavedChanges =
    form.name !== INITIAL_FORM.name ||
    form.code !== INITIAL_FORM.code ||
    form.description !== INITIAL_FORM.description ||
    form.price !== INITIAL_FORM.price ||
    form.costPrice !== INITIAL_FORM.costPrice ||
    form.image !== INITIAL_FORM.image ||
    form.category !== INITIAL_FORM.category ||
    form.badge !== INITIAL_FORM.badge ||
    form.station !== INITIAL_FORM.station ||
    form.taxGroup !== INITIAL_FORM.taxGroup ||
    form.isAvailable !== INITIAL_FORM.isAvailable ||
    recipe.length > 0

  const update = useCallback(
    (key: keyof typeof INITIAL_FORM, value: string) => {
      setForm((current) => ({ ...current, [key]: value }))
      setDirty(true)
      setError(null)
    },
    [],
  )

  const updateRecipe = (index: number, patch: Partial<RecipeDraft>) => {
    setRecipe((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)))
    setDirty(true)
    setError(null)
  }

  const handleImageFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Please select a valid image file.')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('Image must be under 2MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = (e) => {
      const dataUrl = typeof e.target?.result === 'string' ? e.target.result : ''
      if (dataUrl) {
        setForm((current) => ({ ...current, image: dataUrl }))
        setDirty(true)
        setError(null)
      }
    }
    reader.readAsDataURL(file)
  }

  if (!open) return null

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    const name = form.name.trim()
    const price = Number(form.price)
    const costPrice = form.costPrice.trim() ? Number(form.costPrice) : undefined
    if (!name) {
      setError('Product name is required.')
      return
    }
    if (!Number.isFinite(price) || price <= 0) {
      setError('Enter a valid selling price greater than 0.')
      return
    }
    if (costPrice !== undefined && (!Number.isFinite(costPrice) || costPrice < 0)) {
      setError('Enter a valid cost price (zero or greater).')
      return
    }
    if (!categories.some((cat) => cat.key === form.category)) {
      setError('Please select a valid category.')
      return
    }
    const recipeLines = recipe.map((row) => ({
      inventoryItemId: Number(row.inventoryItemId),
      quantity: Number(row.quantity),
    }))
    if (
      recipe.some(
        (row) => !row.inventoryItemId || !Number.isFinite(Number(row.quantity)) || Number(row.quantity) <= 0,
      )
    ) {
      setError('Every ingredient needs a stock item and a quantity greater than zero.')
      return
    }
    if (new Set(recipeLines.map((line) => line.inventoryItemId)).size !== recipeLines.length) {
      setError('A stock item can appear only once in the recipe.')
      return
    }

    setSaving(true)
    try {
      await onAdd({
        name,
        code: form.code.trim(),
        description: form.description.trim(),
        price,
        costPrice,
        image: form.image.trim(),
        category: form.category as NewMenuItemInput['category'],
        badge: form.badge.trim() || undefined,
        station: form.station,
        taxGroup: form.taxGroup,
        recipe: recipeLines,
        isAvailable: form.isAvailable === 'true',
      })
      setForm(INITIAL_FORM)
      setRecipe([])
      setDirty(false)
      if (fileRef.current) fileRef.current.value = ''
      onClose()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to add menu item.')
    } finally {
      setSaving(false)
    }
  }

  const close = () => {
    if (dirty && hasUnsavedChanges) {
      if (!window.confirm('You have unsaved changes. Discard them and close?')) {
        return
      }
    }
    setError(null)
    setDirty(false)
    onClose()
  }

  return (
    <div className="pos-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Add new menu item">
      <div className="pos-dialog add-menu-dialog">
        <header className="pos-dialog-header">
          <div>
            <h2>Add New Menu Item</h2>
            <p>Create a new product for the menu catalog.</p>
          </div>
          <button
            type="button"
            className="pos-dialog-close"
            onClick={close}
            aria-label="Close add menu item dialog"
          >
            Close
          </button>
        </header>

        <form onSubmit={(event) => void submit(event)}>
          <div className="pos-dialog-body add-menu-form">
            <div className="add-menu-form-grid">
              <label className="add-menu-field">
                <span>Product name *</span>
                <input
                  value={form.name}
                  onChange={(e) => update('name', e.target.value)}
                  placeholder="e.g. Chicken Kottu"
                  autoFocus
                />
              </label>

              <label className="add-menu-field">
                <span>Item code (SKU)</span>
                <input value={form.code} onChange={(e) => update('code', e.target.value)} placeholder="e.g. KT-201" />
              </label>

              <label className="add-menu-field">
                <span>Category *</span>
                <select value={form.category} onChange={(e) => update('category', e.target.value)}>
                  {categories.map((cat) => (
                    <option key={cat.key} value={cat.key}>{cat.name}</option>
                  ))}
                </select>
              </label>

              <label className="add-menu-field">
                <span>Price (LKR) *</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.price}
                  onChange={(e) => update('price', e.target.value)}
                  placeholder="0.00"
                />
              </label>
            </div>

            <label className="add-menu-field">
              <span>Description</span>
              <textarea value={form.description} onChange={(e) => update('description', e.target.value)} placeholder="Short description" rows={2} />
            </label>

            <div className="add-menu-form-grid">
              <label className="add-menu-field">
                <span>Cost price (LKR)</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.costPrice}
                  onChange={(e) => update('costPrice', e.target.value)}
                  placeholder="0.00"
                />
              </label>

              <label className="add-menu-field">
                <span>Badge</span>
                <input value={form.badge} onChange={(e) => update('badge', e.target.value)} placeholder="e.g. New, Popular" />
              </label>
            </div>

            <div className="add-menu-form-grid">
              <label className="add-menu-field">
                <span>Kitchen station</span>
                <select value={form.station} onChange={(e) => update('station', e.target.value)}>
                  {STATIONS.map((station) => (
                    <option key={station} value={station}>{station}</option>
                  ))}
                </select>
              </label>

              <label className="add-menu-field">
                <span>Tax group</span>
                <select value={form.taxGroup} onChange={(e) => update('taxGroup', e.target.value)}>
                  {TAX_GROUPS.map((group) => (
                    <option key={group} value={group}>{group}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="add-menu-recipe">
              <div className="add-menu-recipe-head">
                <span>Recipe (ingredients)</span>
                <button
                  type="button"
                  className="pos-dialog-btn"
                  onClick={() => {
                    setRecipe((current) => [...current, { inventoryItemId: '', quantity: '1' }])
                    setDirty(true)
                  }}
                  disabled={inventoryItems.length === 0}
                >
                  Add ingredient
                </button>
              </div>
              {inventoryItems.length === 0 ? (
                <p className="add-menu-recipe-empty">Add stock items in Inventory to build a recipe.</p>
              ) : recipe.length === 0 ? (
                <p className="add-menu-recipe-empty">No ingredients yet. Stock is deducted from this list when an order is sent.</p>
              ) : (
                recipe.map((row, index) => (
                  <div className="add-menu-recipe-row" key={index}>
                    <select
                      value={row.inventoryItemId}
                      onChange={(event) => updateRecipe(index, { inventoryItemId: event.target.value })}
                      aria-label="Ingredient"
                    >
                      <option value="">Choose stock item</option>
                      {inventoryItems.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name} ({item.unit})
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="0.001"
                      step="0.001"
                      value={row.quantity}
                      onChange={(event) => updateRecipe(index, { quantity: event.target.value })}
                      aria-label="Quantity"
                    />
                    <button
                      type="button"
                      className="pos-dialog-btn"
                      onClick={() => {
                        setRecipe((current) => current.filter((_, i) => i !== index))
                        setDirty(true)
                      }}
                    >
                      Remove
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="add-menu-form-grid">
              <label className="add-menu-field add-menu-available">
                <input
                  type="checkbox"
                  checked={form.isAvailable === 'true'}
                  onChange={(e) => update('isAvailable', e.target.checked ? 'true' : 'false')}
                />
                <span>Available for ordering</span>
              </label>
            </div>

            <div className="add-menu-form-grid">
              <label className="add-menu-field">
                <span>Image URL</span>
                <input
                  value={form.image}
                  onChange={(e) => update('image', e.target.value)}
                  placeholder="https://..."
                />
              </label>
            </div>

            <div className="add-menu-image-row">
              <label className="add-menu-field">
                <span>Or upload image</span>
                <input ref={fileRef} type="file" accept="image/*" onChange={handleImageFile} />
              </label>
              {form.image ? (
                <div className="add-menu-image-preview">
                  <img src={form.image} alt="Preview" />
                  <button
                    type="button"
                    className="pos-dialog-btn"
                    onClick={() => {
                      update('image', '')
                      if (fileRef.current) fileRef.current.value = ''
                    }}
                  >
                    Remove
                  </button>
                </div>
              ) : null}
            </div>

            {error ? <div className="pos-checkout-error" role="alert">{error}</div> : null}
          </div>

          <footer className="pos-dialog-footer">
            <button type="button" className="pos-dialog-btn" onClick={close} disabled={saving}>
              Cancel
            </button>
            <button type="submit" className="pos-dialog-btn primary" disabled={saving}>
              {saving ? 'Adding...' : 'Add Item'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  )
}
