import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import {
  applyStockMovement,
  listInventoryMovements,
  restoreDeductedLines,
  type InventoryMovementRecord,
} from './inventory-deduction-service'
import { AppError } from './error-handling'
import { assertFeatureWritable } from './feature-service'
import { requirePermission as requireContextPermission, type ActorContext } from './rbac-service'
import { decimalToMilli, milliToNumber, readScaledColumn } from './stock-math'

export { listInventoryMovements }
export type { InventoryMovementRecord }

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
  stock_qty_milli: number | null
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

export interface InventoryUnitConversionRecord {
  id: number
  inventoryItemId: number
  unit: string
  factorNum: number
  factorDen: number
}

const MAX_NAME = 120
const MAX_SKU = 40
const MAX_CATEGORY = 60
const MAX_UNIT = 20
const MAX_REASON = 500

const ADJUSTMENT_TYPES = new Set([
  'MANUAL_ADJUSTMENT',
  'PURCHASE_RECEIVED',
  'WASTE',
  'SPOILAGE',
])

function objectInput(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('VALIDATION_ERROR', 'Inventory item details are required.')
  }
  return value as Record<string, unknown>
}

function text(value: unknown, label: string, max: number = MAX_REASON, required = true): string {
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

function qtyMilli(value: unknown, label: string): bigint {
  return decimalToMilli(value, label)
}

function integerId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid item id is required.')
  }
  return value
}

