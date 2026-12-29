import { recordAudit } from './audit-service'
import { requirePermission, type AuthIdentity } from './auth-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { assertFeatureWritable } from './feature-service'
import { toRupees } from './money'
import { type ActorContext } from './rbac-service'
import type {
  BillSplitRecord,
  CustomerRecord,
  DiningTableRecord,
  OrderLineRecord,
  ReservationRecord,
  TableActivityRecord,
  TableMergeRecord,
  TableOrderPaymentRecord,
  TableOrderRecord,
  TableShape,
  TableStaffRecord,
  TableStatus,
  TablesSnapshot,
  ServiceStatus,
  WaiterSectionRecord,
  ZoneRecord,
} from './tables-types'

export interface ZoneRow {
  id: number
  key: string
  name: string
  description: string | null
  sort_order: number
  is_archived: number
}

interface TableRow {
  id: number
  number: string
  shape: TableShape
  seats: number
  zone_id: number
  zone_name: string
  zone_key: string
  status: TableStatus
  x: number
  y: number
  width: number
  height: number
  waiter_user_id: number | null
  waiter_name: string | null
  occupancy_started_at: string | null
  last_order_at: string | null
  guests: number
  min_charge_cents: number
  active_reservation_id: number | null
  notes: string | null
}

interface CustomerRow {
  id: number
  name: string
  phone: string | null
  email: string | null
  notes: string | null
  order_count: number
  last_order_at: string | null
}

interface ReservationRow {
  id: number
  customer_id: number
  customer_name: string
  customer_phone: string | null
  table_id: number | null
  table_name: string | null
  reservation_at: string
  guests: number
  status: ReservationRecord['status']
  payment_status: string
  notes: string | null
  checked_in_at: string | null
  preferred_zone_id: number | null
  preferred_zone_name: string | null
  special_requests: string | null
}

interface OrderLineRow {
  id: number
  order_id: number
  name: string
  unit_price_cents: number
  quantity: number
  modifier: string | null
  image_ref: string | null
  sort_order: number
  product_id: number | null
  kitchen_status: string
  sent_at: string | null
  ready_at: string | null
  served_at: string | null
  cancel_reason: string | null
  station: string
}

interface OrderRow {
  id: number
  order_no: string
  table_id: number | null
  table_name: string | null
  customer_id: number | null
  customer_name: string | null
  reservation_id: number | null
  order_type: string
  status: TableOrderRecord['status']
  payment_status: string
  payment_method: string | null
  cashier_user_id: number | null
  cashier_name: string | null
  discount_amount_cents: number
  service_charge_cents: number
  tax_amount_cents: number
  note: string | null
  is_split: number
  is_kitchen_ticket?: number
  merged_into_order_id: number | null
  created_at: string
  bill_printed_at: string | null
  bill_requested_at?: string | null
  completed_at: string | null
}

interface ActivityRow {
  id: number
  table_id: number
  table_name: string | null
  order_id: number | null
  action: string
  from_status: string | null
  to_status: string | null
  detail_json: string | null
  created_at: string
}

interface OrderPaymentRow {
  id: number
  order_id: number
  payment_method: string
  amount_cents: number
  payment_reference: string | null
  shift_id: number | null
  cashier_user_id: number | null
  cashier_name: string | null
  created_at: string
}

interface SplitRow {
  id: number
  split_no: string
  order_id: number
  customer_label: string
  amount_cents: number
  status: string
  created_at: string
}

interface MergeRow {
  id: number
  merge_no: string
  primary_table_id: number
  order_id: number
  status: string
  created_at: string
}

interface StaffRow {
  id: number
  username: string
  full_name: string
}

interface WaiterSectionRow {
  zone_id: number
  zone_name: string
  user_id: number
  user_name: string
}

export const TABLE_STATUSES: TableStatus[] = ['available', 'occupied', 'reserved', 'cleaning']
export const TABLE_SHAPES: TableShape[] = ['round', 'square', 'rectangle']

export function requireTablesActor(token: unknown, permission = 'tables.view'): AuthIdentity {
  const actor = requirePermission(token, permission)
  assertFeatureWritable('tables')
  return actor
}

export function isActiveOrderStatus(status: string): boolean {
  return status === 'new' || status === 'preparing' || status === 'ready'
}

/**
 * DIN-04: a table assigned to another waiter may only be changed by that
 * waiter or by a user holding the manager-override permission. Unassigned
 * tables remain open to every table operator.
 */
