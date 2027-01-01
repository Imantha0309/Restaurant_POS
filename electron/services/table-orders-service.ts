import { createHash } from 'node:crypto'

import { recordAudit } from './audit-service'
import { appendShiftCashMovement, findOpenShiftForCashier } from './cash-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { deductKitchenLines, resolveProductId, restoreDeductedLines } from './inventory-deduction-service'
import { findProductForSale } from './products-service'
import { computeTotals, ratesFromSettings } from '../shared/billing'
import { getSettings } from './settings-service'
import { nextOrderNo as nextDocumentOrderNo } from './numbering'
import { isPolicyEnabled } from './policy-service'
import {
  assertBranchAccess,
  getAccessibleBranchIds,
  resolveWriteBranchId,
  type ActorContext,
} from './rbac-service'
import {
  assertTableOperationAccess,
  getActiveOrderRow,
  getTableRow,
  isActiveOrderStatus,
  readOrder,
  readSnapshot,
  readSplits,
  recordTableActivity,
  requireTablesActor,
} from './tables-shared'
import type {
  OrderStatus,
  SplitBillInput,
  SplitInput,
  TableOrderRecord,
  TablesSnapshot,
  UnmergeResult,
} from './tables-types'

interface OrderRow {
  id: number
  order_no: string
  table_id: number | null
  customer_id: number | null
  reservation_id: number | null
  status: OrderStatus
  payment_status: string
  payment_method: string | null
  branch_id: number | null
  discount_amount_cents: number
  service_charge_cents: number
  tax_amount_cents: number
  is_split: number
  merged_into_order_id: number | null
  bill_requested_at?: string | null
}

interface LineRow {
  id: number
  order_id: number
  name: string
  unit_price_cents: number
  quantity: number
  modifier: string | null
  image_ref: string | null
  sort_order: number
  kitchen_status: string
}

function objectInput(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be an object.`)
  }
  return value as Record<string, unknown>
}

function integer(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a whole number.`)
  }
  return value
}

function optionalInteger(value: unknown, label: string): number | null {
  if (value === null || value === undefined || value === '') return null
  return integer(value, label)
}

function text(value: unknown, label: string, required = true): string {
  if (typeof value !== 'string') {
    if (!required && (value === null || value === undefined)) return ''
    throw new AppError('VALIDATION_ERROR', `${label} must be text.`)
  }
  const trimmed = value.trim()
  if (required && trimmed.length === 0) {
    throw new AppError('VALIDATION_ERROR', `${label} is required.`)
  }
  return trimmed
}

/** Validate a rupee amount and return integer cents in a single conversion.
 *  Avoids the double rupees->cents->rupees->cents round trip that can drift
 *  by a cent on fractional values. */
