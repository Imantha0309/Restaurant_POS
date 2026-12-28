import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { isFeatureEnabled } from './feature-service'
import { toCents, toRupees } from './money'
import { getAccessibleBranchIds } from './rbac-service'
import {
  assertGeometry,
  assertTableNumberAvailable,
  assertTableOperationAccess,
  getActiveOrderRow,
  getStaffRow,
  getTableRow,
  getWaiterSectionRow,
  getZone,
  readSnapshot,
  recordTableActivity,
  requireTablesActor,
  TABLE_SHAPES,
  TABLE_STATUSES,
  toTable,
  toZone,
} from './tables-shared'
import type { ZoneRow } from './tables-shared'
import type {
  CreateTableInput,
  CreateZoneInput,
  DiningTableRecord,
  LayoutPositionInput,
  TableShape,
  TableStatus,
  TablesSnapshot,
  UpdateTableInput,
  UpdateZoneInput,
  ZoneRecord,
} from './tables-types'

function objectInput(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be an object.`)
  }
  return value as Record<string, unknown>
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

function nullableText(value: unknown, label: string): string | null {
  const result = text(value, label, false)
  return result.length > 0 ? result : null
}

function number(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a number.`)
  }
  return value
}

function integer(value: unknown, label: string): number {
  const result = number(value, label)
  if (!Number.isInteger(result)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a whole number.`)
  }
  return result
}

function optionalInteger(value: unknown, label: string): number | null {
  if (value === null || value === undefined || value === '') return null
  return integer(value, label)
}

function shape(value: unknown): TableShape {
  const result = text(value, 'Shape')
  if (!TABLE_SHAPES.includes(result as TableShape)) {
    throw new AppError('VALIDATION_ERROR', 'Unknown table shape.')
  }
  return result as TableShape
}

function status(value: unknown): TableStatus {
  const result = text(value, 'Status')
  if (!TABLE_STATUSES.includes(result as TableStatus)) {
    throw new AppError('VALIDATION_ERROR', 'Unknown table status.')
  }
  return result as TableStatus
}

function parseCreateInput(
  value: unknown,
  excludeId?: number,
  fallback?: Pick<DiningTableRecord, 'waiterUserId' | 'waiterName' | 'guests' | 'minCharge'>,
): CreateTableInput {
  const input = objectInput(value, 'Table')
  const seats = integer(input.seats, 'Seating capacity')
  if (seats < 1 || seats > 20) {
    throw new AppError('VALIDATION_ERROR', 'Seating capacity must be between 1 and 20.')
  }

  const waiterUserId =
    input.waiterUserId === undefined ? (fallback?.waiterUserId ?? null) : optionalInteger(input.waiterUserId, 'Waiter')
  let waiterName =
    input.waiterName === undefined ? (fallback?.waiterName ?? null) : nullableText(input.waiterName, 'Waiter')
  if (waiterUserId !== null) {
    const staff = getStaffRow(waiterUserId)
    if (!staff) throw new AppError('VALIDATION_ERROR', 'The selected waiter is not an active user.')
    waiterName = staff.full_name
  }

  const guests = input.guests === undefined ? (fallback?.guests ?? 0) : integer(input.guests, 'Guests')
  if (guests < 0 || guests > seats) {
    throw new AppError('VALIDATION_ERROR', 'Guest count must be between 0 and the seating capacity.')
  }

  const minCharge = input.minCharge === undefined ? (fallback?.minCharge ?? 0) : number(input.minCharge, 'Minimum charge')
  if (minCharge < 0 || !Number.isFinite(minCharge)) {
    throw new AppError('VALIDATION_ERROR', 'Minimum charge cannot be negative.')
  }
  if (minCharge > 0 && !isFeatureEnabled('table_min_charge')) {
    throw new AppError(
      'FEATURE_DISABLED',
      'Enable the table minimum charge feature before setting a minimum charge.',
    )
  }

  const parsed: CreateTableInput = {
    number: text(input.number, 'Table number').toUpperCase(),
    shape: shape(input.shape),
    seats,
    zoneId: integer(input.zoneId, 'Zone'),
    status: status(input.status),
    x: number(input.x, 'X position'),
    y: number(input.y, 'Y position'),
    width: number(input.width, 'Width'),
    height: number(input.height, 'Height'),
    waiterUserId,
    waiterName,
    guests,
    minCharge,
    notes: input.notes === undefined ? null : nullableText(input.notes, 'Notes'),
  }
  if (!getZone(parsed.zoneId)) {
    throw new AppError('VALIDATION_ERROR', 'Unknown zone.')
  }
  if (parsed.status === 'occupied' || parsed.status === 'reserved') {
    throw new AppError(
      'VALIDATION_ERROR',
      'New tables start as Available or Cleaning. Open an order or assign a reservation first.',
    )
  }
  assertGeometry(parsed)
  assertTableNumberAvailable(parsed.number, excludeId)
  return parsed
}

function parseUpdateInput(value: unknown): UpdateTableInput {
  const input = objectInput(value, 'Table')
  const id = integer(input.id, 'Table id')
  const current = getTableRow(id)
  if (!current) throw new AppError('NOT_FOUND', 'Table was not found.')
  const parsed = parseCreateInput(value, id, {
    waiterUserId: current.waiter_user_id,
    waiterName: current.waiter_name,
    guests: current.guests,
    minCharge: toRupees(current.min_charge_cents),
  })
  return { ...parsed, id }
}

export function getTablesSnapshot(token: unknown): TablesSnapshot {
  const actor = requireTablesActor(token, 'tables.view')
  return readSnapshot(getAccessibleBranchIds(actor))
}

/**
 * Read-only starter data for signed-out preview sessions. It comes from SQLite
 * so the floor plan is live, but customer details are removed: the preview IPC
 * method has no token and must not expose names, phones, notes or labels.
 */
export function getTablesPreview(): TablesSnapshot {
  const snapshot = readSnapshot()
  return {
    ...snapshot,
    tables: snapshot.tables.map((table) => ({ ...table, notes: null })),
    customers: snapshot.customers.map((customer) => ({
      ...customer,
      name: 'Guest',
      phone: null,
      email: null,
      notes: null,
    })),
    reservations: snapshot.reservations.map((reservation) => ({
      ...reservation,
      customerName: 'Guest',
      customerPhone: null,
      notes: null,
      specialRequests: null,
    })),
    orders: snapshot.orders.map((order) => ({
      ...order,
      customerName: null,
      note: null,
      cashierName: null,
    })),
    activities: snapshot.activities.map((activity) => ({ ...activity, detail: null })),
    splits: snapshot.splits.map((split) => ({ ...split, customerLabel: 'Guest' })),
  }
}

export function createTable(token: unknown, value: unknown): DiningTableRecord {
  const actor = requireTablesActor(token, 'tables.manage')
  const input = parseCreateInput(value)
  return sqliteAdapter.transaction(() => {
    const section = input.waiterUserId === null ? getWaiterSectionRow(input.zoneId) : undefined
    const waiterUserId = input.waiterUserId ?? section?.user_id ?? null
    const waiterName = input.waiterUserId === null && section ? section.user_name : input.waiterName
    const created = sqliteAdapter.execute(
      `INSERT INTO dining_tables
        (number, shape, seats, zone_id, status, x, y, width, height,
         waiter_user_id, waiter_name, guests, min_charge_cents, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.number,
        input.shape,
        input.seats,
        input.zoneId,
        input.status,
        input.x,
        input.y,
        input.width,
        input.height,
        waiterUserId,
        waiterName,
        input.guests ?? 0,
        toCents(input.minCharge ?? 0),
        input.notes,
      ],
    )
    const tableId = created.lastInsertRowid
    recordTableActivity(
      tableId,
      'table_created',
      null,
      input.status,
      { number: input.number, zoneId: input.zoneId },
      actor,
    )
    return toTable(getTableRow(tableId)!)
  })
}

