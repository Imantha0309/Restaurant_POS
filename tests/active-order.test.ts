import { describe, expect, it } from 'vitest'

import {
  ACTIVE_ORDER_STORAGE_KEY,
  ACTIVE_ORDER_VERSION,
  activeOrderMatches,
  clearActiveOrderFor,
  readActiveOrder,
  readActiveOrderFor,
  writeActiveOrder,
  type ActiveOrderDraft,
} from '../src/features/pos/active-order'
import type { StorageLike } from '../src/features/pos/pending-checkout'

function memoryStorage(): StorageLike & { values: Map<string, string> } {
  const values = new Map<string, string>()
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value)
    },
    removeItem: (key) => {
      values.delete(key)
    },
  }
}

const draft: ActiveOrderDraft = {
  version: ACTIVE_ORDER_VERSION,
  terminalId: 'TERM-01',
  cashierName: 'owner',
  orderType: 'takeaway',
  paymentMethod: 'card',
  lines: [
    {
      id: 'p1:base::standard',
      productId: 'p1',
      name: 'Kottu',
      unitPrice: 750,
      quantity: 2,
      modifiers: ['Spicy'],
      image: 'https://example.test/kottu.jpg',
      optionChoiceIds: [3, 7],
    },
    {
      id: 'p2:4:3:bold',
      productId: 'p2',
      name: 'Rice',
      unitPrice: 500,
      quantity: 1,
      modifiers: [],
      image: '',
      variantId: 4,
    },
  ],
  sentLineIds: ['p1:base::standard', 'missing-line'],
  updatedAt: '2026-12-30T08:00:00.000Z',
}

describe('active POS order persistence', () => {
  it('round-trips the draft, strips sent ids that no longer map to a line', () => {
    const storage = memoryStorage()
    expect(readActiveOrder(storage)).toBeNull()

    writeActiveOrder(draft, storage)
    const restored = readActiveOrder(storage)
    expect(restored).toEqual({
      ...draft,
      sentLineIds: ['p1:base::standard'],
    })
    // Restored lines are independent copies of what was passed in.
    expect(restored?.lines[0].modifiers).not.toBe(draft.lines[0].modifiers)
    expect(restored?.lines[0].optionChoiceIds).not.toBe(draft.lines[0].optionChoiceIds)
  })

  it('strips embedded photo data before writing the draft', () => {
    const storage = memoryStorage()
    writeActiveOrder(
      {
        ...draft,
        lines: [{ ...draft.lines[0], image: 'data:image/jpeg;base64,AAAA' }, draft.lines[1]],
      },
      storage,
    )
    const raw = storage.getItem(ACTIVE_ORDER_STORAGE_KEY)
    expect(raw).not.toContain('data:image')
    expect(readActiveOrder(storage)?.lines[0].image).toBe('')
    expect(readActiveOrder(storage)?.lines[1].image).toBe('')
  })

  it('clears the stored draft when written empty or null', () => {
    const storage = memoryStorage()
    writeActiveOrder(draft, storage)
    writeActiveOrder({ ...draft, lines: [] }, storage)
    expect(readActiveOrder(storage)).toBeNull()
    expect(storage.values.has(ACTIVE_ORDER_STORAGE_KEY)).toBe(false)

    writeActiveOrder(draft, storage)
    writeActiveOrder(null, storage)
    expect(readActiveOrder(storage)).toBeNull()
    expect(storage.values.has(ACTIVE_ORDER_STORAGE_KEY)).toBe(false)
  })

  it('ignores corrupt, wrong-version, and incomplete saved data', () => {
    const storage = memoryStorage()
    storage.setItem(ACTIVE_ORDER_STORAGE_KEY, '{not json')
    expect(readActiveOrder(storage)).toBeNull()

    storage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify({ ...draft, version: 2 }))
    expect(readActiveOrder(storage)).toBeNull()

    storage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify({ ...draft, orderType: 'teleport' }))
    expect(readActiveOrder(storage)).toBeNull()

    storage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify({ ...draft, paymentMethod: 'barter' }))
    expect(readActiveOrder(storage)).toBeNull()

    storage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify({ ...draft, lines: [] }))
    expect(readActiveOrder(storage)).toBeNull()

    storage.setItem(ACTIVE_ORDER_STORAGE_KEY, JSON.stringify({ ...draft, sentLineIds: [5] }))
    expect(readActiveOrder(storage)).toBeNull()

    storage.setItem(
      ACTIVE_ORDER_STORAGE_KEY,
      JSON.stringify({
        ...draft,
        lines: [{ ...draft.lines[0], quantity: 0 }],
      }),
    )
    expect(readActiveOrder(storage)).toBeNull()

    storage.setItem(
      ACTIVE_ORDER_STORAGE_KEY,
      JSON.stringify({
        ...draft,
        lines: [{ ...draft.lines[0], unitPrice: -1 }],
      }),
    )
    expect(readActiveOrder(storage)).toBeNull()

    storage.setItem(
      ACTIVE_ORDER_STORAGE_KEY,
      JSON.stringify({
        ...draft,
        lines: [{ ...draft.lines[0], optionChoiceIds: ['x'] }],
      }),
    )
    expect(readActiveOrder(storage)).toBeNull()
  })

  it('only restores for the matching terminal and cashier', () => {
    const storage = memoryStorage()
    writeActiveOrder(draft, storage)

    const context = { terminalId: 'TERM-01', cashierName: 'owner' }
    expect(activeOrderMatches(draft, context)).toBe(true)
    expect(readActiveOrderFor(context, storage)).not.toBeNull()
    expect(readActiveOrderFor({ ...context, cashierName: 'kasun' }, storage)).toBeNull()
    expect(readActiveOrderFor({ ...context, terminalId: 'TERM-02' }, storage)).toBeNull()
    expect(activeOrderMatches(draft, { terminalId: ' term-01 ', cashierName: 'OWNER' })).toBe(true)
  })

  it('only clears the draft for the matching context', () => {
    const storage = memoryStorage()
    writeActiveOrder(draft, storage)

    clearActiveOrderFor({ terminalId: 'TERM-02', cashierName: 'owner' }, storage)
    expect(readActiveOrder(storage)).not.toBeNull()

    clearActiveOrderFor({ terminalId: 'TERM-01', cashierName: 'kasun' }, storage)
    expect(readActiveOrder(storage)).not.toBeNull()

    clearActiveOrderFor({ terminalId: 'TERM-01', cashierName: 'owner' }, storage)
    expect(readActiveOrder(storage)).toBeNull()
  })

  it('never throws when storage is unavailable', () => {
    const storage: StorageLike = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readActiveOrder(storage)).toBeNull()
    expect(readActiveOrderFor({ terminalId: 'TERM-01', cashierName: 'owner' }, storage)).toBeNull()
    expect(() => writeActiveOrder(draft, storage)).not.toThrow()
    expect(() => writeActiveOrder(null, storage)).not.toThrow()
    expect(() => clearActiveOrderFor({ terminalId: 'TERM-01', cashierName: 'owner' }, storage)).not.toThrow()
    expect(readActiveOrder(null)).toBeNull()
    expect(() => writeActiveOrder(draft, null)).not.toThrow()
  })
})
