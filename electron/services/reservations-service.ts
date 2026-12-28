import { recordAudit } from './audit-service'
import { getAccessibleBranchIds, resolveWriteBranchId } from './rbac-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { nextOrderNo as nextDocumentOrderNo } from './numbering'
import {
  assertTableOperationAccess,
  getActiveOrderRow,
  getTableRow,
  readReservation,
  readSnapshot,
  recordTableActivity,
  requireTablesActor,
} from './tables-shared'
import type {
  CreateReservationInput,
  ReservationRecord,
  TablesSnapshot,
  UpdateReservationInput,
} from './tables-types'

interface ReservationRow {
  id: number
  customer_id: number
  table_id: number | null
  reservation_at: string
  guests: number
  status: ReservationRecord['status']
  checked_in_at: string | null
}

function objectInput(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be an object.`)
  }
  return value as Record<string, unknown>
}

function text(value: unknown, label: string, required = true, maxLength?: number): string {
  if (typeof value !== 'string') {
    if (!required && (value === null || value === undefined)) return ''
    throw new AppError('VALIDATION_ERROR', `${label} must be text.`)
  }
  const trimmed = value.trim()
  if (required && trimmed.length === 0) {
    throw new AppError('VALIDATION_ERROR', `${label} is required.`)
  }
  if (maxLength !== undefined && trimmed.length > maxLength) {
    throw new AppError('VALIDATION_ERROR', `${label} must be at most ${maxLength} characters.`)
  }
  return trimmed
}

function optionalId(value: unknown, label: string): number | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a table id.`)
  }
  return value
}

