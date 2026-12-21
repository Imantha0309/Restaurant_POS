import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { ok, fail } from './error-handling'
import { AppError } from './error-handling'
import {
  requirePermission as requireContextPermission,
  type ActorContext,
} from './rbac-service'
import type { CustomerRecord } from './tables-types'

export interface CreateCustomerInput {
  name: string
  phone: string | null
  email: string | null
  notes: string | null
}

const MAX_NAME_LENGTH = 120
const MAX_NOTES_LENGTH = 1000

function normalizePhone(value: string | null): string | null {
  if (value === null || value === undefined) return null
  const trimmed = value.trim()
  return trimmed.length === 0 ? null : trimmed
}

function normalizeEmail(value: string | null): string | null {
  if (value === null || value === undefined) return null
  const trimmed = value.trim()
  if (trimmed.length === 0) return null
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    throw new AppError('VALIDATION_ERROR', 'Email must be a valid email address.')
  }
  return trimmed
}

export function createCustomer(
  input: CreateCustomerInput,
  actor: ActorContext,
): Promise<{ ok: true; data: CustomerRecord } | { ok: false; error: string; code?: string }> {
  requireContextPermission(actor, 'customers.manage')

  const name = typeof input.name === 'string' ? input.name.trim() : ''
  if (name.length < 1 || name.length > MAX_NAME_LENGTH) {
    throw new AppError('VALIDATION_ERROR', `Name must be 1-${MAX_NAME_LENGTH} characters.`)
  }
  const phone = normalizePhone(input.phone)
  const email = normalizeEmail(input.email)
  const notes =
    input.notes === null || input.notes === undefined
      ? null
      : String(input.notes).slice(0, MAX_NOTES_LENGTH)

  const result = sqliteAdapter.execute(
    `INSERT INTO customers (name, phone, email, notes) VALUES (?, ?, ?, ?)`,
    [name, phone, email, notes],
  )

  const created = sqliteAdapter.queryOne<CustomerRecord>(
    `SELECT id, name, phone, email, notes, created_at, updated_at,
            (SELECT COUNT(*) FROM table_orders WHERE customer_id = id) AS orderCount,
            (SELECT last_order_at FROM table_orders WHERE customer_id = id ORDER BY created_at DESC LIMIT 1) AS lastOrderAt
     FROM customers WHERE id = ?`,
    [Number(result.lastInsertRowid)],
  )

  recordAudit({
    userId: actor.userId,
    action: 'customer.created',
    module: 'customers',
    recordRef: `customer:${created?.id}`,
    after: { name, phone, email, notes },
  })

  return ok(created!)
}

export function listCustomers(): Promise<{ ok: true; data: CustomerRecord[] } | { ok: false; error: string; code?: string }> {
  const customers = sqliteAdapter.query<CustomerRecord>(
    `SELECT id, name, phone, email, notes, created_at, updated_at, (SELECT COUNT(*) FROM table_orders WHERE customer_id = id) AS orderCount, (SELECT last_order_at FROM table_orders WHERE customer_id = id ORDER BY created_at DESC LIMIT 1) AS lastOrderAt FROM customers ORDER BY name`,
  )

  return ok(customers)
}

export function getCustomer(customerId: number): Promise<{ ok: true; data: CustomerRecord } | { ok: false; error: string; code?: string }> {
  const customer = sqliteAdapter.queryOne<CustomerRecord>(
    `SELECT id, name, phone, email, notes, created_at, updated_at, (SELECT COUNT(*) FROM table_orders WHERE customer_id = id) AS orderCount, (SELECT last_order_at FROM table_orders WHERE customer_id = id ORDER BY created_at DESC LIMIT 1) AS lastOrderAt FROM customers WHERE id = ?`,
    [customerId],
  )

  if (!customer) return fail('Customer not found.')

  return ok(customer)
}

export function updateCustomer(
  id: number,
  input: Partial<CreateCustomerInput>,
  actor: ActorContext,
): Promise<{ ok: true; data: CustomerRecord } | { ok: false; error: string; code?: string }> {
  requireContextPermission(actor, 'customers.manage')

  const before = sqliteAdapter.queryOne<{ id: number; name: string; phone: string | null; email: string | null; notes: string | null }>(
    'SELECT id, name, phone, email, notes FROM customers WHERE id = ?',
    [id],
  )
  if (!before) return fail('Customer not found.')

  const updates: string[] = []
  const values: unknown[] = []
  const after: Record<string, unknown> = {}

  if (input.name !== undefined) {
    const name = input.name.trim()
    if (name.length < 1 || name.length > MAX_NAME_LENGTH) {
      throw new AppError('VALIDATION_ERROR', `Name must be 1-${MAX_NAME_LENGTH} characters.`)
    }
    updates.push(`name = ?`)
    values.push(name)
    after.name = name
  }
  if (input.phone !== undefined) {
    const phone = normalizePhone(input.phone)
    updates.push(`phone = ?`)
    values.push(phone)
    after.phone = phone
  }
  if (input.email !== undefined) {
    const email = normalizeEmail(input.email)
    updates.push(`email = ?`)
    values.push(email)
    after.email = email
  }
  if (input.notes !== undefined) {
    const notes =
      input.notes === null || input.notes === undefined
        ? null
        : String(input.notes).slice(0, MAX_NOTES_LENGTH)
    updates.push(`notes = ?`)
    values.push(notes)
    after.notes = notes
  }

  if (updates.length === 0) return fail('No fields to update.')

  values.push(id)

  sqliteAdapter.execute(
    `UPDATE customers SET ${updates.join(', ')} WHERE id = ?`,
    values,
  )

  const updated = getCustomer(id)

  recordAudit({
    userId: actor.userId,
    action: 'customer.updated',
    module: 'customers',
    recordRef: `customer:${id}`,
    before: { name: before.name, phone: before.phone, email: before.email, notes: before.notes },
    after,
  })

  return updated
}

export function removeCustomer(
  id: number,
  actor: ActorContext,
): Promise<{ ok: true; data: { deleted: boolean } } | { ok: false; error: string; code?: string }> {
  requireContextPermission(actor, 'customers.manage')

  const before = sqliteAdapter.queryOne<{ id: number }>('SELECT id FROM customers WHERE id = ?', [id])
  if (!before) return fail('Customer not found.')

  const result = sqliteAdapter.execute(
    `DELETE FROM customers WHERE id = ?`,
    [id],
  )

  recordAudit({
    userId: actor.userId,
    action: 'customer.removed',
    module: 'customers',
    recordRef: `customer:${id}`,
    before: { id: before.id },
  })

  return ok({ deleted: result.changes > 0 })
}
