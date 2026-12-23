/**
 * One pricing engine for every screen: POS, Orders, Tables, receipts, Reports.
 *
 * All money is integer cents. Rates are passed in (from settings); nothing here
 * is hardcoded. The renderer imports this file too, so it must stay free of
 * Node APIs. Order of operations, kept identical everywhere:
 *
 *   subtotal -> service charge -> tax -> discount -> cash rounding
 */

export type CashRounding = 'none' | 'up' | 'down' | 'nearest'

export interface BillingLine {
  unitPriceCents: number
  quantity: number
}

export interface BillingRates {
  serviceChargeEnabled: boolean
  serviceChargeRate: number
  taxEnabled: boolean
  taxRate: number
  /** Loyalty/fixed reward as a decimal (0.05 = 5% of the subtotal). */
  loyaltyRewardRate?: number
  /** An approved discount, in cents. Never taken from the screen unchecked. */
  discountCents?: number
  cashRounding?: CashRounding
}

export interface BillingTotals {
  subtotalCents: number
  serviceChargeCents: number
  taxCents: number
  discountCents: number
  totalCents: number
}

export function toCents(rupees: number): number {
  return Math.round(rupees * 100)
}

export function toRupees(cents: number): number {
  return cents / 100
}

/** Percent of a cent amount, rounded to the nearest cent. */
export function percentOfCents(baseCents: number, rate: number): number {
  if (!Number.isFinite(rate) || rate <= 0) return 0
  return Math.round((baseCents * rate) / 100)
}

/** Cash rounding works on whole rupees (100 cents), as the till displays them. */
export function applyCashRoundingCents(cents: number, mode: CashRounding = 'none'): number {
  const rounded = Math.max(0, Math.round(cents))
  if (mode === 'up') return Math.ceil(rounded / 100) * 100
  if (mode === 'down') return Math.floor(rounded / 100) * 100
  if (mode === 'nearest') return Math.round(rounded / 100) * 100
  return rounded
}

export function computeTotals(lines: BillingLine[], rates: BillingRates): BillingTotals {
  const subtotalCents = lines.reduce((sum, line) => {
    if (!Number.isFinite(line.unitPriceCents) || !Number.isFinite(line.quantity)) return sum
    return sum + Math.round(line.unitPriceCents) * Math.round(line.quantity)
  }, 0)

  const serviceChargeCents = rates.serviceChargeEnabled
    ? percentOfCents(subtotalCents, rates.serviceChargeRate)
    : 0
  const taxCents = rates.taxEnabled ? percentOfCents(subtotalCents, rates.taxRate) : 0

  const rawDiscount =
    percentOfCents(subtotalCents, (rates.loyaltyRewardRate ?? 0) * 100) +
    Math.max(0, Math.round(rates.discountCents ?? 0))
  // A discount can never make the bill negative.
  const discountCents = Math.min(rawDiscount, subtotalCents + serviceChargeCents + taxCents)

  const payable = subtotalCents + serviceChargeCents + taxCents - discountCents
  return {
    subtotalCents,
    serviceChargeCents,
    taxCents,
    discountCents,
    totalCents: applyCashRoundingCents(payable, rates.cashRounding),
  }
}

/** Rates come from saved settings, never from a screen constant. */
export function ratesFromSettings(settings: Record<string, unknown>): BillingRates {
  const numberSetting = (key: string): number => {
    const value = settings[key]
    return typeof value === 'number' && Number.isFinite(value) ? value : 0
  }
  const rounding = String(settings['billing.cashRounding'] ?? 'none')
  return {
    serviceChargeEnabled: settings['billing.serviceChargeEnabled'] === true,
    serviceChargeRate: numberSetting('billing.serviceChargeRate'),
    taxEnabled: settings['billing.taxEnabled'] === true,
    taxRate: numberSetting('billing.taxRate'),
    cashRounding: rounding === 'up' || rounding === 'down' || rounding === 'nearest' ? rounding : 'none',
  }
}