export function updateTable(token: unknown, value: unknown): DiningTableRecord {
  const actor = requireTablesActor(token, 'tables.manage')
  const input = parseUpdateInput(value)
  return sqliteAdapter.transaction(() => {
    const current = getTableRow(input.id)
    if (!current) throw new AppError('NOT_FOUND', 'Table was not found.')
    const maxGuests = sqliteAdapter.queryOne<{ guests: number }>(
      `SELECT MAX(guests) AS guests FROM reservations
        WHERE table_id = ? AND status IN ('upcoming', 'seated')`,
      [input.id],
    )?.guests
    if (maxGuests && maxGuests > input.seats) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Seating capacity cannot be below the largest active reservation (${maxGuests}).`,
      )
    }
    if (current.status === 'occupied' && input.status !== 'occupied' && getActiveOrderRow(input.id)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'This table has an active order. Complete or transfer the order before changing its status.',
      )
    }
    if (current.status !== input.status && input.status === 'occupied') {
      throw new AppError('VALIDATION_ERROR', 'Open an order to mark a table as occupied.')
    }
    if (current.status !== input.status && input.status === 'reserved') {
      throw new AppError('VALIDATION_ERROR', 'Assign a reservation to mark a table as reserved.')
    }

    sqliteAdapter.execute(
      `UPDATE dining_tables
         SET number = ?, shape = ?, seats = ?, zone_id = ?, status = ?, x = ?, y = ?,
             width = ?, height = ?, waiter_user_id = ?, waiter_name = ?, guests = ?,
             min_charge_cents = ?, notes = ?, updated_at = datetime('now')
       WHERE id = ?`,
      [
        input.number,
        input.shape,
        input.seats,
        input.zoneId,
        input.status,
        input.x,
        input.y,
        input.width,
        input.height,
        input.waiterUserId ?? null,
        input.waiterName,
        input.guests ?? 0,
        toCents(input.minCharge ?? 0),
        input.notes,
        input.id,
      ],
    )
    recordTableActivity(
      input.id,
      'table_updated',
      current.status,
      input.status,
      { number: input.number, seats: input.seats, zoneId: input.zoneId },
      actor,
    )
    return toTable(getTableRow(input.id)!)
  })
}

export function deleteTable(token: unknown, tableIdValue: unknown): { deleted: boolean } {
  const actor = requireTablesActor(token, 'tables.manage')
  const tableId = integer(tableIdValue, 'Table id')
  return sqliteAdapter.transaction(() => {
    const current = getTableRow(tableId)
    if (!current) throw new AppError('NOT_FOUND', 'Table was not found.')
    if (getActiveOrderRow(tableId)) {
      throw new AppError('VALIDATION_ERROR', 'A table with an active order cannot be deleted.')
    }
    const activeReservations = sqliteAdapter.queryOne<{ count: number }>(
      `SELECT COUNT(*) AS count FROM reservations
        WHERE table_id = ? AND status IN ('upcoming', 'seated')`,
      [tableId],
    )!.count
    if (activeReservations > 0) {
      throw new AppError('VALIDATION_ERROR', 'Reassign active reservations before deleting this table.')
    }
    recordTableActivity(tableId, 'table_deleted', current.status, null, { number: current.number }, actor)
    sqliteAdapter.execute('DELETE FROM dining_tables WHERE id = ?', [tableId])
    return { deleted: true }
  })
}

export function setTableStatus(token: unknown, tableIdValue: unknown, nextStatusValue: unknown): DiningTableRecord {
  const actor = requireTablesActor(token, 'tables.manage')
  const tableId = integer(tableIdValue, 'Table id')
  const nextStatus = status(nextStatusValue)
  return sqliteAdapter.transaction(() => {
    const current = getTableRow(tableId)
    if (!current) throw new AppError('NOT_FOUND', 'Table was not found.')
    const activeOrder = getActiveOrderRow(tableId)

    if (activeOrder && nextStatus !== 'occupied') {
      throw new AppError(
        'VALIDATION_ERROR',
        'Complete or transfer the active order before changing this table status.',
      )
    }
    if (nextStatus === 'occupied' && !activeOrder) {
      throw new AppError('VALIDATION_ERROR', 'Open an order before marking a table as occupied.')
    }
    if (nextStatus === 'reserved' && !current.active_reservation_id) {
      throw new AppError('VALIDATION_ERROR', 'Assign a reservation before marking a table as reserved.')
    }
    if (nextStatus === current.status) return toTable(current)

    sqliteAdapter.execute(
      `UPDATE dining_tables
         SET status = ?,
             occupancy_started_at = CASE WHEN ? = 'occupied' THEN COALESCE(occupancy_started_at, datetime('now')) ELSE NULL END,
             updated_at = datetime('now')
       WHERE id = ?`,
      [nextStatus, nextStatus, tableId],
    )
    recordTableActivity(tableId, 'status_change', current.status, nextStatus, {}, actor, activeOrder?.id ?? null)
    return toTable(getTableRow(tableId)!)
  })
}

function overlaps(
  a: LayoutPositionInput,
  b: LayoutPositionInput,
): boolean {
  const margin = 6
  return (
    a.x < b.x + b.width + margin &&
    a.x + a.width + margin > b.x &&
    a.y < b.y + b.height + margin &&
    a.y + a.height + margin > b.y
  )
}

function parseLayout(value: unknown): LayoutPositionInput[] {
  if (!Array.isArray(value)) {
    throw new AppError('VALIDATION_ERROR', 'Floor layout must be a list of table positions.')
  }
  return value.map((item) => {
    const input = objectInput(item, 'Table position')
    const parsed: LayoutPositionInput = {
      id: integer(input.id, 'Table id'),
      x: number(input.x, 'X position'),
      y: number(input.y, 'Y position'),
      width: number(input.width, 'Width'),
      height: number(input.height, 'Height'),
    }
    assertGeometry(parsed)
    return parsed
  })
}

export function saveTableLayout(token: unknown, value: unknown): DiningTableRecord[] {
  const actor = requireTablesActor(token, 'tables.manage')
  const positions = parseLayout(value)
  const ids = positions.map((position) => position.id)
  if (new Set(ids).size !== ids.length) {
    throw new AppError('VALIDATION_ERROR', 'A table appears more than once in the layout.')
  }

  return sqliteAdapter.transaction(() => {
    const rows = positions.map((position) => {
      const table = getTableRow(position.id)
      if (!table) throw new AppError('NOT_FOUND', 'A table in the layout no longer exists.')
      return { position, table }
    })

    for (let index = 0; index < rows.length; index += 1) {
      for (let other = index + 1; other < rows.length; other += 1) {
        if (
          rows[index].table.zone_id === rows[other].table.zone_id &&
          overlaps(rows[index].position, rows[other].position)
        ) {
          throw new AppError(
            'VALIDATION_ERROR',
            `${rows[index].table.number} overlaps ${rows[other].table.number}.`,
          )
        }
      }
    }

    for (const { position, table } of rows) {
      sqliteAdapter.execute(
        `UPDATE dining_tables SET x = ?, y = ?, width = ?, height = ?, updated_at = datetime('now')
          WHERE id = ?`,
        [position.x, position.y, position.width, position.height, position.id],
      )
      recordTableActivity(
        position.id,
        'layout_saved',
        table.status,
        table.status,
        { x: position.x, y: position.y, width: position.width, height: position.height },
        actor,
      )
    }
    return rows.map(({ position }) => toTable(getTableRow(position.id)!))
  })
}

function zoneKeyFrom(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return base.length > 0 ? base : 'zone'
}

function parseZoneInput(value: unknown, excludeId?: number): CreateZoneInput {
  const input = objectInput(value, 'Area')
  const name = text(input.name, 'Area name')
  if (name.length > 60) {
    throw new AppError('VALIDATION_ERROR', 'Area name must be 60 characters or fewer.')
  }
  const sortOrder = input.sortOrder === undefined ? 0 : integer(input.sortOrder, 'Sort order')
  if (sortOrder < 0 || sortOrder > 999) {
    throw new AppError('VALIDATION_ERROR', 'Sort order must be between 0 and 999.')
  }
  const key = input.key === undefined || input.key === null ? zoneKeyFrom(name) : text(input.key, 'Area key')
  const existing = sqliteAdapter.queryOne<{ id: number }>('SELECT id FROM zones WHERE key = ?', [key])
  if (existing && existing.id !== excludeId) {
    throw new AppError('VALIDATION_ERROR', `Area key "${key}" is already in use.`)
  }
  return {
    key,
    name,
    description: nullableText(input.description, 'Area description'),
    sortOrder,
  }
}

export function createZone(token: unknown, value: unknown): ZoneRecord {
  const actor = requireTablesActor(token, 'tables.manage')
  const input = parseZoneInput(value)
  return sqliteAdapter.transaction(() => {
    const created = sqliteAdapter.execute(
      `INSERT INTO zones (key, name, description, sort_order) VALUES (?, ?, ?, ?)`,
      [input.key, input.name, input.description, input.sortOrder],
    )
    const zoneId = created.lastInsertRowid
    recordAudit({
      userId: actor.userId,
      action: 'tables.area_created',
      module: 'tables',
      recordRef: `zone:${zoneId}`,
      after: { key: input.key, name: input.name },
    })
    return toZone(getZone(zoneId)!)
  })
}

export function updateZone(token: unknown, value: unknown): ZoneRecord {
  const actor = requireTablesActor(token, 'tables.manage')
  const input = objectInput(value, 'Area')
  const id = integer(input.id, 'Area id')
  const parsed: UpdateZoneInput = { ...parseZoneInput(value, id), id }
  return sqliteAdapter.transaction(() => {
    const current = getZone(id)
    if (!current) throw new AppError('NOT_FOUND', 'Area was not found.')
    sqliteAdapter.execute(
      `UPDATE zones SET key = ?, name = ?, description = ?, sort_order = ? WHERE id = ?`,
      [parsed.key, parsed.name, parsed.description, parsed.sortOrder, id],
    )
    recordAudit({
      userId: actor.userId,
      action: 'tables.area_updated',
      module: 'tables',
      recordRef: `zone:${id}`,
      before: { key: current.key, name: current.name },
      after: { key: parsed.key, name: parsed.name },
    })
    return toZone(getZone(id)!)
  })
}

export function archiveZone(token: unknown, zoneIdValue: unknown, archivedValue: unknown): ZoneRecord {
  const actor = requireTablesActor(token, 'tables.manage')
  const zoneId = integer(zoneIdValue, 'Area id')
  const archived = archivedValue === true
  return sqliteAdapter.transaction(() => {
    const zone = getZone(zoneId)
    if (!zone) throw new AppError('NOT_FOUND', 'Area was not found.')
    sqliteAdapter.execute(`UPDATE zones SET is_archived = ?, updated_at = datetime('now') WHERE id = ?`, [
      archived ? 1 : 0,
      zoneId,
    ])
    recordAudit({
      userId: actor.userId,
      action: archived ? 'tables.area_archived' : 'tables.area_restored',
      module: 'tables',
      recordRef: `zone:${zoneId}`,
      before: { name: zone.name, isArchived: zone.is_archived === 1 },
      after: { name: zone.name, isArchived: archived },
    })
    const row = sqliteAdapter.queryOne<ZoneRow>('SELECT * FROM zones WHERE id = ?', [zoneId])
    if (!row) throw new AppError('NOT_FOUND', 'Area was not found after update.')
    return toZone(row)
  })
}

export function deleteZone(token: unknown, zoneIdValue: unknown): { deleted: boolean } {
  const actor = requireTablesActor(token, 'tables.manage')
  const zoneId = integer(zoneIdValue, 'Area id')
  return sqliteAdapter.transaction(() => {
    const zone = getZone(zoneId)
    if (!zone) throw new AppError('NOT_FOUND', 'Area was not found.')
    const tableCount = sqliteAdapter.queryOne<{ count: number }>(
      'SELECT COUNT(*) AS count FROM dining_tables WHERE zone_id = ?',
      [zoneId],
    )!.count
    if (tableCount > 0) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Move or remove the ${tableCount} table(s) in ${zone.name} before deleting the area.`,
      )
    }
    sqliteAdapter.execute('DELETE FROM waiter_sections WHERE zone_id = ?', [zoneId])
    sqliteAdapter.execute('DELETE FROM zones WHERE id = ?', [zoneId])
    recordAudit({
      userId: actor.userId,
      action: 'tables.area_deleted',
      module: 'tables',
      recordRef: `zone:${zoneId}`,
      before: { key: zone.key, name: zone.name },
    })
    return { deleted: true }
  })
}

