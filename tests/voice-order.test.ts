import { describe, expect, it } from 'vitest'

import {
  calculateVoiceSelectionPrice,
  parseVoiceOrder,
  resolveVoiceLine,
} from '../src/features/pos/voiceOrder'
import type { Product } from '../src/features/pos/types'

function makeProduct(overrides: Partial<Product> & Pick<Product, 'id' | 'name'>): Product {
  return {
    code: overrides.id.toUpperCase(),
    description: '',
    price: 500,
    image: '',
    categories: ['hot-dishes'],
    tags: [],
    modifiers: [],
    sizes: [],
    optionGroups: [],
    ...overrides,
  }
}

const menu: Product[] = [
  makeProduct({
    id: 'chicken-kottu',
    code: 'KT-200',
    name: 'Chicken Kottu Roti',
    price: 1650,
    modifiers: ['Extra cheese', 'Extra spicy'],
  }),
  makeProduct({
    id: 'seafood-kottu',
    code: 'KT-101',
    name: 'Seafood Cheese Kottu',
    price: 2450,
    modifiers: ['Extra cheese', 'Extra spicy'],
  }),
  makeProduct({
    id: 'chicken-curry',
    code: 'HD-010',
    name: 'Sri Lankan Chicken Curry',
    price: 1450,
    modifiers: ['Less chilli', 'Extra gravy'],
  }),
  makeProduct({
    id: 'rice-curry',
    code: 'HD-003',
    name: 'Sri Lankan Rice & Curry',
    price: 1250,
    modifiers: ['Extra papadum', 'More curry'],
  }),
  makeProduct({
    id: 'curd-treacle',
    code: 'DES-001',
    name: 'Curd & Kithul Treacle',
    price: 650,
    modifiers: ['Extra treacle'],
  }),
  makeProduct({
    id: 'lime-juice',
    code: 'BEV-003',
    name: 'Fresh Lime Juice',
    price: 300,
    modifiers: ['Less sugar', 'Salted'],
  }),
  makeProduct({
    id: 'milk-tea',
    code: 'BEV-001',
    name: 'Ceylon Milk Tea',
    price: 280,
    modifiers: ['Less sugar', 'Extra strong'],
  }),
  makeProduct({
    id: 'egg-hopper',
    code: 'HD-006',
    name: 'Egg Hopper',
    price: 320,
  }),
  makeProduct({
    id: 'string-hoppers',
    code: 'HD-004',
    name: 'String Hoppers (Idiyappam)',
    price: 650,
  }),
  makeProduct({
    id: 'sold-out',
    code: 'X-001',
    name: 'Sold Out Special',
    price: 900,
    isSoldOut: true,
  }),
  makeProduct({
    id: 'custom-kottu',
    code: 'KT-900',
    name: 'Custom Kottu',
    price: 1000,
    modifiers: ['Extra cheese'],
    sizes: [
      { id: 1, name: 'Regular', priceDelta: 0 },
      { id: 2, name: 'Large', priceDelta: 250 },
    ],
    optionGroups: [
      {
        id: 10,
        name: 'Protein',
        minSelect: 1,
        maxSelect: 1,
        choices: [
          { id: 101, name: 'Chicken', priceDelta: 100 },
          { id: 102, name: 'Prawn', priceDelta: 300 },
        ],
      },
      {
        id: 11,
        name: 'Spice',
        minSelect: 0,
        maxSelect: 1,
        choices: [
          { id: 111, name: 'Mild', priceDelta: 0 },
          { id: 112, name: 'Extra spicy', priceDelta: 50 },
        ],
      },
    ],
  }),
]

