import { recordAudit } from './audit-service'
import { requirePermission as requireSessionPermission } from './auth-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import {
  assertBranchAccess,
  branchFilterClause,
  requirePermission as requireContextPermission,
  type ActorContext,
} from './rbac-service'

export type KitchenAction = 'start' | 'ready' | 'served' | 'undo'

export interface KitchenLineRecord {
  id: number
  name: string
  quantity: number
  modifier: string | null
  status: string
  sentAt: string | null
  readyAt: string | null
  cancelReason: string | null
  station: string
}

export interface KitchenTicketRecord {
  orderId: number
  orderNo: string
  tableName: string | null
  customerName: string | null
  orderType: string
  note: string | null
  createdAt: string
  lines: KitchenLineRecord[]
}

interface TicketRow {
  id: number
  order_no: string
  order_type: string
  note: string | null
  created_at: string
  table_number: string | null
  customer_name: string | null
  is_kitchen_ticket?: number
}

interface LineRow {
  id: number
  order_id: number
  name: string
  quantity: number
  modifier: string | null
  kitchen_status: string
  cancel_reason: string | null
  sent_at: string | null
  ready_at: string | null
  station: string
}

/**
 * What the kitchen screen may see: no prices, no customer details. Only orders
 * with at least one line in the kitchen, oldest first.
 */
export function getKitchenBoard(actor: ActorContext): KitchenTicketRecord[] {
  requireContextPermission(actor, 'kitchen.view')
  const filter = branchFilterClause('o.branch_id', actor)
  const tickets = sqliteAdapter.query<TicketRow>(
    `SELECT o.id, o.order_no, o.order_type, o.note, o.created_at, t.number AS table_number,
            c.name AS customer_name
       FROM table_orders o
       LEFT JOIN dining_tables t ON t.id = o.table_id
       LEFT JOIN customers c ON c.id = o.customer_id
      WHERE o.status IN ('new', 'preparing', 'ready')
        ${filter.clause ? `AND ${filter.clause}` : ''}
        AND EXISTS (
          SELECT 1 FROM order_lines l
           WHERE l.order_id = o.id AND l.kitchen_status IN ('sent', 'preparing', 'ready')
        )
      ORDER BY o.created_at ASC, o.id ASC`,
    filter.params,
  )
  if (tickets.length === 0) return []

  const lines = sqliteAdapter.query<LineRow>(
    `SELECT l.id, l.order_id, l.name, l.quantity, l.modifier, l.kitchen_status,
            l.cancel_reason, l.sent_at, l.ready_at, l.station
       FROM order_lines l
       JOIN table_orders o ON o.id = l.order_id
      WHERE o.status IN ('new', 'preparing', 'ready')
        AND l.kitchen_status IN ('sent', 'preparing', 'ready', 'cancelled')
      ORDER BY l.sent_at ASC, l.id ASC`,
  )
  const byOrder = new Map<number, KitchenLineRecord[]>()
  for (const line of lines) {
    const list = byOrder.get(line.order_id) ?? []
    list.push({
      id: line.id,
      name: line.name,
      quantity: line.quantity,
      modifier: line.modifier,
      status: line.kitchen_status,
      sentAt: line.sent_at,
      readyAt: line.ready_at,
      cancelReason: line.cancel_reason,
      station: line.station ?? 'kitchen',
    })
    byOrder.set(line.order_id, list)
  }

  return tickets.map((ticket) => ({
    orderId: ticket.id,
    orderNo: ticket.order_no,
    tableName: ticket.table_number,
    customerName: ticket.customer_name,
    orderType: ticket.order_type,
    note: ticket.note,
    createdAt: ticket.created_at,
    lines: byOrder.get(ticket.id) ?? [],
  }))
}

function requireTicket(orderId: number): TicketRow {
  const row = sqliteAdapter.queryOne<TicketRow>(
    `SELECT o.id, o.order_no, o.order_type, o.note, o.created_at, t.number AS table_number,
            c.name AS customer_name, o.is_kitchen_ticket
       FROM table_orders o
       LEFT JOIN dining_tables t ON t.id = o.table_id
       LEFT JOIN customers c ON c.id = o.customer_id
      WHERE o.id = ?`,
    [orderId],
  )
  if (!row) throw new AppError('NOT_FOUND', 'Kitchen ticket not found.')
  return row
}

/**
 * One button per ticket: Start (sent -> preparing), Ready (preparing -> ready),
 * Undo (one step back). Every line of the ticket moves together.
 */
