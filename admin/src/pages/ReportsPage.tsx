import { useEffect, useState } from 'react'
import { api, money } from '../api'

interface DayRow {
  day: string
  sales: number
  total_cents: string | number
}

interface BranchRow {
  branch_id: string
  branch_code: string
  branch_name: string
  sales: number
  total_cents: string | number
}

interface ItemRow {
  product_uid: string
  name: string
  quantity: string | number
  total_cents: string | number
}

interface PaymentRow {
  payment_method: string
  sales: number
  total_cents: string | number
}

interface DuplicateRow {
  receipt_no: string
  copies: number
  branch_ids: string[]
  first_seen_at: string
  last_seen_at: string
}

interface ReportData {
  summary: { sales: number; total_cents: string | number }
  days: DayRow[]
  branches: BranchRow[]
  items: ItemRow[]
  payments: PaymentRow[]
  duplicates: DuplicateRow[]
}

export function ReportsPage() {
  const [data, setData] = useState<ReportData | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const [summary, days, branches, items, payments, duplicates] = await Promise.all([
          api<{ summary: { sales: number; total_cents: string | number } }>('/v1/admin/reports/summary'),
          api<{ rows: DayRow[] }>('/v1/admin/reports/sales-by-day'),
          api<{ rows: BranchRow[] }>('/v1/admin/reports/sales-by-branch'),
          api<{ rows: ItemRow[] }>('/v1/admin/reports/sales-by-item'),
          api<{ rows: PaymentRow[] }>('/v1/admin/reports/sales-by-payment-type'),
          api<{ rows: DuplicateRow[] }>('/v1/admin/reports/duplicate-receipts'),
        ])
        if (!active) return
        setData({
          summary: summary.summary ?? { sales: 0, total_cents: 0 },
          days: days.rows,
          branches: branches.rows,
          items: items.rows,
          payments: payments.rows,
          duplicates: duplicates.rows,
        })
        setError(null)
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load reports')
      }
    })()
    return () => {
      active = false
    }
  }, [])

  if (!data) {
    return (
      <section>
        <h2>Reports</h2>
        {error ? <div className="error">{error}</div> : <p className="muted">Loading...</p>}
      </section>
    )
  }

  return (
    <section>
      <h2>Reports</h2>
      {error ? <div className="error">{error}</div> : null}
      <div className="cards-row">
        <div className="stat-card">
          <span className="muted">Total sales</span>
          <strong>{data.summary.sales}</strong>
        </div>
        <div className="stat-card">
          <span className="muted">Sales value</span>
          <strong>{money(data.summary.total_cents)}</strong>
        </div>
      </div>

      <h3>Sales by day</h3>
      <ReportTable
        headers={['Day', 'Sales', 'Value']}
        rows={data.days.map((row) => [row.day, String(row.sales), money(row.total_cents)])}
      />

      <h3>Sales by branch</h3>
      <ReportTable
        headers={['Branch', 'Sales', 'Value']}
        rows={data.branches.map((row) => [
          `${row.branch_code} — ${row.branch_name}`,
          String(row.sales),
          money(row.total_cents),
        ])}
      />

      <h3>Sales by item</h3>
      <ReportTable
        headers={['Item', 'Quantity', 'Value']}
        rows={data.items.map((row) => [row.name || row.product_uid, String(row.quantity), money(row.total_cents)])}
      />

      <h3>Sales by payment type</h3>
      <ReportTable
        headers={['Payment type', 'Sales', 'Value']}
        rows={data.payments.map((row) => [row.payment_method, String(row.sales), money(row.total_cents)])}
      />

      <h3>Repeated receipt numbers</h3>
      <ReportTable
        headers={['Receipt number', 'Copies', 'Branches', 'First seen', 'Last seen']}
        rows={data.duplicates.map((row) => [
          row.receipt_no,
          String(row.copies),
          row.branch_ids.join(', '),
          row.first_seen_at,
          row.last_seen_at,
        ])}
        empty="No repeated receipt numbers found."
      />
    </section>
  )
}

function ReportTable({
  headers,
  rows,
  empty = 'No data yet.',
}: {
  headers: string[]
  rows: string[][]
  empty?: string
}) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {headers.map((header) => (
              <th key={header}>{header}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={headers.length} className="muted">
                {empty}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={row[0] + row.join('|')}>
                {row.map((cell, index) => (
                  <td key={index}>{cell}</td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  )
}