function centsFromRupees(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a non-negative number.`)
  }
  const cents = Math.round(value * 100)
  if (!Number.isSafeInteger(cents)) {
    throw new AppError('VALIDATION_ERROR', `${label} is out of range.`)
  }
  return cents
}

function getOrderRecord(orderId: number): TableOrderRecord | undefined {
  return readOrder(orderId)
}

function nextOrderNo(): string {
  return nextDocumentOrderNo()
}

function getRawOrder(orderId: number): OrderRow | undefined {
  return sqliteAdapter.queryOne<OrderRow>(
    `SELECT id, order_no, table_id, customer_id, reservation_id, status, payment_status,
            payment_method, branch_id, discount_amount_cents, service_charge_cents, tax_amount_cents,
            is_split, merged_into_order_id, bill_requested_at
       FROM table_orders WHERE id = ?`,
    [orderId],
  )
}

/**
 * Bill total in cents: live lines plus saved service charge, tax and discount.
 * This is the same total splitBill uses; cancelled lines remain part of the
 * saved bill until the order is cancelled.
 */
function orderTotalCents(orderId: number): number {
  const lines = sqliteAdapter.queryOne<{ total: number }>(
    `SELECT COALESCE(SUM(unit_price_cents * quantity), 0) AS total FROM order_lines WHERE order_id = ?`,
    [orderId],
  )!.total
  const order = sqliteAdapter.queryOne<{
    service_charge_cents: number
    tax_amount_cents: number
    discount_amount_cents: number
  }>(
    `SELECT service_charge_cents, tax_amount_cents, discount_amount_cents FROM table_orders WHERE id = ?`,
    [orderId],
  )!
  return lines + order.service_charge_cents + order.tax_amount_cents - order.discount_amount_cents
}

function paymentTotalsCents(orderId: number): { paidCents: number; distinctMethods: string[] } {
  const row = sqliteAdapter.queryOne<{ paid: number }>(
    `SELECT COALESCE(SUM(amount_cents), 0) AS paid FROM table_order_payments WHERE order_id = ?`,
    [orderId],
  )!
  const methods = sqliteAdapter
    .query<{ payment_method: string }>(
      'SELECT DISTINCT payment_method FROM table_order_payments WHERE order_id = ? ORDER BY payment_method',
      [orderId],
    )
    .map((entry) => entry.payment_method)
  return { paidCents: row.paid, distinctMethods: methods }
}

function derivedPaymentMethod(methods: string[]): string | null {
  if (methods.length === 0) return null
  return methods.length === 1 ? methods[0]! : 'split'
}

type OrderPaymentStatus = 'unpaid' | 'partial' | 'paid'

function statusForAmounts(paidCents: number, totalCents: number): OrderPaymentStatus {
  if (paidCents <= 0) return 'unpaid'
  if (totalCents > 0 && paidCents >= totalCents) return 'paid'
  return 'partial'
}

/**
 * Recompute and persist an order's payment status from its captured payment
 * rows. Caller owns the transaction. `refundedCents` is subtracted by callers
 * that reopen an order after a refund.
 */
function syncOrderPaymentState(orderId: number, refundedCents = 0): OrderPaymentStatus {
  const totalCents = orderTotalCents(orderId)
  const { paidCents, distinctMethods } = paymentTotalsCents(orderId)
  const netPaid = Math.max(0, paidCents - refundedCents)
  const status = statusForAmounts(netPaid, totalCents)
  const method = netPaid > 0 ? derivedPaymentMethod(distinctMethods) : null
  sqliteAdapter.execute(
    `UPDATE table_orders SET payment_status = ?, payment_method = ?,
            updated_at = datetime('now') WHERE id = ?`,
    [status, method, orderId],
  )
  return status
}

function refundedCentsForOrder(orderId: number): number {
  return sqliteAdapter.queryOne<{ total: number }>(
    'SELECT COALESCE(SUM(amount_cents), 0) AS total FROM refunds WHERE order_id = ?',
    [orderId],
  )!.total
}

interface MergeRow {
  id: number
  merge_no: string
  primary_table_id: number
  order_id: number
  status: string
  closed_at: string | null
}

function assertActiveOrder(order: OrderRow | undefined): OrderRow {
  if (!order) throw new AppError('NOT_FOUND', 'Order was not found.')
  if (!isActiveOrderStatus(order.status)) {
    throw new AppError('VALIDATION_ERROR', 'This order is no longer active.')
  }
  if (order.merged_into_order_id !== null) {
    throw new AppError('VALIDATION_ERROR', 'This order was merged into another order.')
  }
  return order
}

const DEFAULT_SPLIT_LABELS = ['Guest A', 'Guest B', 'Guest C', 'Guest D', 'Guest E', 'Guest F']

function parseSplitInput(value: unknown): SplitInput[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 6) {
    throw new AppError('VALIDATION_ERROR', 'Choose between 2 and 6 bills.')
  }
  return value.map((entry) => {
    const input = objectInput(entry, 'Bill split')
    if (!Array.isArray(input.lines) || input.lines.length === 0) {
      throw new AppError('VALIDATION_ERROR', 'Each bill must include at least one item.')
    }
    return {
      customerLabel: text(input.customerLabel, 'Bill name'),
      lines: input.lines.map((lineValue) => {
        const line = objectInput(lineValue, 'Split line')
        return {
          lineId: integer(line.lineId, 'Line id'),
          quantity: integer(line.quantity, 'Quantity'),
        }
      }),
    }
  })
}

function parseEqualSplitInput(value: Record<string, unknown>) {
  const count = integer(value.count, 'Split count')
  if (count < 2 || count > 6) {
    throw new AppError('VALIDATION_ERROR', 'Choose between 2 and 6 bills.')
  }
  const labels = Array.isArray(value.labels)
    ? value.labels.map((label, index) => text(label, `Bill ${index + 1} name`))
    : DEFAULT_SPLIT_LABELS.slice(0, count)
  if (labels.length !== count) {
    throw new AppError('VALIDATION_ERROR', 'Provide one label for each bill.')
  }
  return { mode: 'equal' as const, count, labels }
}

function parseCustomSplitInput(value: Record<string, unknown>) {
  if (!Array.isArray(value.splits) || value.splits.length < 2 || value.splits.length > 6) {
    throw new AppError('VALIDATION_ERROR', 'Choose between 2 and 6 bills.')
  }
  return {
    mode: 'custom' as const,
    splits: value.splits.map((entry) => {
      const input = objectInput(entry, 'Bill split')
      const rawAmount = input.amount
      if (typeof rawAmount !== 'number' || !Number.isFinite(rawAmount) || rawAmount < 0) {
        throw new AppError('VALIDATION_ERROR', 'Amount must be a non-negative number.')
      }
      return {
        customerLabel: text(input.customerLabel, 'Bill name'),
        amount: rawAmount,
      }
    }),
  }
}

function parseSplitBillInput(value: unknown): SplitBillInput {
  if (Array.isArray(value)) return parseSplitInput(value)
  const input = objectInput(value, 'Bill split')
  if (input.mode === 'equal') return parseEqualSplitInput(input)
  if (input.mode === 'custom') return parseCustomSplitInput(input)
  if (Array.isArray(input.splits) && input.splits.length > 0 && typeof (input.splits[0] as Record<string, unknown>)?.amount === 'number') {
    return parseCustomSplitInput(input)
  }
  throw new AppError('VALIDATION_ERROR', 'Choose a valid split mode.')
}

function distributeCents(totalCents: number, count: number): number[] {
  const base = Math.floor(totalCents / count)
  let remainder = totalCents - base * count
  return Array.from({ length: count }, () => {
    const extra = remainder > 0 ? 1 : 0
    if (remainder > 0) remainder -= 1
    return base + extra
  })
}

export function getTableOrdersSnapshot(token: unknown): TablesSnapshot {
  const actor = requireTablesActor(token, 'tables.view')
  return readSnapshot(getAccessibleBranchIds(actor))
}

export function openTableOrder(token: unknown, value: unknown): TableOrderRecord {
  const actor = requireTablesActor(token, 'tables.operate')
  const input = objectInput(value, 'Order')
  const tableId = integer(input.tableId, 'Table id')
  const customerId = optionalInteger(input.customerId, 'Customer id')
  const reservationId = optionalInteger(input.reservationId, 'Reservation id')
  const requestedGuests = optionalInteger(input.guests, 'Guests')
  const note = text(input.note, 'Note', false) || null

  return sqliteAdapter.transaction(() => {
    const table = getTableRow(tableId)
    if (!table) throw new AppError('NOT_FOUND', 'Table was not found.')
    assertTableOperationAccess(actor, tableId)
    if (getActiveOrderRow(tableId)) {
      throw new AppError('VALIDATION_ERROR', `${table.number} already has an active order.`)
    }
    if (table.status !== 'available' && table.status !== 'reserved' && table.status !== 'occupied') {
      throw new AppError('VALIDATION_ERROR', `${table.number} cannot open an order in its current state.`)
    }
    if (customerId !== null) {
      const customer = sqliteAdapter.queryOne<{ id: number }>('SELECT id FROM customers WHERE id = ?', [
        customerId,
      ])
      if (!customer) throw new AppError('NOT_FOUND', 'Customer was not found.')
    }

    const reservation =
      reservationId === null
        ? undefined
        : sqliteAdapter.queryOne<{ guests: number }>('SELECT guests FROM reservations WHERE id = ?', [
            reservationId,
          ])
    const guests = requestedGuests ?? (table.guests > 0 ? table.guests : reservation?.guests ?? 1)
    if (guests < 1 || guests > table.seats) {
      throw new AppError('VALIDATION_ERROR', `Guests must be between 1 and ${table.seats}.`)
    }

    const orderNo = nextOrderNo()
    const created = sqliteAdapter.execute(
      `INSERT INTO table_orders
        (order_no, table_id, customer_id, reservation_id, order_type, status, payment_status,
         cashier_user_id, cashier_name, note, branch_id)
       VALUES (?, ?, ?, ?, 'dine_in', 'new', 'unpaid', ?, ?, ?, ?)`,
      [orderNo, tableId, customerId, reservationId, actor.userId, actor.fullName || null, note, resolveWriteBranchId(actor)],
    )
    sqliteAdapter.execute(
      `UPDATE dining_tables
          SET status = 'occupied', occupancy_started_at = datetime('now'), guests = ?,
              last_order_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?`,
      [guests, tableId],
    )
    if (reservationId !== null) {
      sqliteAdapter.execute(
        `UPDATE reservations SET status = 'seated', updated_at = datetime('now') WHERE id = ?`,
        [reservationId],
      )
    }
    recordTableActivity(
      tableId,
      'order_opened',
      table.status,
      'occupied',
      { orderNo },
      actor,
      created.lastInsertRowid,
    )
    return getOrderRecord(created.lastInsertRowid)!
  })
}

const STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  new: ['preparing', 'ready', 'completed', 'cancelled'],
  preparing: ['ready', 'completed', 'cancelled'],
  ready: ['completed', 'cancelled'],
  completed: ['refunded'],
  cancelled: [],
  refunded: [],
  merged: [],
}

export function advanceOrderStatus(token: unknown, orderIdValue: unknown, nextValue: unknown, reasonValue?: unknown): TableOrderRecord {
  const orderId = integer(orderIdValue, 'Order id')
  const next = text(nextValue, 'Order status').toLowerCase() as OrderStatus
  // Taking payment is its own permission; everything else is table service.
  const actor = requireTablesActor(token, next === 'completed' ? 'payments.take' : 'tables.operate')
  const reason =
    reasonValue === undefined ? null : text(reasonValue, 'Reason', false).slice(0, 500) || null
  return sqliteAdapter.transaction(() => {
    const order = assertActiveOrder(getRawOrder(orderId))
    const orderBranch = sqliteAdapter.queryOne<{ branch_id: number | null }>(
      'SELECT branch_id FROM table_orders WHERE id = ?',
      [orderId],
    )?.branch_id
    assertBranchAccess(actor as ActorContext, orderBranch)
    // Settling happens at the counter, so payment holders need not own the table.
    if (order.table_id !== null && next !== 'completed') {
      assertTableOperationAccess(actor, order.table_id)
    }
    if (!STATUS_TRANSITIONS[order.status].includes(next)) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Cannot move an order from ${order.status} to ${next}.`,
      )
    }
    const closes = next === 'completed' || next === 'cancelled' || next === 'refunded'
    if (next === 'cancelled') {
      const lineStatuses = new Map(
        sqliteAdapter
          .query<{ id: number; kitchen_status: string }>(
            'SELECT id, kitchen_status FROM order_lines WHERE order_id = ?',
            [orderId],
          )
          .map((line) => [line.id, line.kitchen_status]),
      )
      restoreDeductedLines(
        orderId,
        lineStatuses,
        actor as ActorContext,
        reason ? `Order cancelled: ${reason}` : 'Order cancelled before preparation',
      )
    }
    // Completing an order is a kitchen/service action. It never marks the
    // order paid; payment status changes only when payment is captured.
    sqliteAdapter.execute(
      `UPDATE table_orders
          SET status = ?,
              updated_at = datetime('now'),
              completed_at = CASE WHEN ? IN ('completed', 'cancelled', 'refunded') THEN datetime('now') ELSE NULL END
        WHERE id = ?`,
      [next, next, orderId],
    )
    if (!closes && order.table_id !== null) {
      sqliteAdapter.execute(
        `UPDATE dining_tables SET last_order_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
        [order.table_id],
      )
    }
    if (closes && order.table_id !== null) {
      const table = getTableRow(order.table_id)
      if (table && table.status === 'occupied' && !getActiveOrderRow(table.id)) {
        sqliteAdapter.execute(
          `UPDATE dining_tables
              SET status = 'cleaning', occupancy_started_at = NULL, last_order_at = NULL,
                  updated_at = datetime('now')
            WHERE id = ?`,
          [table.id],
        )
        recordTableActivity(
          table.id,
          'order_closed',
          'occupied',
          'cleaning',
          { orderNo: order.order_no, status: next },
          actor,
          orderId,
        )
      }
    }
    if (closes && order.reservation_id !== null) {
      sqliteAdapter.execute(
        `UPDATE reservations SET status = ?, updated_at = datetime('now') WHERE id = ?`,
        [next === 'cancelled' ? 'cancelled' : 'completed', order.reservation_id],
      )
    }
    if (reason !== null) {
      recordAudit({
        userId: actor.userId,
        action: `tables.order_${next}`,
        module: 'tables',
        recordRef: `order:${orderId}`,
        after: { orderNo: order.order_no, reason },
      })
    }
    return getOrderRecord(orderId)!
  })
}

export function reopenOrder(token: unknown, orderIdValue: unknown): TableOrderRecord {
  const actor = requireTablesActor(token, 'billing.reopen')
  const orderId = integer(orderIdValue, 'Order id')
  return sqliteAdapter.transaction(() => {
    const order = getRawOrder(orderId)
    if (!order) throw new AppError('NOT_FOUND', 'Order was not found.')
    const orderBranch = sqliteAdapter.queryOne<{ branch_id: number | null }>(
      'SELECT branch_id FROM table_orders WHERE id = ?',
      [orderId],
    )?.branch_id
    assertBranchAccess(actor as ActorContext, orderBranch)
    if (!['completed', 'refunded', 'cancelled'].includes(order.status)) {
      throw new AppError('VALIDATION_ERROR', 'Only a closed order can be reopened.')
    }
    if (order.is_split === 1 || order.merged_into_order_id !== null) {
      throw new AppError('VALIDATION_ERROR', 'Split and merged orders cannot be reopened.')
    }
    if (order.table_id === null) throw new AppError('VALIDATION_ERROR', 'This order has no table.')
    const table = getTableRow(order.table_id)
    if (!table) throw new AppError('NOT_FOUND', 'Table was not found.')
    assertTableOperationAccess(actor, table.id)
    if (getActiveOrderRow(table.id)) {
      throw new AppError('VALIDATION_ERROR', `${table.number} already has an active order.`)
    }
    sqliteAdapter.execute(
      `UPDATE table_orders
          SET status = 'new', bill_printed_at = NULL, bill_requested_at = NULL,
              completed_at = NULL, updated_at = datetime('now')
        WHERE id = ?`,
      [orderId],
    )
    // Reopening restores the order to editable service state. Its payment
    // status reflects whatever has actually been collected and not refunded.
    syncOrderPaymentState(orderId, refundedCentsForOrder(orderId))
    sqliteAdapter.execute(
      `UPDATE dining_tables
          SET status = 'occupied', occupancy_started_at = datetime('now'),
              last_order_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?`,
      [table.id],
    )
    recordTableActivity(
      table.id,
      'order_reopened',
      table.status,
      'occupied',
      { orderNo: order.order_no },
      actor,
      orderId,
    )
    return getOrderRecord(orderId)!
  })
}

export function transferTable(token: unknown, sourceValue: unknown, destinationValue: unknown) {
  const actor = requireTablesActor(token, 'tables.operate')
  const sourceId = integer(sourceValue, 'Source table id')
  const destinationId = integer(destinationValue, 'Destination table id')
  if (sourceId === destinationId) {
    throw new AppError('VALIDATION_ERROR', 'Choose a different destination table.')
  }
  return sqliteAdapter.transaction(() => {
    const source = getTableRow(sourceId)
    const destination = getTableRow(destinationId)
    if (!source || !destination) throw new AppError('NOT_FOUND', 'Table was not found.')
    assertTableOperationAccess(actor, sourceId)
    assertTableOperationAccess(actor, destinationId)
    const order = getActiveOrderRow(sourceId)
    if (!order) throw new AppError('VALIDATION_ERROR', `${source.number} has no active order.`)
    if (getActiveOrderRow(destinationId)) {
      throw new AppError('VALIDATION_ERROR', `${destination.number} already has an active order.`)
    }
    if (destination.status !== 'available') {
      throw new AppError('VALIDATION_ERROR', `${destination.number} must be available for transfer.`)
    }
    if (destination.active_reservation_id !== null) {
      throw new AppError('VALIDATION_ERROR', `${destination.number} has an active reservation.`)
    }

    sqliteAdapter.execute('UPDATE table_orders SET table_id = ?, updated_at = datetime(?) WHERE id = ?', [
      destinationId,
      'now',
      order.id,
    ])
    if (order.reservation_id !== null) {
      sqliteAdapter.execute('UPDATE reservations SET table_id = ?, updated_at = datetime(?) WHERE id = ?', [
        destinationId,
        'now',
        order.reservation_id,
      ])
    }
    sqliteAdapter.execute(
      `UPDATE dining_tables
          SET status = 'cleaning', occupancy_started_at = NULL, active_reservation_id = NULL,
              updated_at = datetime('now')
        WHERE id = ?`,
      [sourceId],
    )
    sqliteAdapter.execute(
      `UPDATE dining_tables
          SET status = 'occupied', occupancy_started_at = datetime('now'),
              active_reservation_id = ?, updated_at = datetime('now')
        WHERE id = ?`,
      [source.active_reservation_id, destinationId],
    )
    recordTableActivity(
      sourceId,
      'transfer_out',
      'occupied',
      'cleaning',
      { orderNo: order.order_no, destination: destination.number },
      actor,
      order.id,
    )
    recordTableActivity(
      destinationId,
      'transfer_in',
      'available',
      'occupied',
      { orderNo: order.order_no, source: source.number },
      actor,
      order.id,
    )
    return getOrderRecord(order.id)!
  })
}

export function mergeTables(token: unknown, primaryValue: unknown, tableIdsValue: unknown): TableOrderRecord {
  const actor = requireTablesActor(token, 'tables.manage')
  const primaryId = integer(primaryValue, 'Primary table id')
  if (!Array.isArray(tableIdsValue) || tableIdsValue.length < 1) {
    throw new AppError('VALIDATION_ERROR', 'Select at least one table to merge.')
  }
  const tableIds = tableIdsValue.map((value) => integer(value, 'Table id'))
  const uniqueIds = [...new Set([primaryId, ...tableIds])]
  if (uniqueIds.length < 2) {
    throw new AppError('VALIDATION_ERROR', 'Select at least two different tables.')
  }

  return sqliteAdapter.transaction(() => {
    const orders = uniqueIds.map((tableId) => {
      const table = getTableRow(tableId)
      if (!table) throw new AppError('NOT_FOUND', 'A selected table was not found.')
      const order = getActiveOrderRow(tableId)
      if (!order) {
        throw new AppError('VALIDATION_ERROR', `${table.number} does not have an active order.`)
      }
      if (order.is_split === 1 || order.merged_into_order_id !== null) {
        throw new AppError('VALIDATION_ERROR', `${table.number} is already part of another split or merge.`)
      }
      return order
    })

    const lines = sqliteAdapter
      .query<LineRow>(
        `SELECT * FROM order_lines WHERE order_id IN (${uniqueIds.map(() => '?').join(', ')}) ORDER BY order_id, sort_order, id`,
        orders.map((order) => order.id),
      )
      .map((line) => line)
    if (lines.length === 0) {
      throw new AppError('VALIDATION_ERROR', 'Selected orders have no items to merge.')
    }

    const orderNo = nextOrderNo()
    const created = sqliteAdapter.execute(
      `INSERT INTO table_orders
        (order_no, table_id, order_type, status, payment_status, cashier_user_id, cashier_name,
         discount_amount_cents, service_charge_cents, tax_amount_cents, note, branch_id)
       VALUES (?, ?, 'dine_in', 'new', 'unpaid', ?, ?, ?, ?, ?, ?, ?)`,
      [
        orderNo,
        primaryId,
        actor.userId,
        actor.fullName || null,
        Math.round(orders.reduce((sum, order) => sum + order.discount_amount_cents, 0)),
        Math.round(orders.reduce((sum, order) => sum + order.service_charge_cents, 0)),
        Math.round(orders.reduce((sum, order) => sum + order.tax_amount_cents, 0)),
        `Merged from ${orders.map((order) => order.order_no).join(', ')}`,
        resolveWriteBranchId(actor),
      ],
    )
    const mergedOrderId = created.lastInsertRowid
    let sortOrder = 1
    for (const line of lines) {
      sqliteAdapter.execute(
        `INSERT INTO order_lines (order_id, name, unit_price_cents, quantity, modifier, image_ref, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          mergedOrderId,
          line.name,
          line.unit_price_cents,
          line.quantity,
          line.modifier,
          line.image_ref,
          sortOrder,
        ],
      )
      sortOrder += 1
    }
    const mergeNo = `MG-${String(mergedOrderId).padStart(3, '0')}`
    const merge = sqliteAdapter.execute(
      `INSERT INTO table_merges (merge_no, primary_table_id, order_id, status) VALUES (?, ?, ?, 'active')`,
      [mergeNo, primaryId, mergedOrderId],
    )
    for (const tableId of uniqueIds) {
      sqliteAdapter.execute(
        'INSERT INTO table_merge_members (merge_id, table_id) VALUES (?, ?)',
        [merge.lastInsertRowid, tableId],
      )
    }
    for (const order of orders) {
      sqliteAdapter.execute(
        `UPDATE table_orders
            SET status = 'merged', merged_into_order_id = ?, payment_status = 'unpaid', updated_at = datetime('now')
          WHERE id = ?`,
        [mergedOrderId, order.id],
      )
    }
    for (const tableId of uniqueIds) {
      const table = getTableRow(tableId)!
      recordTableActivity(
        tableId,
        'table_merged',
        table.status,
        'occupied',
        { orderNo, mergeNo, tables: uniqueIds.length },
        actor,
        mergedOrderId,
      )
    }
    return getOrderRecord(mergedOrderId)!
  })
}