function normalizeInput(raw: unknown): { input: InventoryItemInput; stockMilli: bigint; reorderMilli: bigint } {
  const value = objectInput(raw)
  const stockTracked = bool(value.stockTracked, 'Stock tracking')
  const stockMilli = stockTracked ? qtyMilli(value.stockQty ?? 0, 'Quantity') : 0n
  const reorderMilli = stockTracked ? qtyMilli(value.reorderLevel ?? 0, 'Reorder level') : 0n
  return {
    input: {
      sku: text(value.sku, 'SKU', MAX_SKU),
      name: text(value.name, 'Name', MAX_NAME),
      category: text(value.category, 'Category', MAX_CATEGORY, false),
      unit: text(value.unit, 'Unit', MAX_UNIT) || 'pcs',
      stockTracked,
      stockQty: milliToNumber(stockMilli),
      reorderLevel: milliToNumber(reorderMilli),
    },
    stockMilli,
    reorderMilli,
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
    stockQty: milliToNumber(readScaledColumn(row.stock_qty_milli, row.stock_qty)),
    reorderLevel: row.reorder_level,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function getRow(id: number): InventoryItemRow | null {
  return (
    sqliteAdapter.queryOne<InventoryItemRow>(
      `SELECT id, sku, name, category, unit, stock_tracked, stock_qty, stock_qty_milli,
              reorder_level, created_at, updated_at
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

const SELECT_ITEMS = `SELECT id, sku, name, category, unit, stock_tracked, stock_qty, stock_qty_milli,
                             reorder_level, created_at, updated_at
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
  const { input: data, stockMilli } = normalizeInput(input)
  assertUniqueSku(data.sku)

  const created = sqliteAdapter.transaction(() => {
    const result = sqliteAdapter.execute(
      `INSERT INTO inventory_items (sku, name, category, unit, stock_tracked, stock_qty, stock_qty_milli,
                                    reorder_level, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
      [
        data.sku,
        data.name,
        data.category,
        data.unit,
        data.stockTracked ? 1 : 0,
        0,
        0,
        data.reorderLevel,
      ],
    )
    const id = Number(result.lastInsertRowid)
    if (data.stockTracked && stockMilli !== 0n) {
      applyStockMovement({
        itemId: id,
        branchId: null,
        movementType: 'MANUAL_ADJUSTMENT',
        deltaMilli: stockMilli,
        sourceType: 'inventory_item',
        sourceId: `inventory_item:${id}`,
        userId: actor.userId,
        reason: 'Opening stock',
      })
    }
    return requireItem(id)
  })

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
  const { input: data, stockMilli } = normalizeInput(input)
  assertUniqueSku(data.sku, id)

  const result = sqliteAdapter.transaction(() => {
    const beforeRow = getRow(id)
    const before = requireItem(id)
    const currentMilli = readScaledColumn(beforeRow?.stock_qty_milli, before.stockQty)
    const delta = stockMilli - currentMilli
    if (delta !== 0n) {
      applyStockMovement({
        itemId: id,
        branchId: null,
        movementType: 'MANUAL_ADJUSTMENT',
        deltaMilli: delta,
        sourceType: 'inventory_item',
        sourceId: `inventory_item:${id}`,
        userId: actor.userId,
        reason: 'Inventory item updated',
      })
    } else {
      sqliteAdapter.execute(
        `UPDATE inventory_items
            SET stock_qty = ?, stock_qty_milli = ?, updated_at = datetime('now')
          WHERE id = ?`,
        [data.stockQty, Number(stockMilli), id],
      )
    }
    sqliteAdapter.execute(
      `UPDATE inventory_items
          SET sku = ?, name = ?, category = ?, unit = ?, stock_tracked = ?, reorder_level = ?,
              updated_at = datetime('now')
        WHERE id = ?`,
      [data.sku, data.name, data.category, data.unit, data.stockTracked ? 1 : 0, data.reorderLevel, id],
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
  })
  return result
}

export function adjustInventoryStock(idInput: unknown, input: unknown, actor: ActorContext): InventoryItemRecord {
  requireContextPermission(actor, 'inventory.manage')
  assertFeatureWritable('inventory')
  const id = integerId(idInput)
  const raw = objectInput(input)
  const movementType = text(raw.movementType, 'Movement type')
  if (!ADJUSTMENT_TYPES.has(movementType)) {
    throw new AppError('VALIDATION_ERROR', 'Unsupported stock movement type.')
  }
  const reason = text(raw.reason, 'Reason', MAX_REASON)
  const targetMilli = qtyMilli(raw.quantity, 'Quantity')

  return sqliteAdapter.transaction(() => {
    const before = requireItem(id)
    const beforeRow = getRow(id)!
    const currentMilli = readScaledColumn(beforeRow.stock_qty_milli, before.stockQty)
    const delta = targetMilli - currentMilli
    if (delta === 0n) return before
    if ((movementType === 'WASTE' || movementType === 'SPOILAGE') && delta > 0n) {
      throw new AppError('VALIDATION_ERROR', `${movementType} must reduce stock.`)
    }
    if (movementType === 'PURCHASE_RECEIVED' && delta < 0n) {
      throw new AppError('VALIDATION_ERROR', 'Purchases must increase stock.')
    }
    applyStockMovement({
      itemId: id,
      branchId: null,
      movementType,
      deltaMilli: delta,
      sourceType: 'manual_adjustment',
      sourceId: `inventory_item:${id}`,
      userId: actor.userId,
      reason,
    })
    const after = requireItem(id)
    recordAudit({
      userId: actor.userId,
      action: 'inventory.stock_adjusted',
      module: 'inventory',
      recordRef: `inventory_item:${id}`,
      before,
      after: { ...after, movementType, reason },
    })
    return after
  })
}

/**
 * Authorized manual restoration of a previously deducted sale. Requires both
 * inventory management and the override permission; never fabricates a
 * restoration when no original deduction exists, and never restores twice.
 */
export function manualRestoreStock(input: unknown, actor: ActorContext): { restored: number; itemId: number } {
  requireContextPermission(actor, 'inventory.manage')
  requireContextPermission(actor, 'inventory.override')
  assertFeatureWritable('inventory')
  const raw = objectInput(input)
  const reason = text(raw.reason, 'Reason', MAX_REASON)

  interface DeductionRow {
    id: number
    inventory_item_id: number
    source_type: string | null
    source_id: string | null
    source_line_id: number | null
    quantity_delta_milli: number
    has_reversal: number
  }

  const hasMovementId = raw.movementId !== undefined
  const hasOrderLine = raw.orderId !== undefined || raw.lineId !== undefined
  if (hasMovementId === hasOrderLine) {
    throw new AppError('VALIDATION_ERROR', 'Restore needs either a movement id or an order id and line id.')
  }
  const movementId = hasMovementId ? integerId(raw.movementId) : null
  const deduction = hasMovementId
    ? sqliteAdapter.queryOne<DeductionRow>(
        `SELECT d.id, d.inventory_item_id, d.source_type, d.source_id, d.source_line_id,
                d.quantity_delta_milli,
                EXISTS (
                  SELECT 1 FROM inventory_movements r
                   WHERE r.movement_type = 'STOCK_RESTORATION' AND r.reverses_movement_id = d.id
                ) AS has_reversal
           FROM inventory_movements d
          WHERE d.id = ? AND d.movement_type = 'SALE_DEDUCTION'`,
        [movementId],
      )
    : sqliteAdapter.queryOne<DeductionRow>(
        `SELECT d.id, d.inventory_item_id, d.source_type, d.source_id, d.source_line_id,
                d.quantity_delta_milli,
                EXISTS (
                  SELECT 1 FROM inventory_movements r
                   WHERE r.movement_type = 'STOCK_RESTORATION' AND r.reverses_movement_id = d.id
                ) AS has_reversal
           FROM inventory_movements d
          WHERE d.movement_type = 'SALE_DEDUCTION'
            AND d.source_type = 'order_line'
            AND d.source_id = ?
            AND d.source_line_id = ?
          ORDER BY d.id DESC LIMIT 1`,
        [String(integerId(raw.orderId)), integerId(raw.lineId)],
      )

  if (!deduction || deduction.source_type !== 'order_line' || !deduction.source_id || deduction.source_line_id === null) {
    throw new AppError('NOT_FOUND', 'No original sale stock deduction was found to restore.')
  }
  if (deduction.has_reversal === 1) {
    throw new AppError('VALIDATION_ERROR', 'This deduction has already been restored.')
  }

  const restored = sqliteAdapter.transaction(() => {
    const count = restoreDeductedLines(
      Number(deduction.source_id),
      new Map([[deduction.source_line_id!, 'sent']]),
      actor,
      `Manual restoration: ${reason}`,
    )
    if (count === 0) {
      throw new AppError('VALIDATION_ERROR', 'This deduction has already been restored.')
    }
    recordAudit({
      userId: actor.userId,
      action: 'inventory.stock_restored',
      module: 'inventory',
      recordRef: `inventory_movement:${deduction.id}`,
      before: { deductionId: deduction.id, quantity: -milliToNumber(BigInt(deduction.quantity_delta_milli)) },
      after: { restoredMovements: count, reason },
    })
    return count
  })
  return { restored, itemId: deduction.inventory_item_id }
}

export function listUnitConversions(itemIdValue: unknown, actor: ActorContext): InventoryUnitConversionRecord[] {
  requireContextPermission(actor, 'inventory.view')
  const itemId = integerId(itemIdValue)
  return sqliteAdapter
    .query<{ id: number; inventory_item_id: number; unit: string; factor_num: number; factor_den: number }>(
      `SELECT id, inventory_item_id, unit, factor_num, factor_den
         FROM inventory_unit_conversions WHERE inventory_item_id = ? ORDER BY unit COLLATE NOCASE ASC`,
      [itemId],
    )
    .map((row) => ({
      id: row.id,
      inventoryItemId: row.inventory_item_id,
      unit: row.unit,
      factorNum: row.factor_num,
      factorDen: row.factor_den,
    }))
}

export function setUnitConversion(input: unknown, actor: ActorContext): InventoryUnitConversionRecord {
  requireContextPermission(actor, 'inventory.manage')
  assertFeatureWritable('inventory')
  const raw = objectInput(input)
  const itemId = integerId(raw.inventoryItemId)
  const item = requireItem(itemId)
  const unit = text(raw.unit, 'Unit', MAX_UNIT)
  if (unit.toLowerCase() === item.unit.toLowerCase()) {
    throw new AppError('VALIDATION_ERROR', 'The base stock unit does not need a conversion.')
  }
  const factorNum = Number(raw.factorNum)
  const factorDen = Number(raw.factorDen)
  if (!Number.isSafeInteger(factorNum) || factorNum <= 0 || !Number.isSafeInteger(factorDen) || factorDen <= 0) {
    throw new AppError('VALIDATION_ERROR', 'Conversion factors must be positive whole numbers.')
  }
  sqliteAdapter.execute(
    `INSERT INTO inventory_unit_conversions (inventory_item_id, unit, factor_num, factor_den)
     VALUES (?, ?, ?, ?)
     ON CONFLICT (inventory_item_id, unit) DO UPDATE SET factor_num = excluded.factor_num, factor_den = excluded.factor_den`,
    [itemId, unit, factorNum, factorDen],
  )
  recordAudit({
    userId: actor.userId,
    action: 'inventory.conversion_set',
    module: 'inventory',
    recordRef: `inventory_item:${itemId}`,
    after: { unit, factorNum, factorDen, baseUnit: item.unit },
  })
  return listUnitConversions(itemId, actor).find((row) => row.unit === unit)!
}

export function removeUnitConversion(itemIdValue: unknown, unitValue: unknown, actor: ActorContext): { deleted: boolean } {
  requireContextPermission(actor, 'inventory.manage')
  assertFeatureWritable('inventory')
  const itemId = integerId(itemIdValue)
  const unit = text(unitValue, 'Unit', MAX_UNIT)
  const result = sqliteAdapter.execute(
    'DELETE FROM inventory_unit_conversions WHERE inventory_item_id = ? AND unit = ?',
    [itemId, unit],
  )
  recordAudit({
    userId: actor.userId,
    action: 'inventory.conversion_removed',
    module: 'inventory',
    recordRef: `inventory_item:${itemId}`,
    after: { unit },
  })
  return { deleted: result.changes > 0 }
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
