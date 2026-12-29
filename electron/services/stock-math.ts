import { AppError } from './error-handling'

/** One stock unit is stored as 1000 integer milli-units. */
export const STOCK_SCALE = 1000

/** Parse a decimal quantity into integer thousandths without binary float arithmetic. */
export function decimalToMilli(value: unknown, label: string, allowNegative = false): bigint {
  const raw = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.trim() : ''
  if (!/^[+-]?\d+(?:\.\d+)?$/.test(raw)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a number.`)
  }
  const negative = raw.startsWith('-')
  if (negative && !allowNegative) {
    throw new AppError('VALIDATION_ERROR', `${label} cannot be negative.`)
  }
  const digits = raw.replace(/^[+-]/, '')
  const [whole, fraction = ''] = digits.split('.')
  const padded = (fraction + '0000').slice(0, 4)
  const roundUp = Number(padded[3]) >= 5
  let milli = BigInt(whole) * BigInt(STOCK_SCALE) + BigInt(padded.slice(0, 3))
  if (roundUp) milli += 1n
  return negative ? -milli : milli
}

export function milliToNumber(milli: bigint): number {
  return Number(milli) / STOCK_SCALE
}

export function milliToText(milli: bigint): string {
  const negative = milli < 0n
  const abs = negative ? -milli : milli
  const whole = abs / BigInt(STOCK_SCALE)
  const fraction = (abs % BigInt(STOCK_SCALE)).toString().padStart(3, '0')
  const trimmed = fraction.replace(/0+$/, '')
  return `${negative ? '-' : ''}${whole}${trimmed ? `.${trimmed}` : ''}`
}

/** Read a scaled column with a safe fallback for rows written before migration 039. */
export function readScaledColumn(scaled: number | null | undefined, legacyReal: number): bigint {
  if (scaled !== null && scaled !== undefined && scaled !== 0) {
    return BigInt(Math.round(scaled))
  }
  return decimalToMilli(legacyReal, 'Quantity', true)
}

/** Round a positive rational exactly to integer thousandths (half-up). */
export function scaleRational(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) {
    throw new AppError('VALIDATION_ERROR', 'A conversion denominator must be positive.')
  }
  return (numerator * 2n + denominator) / (2n * denominator)
}