/** DIN-04: assign a waiter to one table. Reassignment needs the assign permission. */
export function assignTableWaiter(
  token: unknown,
  tableIdValue: unknown,
  userIdValue: unknown,
): DiningTableRecord {
  const actor = requireTablesActor(token, 'tables.assign_waiter')
  const tableId = integer(tableIdValue, 'Table id')
  const userId = optionalInteger(userIdValue, 'Waiter')
  return sqliteAdapter.transaction(() => {
    const table = getTableRow(tableId)
    if (!table) throw new AppError('NOT_FOUND', 'Table was not found.')
    const staff = userId === null ? null : getStaffRow(userId)
    if (userId !== null && !staff) {
      throw new AppError('VALIDATION_ERROR', 'The selected waiter is not an active user.')
    }
    sqliteAdapter.execute(
      `UPDATE dining_tables
          SET waiter_user_id = ?, waiter_name = ?, updated_at = datetime('now')
        WHERE id = ?`,
      [staff?.id ?? null, staff?.full_name ?? null, tableId],
    )
    recordTableActivity(
      tableId,
      'waiter_assigned',
      table.status,
      table.status,
      { waiterUserId: staff?.id ?? null, waiterName: staff?.full_name ?? null },
      actor,
      getActiveOrderRow(tableId)?.id ?? null,
    )
    return toTable(getTableRow(tableId)!)
  })
}

