/**
 * Tracks the last POS checkout submission until the main process confirms it.
 * Persisting the intent lets a fresh POS session replay the same idempotency
 * key after a crash or lost IPC response instead of creating a second sale.
 */

export interface PendingSaleLine {
  productId: string | null
  name: string
  unitPrice: number
  quantity: number
  modifiers: string[]
  variantId?: number | null
  optionChoiceIds?: number[]
}

export interface PendingSalePayload {
  idempotencyKey: string
  orderType: string
  paymentMethod: string
  total: number
  tenderedAmount: number
  paymentReference?: string
  terminalId: string
  lines: PendingSaleLine[]
}

export interface PendingCheckout {
  idempotencyKey: string
  signature: string
  createdAt: string
  payload: PendingSalePayload
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const STORAGE_KEY = 'lankaserve.pos.pending-checkout'

export function defaultPendingStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

function isPendingSaleLine(value: unknown): value is PendingSaleLine {
  if (!value || typeof value !== 'object') return false
  const line = value as Record<string, unknown>
  return (
    (line.productId === null || typeof line.productId === 'string') &&
    typeof line.name === 'string' &&
    typeof line.unitPrice === 'number' &&
    typeof line.quantity === 'number' &&
    Array.isArray(line.modifiers) &&
    line.modifiers.every((item) => typeof item === 'string')
  )
}

function isPendingCheckout(value: unknown): value is PendingCheckout {
  if (!value || typeof value !== 'object') return false
  const entry = value as Record<string, unknown>
  const payload = entry.payload as Record<string, unknown> | undefined
  return (
    typeof entry.idempotencyKey === 'string' &&
    entry.idempotencyKey.length > 0 &&
    typeof entry.signature === 'string' &&
    typeof entry.createdAt === 'string' &&
    Boolean(payload) &&
    payload!.idempotencyKey === entry.idempotencyKey &&
    typeof payload!.orderType === 'string' &&
    typeof payload!.paymentMethod === 'string' &&
    typeof payload!.total === 'number' &&
    typeof payload!.tenderedAmount === 'number' &&
    typeof payload!.terminalId === 'string' &&
    Array.isArray(payload!.lines) &&
    payload!.lines.length > 0 &&
    payload!.lines.every(isPendingSaleLine)
  )
}

export function readPendingCheckout(
  storage: StorageLike | null = defaultPendingStorage(),
): PendingCheckout | null {
  if (!storage) return null
  try {
    const raw = storage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed: unknown = JSON.parse(raw)
    return isPendingCheckout(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function writePendingCheckout(
  value: PendingCheckout | null,
  storage: StorageLike | null = defaultPendingStorage(),
): void {
  if (!storage) return
  try {
    if (value === null) storage.removeItem(STORAGE_KEY)
    else storage.setItem(STORAGE_KEY, JSON.stringify(value))
  } catch {
    // A full or unavailable localStorage must never break a completed sale.
  }
}

/** One key per logical checkout submission, reused across retries of that attempt. */
export function newSaleIdempotencyKey(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const bytes = new Uint8Array(16)
      crypto.getRandomValues(bytes)
      return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
    }
  } catch {
    // fall through to the non-crypto fallback
  }
  return `pos-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`
}
