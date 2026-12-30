import { useMemo, useState } from 'react'

import type { CashShiftRecord, ShiftCashSummary } from '../../../types/electron-api'
import { formatCents, humanizeKey, parseLkrToCents } from '../format'
import { formatSignedCents, reviewStatusBadge, shiftStatusBadge } from '../shiftStatus'
import { Badge, ConfirmDialog, Modal } from './FinanceUi'

export interface MovementSubmitInput {
  shiftId: number
  movementType: string
  amountCents: number
  reason: string
}

const MOVEMENT_TYPES: Array<{ value: string; label: string; hint: string; managerOnly: boolean }> = [
  { value: 'cash_in', label: 'Cash in', hint: 'Money added to the drawer', managerOnly: false },
  { value: 'cash_out', label: 'Cash out', hint: 'Money removed from the drawer', managerOnly: false },
  { value: 'float_top_up', label: 'Float top-up', hint: 'Additional opening float', managerOnly: false },
  { value: 'adjustment', label: 'Adjustment', hint: 'Signed correction, manager only', managerOnly: true },
]

export function MovementDialog({
  shift,
  canAdjust,
  initialType = 'cash_in',
  onSubmit,
  onClose,
}: {
  shift: CashShiftRecord
  canAdjust: boolean
  initialType?: string
  onSubmit: (input: MovementSubmitInput) => Promise<void>
  onClose: () => void
}) {
  const [movementType, setMovementType] = useState(initialType)
  const [amountInput, setAmountInput] = useState('')
  const [reason, setReason] = useState('')
  const [step, setStep] = useState<'form' | 'confirm'>('form')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const allowedTypes = MOVEMENT_TYPES.filter((type) => !type.managerOnly || canAdjust)
  const selectedType = MOVEMENT_TYPES.find((type) => type.value === movementType) ?? MOVEMENT_TYPES[0]
  const amountCents = parseLkrToCents(amountInput)
  const isAdjustment = movementType === 'adjustment'
  const amountValid =
    amountCents !== null &&
    amountCents !== 0 &&
    (isAdjustment ? true : amountCents > 0)
  const reasonValid = reason.trim().length > 0

  const continueToConfirm = () => {
    if (!amountValid) {
      setError(isAdjustment ? 'Enter a non-zero signed amount.' : 'Enter a positive amount greater than zero.')
      return
    }
    if (!reasonValid) {
      setError('A reason is required for every cash movement.')
      return
    }
    setError(null)
    setStep('confirm')
  }

  const confirm = async () => {
    if (amountCents === null) return
    setBusy(true)
    setError(null)
    try {
      await onSubmit({
        shiftId: shift.id,
        movementType,
        amountCents,
        reason: reason.trim(),
      })
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not record the movement.')
      setStep('form')
    } finally {
      setBusy(false)
    }
  }

  if (step === 'confirm' && amountCents !== null) {
    return (
      <ConfirmDialog
        title="Confirm cash movement"
        subtitle={`${shift.shiftNo} · ${shift.cashierName}`}
        confirmLabel="Record movement"
        busy={busy}
        error={error}
        onConfirm={() => void confirm()}
        onCancel={() => setStep('form')}
      >
        <p>Record this movement against the open shift?</p>
        <div className="fin-detail-grid">
          <div className="fin-detail-item">
            <span>Type</span>
            <strong>{humanizeKey(movementType)}</strong>
          </div>
          <div className="fin-detail-item">
            <span>Amount</span>
            <strong>{formatSignedCents(movementType === 'cash_out' ? -Math.abs(amountCents) : amountCents)}</strong>
          </div>
          <div className="fin-detail-item">
            <span>Reason</span>
            <strong>{reason.trim()}</strong>
          </div>
        </div>
      </ConfirmDialog>
    )
  }

  return (
    <Modal
      title="Record cash movement"
      subtitle={`${shift.shiftNo} · ${shift.cashierName}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="fin-btn is-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="fin-btn is-primary" onClick={continueToConfirm}>
            Review movement
          </button>
        </>
      }
    >
      <div className="fin-form-row">
        <label className="fin-field">
          <span>Movement type</span>
          <select
            className="fin-select"
            value={movementType}
            onChange={(event) => {
              setMovementType(event.target.value)
              setError(null)
            }}
          >
            {allowedTypes.map((type) => (
              <option key={type.value} value={type.value}>
                {type.label}
              </option>
            ))}
          </select>
          <span className="fin-hint">{selectedType?.hint}</span>
        </label>
        <label className="fin-field">
          <span>Amount (LKR)</span>
          <input
            className="fin-input"
            type="text"
            inputMode="decimal"
            placeholder={isAdjustment ? 'e.g. -250.00 or 250.00' : 'e.g. 1500.00'}
            value={amountInput}
            onChange={(event) => {
              setAmountInput(event.target.value)
              setError(null)
            }}
          />
          <span className="fin-hint">
            {isAdjustment ? 'Positive or negative, entered in rupees.' : 'Positive amount in rupees.'}
          </span>
        </label>
      </div>
      <label className="fin-field">
        <span>Reason</span>
        <textarea
          className="fin-textarea"
          placeholder="Describe why cash is moving in or out of the drawer."
          value={reason}
          onChange={(event) => {
            setReason(event.target.value)
            setError(null)
          }}
        />
      </label>
      {error ? <div className="fin-alert is-danger">{error}</div> : null}
    </Modal>
  )
}

export function OpenShiftDialog({
  branchName,
  onSubmit,
  onClose,
}: {
  branchName: string
  onSubmit: (input: { openingCashCents: number; note?: string }) => Promise<void>
  onClose: () => void
}) {
  const [amountInput, setAmountInput] = useState('')
  const [note, setNote] = useState('')
  const [step, setStep] = useState<'form' | 'confirm'>('form')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const amountCents = parseLkrToCents(amountInput)
  const amountValid = amountCents !== null && amountCents >= 0

  const continueToConfirm = () => {
    if (!amountValid) {
      setError('Enter a valid opening cash amount (0 or more).')
      return
    }
    setError(null)
    setStep('confirm')
  }

  const confirm = async () => {
    if (amountCents === null) return
    setBusy(true)
    setError(null)
    try {
      await onSubmit({ openingCashCents: amountCents, note: note.trim() || undefined })
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not open the shift.')
      setStep('form')
    } finally {
      setBusy(false)
    }
  }

  if (step === 'confirm' && amountCents !== null) {
    return (
      <ConfirmDialog
        title="Confirm open shift"
        subtitle={branchName}
        confirmLabel="Open shift"
        busy={busy}
        error={error}
        onConfirm={() => void confirm()}
        onCancel={() => setStep('form')}
      >
        <p>Start a new shift with this opening float?</p>
        <div className="fin-detail-grid">
          <div className="fin-detail-item">
            <span>Opening cash</span>
            <strong>{formatCents(amountCents)}</strong>
          </div>
          <div className="fin-detail-item">
            <span>Note</span>
            <strong>{note.trim() || '—'}</strong>
          </div>
        </div>
      </ConfirmDialog>
    )
  }

  return (
    <Modal
      title="Open shift"
      subtitle={branchName}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="fin-btn is-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="fin-btn is-primary" onClick={continueToConfirm}>
            Review opening
          </button>
        </>
      }
    >
      <label className="fin-field">
        <span>Opening cash float (LKR)</span>
        <input
          className="fin-input"
          type="text"
          inputMode="decimal"
          placeholder="e.g. 10000.00"
          value={amountInput}
          onChange={(event) => {
            setAmountInput(event.target.value)
            setError(null)
          }}
        />
        <span className="fin-hint">Counted cash in the drawer before the first sale.</span>
      </label>
      <label className="fin-field">
        <span>Opening note (optional)</span>
        <textarea
          className="fin-textarea"
          placeholder="Optional note recorded on the shift."
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      {error ? <div className="fin-alert is-danger">{error}</div> : null}
    </Modal>
  )
}

export function CloseShiftDialog({
  shift,
  summary,
  onSubmit,
  onClose,
}: {
  shift: CashShiftRecord
  summary: ShiftCashSummary | null
  onSubmit: (input: { shiftId: number; actualCashCents: number; note?: string }) => Promise<void>
  onClose: () => void
}) {
  const expectedCents = summary?.expectedCashCents ?? shift.expectedCashCents
  const [amountInput, setAmountInput] = useState('')
  const [note, setNote] = useState('')
  const [step, setStep] = useState<'form' | 'confirm'>('form')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const actualCents = parseLkrToCents(amountInput)
  const actualValid = actualCents !== null && actualCents >= 0
  const difference = actualCents !== null ? actualCents - expectedCents : null

  const continueToConfirm = () => {
    if (!actualValid) {
      setError('Enter the counted cash amount (0 or more).')
      return
    }
    setError(null)
    setStep('confirm')
  }

  const confirm = async () => {
    if (actualCents === null) return
    setBusy(true)
    setError(null)
    try {
      await onSubmit({ shiftId: shift.id, actualCashCents: actualCents, note: note.trim() || undefined })
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not close the shift.')
      setStep('form')
    } finally {
      setBusy(false)
    }
  }

  if (step === 'confirm' && actualCents !== null && difference !== null) {
    return (
      <ConfirmDialog
        title="Confirm shift closure"
        subtitle={`${shift.shiftNo} · ${shift.cashierName}`}
        confirmLabel="Close shift"
        busy={busy}
        error={error}
        onConfirm={() => void confirm()}
        onCancel={() => setStep('form')}
      >
        <p>Closed shifts cannot accept new movements. Check the counted cash against expected before closing.</p>
        <div className="fin-ledger">
          <div className="fin-ledger-row">
            <span>Expected cash</span>
            <strong>{formatCents(expectedCents)}</strong>
          </div>
          <div className="fin-ledger-row">
            <span>Actual counted cash</span>
            <strong>{formatCents(actualCents)}</strong>
          </div>
          <div className={`fin-ledger-row is-total${difference !== 0 ? ' is-negative' : ''}`}>
            <span>Difference</span>
            <strong>{formatSignedCents(difference)}</strong>
          </div>
        </div>
        {note.trim() ? (
          <div className="fin-detail-item">
            <span>Closing note</span>
            <strong>{note.trim()}</strong>
          </div>
        ) : null}
      </ConfirmDialog>
    )
  }

  return (
    <Modal
      title="Close shift"
      subtitle={`${shift.shiftNo} · ${shift.cashierName}`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="fin-btn is-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="fin-btn is-primary" onClick={continueToConfirm}>
            Review closure
          </button>
        </>
      }
    >
      <div className="fin-detail-grid">
        <div className="fin-detail-item">
          <span>Expected cash</span>
          <strong>{formatCents(expectedCents)}</strong>
        </div>
        <div className="fin-detail-item">
          <span>Counted cash</span>
          <strong>{actualCents !== null ? formatCents(actualCents) : '—'}</strong>
        </div>
        <div className="fin-detail-item">
          <span>Difference</span>
          <strong>{difference !== null ? formatSignedCents(difference) : '—'}</strong>
        </div>
      </div>
      <label className="fin-field">
        <span>Actual counted cash (LKR)</span>
        <input
          className="fin-input"
          type="text"
          inputMode="decimal"
          placeholder="e.g. 24500.00"
          value={amountInput}
          onChange={(event) => {
            setAmountInput(event.target.value)
            setError(null)
          }}
        />
      </label>
      <label className="fin-field">
        <span>Closing note (optional)</span>
        <textarea
          className="fin-textarea"
          placeholder="Explain any shortage, overage or handover detail."
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      {error ? <div className="fin-alert is-danger">{error}</div> : null}
    </Modal>
  )
}

export function ReviewShiftDialog({
  shift,
  onSubmit,
  onClose,
}: {
  shift: CashShiftRecord
  onSubmit: (input: { shiftId: number; reviewStatus: 'pending' | 'accepted' | 'resolved'; note: string }) => Promise<void>
  onClose: () => void
}) {
  const [status, setStatus] = useState<'accepted' | 'resolved' | 'pending'>(
    shift.reviewStatus === 'pending' ? 'accepted' : shift.reviewStatus,
  )
  const [note, setNote] = useState(shift.reviewNote ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const discrepancy = shift.discrepancyCents ?? 0
  const description = useMemo(() => {
    if (discrepancy === 0) return 'No variance between expected and counted cash.'
    if (discrepancy < 0) return 'Cash drawer is short against expected.'
    return 'Cash drawer is over expected.'
  }, [discrepancy])

  const submit = async () => {
    if (status === 'resolved' && !note.trim()) {
      setError('A resolution note is required when resolving a discrepancy.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSubmit({ shiftId: shift.id, reviewStatus: status, note: note.trim() })
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not update the review.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title="Review shift discrepancy"
      subtitle={`${shift.shiftNo} · ${shift.cashierName}`}
      onClose={busy ? () => {} : onClose}
      footer={
        <>
          <button type="button" className="fin-btn is-ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className="fin-btn is-primary" onClick={() => void submit()} disabled={busy}>
            {busy ? 'Saving…' : 'Save review'}
          </button>
        </>
      }
    >
      <div className="fin-detail-grid">
        <div className="fin-detail-item">
          <span>Expected</span>
          <strong>{formatCents(shift.expectedCashCents)}</strong>
        </div>
        <div className="fin-detail-item">
          <span>Actual</span>
          <strong>{shift.actualCashCents !== null ? formatCents(shift.actualCashCents) : '—'}</strong>
        </div>
        <div className="fin-detail-item">
          <span>Difference</span>
          <strong>{formatSignedCents(discrepancy)}</strong>
        </div>
      </div>
      <div className={`fin-alert ${discrepancy === 0 ? 'is-info' : 'is-warning'}`}>{description}</div>
      <label className="fin-field">
        <span>Review outcome</span>
        <select className="fin-select" value={status} onChange={(event) => setStatus(event.target.value as 'accepted' | 'resolved' | 'pending')}>
          <option value="accepted">Accept as-is</option>
          <option value="resolved">Resolved</option>
          <option value="pending">Return to pending</option>
        </select>
      </label>
      <label className="fin-field">
        <span>Review note</span>
        <textarea
          className="fin-textarea"
          placeholder="Explain the variance, follow-up, or resolution."
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      {shift.closeNote ? <p className="fin-notice">Closing note: {shift.closeNote}</p> : null}
      {error ? <div className="fin-alert is-danger">{error}</div> : null}
    </Modal>
  )
}

export function ShiftSummaryLedger({ summary }: { summary: ShiftCashSummary }) {
  const rows = [
    { key: 'opening', label: 'Opening cash', value: summary.openingCashCents, hint: 'Float at shift open' },
    { key: 'pos', label: 'Cash POS sales', value: summary.cashPosSalesCents, hint: 'Cash taken on POS bills' },
    { key: 'table', label: 'Cash table sales', value: summary.cashTableSalesCents, hint: 'Cash taken on table orders' },
    { key: 'in', label: 'Cash in', value: summary.cashInCents, hint: 'Manual inbound movements' },
    { key: 'float', label: 'Float top-up', value: summary.floatTopUpCents, hint: 'Added drawer float' },
    { key: 'out', label: 'Cash out', value: -summary.cashOutCents, hint: 'Manual outbound movements' },
    { key: 'refund', label: 'Cash refunds paid', value: -summary.refundPayoutCents, hint: 'Refund payouts from drawer' },
    { key: 'adjust', label: 'Adjustments', value: summary.adjustmentsCents, hint: 'Manager signed corrections' },
  ]
  return (
    <div className="fin-ledger">
      {rows.map((row) => (
        <div
          key={row.key}
          className={`fin-ledger-row${row.value > 0 ? ' is-positive' : row.key !== 'opening' && row.value < 0 ? ' is-negative' : ''}`}
        >
          <div>
            <span>{row.label}</span>
            <small>{row.hint}</small>
          </div>
          <strong>{row.key === 'out' || row.key === 'refund' ? formatCents(row.value) : formatSignedCents(row.value)}</strong>
        </div>
      ))}
      <div className="fin-ledger-row is-total">
        <span>Expected cash in drawer</span>
        <strong>{formatCents(summary.expectedCashCents)}</strong>
      </div>
      {summary.actualCashCents !== null ? (
        <>
          <div className="fin-ledger-row">
            <span>Actual counted cash</span>
            <strong>{formatCents(summary.actualCashCents)}</strong>
          </div>
          <div className={`fin-ledger-row is-total${(summary.discrepancyCents ?? 0) !== 0 ? ' is-negative' : ''}`}>
            <span>Discrepancy</span>
            <strong>{formatSignedCents(summary.discrepancyCents ?? 0)}</strong>
          </div>
        </>
      ) : null}
    </div>
  )
}

export function ShiftStatusBadge({ status }: { status: CashShiftRecord['status'] }) {
  const badge = shiftStatusBadge(status)
  return <Badge tone={badge.tone}>{badge.label}</Badge>
}

export function ReviewBadge({ status }: { status: CashShiftRecord['reviewStatus'] }) {
  const badge = reviewStatusBadge(status)
  return <Badge tone={badge.tone}>{badge.label}</Badge>
}
