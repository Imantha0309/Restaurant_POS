import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { isFeatureEnabled } from './feature-service'
import { findProductForSale } from './products-service'
import { requirePermission as requireContextPermission, type ActorContext } from './rbac-service'
import {
  milliToNumber,
  milliToText,
  readScaledColumn,
  scaleRational,
} from './stock-math'

export interface DeductibleLine {
  id: number
  productId: number | null
  quantity: number
}

export interface StockOverride {
  allowShortage: boolean
  reason: string
}

export interface InventoryMovementRecord {
  id: number
  inventoryItemId: number
  inventoryItemName: string
  inventoryItemUnit: string
  branchId: number | null
  movementType: string
  quantity: number
  balanceAfter: number
  sourceType: string | null
  sourceId: string | null
  sourceLineId: number | null
  reversesMovementId: number | null
  userId: number | null
  reason: string
  createdAt: string
}

interface MovementRow {
  id: number
  inventory_item_id: number
  inventory_item_name: string
  inventory_item_unit: string
  branch_id: number | null
  movement_type: string
  quantity_delta_milli: number
  balance_after_milli: number
  source_type: string | null
  source_id: string | null
  source_line_id: number | null
  deduction_key: string | null
  reverses_movement_id: number | null
  user_id: number | null
  reason: string
  created_at: string
}

interface RecipeIngredientRow {
  product_id: number
  inventory_item_id: number
  quantity_milli: number | null
  quantity: number
  unit: string | null
  item_name: string
  base_unit: string
  stock_qty_milli: number | null
  stock_qty: number
  factor_num: number | null
  factor_den: number | null
}

interface StockRow {
  id: number
  name: string
  unit: string
  stock_tracked: number
  stock_qty_milli: number | null
  stock_qty: number
}

const MOVEMENT_TYPES = new Set([
  'SALE_DEDUCTION',
  'STOCK_RESTORATION',
  'MANUAL_ADJUSTMENT',
  'PURCHASE_RECEIVED',
  'WASTE',
  'SPOILAGE',
])

function objectInput(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be an object.`)
  }
  return value as Record<string, unknown>
}

function text(value: unknown, label: string, max = 500, required = true): string {
  if (typeof value !== 'string') {
    if (!required && (value === null || value === undefined)) return ''
    throw new AppError('VALIDATION_ERROR', `${label} must be text.`)
  }
  const trimmed = value.trim()
  if (required && !trimmed) throw new AppError('VALIDATION_ERROR', `${label} is required.`)
  if (trimmed.length > max) {
    throw new AppError('VALIDATION_ERROR', `${label} must be ${max} characters or fewer.`)
  }
  return trimmed
}

function toMovementRecord(row: MovementRow): InventoryMovementRecord {
  return {
    id: row.id,
    inventoryItemId: row.inventory_item_id,
    inventoryItemName: row.inventory_item_name,
    inventoryItemUnit: row.inventory_item_unit,
    branchId: row.branch_id,
    movementType: row.movement_type,
    quantity: milliToNumber(BigInt(row.quantity_delta_milli)),
    balanceAfter: milliToNumber(BigInt(row.balance_after_milli)),
    sourceType: row.source_type,
    sourceId: row.source_id,
    sourceLineId: row.source_line_id,
    reversesMovementId: row.reverses_movement_id,
    userId: row.user_id,
    reason: row.reason,
    createdAt: row.created_at,
  }
}

/** Resolve a menu product UID (or numeric id) to the numeric product id used by recipes. */
export function resolveProductId(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null
  const ref = typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''
  if (!ref) return null
  return findProductForSale(ref)?.id ?? null
}

export function parseStockOverride(value: unknown, actor: ActorContext): StockOverride | null {
  if (value === undefined || value === null) return null
  const input = objectInput(value, 'Stock override')
  const allowShortage = input.allowShortage === true
  if (!allowShortage && input.reason === undefined) return null
  if (!actor.permissions.includes('inventory.override')) {
    throw new AppError('FORBIDDEN', 'Only an authorized manager can override insufficient stock.')
  }
  return {
    allowShortage,
    reason: text(input.reason, 'Override reason'),
  }
}

function readStockRow(itemId: number): StockRow {
  const row = sqliteAdapter.queryOne<StockRow>(
    `SELECT id, name, unit, stock_tracked, stock_qty_milli, stock_qty
       FROM inventory_items WHERE id = ?`,
    [itemId],
  )
  if (!row) throw new AppError('NOT_FOUND', 'Stock item not found.')
  return row
}

function insertMovement(input: {
  item: StockRow
  branchId: number | null
  movementType: string
  deltaMilli: bigint
  balanceMilli: bigint
  sourceType: string | null
  sourceId: string | null
  sourceLineId: number | null
  deductionKey: string | null
  reversesMovementId: number | null
  userId: number | null
  reason: string
}): number {
  if (!MOVEMENT_TYPES.has(input.movementType)) {
    throw new AppError('VALIDATION_ERROR', 'Unknown stock movement type.')
  }
  const result = sqliteAdapter.execute(
    `INSERT INTO inventory_movements
       (inventory_item_id, inventory_item_name, inventory_item_unit, branch_id, movement_type,
        quantity_delta_milli, balance_after_milli, source_type, source_id, source_line_id,
        deduction_key, reverses_movement_id, user_id, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.item.id,
      input.item.name,
      input.item.unit,
      input.branchId,
      input.movementType,
      Number(input.deltaMilli),
      Number(input.balanceMilli),
      input.sourceType,
      input.sourceId,
      input.sourceLineId,
      input.deductionKey,
      input.reversesMovementId,
      input.userId,
      input.reason,
    ],
  )
  return Number(result.lastInsertRowid)
}