/** DIN-04: assign a responsible waiter to a whole area/section. */
export function assignZoneWaiter(
  token: unknown,
  zoneIdValue: unknown,
  userIdValue: unknown,
): { zoneId: number; userId: number | null; tablesUpdated: number } {
  const actor = requireTablesActor(token, 'tables.assign_waiter')
  const zoneId = integer(zoneIdValue, 'Area id')
  const userId = optionalInteger(userIdValue, 'Waiter')
  return sqliteAdapter.transaction(() => {
    const zone = getZone(zoneId)
    if (!zone) throw new AppError('NOT_FOUND', 'Area was not found.')
    const staff = userId === null ? null : getStaffRow(userId)
    if (userId !== null && !staff) {
      throw new AppError('VALIDATION_ERROR', 'The selected waiter is not an active user.')
    }
    if (staff) {
      sqliteAdapter.execute(
        `INSERT INTO waiter_sections (zone_id, user_id) VALUES (?, ?)
         ON CONFLICT(zone_id) DO UPDATE SET user_id = excluded.user_id`,
        [zoneId, staff.id],
      )
    } else {
      sqliteAdapter.execute('DELETE FROM waiter_sections WHERE zone_id = ?', [zoneId])
    }
    sqliteAdapter.execute(
      `UPDATE dining_tables
          SET waiter_user_id = ?, waiter_name = ?, updated_at = datetime('now')
        WHERE zone_id = ?`,
      [staff?.id ?? null, staff?.full_name ?? null, zoneId],
    )
    const tablesUpdated = sqliteAdapter.queryOne<{ count: number }>(
      'SELECT COUNT(*) AS count FROM dining_tables WHERE zone_id = ?',
      [zoneId],
    )!.count
    recordAudit({
      userId: actor.userId,
      action: 'tables.section_waiter_assigned',
      module: 'tables',
      recordRef: `zone:${zoneId}`,
      after: { userId: staff?.id ?? null, userName: staff?.full_name ?? null, tablesUpdated },
    })
    return { zoneId, userId: staff?.id ?? null, tablesUpdated }
  })
}

