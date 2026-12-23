import { describe, expect, it } from 'vitest'

import { deriveFloorStatus, minutesSince } from '../src/features/tables/tableStatus'

function line(overrides: Record<string, unknown> = {}) {
  return {
    kitchenStatus: 'new',
    sentAt: null,
    readyAt: null,
    servedAt: null,
    ...overrides,
  }
}

function order(overrides: Record<string, unknown> = {}) {
  return {
    status: 'new',
    paymentStatus: 'unpaid',
    createdAt: '2026-12-23 10:00:00',
    billPrintedAt: null,
    billRequestedAt: null,
    completedAt: null,
    lines: [],
    ...overrides,
  }
}

const base = { tableStatus: 'available', guests: 0, occupancyStartedAt: null, order: null }

describe('deriveFloorStatus', () => {
  it('is Empty when nobody is there', () => {
    expect(deriveFloorStatus(base)).toEqual({ key: 'empty', since: null })
  })

  it('is Reserved while the table is held', () => {
    expect(deriveFloorStatus({ ...base, tableStatus: 'reserved' })).toEqual({
      key: 'reserved',
      since: null,
    })
  })

  it('is Taking order after guests are seated, even without an order', () => {
    expect(
      deriveFloorStatus({
        ...base,
        tableStatus: 'occupied',
        guests: 4,
        occupancyStartedAt: '2026-12-23 10:02:00',
      }),
    ).toEqual({ key: 'taking_order', since: '2026-12-23 10:02:00' })
  })

  it('is Taking order while nothing is sent', () => {
    expect(
      deriveFloorStatus({
        ...base,
        tableStatus: 'occupied',
        order: order({ lines: [line(), line()] }),
      }).key,
    ).toBe('taking_order')
  })

  it('leaves Taking order once something is sent', () => {
    expect(
      deriveFloorStatus({
        ...base,
        tableStatus: 'occupied',
        order: order({ lines: [line(), line({ kitchenStatus: 'sent' })] }),
      }).key,
    ).toBe('waiting_kitchen')
  })

  it('is Waiting for kitchen once items are sent', () => {
    expect(
      deriveFloorStatus({
        ...base,
        tableStatus: 'occupied',
        order: order({ lines: [line({ kitchenStatus: 'sent', sentAt: '2026-12-23 10:05:00' })] }),
      }),
    ).toEqual({ key: 'waiting_kitchen', since: '2026-12-23 10:05:00' })
  })

  it('is Preparing when the kitchen started', () => {
    expect(
      deriveFloorStatus({
        ...base,
        tableStatus: 'occupied',
        order: order({ lines: [line({ kitchenStatus: 'preparing', sentAt: '2026-12-23 10:05:00' })] }),
      }).key,
    ).toBe('preparing')
  })

  it('is Ready to serve when any item is ready, even with others preparing', () => {
    expect(
      deriveFloorStatus({
        ...base,
        tableStatus: 'occupied',
        order: order({
          lines: [
            line({ kitchenStatus: 'ready', readyAt: '2026-12-23 10:12:00' }),
            line({ kitchenStatus: 'preparing', sentAt: '2026-12-23 10:06:00' }),
          ],
        }),
      }),
    ).toEqual({ key: 'ready', since: '2026-12-23 10:12:00' })
  })

  it('is Dining once every active item is served', () => {
    expect(
      deriveFloorStatus({
        ...base,
        tableStatus: 'occupied',
        order: order({
          lines: [
            line({ kitchenStatus: 'served', servedAt: '2026-12-23 10:20:00' }),
            line({ kitchenStatus: 'served', servedAt: '2026-12-23 10:22:00' }),
            line({ kitchenStatus: 'cancelled' }),
          ],
        }),
      }),
    ).toEqual({ key: 'dining', since: '2026-12-23 10:22:00' })
  })

  it('is Bill requested from the waiter action, not only a printed bill', () => {
    expect(
      deriveFloorStatus({
        ...base,
        tableStatus: 'occupied',
        order: order({ billRequestedAt: '2026-12-23 10:30:00' }),
      }),
    ).toEqual({ key: 'bill_requested', since: '2026-12-23 10:30:00' })
    expect(
      deriveFloorStatus({
        ...base,
        tableStatus: 'occupied',
        order: order({ billPrintedAt: '2026-12-23 10:31:00' }),
      }).key,
    ).toBe('bill_requested')
  })

  it('is Cleaning after payment', () => {
    expect(
      deriveFloorStatus({
        ...base,
        tableStatus: 'cleaning',
        order: order({ paymentStatus: 'paid', completedAt: '2026-12-23 10:40:00' }),
      }),
    ).toEqual({ key: 'cleaning', since: '2026-12-23 10:40:00' })
  })
})

describe('minutesSince', () => {
  it('reads saved timestamps as UTC', () => {
    const now = Date.parse('2026-12-23T10:30:00Z')
    expect(minutesSince('2026-12-23 10:00:00', now)).toBe(30)
    expect(minutesSince('2026-12-23T10:00:00Z', now)).toBe(30)
  })

  it('returns null without a timestamp', () => {
    expect(minutesSince(null)).toBeNull()
    expect(minutesSince('not a date')).toBeNull()
  })
})
