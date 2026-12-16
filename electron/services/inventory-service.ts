import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { assertFeatureWritable } from './feature-service'
import { requirePermission as requireContextPermission, type ActorContext } from './rbac-service'

export interface InventoryItemRecord {
  id: number
  sku: string
  name: string
  category: string
  unit: string
  stockTracked: boolean
  stockQty: number
  reorderLevel: number
  createdAt: string
  updatedAt: string
}

interface InventoryItemRow {
  id: number
  sku: string
  name: string
  category: string
  unit: string
  stock_tracked: number
  stock_qty: number
  reorder_level: number
  created_at: string
  updated_at: string
}

export interface InventoryItemInput {
  sku: string
  name: string
  category: string
  unit: string
  stockTracked: boolean
  stockQty: number
  reorderLevel: number
}

const MAX_NAME = 120
const MAX_SKU = 40
const MAX_CATEGORY = 60
const MAX_UNIT = 20

function objectInput(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('VALIDATION_ERROR', 'Inventory item details are required.')
  }
  return value as Record<string, unknown>
}

function text(value: unknown, label: string, max: number, required = true): string {
  if (typeof value !== 'string') {
    if (!required && (value === null || value === undefined)) return ''
    throw new AppError('VALIDATION_ERROR', `${label} must be text.`)
  }
  const trimmed = value.trim()
  if (required && trimmed.length === 0) {
    throw new AppError('VALIDATION_ERROR', `${label} is required.`)
  }
  if (trimmed.length > max) {
    throw new AppError('VALIDATION_ERROR', `${label} must be ${max} characters or fewer.`)
  }
  return trimmed
}

function bool(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') {
    throw new AppError('VALIDATION_ERROR', `${label} must be true or false.`)
  }
  return value
}

function qtyNumber(value: unknown, label: string): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a number.`)
  }
  if (n < 0) {
    throw new AppError('VALIDATION_ERROR', `${label} cannot be negative.`)
  }
  // Keep quantities sane (supports decimals like 1.5 kg).
  return Math.round(n * 1000) / 1000
}

function integerId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid item id is required.')
  }
  return value
}

function normalizeInput(raw: unknown): InventoryItemInput {
  const value = objectInput(raw)
  const stockTracked = bool(value.stockTracked, 'Stock tracking')
  return {
    sku: text(value.sku, 'SKU', MAX_SKU),
    name: text(value.name, 'Name', MAX_NAME),
    category: text(value.category, 'Category', MAX_CATEGORY, false),
    unit: text(value.unit, 'Unit', MAX_UNIT) || 'pcs',
    stockTracked,
    stockQty: stockTracked ? qtyNumber(value.stockQty ?? 0, 'Quantity') : 0,
    reorderLevel: stockTracked ? qtyNumber(value.reorderLevel ?? 0, 'Reorder level') : 0,
  }
}

function toRecord(row: InventoryItemRow): InventoryItemRecord {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    category: row.category,
    unit: row.unit,
    stockTracked: row.stock_tracked === 1,
    stockQty: row.stock_qty,
    reorderLevel: row.reorder_level,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function getRow(id: number): InventoryItemRow | null {
  return (
    sqliteAdapter.queryOne<InventoryItemRow>(
      `SELECT id, sku, name, category, unit, stock_tracked, stock_qty, reorder_level, created_at, updated_at
         FROM inventory_items WHERE id = ?`,
      [id],
    ) ?? null
  )
}

function requireItem(id: number): InventoryItemRecord {
  const row = getRow(id)
  if (!row) {
    throw new AppError('NOT_FOUND', 'Stock item not found.')
  }
  return toRecord(row)
}

function assertUniqueSku(sku: string, excludeId?: number): void {
  const row = sqliteAdapter.queryOne<{ id: number }>(
    'SELECT id FROM inventory_items WHERE lower(sku) = lower(?) LIMIT 1',
    [sku],
  )
  if (row && row.id !== excludeId) {
    throw new AppError('VALIDATION_ERROR', `SKU "${sku}" is already in use.`)
  }
}

const SELECT_ITEMS = `SELECT id, sku, name, category, unit, stock_tracked, stock_qty, reorder_level, created_at, updated_at
         FROM inventory_items
        ORDER BY name COLLATE NOCASE ASC, id ASC`

export function listInventoryItems(actor: ActorContext): InventoryItemRecord[] {
  requireContextPermission(actor, 'inventory.view')
  return sqliteAdapter.query<InventoryItemRow>(SELECT_ITEMS).map(toRecord)
}

/** Read-only preview for signed-out desktop demo mode (no session required). */
export function previewInventoryItems(): InventoryItemRecord[] {
  return sqliteAdapter.query<InventoryItemRow>(SELECT_ITEMS).map(toRecord)
}

export function createInventoryItem(input: unknown, actor: ActorContext): InventoryItemRecord {
  requireContextPermission(actor, 'inventory.manage')
  assertFeatureWritable('inventory')
  const data = normalizeInput(input)
  assertUniqueSku(data.sku)

  const result = sqliteAdapter.execute(
    `INSERT INTO inventory_items (sku, name, category, unit, stock_tracked, stock_qty, reorder_level, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
    [data.sku, data.name, data.category, data.unit, data.stockTracked ? 1 : 0, data.stockQty, data.reorderLevel],
  )
  const created = requireItem(Number(result.lastInsertRowid))
  recordAudit({
    userId: actor.userId,
    action: 'inventory.created',
    module: 'inventory',
    recordRef: `inventory_item:${created.id}`,
    before: null,
    after: created,
  })
  return created
}

export function updateInventoryItem(idInput: unknown, input: unknown, actor: ActorContext): InventoryItemRecord {
  requireContextPermission(actor, 'inventory.manage')
  assertFeatureWritable('inventory')
  const id = integerId(idInput)
  const before = requireItem(id)
  const data = normalizeInput(input)
  assertUniqueSku(data.sku, id)

  sqliteAdapter.execute(
    `UPDATE inventory_items
        SET sku = ?, name = ?, category = ?, unit = ?, stock_tracked = ?, stock_qty = ?, reorder_level = ?, updated_at = datetime('now')
      WHERE id = ?`,
    [data.sku, data.name, data.category, data.unit, data.stockTracked ? 1 : 0, data.stockQty, data.reorderLevel, id],
  )
  const after = requireItem(id)
  recordAudit({
    userId: actor.userId,
    action: 'inventory.updated',
    module: 'inventory',
    recordRef: `inventory_item:${id}`,
    before,
    after,
  })
  return after
}

export function removeInventoryItem(idInput: unknown, actor: ActorContext): { deleted: boolean; id: number } {
  requireContextPermission(actor, 'inventory.manage')
  assertFeatureWritable('inventory')
  const id = integerId(idInput)
  const before = requireItem(id)

  sqliteAdapter.execute('DELETE FROM inventory_items WHERE id = ?', [id])
  recordAudit({
    userId: actor.userId,
    action: 'inventory.deleted',
    module: 'inventory',
    recordRef: `inventory_item:${id}`,
    before,
    after: null,
  })
  return { deleted: true, id }
}