export function seatGuests(
  token: unknown,
  tableIdValue: unknown,
  guestsValue: unknown,
): DiningTableRecord {
  const actor = requireTablesActor(token, 'tables.operate')
  const tableId = integer(tableIdValue, 'Table id')
  const guests = integer(guestsValue, 'Guests')
  return sqliteAdapter.transaction(() => {
    const table = getTableRow(tableId)
    if (!table) throw new AppError('NOT_FOUND', 'Table was not found.')
    assertTableOperationAccess(actor, tableId)
    if (table.status !== 'available' && table.status !== 'reserved') {
      throw new AppError('VALIDATION_ERROR', 'Only an empty or reserved table can be seated.')
    }
    if (guests < 1 || guests > table.seats) {
      throw new AppError('VALIDATION_ERROR', `Guests must be between 1 and ${table.seats}.`)
    }
    // Seating guests does not open an order: the order starts with the first item.
    sqliteAdapter.execute(
      `UPDATE dining_tables
          SET status = 'occupied', guests = ?,
              occupancy_started_at = COALESCE(occupancy_started_at, datetime('now')),
              updated_at = datetime('now')
        WHERE id = ?`,
      [guests, tableId],
    )
    recordTableActivity(
      tableId,
      'guests_seated',
      table.status,
      'occupied',
      { guests },
      actor,
      getActiveOrderRow(tableId)?.id ?? null,
    )
    return toTable(getTableRow(tableId)!)
  })
}