export function advanceKitchenTicket(
  token: unknown,
  orderIdValue: unknown,
  actionValue: unknown,
): KitchenTicketRecord {
  const actor = requireSessionPermission(token, 'kitchen.updateStatus')
  const orderId = typeof orderIdValue === 'number' ? orderIdValue : Number(orderIdValue)
  if (!Number.isInteger(orderId) || orderId <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid ticket id is required.')
  }
  const action = String(actionValue)
  if (action !== 'start' && action !== 'ready' && action !== 'served' && action !== 'undo') {
    throw new AppError('VALIDATION_ERROR', 'Unknown kitchen action.')
  }

  return sqliteAdapter.transaction(() => {
    const ticket = requireTicket(orderId)
    const ticketBranch = sqliteAdapter.queryOne<{ branch_id: number | null }>(
      'SELECT branch_id FROM table_orders WHERE id = ?',
      [orderId],
    )?.branch_id
    assertBranchAccess(actor as ActorContext, ticketBranch)
    const counts = sqliteAdapter.queryOne<{
      sent: number
      preparing: number
      ready: number
      recentlyServed: number
    }>(
      `SELECT
         COALESCE(SUM(CASE WHEN kitchen_status = 'sent' THEN 1 ELSE 0 END), 0) AS sent,
         COALESCE(SUM(CASE WHEN kitchen_status = 'preparing' THEN 1 ELSE 0 END), 0) AS preparing,
         COALESCE(SUM(CASE WHEN kitchen_status = 'ready' THEN 1 ELSE 0 END), 0) AS ready,
         COALESCE(SUM(CASE WHEN kitchen_status = 'served'
                            AND served_at >= datetime('now', '-10 seconds')
                           THEN 1 ELSE 0 END), 0) AS recentlyServed
       FROM order_lines WHERE order_id = ?`,
      [orderId],
    ) ?? { sent: 0, preparing: 0, ready: 0, recentlyServed: 0 }

    if (action === 'start') {
      if (counts.sent === 0) throw new AppError('VALIDATION_ERROR', 'Nothing to start on this ticket.')
      sqliteAdapter.execute(
        `UPDATE order_lines SET kitchen_status = 'preparing'
          WHERE order_id = ? AND kitchen_status = 'sent'`,
        [orderId],
      )
      sqliteAdapter.execute(
        `UPDATE table_orders SET status = 'preparing', updated_at = datetime('now')
          WHERE id = ? AND status = 'new'`,
        [orderId],
      )
    } else if (action === 'ready') {
      if (counts.preparing === 0) throw new AppError('VALIDATION_ERROR', 'Nothing to mark ready.')
      sqliteAdapter.execute(
        `UPDATE order_lines SET kitchen_status = 'ready', ready_at = datetime('now')
          WHERE order_id = ? AND kitchen_status = 'preparing'`,
        [orderId],
      )
    } else if (action === 'served') {
      if (counts.ready === 0) throw new AppError('VALIDATION_ERROR', 'Nothing ready to hand over.')
      sqliteAdapter.execute(
        `UPDATE order_lines SET kitchen_status = 'served', served_at = datetime('now')
          WHERE order_id = ? AND kitchen_status = 'ready'`,
        [orderId],
      )
    } else {
      // Undo is only honoured for 10 seconds after the last action.
      if (counts.recentlyServed > 0) {
        sqliteAdapter.execute(
          `UPDATE order_lines SET kitchen_status = 'ready', served_at = NULL
            WHERE order_id = ? AND kitchen_status = 'served'
              AND served_at >= datetime('now', '-10 seconds')`,
          [orderId],
        )
      } else if (counts.ready > 0) {
        sqliteAdapter.execute(
          `UPDATE order_lines SET kitchen_status = 'preparing', ready_at = NULL
            WHERE order_id = ? AND kitchen_status = 'ready'`,
          [orderId],
        )
      } else if (counts.preparing > 0) {
        sqliteAdapter.execute(
          `UPDATE order_lines SET kitchen_status = 'sent'
            WHERE order_id = ? AND kitchen_status = 'preparing'`,
          [orderId],
        )
      } else {
        throw new AppError('VALIDATION_ERROR', 'Nothing to undo on this ticket.')
      }
    }

    const outstanding = sqliteAdapter.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM order_lines
        WHERE order_id = ? AND kitchen_status IN ('sent', 'preparing')`,
      [orderId],
    )!.count
    const readyCount = sqliteAdapter.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM order_lines WHERE order_id = ? AND kitchen_status = 'ready'`,
      [orderId],
    )!.count
    const activeCount = sqliteAdapter.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM order_lines
        WHERE order_id = ? AND kitchen_status IN ('sent', 'preparing', 'ready')`,
      [orderId],
    )!.count
    if (activeCount === 0) {
      if (ticket.is_kitchen_ticket === 1) {
        // A POS kitchen ticket is not a bill: close it when the food is out.
        sqliteAdapter.execute(
          `UPDATE table_orders
              SET status = 'completed', completed_at = datetime('now'), updated_at = datetime('now')
            WHERE id = ?`,
          [orderId],
        )
      } else {
        // Everything was handed over or cancelled: leave it ready for the waiter.
        sqliteAdapter.execute(
          `UPDATE table_orders SET status = 'ready', updated_at = datetime('now')
            WHERE id = ? AND status IN ('new', 'preparing')`,
          [orderId],
        )
      }
    } else if (readyCount > 0 && outstanding === 0) {
      sqliteAdapter.execute(
        `UPDATE table_orders SET status = 'ready', updated_at = datetime('now')
          WHERE id = ? AND status IN ('new', 'preparing')`,
        [orderId],
      )
    } else {
      sqliteAdapter.execute(
        `UPDATE table_orders SET status = 'preparing', updated_at = datetime('now')
          WHERE id = ? AND status = 'ready'`,
        [orderId],
      )
    }
    sqliteAdapter.execute(`UPDATE table_orders SET updated_at = datetime('now') WHERE id = ?`, [orderId])

    recordAudit({
      userId: actor.userId,
      action: `kitchen.ticket_${action}`,
      module: 'kitchen',
      recordRef: `order:${orderId}`,
      after: { orderNo: ticket.order_no, table: ticket.table_number },
    })

    return getKitchenBoard(actor).find((item) => item.orderId === orderId) ?? {
      orderId: ticket.id,
      orderNo: ticket.order_no,
      tableName: ticket.table_number,
      customerName: ticket.customer_name,
      orderType: ticket.order_type,
      note: ticket.note,
      createdAt: ticket.created_at,
      lines: [],
    }
  })
}
