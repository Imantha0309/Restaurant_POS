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
}

const DEFAULT_RATES: BillingRates = {
  serviceChargeEnabled: false,
  serviceChargeRate: 0,
  taxEnabled: false,
  taxRate: 0,
  cashRounding: 'none',
}

export function usePosOrder(billing?: Partial<BillingRates>) {
  const [lines, setLines] = useState<OrderLine[]>([])
  const config = useMemo<BillingRates>(() => ({ ...DEFAULT_RATES, ...billing }), [billing])

  const addProduct = useCallback((product: Product, selection?: LineSelection) => {
    const variant =
      selection?.variantId === undefined
        ? undefined
        : product.sizes.find((size) => size.id === selection.variantId)
    const choiceIds = new Set(selection?.optionChoiceIds ?? [])
    const options = product.optionGroups.flatMap((group) =>
      group.choices.filter((choice) => choiceIds.has(choice.id)),
    )
    const labels = [...(variant ? [variant.name] : []), ...options.map((choice) => choice.name)]
    const unitPrice = toRupees(
      toCents(product.price) +
        toCents(variant?.priceDelta ?? 0) +
        options.reduce((sum, choice) => sum + toCents(choice.priceDelta), 0),
    )
    const id = `${product.id}:${selection?.variantId ?? 'base'}:${[...choiceIds]
      .sort((a, b) => a - b)
      .join('_')}:${product.modifiers[0] ?? 'standard'}`
    setLines((current) => {
      const existing = current.find((line) => line.id === id)
      if (existing) {
        return current.map((line) =>
          line.id === id ? { ...line, quantity: line.quantity + 1 } : line,
        )
      }
      return [
        ...current,
        {
          id,
          productId: product.id,
          name: product.name,
          unitPrice,
          quantity: 1,
          modifiers: labels.length > 0 ? labels : product.modifiers.slice(0, 1),
          image: product.image,
          variantId: selection?.variantId,
          optionChoiceIds: [...choiceIds],
        },
      ]
    })
  }, [])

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
    setLines(nextLines.map((line) => ({ ...line, modifiers: [...line.modifiers] })))
  }, [])

  return {
    lines,
    itemCount,
    totals,
    addProduct,
    addQuickServe,
    increaseQuantity,
    decreaseQuantity,
    removeLine,
    clearOrder,
    updateModifier,
    replaceLines,
  }
}
