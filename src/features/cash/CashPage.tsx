import { useMemo, useState } from 'react'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  PlusCircle,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react'

import type {
  AuthIdentity,
  CashMovementRecord,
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
  PageHeader,
} from '../finance/components/FinanceUi'
import {
  MovementDialog,
  OpenShiftDialog,
  ShiftStatusBadge,
  ShiftSummaryLedger,
} from '../finance/components/ShiftDialogs'
import { formatSignedCents } from '../finance/shiftStatus'
import { formatCents, formatDateTime, humanizeKey } from '../finance/format'
import { useBranchScope } from '../finance/useBranchScope'
import { useShiftWorkspace } from '../finance/useShiftWorkspace'
import '../finance/finance.css'

interface CashPageProps {
  token: string | null
  identity: AuthIdentity | null
}

type MovementPreset = 'cash_in' | 'cash_out' | 'float_top_up' | 'adjustment'

const MOVEMENT_ACTIONS: Array<{
  preset: MovementPreset
  label: string
  icon: typeof ArrowDownToLine
  tone: string
  managerOnly: boolean
}> = [
  { preset: 'cash_in', label: 'Cash in', icon: ArrowDownToLine, tone: 'is-success', managerOnly: false },
  { preset: 'cash_out', label: 'Cash out', icon: ArrowUpFromLine, tone: 'is-warning', managerOnly: false },
  { preset: 'float_top_up', label: 'Float top-up', icon: PlusCircle, tone: 'is-info', managerOnly: false },
  { preset: 'adjustment', label: 'Adjustment', icon: SlidersHorizontal, tone: '', managerOnly: true },
]

