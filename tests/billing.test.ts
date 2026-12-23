import { describe, expect, it } from 'vitest'

import {
  applyCashRoundingCents,
  computeTotals,
  percentOfCents,
  ratesFromSettings,
  toCents,
  toRupees,
  type BillingRates,
} from '../electron/shared/billing'

const NO_RATES: BillingRates = {
  serviceChargeEnabled: false,
  serviceChargeRate: 0,
  taxEnabled: false,
  taxRate: 0,
}

describe('money helpers', () => {
  it('converts rupees to whole cents without drift', () => {
    expect(toCents(2450)).toBe(245000)
    expect(toCents(1250.5)).toBe(125050)
    expect(toCents(0.1 + 0.2)).toBe(30)
    expect(toRupees(245000)).toBe(2450)
  })

  it('computes percentages in cents', () => {
    expect(percentOfCents(10000, 8)).toBe(800)
    expect(percentOfCents(333, 10)).toBe(33)
    expect(percentOfCents(10000, 0)).toBe(0)
  })

  it('rounds cash to whole rupees in every mode', () => {
    expect(applyCashRoundingCents(10050, 'none')).toBe(10050)
    expect(applyCashRoundingCents(10050, 'up')).toBe(10100)
    expect(applyCashRoundingCents(10050, 'down')).toBe(10000)
    expect(applyCashRoundingCents(10050, 'nearest')).toBe(10100)
    expect(applyCashRoundingCents(10049, 'nearest')).toBe(10000)
  })
})

describe('computeTotals', () => {
  it('returns the plain subtotal when nothing is enabled', () => {
    const totals = computeTotals(
      [
        { unitPriceCents: 32000, quantity: 2 },
        { unitPriceCents: 5000, quantity: 1 },
      ],
      NO_RATES,
    )
    expect(totals).toEqual({
      subtotalCents: 69000,
      serviceChargeCents: 0,
      taxCents: 0,
      discountCents: 0,
      totalCents: 69000,
    })
  })

  it('applies service charge and tax to the subtotal in a fixed order', () => {
    const totals = computeTotals([{ unitPriceCents: 100000, quantity: 1 }], {
      ...NO_RATES,
      serviceChargeEnabled: true,
      serviceChargeRate: 10,
      taxEnabled: true,
      taxRate: 8,
    })
    expect(totals.subtotalCents).toBe(100000)
    expect(totals.serviceChargeCents).toBe(10000)
    expect(totals.taxCents).toBe(8000)
    expect(totals.totalCents).toBe(118000)
  })

  it('takes the discount off the charged total and never below zero', () => {
    const withDiscount = computeTotals([{ unitPriceCents: 10000, quantity: 1 }], {
      ...NO_RATES,
      discountCents: 1500,
    })
    expect(withDiscount.discountCents).toBe(1500)
    expect(withDiscount.totalCents).toBe(8500)

    const oversized = computeTotals([{ unitPriceCents: 10000, quantity: 1 }], {
      ...NO_RATES,
      discountCents: 999999,
    })
    expect(oversized.discountCents).toBe(10000)
    expect(oversized.totalCents).toBe(0)
  })

  it('applies loyalty as a decimal rate of the subtotal', () => {
    const totals = computeTotals([{ unitPriceCents: 10000, quantity: 1 }], {
      ...NO_RATES,
      loyaltyRewardRate: 0.05,
    })
    expect(totals.discountCents).toBe(500)
    expect(totals.totalCents).toBe(9500)
  })

  it('rounds the final total once, after discount', () => {
    const totals = computeTotals([{ unitPriceCents: 10050, quantity: 1 }], {
      ...NO_RATES,
      taxEnabled: true,
      taxRate: 8,
      cashRounding: 'nearest',
    })
    expect(totals.totalCents).toBe(10900)
  })

  it('is deterministic for the same order on every screen', () => {
    const lines = [
      { unitPriceCents: 28000, quantity: 2 },
      { unitPriceCents: 32000, quantity: 1 },
    ]
    const rates: BillingRates = {
      serviceChargeEnabled: true,
      serviceChargeRate: 10,
      taxEnabled: true,
      taxRate: 8,
      cashRounding: 'nearest',
    }
    expect(computeTotals(lines, rates)).toEqual(computeTotals(lines, rates))
  })
})

describe('ratesFromSettings', () => {
  it('reads saved rates and ignores junk', () => {
    expect(
      ratesFromSettings({
        'billing.serviceChargeEnabled': true,
        'billing.serviceChargeRate': 10,
        'billing.taxEnabled': true,
        'billing.taxRate': 8,
        'billing.cashRounding': 'nearest',
      }),
    ).toEqual({
      serviceChargeEnabled: true,
      serviceChargeRate: 10,
      taxEnabled: true,
      taxRate: 8,
      cashRounding: 'nearest',
    })
    expect(
      ratesFromSettings({
        'billing.taxRate': 'eight',
        'billing.cashRounding': 'sideways',
      }),
    ).toEqual({
      serviceChargeEnabled: false,
      serviceChargeRate: 0,
      taxEnabled: false,
      taxRate: 0,
      cashRounding: 'none',
    })
  })
})
