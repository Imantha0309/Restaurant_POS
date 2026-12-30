import { useEffect, useMemo, useState } from 'react'
import {
  ArrowDownToLine,
  CalendarClock,
  LockKeyhole,
  RefreshCw,
} from 'lucide-react'

import type {
  AuthIdentity,
  CashMovementRecord,
  CashShiftRecord,
  ShiftCashSummary,
} from '../../types/electron-api'
import {
  Badge,
  BranchSelect,
  EmptyState,
  ErrorState,
  FinancePanel,
  KpiCard,
  LoadingState,
  Modal,
  PageHeader,
  Pagination,
} from '../finance/components/FinanceUi'
import {
  CloseShiftDialog,
  MovementDialog,
  OpenShiftDialog,
  ReviewBadge,
  ReviewShiftDialog,
  ShiftStatusBadge,
  ShiftSummaryLedger,
} from '../finance/components/ShiftDialogs'
import { formatCents, formatDateTime, formatTime, humanizeKey } from '../finance/format'
import { discrepancyTone, formatSignedCents } from '../finance/shiftStatus'
import { useBranchScope } from '../finance/useBranchScope'
import { useShiftWorkspace } from '../finance/useShiftWorkspace'
import '../finance/finance.css'

interface ShiftsPageProps {
  token: string | null
  identity: AuthIdentity | null
}

const PAGE_SIZE = 10

type HistoryTab = 'all' | 'open' | 'closed'