/**
 * DIN-02: mark the bill as printed so the table shows the Bill Printed service
 * state. The physical table state stays occupied until payment settles it.
 */
export function printOrderBill(token: unknown, orderIdValue: unknown): TableOrderRecord {
  const actor = requireTablesActor(token, 'billing.print')
  const orderId = integer(orderIdValue, 'Order id')
  return sqliteAdapter.transaction(() => {
    const order = assertActiveOrder(getRawOrder(orderId))
    if (order.table_id !== null) assertTableOperationAccess(actor, order.table_id)
    const lineCount = sqliteAdapter.queryOne<{ count: number }>(
      'SELECT COUNT(*) AS count FROM order_lines WHERE order_id = ?',
      [orderId],
    )!.count
    if (lineCount === 0) {
      throw new AppError('VALIDATION_ERROR', 'Add items to the order before printing a bill.')
    }
    sqliteAdapter.execute(
      `UPDATE table_orders SET bill_printed_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
      [orderId],
    )
    if (order.table_id !== null) {
      const table = getTableRow(order.table_id)!
      recordTableActivity(
        table.id,
        'bill_printed',
        table.status,
        table.status,
        { orderNo: order.order_no },
        actor,
        orderId,
      )
    }
    return getOrderRecord(orderId)!
  })
}

/**
 * DIN-09: undo a merge. The merged order is closed and the original orders are
 * restored, so no duplicate orders or payments remain.
 */
export function unmergeTables(token: unknown, mergeIdValue: unknown): UnmergeResult {
  const actor = requireTablesActor(token, 'tables.manage')
  const mergeId = integer(mergeIdValue, 'Merge id')
  return sqliteAdapter.transaction(() => {
    const merge = sqliteAdapter.queryOne<MergeRow>('SELECT * FROM table_merges WHERE id = ?', [mergeId])
    if (!merge) throw new AppError('NOT_FOUND', 'Merged table group was not found.')
    if (merge.status !== 'active') {
      throw new AppError('VALIDATION_ERROR', 'This table merge is already closed.')
    }
    const mergedOrder = getRawOrder(merge.order_id)
    if (!mergedOrder) throw new AppError('NOT_FOUND', 'Merged order was not found.')
    if (mergedOrder.payment_status !== 'unpaid' || !isActiveOrderStatus(mergedOrder.status)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'A merged order that is paid or closed cannot be unmerged.',
      )
    }
    const members = sqliteAdapter
      .query<{ table_id: number }>('SELECT table_id FROM table_merge_members WHERE merge_id = ?', [mergeId])
      .map((row) => row.table_id)
    if (members.length === 0) {
      throw new AppError('VALIDATION_ERROR', 'This merge has no member tables.')
    }
    const originals = sqliteAdapter.query<{ id: number; table_id: number | null }>(
      'SELECT id, table_id FROM table_orders WHERE merged_into_order_id = ?',
      [merge.order_id],
    )
    if (originals.length === 0) {
      throw new AppError('VALIDATION_ERROR', 'The original orders for this merge were not found.')
    }
    for (const original of originals) {
      sqliteAdapter.execute(
        `UPDATE table_orders
            SET status = 'new', merged_into_order_id = NULL, updated_at = datetime('now')
          WHERE id = ?`,
        [original.id],
      )
      if (original.table_id !== null) {
        sqliteAdapter.execute(
          `UPDATE dining_tables
              SET status = 'occupied', updated_at = datetime('now')
            WHERE id = ?`,
          [original.table_id],
        )
      }
    }
    sqliteAdapter.execute(
      `UPDATE table_orders
          SET status = 'cancelled', completed_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?`,
      [merge.order_id],
    )
    sqliteAdapter.execute(
      `UPDATE table_merges SET status = 'closed', closed_at = datetime('now') WHERE id = ?`,
      [mergeId],
    )
    for (const tableId of members) {
      const table = getTableRow(tableId)
      if (!table) continue
      recordTableActivity(
        tableId,
        'table_unmerged',
        table.status,
        table.status,
        { mergeNo: merge.merge_no, orderNo: mergedOrder.order_no },
        actor,
        merge.order_id,
      )
    }
    return { unmerged: true, tableIds: members }
  })
}

function assertEditableOrder(order: OrderRow | undefined): OrderRow {
  const active = assertActiveOrder(order)
  if (active.is_split === 1) {
    throw new AppError('VALIDATION_ERROR', 'A split order cannot be edited.')
  }
  return active
}

interface SellingProductRow {
  id: number
  name: string
  price_cents: number
  is_available: number
  is_archived: number
  is_sold_out: number | null
  price_override_cents: number | null
  station: string
}

/** Authoritative price and availability for a menu product selected on an order line. */
function sellingProductFor(ref: unknown): SellingProductRow | null {
  if (ref === undefined || ref === null || ref === '') return null
  const key = typeof ref === 'string' || typeof ref === 'number' ? String(ref).trim() : ''
  if (!key) return null
  const select = `SELECT p.id, p.name, p.price_cents, p.is_available, p.is_archived, p.station,
                         s.is_sold_out, s.price_override_cents
                    FROM products p
                    LEFT JOIN branch_product_state s ON s.product_uid = p.uid`
  const byUid = sqliteAdapter.queryOne<SellingProductRow>(`${select} WHERE p.uid = ?`, [key])
  if (byUid) return byUid
  if (/^\d+$/.test(key)) {
    const byId = sqliteAdapter.queryOne<SellingProductRow>(`${select} WHERE p.id = ?`, [Number(key)])
    if (byId) return byId
  }
  return sqliteAdapter.queryOne<SellingProductRow>(`${select} WHERE p.sku = ?`, [key]) ?? null
}

function parseLineInput(value: unknown): {
  name: string
  unitPriceCents: number
  quantity: number
  modifier: string | null
  station: string
  productId: number | null
} {
  const input = objectInput(value, 'Order line')
  const productRef = input.productId ?? input.productUid
  const product = sellingProductFor(productRef)
  if (productRef !== undefined && productRef !== null && productRef !== '' && !product) {
    throw new AppError('NOT_FOUND', 'Menu item not found.')
  }
  if (product) {
    if (product.is_archived === 1 || product.is_available !== 1 || product.is_sold_out === 1) {
      throw new AppError('VALIDATION_ERROR', 'This menu item is not available.')
    }
  }
  const name = product ? product.name : text(input.name, 'Item name')
  let unitPriceCents = product
    ? isPolicyEnabled('menu.overridePrices') && product.price_override_cents !== null
      ? product.price_override_cents
      : product.price_cents
    : centsFromRupees(input.unitPrice, 'Unit price')
  const quantity = integer(input.quantity, 'Quantity')
  if (quantity < 1 || quantity > 99) {
    throw new AppError('VALIDATION_ERROR', 'Quantity must be between 1 and 99.')
  }
  let modifier = text(input.modifier, 'Modifier', false) || null
  // Sizes and option groups are priced here, from the product catalog, never
  // from the screen. Unknown choices or extra choices are rejected.
  if (product) {
    const sell = findProductForSale(String(product.id))
    if (sell) {
      unitPriceCents = sell.priceCents
      const labels: string[] = []
      const variantId =
        input.variantId === undefined || input.variantId === null || input.variantId === ''
          ? null
          : integer(input.variantId, 'Size')
      if (variantId !== null) {
        const variant = sell.variants.find((item) => item.id === variantId)
        if (!variant) throw new AppError('NOT_FOUND', `A size of "${name}" is no longer available.`)
        unitPriceCents += variant.priceDeltaCents
        labels.push(variant.name)
      } else if (sell.variants.length > 0) {
        throw new AppError('VALIDATION_ERROR', `Choose a size for "${name}".`)
      }
      const rawChoices = Array.isArray(input.optionChoiceIds) ? input.optionChoiceIds : []
      const optionChoiceIds = rawChoices.map((raw) => integer(raw, 'Option'))
      if (new Set(optionChoiceIds).size !== optionChoiceIds.length) {
        throw new AppError('VALIDATION_ERROR', 'An option was chosen twice.')
      }
      const chosen = new Set(optionChoiceIds)
      for (const group of sell.optionGroups) {
        const count = group.choices.filter((choice) => chosen.has(choice.id)).length
        if (count < group.minSelect || count > group.maxSelect) {
          const needed =
            group.minSelect === group.maxSelect
              ? String(group.minSelect)
              : `${group.minSelect}-${group.maxSelect}`
          throw new AppError(
            'VALIDATION_ERROR',
            `Choose ${needed} for "${group.name}" on "${name}".`,
          )
        }
      }
      for (const choiceId of optionChoiceIds) {
        const group = sell.optionGroups.find((item) =>
          item.choices.some((choice) => choice.id === choiceId),
        )
        const choice = group?.choices.find((item) => item.id === choiceId)
        if (!choice) {
          throw new AppError('NOT_FOUND', `An option of "${name}" is no longer available.`)
        }
        unitPriceCents += choice.priceDeltaCents
        labels.push(choice.name)
      }
      if (unitPriceCents < 0) {
        throw new AppError('VALIDATION_ERROR', 'The selected options make the price invalid.')
      }
      if (labels.length > 0) {
        modifier = [modifier, ...labels].filter(Boolean).join(', ') || null
      }
    }
  }
  const stationRaw = text(input.station, 'Station', false) || product?.station || 'kitchen'
  if (!/^[a-z0-9_-]{1,40}$/i.test(stationRaw)) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Station must be 1-40 letters, digits, dashes or underscores.',
    )
  }
  return {
    name,
    unitPriceCents,
    quantity,
    modifier,
    station: stationRaw.toLowerCase(),
    productId: product ? product.id : resolveProductId(productRef),
  }
}

export function addOrderLine(token: unknown, orderIdValue: unknown, value: unknown): TableOrderRecord {
  const actor = requireTablesActor(token, 'tables.operate')
  const orderId = integer(orderIdValue, 'Order id')
  const line = parseLineInput(value)
  return sqliteAdapter.transaction(() => {
    const order = assertEditableOrder(getRawOrder(orderId))
    if (order.table_id !== null) assertTableOperationAccess(actor, order.table_id)
    const maxSort = sqliteAdapter.queryOne<{ maxSort: number | null }>(
      'SELECT MAX(sort_order) AS maxSort FROM order_lines WHERE order_id = ?',
      [orderId],
    )
    const sortOrder = (maxSort?.maxSort ?? -1) + 1
    sqliteAdapter.execute(
      `INSERT INTO order_lines (order_id, name, unit_price_cents, quantity, modifier, image_ref, sort_order, station, product_id)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
      [orderId, line.name, line.unitPriceCents, line.quantity, line.modifier, sortOrder, line.station, line.productId],
    )
    sqliteAdapter.execute(`UPDATE table_orders SET updated_at = datetime('now') WHERE id = ?`, [orderId])
    if (paymentTotalsCents(orderId).paidCents > 0) syncOrderPaymentState(orderId)
    if (order.table_id !== null) {
      const table = getTableRow(order.table_id)!
      recordTableActivity(
        table.id,
        'order_line_added',
        table.status,
        table.status,
        { orderNo: order.order_no, item: line.name, quantity: line.quantity },
        actor,
        orderId,
      )
    }
    return getOrderRecord(orderId)!
  })
}