function integer(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a whole number.`)
  }
  return value
}

function normalizeDateTime(value: unknown): string {
  const raw = text(value, 'Reservation time')
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError('VALIDATION_ERROR', 'Reservation time is not valid.')
  }
  return parsed.toISOString().slice(0, 19).replace('T', ' ')
}

function getReservationRow(id: number): ReservationRow | undefined {
  return sqliteAdapter.queryOne<ReservationRow>(
    'SELECT id, customer_id, table_id, reservation_at, guests, status, checked_in_at FROM reservations WHERE id = ?',
    [id],
  )
}

function getReservationRecord(id: number): ReservationRecord | undefined {
  return readReservation(id)
}

function assertTableAssignable(
  tableId: number,
  guests: number,
  options: { ignoreReservationId?: number; allowSameActiveReservation?: boolean } = {},
): void {
  const table = getTableRow(tableId)
  if (!table) throw new AppError('NOT_FOUND', 'Table was not found.')
  if (table.status !== 'available' && table.status !== 'reserved') {
    throw new AppError('VALIDATION_ERROR', `${table.number} is not available for reservations.`)
  }
  if (getActiveOrderRow(tableId)) {
    throw new AppError('VALIDATION_ERROR', `${table.number} has an active order.`)
  }
  const activeReservationId = table.active_reservation_id
  if (
    activeReservationId !== null &&
    !(options.allowSameActiveReservation && activeReservationId === options.ignoreReservationId)
  ) {
    throw new AppError('VALIDATION_ERROR', `${table.number} already has an active reservation.`)
  }
  if (guests > table.seats) {
    throw new AppError('VALIDATION_ERROR', `${table.number} seats only ${table.seats} guests.`)
  }
}

/**
 * Prevent conflicting reservations for the same table and time.
 * A conflict is any other active reservation on the same table whose
 * reservation_at falls within 120 minutes of the requested time.
 */
function assertNoReservationConflict(
  tableId: number,
  reservationAt: string,
  ignoreReservationId?: number,
): void {
  const conflict = sqliteAdapter.queryOne<{ id: number; reservation_at: string }>(
    `SELECT id, reservation_at
       FROM reservations
      WHERE table_id = ?
        AND status IN ('upcoming', 'seated')
        AND (? IS NULL OR id <> ?)
        AND abs((julianday(reservation_at) - julianday(?)) * 24 * 60) < 120
      LIMIT 1`,
    [tableId, ignoreReservationId ?? null, ignoreReservationId ?? null, reservationAt],
  )
  if (conflict) {
    throw new AppError(
      'VALIDATION_ERROR',
      `This table already has a reservation near ${conflict.reservation_at}. Choose a different time or table.`,
    )
  }
}

function parseCreateInput(value: unknown): CreateReservationInput {
  const input = objectInput(value, 'Reservation')
  const guests = integer(input.guests, 'Guests')
  if (guests < 1 || guests > 20) {
    throw new AppError('VALIDATION_ERROR', 'Guests must be between 1 and 20.')
  }
  const preferredZoneId = optionalId(input.preferredZoneId, 'Preferred area')
  if (preferredZoneId !== null) {
    const zone = sqliteAdapter.queryOne<{ id: number }>('SELECT id FROM zones WHERE id = ?', [preferredZoneId])
    if (!zone) throw new AppError('VALIDATION_ERROR', 'Preferred area was not found.')
  }
  return {
    customerName: text(input.customerName, 'Customer name', true, 120),
    phone: text(input.phone, 'Phone', false, 40) || null,
    tableId: optionalId(input.tableId, 'Table'),
    reservationAt: normalizeDateTime(input.reservationAt),
    guests,
    notes: text(input.notes, 'Notes', false, 1000) || null,
    preferredZoneId,
    specialRequests: text(input.specialRequests, 'Special requests', false, 1000) || null,
  }
}

function parseUpdateInput(value: unknown): UpdateReservationInput {
  const input = objectInput(value, 'Reservation')
  return { ...parseCreateInput(value), id: integer(input.id, 'Reservation id') }
}

export function listReservations(token: unknown): TablesSnapshot {
  const actor = requireTablesActor(token, 'tables.view')
  return readSnapshot(getAccessibleBranchIds(actor))
}

export function createReservation(token: unknown, value: unknown): ReservationRecord {
  const actor = requireTablesActor(token, 'reservations.manage')
  const input = parseCreateInput(value)
  return sqliteAdapter.transaction(() => {
    if (input.tableId !== null) {
      assertTableOperationAccess(actor, input.tableId)
      assertTableAssignable(input.tableId, input.guests)
      assertNoReservationConflict(input.tableId, input.reservationAt)
    }
    const customer = sqliteAdapter.execute(
      `INSERT INTO customers (name, phone, notes) VALUES (?, ?, ?)`,
      [input.customerName, input.phone, input.notes],
    )
    const reservation = sqliteAdapter.execute(
      `INSERT INTO reservations
        (customer_id, table_id, reservation_at, guests, status, payment_status, notes, preferred_zone_id, special_requests)
       VALUES (?, ?, ?, ?, 'upcoming', 'pending', ?, ?, ?)`,
      [
        customer.lastInsertRowid,
        input.tableId,
        input.reservationAt,
        input.guests,
        input.notes,
        input.preferredZoneId,
        input.specialRequests,
      ],
    )
    const reservationId = reservation.lastInsertRowid
    if (input.tableId !== null) {
      sqliteAdapter.execute(
        `UPDATE dining_tables
            SET status = 'reserved', active_reservation_id = ?, updated_at = datetime('now')
          WHERE id = ?`,
        [reservationId, input.tableId],
      )
      recordTableActivity(
        input.tableId,
        'reservation_created',
        'available',
        'reserved',
        { reservationId, customer: input.customerName },
        actor,
      )
    } else {
      recordAudit({
        userId: actor.userId,
        action: 'tables.reservation_created',
        module: 'tables',
        recordRef: `reservation:${reservationId}`,
        after: { customer: input.customerName, reservationAt: input.reservationAt },
      })
    }
    return getReservationRecord(reservationId)!
  })
}

export function updateReservation(token: unknown, value: unknown): ReservationRecord {
  const actor = requireTablesActor(token, 'reservations.manage')
  const input = parseUpdateInput(value)
  return sqliteAdapter.transaction(() => {
    const reservation = getReservationRow(input.id)
    if (!reservation) throw new AppError('NOT_FOUND', 'Reservation was not found.')
    if (!['upcoming', 'seated'].includes(reservation.status)) {
      throw new AppError('VALIDATION_ERROR', 'Only active reservations can be edited.')
    }
    if (reservation.table_id !== null) assertTableOperationAccess(actor, reservation.table_id)

    const nextTableId = input.tableId
    if (nextTableId !== null) {
      assertTableOperationAccess(actor, nextTableId)
      const sameTable = reservation.table_id === nextTableId
      assertTableAssignable(nextTableId, input.guests, {
        ignoreReservationId: input.id,
        allowSameActiveReservation: sameTable,
      })
      assertNoReservationConflict(nextTableId, input.reservationAt, input.id)
    }

    // Release previous table if it changed (and it was the active reservation link).
    if (reservation.table_id !== null && reservation.table_id !== nextTableId) {
      sqliteAdapter.execute(
        `UPDATE dining_tables
            SET active_reservation_id = NULL,
                status = CASE WHEN status = 'reserved' THEN 'available' ELSE status END,
                updated_at = datetime('now')
          WHERE id = ? AND active_reservation_id = ?`,
        [reservation.table_id, input.id],
      )
      recordTableActivity(
        reservation.table_id,
        'reservation_moved',
        'reserved',
        reservation.table_id === nextTableId ? 'reserved' : 'available',
        { reservationId: input.id },
        actor,
      )
    }

    // Update the customer record attached to this reservation.
    sqliteAdapter.execute(
      `UPDATE customers SET name = ?, phone = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`,
      [input.customerName, input.phone, input.notes, reservation.customer_id],
    )

    sqliteAdapter.execute(
      `UPDATE reservations
          SET table_id = ?, reservation_at = ?, guests = ?, notes = ?, preferred_zone_id = ?, special_requests = ?, updated_at = datetime('now')
        WHERE id = ?`,
      [
        nextTableId,
        input.reservationAt,
        input.guests,
        input.notes,
        input.preferredZoneId,
        input.specialRequests,
        input.id,
      ],
    )

    if (nextTableId !== null) {
      const nextStatus = reservation.status === 'seated' ? 'occupied' : 'reserved'
      sqliteAdapter.execute(
        `UPDATE dining_tables
            SET status = CASE WHEN status = 'occupied' THEN 'occupied' ELSE ? END,
                active_reservation_id = ?, updated_at = datetime('now')
          WHERE id = ?`,
        [nextStatus, input.id, nextTableId],
      )
    }

    recordAudit({
      userId: actor.userId,
      action: 'tables.reservation_updated',
      module: 'tables',
      recordRef: `reservation:${input.id}`,
      after: { tableId: nextTableId, reservationAt: input.reservationAt, guests: input.guests },
    })
    return getReservationRecord(input.id)!
  })
}

export function assignReservation(token: unknown, reservationIdValue: unknown, tableIdValue: unknown): ReservationRecord {
  const actor = requireTablesActor(token, 'reservations.manage')
  const reservationId = integer(reservationIdValue, 'Reservation id')
  const tableId = integer(tableIdValue, 'Table id')
  return sqliteAdapter.transaction(() => {
    const reservation = getReservationRow(reservationId)
    if (!reservation) throw new AppError('NOT_FOUND', 'Reservation was not found.')
    if (!['upcoming', 'seated'].includes(reservation.status)) {
      throw new AppError('VALIDATION_ERROR', 'Only active reservations can be assigned.')
    }
    if (reservation.table_id !== null) {
      assertTableOperationAccess(actor, reservation.table_id)
    }
    assertTableOperationAccess(actor, tableId)
    const sameTable = reservation.table_id === tableId
    assertTableAssignable(tableId, reservation.guests, {
      ignoreReservationId: reservationId,
      allowSameActiveReservation: sameTable,
    })
    assertNoReservationConflict(tableId, reservation.reservation_at, reservationId)

    if (reservation.table_id !== null && reservation.table_id !== tableId) {
      sqliteAdapter.execute(
        `UPDATE dining_tables
            SET active_reservation_id = NULL,
                status = CASE WHEN status = 'reserved' THEN 'available' ELSE status END,
                updated_at = datetime('now')
          WHERE id = ? AND active_reservation_id = ?`,
        [reservation.table_id, reservationId],
      )
      recordTableActivity(
        reservation.table_id,
        'reservation_moved',
        'reserved',
        'available',
        { reservationId },
        actor,
      )
    }
    sqliteAdapter.execute(
      `UPDATE reservations SET table_id = ?, updated_at = datetime('now') WHERE id = ?`,
      [tableId, reservationId],
    )
    sqliteAdapter.execute(
      `UPDATE dining_tables
          SET status = CASE WHEN status = 'occupied' THEN 'occupied' ELSE 'reserved' END,
              active_reservation_id = ?, updated_at = datetime('now')
        WHERE id = ?`,
      [reservationId, tableId],
    )
    recordTableActivity(tableId, 'reservation_assigned', 'available', 'reserved', { reservationId }, actor)
    return getReservationRecord(reservationId)!
  })
}

export function checkInReservation(token: unknown, reservationIdValue: unknown): ReservationRecord {
  const actor = requireTablesActor(token, 'reservations.manage')
  const reservationId = integer(reservationIdValue, 'Reservation id')
  return sqliteAdapter.transaction(() => {
    const reservation = getReservationRow(reservationId)
    if (!reservation) throw new AppError('NOT_FOUND', 'Reservation was not found.')
    if (reservation.status !== 'upcoming') {
      throw new AppError('VALIDATION_ERROR', 'Only upcoming reservations can be checked in.')
    }
    if (reservation.checked_in_at) {
      throw new AppError('VALIDATION_ERROR', 'This reservation is already checked in.')
    }
    if (reservation.table_id === null) {
      throw new AppError('VALIDATION_ERROR', 'Assign a table before checking in this reservation.')
    }
    assertTableOperationAccess(actor, reservation.table_id)
    sqliteAdapter.execute(
      `UPDATE reservations SET checked_in_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
      [reservationId],
    )
    recordTableActivity(
      reservation.table_id,
      'reservation_checked_in',
      'reserved',
      'reserved',
      { reservationId },
      actor,
    )
    return getReservationRecord(reservationId)!
  })
}

