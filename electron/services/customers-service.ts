import { sqliteAdapter } from './database-adapter'
import { ok, fail } from './error-handling'
import type { CustomerRecord } from './tables-types'

export interface CreateCustomerInput {
  name: string
  phone: string | null
  email: string | null
  notes: string | null
}

export function createCustomer(input: CreateCustomerInput): Promise<{ ok: true; data: CustomerRecord } | { ok: false; error: string; code?: string }> {
  const result = sqliteAdapter.execute(
    `INSERT INTO customers (name, phone, email, notes) VALUES (?, ?, ?, ?)`,
    [input.name, input.phone, input.email, input.notes],
  )

  return ok({
    id: Number(result.lastInsertRowid),
    name: input.name,
    phone: input.phone,
    email: input.email,
    notes: input.notes,
    orderCount: 0,
    lastOrderAt: null,
  })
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

export function updateCustomer(id: number, input: Partial<CreateCustomerInput>): Promise<{ ok: true; data: CustomerRecord } | { ok: false; error: string; code?: string }> {
  const updates: string[] = []
  const values: unknown[] = []

  if (input.name !== undefined) {
    updates.push(`name = ?`)
    values.push(input.name)
  }
  if (input.phone !== undefined) {
    updates.push(`phone = ?`)
    values.push(input.phone)
  }
  if (input.email !== undefined) {
    updates.push(`email = ?`)
    values.push(input.email)
  }
  if (input.notes !== undefined) {
    updates.push(`notes = ?`)
    values.push(input.notes)
  }

  if (updates.length === 0) return fail('No fields to update.')

  values.push(id)

  const result = sqliteAdapter.execute(
    `UPDATE customers SET ${updates.join(', ')} WHERE id = ?`,
    values,
  )

  return ok({
    id,
    name: input.name ?? '',
    phone: input.phone ?? null,
    email: input.email ?? null,
    notes: input.notes ?? null,
    orderCount: 0,
    lastOrderAt: null,
  })
}

export function removeCustomer(id: number): Promise<{ ok: true; data: { deleted: boolean } } | { ok: false; error: string; code?: string }> {
  sqliteAdapter.execute(
    `DELETE FROM customers WHERE id = ?`,
    [id],
  )

  return ok({ deleted: true })
}