export function updateOrderLine(
  token: unknown,
  orderIdValue: unknown,
  lineIdValue: unknown,
  value: unknown,
): TableOrderRecord {
  const actor = requireTablesActor(token, 'tables.operate')
  const orderId = integer(orderIdValue, 'Order id')
  const lineId = integer(lineIdValue, 'Line id')
  const input = objectInput(value, 'Order line update')
  return sqliteAdapter.transaction(() => {
    const order = assertEditableOrder(getRawOrder(orderId))
    if (order.table_id !== null) assertTableOperationAccess(actor, order.table_id)
    const existing = sqliteAdapter.queryOne<LineRow>(
      'SELECT * FROM order_lines WHERE id = ? AND order_id = ?',
      [lineId, orderId],
    )
    if (!existing) throw new AppError('NOT_FOUND', 'Order line was not found.')

    const quantity =
      input.quantity === undefined ? existing.quantity : integer(input.quantity, 'Quantity')
    if (quantity < 1 || quantity > 99) {
      throw new AppError('VALIDATION_ERROR', 'Quantity must be between 1 and 99.')
    }
    const modifier =
      input.modifier === undefined
        ? existing.modifier
        : (text(input.modifier, 'Modifier', false) || null)
    const name = input.name === undefined ? existing.name : text(input.name, 'Item name')

    if (
      existing.kitchen_status !== 'new' &&
      (quantity !== existing.quantity || name !== existing.name || modifier !== existing.modifier)
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        'This item was already sent to the kitchen. Cancel it with a manager PIN instead.',
      )
    }

    sqliteAdapter.execute(
      `UPDATE order_lines SET name = ?, quantity = ?, modifier = ? WHERE id = ? AND order_id = ?`,
      [name, quantity, modifier, lineId, orderId],
    )
    sqliteAdapter.execute(`UPDATE table_orders SET updated_at = datetime('now') WHERE id = ?`, [orderId])
    if (paymentTotalsCents(orderId).paidCents > 0) syncOrderPaymentState(orderId)
    if (order.table_id !== null) {
      const table = getTableRow(order.table_id)!
      recordTableActivity(
        table.id,
        'order_line_updated',
        table.status,
        table.status,
        { orderNo: order.order_no, lineId, quantity },
        actor,
        orderId,
      )
    }
    return getOrderRecord(orderId)!
  })
}

