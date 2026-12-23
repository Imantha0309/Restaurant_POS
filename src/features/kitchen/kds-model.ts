import type { KitchenLineRecord, KitchenTicketRecord } from '../../types/electron-api'
import { parseDbTime } from '../tables/utils'

export type KdsColumn = 'new' | 'preparing' | 'ready'
export type KdsSeverity = 'ok' | 'warning' | 'late'

export interface KdsTicketView {
  ticket: KitchenTicketRecord
  column: KdsColumn
  elapsedMinutes: number
  severity: KdsSeverity
  activeLines: KitchenLineRecord[]
  cancelledLines: KitchenLineRecord[]
  /** Earliest send time, or the order time when nothing was sent yet. */
  startedAt: number
}

const COLUMNS: KdsColumn[] = ['new', 'preparing', 'ready']

/** Which column a ticket belongs in, from the state of its active lines. */
export function columnFor(lines: KitchenLineRecord[]): KdsColumn {
  const active = lines.filter((line) => line.status !== 'cancelled')
  if (active.length === 0) return 'new'
  if (active.some((line) => line.status === 'preparing')) return 'preparing'
  if (active.every((line) => line.status === 'ready')) return 'ready'
  if (active.every((line) => line.status === 'sent')) return 'new'
  // Mixed sent and ready with nothing preparing: work has started.
  return 'preparing'
}

export function severityFor(minutes: number, warnMinutes: number, lateMinutes: number): KdsSeverity {
  if (minutes >= lateMinutes) return 'late'
  if (minutes >= warnMinutes) return 'warning'
  return 'ok'
}

export function elapsedMinutesFor(startedAt: number, now: number): number {
  if (!Number.isFinite(startedAt) || startedAt <= 0) return 0
  return Math.max(0, Math.floor((now - startedAt) / 60_000))
}

function startedAtFor(ticket: KitchenTicketRecord): number {
  const sentTimes = ticket.lines
    .filter((line) => line.status !== 'cancelled')
    .map((line) => (line.sentAt ? parseDbTime(line.sentAt).getTime() : Number.NaN))
    .filter((time) => Number.isFinite(time))
  if (sentTimes.length > 0) return Math.min(...sentTimes)
  return parseDbTime(ticket.createdAt).getTime()
}

export function toTicketView(
  ticket: KitchenTicketRecord,
  options: { warnMinutes: number; lateMinutes: number },
  now: number,
): KdsTicketView {
  const startedAt = startedAtFor(ticket)
  const elapsedMinutes = elapsedMinutesFor(startedAt, now)
  return {
    ticket,
    column: columnFor(ticket.lines),
    elapsedMinutes,
    severity: severityFor(elapsedMinutes, options.warnMinutes, options.lateMinutes),
    activeLines: ticket.lines.filter((line) => line.status !== 'cancelled'),
    cancelledLines: ticket.lines.filter((line) => line.status === 'cancelled'),
    startedAt,
  }
}

/** Board columns, oldest ticket first in each column. */
export function buildKitchenBoard(
  tickets: KitchenTicketRecord[],
  options: { warnMinutes: number; lateMinutes: number },
  now: number,
): Record<KdsColumn, KdsTicketView[]> {
  const board: Record<KdsColumn, KdsTicketView[]> = { new: [], preparing: [], ready: [] }
  for (const view of tickets.map((ticket) => toTicketView(ticket, options, now))) {
    board[view.column].push(view)
  }
  for (const column of COLUMNS) {
    board[column].sort((a, b) => a.startedAt - b.startedAt || a.ticket.orderId - b.ticket.orderId)
  }
  return board
}

/** Ids of tickets that were not on the board before (for the new-ticket alert). */
export function newTicketIds(
  previous: ReadonlySet<number>,
  tickets: KitchenTicketRecord[],
): number[] {
  return tickets.map((ticket) => ticket.orderId).filter((id) => !previous.has(id))
}

/** Stations present on the board, alphabetically. */
export function stationsOnBoard(tickets: KitchenTicketRecord[]): string[] {
  const stations = new Set<string>()
  for (const ticket of tickets) {
    for (const line of ticket.lines) {
      if (line.status !== 'cancelled') stations.add(line.station)
    }
  }
  return Array.from(stations).sort()
}

/** Keeps only one station's lines; a ticket with no lines there drops off. */
export function filterTicketByStation(
  ticket: KitchenTicketRecord,
  station: string | null,
): KitchenTicketRecord | null {
  if (!station) return ticket
  const lines = ticket.lines.filter((line) => line.station === station)
  if (lines.length === 0) return null
  return { ...ticket, lines }
}

export interface KdsFilters {
  station: string | null
  orderType: string | null
}

/** Applies the station and order-type filters. */
export function filterTickets(
  tickets: KitchenTicketRecord[],
  filters: KdsFilters,
): KitchenTicketRecord[] {
  const result: KitchenTicketRecord[] = []
  for (const ticket of tickets) {
    if (filters.orderType && ticket.orderType !== filters.orderType) continue
    const filtered = filterTicketByStation(ticket, filters.station)
    if (filtered) result.push(filtered)
  }
  return result
}

/** Average minutes the tickets in a column have been waiting. */
export function averageWaitMinutes(views: KdsTicketView[]): number {
  if (views.length === 0) return 0
  return Math.round(views.reduce((sum, view) => sum + view.elapsedMinutes, 0) / views.length)
}

/** Minutes since the first line became ready, for the Ready column. */
export function readyMinutesAgo(view: KdsTicketView, now: number): number | null {
  const readyTimes = view.ticket.lines
    .filter((line) => line.status === 'ready' && line.readyAt)
    .map((line) => parseDbTime(line.readyAt as string).getTime())
    .filter((time) => Number.isFinite(time))
  if (readyTimes.length === 0) return null
  return Math.max(0, Math.floor((now - Math.min(...readyTimes)) / 60_000))
}
