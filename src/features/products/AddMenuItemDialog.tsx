import { useCallback, useMemo, useState, type FormEvent } from 'react'

import { AppIcon } from '../../components/common/AppIcon'
import { formatLkr } from '../../utils/currency'
import type { NewMenuItemInput } from '../pos/hooks/useProductCatalog'
import { ImagePickerDialog } from './ImagePickerDialog'
import { suggestProductCode } from './productCode'

interface AddMenuItemDialogProps {
  open: boolean
  token?: string | null
  categories: Array<{ key: string; name: string }>
  inventoryItems: Array<{ id: number; name: string; unit: string }>
  existingCodes: string[]
  onClose: () => void
  onAdd: (input: NewMenuItemInput) => Promise<unknown> | unknown
}

const STATIONS = ['kitchen', 'bar', 'grill', 'cold', 'bakery']
const TAX_GROUPS = ['standard', 'zero', 'exempt']
const PRICE_PRESETS = [250, 500, 750, 1000, 1500, 2000, 2500, 3000]
const PRICE_STEP = 50

const INITIAL_FORM = {
  name: '',
  code: '',
  description: '',
  price: '',
  costPrice: '',
  image: '',
  category: '',
  badge: '',
  station: 'kitchen',
  taxGroup: 'standard',
  isAvailable: 'true',
}

interface RecipeDraft {
  inventoryItemId: string
  quantity: string
}

interface SizeDraft {
  name: string
  priceDelta: string
}

interface ChoiceDraft {
  name: string
  priceDelta: string
}

interface OptionGroupDraft {
  name: string
  minSelect: string
  maxSelect: string
  choices: ChoiceDraft[]
}