export function removeOrderLine(
  token: unknown,
  orderIdValue: unknown,
  lineIdValue: unknown,
): TableOrderRecord {
  const actor = requireTablesActor(token, 'tables.operate')
  const orderId = integer(orderIdValue, 'Order id')
  const lineId = integer(lineIdValue, 'Line id')
  return sqliteAdapter.transaction(() => {
    const order = assertEditableOrder(getRawOrder(orderId))
    if (order.table_id !== null) assertTableOperationAccess(actor, order.table_id)
    const existing = sqliteAdapter.queryOne<LineRow>(
      'SELECT * FROM order_lines WHERE id = ? AND order_id = ?',
      [lineId, orderId],
    )
    if (!existing) throw new AppError('NOT_FOUND', 'Order line was not found.')
    if (existing.kitchen_status !== 'new' && !actor.permissions.includes('orders.cancelSent')) {
      throw new AppError(
        'FORBIDDEN',
        'Only a manager can remove an item that was already sent to the kitchen.',
      )
    }
    const count = sqliteAdapter.queryOne<{ count: number }>(
      'SELECT COUNT(*) AS count FROM order_lines WHERE order_id = ?',
      [orderId],
    )
    if ((count?.count ?? 0) <= 1) {
      throw new AppError('VALIDATION_ERROR', 'An order must keep at least one item. Remove the order instead.')
    }
    if (existing.kitchen_status === 'sent') {
      restoreDeductedLines(
        orderId,
        new Map([[lineId, existing.kitchen_status]]),
        actor as ActorContext,
        'Sent line removed before preparation',
      )
    }
    sqliteAdapter.execute('DELETE FROM order_lines WHERE id = ? AND order_id = ?', [lineId, orderId])
    sqliteAdapter.execute(`UPDATE table_orders SET updated_at = datetime('now') WHERE id = ?`, [orderId])
    if (paymentTotalsCents(orderId).paidCents > 0) syncOrderPaymentState(orderId)
    if (order.table_id !== null) {
      const table = getTableRow(order.table_id)!
      recordTableActivity(
        table.id,
        'order_line_removed',
        table.status,
        table.status,
        { orderNo: order.order_no, item: existing.name },
        actor,
        orderId,
      )
    }
    return getOrderRecord(orderId)!
  })
}

/**
 * Sends only lines that were never sent, so sending again after adding items
 * creates no duplicate kitchen tickets.
 */
export function sendOrderToKitchen(
  token: unknown,
  orderIdValue: unknown,
  overrideValue?: unknown,
): TableOrderRecord {
  const actor = requireTablesActor(token, 'tables.operate')
  const orderId = integer(orderIdValue, 'Order id')
  return sqliteAdapter.transaction(() => {
    const order = assertEditableOrder(getRawOrder(orderId))
    if (order.table_id !== null) assertTableOperationAccess(actor, order.table_id)
    const unsentLines = sqliteAdapter.query<{ id: number; product_id: number | null; quantity: number }>(
      `SELECT id, product_id, quantity FROM order_lines WHERE order_id = ? AND kitchen_status = 'new' ORDER BY id ASC`,
      [orderId],
    )
    const unsent = unsentLines.length
    if (unsent === 0) {
      throw new AppError('VALIDATION_ERROR', 'There are no new items to send. Add items first.')
    }
    sqliteAdapter.execute(
      `UPDATE order_lines
          SET kitchen_status = 'sent', sent_at = datetime('now')
        WHERE order_id = ? AND kitchen_status = 'new'`,
      [orderId],
    )
    deductKitchenLines(
      orderId,
      unsentLines.map((line) => ({ id: line.id, productId: line.product_id, quantity: line.quantity })),
      actor as ActorContext,
      order.branch_id,
      overrideValue,
    )
    sqliteAdapter.execute(`UPDATE table_orders SET updated_at = datetime('now') WHERE id = ?`, [orderId])
    if (order.table_id !== null) {
      const table = getTableRow(order.table_id)!
      recordTableActivity(
        table.id,
        'order_sent_to_kitchen',
        table.status,
        table.status,
        { orderNo: order.order_no, items: unsent },
        actor,
        orderId,
      )
    }
    return getOrderRecord(orderId)!
  })
}

const KITCHEN_TRANSITIONS: Record<string, string[]> = {
  preparing: ['sent'],
  ready: ['sent', 'preparing'],
  served: ['sent', 'preparing', 'ready'],
}

