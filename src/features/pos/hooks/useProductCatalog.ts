import { useCallback, useEffect, useMemo, useState } from 'react'

import { getElectronApi, unwrap } from '../../../services/ipc'
import type {
  MenuCategory,
  MenuProduct,
  PolicyView,
} from '../../../types/electron-api'
import type { CategoryKey, Product } from '../types'
import { resolveMenuImage } from '../menuImages'

export interface NewMenuItemInput {
  name: string
  code: string
  description: string
  price: number
  costPrice?: number
  image: string
  category: CategoryKey
  badge?: string
  tags?: string[]
  modifiers?: string[]
  station?: string
  taxGroup?: string
  recipe?: Array<{ inventoryItemId: number; quantity: number }>
  sizes?: Array<{ name: string; priceDelta: number }>
  optionGroups?: Array<{
    name: string
    minSelect: number
    maxSelect: number
    choices: Array<{ name: string; priceDelta: number }>
  }>
  isAvailable?: boolean
  /** Let the main process generate a unique category-based item code. */
  autoCode?: boolean
}

function toCategoryKey(value: string): CategoryKey {
  return value as CategoryKey
}

function toCatalogProduct(product: MenuProduct): Product {
  const category = toCategoryKey(product.categoryKey || 'hot-dishes')
  return {
    id: product.uid,
    code: product.code,
    name: product.name,
    description: product.description,
    price: product.effectivePrice ?? product.price,
    image: resolveMenuImage(product.image),
    badge: product.badge ?? undefined,
    categories: [category],
    tags: product.tags,
    modifiers: product.modifiers,
    sizes: product.variants.map((variant) => ({
      id: variant.id,
      name: variant.name,
      priceDelta: variant.priceDelta,
    })),
    optionGroups: product.optionGroups.map((group) => ({
      id: group.id,
      name: group.name,
      minSelect: group.minSelect,
      maxSelect: group.maxSelect,
      choices: group.choices.map((choice) => ({
        id: choice.id,
        name: choice.name,
        priceDelta: choice.priceDelta,
      })),
    })),
    isSoldOut: product.isSoldOut,
  }
}