export function seatReservation(token: unknown, reservationIdValue: unknown) {
  const actor = requireTablesActor(token, 'reservations.manage')
  const reservationId = integer(reservationIdValue, 'Reservation id')
  return sqliteAdapter.transaction(() => {
    const reservation = getReservationRow(reservationId)
    if (!reservation) throw new AppError('NOT_FOUND', 'Reservation was not found.')
    if (reservation.status !== 'upcoming') {
      throw new AppError('VALIDATION_ERROR', 'Only upcoming reservations can be seated.')
    }
    if (reservation.table_id === null) {
      throw new AppError('VALIDATION_ERROR', 'Assign a table before seating this reservation.')
    }
    const table = getTableRow(reservation.table_id)
    if (!table) throw new AppError('NOT_FOUND', 'Assigned table was not found.')
    assertTableOperationAccess(actor, table.id)
    if (getActiveOrderRow(table.id)) {
      throw new AppError('VALIDATION_ERROR', `${table.number} already has an active order.`)
    }
    const orderNo = nextDocumentOrderNo()
    const fullReservation = getReservationRecord(reservationId)!
    const created = sqliteAdapter.execute(
      `INSERT INTO table_orders
        (order_no, table_id, customer_id, reservation_id, order_type, status, payment_status, cashier_name, branch_id)
       VALUES (?, ?, ?, ?, 'dine_in', 'new', 'unpaid', ?, ?)`,
      [
        orderNo,
        table.id,
        fullReservation.customerId,
        reservationId,
        actor.fullName || null,
        resolveWriteBranchId(actor),
      ],
    )
    sqliteAdapter.execute(
      `UPDATE reservations SET status = 'seated', updated_at = datetime('now') WHERE id = ?`,
      [reservationId],
    )
    sqliteAdapter.execute(
      `UPDATE dining_tables
          SET status = 'occupied', occupancy_started_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?`,
      [table.id],
    )
    recordTableActivity(
      table.id,
      'reservation_seated',
      'reserved',
      'occupied',
      { reservationId, orderNo },
      actor,
      created.lastInsertRowid,
    )
    return getReservationRecord(reservationId)!
  })
}