/** Kitchen marks items preparing/ready; the waiter marks them served. */
export function setOrderLineKitchenStatus(
  token: unknown,
  orderIdValue: unknown,
  lineIdValue: unknown,
  statusValue: unknown,
): TableOrderRecord {
  const orderId = integer(orderIdValue, 'Order id')
  const lineId = integer(lineIdValue, 'Line id')
  const status = text(statusValue, 'Kitchen status').toLowerCase()
  if (!(status in KITCHEN_TRANSITIONS)) {
    throw new AppError('VALIDATION_ERROR', 'Kitchen status must be preparing, ready or served.')
  }
  const actor = requireTablesActor(token, status === 'served' ? 'tables.operate' : 'kitchen.updateStatus')
  return sqliteAdapter.transaction(() => {
    const order = assertActiveOrder(getRawOrder(orderId))
    const existing = sqliteAdapter.queryOne<LineRow>(
      'SELECT * FROM order_lines WHERE id = ? AND order_id = ?',
      [lineId, orderId],
    )
    if (!existing) throw new AppError('NOT_FOUND', 'Order line was not found.')
    if (existing.kitchen_status === 'cancelled') {
      throw new AppError('VALIDATION_ERROR', 'A cancelled item cannot be updated.')
    }
    if (!KITCHEN_TRANSITIONS[status].includes(existing.kitchen_status)) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Cannot move an item from ${existing.kitchen_status} to ${status}.`,
      )
    }

    const timestampColumn = status === 'ready' ? 'ready_at' : status === 'served' ? 'served_at' : null
    sqliteAdapter.execute(
      `UPDATE order_lines
          SET kitchen_status = ?${timestampColumn ? `, ${timestampColumn} = datetime('now')` : ''}
        WHERE id = ? AND order_id = ?`,
      [status, lineId, orderId],
    )
    if (status === 'preparing' && order.status === 'new') {
      sqliteAdapter.execute(
        `UPDATE table_orders SET status = 'preparing', updated_at = datetime('now') WHERE id = ?`,
        [orderId],
      )
    }
    if (status === 'ready') {
      const outstanding = sqliteAdapter.queryOne<{ count: number }>(
        `SELECT COUNT(*) AS count FROM order_lines
          WHERE order_id = ? AND kitchen_status IN ('new', 'sent', 'preparing')`,
        [orderId],
      )!.count
      if (outstanding === 0) {
        sqliteAdapter.execute(
          `UPDATE table_orders SET status = 'ready', updated_at = datetime('now') WHERE id = ? AND status IN ('new', 'preparing')`,
          [orderId],
        )
      }
    }
    sqliteAdapter.execute(`UPDATE table_orders SET updated_at = datetime('now') WHERE id = ?`, [orderId])
    if (order.table_id !== null) {
      const table = getTableRow(order.table_id)!
      recordTableActivity(
        table.id,
        'order_line_kitchen_status',
        table.status,
        table.status,
        { orderNo: order.order_no, lineId, item: existing.name, status },
        actor,
        orderId,
      )
    }
    return getOrderRecord(orderId)!
  })
}

/**
 * Cancels one line. Unsent items need only table access; an item already sent
 * to the kitchen needs `orders.cancelSent` (manager/owner) and a reason.
 */
export function cancelOrderLine(
  token: unknown,
  orderIdValue: unknown,
  lineIdValue: unknown,
  reasonValue: unknown,
): TableOrderRecord {
  const actor = requireTablesActor(token, 'tables.operate')
  const orderId = integer(orderIdValue, 'Order id')
  const lineId = integer(lineIdValue, 'Line id')
  const reason = text(reasonValue, 'Reason')
  return sqliteAdapter.transaction(() => {
    const order = assertEditableOrder(getRawOrder(orderId))
    const existing = sqliteAdapter.queryOne<LineRow>(
      'SELECT * FROM order_lines WHERE id = ? AND order_id = ?',
      [lineId, orderId],
    )
    if (!existing) throw new AppError('NOT_FOUND', 'Order line was not found.')
    if (existing.kitchen_status === 'cancelled') {
      throw new AppError('VALIDATION_ERROR', 'This item is already cancelled.')
    }
    if (existing.kitchen_status !== 'new' && !actor.permissions.includes('orders.cancelSent')) {
      throw new AppError(
        'FORBIDDEN',
        'Only a manager can cancel an item that was already sent to the kitchen.',
      )
    }
    if (order.table_id !== null) assertTableOperationAccess(actor, order.table_id)
    const remaining = sqliteAdapter.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM order_lines WHERE order_id = ? AND kitchen_status <> 'cancelled' AND id <> ?`,
      [orderId, lineId],
    )!.count
    if (remaining === 0) {
      throw new AppError('VALIDATION_ERROR', 'An order must keep at least one item. Cancel the order instead.')
    }
    if (existing.kitchen_status === 'sent') {
      restoreDeductedLines(
        orderId,
        new Map([[lineId, existing.kitchen_status]]),
        actor as ActorContext,
        `Cancelled before preparation: ${reason}`,
      )
    }

    sqliteAdapter.execute(
      `UPDATE order_lines SET kitchen_status = 'cancelled', cancel_reason = ? WHERE id = ? AND order_id = ?`,
      [reason, lineId, orderId],
    )
    sqliteAdapter.execute(`UPDATE table_orders SET updated_at = datetime('now') WHERE id = ?`, [orderId])
    if (paymentTotalsCents(orderId).paidCents > 0) syncOrderPaymentState(orderId)
    if (order.table_id !== null) {
      const table = getTableRow(order.table_id)!
      recordTableActivity(
        table.id,
        'order_line_cancelled',
        table.status,
        table.status,
        { orderNo: order.order_no, item: existing.name, reason },
        actor,
        orderId,
      )
    }
    return getOrderRecord(orderId)!
  })
}

/**
 * POS "Send to Kitchen": a ticket with no table and no bill. It reaches the KDS
 * as sent lines and is closed there when the food is handed over.
 */
export function sendPosOrderToKitchen(token: unknown, inputValue: unknown): TableOrderRecord {
  const actor = requireTablesActor(token, 'orders.create')
  const input = objectInput(inputValue, 'Kitchen ticket')
  const typeMap: Record<string, string> = {
    'dine-in': 'dine_in',
    dine_in: 'dine_in',
    takeaway: 'takeaway',
    delivery: 'delivery',
    'express-bar': 'express_bar',
    express_bar: 'express_bar',
  }
  const orderTypeRaw =
    typeof input.orderType === 'string' ? input.orderType.trim().toLowerCase() : 'takeaway'
  const orderType = typeMap[orderTypeRaw] ?? 'takeaway'
  const note = text(input.note, 'Note', false) || null
  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Add items before sending to the kitchen.')
  }
  const lines = input.lines.map((raw) => parseLineInput(raw))

  return sqliteAdapter.transaction(() => {
    const orderNo = nextOrderNo()
    const branchId = resolveWriteBranchId(actor)
    const created = sqliteAdapter.execute(
      `INSERT INTO table_orders
         (order_no, table_id, order_type, status, payment_status, cashier_user_id, cashier_name,
          note, is_kitchen_ticket, branch_id)
       VALUES (?, NULL, ?, 'new', 'unpaid', ?, ?, ?, 1, ?)`,
      [orderNo, orderType, actor.userId, actor.fullName || null, note, branchId],
    )
    const orderId = Number(created.lastInsertRowid)
    const placeholders = lines
      .map(() => "(?, ?, ?, ?, ?, NULL, ?, 'sent', datetime('now'), ?, ?)")
      .join(', ')
    sqliteAdapter.execute(
      `INSERT INTO order_lines
         (order_id, name, unit_price_cents, quantity, modifier, image_ref, sort_order, kitchen_status, sent_at, station, product_id)
       VALUES ${placeholders}`,
      lines.flatMap((line, index) => [
        orderId,
        line.name,
        line.unitPriceCents,
        line.quantity,
        line.modifier,
        index,
        line.station,
        line.productId,
      ]),
    )
    const inserted = sqliteAdapter.query<{ id: number; product_id: number | null; quantity: number }>(
      `SELECT id, product_id, quantity FROM order_lines WHERE order_id = ? ORDER BY id ASC`,
      [orderId],
    )
    deductKitchenLines(
      orderId,
      inserted.map((line) => ({ id: line.id, productId: line.product_id, quantity: line.quantity })),
      actor as ActorContext,
      branchId,
      input.stockOverride,
    )
    recordAudit({
      userId: actor.userId,
      action: 'kitchen.pos_ticket_created',
      module: 'kitchen',
      recordRef: `order:${orderId}`,
      after: { orderNo, items: lines.length },
    })
    return getOrderRecord(orderId)!
  })
}

export function setOrderNote(token: unknown, orderIdValue: unknown, noteValue: unknown): TableOrderRecord {
  const actor = requireTablesActor(token, 'tables.operate')
  const orderId = integer(orderIdValue, 'Order id')
  const note = text(noteValue, 'Note', false) || null
  return sqliteAdapter.transaction(() => {
    const order = getRawOrder(orderId)
    if (!order) throw new AppError('NOT_FOUND', 'Order was not found.')
    if (order.status === 'merged') throw new AppError('VALIDATION_ERROR', 'Merged orders cannot be edited.')
    if (order.table_id !== null) assertTableOperationAccess(actor, order.table_id)
    sqliteAdapter.execute(`UPDATE table_orders SET note = ?, updated_at = datetime('now') WHERE id = ?`, [
      note,
      orderId,
    ])
    return getOrderRecord(orderId)!
  })
}

/**
 * Waiter asks for the bill: a separate marker from printing it. The cashier
 * can then settle it.
 */
export function requestOrderBill(token: unknown, orderIdValue: unknown): TableOrderRecord {
  const actor = requireTablesActor(token, 'tables.operate')
  const orderId = integer(orderIdValue, 'Order id')
  return sqliteAdapter.transaction(() => {
    const order = assertActiveOrder(getRawOrder(orderId))
    if (order.table_id !== null) assertTableOperationAccess(actor, order.table_id)
    if (order.bill_requested_at) return getOrderRecord(orderId)!
    sqliteAdapter.execute(
      `UPDATE table_orders
          SET bill_requested_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?`,
      [orderId],
    )
    if (order.table_id !== null) {
      recordTableActivity(
        order.table_id,
        'bill_requested',
        null,
        null,
        { orderNo: order.order_no },
        actor,
        orderId,
      )
    }
    return getOrderRecord(orderId)!
  })
}

