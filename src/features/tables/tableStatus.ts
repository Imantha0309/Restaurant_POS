import { parseDbTime } from './utils'

export type FloorStatusKey =
  | 'empty'
  | 'reserved'
  | 'taking_order'
  | 'waiting_kitchen'
  | 'preparing'
  | 'ready'
  | 'dining'
  | 'bill_requested'
  | 'cleaning'

export interface FloorStatusMeta {
  key: FloorStatusKey
  label: string
  tone: string
}

export const FLOOR_STATUS_META: Record<FloorStatusKey, FloorStatusMeta> = {
  empty: { key: 'empty', label: 'Empty', tone: 'green' },
  reserved: { key: 'reserved', label: 'Reserved', tone: 'grey' },
  taking_order: { key: 'taking_order', label: 'Taking order', tone: 'blue' },
  waiting_kitchen: { key: 'waiting_kitchen', label: 'Waiting for kitchen', tone: 'orange' },
  preparing: { key: 'preparing', label: 'Preparing', tone: 'deep-orange' },
  ready: { key: 'ready', label: 'Ready to serve', tone: 'yellow' },
  dining: { key: 'dining', label: 'Dining', tone: 'purple' },
  bill_requested: { key: 'bill_requested', label: 'Bill requested', tone: 'pink' },
  cleaning: { key: 'cleaning', label: 'Cleaning', tone: 'teal' },
}

export interface FloorStatus {
  key: FloorStatusKey
  /** Saved timestamp the status started at, so it survives a restart. */
  since: string | null
}

interface LineState {
  kitchenStatus?: string
  sentAt?: string | null
  readyAt?: string | null
  servedAt?: string | null
}

interface OrderState {
  status: string
  paymentStatus: string
  createdAt: string
  billPrintedAt: string | null
  billRequestedAt?: string | null
  completedAt: string | null
  lines: LineState[]
}

export interface DeriveFloorStatusInput {
  tableStatus: string
  guests: number
  occupancyStartedAt: string | null
  order: OrderState | null
}

function earliest(values: Array<string | null | undefined>): string | null {
  const times = values
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
    .map((value) => ({ value, time: parseDbTime(value).getTime() }))
    .filter((item) => Number.isFinite(item.time))
    .sort((a, b) => a.time - b.time)
  return times[0]?.value ?? null
}

function latest(values: Array<string | null | undefined>): string | null {
  const times = values
    .filter((value): value is string => typeof value === 'string' && value.length > 0)
    .map((value) => ({ value, time: parseDbTime(value).getTime() }))
    .filter((item) => Number.isFinite(item.time))
    .sort((a, b) => b.time - a.time)
  return times[0]?.value ?? null
}

/**
 * The nine floor statuses, derived from persisted table and order state.
 * Every timestamp comes from the database, so "minutes in status" survives a
 * restart. Color is never the only signal: the label is always shown too.
 */
export function deriveFloorStatus(input: DeriveFloorStatusInput): FloorStatus {
  const { tableStatus, occupancyStartedAt, order } = input

  if (tableStatus === 'cleaning') {
    return { key: 'cleaning', since: order?.completedAt ?? null }
  }

  if (order) {
    if (order.billRequestedAt || order.billPrintedAt) {
      return { key: 'bill_requested', since: order.billRequestedAt ?? order.billPrintedAt }
    }
    const active = order.lines.filter((line) => line.kitchenStatus !== 'cancelled')
    if (active.length > 0) {
      if (active.every((line) => line.kitchenStatus === 'served')) {
        return { key: 'dining', since: latest(active.map((line) => line.servedAt)) }
      }
      if (active.some((line) => line.kitchenStatus === 'ready')) {
        return { key: 'ready', since: earliest(active.map((line) => line.readyAt)) }
      }
      if (active.some((line) => line.kitchenStatus === 'preparing')) {
        return { key: 'preparing', since: earliest(active.map((line) => line.sentAt)) }
      }
      if (active.some((line) => line.kitchenStatus === 'sent')) {
        return { key: 'waiting_kitchen', since: earliest(active.map((line) => line.sentAt)) }
      }
    }
    return { key: 'taking_order', since: order.createdAt }
  }

  if (tableStatus === 'reserved') return { key: 'reserved', since: null }
  if (tableStatus === 'occupied') return { key: 'taking_order', since: occupancyStartedAt }
  return { key: 'empty', since: null }
}

/** Whole minutes since a saved timestamp, or null when there is none. */
export function minutesSince(value: string | null, now: number = Date.now()): number | null {
  if (!value) return null
  const time = parseDbTime(value).getTime()
  if (!Number.isFinite(time)) return null
  return Math.max(0, Math.floor((now - time) / 60_000))
}