export function CashPage({ token, identity }: CashPageProps) {
  const permissions = identity?.permissions ?? []
  const canManageCash = permissions.includes('cash.manage')
  const canAdjust = permissions.includes('shifts.review')
  const canOpenShift = permissions.includes('shifts.manage')
  const branchScope = useBranchScope(token, identity)
  const branchId = branchScope.financialBranchId
  const workspace = useShiftWorkspace(token, branchId)

  const [movementPreset, setMovementPreset] = useState<MovementPreset | null>(null)
  const [openDialog, setOpenDialog] = useState(false)
  const [sessionMovements, setSessionMovements] = useState<Record<number, CashMovementRecord[]>>({})
  const [selectedShiftId, setSelectedShiftId] = useState<number | null>(null)
  const [historySummary, setHistorySummary] = useState<ShiftCashSummary | null>(null)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historyError, setHistoryError] = useState<string | null>(null)

  const branchName = useMemo(() => {
    return (
      branchScope.branches.find((branch) => branch.id === branchId)?.name ??
      (branchId !== null ? `Branch #${branchId}` : '')
    )
  }, [branchScope.branches, branchId])

  const activeShift = workspace.activeShift
  const summary = workspace.summary
  const activeMovements = activeShift ? sessionMovements[activeShift.id] ?? [] : []
  const needsBranch = branchScope.needsExplicitBranch
  const hasNoBranch = branchId === null && !branchScope.loading && !needsBranch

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
    setMovementPreset(null)
  }

  const handleOpenShift = async (input: { openingCashCents: number; note?: string }) => {
    await workspace.openShift({ ...input, branchId: branchId ?? undefined })
    setOpenDialog(false)
  }

  const loadHistoryShift = async (shiftId: number) => {
    setSelectedShiftId(shiftId)
    setHistoryLoading(true)
    setHistoryError(null)
    setHistorySummary(null)
    try {
      const data = await workspace.fetchSummary(shiftId)
      setHistorySummary(data)
    } catch (err: unknown) {
      setHistoryError(err instanceof Error ? err.message : 'Could not load the shift cash summary.')
    } finally {
      setHistoryLoading(false)
    }
  }

  return (
    <div className="fin-page cash-page">
      <PageHeader
        eyebrow="Cash & Shifts"
        title="Cash Management"
        subtitle="Record cash in, cash out and float top-ups against the active shift, with reasoned audit entries."
        actions={
          <button
            type="button"
            className="fin-btn"
            onClick={workspace.reload}
            disabled={branchId === null || workspace.loading}
          >
            <RefreshCw size={15} aria-hidden="true" />
            Refresh
          </button>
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
              Select a branch to manage cash. Owners and system administrators must choose one branch explicitly.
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
        <LoadingState label="Loading cash workspace…" />
      ) : null}
      {workspace.error ? <ErrorState message={workspace.error} onRetry={workspace.reload} /> : null}

      {branchId !== null && !workspace.error ? (
        <>
          {activeShift && summary ? (
            <>
              <div className="fin-kpi-grid">
                <KpiCard label="Expected in drawer" value={formatCents(summary.expectedCashCents)} tone="info" hint={activeShift.shiftNo} />
                <KpiCard label="Opening cash" value={formatCents(summary.openingCashCents)} hint={`Opened ${formatDateTime(activeShift.openedAt)}`} />
                <KpiCard label="Cash in" value={formatCents(summary.cashInCents)} tone="success" hint={`Float top-ups ${formatCents(summary.floatTopUpCents)}`} />
                <KpiCard label="Cash out" value={formatCents(summary.cashOutCents)} tone="warning" hint="Manual payouts" />
                <KpiCard label="Cash refunds" value={formatCents(summary.refundPayoutCents)} tone={summary.refundPayoutCents > 0 ? 'danger' : 'default'} hint="Paid from drawer" />
                <KpiCard label="Movements" value={summary.movementCount.toLocaleString()} hint="Recorded on active shift" />
              </div>

              <FinancePanel
                title="Record drawer movement"
                subtitle={`${activeShift.shiftNo} · ${activeShift.cashierName}`}
                actions={<ShiftStatusBadge status={activeShift.status} />}
              >
                {canManageCash ? (
                  <div className="fin-inline-actions">
                    {MOVEMENT_ACTIONS.filter((action) => !action.managerOnly || canAdjust).map((action) => {
                      const Icon = action.icon
                      return (
                        <button
                          key={action.preset}
                          type="button"
                          className={`fin-btn ${action.tone}`}
                          onClick={() => setMovementPreset(action.preset)}
                        >
                          <Icon size={15} aria-hidden="true" />
                          {action.label}
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <p className="fin-notice">
                    Read-only cash view. Recording movements requires the cash.manage permission.
                  </p>
                )}
                <p className="fin-notice" style={{ marginTop: 10 }}>
                  {canAdjust
                    ? 'Adjustments accept a signed amount; cash out is always recorded as an outflow. Every movement requires a reason.'
                    : 'Cash out is recorded as an outflow. Adjustments require manager review permission. Every movement requires a reason.'}
                </p>
              </FinancePanel>

              <div className="fin-grid">
                <FinancePanel title="Drawer summary" subtitle="Active shift cash position">
                  <ShiftSummaryLedger summary={summary} />
                </FinancePanel>

                <FinancePanel
                  title="Movement history"
                  subtitle={`${activeMovements.length} session record${activeMovements.length === 1 ? '' : 's'} · ${summary.movementCount} total`}
                >
                  {activeMovements.length === 0 ? (
                    <EmptyState
                      title="No movements recorded this session"
                      message="Movement category totals are in the drawer summary. This backend build exposes no cash-movement list endpoint, so historical movement rows and reasons are not available; new movements recorded here appear immediately with full audit detail."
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
                            <th className="is-num">Balance after</th>
                            <th>Ref</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeMovements.map((movement) => (
                            <tr key={movement.id}>
                              <td className="is-nowrap">{formatDateTime(movement.createdAt)}</td>
                              <td>
                                <Badge tone={movement.amountCents < 0 ? 'warning' : 'success'}>
                                  {humanizeKey(movement.movementType)}
                                </Badge>
                              </td>
                              <td>{movement.reason}</td>
                              <td className="is-num is-strong">{formatSignedCents(movement.amountCents)}</td>
                              <td className="is-num">{formatCents(movement.balanceAfterCents)}</td>
                              <td className="is-muted">
                                {movement.sourceType ? `${humanizeKey(movement.sourceType)}${movement.sourceId ? ` #${movement.sourceId}` : ''}` : `#${movement.id}`}
                                <span className="fin-subtle">by user {movement.createdBy}</span>
                              </td>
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
              subtitle={`Cash movements require an open shift${branchName ? ` at ${branchName}` : ''}`}
              actions={
                canOpenShift ? (
                  <button type="button" className="fin-btn is-primary is-sm" onClick={() => setOpenDialog(true)}>
                    Open shift
                  </button>
                ) : null
              }
            >
              <EmptyState
                title="Drawer closed"
                message="Open a shift before recording cash in, cash out or float top-ups."
              />
            </FinancePanel>
          ) : null}

          <FinancePanel
            title="Shift cash summaries"
            subtitle="Select a shift to review its cash movement categories"
          >
            {workspace.shifts.length === 0 ? (
              <EmptyState title="No shifts" message="No shifts are available for your account at this branch." />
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
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {workspace.shifts.slice(0, 25).map((shift) => (
                        <tr key={shift.id}>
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
                          <td className="is-num">{formatCents(shift.expectedCashCents)}</td>
                          <td className="is-num">
                            {shift.actualCashCents !== null ? formatCents(shift.actualCashCents) : '—'}
                          </td>
                          <td className="is-num">
                            {shift.discrepancyCents !== null ? formatSignedCents(shift.discrepancyCents) : '—'}
                          </td>
                          <td>
                            <button
                              type="button"
                              className={`fin-btn is-sm${selectedShiftId === shift.id ? ' is-primary' : ''}`}
                              onClick={() => void loadHistoryShift(shift.id)}
                            >
                              View cash
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {selectedShiftId !== null ? (
                  <div style={{ marginTop: 14 }}>
                    {historyLoading ? <LoadingState label="Loading cash summary…" /> : null}
                    {historyError ? <ErrorState message={historyError} /> : null}
                    {historySummary && !historyLoading && !historyError ? (
                      <ShiftSummaryLedger summary={historySummary} />
                    ) : null}
                  </div>
                ) : null}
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

      {movementPreset && activeShift ? (
        <MovementDialog
          shift={activeShift}
          canAdjust={canAdjust}
          initialType={movementPreset}
          onSubmit={handleMovement}
          onClose={() => setMovementPreset(null)}
        />
      ) : null}
    </div>
  )
}
