import { useEffect, useMemo, useState } from 'react'

import { AppIcon } from '../../components/common/AppIcon'
import { loadTables } from '../tables/services/tablesApi'
import type { TableOrderRecord } from '../tables/types'
import type { AuthIdentity } from '../../types/electron-api'
import './reports.css'

interface ReportsPageProps {
  token: string | null
  identity: AuthIdentity | null
}

type RangeKey = 'today' | '7d' | '30d' | 'all'

interface SalesRow { label: string; orders: number; revenue: number }

const DEMO_SALES: SalesRow[] = [
  { label: 'Dine-in', orders: 48, revenue: 186400 },
  { label: 'Takeaway', orders: 23, revenue: 62400 },
  { label: 'Delivery', orders: 15, revenue: 51800 },
]

const DEMO_TOP_ITEMS = [
  { name: 'Chicken Biriyani', qty: 34, revenue: 44200 },
  { name: 'Chicken Fried Rice', qty: 28, revenue: 33600 },
  { name: 'Seafood Cheese Kottu', qty: 19, revenue: 36100 },
  { name: 'Fish Roll', qty: 41, revenue: 12300 },
  { name: 'Spiced Iced Coffee', qty: 26, revenue: 15600 },
]

function formatLkr(amount: number): string {
  return `LKR ${amount.toLocaleString(undefined, { maximumFractionDigits: 0 })}`
}

function parseUtc(iso: string): Date {
  // Ensure dates from SQLite (datetime('now') without TZ) are treated as UTC
  // SQLite stores: "2026-12-09 08:30:00" - must add Z to treat as UTC
  // Also handle already-ISO strings with Z suffix
  const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T')
  return new Date(normalized + (normalized.endsWith('Z') ? '' : 'Z'))
}

function inRange(iso: string, range: RangeKey): boolean {
  if (range === 'all') return true
  const t = parseUtc(iso).getTime()
  if (Number.isNaN(t)) return true
  const now = Date.now()
  const days = range === 'today' ? 1 : range === '7d' ? 7 : 30
  return t >= now - days * 24 * 60 * 60 * 1000
}