export function useProductCatalog(token: string | null = null) {
  const [menuCategories, setMenuCategories] = useState<MenuCategory[]>([])
  const [menuProducts, setMenuProducts] = useState<MenuProduct[]>([])
  const [policies, setPolicies] = useState<PolicyView[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      const api = getElectronApi()
      const [categoriesResult, productsResult, policiesResult] = await Promise.all([
        api.menu.categories(token),
        api.menu.products(token),
        api.policies.list(token),
      ])
      setMenuCategories(unwrap(categoriesResult))
      setMenuProducts(unwrap(productsResult))
      setPolicies(unwrap(policiesResult))
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load the menu.')
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const api = getElectronApi()
        const [categoriesResult, productsResult, policiesResult] = await Promise.all([
          api.menu.categories(token),
          api.menu.products(token),
          api.policies.list(token),
        ])
        if (!active) return
        setMenuCategories(unwrap(categoriesResult))
        setMenuProducts(unwrap(productsResult))
        setPolicies(unwrap(policiesResult))
        setError(null)
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load the menu.')
      } finally {
        if (active) setLoading(false)
      }
    })()
    let off: (() => void) | undefined
    try {
      off = getElectronApi().sync.onApplied(() => {
        void refresh()
      })
    } catch {
      // Older preload without the event subscription.
    }
    // Another window may have changed availability. No polling: the menu carries images.
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    return () => {
      active = false
      off?.()
      window.removeEventListener('focus', onFocus)
    }
  }, [token, refresh])

  const products = useMemo(
    () =>
      menuProducts
        .filter((product) => !product.isArchived && product.isAvailable)
        .map(toCatalogProduct),
    [menuProducts],
  )

  const policyEnabled = useCallback(
    (key: string) => policies.find((policy) => policy.key === key)?.enabled !== false,
    [policies],
  )

  const addProduct = useCallback(
    async (input: NewMenuItemInput) => {
      if (!token) throw new Error('Sign in to add a menu item.')
      if (!policyEnabled('menu.addLocalItems')) {
        throw new Error('Controlled by head office: adding local menu items is turned off for this branch.')
      }
      const name = input.name.trim()
      const price = Number(input.price)
      if (!name || !Number.isFinite(price) || price <= 0) {
        throw new Error('Name and a valid price are required.')
      }
      const created = unwrap(
        await getElectronApi().menu.createProduct(token, {
          name,
          code: input.code.trim(),
          autoCode: input.autoCode === true,
          description: input.description.trim(),
          price,
          costPrice: input.costPrice ?? 0,
          image: input.image.trim(),
          categoryKey: input.category,
          badge: input.badge?.trim() || null,
          tags: input.tags ?? [],
          modifiers: input.modifiers ?? [],
          station: input.station ?? 'kitchen',
          taxGroup: input.taxGroup ?? 'standard',
          recipe: input.recipe ?? [],
          variants: input.sizes ?? [],
          optionGroups: input.optionGroups ?? [],
          isAvailable: input.isAvailable ?? true,
        }),
      )
      await refresh()
      return created
    },
    [token, refresh, policyEnabled],
  )

  const updateProduct = useCallback(
    async (id: number, input: Partial<NewMenuItemInput>) => {
      if (!token) throw new Error('Sign in to edit a menu item.')
      if (!policyEnabled('menu.editLocalItems')) {
        throw new Error('Controlled by head office: editing local menu items is turned off for this branch.')
      }
      const updated = unwrap(
        await getElectronApi().menu.updateProduct(token, id, {
          ...input,
          categoryKey: input.category,
        }),
      )
      await refresh()
      return updated
    },
    [token, refresh, policyEnabled],
  )

  const archiveProduct = useCallback(
    async (id: number, archived: boolean) => {
      if (!token) throw new Error('Sign in to archive a menu item.')
      if (!policyEnabled('menu.editLocalItems')) {
        throw new Error('Controlled by head office: editing local menu items is turned off for this branch.')
      }
      const updated = unwrap(await getElectronApi().menu.archiveProduct(token, id, archived))
      await refresh()
      return updated
    },
    [token, refresh, policyEnabled],
  )

  const setSoldOut = useCallback(
    async (id: number, isSoldOut: boolean) => {
      if (!token) throw new Error('Sign in to change sold-out status.')
      if (!policyEnabled('menu.markSoldOut')) {
        throw new Error('Controlled by head office: marking items sold out is turned off for this branch.')
      }
      const updated = unwrap(await getElectronApi().menu.setSoldOut(token, id, isSoldOut))
      await refresh()
      return updated
    },
    [token, refresh, policyEnabled],
  )

  const setPriceOverride = useCallback(
    async (id: number, price: number | null) => {
      if (!token) throw new Error('Sign in to change the branch price.')
      if (!policyEnabled('menu.overridePrices')) {
        throw new Error('Controlled by head office: changing menu prices is turned off for this branch.')
      }
      const updated = unwrap(await getElectronApi().menu.setPriceOverride(token, id, price))
      await refresh()
      return updated
    },
    [token, refresh, policyEnabled],
  )

  const createCategory = useCallback(
    async (input: { key: string; name: string; description?: string; sortOrder?: number }) => {
      if (!token) throw new Error('Sign in to add a menu category.')
      if (!policyEnabled('menu.addLocalItems')) {
        throw new Error('Controlled by head office: adding local menu items is turned off for this branch.')
      }
      const created = unwrap(await getElectronApi().menu.createCategory(token, input))
      await refresh()
      return created
    },
    [token, refresh, policyEnabled],
  )

  return {
    products,
    menuProducts,
    categories: menuCategories,
    policies,
    loading,
    error,
    refresh,
    policyEnabled,
    addProduct,
    updateProduct,
    archiveProduct,
    setSoldOut,
    setPriceOverride,
    createCategory,
  }
}
