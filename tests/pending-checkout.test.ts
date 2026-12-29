import { describe, expect, it } from 'vitest'

import {
  newSaleIdempotencyKey,
  readPendingCheckout,
  writePendingCheckout,
  type PendingCheckout,
  type StorageLike,
} from '../src/features/pos/pending-checkout'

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

const entry: PendingCheckout = {
  idempotencyKey: 'sale-key-1',
  signature: 'cart-signature-1',
  createdAt: '2026-12-29T12:00:00.000Z',
  payload: {
    idempotencyKey: 'sale-key-1',
    orderType: 'takeaway',
    paymentMethod: 'cash',
    total: 100,
    tenderedAmount: 100,
    paymentReference: undefined,
    terminalId: 'TERM-01',
    lines: [
      {
        productId: null,
        name: 'Rice',
        unitPrice: 100,
        quantity: 1,
        modifiers: [],
        variantId: null,
        optionChoiceIds: [],
      },
    ],
  },
}

describe('pending POS checkout persistence', () => {
  it('round-trips the exact key and payload, then clears on success', () => {
    const storage = memoryStorage()
    expect(readPendingCheckout(storage)).toBeNull()

    writePendingCheckout(entry, storage)
    expect(readPendingCheckout(storage)).toEqual(entry)

    writePendingCheckout(null, storage)
    expect(readPendingCheckout(storage)).toBeNull()
  })

  it('ignores corrupt or incomplete saved data', () => {
    const storage = memoryStorage()
    storage.setItem('lankaserve.pos.pending-checkout', '{not json')
    expect(readPendingCheckout(storage)).toBeNull()

    storage.setItem('lankaserve.pos.pending-checkout', JSON.stringify({ idempotencyKey: 'x' }))
    expect(readPendingCheckout(storage)).toBeNull()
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
    expect(readPendingCheckout(storage)).toBeNull()
    expect(() => writePendingCheckout(entry, storage)).not.toThrow()
    expect(() => writePendingCheckout(null, storage)).not.toThrow()
  })

  it('generates a unique non-empty idempotency key', () => {
    const first = newSaleIdempotencyKey()
    const second = newSaleIdempotencyKey()
    expect(first.length).toBeGreaterThan(0)
    expect(first).not.toEqual(second)
  })
})
