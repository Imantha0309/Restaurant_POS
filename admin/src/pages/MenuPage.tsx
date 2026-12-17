import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { api, money } from '../api'

interface BranchOption {
  id: string
  code: string
  name: string
}

interface CategoryItem {
  uid: string
  key: string
  name: string
  description: string | null
  sort_order: number
  is_archived: boolean
  branchId: string | null
}

interface ProductItem {
  uid: string
  sku: string
  name: string
  description: string | null
  product_category_uid: string | null
  categoryName?: string | null
  price_cents: number
  cost_price_cents: number
  badge: string | null
  image_ref: string | null
  is_available: boolean
  is_archived: boolean
  branchId: string | null
  origin: string
}

const IMAGE_SIZE_LIMIT = 2 * 1024 * 1024

export function MenuPage() {
  const [branches, setBranches] = useState<BranchOption[]>([])
  const [branchId, setBranchId] = useState('')
  const [categories, setCategories] = useState<CategoryItem[]>([])
  const [products, setProducts] = useState<ProductItem[]>([])
  const [reloadKey, setReloadKey] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const [categoryName, setCategoryName] = useState('')
  const [categoryKey, setCategoryKey] = useState('')
  const [itemName, setItemName] = useState('')
  const [itemSku, setItemSku] = useState('')
  const [itemPrice, setItemPrice] = useState('')
  const [itemCategory, setItemCategory] = useState('')
  const [itemDescription, setItemDescription] = useState('')
  const [itemImage, setItemImage] = useState('')
  const [itemBadge, setItemBadge] = useState('')

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const result = await api<{ branches: BranchOption[] }>('/v1/admin/branches')
        if (active) setBranches(result.branches)
      } catch {
        // Keep the picker empty; page load below shows the main error.
      }
    })()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const query = branchId ? `?branchId=${encodeURIComponent(branchId)}` : ''
        const [categoryResult, productResult] = await Promise.all([
          api<{ categories: CategoryItem[] }>(`/v1/admin/menu/categories${query}`),
          api<{ products: ProductItem[] }>(`/v1/admin/menu/products${query}`),
        ])
        if (!active) return
        setCategories(categoryResult.categories)
        setProducts(productResult.products)
        setError(null)
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load the menu')
      }
    })()
    return () => {
      active = false
    }
  }, [branchId, reloadKey])

  const activeCategories = useMemo(
    () => categories.filter((category) => !category.is_archived),
    [categories],
  )

  const createCategory = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await api('/v1/admin/menu/categories', {
        method: 'POST',
        body: JSON.stringify({
          branchId: branchId || undefined,
          key: categoryKey,
          name: categoryName,
        }),
      })
      setCategoryKey('')
      setCategoryName('')
      setNotice('Category added.')
      setReloadKey((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to add category')
    } finally {
      setBusy(false)
    }
  }

  const createProduct = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const cents = Math.round(Number(itemPrice) * 100)
      if (!Number.isFinite(cents) || cents < 0) throw new Error('Enter a valid price.')
      await api('/v1/admin/menu/products', {
        method: 'POST',
        body: JSON.stringify({
          branchId: branchId || undefined,
          name: itemName,
          sku: itemSku,
          description: itemDescription || null,
          priceCents: cents,
          categoryUid: itemCategory || undefined,
          imageRef: itemImage || null,
          badge: itemBadge || null,
        }),
      })
      setItemName('')
      setItemSku('')
      setItemPrice('')
      setItemDescription('')
      setItemImage('')
      setItemBadge('')
      setNotice('Menu item added.')
      setReloadKey((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to add menu item')
    } finally {
      setBusy(false)
    }
  }

  const archiveProduct = async (product: ProductItem) => {
    setError(null)
    try {
      await api(`/v1/admin/menu/products/${encodeURIComponent(product.uid)}/archive`, {
        method: 'POST',
        body: JSON.stringify({ archived: !product.is_archived }),
      })
      setReloadKey((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to archive item')
    }
  }

  const archiveCategory = async (category: CategoryItem) => {
    setError(null)
    try {
      await api(`/v1/admin/menu/categories/${encodeURIComponent(category.uid)}/archive`, {
        method: 'POST',
        body: JSON.stringify({ archived: !category.is_archived }),
      })
      setReloadKey((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to archive category')
    }
  }

  const updateProductPrice = async (product: ProductItem, value: string) => {
    const cents = Math.round(Number(value) * 100)
    if (!Number.isFinite(cents) || cents < 0) {
      setError('Enter a valid price.')
      return
    }
    setError(null)
    try {
      await api(`/v1/admin/menu/products/${encodeURIComponent(product.uid)}`, {
        method: 'PUT',
        body: JSON.stringify({ priceCents: cents }),
      })
      setNotice(`Price updated for ${product.name}.`)
      setReloadKey((key) => key + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update price')
    }
  }

  const onImageFile = (file: File | undefined) => {
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setError('Please choose an image file.')
      return
    }
    if (file.size > IMAGE_SIZE_LIMIT) {
      setError('Image must be under 2MB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') setItemImage(reader.result)
    }
    reader.readAsDataURL(file)
  }

  return (
    <section>
      <h2>Menu</h2>
      <p className="muted">
        Head office items go to every branch. Selecting a branch also shows and lets you add that
        branch&apos;s local items.
      </p>
      {error ? <div className="error">{error}</div> : null}
      {notice ? <div className="notice">{notice}</div> : null}

      <div className="toolbar">
        <label>
          Menu scope
          <select value={branchId} onChange={(event) => setBranchId(event.target.value)}>
            <option value="">Head office menu (all branches)</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.code} — {branch.name} (include branch local items)
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="grid-two">
        <form className="card inline-form" onSubmit={(event) => void createCategory(event)}>
          <h3>Add category {branchId ? '(branch local)' : '(head office)'}</h3>
          <label>
            Key
            <input value={categoryKey} onChange={(event) => setCategoryKey(event.target.value)} placeholder="desserts" />
          </label>
          <label>
            Name
            <input value={categoryName} onChange={(event) => setCategoryName(event.target.value)} placeholder="Desserts" />
          </label>
          <button type="submit" disabled={busy || !categoryKey.trim() || !categoryName.trim()}>
            Add category
          </button>
        </form>

        <form className="card inline-form" onSubmit={(event) => void createProduct(event)}>
          <h3>Add item {branchId ? '(branch local)' : '(head office)'}</h3>
          <label>
            Name
            <input value={itemName} onChange={(event) => setItemName(event.target.value)} />
          </label>
          <label>
            Code
            <input value={itemSku} onChange={(event) => setItemSku(event.target.value)} />
          </label>
          <label>
            Price (LKR)
            <input type="number" min="0" step="0.01" value={itemPrice} onChange={(event) => setItemPrice(event.target.value)} />
          </label>
          <label>
            Category
            <select value={itemCategory} onChange={(event) => setItemCategory(event.target.value)}>
              <option value="">Use first category</option>
              {activeCategories.map((category) => (
                <option key={category.uid} value={category.uid}>
                  {category.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Description
            <input value={itemDescription} onChange={(event) => setItemDescription(event.target.value)} />
          </label>
          <label>
            Badge
            <input value={itemBadge} onChange={(event) => setItemBadge(event.target.value)} placeholder="New" />
          </label>
          <label>
            Picture URL
            <input value={itemImage.startsWith('data:') ? '' : itemImage} onChange={(event) => setItemImage(event.target.value)} />
          </label>
          <label>
            Or upload picture
            <input type="file" accept="image/*" onChange={(event) => onImageFile(event.target.files?.[0])} />
          </label>
          {itemImage ? <img className="thumb" src={itemImage} alt="Preview" /> : null}
          <button type="submit" disabled={busy || !itemName.trim() || !itemSku.trim() || !itemPrice}>
            Add item
          </button>
        </form>
      </div>

      <h3>Categories</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Key</th>
              <th>Origin</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {categories.map((category) => (
              <tr key={category.uid}>
                <td>{category.name}</td>
                <td>{category.key}</td>
                <td>{category.branchId ? 'Branch local' : 'Head office'}</td>
                <td>{category.is_archived ? 'Archived' : 'Active'}</td>
                <td>
                  <button type="button" className="secondary" onClick={() => void archiveCategory(category)}>
                    {category.is_archived ? 'Restore' : 'Archive'}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3>Items</h3>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Picture</th>
              <th>Name</th>
              <th>Code</th>
              <th>Category</th>
              <th>Origin</th>
              <th>Price</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {products.map((product) => (
              <tr key={product.uid}>
                <td>{product.image_ref ? <img className="thumb" src={product.image_ref} alt="" /> : null}</td>
                <td>{product.name}</td>
                <td>{product.sku}</td>
                <td>{product.categoryName ?? '—'}</td>
                <td>{product.origin === 'branch' ? 'Branch local' : 'Head office'}</td>
                <td>
                  <span>{money(product.price_cents)}</span>
                  <PriceEditor
                    key={`${product.uid}-${product.price_cents}`}
                    product={product}
                    onSave={(value) => updateProductPrice(product, value)}
                  />
                </td>
                <td>{product.is_archived ? 'Archived' : product.is_available ? 'Active' : 'Unavailable'}</td>
                <td>
                  <button type="button" className="secondary" onClick={() => void archiveProduct(product)}>
                    {product.is_archived ? 'Restore' : 'Archive'}
                  </button>
                </td>
              </tr>
            ))}
            {products.length === 0 ? (
              <tr>
                <td colSpan={8} className="muted">
                  No menu items yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function PriceEditor({ product, onSave }: { product: ProductItem; onSave: (value: string) => void }) {
  const [value, setValue] = useState(String((product.price_cents / 100).toFixed(2)))
  return (
    <span className="price-editor">
      <input
        type="number"
        min="0"
        step="0.01"
        value={value}
        aria-label={`Price for ${product.name}`}
        onChange={(event) => setValue(event.target.value)}
      />
      <button type="button" className="secondary" onClick={() => onSave(value)}>
        Save
      </button>
    </span>
  )
}
