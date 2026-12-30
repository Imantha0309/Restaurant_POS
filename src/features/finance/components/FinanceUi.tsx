import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AlertCircle, ChevronLeft, ChevronRight, RefreshCw, X } from 'lucide-react'

import type { BranchView, DailySalesTrend } from '../../../types/electron-api'
import { formatCents, formatCentsCompact } from '../format'

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'primary'

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string
  title: string
  subtitle?: string
  actions?: ReactNode
}) {
  return (
    <header className="fin-header">
      <div className="fin-header-title">
        {eyebrow ? <span className="fin-eyebrow">{eyebrow}</span> : null}
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {actions ? <div className="fin-actions">{actions}</div> : null}
    </header>
  )
}

export function KpiCard({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string
  value: string
  hint?: string
  tone?: 'default' | 'success' | 'danger' | 'warning' | 'info'
}) {
  return (
    <div className={`fin-kpi is-${tone}`}>
      <span className="fin-kpi-label">{label}</span>
      <strong className="fin-kpi-value">{value}</strong>
      {hint ? <span className="fin-kpi-hint">{hint}</span> : null}
    </div>
  )
}

export function FinancePanel({
  title,
  subtitle,
  actions,
  children,
  className = '',
}: {
  title: string
  subtitle?: string
  actions?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`fin-panel ${className}`.trim()}>
      <header className="fin-panel-head">
        <div>
          <h2>{title}</h2>
          {subtitle ? <span>{subtitle}</span> : null}
        </div>
        {actions ? <div className="fin-panel-actions">{actions}</div> : null}
      </header>
      <div className="fin-panel-body">{children}</div>
    </section>
  )
}

export function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children: ReactNode }) {
  return <span className={`fin-badge is-${tone}`}>{children}</span>
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="fin-state" role="status">
      <RefreshCw size={18} className="fin-spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="fin-state is-error" role="alert">
      <AlertCircle size={18} aria-hidden="true" />
      <span>{message}</span>
      {onRetry ? (
        <button type="button" className="fin-btn is-ghost is-sm" onClick={onRetry}>
          Retry
        </button>
      ) : null}
    </div>
  )
}

export function EmptyState({ title = 'Nothing here yet', message }: { title?: string; message?: string }) {
  return (
    <div className="fin-empty">
      <strong>{title}</strong>
      {message ? <span>{message}</span> : null}
    </div>
  )
}

export function BranchSelect({
  branches,
  value,
  onChange,
  allowAll = false,
  label = 'Branch',
  disabled = false,
}: {
  branches: BranchView[]
  value: number | null
  onChange: (branchId: number | null) => void
  allowAll?: boolean
  label?: string
  disabled?: boolean
}) {
  return (
    <label className="fin-filter">
      <span>{label}</span>
      <select
        className="fin-select"
        value={value === null ? '' : String(value)}
        onChange={(event) => onChange(event.target.value === '' ? null : Number(event.target.value))}
        disabled={disabled}
      >
        {allowAll ? <option value="">All branches</option> : null}
        {!allowAll ? <option value="">Select branch</option> : null}
        {branches.map((branch) => (
          <option key={branch.id} value={branch.id}>
            {branch.name} ({branch.code})
          </option>
        ))}
      </select>
    </label>
  )
}

export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  size = 'md',
}: {
  title: string
  subtitle?: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg'
}) {
  return createPortal(
    <div
      className="fin-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className={`fin-modal is-${size}`} role="dialog" aria-modal="true" aria-label={title}>
        <header className="fin-modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <button type="button" className="fin-icon-btn" onClick={onClose} aria-label="Close dialog">
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="fin-modal-body">{children}</div>
        {footer ? <footer className="fin-modal-foot">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  )
}

export function ConfirmDialog({
  title,
  subtitle,
  children,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'primary',
  busy = false,
  error,
  onConfirm,
  onCancel,
}: {
  title: string
  subtitle?: string
  children: ReactNode
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'primary' | 'danger'
  busy?: boolean
  error?: string | null
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Modal
      title={title}
      subtitle={subtitle}
      onClose={busy ? () => {} : onCancel}
      size="sm"
      footer={
        <>
          <button type="button" className="fin-btn is-ghost" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`fin-btn ${tone === 'danger' ? 'is-danger' : 'is-primary'}`}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? 'Working…' : confirmLabel}
          </button>
        </>
      }
    >
      <div className="fin-confirm-body">{children}</div>
      {error ? <div className="fin-alert is-danger">{error}</div> : null}
    </Modal>
  )
}

export function Pagination({
  page,
  pageCount,
  total,
  onPageChange,
  label = 'items',
}: {
  page: number
  pageCount: number
  total: number
  onPageChange: (page: number) => void
  label?: string
}) {
  const safePageCount = Math.max(1, pageCount)
  const safePage = Math.min(Math.max(1, page), safePageCount)
  return (
    <div className="fin-pagination">
      <span>
        Showing page {safePage} of {safePageCount} · {total} {label}
      </span>
      <div className="fin-pagination-controls">
        <button
          type="button"
          className="fin-btn is-ghost is-sm"
          onClick={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          aria-label="Previous page"
        >
          <ChevronLeft size={16} aria-hidden="true" />
          Prev
        </button>
        <button
          type="button"
          className="fin-btn is-ghost is-sm"
          onClick={() => onPageChange(safePage + 1)}
          disabled={safePage >= safePageCount}
          aria-label="Next page"
        >
          Next
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

export function DailyBarChart({ data }: { data: DailySalesTrend[] }) {
  const maxGross = Math.max(1, ...data.map((day) => day.grossCents))
  return (
    <div className="fin-chart" role="img" aria-label="Daily sales trend chart">
      <div className="fin-chart-scale">
        <span>{formatCentsCompact(maxGross)}</span>
        <span>LKR 0</span>
      </div>
      <div className="fin-chart-scroll">
        <div
          className="fin-chart-cols"
          style={{ gridTemplateColumns: `repeat(${data.length}, minmax(26px, 1fr))` }}
        >
          {data.map((day) => {
            const grossPct = Math.max(2, Math.round((day.grossCents / maxGross) * 100))
            const netPct = Math.max(1, Math.round((day.netCents / maxGross) * 100))
            const tooltip = `${day.date} · Gross ${formatCents(day.grossCents)} · Net ${formatCents(day.netCents)} · ${day.orderCount} tx`
            return (
              <div className="fin-chart-col" key={day.date} title={tooltip}>
                <div className="fin-chart-track">
                  <div className="fin-chart-gross" style={{ height: `${grossPct}%` }} />
                  <div className="fin-chart-net" style={{ height: `${netPct}%` }} />
                </div>
                <span className="fin-chart-label">{day.date.slice(5)}</span>
              </div>
            )
          })}
        </div>
      </div>
      <div className="fin-chart-legend">
        <span>
          <i className="fin-swatch is-gross" /> Gross
        </span>
        <span>
          <i className="fin-swatch is-net" /> Net
        </span>
      </div>
    </div>
  )
}

export interface LedgerRow {
  label: string
  value: string
  hint?: string
  tone?: 'default' | 'positive' | 'negative' | 'total'
}

export function LedgerList({ rows }: { rows: LedgerRow[] }) {
  return (
    <div className="fin-ledger">
      {rows.map((row) => (
        <div className={`fin-ledger-row${row.tone && row.tone !== 'default' ? ` is-${row.tone}` : ''}`} key={row.label}>
          <div>
            <span>{row.label}</span>
            {row.hint ? <small>{row.hint}</small> : null}
          </div>
          <strong>{row.value}</strong>
        </div>
      ))}
    </div>
  )
}