describe('voice order parsing', () => {
  it('returns no lines for empty or punctuation-only transcripts', () => {
    expect(parseVoiceOrder('', menu)).toEqual([])
    expect(parseVoiceOrder('   ', menu)).toEqual([])
    expect(parseVoiceOrder(', ; .', menu)).toEqual([])
  })

  it('reports noise as an unknown line instead of guessing', () => {
    const lines = parseVoiceOrder('um', menu)
    expect(lines).toHaveLength(1)
    expect(lines[0].status).toBe('unknown')
    expect(lines[0].productId).toBeUndefined()
  })

  it('parses digits, number words, x notation and trailing multipliers', () => {
    expect(parseVoiceOrder('3 lime juice', menu)[0]).toMatchObject({
      status: 'matched',
      productId: 'lime-juice',
      quantity: 3,
    })
    expect(parseVoiceOrder('three lime juice', menu)[0]).toMatchObject({
      productId: 'lime-juice',
      quantity: 3,
    })
    expect(parseVoiceOrder('lime juice x2', menu)[0]).toMatchObject({
      productId: 'lime-juice',
      quantity: 2,
    })
    expect(parseVoiceOrder('2x lime juice', menu)[0]).toMatchObject({
      productId: 'lime-juice',
      quantity: 2,
    })
    expect(parseVoiceOrder('x4 lime juice', menu)[0]).toMatchObject({
      productId: 'lime-juice',
      quantity: 4,
    })
  })

  it('clamps quantities to 1 through 50', () => {
    expect(parseVoiceOrder('0 lime juice', menu)[0].quantity).toBe(1)
    expect(parseVoiceOrder('99 lime juice', menu)[0].quantity).toBe(50)
  })

  it('splits on commas, semicolons, then, plus and item-level and', () => {
    const lines = parseVoiceOrder(
      'one lime juice then two egg hopper; three milk tea plus one chicken kottu roti and one curd and kithul treacle',
      menu,
    )
    expect(lines.map((line) => [line.productId, line.quantity, line.status])).toEqual([
      ['lime-juice', 1, 'matched'],
      ['egg-hopper', 2, 'matched'],
      ['milk-tea', 3, 'matched'],
      ['chicken-kottu', 1, 'matched'],
      ['curd-treacle', 1, 'matched'],
    ])
  })

  it('keeps ampersand and "and" product names intact', () => {
    const lines = parseVoiceOrder('one rice and curry, one curd and kithul treacle', menu)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({ status: 'matched', productId: 'rice-curry' })
    expect(lines[1]).toMatchObject({ status: 'matched', productId: 'curd-treacle' })
  })

  it('keeps modifiers attached instead of splitting "and extra ..." into a new line', () => {
    const lines = parseVoiceOrder(
      'two chicken kottu roti with extra cheese and extra spicy',
      menu,
    )
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({
      status: 'matched',
      productId: 'chicken-kottu',
      quantity: 2,
      modifiers: ['Extra cheese', 'Extra spicy'],
    })
  })

  it('matches partial names, fuzzy spellings and item codes', () => {
    expect(parseVoiceOrder('lime', menu)[0]).toMatchObject({
      status: 'matched',
      productId: 'lime-juice',
    })
    expect(parseVoiceOrder('chiken kottu', menu)[0]).toMatchObject({
      status: 'matched',
      productId: 'chicken-kottu',
    })
    expect(parseVoiceOrder('kt 101', menu)[0]).toMatchObject({
      status: 'matched',
      productId: 'seafood-kottu',
    })
    expect(parseVoiceOrder('KT101', menu)[0]).toMatchObject({
      status: 'matched',
      productId: 'seafood-kottu',
    })
  })

  it('returns candidates for ambiguous names rather than guessing', () => {
    const lines = parseVoiceOrder('chicken', menu)
    expect(lines).toHaveLength(1)
    expect(lines[0].status).toBe('ambiguous')
    expect(lines[0].candidates.map((candidate) => candidate.id).sort()).toEqual([
      'chicken-curry',
      'chicken-kottu',
    ])
  })

  it('resolves an ambiguous line only once a candidate is chosen', () => {
    const line = parseVoiceOrder('chicken', menu)[0]
    const candidate = line.candidates.find((entry) => entry.id === 'chicken-kottu')
    expect(candidate).toBeDefined()
    const resolved = resolveVoiceLine(line.source, line.quantity, menu, candidate)
    expect(resolved).toMatchObject({
      status: 'matched',
      productId: 'chicken-kottu',
    })
  })

  it('flags sold-out products as unavailable', () => {
    const lines = parseVoiceOrder('two sold out special', menu)
    expect(lines[0]).toMatchObject({
      status: 'unavailable',
      productId: 'sold-out',
      quantity: 2,
    })
  })

  it('requires sizes and required option groups before matching', () => {
    const missing = parseVoiceOrder('custom kottu', menu)[0]
    expect(missing.status).toBe('needs_options')
    expect(missing.productId).toBe('custom-kottu')
    expect(missing.note).toContain('size')
    expect(missing.note).toContain('Protein')

    const missingSize = parseVoiceOrder('custom kottu chicken', menu)[0]
    expect(missingSize.status).toBe('needs_options')
    expect(missingSize.note).toContain('size')

    const missingProtein = parseVoiceOrder('large custom kottu', menu)[0]
    expect(missingProtein.status).toBe('needs_options')
    expect(missingProtein.note).toContain('Protein')
  })

  it('extracts sizes, option choices, optional choices and modifiers', () => {
    const lines = parseVoiceOrder(
      'large custom kottu chicken extra spicy with extra cheese',
      menu,
    )
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({
      status: 'matched',
      productId: 'custom-kottu',
      selection: { variantId: 2, optionChoiceIds: [101, 112] },
      modifiers: ['Extra cheese'],
      unitPrice: 1400,
    })
  })

  it('computes selection prices from variant and choice deltas', () => {
    const product = menu.find((entry) => entry.id === 'custom-kottu') as Product
    expect(calculateVoiceSelectionPrice(product)).toBe(1000)
    expect(
      calculateVoiceSelectionPrice(product, {
        variantId: 2,
        optionChoiceIds: [102, 112],
      }),
    ).toBe(1600)
    expect(
      calculateVoiceSelectionPrice(product, {
        variantId: 1,
        optionChoiceIds: [101],
        modifiers: ['Extra cheese'],
      }),
    ).toBe(1100)
  })

  it('deduplicates identical product and selection lines', () => {
    const lines = parseVoiceOrder(
      'two large custom kottu chicken, large custom kottu chicken, one lime juice, lime juice',
      menu,
    )
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({
      productId: 'custom-kottu',
      status: 'matched',
      quantity: 3,
    })
    expect(lines[1]).toMatchObject({ productId: 'lime-juice', quantity: 2 })
  })

  it('does not merge the same dish with different modifiers or options', () => {
    const lines = parseVoiceOrder(
      'chicken kottu roti, chicken kottu roti with extra cheese, large custom kottu chicken, regular custom kottu chicken',
      menu,
    )
    expect(lines).toHaveLength(4)
    expect(lines.every((line) => line.quantity === 1)).toBe(true)
  })

  it('caps the draft at 25 lines', () => {
    const transcript = Array.from({ length: 30 }, (_, index) => `mystery item ${index}`).join(', ')
    expect(parseVoiceOrder(transcript, menu)).toHaveLength(25)
  })
})