export function assertTableOperationAccess(actor: AuthIdentity, tableId: number): void {
  const table = getTableRow(tableId)
  if (!table) throw new AppError('NOT_FOUND', 'Table was not found.')
  if (table.waiter_user_id === null) return
  if (table.waiter_user_id === actor.userId) return
  if (actor.permissions.includes('tables.modify_others')) return
  throw new AppError(
    'FORBIDDEN',
    `${table.number} is assigned to another waiter. Ask a supervisor to reassign it.`,
  )
}

export function getZone(zoneId: number): ZoneRow | undefined {
  return sqliteAdapter.queryOne<ZoneRow>('SELECT * FROM zones WHERE id = ?', [zoneId])
}

export function getTableRow(tableId: number): TableRow | undefined {
  return sqliteAdapter.queryOne<TableRow>(
    `SELECT t.*, z.name AS zone_name, z.key AS zone_key
       FROM dining_tables t JOIN zones z ON z.id = t.zone_id
      WHERE t.id = ?`,
    [tableId],
  )
}

export function getTableRowByNumber(number: string): TableRow | undefined {
  return sqliteAdapter.queryOne<TableRow>(
    `SELECT t.*, z.name AS zone_name, z.key AS zone_key
       FROM dining_tables t JOIN zones z ON z.id = t.zone_id
      WHERE t.number = ?`,
    [number],
  )
}

export function getStaffRow(userId: number): StaffRow | undefined {
  return sqliteAdapter.queryOne<StaffRow>(
    'SELECT id, username, full_name FROM users WHERE id = ? AND is_active = 1',
    [userId],
  )
}

export function getWaiterSectionRow(zoneId: number): WaiterSectionRow | undefined {
  return sqliteAdapter.queryOne<WaiterSectionRow>(
    `SELECT ws.zone_id, z.name AS zone_name, ws.user_id, u.full_name AS user_name
       FROM waiter_sections ws
       JOIN zones z ON z.id = ws.zone_id
       JOIN users u ON u.id = ws.user_id
      WHERE ws.zone_id = ?`,
    [zoneId],
  )
}

export function getActiveOrderRow(tableId: number): OrderRow | undefined {
  return sqliteAdapter.queryOne<OrderRow>(
    `SELECT * FROM table_orders
      WHERE table_id = ? AND status IN ('new', 'preparing', 'ready')
      ORDER BY id DESC LIMIT 1`,
    [tableId],
  )
}

export function getOrderRow(orderId: number): OrderRow | undefined {
  return sqliteAdapter.queryOne<OrderRow>('SELECT * FROM table_orders WHERE id = ?', [orderId])
}

export function assertTableNumberAvailable(number: string, excludeId?: number): void {
  const existing = getTableRowByNumber(number)
  if (existing && existing.id !== excludeId) {
    throw new AppError('VALIDATION_ERROR', `Table ${number} already exists.`)
  }
}

export function assertGeometry(input: {
  x: number
  y: number
  width: number
  height: number
}): void {
  if (
    !Number.isFinite(input.x) ||
    !Number.isFinite(input.y) ||
    !Number.isFinite(input.width) ||
    !Number.isFinite(input.height) ||
    input.x < 0 ||
    input.y < 0 ||
    input.x > 1000 ||
    input.y > 620 ||
    input.width < 56 ||
    input.width > 260 ||
    input.height < 56 ||
    input.height > 260
  ) {
    throw new AppError('VALIDATION_ERROR', 'Table position or size is outside the floor plan bounds.')
  }
}

