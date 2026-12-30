const COLOMBO_TIME_ZONE = 'Asia/Colombo'

const lkrFormatter = new Intl.NumberFormat('en-LK', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const dateTimeFormatter = new Intl.DateTimeFormat('en-LK', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: COLOMBO_TIME_ZONE,
})

const dateFormatter = new Intl.DateTimeFormat('en-LK', {
  dateStyle: 'medium',
  timeZone: COLOMBO_TIME_ZONE,
})

const timeFormatter = new Intl.DateTimeFormat('en-LK', {
  timeStyle: 'short',
  timeZone: COLOMBO_TIME_ZONE,
})

/** Parse a SQLite UTC timestamp ("YYYY-MM-DD HH:MM:SS") or ISO string. */
export function parseUtcDate(value: string): Date {
  const trimmed = value.trim()
  if (!trimmed) return new Date(Number.NaN)
  const normalized = trimmed.includes('T') ? trimmed : trimmed.replace(' ', 'T')
  const hasZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized)
  return new Date(hasZone ? normalized : `${normalized}Z`)
}

function validDate(value: string): Date | null {
  const date = parseUtcDate(value)
  return Number.isNaN(date.getTime()) ? null : date
}

/** Format integer cents as LKR with sign before the currency marker. */
export function formatCents(cents: number): string {
  if (!Number.isFinite(cents)) return 'LKR 0.00'
  const rounded = Math.round(cents)
  const sign = rounded < 0 ? '-' : ''
  return `${sign}LKR ${lkrFormatter.format(Math.abs(rounded) / 100)}`
}

/** Compact LKR for chart axes and tight KPIs. */
export function formatCentsCompact(cents: number): string {
  if (!Number.isFinite(cents)) return 'LKR 0'
  const value = Math.abs(cents) / 100
  const sign = cents < 0 ? '-' : ''
  if (value >= 1_000_000) return `${sign}LKR ${(value / 1_000_000).toFixed(1)}M`
  if (value >= 1_000) return `${sign}LKR ${(value / 1_000).toFixed(1)}k`
  return `${sign}LKR ${value.toFixed(0)}`
}

/** Format a rupee amount (POS/refund/table records) as LKR. */
export function formatRupees(rupees: number): string {
  return formatCents(Math.round(rupees * 100))
}

/** Parse a user-entered LKR amount into integer cents without float drift. */
export function parseLkrToCents(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim()
  if (!/^-?\d+(?:\.\d{0,2})?$/.test(cleaned)) return null
  const negative = cleaned.startsWith('-')
  const body = negative ? cleaned.slice(1) : cleaned
  const [whole, fraction = ''] = body.split('.')
  const cents = Number(whole) * 100 + Number((fraction + '00').slice(0, 2))
  if (!Number.isSafeInteger(cents)) return null
  return negative ? -cents : cents
}

/** Convert integer cents into a plain two-decimal input value. */
export function centsToLkrInput(cents: number): string {
  return (Math.round(cents) / 100).toFixed(2)
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = validDate(value)
  return date ? dateTimeFormatter.format(date) : value
}

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = validDate(value)
  return date ? dateFormatter.format(date) : value
}

export function formatTime(value: string | null | undefined): string {
  if (!value) return '—'
  const date = validDate(value)
  return date ? timeFormatter.format(date) : value
}

export function humanizeKey(value: string): string {
  const cleaned = value.replace(/[_-]+/g, ' ').trim()
  if (!cleaned) return '—'
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1)
}