/** Apply a stock movement and update the canonical scaled + legacy quantity columns atomically. */
export function applyStockMovement(input: {
  itemId: number
  branchId: number | null
  movementType: string
  deltaMilli: bigint
  sourceType: string | null
  sourceId: string | null
  sourceLineId?: number | null
  deductionKey?: string | null
  reversesMovementId?: number | null
  userId: number | null
  reason: string
}): InventoryMovementRecord {
  const item = readStockRow(input.itemId)
  const current = readScaledColumn(item.stock_qty_milli, item.stock_qty)
  const balance = current + input.deltaMilli
  const updated = sqliteAdapter.execute(
    `UPDATE inventory_items
        SET stock_qty_milli = ?, stock_qty = ?, updated_at = datetime('now')
      WHERE id = ? AND stock_qty_milli = ?`,
    [Number(balance), milliToNumber(balance), item.id, Number(current)],
  )
  if (updated.changes !== 1) {
    throw new AppError('STOCK_CONFLICT', `${item.name} changed while processing the order. Please retry.`)
  }
  const movementId = insertMovement({
    item,
    branchId: input.branchId,
    movementType: input.movementType,
    deltaMilli: input.deltaMilli,
    balanceMilli: balance,
    sourceType: input.sourceType,
    sourceId: input.sourceId,
    sourceLineId: input.sourceLineId ?? null,
    deductionKey: input.deductionKey ?? null,
    reversesMovementId: input.reversesMovementId ?? null,
    userId: input.userId,
    reason: input.reason,
  })
  return toMovementRecord(
    sqliteAdapter.queryOne<MovementRow>('SELECT * FROM inventory_movements WHERE id = ?', [movementId])!,
  )
}

interface Requirement {
  lineId: number
  itemId: number
  itemName: string
  unit: string
  requiredMilli: bigint
  availableMilli: bigint
}

/**
 * Deduct active recipe ingredients when unsent order lines are confirmed to the
 * kitchen. Caller must run this inside the same transaction as the kitchen send.
 */
