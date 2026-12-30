import type { CashShiftRecord } from '../../types/electron-api'
import type { BadgeTone } from './components/FinanceUi'
import { formatCents } from './format'

export function shiftStatusBadge(status: CashShiftRecord['status']): { tone: BadgeTone; label: string } {
  return status === 'open' ? { tone: 'success', label: 'Open' } : { tone: 'neutral', label: 'Closed' }
}

export function reviewStatusBadge(status: CashShiftRecord['reviewStatus']): { tone: BadgeTone; label: string } {
  if (status === 'accepted') return { tone: 'success', label: 'Accepted' }
  if (status === 'resolved') return { tone: 'info', label: 'Resolved' }
  return { tone: 'warning', label: 'Pending review' }
}

export function discrepancyTone(cents: number | null): BadgeTone {
  if (cents === null || cents === 0) return 'success'
  return cents < 0 ? 'danger' : 'warning'
}

export function formatSignedCents(cents: number): string {
  if (cents > 0) return `+${formatCents(cents)}`
  return formatCents(cents)
}