export function recordTableActivity(
  tableId: number,
  action: string,
  fromStatus: string | null,
  toStatus: string | null,
  detail: Record<string, unknown> | null,
  actor: ActorContext | null,
  orderId: number | null = null,
): void {
  sqliteAdapter.execute(
    `INSERT INTO table_activity
      (table_id, order_id, actor_id, action, from_status, to_status, detail_json)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      tableId,
      orderId,
      actor?.userId ?? null,
      action,
      fromStatus,
      toStatus,
      detail === null ? null : JSON.stringify(detail),
    ],
  )
  recordAudit({
    userId: actor?.userId ?? null,
    action: `tables.${action}`,
    module: 'tables',
    recordRef: `table:${tableId}`,
    before: fromStatus === null ? undefined : { status: fromStatus },
    after: toStatus === null ? detail : { status: toStatus, ...(detail ?? {}) },
  })
}

export function toZone(row: ZoneRow): ZoneRecord {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    sortOrder: row.sort_order,
    isArchived: row.is_archived === 1,
  }
}

function toStaff(row: StaffRow, roles: string[]): TableStaffRecord {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    roles,
  }
}

function toWaiterSection(row: WaiterSectionRow): WaiterSectionRecord {
  return {
    zoneId: row.zone_id,
    zoneName: row.zone_name,
    userId: row.user_id,
    userName: row.user_name,
  }
}

export function toTable(row: TableRow): DiningTableRecord {
  return {
    id: row.id,
    number: row.number,
    shape: row.shape,
    seats: row.seats,
    zoneId: row.zone_id,
    zoneName: row.zone_name,
    zoneKey: row.zone_key,
    status: row.status,
    x: row.x,
    y: row.y,
    width: row.width,
    height: row.height,
    waiterUserId: row.waiter_user_id,
    waiterName: row.waiter_name,
    occupancyStartedAt: row.occupancy_started_at,
    lastOrderAt: row.last_order_at,
    guests: row.guests,
    minCharge: toRupees(row.min_charge_cents),
    activeReservationId: row.active_reservation_id,
    notes: row.notes,
  }
}

function toCustomer(row: CustomerRow): CustomerRecord {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    notes: row.notes,
    orderCount: row.order_count,
    lastOrderAt: row.last_order_at,
  }
}

function toReservation(row: ReservationRow): ReservationRecord {
  return {
    id: row.id,
    customerId: row.customer_id,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    tableId: row.table_id,
    tableName: row.table_name,
    reservationAt: row.reservation_at,
    guests: row.guests,
    status: row.status,
    paymentStatus: row.payment_status,
    notes: row.notes,
    checkedInAt: row.checked_in_at ?? null,
    preferredZoneId: row.preferred_zone_id ?? null,
    preferredZoneName: row.preferred_zone_name ?? null,
    specialRequests: row.special_requests ?? null,
  }
}

function toOrderLine(row: OrderLineRow): OrderLineRecord {
  return {
    id: row.id,
    orderId: row.order_id,
    name: row.name,
    unitPrice: toRupees(row.unit_price_cents),
    quantity: row.quantity,
    modifier: row.modifier,
    imageRef: row.image_ref,
    sortOrder: row.sort_order,
    productId: row.product_id ?? null,
    kitchenStatus: (row.kitchen_status ?? 'new') as OrderLineRecord['kitchenStatus'],
    sentAt: row.sent_at,
    readyAt: row.ready_at,
    servedAt: row.served_at,
    cancelReason: row.cancel_reason,
    station: row.station ?? 'kitchen',
  }
}

function toOrderPayment(row: OrderPaymentRow): TableOrderPaymentRecord {
  return {
    id: row.id,
    paymentMethod: row.payment_method,
    amount: toRupees(row.amount_cents),
    paymentReference: row.payment_reference,
    shiftId: row.shift_id,
    cashierUserId: row.cashier_user_id,
    cashierName: row.cashier_name,
    createdAt: row.created_at,
  }
}

function toOrder(
  row: OrderRow,
  lines: OrderLineRecord[],
  payments: TableOrderPaymentRecord[] = [],
): TableOrderRecord {
  return {
    id: row.id,
    orderNo: row.order_no,
    tableId: row.table_id,
    tableName: row.table_name,
    customerId: row.customer_id,
    customerName: row.customer_name,
    reservationId: row.reservation_id,
    orderType: row.order_type,
    status: row.status,
    paymentStatus: row.payment_status,
    paymentMethod: row.payment_method,
    cashierUserId: row.cashier_user_id ?? null,
    cashierName: row.cashier_name,
    discountAmount: toRupees(row.discount_amount_cents),
    serviceCharge: toRupees(row.service_charge_cents),
    taxAmount: toRupees(row.tax_amount_cents),
    note: row.note,
    isSplit: row.is_split === 1,
    isKitchenTicket: row.is_kitchen_ticket === 1,
    mergedIntoOrderId: row.merged_into_order_id,
    createdAt: row.created_at,
    billPrintedAt: row.bill_printed_at,
    billRequestedAt: row.bill_requested_at ?? null,
    completedAt: row.completed_at,
    lines,
    payments,
  }
}

function toActivity(row: ActivityRow): TableActivityRecord {
  let detail: Record<string, unknown> | null = null
  if (row.detail_json) {
    try {
      const parsed: unknown = JSON.parse(row.detail_json)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        detail = parsed as Record<string, unknown>
      }
    } catch {
      detail = null
    }
  }
  return {
    id: row.id,
    tableId: row.table_id,
    tableName: row.table_name,
    orderId: row.order_id,
    action: row.action,
    fromStatus: row.from_status,
    toStatus: row.to_status,
    detail,
    createdAt: row.created_at,
  }
}

function toSplit(row: SplitRow): BillSplitRecord {
  return {
    id: row.id,
    splitNo: row.split_no,
    orderId: row.order_id,
    customerLabel: row.customer_label,
    amount: toRupees(row.amount_cents),
    status: row.status,
    createdAt: row.created_at,
  }
}

function toMerge(row: MergeRow, tableIds: number[]): TableMergeRecord {
  return {
    id: row.id,
    mergeNo: row.merge_no,
    primaryTableId: row.primary_table_id,
    orderId: row.order_id,
    status: row.status,
    tableIds,
    createdAt: row.created_at,
  }
}

/**
 * The seven SRS service states are derived from the four physical table
 * states plus the active order's progress. They are presentation values only;
 * the database continues to use the stable physical states.
 */
export function deriveServiceStatus(
  table: Pick<DiningTableRecord, 'status'>,
  activeOrder: Pick<TableOrderRecord, 'status' | 'paymentStatus' | 'billPrintedAt' | 'lines'> | undefined,
): ServiceStatus {
  if (table.status === 'cleaning') return 'cleaning'
  if (table.status === 'reserved') return 'reserved'
  if (table.status === 'available') return 'free'
  if (!activeOrder) return 'occupied'
  if (activeOrder.status === 'completed' && activeOrder.paymentStatus === 'paid') return 'paid'
  if (activeOrder.billPrintedAt) return 'bill_printed'
  if (activeOrder.lines.length > 0) return 'ordered'
  return 'occupied'
}

// How much finished history a snapshot carries. These match what the screens display.
const RECENT_ORDERS = 6
const RECENT_ACTIVITIES = 30

const ACTIVE_ORDER_STATUSES = `('new', 'preparing', 'ready')`

const RESERVATION_SELECT = `SELECT r.*, c.name AS customer_name, c.phone AS customer_phone, t.number AS table_name,
         pz.name AS preferred_zone_name
  FROM reservations r
  JOIN customers c ON c.id = r.customer_id
  LEFT JOIN dining_tables t ON t.id = r.table_id
  LEFT JOIN zones pz ON pz.id = r.preferred_zone_id`

/**
 * Every open order, plus the latest few finished ones for each table and each
 * customer. Each branch is an indexed "newest N" lookup, so the cost follows
 * the number of tables and customers rather than the size of the order history.
 * Exported so the test can assert the query plan never scans the whole table.
 */
export const SNAPSHOT_ORDER_IDS_SQL = `SELECT id FROM table_orders WHERE status IN ${ACTIVE_ORDER_STATUSES}
  UNION
  SELECT o.id FROM dining_tables t
    JOIN table_orders o ON o.id IN (
      SELECT id FROM table_orders r
       WHERE r.table_id = t.id
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT ?)
  UNION
  SELECT o.id FROM customers c
    JOIN table_orders o ON o.id IN (
      SELECT id FROM table_orders r
       WHERE r.customer_id = c.id
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT ?)`

export const SNAPSHOT_ACTIVITY_SQL = `SELECT a.*, t.number AS table_name
  FROM dining_tables t
  JOIN table_activity a ON a.table_id = t.id
 WHERE a.id IN (
   SELECT id FROM table_activity r
    WHERE r.table_id = t.id
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT ?)
 ORDER BY a.created_at DESC, a.id DESC`

export const RESERVATION_RECORD_SQL = `${RESERVATION_SELECT} WHERE r.id = ?`

const ORDER_SELECT = `SELECT o.*, t.number AS table_name, c.name AS customer_name
  FROM table_orders o
  LEFT JOIN dining_tables t ON t.id = o.table_id
  LEFT JOIN customers c ON c.id = o.customer_id`

/** Orders matching `where`, newest first, with their lines (two queries, not one per order). */
function readOrders(where: string, params: unknown[]): TableOrderRecord[] {
  const rows = sqliteAdapter.query<OrderRow>(
    `${ORDER_SELECT} WHERE ${where} ORDER BY o.created_at DESC, o.id DESC`,
    params,
  )
  const lines = sqliteAdapter
    .query<OrderLineRow>(
      `SELECT * FROM order_lines WHERE order_id IN (SELECT value FROM json_each(?))
        ORDER BY order_id, sort_order, id`,
      [JSON.stringify(rows.map((row) => row.id))],
    )
    .map(toOrderLine)
  const linesByOrder = new Map<number, OrderLineRecord[]>()
  for (const line of lines) {
    const current = linesByOrder.get(line.orderId) ?? []
    current.push(line)
    linesByOrder.set(line.orderId, current)
  }
  const paymentRows = sqliteAdapter.query<OrderPaymentRow>(
    `SELECT id, order_id, payment_method, amount_cents, payment_reference,
            shift_id, cashier_user_id, cashier_name, created_at
       FROM table_order_payments
      WHERE order_id IN (SELECT value FROM json_each(?))
      ORDER BY order_id, id`,
    [JSON.stringify(rows.map((row) => row.id))],
  )
  const paymentsByOrder = new Map<number, TableOrderPaymentRecord[]>()
  for (const row of paymentRows) {
    const current = paymentsByOrder.get(row.order_id) ?? []
    current.push(toOrderPayment(row))
    paymentsByOrder.set(row.order_id, current)
  }
  return rows.map((row) =>
    toOrder(row, linesByOrder.get(row.id) ?? [], paymentsByOrder.get(row.id) ?? []),
  )
}

export function readOrder(orderId: number, branchIds: number[] | null = null): TableOrderRecord | undefined {
  if (branchIds === null) return readOrders('o.id = ?', [orderId])[0]
  return readOrders('o.id = ? AND o.branch_id IN (SELECT value FROM json_each(?))', [
    orderId,
    JSON.stringify(branchIds),
  ])[0]
}

export function readReservation(reservationId: number): ReservationRecord | undefined {
  const row = sqliteAdapter.queryOne<ReservationRow>(RESERVATION_RECORD_SQL, [reservationId])
  return row ? toReservation(row) : undefined
}

export function readSplits(ids: number[]): BillSplitRecord[] {
  return sqliteAdapter
    .query<SplitRow>(
      'SELECT * FROM bill_splits WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id',
      [JSON.stringify(ids)],
    )
    .map(toSplit)
}

export type TableCounts = Pick<TablesSnapshot['summary'], 'total' | 'available' | 'occupied' | 'reserved' | 'cleaning'>

/** The dashboard's five numbers, without building a snapshot. */
export function readTableCounts(): TableCounts {
  return sqliteAdapter.queryOne<TableCounts>(
    `SELECT COUNT(*) AS total,
            COUNT(*) FILTER (WHERE t.status = 'available') AS available,
            COUNT(*) FILTER (WHERE t.status = 'occupied') AS occupied,
            COUNT(*) FILTER (WHERE t.status = 'reserved') AS reserved,
            COUNT(*) FILTER (WHERE t.status = 'cleaning') AS cleaning
       FROM dining_tables t JOIN zones z ON z.id = t.zone_id
      WHERE t.is_active = 1`,
  )!
}

export function readSnapshot(branchIds: number[] | null = null): TablesSnapshot {
  const zones = sqliteAdapter.query<ZoneRow>('SELECT * FROM zones ORDER BY sort_order, id').map(toZone)
  const tables = sqliteAdapter
    .query<TableRow>(
      `SELECT t.*, z.name AS zone_name, z.key AS zone_key
         FROM dining_tables t JOIN zones z ON z.id = t.zone_id
        WHERE t.is_active = 1
        ORDER BY z.sort_order, t.number`,
    )
    .map(toTable)
  const customers = sqliteAdapter
    .query<CustomerRow>(
      `SELECT c.id, c.name, c.phone, c.email, c.notes,
              COUNT(o.id) AS order_count,
              MAX(COALESCE(o.completed_at, o.created_at)) AS last_order_at
         FROM customers c LEFT JOIN table_orders o ON o.customer_id = c.id
        GROUP BY c.id ORDER BY c.name`,
    )
    .map(toCustomer)
  // Every open reservation, plus the latest few closed ones for each customer.
  const reservations = sqliteAdapter
    .query<ReservationRow>(
      `${RESERVATION_SELECT}
        WHERE r.id IN (
          SELECT id FROM reservations WHERE status IN ('upcoming', 'seated')
          UNION
          SELECT x.id FROM customers cu
            JOIN reservations x ON x.id IN (
              SELECT id FROM reservations y
               WHERE y.customer_id = cu.id
               ORDER BY y.reservation_at DESC, y.id DESC
               LIMIT ?))
        ORDER BY r.reservation_at DESC, r.id DESC`,
      [RECENT_ORDERS],
    )
    .map(toReservation)
  // Every open order, plus the latest few finished ones for each table and each
  // customer.
  const chosen = sqliteAdapter
    .query<{ id: number }>(SNAPSHOT_ORDER_IDS_SQL, [RECENT_ORDERS, RECENT_ORDERS])
    .map((row) => row.id)
  const orders =
    branchIds === null
      ? readOrders('o.id IN (SELECT value FROM json_each(?))', [JSON.stringify(chosen)])
      : readOrders(
          'o.id IN (SELECT value FROM json_each(?)) AND o.branch_id IN (SELECT value FROM json_each(?))',
          [JSON.stringify(chosen), JSON.stringify(branchIds)],
        )
  const activities = sqliteAdapter
    .query<ActivityRow>(SNAPSHOT_ACTIVITY_SQL, [RECENT_ACTIVITIES])
    .map(toActivity)
  const splits = sqliteAdapter
    .query<SplitRow>(
      'SELECT * FROM bill_splits WHERE order_id IN (SELECT value FROM json_each(?)) ORDER BY id DESC',
      [JSON.stringify(chosen)],
    )
    .map(toSplit)
  const mergeRows = sqliteAdapter.query<MergeRow>('SELECT * FROM table_merges ORDER BY id DESC')
  const mergeMemberRows = sqliteAdapter.query<{ merge_id: number; table_id: number }>(
    'SELECT merge_id, table_id FROM table_merge_members ORDER BY id',
  )
  const membersByMerge = new Map<number, number[]>()
  for (const member of mergeMemberRows) {
    const current = membersByMerge.get(member.merge_id) ?? []
    current.push(member.table_id)
    membersByMerge.set(member.merge_id, current)
  }
  const merges = mergeRows.map((row) => toMerge(row, membersByMerge.get(row.id) ?? []))
  const rolesByUser = new Map<number, string[]>()
  for (const { user_id, key } of sqliteAdapter.query<{ user_id: number; key: string }>(
    `SELECT ur.user_id, r.key FROM user_roles ur JOIN roles r ON r.id = ur.role_id ORDER BY r.id`,
  )) {
    const current = rolesByUser.get(user_id) ?? []
    current.push(key)
    rolesByUser.set(user_id, current)
  }
  const staff = sqliteAdapter
    .query<StaffRow>(
      `SELECT id, username, full_name FROM users WHERE is_active = 1 ORDER BY full_name, id`,
    )
    .map((row) => toStaff(row, rolesByUser.get(row.id) ?? []))
  const waiterSections = sqliteAdapter
    .query<WaiterSectionRow>(
      `SELECT ws.zone_id, z.name AS zone_name, ws.user_id, u.full_name AS user_name
         FROM waiter_sections ws
         JOIN zones z ON z.id = ws.zone_id
         JOIN users u ON u.id = ws.user_id
        ORDER BY z.sort_order, z.id`,
    )
    .map(toWaiterSection)

  const today = new Date().toISOString().slice(0, 10)
  const activeOrderByTable = new Map<number, TableOrderRecord>()
  for (const order of orders) {
    if (order.tableId !== null && isActiveOrderStatus(order.status)) {
      activeOrderByTable.set(order.tableId, order)
    }
  }
  const serviceCounts: Record<ServiceStatus, number> = {
    free: 0,
    occupied: 0,
    ordered: 0,
    bill_printed: 0,
    paid: 0,
    reserved: 0,
    cleaning: 0,
  }
  for (const table of tables) {
    serviceCounts[deriveServiceStatus(table, activeOrderByTable.get(table.id))] += 1
  }

  return {
    zones,
    tables,
    customers,
    reservations,
    orders,
    activities,
    splits,
    merges,
    staff,
    waiterSections,
    summary: {
      total: tables.length,
      available: tables.filter((table) => table.status === 'available').length,
      occupied: tables.filter((table) => table.status === 'occupied').length,
      reserved: tables.filter((table) => table.status === 'reserved').length,
      cleaning: tables.filter((table) => table.status === 'cleaning').length,
      free: serviceCounts.free,
      ordered: serviceCounts.ordered,
      billPrinted: serviceCounts.bill_printed,
      paid: serviceCounts.paid,
      activeOrders: orders.filter((order) => isActiveOrderStatus(order.status)).length,
      upcomingReservations: reservations.filter(
        (reservation) =>
          reservation.status === 'upcoming' && reservation.reservationAt.slice(0, 10) === today,
      ).length,
    },
  }
}