const TABLE_PAYMENT_METHODS = ['cash', 'card', 'lanka-qr'] as const
const MAX_TABLE_PAYMENTS = 10
const PAYMENT_IDEMPOTENCY_KEY_MAX = 200
const PAYMENT_IDEMPOTENCY_CONFLICT =
  'This payment was already submitted with different details. Please start a new payment.'

interface ParsedOrderPayment {
  paymentMethod: string
  /** Null only for a single payment whose amount defaults to the balance due. */
  amountCents: number | null
  paymentReference: string | null
}

function parsePaymentReference(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, 200) : null
}

function parseOrderPaymentInput(value: unknown): {
  payments: ParsedOrderPayment[]
  allowRemainingAmount: boolean
  idempotencyKey: string | null
} {
  const input = objectInput(value, 'Payment')
  let key: string | null = null
  if (input.idempotencyKey !== undefined && input.idempotencyKey !== null) {
    if (typeof input.idempotencyKey !== 'string') {
      throw new AppError('VALIDATION_ERROR', 'Idempotency key must be text.')
    }
    key = input.idempotencyKey.trim()
    if (key.length === 0 || key.length > PAYMENT_IDEMPOTENCY_KEY_MAX) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Idempotency key must be 1-${PAYMENT_IDEMPOTENCY_KEY_MAX} characters.`,
      )
    }
  }

  if (input.payments !== undefined && input.payments !== null) {
    if (!Array.isArray(input.payments) || input.payments.length === 0) {
      throw new AppError('VALIDATION_ERROR', 'Payments must be a non-empty list.')
    }
    if (input.payments.length > MAX_TABLE_PAYMENTS) {
      throw new AppError(
        'VALIDATION_ERROR',
        `An order can have at most ${MAX_TABLE_PAYMENTS} payment entries at once.`,
      )
    }
    const payments = input.payments.map((raw) => {
      const entry = objectInput(raw, 'Payment entry')
      const method = text(entry.paymentMethod, 'Payment method')
      if (!(TABLE_PAYMENT_METHODS as readonly string[]).includes(method)) {
        throw new AppError('VALIDATION_ERROR', 'Unsupported payment method.')
      }
      const cents = centsFromRupees(entry.amount, 'Payment amount')
      if (cents <= 0) {
        throw new AppError('VALIDATION_ERROR', 'Each payment amount must be greater than zero.')
      }
      return {
        paymentMethod: method,
        amountCents: cents,
        paymentReference: parsePaymentReference(entry.paymentReference),
      }
    })
    return { payments, allowRemainingAmount: false, idempotencyKey: key }
  }

  const method = text(input.paymentMethod, 'Payment method')
  if (!(TABLE_PAYMENT_METHODS as readonly string[]).includes(method)) {
    throw new AppError('VALIDATION_ERROR', 'Unsupported payment method.')
  }
  const missingAmount =
    input.amount === undefined || input.amount === null || input.amount === ''
  let amountCents: number | null = null
  if (!missingAmount) {
    amountCents = centsFromRupees(input.amount, 'Payment amount')
    if (amountCents <= 0) {
      throw new AppError('VALIDATION_ERROR', 'Payment amount must be greater than zero.')
    }
  }
  return {
    payments: [
      {
        paymentMethod: method,
        amountCents,
        paymentReference: parsePaymentReference(input.paymentReference),
      },
    ],
    allowRemainingAmount: missingAmount,
    idempotencyKey: key,
  }
}

function tablePaymentFingerprint(
  actor: ActorContext,
  orderId: number,
  payments: ParsedOrderPayment[],
): string {
  const canonical = {
    actorUserId: actor.userId,
    orderId,
    payments: payments.map((payment) => ({
      paymentMethod: payment.paymentMethod,
      amountCents: payment.amountCents,
      paymentReference: payment.paymentReference,
    })),
  }
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}

/**
 * Capture one or more payments against a table order.
 *
 * Payments are append-only rows in `table_order_payments`; partial payments are
 * allowed and the order's `payment_status` moves unpaid -> partial -> paid.
 * Cash components require the cashier's open shift and enter that shift's
 * drawer ledger; card / LankaQR components never touch the drawer. The order
 * status is untouched so kitchen/service workflows keep running.
 */
/**
 * Store the branch's current service charge and tax on an active order using
 * the shared billing engine, so payment matches the bill summary on screen.
 */
export function applyOrderCharges(token: unknown, orderIdValue: unknown): TableOrderRecord {
  const actor = requireTablesActor(token, 'tables.operate')
  const orderId = integer(orderIdValue, 'Order id')
  return sqliteAdapter.transaction(() => {
    const order = assertEditableOrder(getRawOrder(orderId))
    if (order.table_id !== null) assertTableOperationAccess(actor, order.table_id)
    const lines = sqliteAdapter.query<{ unit_price_cents: number; quantity: number }>(
      'SELECT unit_price_cents, quantity FROM order_lines WHERE order_id = ? AND kitchen_status != ?',
      [orderId, 'cancelled'],
    )
    const totals = computeTotals(
      lines.map((line) => ({ unitPriceCents: line.unit_price_cents, quantity: line.quantity })),
      ratesFromSettings(getSettings()),
    )
    sqliteAdapter.execute(
      `UPDATE table_orders
          SET service_charge_cents = ?, tax_amount_cents = ?, updated_at = datetime('now')
        WHERE id = ?`,
      [totals.serviceChargeCents, totals.taxCents, orderId],
    )
    return getOrderRecord(orderId)!
  })
}

export function recordOrderPayment(
  token: unknown,
  orderIdValue: unknown,
  value: unknown,
): TableOrderRecord {
  const actor = requireTablesActor(token, 'payments.take')
  const orderId = integer(orderIdValue, 'Order id')
  const parsed = parseOrderPaymentInput(value)
  const fingerprint = tablePaymentFingerprint(actor, orderId, parsed.payments)

  return sqliteAdapter.transaction(() => {
    const order = getRawOrder(orderId)
    if (!order) throw new AppError('NOT_FOUND', 'Order was not found.')
    assertBranchAccess(actor, order.branch_id)

    if (parsed.idempotencyKey !== null) {
      const existing = sqliteAdapter.queryOne<{
        order_id: number
        idempotency_request_hash: string | null
      }>(
        `SELECT order_id, idempotency_request_hash FROM table_order_payments
          WHERE idempotency_key = ?`,
        [parsed.idempotencyKey],
      )
      if (existing) {
        if (
          existing.order_id !== orderId ||
          existing.idempotency_request_hash !== fingerprint
        ) {
          throw new AppError('IDEMPOTENCY_CONFLICT', PAYMENT_IDEMPOTENCY_CONFLICT)
        }
        return getOrderRecord(orderId)!
      }
    }

    if (['cancelled', 'merged', 'refunded'].includes(order.status)) {
      throw new AppError('VALIDATION_ERROR', 'Payments cannot be recorded on this order.')
    }
    const totalCents = orderTotalCents(orderId)
    if (totalCents <= 0) {
      throw new AppError('VALIDATION_ERROR', 'This order has no chargeable total.')
    }
    const before = paymentTotalsCents(orderId)
    const remaining = totalCents - before.paidCents
    if (remaining <= 0) {
      throw new AppError('VALIDATION_ERROR', 'This order is already paid in full.')
    }

    const resolvedPayments = parsed.payments.map((payment) => {
      if (payment.amountCents === null) {
        if (!parsed.allowRemainingAmount || parsed.payments.length !== 1) {
          throw new AppError('VALIDATION_ERROR', 'Payment amount is required.')
        }
        return { ...payment, amountCents: remaining }
      }
      return payment as { paymentMethod: string; amountCents: number; paymentReference: string | null }
    })
    const sumCents = resolvedPayments.reduce((sum, payment) => sum + payment.amountCents, 0)
    if (sumCents > remaining) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Payment cannot exceed the remaining balance of ${(remaining / 100).toFixed(2)}.`,
      )
    }
    const cashCents = resolvedPayments
      .filter((payment) => payment.paymentMethod === 'cash')
      .reduce((sum, payment) => sum + payment.amountCents, 0)
    const activeShift = findOpenShiftForCashier(actor.userId, order.branch_id)
    if (cashCents > 0 && !activeShift) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Open a cashier shift before taking a cash payment.',
      )
    }
    const cashierName = actor.fullName || null

    let firstPaymentId: number | null = null
    for (const [index, payment] of resolvedPayments.entries()) {
      const isFirst = index === 0
      const inserted = sqliteAdapter.execute(
        `INSERT INTO table_order_payments
          (order_id, payment_method, amount_cents, payment_reference, shift_id,
           cashier_user_id, cashier_name, idempotency_key, idempotency_request_hash, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
        [
          orderId,
          payment.paymentMethod,
          payment.amountCents,
          payment.paymentReference,
          payment.paymentMethod === 'cash' ? activeShift?.id ?? null : null,
          actor.userId,
          cashierName,
          isFirst ? parsed.idempotencyKey : null,
          isFirst ? fingerprint : null,
        ],
      )
      const paymentId = Number(inserted.lastInsertRowid)
      if (isFirst) firstPaymentId = paymentId
      if (payment.paymentMethod === 'cash') {
        appendShiftCashMovement({
          shiftId: activeShift!.id,
          movementType: 'sale_deposit',
          amountCents: payment.amountCents,
          sourceType: 'table_order_payment',
          sourceId: String(paymentId),
          reason: `Table order ${order.order_no} payment`,
          createdBy: actor.userId,
        })
      }
    }

    const after = paymentTotalsCents(orderId)
    const status = statusForAmounts(after.paidCents, totalCents)
    const methods = [...before.distinctMethods]
    for (const payment of resolvedPayments) {
      if (!methods.includes(payment.paymentMethod)) methods.push(payment.paymentMethod)
    }
    methods.sort()
    sqliteAdapter.execute(
      `UPDATE table_orders
          SET payment_status = ?, payment_method = ?, updated_at = datetime('now')
        WHERE id = ?`,
      [status, derivedPaymentMethod(methods), orderId],
    )

    recordAudit({
      userId: actor.userId,
      branchId: order.branch_id,
      action: 'tables.order.payment_recorded',
      module: 'tables',
      recordRef: `order:${orderId}`,
      before: {
        paymentStatus: order.payment_status,
        paymentMethod: order.payment_method,
        paidCents: before.paidCents,
      },
      after: {
        orderNo: order.order_no,
        paymentStatus: status,
        paidCents: after.paidCents,
        totalCents,
        payments: resolvedPayments.map((payment) => ({
          paymentMethod: payment.paymentMethod,
          amountCents: payment.amountCents,
          paymentReference: payment.paymentReference,
        })),
        shiftId: cashCents > 0 ? activeShift!.id : null,
        idempotencyKey: parsed.idempotencyKey,
        firstPaymentId,
      },
    })
    return getOrderRecord(orderId)!
  })
}

export function settleOrder(token: unknown, orderIdValue: unknown): TableOrderRecord {
  // Settling completes the order only after the bill has been paid in full.
  // Check the payment permission before any lookup so unauthorized callers
  // do not learn whether an order exists.
  requireTablesActor(token, 'payments.take')
  const orderId = integer(orderIdValue, 'Order id')
  const order = getRawOrder(orderId)
  if (!order) throw new AppError('NOT_FOUND', 'Order was not found.')
  if (order.payment_status !== 'paid') {
    throw new AppError(
      'VALIDATION_ERROR',
      'Record full payment for this order before settling it.',
    )
  }
  return advanceOrderStatus(token, orderId, 'completed')
}

export function splitBill(token: unknown, orderIdValue: unknown, splitsValue: unknown) {
  const actor = requireTablesActor(token, 'tables.manage')
  const orderId = integer(orderIdValue, 'Order id')
  const input = parseSplitBillInput(splitsValue)

  return sqliteAdapter.transaction(() => {
    const order = assertActiveOrder(getRawOrder(orderId))
    if (order.is_split === 1) {
      throw new AppError('VALIDATION_ERROR', 'This order has already been split.')
    }
    // Read lines as integer cents directly from the DB to avoid rupee<->cent
    // conversion drift. Order-level charges are read from the row as _cents.
    const lineRows = sqliteAdapter.query<LineRow>(
      'SELECT * FROM order_lines WHERE order_id = ? ORDER BY sort_order, id',
      [orderId],
    )
    const subtotalCents = lineRows.reduce(
      (sum, line) => sum + line.unit_price_cents * line.quantity,
      0,
    )
    const orderTotalCents =
      subtotalCents + order.service_charge_cents + order.tax_amount_cents - order.discount_amount_cents
    if (orderTotalCents <= 0) {
      throw new AppError('VALIDATION_ERROR', 'Split bills must include chargeable items.')
    }

    const createdSplits: number[] = []

    const createSplit = (splitNo: string, customerLabel: string, amountCents: number) => {
      const created = sqliteAdapter.execute(
        `INSERT INTO bill_splits (split_no, order_id, customer_label, amount_cents, status) VALUES (?, ?, ?, ?, 'draft')`,
        [splitNo, orderId, customerLabel, amountCents],
      )
      createdSplits.push(created.lastInsertRowid)
      return created.lastInsertRowid
    }

    if (!Array.isArray(input) && input.mode === 'equal') {
      const amounts = distributeCents(orderTotalCents, input.count)
      amounts.forEach((amountCents, index) => {
        const label = input.labels?.[index] ?? DEFAULT_SPLIT_LABELS[index] ?? `Guest ${index + 1}`
        createSplit(`SP-${order.id}-${index + 1}`, label, amountCents)
      })
    } else if (!Array.isArray(input) && input.mode === 'custom') {
      const amountCents = input.splits.map((splt) => centsFromRupees(splt.amount, 'Split amount'))
      const sum = amountCents.reduce((total, value) => total + value, 0)
      if (sum !== orderTotalCents) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Custom split amounts must equal the order total.',
        )
      }
      input.splits.forEach((splt, index) => {
        const cents = amountCents[index]!
        if (cents <= 0) {
          throw new AppError('VALIDATION_ERROR', 'Each custom split amount must be greater than zero.')
        }
        createSplit(`SP-${order.id}-${index + 1}`, splt.customerLabel, cents)
      })
    } else {
      const splits = input as SplitInput[]
      const lineMap = new Map(lineRows.map((line) => [line.id, line]))
      const allocated = new Map<number, number>()
      let splitSubtotalCents = 0

      for (const split of splits) {
        for (const allocation of split.lines) {
          const line = lineMap.get(allocation.lineId)
          if (!line) throw new AppError('VALIDATION_ERROR', 'A split item does not belong to this order.')
          if (allocation.quantity < 1 || allocation.quantity > line.quantity) {
            throw new AppError('VALIDATION_ERROR', `Invalid quantity for ${line.name}.`)
          }
          allocated.set(allocation.lineId, (allocated.get(allocation.lineId) ?? 0) + allocation.quantity)
          splitSubtotalCents += line.unit_price_cents * allocation.quantity
        }
      }
      for (const line of lineRows) {
        if ((allocated.get(line.id) ?? 0) > line.quantity) {
          throw new AppError('VALIDATION_ERROR', `Split quantity exceeds the ordered quantity of ${line.name}.`)
        }
      }
      if (splitSubtotalCents <= 0) {
        throw new AppError('VALIDATION_ERROR', 'Split bills must include chargeable items.')
      }

      // Allocate service charge / tax / discount proportionally using integer
      // arithmetic. Each split's share = round(splitSubtotal * extraTotal /
      // totalSubtotal). The last split absorbs any rounding remainder so the
      // allocated extras always sum exactly to extraTotalCents.
      const extraTotalCents = order.service_charge_cents + order.tax_amount_cents - order.discount_amount_cents
      let allocatedExtraCents = 0
      splits.forEach((split, index) => {
        const subtotalCents = split.lines.reduce(
          (sum, allocation) => sum + lineMap.get(allocation.lineId)!.unit_price_cents * allocation.quantity,
          0,
        )
        const isLast = index === splits.length - 1
        let shareCents: number
        if (isLast) {
          shareCents = extraTotalCents - allocatedExtraCents
        } else if (splitSubtotalCents > 0) {
          shareCents = Math.round((subtotalCents * extraTotalCents) / splitSubtotalCents)
          allocatedExtraCents += shareCents
        } else {
          shareCents = 0
        }
        const splitNo = `SP-${order.id}-${index + 1}`
        const splitTotalCents = subtotalCents + shareCents
        const splitId = createSplit(splitNo, split.customerLabel, splitTotalCents)
        split.lines.forEach((allocation, lineIndex) => {
          const line = lineMap.get(allocation.lineId)!
          const lineTotalCents = line.unit_price_cents * allocation.quantity
          // Allocate the split's extra proportionally across its lines. The last
          // line in the split absorbs the rounding remainder.
          const isLastLine = lineIndex === split.lines.length - 1
          let lineShareCents = 0
          if (shareCents !== 0 && subtotalCents > 0) {
            if (isLastLine) {
              // Compute what previous lines in this split already took
              let priorLineShare = 0
              for (let li = 0; li < lineIndex; li++) {
                const prevLine = lineMap.get(split.lines[li].lineId)!
                const prevLineTotalCents = prevLine.unit_price_cents * split.lines[li].quantity
                priorLineShare += Math.round((prevLineTotalCents * shareCents) / subtotalCents)
              }
              lineShareCents = shareCents - priorLineShare
            } else {
              lineShareCents = Math.round((lineTotalCents * shareCents) / subtotalCents)
            }
          }
          sqliteAdapter.execute(
            `INSERT INTO bill_split_lines (split_id, order_line_id, quantity, amount_cents) VALUES (?, ?, ?, ?)`,
            [splitId, allocation.lineId, allocation.quantity, lineTotalCents + lineShareCents],
          )
        })
      })
    }

    sqliteAdapter.execute("UPDATE table_orders SET is_split = 1, updated_at = datetime('now') WHERE id = ?", [
      orderId,
    ])
    if (order.table_id !== null) {
      const table = getTableRow(order.table_id)!
      recordTableActivity(
        table.id,
        'bill_split',
        table.status,
        table.status,
        { orderNo: order.order_no, bills: createdSplits.length },
        actor,
        orderId,
      )
    }
    return readSplits(createdSplits)
  })
}
