import { describe, expect, it } from 'vitest'

import {
  averageWaitMinutes,
  buildKitchenBoard,
  columnFor,
  elapsedMinutesFor,
  filterTicketByStation,
  filterTickets,
  newTicketIds,
  readyMinutesAgo,
  severityFor,
  stationsOnBoard,
} from '../src/features/kitchen/kds-model'
import type { KitchenLineRecord, KitchenTicketRecord } from '../src/types/electron-api'

function line(overrides: Partial<KitchenLineRecord> = {}): KitchenLineRecord {
  return {
    id: 1,
    name: 'Kottu',
    quantity: 1,
    modifier: null,
    status: 'sent',
    sentAt: '2026-12-22 10:00:00',
    readyAt: null,
    cancelReason: null,
    station: 'kitchen',
    ...overrides,
  }
}

function ticket(overrides: Partial<KitchenTicketRecord> = {}): KitchenTicketRecord {
  return {
    orderId: 1,
    orderNo: 'BR1-000001',
    tableName: 'T-01',
    orderType: 'dine_in',
    note: null,
    createdAt: '2026-12-22 10:00:00',
    lines: [line()],
    ...overrides,
  }
}

describe('columnFor', () => {
  it('puts a freshly sent ticket in New', () => {
    expect(columnFor([line(), line({ id: 2 })])).toBe('new')
  })

  it('moves to Preparing as soon as one line starts', () => {
    expect(columnFor([line({ status: 'preparing' }), line({ id: 2 })])).toBe('preparing')
  })

  it('is Ready only when every active line is ready', () => {
    expect(columnFor([line({ status: 'ready' }), line({ id: 2, status: 'ready' })])).toBe('ready')
    expect(columnFor([line({ status: 'ready' }), line({ id: 2, status: 'sent' })])).toBe('preparing')
  })

  it('ignores cancelled lines', () => {
    expect(columnFor([line({ status: 'ready' }), line({ id: 2, status: 'cancelled' })])).toBe('ready')
    expect(columnFor([line({ status: 'cancelled' })])).toBe('new')
  })
})

describe('severityFor', () => {
  it('changes at the configured limits', () => {
    expect(severityFor(0, 10, 20)).toBe('ok')
    expect(severityFor(9, 10, 20)).toBe('ok')
    expect(severityFor(10, 10, 20)).toBe('warning')
    expect(severityFor(19, 10, 20)).toBe('warning')
    expect(severityFor(20, 10, 20)).toBe('late')
  })
})

describe('elapsedMinutesFor', () => {
  it('counts whole minutes and never goes negative', () => {
    const start = Date.parse('2026-12-22T10:00:00Z')
    expect(elapsedMinutesFor(start, start + 90_000)).toBe(1)
    expect(elapsedMinutesFor(start, start - 5_000)).toBe(0)
  })
})

describe('buildKitchenBoard', () => {
  it('groups by column and puts the oldest ticket first', () => {
    const board = buildKitchenBoard(
      [
        ticket({ orderId: 2, createdAt: '2026-12-22 10:05:00', lines: [line({ id: 5, sentAt: '2026-12-22 10:05:00' })] }),
        ticket({ orderId: 1, createdAt: '2026-12-22 10:00:00', lines: [line({ id: 4, sentAt: '2026-12-22 10:00:00' })] }),
        ticket({
          orderId: 3,
          createdAt: '2026-12-22 09:55:00',
          lines: [line({ id: 6, status: 'preparing', sentAt: '2026-12-22 09:55:00' })],
        }),
      ],
      { warnMinutes: 10, lateMinutes: 20 },
      Date.parse('2026-12-22T10:10:00Z'),
    )
    expect(board.new.map((view) => view.ticket.orderId)).toEqual([1, 2])
    expect(board.preparing.map((view) => view.ticket.orderId)).toEqual([3])
    expect(board.ready).toEqual([])
    expect(board.preparing[0].elapsedMinutes).toBe(15)
    expect(board.preparing[0].severity).toBe('warning')
  })
})

describe('newTicketIds', () => {
  it('returns only ids that were not seen before', () => {
    expect(newTicketIds(new Set([1, 2]), [ticket({ orderId: 2 }), ticket({ orderId: 3 })])).toEqual([3])
    expect(newTicketIds(new Set(), [])).toEqual([])
  })
})

describe('board filters and timers', () => {
  it('filters by order type and station', () => {
    const dineIn = ticket({ orderId: 1, orderType: 'dine_in', lines: [line({ id: 1, station: 'kitchen' })] })
    const takeaway = ticket({ orderId: 2, orderType: 'takeaway', lines: [line({ id: 2, station: 'bar' })] })
    expect(filterTickets([dineIn, takeaway], { station: null, orderType: null })).toHaveLength(2)
    expect(
      filterTickets([dineIn, takeaway], { station: 'bar', orderType: null }).map((t) => t.orderId),
    ).toEqual([2])
    expect(
      filterTickets([dineIn, takeaway], { station: null, orderType: 'dine_in' }).map((t) => t.orderId),
    ).toEqual([1])
    expect(filterTickets([dineIn], { station: 'bakery', orderType: null })).toEqual([])
  })

  it('averages the wait in a column', () => {
    const now = Date.parse('2026-12-22T10:10:00Z')
    const board = buildKitchenBoard(
      [
        ticket({ orderId: 1, lines: [line({ sentAt: '2026-12-22 10:00:00' })] }),
        ticket({ orderId: 2, lines: [line({ id: 2, sentAt: '2026-12-22 10:06:00' })] }),
      ],
      { warnMinutes: 5, lateMinutes: 15 },
      now,
    )
    expect(averageWaitMinutes(board.new)).toBe(7)
    expect(averageWaitMinutes([])).toBe(0)
  })

  it('reports how long a ticket has been ready', () => {
    const now = Date.parse('2026-12-22T10:10:00Z')
    const board = buildKitchenBoard(
      [ticket({ lines: [line({ status: 'ready', readyAt: '2026-12-22 10:04:00' })] })],
      { warnMinutes: 5, lateMinutes: 15 },
      now,
    )
    expect(readyMinutesAgo(board.ready[0], now)).toBe(6)
    expect(readyMinutesAgo(board.ready[0], Date.parse('2026-12-22T10:30:00Z'))).toBe(26)
  })
})

describe('station filtering', () => {
  const mixed = ticket({
    lines: [
      line({ id: 1, station: 'kitchen' }),
      line({ id: 2, station: 'bar' }),
      line({ id: 3, station: 'bar', status: 'cancelled' }),
    ],
  })

  it('lists the stations in use, ignoring cancelled lines', () => {
    expect(stationsOnBoard([mixed])).toEqual(['bar', 'kitchen'])
  })

  it('keeps only the chosen station and drops empty tickets', () => {
    expect(filterTicketByStation(mixed, null)).toBe(mixed)
    expect(filterTicketByStation(mixed, 'bar')?.lines.map((item) => item.id)).toEqual([2, 3])
    expect(filterTicketByStation(mixed, 'bakery')).toBeNull()
  })
})