export function deductKitchenLines(
  orderId: number,
  lines: DeductibleLine[],
  actor: ActorContext,
  branchId: number | null,
  overrideValue?: unknown,
): { movements: number; overdrawn: boolean } {
  if (!isFeatureEnabled('inventory')) return { movements: 0, overdrawn: false }
  const override = parseStockOverride(overrideValue, actor)
  const productIds = [...new Set(lines.map((line) => line.productId).filter((id): id is number => id !== null))]
  if (productIds.length === 0) return { movements: 0, overdrawn: false }

  const placeholders = productIds.map(() => '?').join(', ')
  const recipes = sqliteAdapter.query<RecipeIngredientRow>(
    `SELECT pr.product_id, pr.inventory_item_id, pr.quantity_milli, pr.quantity, pr.unit,
            i.name AS item_name, i.unit AS base_unit,
            i.stock_qty_milli, i.stock_qty,
            c.factor_num, c.factor_den
       FROM product_recipes pr
       JOIN inventory_items i ON i.id = pr.inventory_item_id
       LEFT JOIN inventory_unit_conversions c
         ON c.inventory_item_id = pr.inventory_item_id AND c.unit = pr.unit
      WHERE pr.product_id IN (${placeholders}) AND i.stock_tracked = 1
      ORDER BY pr.product_id ASC, pr.inventory_item_id ASC`,
    productIds,
  )

  const recipeByProduct = new Map<number, RecipeIngredientRow[]>()
  for (const recipe of recipes) {
    const list = recipeByProduct.get(recipe.product_id) ?? []
    list.push(recipe)
    recipeByProduct.set(recipe.product_id, list)
  }

  // Skip any line/ingredient already deducted (resend, retry, reopened order).
  const lineIds = lines.map((line) => line.id)
  const linePlaceholders = lineIds.map(() => '?').join(', ')
  const existingKeys = new Set(
    sqliteAdapter
      .query<{ source_line_id: number; inventory_item_id: number }>(
        `SELECT source_line_id, inventory_item_id
           FROM inventory_movements
          WHERE movement_type = 'SALE_DEDUCTION'
            AND source_type = 'order_line'
            AND source_line_id IN (${linePlaceholders})`,
        lineIds,
      )
      .map((row) => `${row.source_line_id}:${row.inventory_item_id}`),
  )

  const requirements: Requirement[] = []
  for (const line of lines) {
    if (line.productId === null) continue
    const lineRecipes = recipeByProduct.get(line.productId) ?? []
    for (const recipe of lineRecipes) {
      const key = `${line.id}:${recipe.inventory_item_id}`
      if (existingKeys.has(key)) continue
      const recipeMilli = readScaledColumn(recipe.quantity_milli, recipe.quantity)
      const conversion =
        recipe.unit && recipe.unit.toLowerCase() !== recipe.base_unit.toLowerCase()
          ? { num: BigInt(recipe.factor_num ?? 0), den: BigInt(recipe.factor_den ?? 0) }
          : { num: 1n, den: 1n }
      if (conversion.num <= 0n || conversion.den <= 0n) {
        throw new AppError(
          'VALIDATION_ERROR',
          `${recipe.item_name} has no conversion from "${recipe.unit}" to "${recipe.base_unit}".`,
        )
      }
      const requiredMilli = scaleRational(
        recipeMilli * BigInt(line.quantity) * conversion.num,
        conversion.den,
      )
      requirements.push({
        lineId: line.id,
        itemId: recipe.inventory_item_id,
        itemName: recipe.item_name,
        unit: recipe.base_unit,
        requiredMilli,
        availableMilli: readScaledColumn(recipe.stock_qty_milli, recipe.stock_qty),
      })
    }
  }

  // Aggregate across all lines before checking, so separate lines using the
  // same ingredient are checked against the true total requirement.
  const totals = new Map<number, { name: string; unit: string; requiredMilli: bigint; availableMilli: bigint }>()
  for (const req of requirements) {
    const current = totals.get(req.itemId) ?? {
      name: req.itemName,
      unit: req.unit,
      requiredMilli: 0n,
      availableMilli: req.availableMilli,
    }
    current.requiredMilli += req.requiredMilli
    totals.set(req.itemId, current)
  }
  const shortages = [...totals.entries()]
    .filter(([, value]) => value.requiredMilli > value.availableMilli)
    .map(([itemId, value]) => ({ itemId, ...value }))

  if (shortages.length > 0 && !override?.allowShortage) {
    const details = shortages
      .map(
        (s) =>
          `${s.name} needs ${milliToText(s.requiredMilli)} ${s.unit}, available ${milliToText(s.availableMilli)} ${s.unit}`,
      )
      .join('; ')
    throw new AppError('INSUFFICIENT_STOCK', `Insufficient stock: ${details}.`)
  }

  for (const req of requirements) {
    applyStockMovement({
      itemId: req.itemId,
      branchId,
      movementType: 'SALE_DEDUCTION',
      deltaMilli: -req.requiredMilli,
      sourceType: 'order_line',
      sourceId: String(orderId),
      sourceLineId: req.lineId,
      deductionKey: `order_line:${req.lineId}`,
      userId: actor.userId,
      reason: override?.allowShortage
        ? `Kitchen confirmation (stock override: ${override.reason})`
        : 'Kitchen confirmation',
    })
  }

  if (override?.allowShortage && shortages.length > 0) {
    recordAudit({
      userId: actor.userId,
      branchId,
      action: 'inventory.stock_override',
      module: 'inventory',
      recordRef: `order:${orderId}`,
      before: { shortages: shortages.map((s) => ({ item: s.name, available: milliToNumber(s.availableMilli), required: milliToNumber(s.requiredMilli) })) },
      after: { overdrawn: true, reason: override.reason },
    })
  }

  return { movements: requirements.length, overdrawn: override?.allowShortage === true && shortages.length > 0 }
}

