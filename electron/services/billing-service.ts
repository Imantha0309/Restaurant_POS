import {
  computeTotals,
  ratesFromSettings,
  toCents,
  toRupees,
  type BillingRates,
} from '../shared/billing'
import { getSettings, type SettingsMap } from './settings-service'

/**
 * The main process's view of the one pricing engine in
 * electron/shared/billing.ts. The renderer sends its own totals for display,
 * but the main process recomputes them from the lines and the saved settings
 * and refuses a sale whose total does not match.
 */

export interface BillingLine {
  unitPrice: number
  quantity: number
}

export interface BillingTotals {
  subtotal: number
  serviceCharge: number
  taxAmount: number
  discountAmount: number
  total: number
}

export const LOYALTY_REWARD_RATE = 0

function ratesFor(settings: SettingsMap): BillingRates {
  return { ...ratesFromSettings(settings), loyaltyRewardRate: LOYALTY_REWARD_RATE }
}

export function computeBillingTotals(
  lines: BillingLine[],
  settings: SettingsMap = getSettings(),
): BillingTotals {
  const totals = computeTotals(
    lines.map((line) => ({ unitPriceCents: toCents(line.unitPrice), quantity: line.quantity })),
    ratesFor(settings),
  )
  return {
    subtotal: toRupees(totals.subtotalCents),
    serviceCharge: toRupees(totals.serviceChargeCents),
    taxAmount: toRupees(totals.taxCents),
    discountAmount: toRupees(totals.discountCents),
    total: toRupees(totals.totalCents),
  }
}

/** True when the screen's total matches the one computed here. */
export function totalsMatch(screenTotal: number, computed: BillingTotals): boolean {
  return toCents(screenTotal) === toCents(computed.total)
}