export function ShiftsPage({ token, identity }: ShiftsPageProps) {
  const permissions = identity?.permissions ?? []
  const canManageShifts = permissions.includes('shifts.manage')
  const canManageCash = permissions.includes('cash.manage')
  const canReview = permissions.includes('shifts.review')
  const isManagerActor =
    identity?.roles.some((role) => role === 'owner' || role === 'system_admin' || role === 'branch_manager') ??
    false
  const branchScope = useBranchScope(token, identity)
  const branchId = branchScope.financialBranchId
  const workspace = useShiftWorkspace(token, branchId)

  const [openDialog, setOpenDialog] = useState(false)
  const [movementOpen, setMovementOpen] = useState(false)
  const [closeTarget, setCloseTarget] = useState<CashShiftRecord | null>(null)
  const [reviewShift, setReviewShift] = useState<CashShiftRecord | null>(null)
  const [tab, setTab] = useState<HistoryTab>('all')
  const [reviewFilter, setReviewFilter] = useState<'all' | 'pending' | 'accepted' | 'resolved'>('all')
  const [pageState, setPageState] = useState<{ key: string; page: number }>({ key: '', page: 1 })
  const [sessionMovements, setSessionMovements] = useState<Record<number, CashMovementRecord[]>>({})
  const [detailShift, setDetailShift] = useState<CashShiftRecord | null>(null)
  const [detailState, setDetailState] = useState<{
    shiftId: number
    summary: ShiftCashSummary | null
    error: string | null
  } | null>(null)

  const branchName = useMemo(() => {
    return (
      branchScope.branches.find((branch) => branch.id === branchId)?.name ??
      (branchId !== null ? `Branch #${branchId}` : '')
    )
  }, [branchScope.branches, branchId])

  const activeShift = workspace.activeShift
  const summary = workspace.summary
  const activeMovements = activeShift ? sessionMovements[activeShift.id] ?? [] : []

  const filteredShifts = useMemo(() => {
    return workspace.shifts.filter((shift) => {
      if (tab !== 'all' && shift.status !== tab) return false
      if (reviewFilter !== 'all' && shift.reviewStatus !== reviewFilter) return false
      return true
    })
  }, [workspace.shifts, tab, reviewFilter])

  const pageCount = Math.max(1, Math.ceil(filteredShifts.length / PAGE_SIZE))
  const pageKey = `${tab}|${reviewFilter}|${branchId ?? 'all'}`
  const safePage = pageState.key === pageKey ? Math.min(pageState.page, pageCount) : 1
  const pagedShifts = filteredShifts.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const fetchSummary = workspace.fetchSummary

  useEffect(() => {
    if (!detailShift) return
    const shiftId = detailShift.id
    let cancelled = false
    void fetchSummary(shiftId)
      .then((data) => {
        if (!cancelled) setDetailState({ shiftId, summary: data, error: null })
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setDetailState({
            shiftId,
            summary: null,
            error: err instanceof Error ? err.message : 'Could not load shift summary.',
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [detailShift, fetchSummary])

  const detailCurrent = detailShift !== null && detailState?.shiftId === detailShift.id ? detailState : null
  const detailLoading = detailShift !== null && detailCurrent === null
  const detailError = detailCurrent?.error ?? null
  const detailSummary = detailCurrent?.summary ?? null

  const handleOpenShift = async (input: { openingCashCents: number; note?: string }) => {
    await workspace.openShift({ ...input, branchId: branchId ?? undefined })
    setOpenDialog(false)
  }

  const handleMovement = async (input: {
    shiftId: number
    movementType: string
    amountCents: number
    reason: string
  }) => {
    const record = await workspace.recordMovement(input)
    setSessionMovements((prev) => ({
      ...prev,
      [input.shiftId]: [record, ...(prev[input.shiftId] ?? [])],
    }))
    setMovementOpen(false)
  }

  const handleCloseShift = async (input: { shiftId: number; actualCashCents: number; note?: string }) => {
    if (activeShift && input.shiftId === activeShift.id) {
      await workspace.closeShift({
        actualCashCents: input.actualCashCents,
        note: input.note,
        branchId: branchId ?? undefined,
      })
    } else {
      await workspace.closeShiftById(input)
    }
    setCloseTarget(null)
    if (detailShift?.id === input.shiftId) setDetailShift(null)
  }

  const handleReview = async (input: {
    shiftId: number
    reviewStatus: 'pending' | 'accepted' | 'resolved'
    note: string
  }) => {
    await workspace.reviewShift(input)
    setReviewShift(null)
  }

  const needsBranch = branchScope.needsExplicitBranch
  const hasNoBranch = branchId === null && !branchScope.loading && !needsBranch

  return (
    <div className="fin-page shifts-page">
      <PageHeader
        eyebrow="Cash & Shifts"
        title="Shift Management"
        subtitle="Open and close cashier shifts, track drawer cash and review discrepancies."
        actions={
          <>
            <button
              type="button"
              className="fin-btn"
              onClick={workspace.reload}
              disabled={branchId === null || workspace.loading}
            >
              <RefreshCw size={15} aria-hidden="true" />
              Refresh
            </button>
            {canManageShifts && activeShift === null ? (
              <button
                type="button"
                className="fin-btn is-primary"
                onClick={() => setOpenDialog(true)}
                disabled={branchId === null || workspace.loading}
              >
                <CalendarClock size={15} aria-hidden="true" />
                Open shift
              </button>
            ) : null}
            {canManageShifts && activeShift !== null ? (
              <button
                type="button"
                className="fin-btn is-primary"
                onClick={() => setCloseTarget(activeShift)}
              >
                <LockKeyhole size={15} aria-hidden="true" />
                Close shift
              </button>
            ) : null}
          </>
        }
      />

      {branchScope.isGlobal && branchScope.branches.length > 0 ? (
        <div className="fin-filters">
          <BranchSelect
            branches={branchScope.branches}
            value={branchId}
            onChange={branchScope.setSelectedBranchId}
            label="Operating branch"
          />
          {needsBranch ? (
            <div className="fin-alert is-info">
              Select a branch before opening or closing shifts. Financial operations always target one branch.
            </div>
          ) : null}
        </div>
      ) : branchId !== null ? (
        <div className="fin-notice">Operating branch: {branchName}</div>
      ) : null}

      {hasNoBranch && !branchScope.loading ? (
        <div className="fin-alert is-warning">No operating branch is assigned to this account.</div>
      ) : null}

      {branchScope.error ? <ErrorState message={branchScope.error} onRetry={branchScope.reload} /> : null}

      {workspace.loading && !activeShift && workspace.shifts.length === 0 ? (
        <LoadingState label="Loading shifts…" />
      ) : null}
      {workspace.error ? <ErrorState message={workspace.error} onRetry={workspace.reload} /> : null}

      {branchId !== null && !workspace.error ? (
        <>
          {activeShift && summary ? (
            <>
              <div className="fin-kpi-grid">
                <KpiCard label="Opening cash" value={formatCents(summary.openingCashCents)} hint={activeShift.shiftNo} />
                <KpiCard label="Cash sales" value={formatCents(summary.cashSalesCents)} tone="success" hint={`POS ${formatCents(summary.cashPosSalesCents)} · Table ${formatCents(summary.cashTableSalesCents)}`} />
                <KpiCard label="Cash in" value={formatCents(summary.cashInCents)} hint={`Float top-up ${formatCents(summary.floatTopUpCents)}`} />
                <KpiCard label="Cash out" value={formatCents(summary.cashOutCents)} tone="warning" hint="Manual outbound" />
                <KpiCard label="Cash refunds" value={formatCents(summary.refundPayoutCents)} tone={summary.refundPayoutCents > 0 ? 'danger' : 'default'} hint="Paid from drawer" />
                <KpiCard label="Expected cash" value={formatCents(summary.expectedCashCents)} tone="info" hint="Drawer should hold" />
              </div>

              <div className="fin-grid">
                <FinancePanel
                  title="Active shift"
                  subtitle={`${activeShift.shiftNo} · ${activeShift.cashierName} · opened ${formatDateTime(activeShift.openedAt)}`}
                  actions={
                    <>
                      <ShiftStatusBadge status={activeShift.status} />
                      {canManageCash ? (
                        <button type="button" className="fin-btn is-sm is-primary" onClick={() => setMovementOpen(true)}>
                          <ArrowDownToLine size={14} aria-hidden="true" />
                          Record movement
                        </button>
                      ) : null}
                      {canManageShifts ? (
                        <button type="button" className="fin-btn is-sm" onClick={() => setCloseTarget(activeShift)}>
                          <LockKeyhole size={14} aria-hidden="true" />
                          Close shift
                        </button>
                      ) : null}
                    </>
                  }
                >
                  <ShiftSummaryLedger summary={summary} />
                  <p className="fin-notice" style={{ marginTop: 10 }}>
                    Expected cash = opening float + cash POS/table sales + cash in + float top-ups − cash out − cash refunds + adjustments.
                  </p>
                </FinancePanel>

                <FinancePanel
                  title="Drawer movements"
                  subtitle={
                    activeMovements.length > 0
                      ? `${activeMovements.length} recorded this session · ${summary.movementCount} total on shift`
                      : `${summary.movementCount} movement${summary.movementCount === 1 ? '' : 's'} on shift`
                  }
                >
                  {activeMovements.length === 0 ? (
                    <EmptyState
                      title="No session movements yet"
                      message="Category totals are summarised on the left. Individual historic movements are not exposed by this backend build; movements recorded in this session appear here with full audit detail."
                    />
                  ) : (
                    <div className="fin-table-wrap">
                      <table className="fin-table">
                        <thead>
                          <tr>
                            <th>Time</th>
                            <th>Type</th>
                            <th>Reason</th>
                            <th className="is-num">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeMovements.map((movement) => (
                            <tr key={movement.id}>
                              <td className="is-nowrap">{formatTime(movement.createdAt)}</td>
                              <td>
                                <Badge tone={movement.amountCents < 0 ? 'warning' : 'success'}>
                                  {humanizeKey(movement.movementType)}
                                </Badge>
                              </td>
                              <td>{movement.reason}</td>
                              <td className="is-num is-strong">{formatSignedCents(movement.amountCents)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </FinancePanel>
              </div>
            </>
          ) : !workspace.loading ? (
            <FinancePanel
              title="No active shift"
              subtitle={`No open shift${branchName ? ` at ${branchName}` : ''}`}
              actions={
                canManageShifts ? (
                  <button type="button" className="fin-btn is-primary is-sm" onClick={() => setOpenDialog(true)}>
                    <CalendarClock size={14} aria-hidden="true" />
                    Open shift
                  </button>
                ) : null
              }
            >
              <EmptyState
                title="Drawer is closed"
                message="Open a shift with the counted opening float to start taking cash and recording movements."
              />
            </FinancePanel>
          ) : null}

          <FinancePanel
            title="Shift history"
            subtitle={`${filteredShifts.length} shift${filteredShifts.length === 1 ? '' : 's'}`}
            actions={
              <>
                <div className="fin-tabs" role="tablist" aria-label="Shift status filter">
                  {(['all', 'open', 'closed'] as HistoryTab[]).map((value) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={tab === value}
                      className={`fin-tab${tab === value ? ' is-active' : ''}`}
                      onClick={() => setTab(value)}
                    >
                      {value === 'all' ? 'All' : humanizeKey(value)}
                    </button>
                  ))}
                </div>
                <label className="fin-filter">
                  <span>Review</span>
                  <select
                    className="fin-select"
                    value={reviewFilter}
                    onChange={(event) => setReviewFilter(event.target.value as typeof reviewFilter)}
                  >
                    <option value="all">All review states</option>
                    <option value="pending">Pending</option>
                    <option value="accepted">Accepted</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </label>
              </>
            }
          >
            {filteredShifts.length === 0 ? (
              <EmptyState title="No shifts" message="No shifts match this branch and filter." />
            ) : (
              <>
                <div className="fin-table-wrap">
                  <table className="fin-table">
                    <thead>
                      <tr>
                        <th>Shift</th>
                        <th>Cashier</th>
                        <th>Status</th>
                        <th>Opened</th>
                        <th>Closed</th>
                        <th className="is-num">Opening</th>
                        <th className="is-num">Expected</th>
                        <th className="is-num">Actual</th>
                        <th className="is-num">Difference</th>
                        <th>Review</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {pagedShifts.map((shift) => (
                        <tr key={shift.id} className="is-clickable" onClick={() => setDetailShift(shift)}>
                          <td className="is-strong is-nowrap">
                            {shift.shiftNo}
                            {shift.id === activeShift?.id ? <span className="fin-subtle">Active</span> : null}
                          </td>
                          <td>{shift.cashierName}</td>
                          <td>
                            <ShiftStatusBadge status={shift.status} />
                          </td>
                          <td className="is-nowrap">{formatDateTime(shift.openedAt)}</td>
                          <td className="is-nowrap">{shift.closedAt ? formatDateTime(shift.closedAt) : '—'}</td>
                          <td className="is-num">{formatCents(shift.openingCashCents)}</td>
                          <td className="is-num">
                            {formatCents(
                              shift.id === activeShift?.id && summary
                                ? summary.expectedCashCents
                                : shift.expectedCashCents,
                            )}
                          </td>
                          <td className="is-num">
                            {shift.actualCashCents !== null ? formatCents(shift.actualCashCents) : '—'}
                          </td>
                          <td className="is-num">
                            {shift.discrepancyCents !== null ? (
                              <Badge tone={discrepancyTone(shift.discrepancyCents)}>
                                {formatSignedCents(shift.discrepancyCents)}
                              </Badge>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td>
                            <ReviewBadge status={shift.reviewStatus} />
                          </td>
                          <td>
                            {canReview && shift.status === 'closed' && shift.reviewStatus === 'pending' ? (
                              <button
                                type="button"
                                className="fin-btn is-sm"
                                onClick={(event) => {
                                  event.stopPropagation()
                                  setReviewShift(shift)
                                }}
                              >
                                Review
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pagination
                  page={safePage}
                  pageCount={pageCount}
                  total={filteredShifts.length}
                  onPageChange={(next) => setPageState({ key: pageKey, page: next })}
                  label="shifts"
                />
              </>
            )}
          </FinancePanel>
        </>
      ) : null}

      {openDialog ? (
        <OpenShiftDialog
          branchName={branchName || 'Selected branch'}
          onSubmit={handleOpenShift}
          onClose={() => setOpenDialog(false)}
        />
      ) : null}

      {movementOpen && activeShift ? (
        <MovementDialog
          shift={activeShift}
          canAdjust={canReview}
          onSubmit={handleMovement}
          onClose={() => setMovementOpen(false)}
        />
      ) : null}

      {closeTarget ? (
        <CloseShiftDialog
          shift={closeTarget}
          summary={closeTarget.id === activeShift?.id ? summary : detailSummary}
          onSubmit={handleCloseShift}
          onClose={() => setCloseTarget(null)}
        />
      ) : null}

      {detailShift ? (
        <Modal
          title={detailShift.shiftNo}
          subtitle={`${detailShift.cashierName} · ${formatDateTime(detailShift.openedAt)}`}
          onClose={() => setDetailShift(null)}
          size="lg"
          footer={
            <>
              {canManageShifts && isManagerActor && detailShift.status === 'open' ? (
                <button
                  type="button"
                  className="fin-btn"
                  onClick={() => setCloseTarget(detailShift)}
                >
                  Close shift
                </button>
              ) : null}
              {canReview && detailShift.status === 'closed' ? (
                <button
                  type="button"
                  className="fin-btn"
                  onClick={() => {
                    setDetailShift(null)
                    setReviewShift(detailShift)
                  }}
                >
                  Review shift
                </button>
              ) : null}
              <button type="button" className="fin-btn is-primary" onClick={() => setDetailShift(null)}>
                Close
              </button>
            </>
          }
        >
          <div className="fin-detail-grid">
            <div className="fin-detail-item">
              <span>Status</span>
              <strong>
                <ShiftStatusBadge status={detailShift.status} />
              </strong>
            </div>
            <div className="fin-detail-item">
              <span>Review state</span>
              <strong>
                <ReviewBadge status={detailShift.reviewStatus} />
              </strong>
            </div>
            <div className="fin-detail-item">
              <span>Opened</span>
              <strong>{formatDateTime(detailShift.openedAt)}</strong>
            </div>
            <div className="fin-detail-item">
              <span>Closed</span>
              <strong>{detailShift.closedAt ? formatDateTime(detailShift.closedAt) : '—'}</strong>
            </div>
            <div className="fin-detail-item">
              <span>Closing note</span>
              <strong>{detailShift.closeNote ?? '—'}</strong>
            </div>
            <div className="fin-detail-item">
              <span>Review note</span>
              <strong>{detailShift.reviewNote ?? '—'}</strong>
            </div>
          </div>
          {detailLoading ? <LoadingState label="Loading shift summary…" /> : null}
          {detailError ? <ErrorState message={detailError} /> : null}
          {detailSummary && !detailLoading && !detailError ? (
            <ShiftSummaryLedger summary={detailSummary} />
          ) : null}
        </Modal>
      ) : null}

      {reviewShift ? (
        <ReviewShiftDialog
          shift={reviewShift}
          onSubmit={handleReview}
          onClose={() => setReviewShift(null)}
        />
      ) : null}
    </div>
  )
}
