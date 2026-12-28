import { sqliteAdapter } from './database-adapter'
import { branchFilterClause, requirePermission, type ActorContext } from './rbac-service'
import { getSettings } from './settings-service'
import { getSyncStatus } from './sync-service'

export interface LowStockItem {
  id: number
  name: string
  unit: string
  stockQty: number
  reorderLevel: number
}

export interface OperationsSnapshot {
  generatedAt: string
  openOrders: number
  lateTickets: number
  occupiedTables: number
  todaySalesCents: number
  todayOrderCount: number
  lowStock: LowStockItem[]
  sync: {
    enabled: boolean
    connected: boolean
    pendingCount: number
    lastError: string | null
  }
}

/** SQLite stores UTC without a zone marker. */
function toSqliteTime(iso: string): string {
  return iso.slice(0, 19).replace('T', ' ')
}

/**
 * Midnight-to-midnight in the configured time zone (Asia/Colombo today), as
 * UTC strings comparable with datetime('now') values.
 */
function localDayRange(timeZone: string): { start: string; end: string } {
  const dayKey = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
  // Offset of the zone at noon (handles DST if the zone ever has it).
  const noonUtc = Date.parse(`${dayKey}T12:00:00Z`)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(noonUtc))
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? '12')
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? '00')
  let offsetMinutes = hour * 60 + minute - 12 * 60
  if (offsetMinutes > 12 * 60) offsetMinutes -= 24 * 60
  if (offsetMinutes < -12 * 60) offsetMinutes += 24 * 60
  const startMs = Date.parse(`${dayKey}T00:00:00Z`) - offsetMinutes * 60_000
  return {
    start: toSqliteTime(new Date(startMs).toISOString()),
    end: toSqliteTime(new Date(startMs + 24 * 60 * 60 * 1000).toISOString()),
  }
}

/** Everything the manager home needs, in one round trip. */
export function getOperationsSnapshot(actor: ActorContext): OperationsSnapshot {
  requirePermission(actor, 'operations.view')
  const settings = getSettings()
  const timeZone =
    typeof settings['localization.timezone'] === 'string'
      ? settings['localization.timezone']
      : 'Asia/Colombo'
  const { start, end } = localDayRange(timeZone)
  const lateMinutes =
    typeof settings['kitchen.lateMinutes'] === 'number' ? settings['kitchen.lateMinutes'] : 15

  const orderFilter = branchFilterClause('branch_id', actor)
  const openOrders = sqliteAdapter.queryOne<{ count: number }>(
    `SELECT COUNT(*) AS count FROM table_orders
      WHERE status IN ('new', 'preparing', 'ready') AND is_kitchen_ticket = 0
      ${orderFilter.clause ? `AND ${orderFilter.clause}` : ''}`,
    orderFilter.params,
  )!.count

  const lateTickets = sqliteAdapter.queryOne<{ count: number }>(
    `SELECT COUNT(*) AS count FROM table_orders o
      WHERE o.status IN ('new', 'preparing', 'ready')
        AND EXISTS (
          SELECT 1 FROM order_lines l
           WHERE l.order_id = o.id
             AND l.kitchen_status IN ('sent', 'preparing')
             AND l.sent_at <= datetime('now', ?)
        )`,
    [`-${lateMinutes} minutes`],
  )!.count

  const occupiedTables = sqliteAdapter.queryOne<{ count: number }>(
    `SELECT COUNT(*) AS count FROM dining_tables WHERE status = 'occupied'`,
  )!.count

  const saleFilter = branchFilterClause('branch_id', actor)
  const posToday = sqliteAdapter.queryOne<{ count: number; total: number }>(
    `SELECT COUNT(*) AS count, COALESCE(SUM(total_cents), 0) AS total
       FROM pos_sales WHERE created_at >= ? AND created_at < ?
       ${saleFilter.clause ? `AND ${saleFilter.clause}` : ''}`,
    [start, end, ...saleFilter.params],
  )!
  const tableFilter = branchFilterClause('o.branch_id', actor)
  const tableToday = sqliteAdapter.queryOne<{ count: number; total: number }>(
    `SELECT COUNT(*) AS count, COALESCE(SUM(
        (SELECT COALESCE(SUM(unit_price_cents * quantity), 0) FROM order_lines WHERE order_id = o.id)
        + o.service_charge_cents + o.tax_amount_cents - o.discount_amount_cents
      ), 0) AS total
       FROM table_orders o
      WHERE o.payment_status = 'paid' AND o.created_at >= ? AND o.created_at < ?
      ${tableFilter.clause ? `AND ${tableFilter.clause}` : ''}`,
    [start, end, ...tableFilter.params],
  )!

  const stockFilter = branchFilterClause('branch_id', actor)
  const lowStock = sqliteAdapter
    .query<{ id: number; name: string; unit: string; stock_qty: number; reorder_level: number }>(
      `SELECT id, name, unit, stock_qty, reorder_level
         FROM inventory_items
        WHERE stock_tracked = 1 AND stock_qty <= reorder_level
        ${stockFilter.clause ? `AND ${stockFilter.clause}` : ''}
        ORDER BY stock_qty ASC, name COLLATE NOCASE ASC
        LIMIT 20`,
      stockFilter.params,
    )
    .map((row) => ({
      id: row.id,
      name: row.name,
      unit: row.unit,
      stockQty: row.stock_qty,
      reorderLevel: row.reorder_level,
    }))

  const sync = getSyncStatus()
  return {
    generatedAt: new Date().toISOString(),
    openOrders,
    lateTickets,
    occupiedTables,
    todaySalesCents: posToday.total + tableToday.total,
    todayOrderCount: posToday.count + tableToday.count,
    lowStock,
    sync: {
      enabled: sync.enabled,
      connected: sync.connected,
      pendingCount: sync.pendingCount,
      lastError: sync.lastError,
    },
  }
}
