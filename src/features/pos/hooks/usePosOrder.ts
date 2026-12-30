import { useCallback, useMemo, useState } from 'react'

import {
  computeTotals,
  toCents,
  toRupees,
  type BillingRates,
} from '../../../../electron/shared/billing'
import type { BillTotals, OrderLine, Product } from '../types'

export interface LineSelection {
  variantId?: number
  optionChoiceIds: number[]
  modifiers?: string[]
}

export interface AddProductInput {
  product: Product
  quantity?: number
  selection?: LineSelection
}

function dedupeLabels(labels: string[]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const label of labels) {
    const trimmed = label.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    result.push(trimmed)
  }
  return result
}

function buildOrderLine(product: Product, selection?: LineSelection): OrderLine {
  const variant =
    selection?.variantId === undefined
      ? undefined
      : product.sizes.find((size) => size.id === selection.variantId)
  const choiceIds = new Set(selection?.optionChoiceIds ?? [])
  const options = product.optionGroups.flatMap((group) =>
    group.choices.filter((choice) => choiceIds.has(choice.id)),
  )
  const labels = [...(variant ? [variant.name] : []), ...options.map((choice) => choice.name)]
  const explicitModifiers = dedupeLabels(
    (selection?.modifiers ?? []).filter(
      (modifier): modifier is string => typeof modifier === 'string',
    ),
  )
  const combinedLabels = dedupeLabels([...labels, ...explicitModifiers])
  const fallbackModifiers = product.modifiers.slice(0, 1)
  const modifiers = combinedLabels.length > 0 ? combinedLabels : fallbackModifiers
  const unitPrice = toRupees(
    toCents(product.price) +
      toCents(variant?.priceDelta ?? 0) +
      options.reduce((sum, choice) => sum + toCents(choice.priceDelta), 0),
  )
  const modifierSignature =
    explicitModifiers.length > 0
      ? [...explicitModifiers]
          .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()))
          .join('+')
      : product.modifiers[0] ?? 'standard'
  const id = `${product.id}:${selection?.variantId ?? 'base'}:${[...choiceIds]
    .sort((a, b) => a - b)
    .join('_')}:${modifierSignature}`

  return {
    id,
    productId: product.id,
    name: product.name,
    unitPrice,
    quantity: 1,
    modifiers,
    image: product.image,
    variantId: selection?.variantId,
    optionChoiceIds: [...choiceIds],
  }
}

function normalizeQuantity(quantity?: number): number {
  if (quantity === undefined || !Number.isFinite(quantity)) return 1
  return Math.max(1, Math.floor(quantity))
}

const DEFAULT_RATES: BillingRates = {
  serviceChargeEnabled: false,
  serviceChargeRate: 0,
  taxEnabled: false,
  taxRate: 0,
  cashRounding: 'none',
}

function cloneOrderLines(orderLines: OrderLine[]): OrderLine[] {
  return orderLines.map((line) => ({
    ...line,
    modifiers: [...line.modifiers],
    ...(line.optionChoiceIds ? { optionChoiceIds: [...line.optionChoiceIds] } : {}),
  }))
}

export function usePosOrder(billing?: Partial<BillingRates>, initialLines: OrderLine[] = []) {
  const [lines, setLines] = useState<OrderLine[]>(() => cloneOrderLines(initialLines))
  const config = useMemo<BillingRates>(() => ({ ...DEFAULT_RATES, ...billing }), [billing])

  const addProducts = useCallback((inputs: AddProductInput[]) => {
    if (inputs.length === 0) return
    setLines((current) => {
      const next = [...current]
      const indexById = new Map(next.map((line, index) => [line.id, index]))
      for (const input of inputs) {
        const quantity = normalizeQuantity(input.quantity)
        const line = buildOrderLine(input.product, input.selection)
        const existingIndex = indexById.get(line.id)
        if (existingIndex !== undefined) {
          const existing = next[existingIndex]
          next[existingIndex] = { ...existing, quantity: existing.quantity + quantity }
          continue
        }
        indexById.set(line.id, next.length)
        next.push({ ...line, quantity })
      }
      return next
    })
  }, [])

  const addProduct = useCallback(
    (product: Product, selection?: LineSelection) => {
      addProducts([{ product, selection }])
    },
    [addProducts],
  )

  const increaseQuantity = useCallback((id: string) => {
    setLines((current) =>
      current.map((line) =>
        line.id === id ? { ...line, quantity: line.quantity + 1 } : line,
      ),
    )
  }, [])

  const decreaseQuantity = useCallback((id: string) => {
    setLines((current) =>
      current.flatMap((line) => {
        if (line.id !== id) return [line]
        return line.quantity > 1 ? [{ ...line, quantity: line.quantity - 1 }] : []
      }),
    )
  }, [])

  const removeLine = useCallback((id: string) => {
    setLines((current) => current.filter((line) => line.id !== id))
  }, [])

  const clearOrder = useCallback(() => setLines([]), [])

  const updateModifier = useCallback((id: string, modifier: string) => {
    setLines((current) =>
      current.map((line) =>
        line.id === id
          ? { ...line, modifiers: modifier.trim().length > 0 ? [modifier.trim()] : [] }
          : line,
      ),
    )
  }, [])

  const addQuickServe = useCallback(
    (item: { id: string; name: string; price: number; image: string }) => {
      addProduct({
        id: item.id,
        code: item.id.toUpperCase(),
        name: item.name,
        description: '',
        price: item.price,
        image: item.image,
        categories: ['custom-item'],
        tags: ['quick'],
        modifiers: [],
        sizes: [],
        optionGroups: [],
      })
    },
    [addProduct],
  )

  const itemCount = useMemo(
    () => lines.reduce((total, line) => total + line.quantity, 0),
    [lines],
  )

  // The same engine as the main process; this is only what the screen shows.
  const totals = useMemo<BillTotals>(() => {
    const computed = computeTotals(
      lines.map((line) => ({ unitPriceCents: toCents(line.unitPrice), quantity: line.quantity })),
      config,
    )
    return {
      subtotal: toRupees(computed.subtotalCents),
      serviceCharge: toRupees(computed.serviceChargeCents),
      governmentTax: toRupees(computed.taxCents),
      loyaltyReward: toRupees(computed.discountCents),
      payable: toRupees(computed.totalCents),
    }
  }, [lines, config])

  const replaceLines = useCallback((nextLines: OrderLine[]) => {
    setLines(cloneOrderLines(nextLines))
  }, [])

  return {
    lines,
    itemCount,
    totals,
    addProduct,
    addProducts,
    addQuickServe,
    increaseQuantity,
    decreaseQuantity,
    removeLine,
    clearOrder,
    updateModifier,
    replaceLines,
  }
}