/**
 * Restore deducted stock for lines cancelled before preparation began.
 * `lineStatuses` holds the current kitchen status for the candidate lines;
 * when `ignoreKitchenStatus` is true (authorized manual restoration) it is bypassed.
 */
export function restoreDeductedLines(
  orderId: number,
  lineStatuses: Map<number, string>,
  actor: ActorContext,
  reason: string,
  options: { ignoreKitchenStatus?: boolean } = {},
): number {
  const deductions = sqliteAdapter.query<MovementRow>(
    `SELECT d.*
       FROM inventory_movements d
      WHERE d.movement_type = 'SALE_DEDUCTION'
        AND d.source_type = 'order_line'
        AND d.source_id = ?
        AND NOT EXISTS (
          SELECT 1 FROM inventory_movements r
           WHERE r.movement_type = 'STOCK_RESTORATION'
             AND r.reverses_movement_id = d.id
        )
      ORDER BY d.id ASC`,
    [String(orderId)],
  )

  let restored = 0
  for (const deduction of deductions) {
    const lineId = deduction.source_line_id
    if (lineId === null) continue
    if (!options.ignoreKitchenStatus && lineStatuses.get(lineId) !== 'sent') continue
    const restoreMilli = -BigInt(deduction.quantity_delta_milli)
    if (restoreMilli <= 0n) continue
    applyStockMovement({
      itemId: deduction.inventory_item_id,
      branchId: deduction.branch_id,
      movementType: 'STOCK_RESTORATION',
      deltaMilli: restoreMilli,
      sourceType: 'order_line',
      sourceId: deduction.source_id,
      sourceLineId: lineId,
      reversesMovementId: deduction.id,
      userId: actor.userId,
      reason,
    })
    restored += 1
  }
  return restored
}

export function listInventoryMovements(
  actor: ActorContext,
  itemIdValue?: unknown,
): InventoryMovementRecord[] {
  requireContextPermission(actor, 'inventory.view')
  let itemId: number | null = null
  if (itemIdValue !== undefined && itemIdValue !== null && itemIdValue !== '') {
    itemId = Number(itemIdValue)
    if (!Number.isInteger(itemId) || itemId <= 0) {
      throw new AppError('VALIDATION_ERROR', 'A valid item id is required.')
    }
  }
  const rows = sqliteAdapter.query<MovementRow>(
    itemId === null
      ? `SELECT * FROM inventory_movements ORDER BY id DESC LIMIT 200`
      : `SELECT * FROM inventory_movements WHERE inventory_item_id = ? ORDER BY id DESC LIMIT 200`,
    itemId === null ? [] : [itemId],
  )
  return rows.map(toMovementRecord)
}
