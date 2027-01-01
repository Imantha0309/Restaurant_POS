import { COLOMBO_OFFSET_MINUTES } from './config.js'

export type ReportType = 'daily' | 'monthly' | 'yearly'

export interface ReportPeriod {
  type: ReportType
  /** Inclusive start in UTC ISO. */
  from: Date
  /** Exclusive end in UTC ISO. */
  to: Date
  /** Colombo calendar date for the period start, YYYY-MM-DD. */
  startDate: string
  label: string
  filenamePart: string
}

function colomboParts(date: Date): { year: number; month: number; day: number; hour: number; minute: number } {
  const shifted = new Date(date.getTime() + COLOMBO_OFFSET_MINUTES * 60_000)
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
  }
}

/** UTC instant for local midnight in Colombo. */
export function colomboMidnight(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day) - COLOMBO_OFFSET_MINUTES * 60_000)
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

function ymd(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`
}

/** Period ending before the current Colombo day/month/year. */
export function periodFor(type: ReportType, now: Date): ReportPeriod {
  const local = colomboParts(now)
  if (type === 'daily') {
    const start = new Date(Date.UTC(local.year, local.month - 1, local.day - 1))
    const end = new Date(Date.UTC(local.year, local.month - 1, local.day))
    const from = colomboMidnight(start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate())
    const to = colomboMidnight(end.getUTCFullYear(), end.getUTCMonth() + 1, end.getUTCDate())
    const date = ymd(start.getUTCFullYear(), start.getUTCMonth() + 1, start.getUTCDate())
    return { type, from, to, startDate: date, label: `Daily report — ${date}`, filenamePart: `daily-${date}` }
  }
  if (type === 'monthly') {
    const startYear = local.month === 1 ? local.year - 1 : local.year
    const startMonth = local.month === 1 ? 12 : local.month - 1
    const from = colomboMidnight(startYear, startMonth, 1)
    const to = colomboMidnight(local.year, local.month, 1)
    const date = ymd(startYear, startMonth, 1)
    const labelMonth = `${startYear}-${pad(startMonth)}`
    return { type, from, to, startDate: date, label: `Monthly report — ${labelMonth}`, filenamePart: `monthly-${labelMonth}` }
  }
  const startYear = local.year - 1
  const from = colomboMidnight(startYear, 1, 1)
  const to = colomboMidnight(local.year, 1, 1)
  return {
    type,
    from,
    to,
    startDate: `${startYear}-01-01`,
    label: `Yearly report — ${startYear}`,
    filenamePart: `yearly-${startYear}`,
  }
}

export function currentColomboDate(now: Date): { year: number; month: number; day: number; hour: number; minute: number } {
  return colomboParts(now)
}