export function completeReservation(token: unknown, reservationIdValue: unknown): ReservationRecord {
  const actor = requireTablesActor(token, 'reservations.manage')
  const reservationId = integer(reservationIdValue, 'Reservation id')
  return sqliteAdapter.transaction(() => {
    const reservation = getReservationRow(reservationId)
    if (!reservation) throw new AppError('NOT_FOUND', 'Reservation was not found.')
    if (!['upcoming', 'seated'].includes(reservation.status)) {
      throw new AppError('VALIDATION_ERROR', 'This reservation is already closed.')
    }
    if (reservation.status === 'seated' && reservation.table_id !== null) {
      const activeOrder = getActiveOrderRow(reservation.table_id)
      if (activeOrder) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Complete or transfer the active order before completing this reservation.',
        )
      }
    }
    sqliteAdapter.execute(
      `UPDATE reservations SET status = 'completed', updated_at = datetime('now') WHERE id = ?`,
      [reservationId],
    )
    if (reservation.table_id !== null) {
      assertTableOperationAccess(actor, reservation.table_id)
      const activeOrder = getActiveOrderRow(reservation.table_id)
      if (!activeOrder) {
        sqliteAdapter.execute(
          `UPDATE dining_tables
              SET status = CASE WHEN status IN ('reserved', 'occupied') THEN 'available' ELSE status END,
                  active_reservation_id = CASE WHEN active_reservation_id = ? THEN NULL ELSE active_reservation_id END,
                  occupancy_started_at = NULL,
                  updated_at = datetime('now')
            WHERE id = ?`,
          [reservationId, reservation.table_id],
        )
        recordTableActivity(
          reservation.table_id,
          'reservation_completed',
          'reserved',
          'available',
          { reservationId },
          actor,
        )
      }
    }
    return getReservationRecord(reservationId)!
  })
}