export function setTableGuests(
  token: unknown,
  tableIdValue: unknown,
  guestsValue: unknown,
): DiningTableRecord {
  const actor = requireTablesActor(token, 'tables.operate')
  const tableId = integer(tableIdValue, 'Table id')
  const guests = integer(guestsValue, 'Guests')
  return sqliteAdapter.transaction(() => {
    const table = getTableRow(tableId)
    if (!table) throw new AppError('NOT_FOUND', 'Table was not found.')
    assertTableOperationAccess(actor, tableId)
    if (table.status !== 'occupied' && table.status !== 'reserved') {
      throw new AppError('VALIDATION_ERROR', 'Guest count can only be set for an occupied or reserved table.')
    }
    if (guests < 1 || guests > table.seats) {
      throw new AppError('VALIDATION_ERROR', `Guests must be between 1 and ${table.seats}.`)
    }
    sqliteAdapter.execute(
      `UPDATE dining_tables SET guests = ?, updated_at = datetime('now') WHERE id = ?`,
      [guests, tableId],
    )
    recordTableActivity(
      tableId,
      'guest_count_updated',
      table.status,
      table.status,
      { guests, previous: table.guests },
      actor,
      getActiveOrderRow(tableId)?.id ?? null,
    )
    return toTable(getTableRow(tableId)!)
  })
}