export function AddMenuItemDialog({
  open,
  token = null,
  categories,
  inventoryItems,
  existingCodes,
  onClose,
  onAdd,
}: AddMenuItemDialogProps) {
  const [form, setForm] = useState(INITIAL_FORM)
  const [recipe, setRecipe] = useState<RecipeDraft[]>([])
  const [sizes, setSizes] = useState<SizeDraft[]>([])
  const [optionGroups, setOptionGroups] = useState<OptionGroupDraft[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [codeTouched, setCodeTouched] = useState(false)
  const [imagePickerOpen, setImagePickerOpen] = useState(false)

  const selectedCategory = categories.some((category) => category.key === form.category)
    ? form.category
    : categories[0]?.key ?? ''
  const suggestedCode = useMemo(
    () => (selectedCategory ? suggestProductCode(selectedCategory, existingCodes) : ''),
    [existingCodes, selectedCategory],
  )
  const shownCode = codeTouched ? form.code : suggestedCode
  const parsedPrice = Number(form.price)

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
    recipe.length > 0 ||
    sizes.length > 0 ||
    optionGroups.length > 0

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

  const updateSize = (index: number, patch: Partial<SizeDraft>) => {
    setSizes((current) => current.map((row, i) => (i === index ? { ...row, ...patch } : row)))
    setDirty(true)
    setError(null)
  }

  const updateGroup = (index: number, patch: Partial<OptionGroupDraft>) => {
    setOptionGroups((current) =>
      current.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    )
    setDirty(true)
    setError(null)
  }

  const updateChoice = (groupIndex: number, choiceIndex: number, patch: Partial<ChoiceDraft>) => {
    setOptionGroups((current) =>
      current.map((group, i) =>
        i === groupIndex
          ? {
              ...group,
              choices: group.choices.map((choice, j) =>
                j === choiceIndex ? { ...choice, ...patch } : choice,
              ),
            }
          : group,
      ),
    )
    setDirty(true)
    setError(null)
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
    if (!selectedCategory || !categories.some((cat) => cat.key === selectedCategory)) {
      setError('Please select a valid category.')
      return
    }
    if (codeTouched) {
      if (!form.code.trim()) {
        setError('Item code is required.')
        return
      }
      if (existingCodes.some((code) => code === form.code.trim())) {
        setError(`Item code "${form.code.trim()}" is already in use.`)
        return
      }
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
    if (
      sizes.some(
        (size) =>
          !size.name.trim() ||
          !Number.isFinite(Number(size.priceDelta)) ||
          Number(size.priceDelta) < 0,
      )
    ) {
      setError('Every size needs a name and a price of zero or more.')
      return
    }
    if (new Set(sizes.map((size) => size.name.trim().toLowerCase())).size !== sizes.length) {
      setError('Size names must be different.')
      return
    }
    if (
      optionGroups.some(
        (group) =>
          !group.name.trim() ||
          group.choices.length === 0 ||
          group.choices.some(
            (choice) =>
              !choice.name.trim() ||
              !Number.isFinite(Number(choice.priceDelta)) ||
              Number(choice.priceDelta) < 0,
          ),
      )
    ) {
      setError('Every option group needs a name, at least one choice, and valid prices.')
      return
    }
    if (
      optionGroups.some((group) => {
        const min = Number(group.minSelect)
        const max = Number(group.maxSelect)
        return (
          !Number.isInteger(min) ||
          !Number.isInteger(max) ||
          min < 0 ||
          max < 1 ||
          min > max ||
          max > group.choices.length
        )
      })
    ) {
      setError('For each option group, the minimum and maximum must fit the number of choices.')
      return
    }
    if (
      new Set(optionGroups.map((group) => group.name.trim().toLowerCase())).size !==
      optionGroups.length
    ) {
      setError('Option group names must be different.')
      return
    }

    setSaving(true)
    const autoCode = !codeTouched
    try {
      await onAdd({
        name,
        code: autoCode ? '' : shownCode.trim(),
        autoCode,
        description: form.description.trim(),
        price,
        costPrice,
        image: form.image.trim(),
        category: selectedCategory as NewMenuItemInput['category'],
        badge: form.badge.trim() || undefined,
        station: form.station,
        taxGroup: form.taxGroup,
        recipe: recipeLines,
        sizes: sizes.map((size) => ({
          name: size.name.trim(),
          priceDelta: Number(size.priceDelta) || 0,
        })),
        optionGroups: optionGroups.map((group) => ({
          name: group.name.trim(),
          minSelect: Number(group.minSelect) || 0,
          maxSelect: Number(group.maxSelect) || 1,
          choices: group.choices.map((choice) => ({
            name: choice.name.trim(),
            priceDelta: Number(choice.priceDelta) || 0,
          })),
        })),
        isAvailable: form.isAvailable === 'true',
      })
      setForm(INITIAL_FORM)
      setRecipe([])
      setSizes([])
      setOptionGroups([])
      setCodeTouched(false)
      setImagePickerOpen(false)
      setDirty(false)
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
    setForm(INITIAL_FORM)
    setRecipe([])
    setSizes([])
    setOptionGroups([])
    setCodeTouched(false)
    setImagePickerOpen(false)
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
                <div className="add-menu-code-row">
                  <input
                    value={shownCode}
                    onChange={(e) => {
                      setCodeTouched(true)
                      update('code', e.target.value)
                    }}
                    placeholder="Auto-generated"
                  />
                  {codeTouched ? (
                    <button
                      type="button"
                      className="pos-dialog-btn add-menu-code-btn"
                      onClick={() => {
                        setCodeTouched(false)
                        setForm((current) => ({ ...current, code: '' }))
                        setError(null)
                      }}
                      title="Use the suggested code for this category"
                    >
                      Suggest
                    </button>
                  ) : null}
                </div>
                <small className="add-menu-field-hint">
                  {codeTouched ? 'Custom code' : 'Suggested from the selected category'}
                </small>
              </label>

              <label className="add-menu-field">
                <span>Category *</span>
                <select
                  value={selectedCategory}
                  onChange={(e) => {
                    update('category', e.target.value)
                    if (!codeTouched) setForm((current) => ({ ...current, code: '' }))
                  }}
                >
                  {categories.map((cat) => (
                    <option key={cat.key} value={cat.key}>{cat.name}</option>
                  ))}
                </select>
              </label>

              <div className="add-menu-field">
                <span>Price (LKR) *</span>
                <div className="add-menu-price-row">
                  <button
                    type="button"
                    className="pos-dialog-btn add-menu-price-step"
                    aria-label="Decrease price"
                    onClick={() =>
                      update('price', String(Math.max(0, (Number(form.price) || 0) - PRICE_STEP)))
                    }
                  >
                    −
                  </button>
                  <div className="add-menu-price-input">
                    <em aria-hidden="true">Rs.</em>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={form.price}
                      onChange={(e) => update('price', e.target.value)}
                      placeholder="0.00"
                      aria-label="Price in LKR"
                    />
                  </div>
                  <button
                    type="button"
                    className="pos-dialog-btn add-menu-price-step"
                    aria-label="Increase price"
                    onClick={() => update('price', String((Number(form.price) || 0) + PRICE_STEP))}
                  >
                    +
                  </button>
                </div>
                <div className="add-menu-price-presets" role="group" aria-label="Quick price presets">
                  {PRICE_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      className={`add-menu-price-chip${
                        Number(form.price) === preset ? ' is-active' : ''
                      }`}
                      onClick={() => update('price', String(preset))}
                    >
                      {preset.toLocaleString('en-LK')}
                    </button>
                  ))}
                </div>
                <small className="add-menu-field-hint">
                  {Number.isFinite(parsedPrice) && parsedPrice > 0
                    ? formatLkr(parsedPrice)
                    : 'Type an amount or pick a quick price'}
                </small>
              </div>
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

            <div className="add-menu-recipe">
              <div className="add-menu-recipe-head">
                <span>Sizes</span>
                <button
                  type="button"
                  className="pos-dialog-btn"
                  onClick={() => {
                    setSizes((current) => [...current, { name: '', priceDelta: '0' }])
                    setDirty(true)
                  }}
                >
                  Add size
                </button>
              </div>
              {sizes.length === 0 ? (
                <p className="add-menu-recipe-empty">No sizes. The item sells at its base price.</p>
              ) : (
                sizes.map((size, index) => (
                  <div className="add-menu-recipe-row" key={index}>
                    <input
                      value={size.name}
                      placeholder="Size name (e.g. Double)"
                      onChange={(event) => updateSize(index, { name: event.target.value })}
                      aria-label="Size name"
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={size.priceDelta}
                      onChange={(event) => updateSize(index, { priceDelta: event.target.value })}
                      aria-label="Size price"
                    />
                    <button
                      type="button"
                      className="pos-dialog-btn"
                      onClick={() => {
                        setSizes((current) => current.filter((_, i) => i !== index))
                        setDirty(true)
                      }}
                    >
                      Remove
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="add-menu-recipe">
              <div className="add-menu-recipe-head">
                <span>Option groups</span>
                <button
                  type="button"
                  className="pos-dialog-btn"
                  onClick={() => {
                    setOptionGroups((current) => [
                      ...current,
                      { name: '', minSelect: '0', maxSelect: '1', choices: [{ name: '', priceDelta: '0' }] },
                    ])
                    setDirty(true)
                  }}
                >
                  Add option group
                </button>
              </div>
              {optionGroups.length === 0 ? (
                <p className="add-menu-recipe-empty">
                  No option groups. Add extras, doneness or sides here.
                </p>
              ) : (
                optionGroups.map((group, groupIndex) => (
                  <div className="add-menu-option-group" key={groupIndex}>
                    <div className="add-menu-recipe-row">
                      <input
                        value={group.name}
                        placeholder="Group name (e.g. Extras)"
                        onChange={(event) => updateGroup(groupIndex, { name: event.target.value })}
                        aria-label="Option group name"
                      />
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={group.minSelect}
                        onChange={(event) => updateGroup(groupIndex, { minSelect: event.target.value })}
                        aria-label="Minimum selections"
                      />
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={group.maxSelect}
                        onChange={(event) => updateGroup(groupIndex, { maxSelect: event.target.value })}
                        aria-label="Maximum selections"
                      />
                    </div>
                    {group.choices.map((choice, choiceIndex) => (
                      <div className="add-menu-recipe-row" key={choiceIndex}>
                        <input
                          value={choice.name}
                          placeholder="Choice (e.g. Extra cheese)"
                          onChange={(event) => updateChoice(groupIndex, choiceIndex, { name: event.target.value })}
                          aria-label="Choice name"
                        />
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={choice.priceDelta}
                          onChange={(event) => updateChoice(groupIndex, choiceIndex, { priceDelta: event.target.value })}
                          aria-label="Choice price"
                        />
                        <button
                          type="button"
                          className="pos-dialog-btn"
                          onClick={() => {
                            setOptionGroups((current) =>
                              current.map((row, i) =>
                                i === groupIndex
                                  ? { ...row, choices: row.choices.filter((_, j) => j !== choiceIndex) }
                                  : row,
                              ),
                            )
                            setDirty(true)
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                    <div className="add-menu-option-actions">
                      <button
                        type="button"
                        className="pos-dialog-btn"
                        onClick={() => {
                          setOptionGroups((current) =>
                            current.map((row, i) =>
                              i === groupIndex
                                ? { ...row, choices: [...row.choices, { name: '', priceDelta: '0' }] }
                                : row,
                            ),
                          )
                          setDirty(true)
                        }}
                      >
                        Add choice
                      </button>
                      <button
                        type="button"
                        className="pos-dialog-btn"
                        onClick={() => {
                          setOptionGroups((current) => current.filter((_, i) => i !== groupIndex))
                          setDirty(true)
                        }}
                      >
                        Remove group
                      </button>
                    </div>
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

            <div className="add-menu-field add-menu-image-field">
              <span>Menu item image</span>
              <div className="add-menu-image-row">
                {form.image ? (
                  <div className="add-menu-image-preview">
                    <img src={form.image} alt="Selected menu item preview" />
                  </div>
                ) : (
                  <div className="add-menu-image-placeholder" aria-hidden="true">
                    <AppIcon name="menu" size={22} />
                  </div>
                )}
                <div className="add-menu-image-actions">
                  <div className="add-menu-image-buttons">
                    <button
                      type="button"
                      className="pos-dialog-btn"
                      onClick={() => setImagePickerOpen(true)}
                      disabled={!token}
                      title={token ? 'Search online or upload an image' : 'Sign in to choose an image'}
                    >
                      Choose image
                    </button>
                    {form.image ? (
                      <button
                        type="button"
                        className="pos-dialog-btn"
                        onClick={() => update('image', '')}
                      >
                        Remove
                      </button>
                    ) : null}
                  </div>
                  <small className="add-menu-field-hint">
                    Search free-licence photos online or upload from this computer. Images are saved
                    locally so they work offline.
                  </small>
                </div>
              </div>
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
      {imagePickerOpen ? (
        <ImagePickerDialog
          token={token}
          initialQuery={form.name}
          onClose={() => setImagePickerOpen(false)}
          onSelect={(picked) => {
            update('image', picked.dataUrl)
            setImagePickerOpen(false)
          }}
        />
      ) : null}
    </div>
  )
}