export function cancelReservation(token: unknown, reservationIdValue: unknown): ReservationRecord {
  const actor = requireTablesActor(token, 'reservations.manage')
  const reservationId = integer(reservationIdValue, 'Reservation id')
  return sqliteAdapter.transaction(() => {
    const reservation = getReservationRow(reservationId)
    if (!reservation) throw new AppError('NOT_FOUND', 'Reservation was not found.')
    if (!['upcoming', 'seated'].includes(reservation.status)) {
      throw new AppError('VALIDATION_ERROR', 'This reservation is already closed.')
    }
    sqliteAdapter.execute(
      `UPDATE reservations SET status = 'cancelled', updated_at = datetime('now') WHERE id = ?`,
      [reservationId],
    )
    if (reservation.table_id !== null) {
      assertTableOperationAccess(actor, reservation.table_id)
      const activeOrder = getActiveOrderRow(reservation.table_id)
      if (!activeOrder) {
        sqliteAdapter.execute(
          `UPDATE dining_tables
              SET status = CASE WHEN status = 'reserved' THEN 'available' ELSE status END,
                  active_reservation_id = CASE WHEN active_reservation_id = ? THEN NULL ELSE active_reservation_id END,
                  occupancy_started_at = NULL,
                  updated_at = datetime('now')
            WHERE id = ?`,
          [reservationId, reservation.table_id],
        )
        recordTableActivity(
          reservation.table_id,
          'reservation_cancelled',
          'reserved',
          'available',
          { reservationId },
          actor,
        )
      }
    }
    return getReservationRecord(reservationId)!
  })
}
