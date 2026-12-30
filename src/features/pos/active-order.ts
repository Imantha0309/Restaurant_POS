import { defaultPendingStorage, type StorageLike } from './pending-checkout'
import type { OrderLine, OrderTypeKey, PaymentMethodKey } from './types'

/**
 * Persists the active POS cart so a refresh, crash, or restart does not drop an
 * unfinished ticket. A draft is cleared only when the cart is paid, held,
 * voided, cleared, or replaced.
 */

export const ACTIVE_ORDER_STORAGE_KEY = 'lankaserve.pos.active-order.v1'
export const ACTIVE_ORDER_VERSION = 1 as const

export interface ActiveOrderContext {
  terminalId: string
  cashierName: string
}

export interface ActiveOrderDraft {
  version: typeof ACTIVE_ORDER_VERSION
  terminalId: string
  cashierName: string
  orderType: OrderTypeKey
  paymentMethod: PaymentMethodKey
  lines: OrderLine[]
  sentLineIds: string[]
  updatedAt: string
}

const ORDER_TYPES: readonly OrderTypeKey[] = ['dine-in', 'takeaway', 'delivery', 'express-bar']
const PAYMENT_METHODS: readonly PaymentMethodKey[] = ['cash', 'lanka-qr', 'card']

function isOrderType(value: unknown): value is OrderTypeKey {
  return typeof value === 'string' && ORDER_TYPES.includes(value as OrderTypeKey)
}

function isPaymentMethod(value: unknown): value is PaymentMethodKey {
  return typeof value === 'string' && PAYMENT_METHODS.includes(value as PaymentMethodKey)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function cleanImage(value: unknown): string {
  // Photo data URLs would exhaust localStorage quota and lose the draft.
  return typeof value === 'string' && !value.startsWith('data:') ? value : ''
}

function parseOrderLine(value: unknown): OrderLine | null {
  if (!value || typeof value !== 'object') return null
  const line = value as Record<string, unknown>
  if (
    typeof line.id !== 'string' ||
    line.id.length === 0 ||
    typeof line.productId !== 'string' ||
    line.productId.length === 0 ||
    typeof line.name !== 'string' ||
    line.name.length === 0 ||
    !isFiniteNumber(line.unitPrice) ||
    line.unitPrice < 0 ||
    !isFiniteNumber(line.quantity) ||
    !Number.isInteger(line.quantity) ||
    line.quantity < 1 ||
    typeof line.image !== 'string' ||
    !Array.isArray(line.modifiers) ||
    !line.modifiers.every((modifier) => typeof modifier === 'string')
  ) {
    return null
  }

  let variantId: number | undefined
  if (line.variantId !== undefined) {
    if (!isFiniteNumber(line.variantId)) return null
    variantId = line.variantId
  }

  let optionChoiceIds: number[] | undefined
  if (line.optionChoiceIds !== undefined) {
    if (
      !Array.isArray(line.optionChoiceIds) ||
      !line.optionChoiceIds.every(
        (choiceId) => isFiniteNumber(choiceId) && Number.isInteger(choiceId),
      )
    ) {
      return null
    }
    optionChoiceIds = [...line.optionChoiceIds]
  }

  return {
    id: line.id,
    productId: line.productId,
    name: line.name,
    unitPrice: line.unitPrice,
    quantity: line.quantity,
    modifiers: [...line.modifiers],
    image: cleanImage(line.image),
    ...(variantId !== undefined ? { variantId } : {}),
    ...(optionChoiceIds !== undefined ? { optionChoiceIds } : {}),
  }
}

function parseActiveOrder(value: unknown): ActiveOrderDraft | null {
  if (!value || typeof value !== 'object') return null
  const entry = value as Record<string, unknown>
  if (
    entry.version !== ACTIVE_ORDER_VERSION ||
    typeof entry.terminalId !== 'string' ||
    typeof entry.cashierName !== 'string' ||
    !isOrderType(entry.orderType) ||
    !isPaymentMethod(entry.paymentMethod) ||
    typeof entry.updatedAt !== 'string' ||
    entry.updatedAt.length === 0 ||
    !Array.isArray(entry.lines) ||
    entry.lines.length === 0 ||
    !Array.isArray(entry.sentLineIds) ||
    !entry.sentLineIds.every((id) => typeof id === 'string')
  ) {
    return null
  }

  const lines: OrderLine[] = []
  for (const rawLine of entry.lines) {
    const line = parseOrderLine(rawLine)
    if (!line) return null
    lines.push(line)
  }

  const lineIds = new Set(lines.map((line) => line.id))
  const sentLineIds = [
    ...new Set(entry.sentLineIds.filter((id): id is string => lineIds.has(id))),
  ]

  return {
    version: ACTIVE_ORDER_VERSION,
    terminalId: entry.terminalId,
    cashierName: entry.cashierName,
    orderType: entry.orderType,
    paymentMethod: entry.paymentMethod,
    lines,
    sentLineIds,
    updatedAt: entry.updatedAt,
  }
}

export function readActiveOrder(
  storage: StorageLike | null = defaultPendingStorage(),
): ActiveOrderDraft | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(ACTIVE_ORDER_STORAGE_KEY)
    if (!raw) return null
    return parseActiveOrder(JSON.parse(raw) as unknown)
  } catch {
    return null
  }
}

export function writeActiveOrder(
  value: ActiveOrderDraft | null,
  storage: StorageLike | null = defaultPendingStorage(),
): void {
  if (!storage) return
  try {
    if (value === null || value.lines.length === 0) {
      storage.removeItem(ACTIVE_ORDER_STORAGE_KEY)
      return
    }
    const sanitized: ActiveOrderDraft = {
      ...value,
      lines: value.lines.map((line) => ({ ...line, image: cleanImage(line.image) })),
    }
    storage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify(sanitized))
  } catch {
    // A full or unavailable localStorage must never break the active order.
  }
}

export function activeOrderMatches(draft: ActiveOrderDraft, context: ActiveOrderContext): boolean {
  return (
    draft.terminalId.trim().toLowerCase() === context.terminalId.trim().toLowerCase() &&
    draft.cashierName.trim().toLowerCase() === context.cashierName.trim().toLowerCase()
  )
}

export function readActiveOrderFor(
  context: ActiveOrderContext,
  storage: StorageLike | null = defaultPendingStorage(),
): ActiveOrderDraft | null {
  const draft = readActiveOrder(storage)
  return draft && activeOrderMatches(draft, context) ? draft : null
}

export function clearActiveOrderFor(
  context: ActiveOrderContext,
  storage: StorageLike | null = defaultPendingStorage(),
): void {
  const draft = readActiveOrder(storage)
  if (draft && !activeOrderMatches(draft, context)) return
  writeActiveOrder(null, storage)
}
