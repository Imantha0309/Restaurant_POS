import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { toCents, toRupees } from './money'
import { nextOrderNo as nextDocumentOrderNo } from './numbering'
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

function money(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a non-negative number.`)
  }
  return Math.round(value * 100) / 100
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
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
            is_split, merged_into_order_id
       FROM table_orders WHERE id = ?`,
    [orderId],
  )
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
      const amount = round2(money(input.amount, 'Amount'))
      return {
        customerLabel: text(input.customerLabel, 'Bill name'),
        amount,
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
        (order_no, table_id, customer_id, reservation_id, order_type, status, payment_status, cashier_name, note, branch_id)
       VALUES (?, ?, ?, ?, 'dine_in', 'new', 'unpaid', ?, ?, ?)`,
      [orderNo, tableId, customerId, reservationId, actor.fullName || null, note, resolveWriteBranchId(actor)],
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
    sqliteAdapter.execute(
      `UPDATE table_orders
          SET status = ?,
              payment_status = CASE WHEN ? = 'completed' THEN 'paid' ELSE payment_status END,
              updated_at = datetime('now'),
              completed_at = CASE WHEN ? IN ('completed', 'cancelled', 'refunded') THEN datetime('now') ELSE NULL END
        WHERE id = ?`,
      [next, next, next, orderId],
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
          SET status = 'new', payment_status = 'unpaid', bill_printed_at = NULL, bill_requested_at = NULL,
              completed_at = NULL, updated_at = datetime('now')
        WHERE id = ?`,
      [orderId],
    )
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
        (order_no, table_id, order_type, status, payment_status, cashier_name,
         discount_amount_cents, service_charge_cents, tax_amount_cents, note, branch_id)
       VALUES (?, ?, 'dine_in', 'new', 'unpaid', ?, ?, ?, ?, ?, ?)`,
      [
        orderNo,
        primaryId,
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

function parseLineInput(value: unknown): { name: string; unitPrice: number; quantity: number; modifier: string | null; station: string } {
  const input = objectInput(value, 'Order line')
  const name = text(input.name, 'Item name')
  const unitPrice = money(input.unitPrice, 'Unit price')
  const quantity = integer(input.quantity, 'Quantity')
  if (quantity < 1 || quantity > 99) {
    throw new AppError('VALIDATION_ERROR', 'Quantity must be between 1 and 99.')
  }
  const modifier = text(input.modifier, 'Modifier', false) || null
  const stationRaw = text(input.station, 'Station', false) || 'kitchen'
  if (!/^[a-z0-9_-]{1,40}$/i.test(stationRaw)) {
    throw new AppError(
      'VALIDATION_ERROR',
      'Station must be 1-40 letters, digits, dashes or underscores.',
    )
  }
  return { name, unitPrice, quantity, modifier, station: stationRaw.toLowerCase() }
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
      `INSERT INTO order_lines (order_id, name, unit_price_cents, quantity, modifier, image_ref, sort_order, station)
       VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
      [orderId, line.name, toCents(line.unitPrice), line.quantity, line.modifier, sortOrder, line.station],
    )
    sqliteAdapter.execute(`UPDATE table_orders SET updated_at = datetime('now') WHERE id = ?`, [orderId])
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
    sqliteAdapter.execute('DELETE FROM order_lines WHERE id = ? AND order_id = ?', [lineId, orderId])
    sqliteAdapter.execute(`UPDATE table_orders SET updated_at = datetime('now') WHERE id = ?`, [orderId])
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
export function sendOrderToKitchen(token: unknown, orderIdValue: unknown): TableOrderRecord {
  const actor = requireTablesActor(token, 'tables.operate')
  const orderId = integer(orderIdValue, 'Order id')
  return sqliteAdapter.transaction(() => {
    const order = assertEditableOrder(getRawOrder(orderId))
    if (order.table_id !== null) assertTableOperationAccess(actor, order.table_id)
    const unsent = sqliteAdapter.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM order_lines WHERE order_id = ? AND kitchen_status = 'new'`,
      [orderId],
    )!.count
    if (unsent === 0) {
      throw new AppError('VALIDATION_ERROR', 'There are no new items to send. Add items first.')
    }
    sqliteAdapter.execute(
      `UPDATE order_lines
          SET kitchen_status = 'sent', sent_at = datetime('now')
        WHERE order_id = ? AND kitchen_status = 'new'`,
      [orderId],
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

    sqliteAdapter.execute(
      `UPDATE order_lines SET kitchen_status = 'cancelled', cancel_reason = ? WHERE id = ? AND order_id = ?`,
      [reason, lineId, orderId],
    )
    sqliteAdapter.execute(`UPDATE table_orders SET updated_at = datetime('now') WHERE id = ?`, [orderId])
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
  const lines = input.lines.map((raw) => {
    const line = objectInput(raw, 'Kitchen line')
    const name = text(line.name, 'Item name')
    const quantity = integer(line.quantity, 'Quantity')
    if (quantity < 1 || quantity > 99) {
      throw new AppError('VALIDATION_ERROR', 'Quantity must be between 1 and 99.')
    }
    const unitPrice = money(line.unitPrice, 'Unit price')
    const modifier = text(line.modifier, 'Modifier', false) || null
    const station = (text(line.station, 'Station', false) || 'kitchen').toLowerCase()
    if (!/^[a-z0-9_-]{1,40}$/.test(station)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Station must be 1-40 letters, digits, dashes or underscores.',
      )
    }
    return { name, quantity, unitPrice, modifier, station }
  })

  return sqliteAdapter.transaction(() => {
    const orderNo = nextOrderNo()
    const created = sqliteAdapter.execute(
      `INSERT INTO table_orders
         (order_no, table_id, order_type, status, payment_status, cashier_name, note, is_kitchen_ticket, branch_id)
       VALUES (?, NULL, ?, 'new', 'unpaid', ?, ?, 1, ?)`,
      [orderNo, orderType, actor.fullName || null, note, resolveWriteBranchId(actor)],
    )
    const orderId = created.lastInsertRowid
    const placeholders = lines
      .map(() => "(?, ?, ?, ?, ?, NULL, ?, 'sent', datetime('now'), ?)")
      .join(', ')
    sqliteAdapter.execute(
      `INSERT INTO order_lines
         (order_id, name, unit_price_cents, quantity, modifier, image_ref, sort_order, kitchen_status, sent_at, station)
       VALUES ${placeholders}`,
      lines.flatMap((line, index) => [
        orderId,
        line.name,
        toCents(line.unitPrice),
        line.quantity,
        line.modifier,
        index,
        line.station,
      ]),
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

export function settleOrder(token: unknown, orderIdValue: unknown): TableOrderRecord {
  // Explicit settle action: completes the order as paid and releases the table to cleaning.
  return advanceOrderStatus(token, orderIdValue, 'completed')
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
    const orderRecord = getOrderRecord(orderId)!
    const subtotal = round2(orderRecord.lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0))
    const orderTotal = round2(subtotal + orderRecord.serviceCharge + orderRecord.taxAmount - orderRecord.discountAmount)
    const orderTotalCents = toCents(orderTotal)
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
      const amountCents = input.splits.map((splt) => toCents(splt.amount))
      const sum = amountCents.reduce((total, value) => total + value, 0)
      if (sum !== orderTotalCents) {
        throw new AppError(
          'VALIDATION_ERROR',
          `Custom split amounts must equal the order total (${orderTotal.toFixed(2)}).`,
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
      const lineRows = sqliteAdapter.query<LineRow>(
        'SELECT * FROM order_lines WHERE order_id = ? ORDER BY sort_order, id',
        [orderId],
      )
      const lineMap = new Map(lineRows.map((line) => [line.id, line]))
      const allocated = new Map<number, number>()
      let splitSubtotal = 0

      for (const split of splits) {
        for (const allocation of split.lines) {
          const line = lineMap.get(allocation.lineId)
          if (!line) throw new AppError('VALIDATION_ERROR', 'A split item does not belong to this order.')
          if (allocation.quantity < 1 || allocation.quantity > line.quantity) {
            throw new AppError('VALIDATION_ERROR', `Invalid quantity for ${line.name}.`)
          }
          allocated.set(allocation.lineId, (allocated.get(allocation.lineId) ?? 0) + allocation.quantity)
          splitSubtotal += toRupees(line.unit_price_cents) * allocation.quantity
        }
      }
      for (const line of lineRows) {
        if ((allocated.get(line.id) ?? 0) > line.quantity) {
          throw new AppError('VALIDATION_ERROR', `Split quantity exceeds the ordered quantity of ${line.name}.`)
        }
      }
      if (splitSubtotal <= 0) {
        throw new AppError('VALIDATION_ERROR', 'Split bills must include chargeable items.')
      }

      const extraTotal = round2(
        orderRecord.serviceCharge + orderRecord.taxAmount - orderRecord.discountAmount,
      )
      splits.forEach((split, index) => {
        const splitLines = split.lines.map((allocation) => lineMap.get(allocation.lineId)!)
        const subtotal = round2(
          split.lines.reduce(
            (sum, allocation) => sum + toRupees(lineMap.get(allocation.lineId)!.unit_price_cents) * allocation.quantity,
            0,
          ),
        )
        const share = splitSubtotal > 0 ? subtotal / splitSubtotal : 0
        const extras = round2(extraTotal * share)
        const splitNo = `SP-${order.id}-${index + 1}`
        const splitId = createSplit(splitNo, split.customerLabel, toCents(round2(subtotal + extras)))
        split.lines.forEach((allocation, lineIndex) => {
          const line = splitLines[lineIndex]
          sqliteAdapter.execute(
            `INSERT INTO bill_split_lines (split_id, order_line_id, quantity, amount_cents) VALUES (?, ?, ?, ?)`,
            [
              splitId,
              allocation.lineId,
              allocation.quantity,
              toCents(round2(toRupees(line.unit_price_cents) * allocation.quantity)),
            ],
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