export function ReportsPage({ token, identity }: ReportsPageProps) {
  const [range, setRange] = useState<RangeKey>('7d')
  const [orders, setOrders] = useState<TableOrderRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [source, setSource] = useState<'live' | 'demo'>('demo')

  useEffect(() => {
    let active = true
    void (async () => {
      setLoading(true)
      try {
        const snapshot = await loadTables(token)
        if (!active) return
        setOrders(snapshot.orders)
        setSource(token ? 'live' : 'demo')
      } catch {
        if (!active) return
        setOrders([])
        setSource('demo')
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => { active = false }
  }, [token])

  const filteredOrders = useMemo(
    () => orders.filter((o) => inRange(o.completedAt ?? o.createdAt, range)),
    [orders, range],
  )

  const summary = useMemo(() => {
    if (filteredOrders.length === 0) {
      if (source === 'demo') {
        const revenue = DEMO_SALES.reduce((s, r) => s + r.revenue, 0)
        const count = DEMO_SALES.reduce((s, r) => s + r.orders, 0)
        return { revenue, count, avg: count ? revenue / count : 0, reservations: 0 }
      }
      return { revenue: 0, count: 0, avg: 0, reservations: 0 }
    }
    const revenue = filteredOrders.reduce((sum, order) => {
      const linesTotal = order.lines.reduce((lineSum, line) => lineSum + line.unitPrice * line.quantity, 0)
      return sum + linesTotal + order.serviceCharge + order.taxAmount - order.discountAmount
    }, 0)
    const count = filteredOrders.length
    return { revenue, count, avg: count ? revenue / count : 0, reservations: 0 }
  }, [filteredOrders, source])

  const statusRows = useMemo(() => {
    const src = filteredOrders.length > 0 ? filteredOrders : []
    if (src.length === 0) {
      return source === 'demo'
        ? [
            { status: 'Completed', count: 52 }, { status: 'Preparing', count: 8 },
            { status: 'New', count: 5 }, { status: 'Cancelled', count: 3 },
          ]
        : []
    }
    const map = new Map<string, number>()
    for (const o of src) map.set(o.status, (map.get(o.status) ?? 0) + 1)
    return Array.from(map.entries()).map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count)
  }, [filteredOrders, source])

  const maxStatus = Math.max(1, ...statusRows.map((r) => r.count))

  const canSeeBusiness =
    identity === null ||
    identity.permissions.includes('reports.viewBranch') ||
    identity.permissions.includes('reports.viewAll')

  if (!canSeeBusiness) {
    return (
      <div className="reports-page">
        <header className="reports-header">
          <div>
            <h1>My shift</h1>
            <p>
              Signed in as {identity?.fullName}. You can see your own shift only; business
              reports need a manager.
            </p>
          </div>
        </header>
        <section className="reports-card">
          <div className="reports-card-head">
            <h2>Shift summary</h2>
          </div>
          <p className="reports-muted">
            Your shift totals will appear here once shift closing is enabled.
          </p>
        </section>
      </div>
    )
  }

  return (
    <div className="reports-page">
      <header className="reports-header">
        <div>
          <h1>Reports & Analytics</h1>
          <p>
            Operational summary for sales, orders, and performance.
            {identity ? ` Signed in as ${identity.fullName}.` : ' Preview mode.'}
            {' '}Source: {source === 'live' ? 'live data' : 'demo data'}.
          </p>
        </div>
        <div className="reports-controls">
          <label className="reports-range">
            <span>Range</span>
            <select value={range} onChange={(e) => setRange(e.target.value as RangeKey)}>
              <option value="today">Today</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="all">All time</option>
            </select>
          </label>
        </div>
      </header>

      {loading ? (
        <div className="reports-loading"><AppIcon name="refresh" size={18} /> Loading reports...</div>
      ) : (
        <>
          <section className="reports-stats" aria-label="Report summary">
            <div className="reports-stat"><span>Revenue</span><strong>{formatLkr(summary.revenue)}</strong></div>
            <div className="reports-stat"><span>Orders</span><strong>{summary.count}</strong></div>
            <div className="reports-stat"><span>Avg. order</span><strong>{formatLkr(summary.avg)}</strong></div>
            <div className="reports-stat"><span>Status</span><strong>{source === 'live' ? 'Live' : 'Demo'}</strong></div>
          </section>

          <div className="reports-grid">
            <section className="reports-card">
              <div className="reports-card-head"><h2>Sales by channel</h2></div>
              <table className="reports-table">
                <thead><tr><th>Channel</th><th>Orders</th><th>Revenue</th></tr></thead>
                <tbody>
                  {source === 'demo' ? (
                    DEMO_SALES.map((row) => (
                      <tr key={row.label}><td>{row.label}</td><td>{row.orders}</td><td>{formatLkr(row.revenue)}</td></tr>
                    ))
                  ) : (
                    <tr><td colSpan={3} className="reports-muted">No sales recorded yet.</td></tr>
                  )}
                </tbody>
              </table>
            </section>

            <section className="reports-card">
              <div className="reports-card-head"><h2>Order status</h2></div>
              <div className="reports-bars">
                {statusRows.map((row) => (
                  <div className="reports-bar-row" key={row.status}>
                    <div className="reports-bar-meta"><span>{row.status}</span><strong>{row.count}</strong></div>
                    <div className="reports-bar-track">
                      <div className="reports-bar-fill" style={{ width: `${(row.count / maxStatus) * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="reports-card reports-card-wide">
              <div className="reports-card-head">
                <h2>Top items</h2>
                <span className="reports-muted">{source === 'demo' ? 'Demo ranking' : 'Live data pending'}</span>
              </div>
              <table className="reports-table">
                <thead><tr><th>Item</th><th>Qty sold</th><th>Revenue</th></tr></thead>
                <tbody>
                  {source === 'demo' ? (
                    DEMO_TOP_ITEMS.map((item) => (
                      <tr key={item.name}><td>{item.name}</td><td>{item.qty}</td><td>{formatLkr(item.revenue)}</td></tr>
                    ))
                  ) : (
                    <tr><td colSpan={3} className="reports-muted">No item ranking available yet.</td></tr>
                  )}
                </tbody>
              </table>
            </section>
          </div>
        </>
      )}
    </div>
  )
}
