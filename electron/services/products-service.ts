import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

import { getPlatform } from '../platform/runtime'
import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { toCents, toRupees } from './money'
import { assertPolicy, isPolicyEnabled } from './policy-service'
import { decimalToMilli, milliToNumber } from './stock-math'
import { requirePermission as requireContextPermission, type ActorContext } from './rbac-service'

export interface ProductCategoryRecord {
  id: number
  uid: string | null
  key: string
  name: string
  description: string | null
  sortOrder: number
  isArchived: boolean
  origin: 'head_office' | 'local'
  createdAt: string
  updatedAt: string
}

export interface ProductRecipeLine {
  inventoryItemId: number
  name: string
  /** Base stock unit of the ingredient. */
  unit: string
  /** Optional recipe unit when a conversion is configured. */
  recipeUnit: string | null
  quantity: number
}

export interface ProductVariantRecord {
  id: number
  name: string
  priceDelta: number
  sortOrder: number
}

export interface ProductOptionChoiceRecord {
  id: number
  name: string
  priceDelta: number
}

export interface ProductOptionGroupRecord {
  id: number
  name: string
  minSelect: number
  maxSelect: number
  choices: ProductOptionChoiceRecord[]
}

export interface ProductRecord {
  id: number
  uid: string
  sku: string
  code: string
  name: string
  description: string
  categoryId: number
  categoryKey: string
  categoryLabel: string
  price: number
  basePrice: number
  effectivePrice: number
  priceOverride: number | null
  costPrice: number
  image: string
  imageRef: string | null
  badge: string | null
  tags: string[]
  modifiers: string[]
  station: string
  taxGroup: string
  recipe: ProductRecipeLine[]
  variants: ProductVariantRecord[]
  optionGroups: ProductOptionGroupRecord[]
  isAvailable: boolean
  isSoldOut: boolean
  stockTracked: boolean
  stockQty: number
  isArchived: boolean
  origin: 'head_office' | 'local'
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface ProductInput {
  name: string
  code: string
  description: string
  price: number
  costPrice: number
  image: string
  categoryId: number
  categoryKey: string | null
  badge: string | null
  tags: string[]
  modifiers: string[]
  station: string
  taxGroup: string
  recipe: Array<{ inventoryItemId: number; quantity: number; quantityMilli: bigint; unit: string | null }> | null
  variants: Array<{ name: string; priceDelta: number; sortOrder: number }> | null
  optionGroups: Array<{
    name: string
    minSelect: number
    maxSelect: number
    sortOrder: number
    choices: Array<{ name: string; priceDelta: number }>
  }> | null
  isAvailable: boolean
  sortOrder: number
}

interface CategoryRow {
  id: number
  uid: string | null
  key: string
  name: string
  description: string | null
  sort_order: number
  is_archived: number
  origin_branch_uid: string
  created_at: string
  updated_at: string
}

interface ProductRow {
  id: number
  uid: string
  sku: string
  name: string
  description: string | null
  category_id: number
  category_key: string | null
  category_name: string | null
  price_cents: number
  cost_price_cents: number
  image_ref: string | null
  badge: string | null
  tags_json: string
  modifiers_json: string
  station: string
  tax_group: string
  is_available: number
  stock_tracked: number
  stock_qty: number
  is_archived: number
  sort_order: number
  origin_branch_uid: string
  created_at: string
  updated_at: string
  state_uid: string | null
  is_sold_out: number | null
  price_override_cents: number | null
}

const MAX_NAME = 120
const MAX_SKU = 40
const MAX_DESCRIPTION = 500
const MAX_BADGE = 40
const MAX_STATION = 40
const MAX_TAX_GROUP = 40
const MAX_RECIPE_LINES = 50
const MAX_VARIANTS = 30
const MAX_OPTION_GROUPS = 10
const MAX_OPTION_CHOICES = 20
const MAX_IMAGE_BYTES = 2 * 1024 * 1024

const SELECT_CATEGORIES = `
  SELECT id, uid, key, name, description, sort_order, is_archived, origin_branch_uid,
         created_at, updated_at
    FROM product_categories
   ORDER BY sort_order ASC, name COLLATE NOCASE ASC, id ASC`

const SELECT_PRODUCTS = `
  SELECT p.id, p.uid, p.sku, p.name, p.description, p.category_id,
         c.key AS category_key, c.name AS category_name,
         p.price_cents, p.cost_price_cents, p.image_ref, p.badge, p.tags_json,
         p.modifiers_json, p.station, p.tax_group, p.is_available, p.stock_tracked, p.stock_qty,
         p.is_archived, p.sort_order, p.origin_branch_uid, p.created_at, p.updated_at,
         s.uid AS state_uid, s.is_sold_out, s.price_override_cents
    FROM products p
    LEFT JOIN product_categories c ON c.id = p.category_id
    LEFT JOIN branch_product_state s ON s.product_uid = p.uid`

function objectInput(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('VALIDATION_ERROR', 'Menu item details are required.')
  }
  return value as Record<string, unknown>
}

function requiredText(value: unknown, label: string, max: number): string {
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', `${label} must be text.`)
  }
  const trimmed = value.trim()
  if (!trimmed) throw new AppError('VALIDATION_ERROR', `${label} is required.`)
  if (trimmed.length > max) {
    throw new AppError('VALIDATION_ERROR', `${label} must be ${max} characters or fewer.`)
  }
  return trimmed
}

function optionalText(value: unknown, label: string, max: number): string {
  if (value === null || value === undefined) return ''
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', `${label} must be text.`)
  }
  const trimmed = value.trim()
  if (trimmed.length > max) {
    throw new AppError('VALIDATION_ERROR', `${label} must be ${max} characters or fewer.`)
  }
  return trimmed
}

function stringList(value: unknown, label: string): string[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a list.`)
  }
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

function priceIn(value: unknown, label: string, allowZero = false): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n) || n < 0 || (!allowZero && n <= 0)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a valid amount.`)
  }
  if (n > 100_000_000) {
    throw new AppError('VALIDATION_ERROR', `${label} is too large.`)
  }
  return toCents(n)
}

function wholeNumber(value: unknown, label: string, fallback: number): number {
  if (value === undefined) return fallback
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(n) || n < 0) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a whole number of zero or more.`)
  }
  return n
}

function parseJsonStringList(value: string | null): string[] {
  if (!value) return []
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

function currentBranchId(): string {
  try {
    const row = sqliteAdapter.queryOne<{ branch_id: string | null }>(
      'SELECT branch_id FROM sync_connection WHERE id = 1',
    )
    return row?.branch_id || 'local'
  } catch {
    return 'local'
  }
}

export function imagesDirectory(): string {
  return getPlatform().paths.menuImagesDir
}

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

function imageExtFromMime(mime: string): string | null {
  switch (mime.toLowerCase()) {
    case 'image/png':
      return '.png'
    case 'image/jpeg':
    case 'image/jpg':
      return '.jpg'
    case 'image/webp':
      return '.webp'
    case 'image/gif':
      return '.gif'
    default:
      return null
  }
}

function safeKey(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60) || 'image'
}

function saveDataUrlImage(dataUrl: string, key: string): string {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl.trim())
  if (!match) {
    throw new AppError('VALIDATION_ERROR', 'Image data is not a valid image.')
  }
  const ext = imageExtFromMime(match[1])
  if (!ext) {
    throw new AppError('VALIDATION_ERROR', 'Image must be PNG, JPEG, WEBP or GIF.')
  }
  const bytes = Buffer.from(match[2], 'base64')
  if (bytes.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Image file is empty.')
  }
  if (bytes.length > MAX_IMAGE_BYTES) {
    throw new AppError('VALIDATION_ERROR', 'Image must be under 2MB.')
  }
  const dir = imagesDirectory()
  fs.mkdirSync(dir, { recursive: true })
  const digest = crypto.createHash('sha1').update(bytes).digest('hex').slice(0, 10)
  const filename = `${safeKey(key)}-${digest}${ext}`
  const target = path.join(dir, filename)
  if (!fs.existsSync(target)) {
    fs.writeFileSync(target, bytes)
  }
  return `local:${filename}`
}

/**
 * Saves an uploaded data URL as a file on this branch PC and returns the stored
 * reference. URLs and legacy asset slugs are kept as they are.
 */
export function storeImageReference(value: unknown, key: string): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', 'Image must be text.')
  }
  const trimmed = value.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('data:')) {
    return saveDataUrlImage(trimmed, key)
  }
  if (trimmed.startsWith('local:')) {
    const filename = trimmed.slice('local:'.length)
    if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
      throw new AppError('VALIDATION_ERROR', 'Invalid image reference.')
    }
    return `local:${filename}`
  }
  if (trimmed.length > 2000) {
    throw new AppError('VALIDATION_ERROR', 'Image reference is too long.')
  }
  return trimmed
}

// Upload filenames carry a content hash, so a ref's bytes never change.
const imageDataUrls = new Map<string, string>()

export function readImageDataUrl(ref: string | null): string | null {
  if (!ref) return null
  if (ref.startsWith('data:')) return ref
  if (ref.startsWith('local:')) {
    const cached = imageDataUrls.get(ref)
    if (cached) return cached
    const filename = ref.slice('local:'.length)
    if (!/^[a-zA-Z0-9._-]+$/.test(filename)) return null
    try {
      const file = path.join(imagesDirectory(), filename)
      if (!fs.existsSync(file)) return null
      const ext = path.extname(filename).toLowerCase()
      const mime = IMAGE_MIME[ext] ?? 'image/png'
      const url = `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`
      imageDataUrls.set(ref, url)
      return url
    } catch {
      return null
    }
  }
  return ref
}

/** Local image files are uploaded as data URLs so the cloud keeps the picture. */
export function imageReferenceForSync(ref: string | null): string | null {
  if (!ref) return null
  if (ref.startsWith('local:')) return readImageDataUrl(ref)
  return ref
}

function toCategoryRecord(row: CategoryRow): ProductCategoryRecord {
  return {
    id: row.id,
    uid: row.uid,
    key: row.key,
    name: row.name,
    description: row.description,
    sortOrder: row.sort_order,
    isArchived: row.is_archived === 1,
    origin: row.origin_branch_uid ? 'local' : 'head_office',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function effectivePriceCents(row: ProductRow, canOverride: boolean): number {
  if (canOverride && row.price_override_cents !== null && row.price_override_cents !== undefined) {
    return row.price_override_cents
  }
  return row.price_cents
}

function toProductRecord(
  row: ProductRow,
  canOverride = isPolicyEnabled('menu.overridePrices'),
): ProductRecord {
  const overrideCents =
    row.price_override_cents !== null && row.price_override_cents !== undefined
      ? row.price_override_cents
      : null
  return {
    id: row.id,
    uid: row.uid,
    sku: row.sku,
    code: row.sku,
    name: row.name,
    description: row.description ?? '',
    categoryId: row.category_id,
    categoryKey: row.category_key ?? 'hot-dishes',
    categoryLabel: row.category_name ?? 'Menu',
    price: toRupees(effectivePriceCents(row, canOverride)),
    basePrice: toRupees(row.price_cents),
    effectivePrice: toRupees(effectivePriceCents(row, canOverride)),
    priceOverride: overrideCents === null ? null : toRupees(overrideCents),
    costPrice: toRupees(row.cost_price_cents),
    image: readImageDataUrl(row.image_ref) ?? '',
    imageRef: row.image_ref,
    badge: row.badge,
    tags: parseJsonStringList(row.tags_json),
    modifiers: parseJsonStringList(row.modifiers_json),
    station: row.station || 'kitchen',
    taxGroup: row.tax_group || 'standard',
    recipe: [],
    variants: [],
    optionGroups: [],
    isAvailable: row.is_available === 1,
    isSoldOut: row.is_sold_out === 1,
    stockTracked: row.stock_tracked === 1,
    stockQty: row.stock_qty,
    isArchived: row.is_archived === 1,
    origin: row.origin_branch_uid ? 'local' : 'head_office',
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function readProductRowById(id: number): ProductRow | null {
  return (
    sqliteAdapter.queryOne<ProductRow>(`${SELECT_PRODUCTS} WHERE p.id = ?`, [id]) ?? null
  )
}

function readProductRowByUid(uid: string): ProductRow | null {
  return (
    sqliteAdapter.queryOne<ProductRow>(`${SELECT_PRODUCTS} WHERE p.uid = ?`, [uid]) ?? null
  )
}

interface RecipeRow {
  product_id: number
  inventory_item_id: number
  quantity: number
  quantity_milli: number | null
  pr_unit: string | null
  name: string
  unit: string
}

function toRecipeLine(row: RecipeRow): ProductRecipeLine {
  return {
    inventoryItemId: row.inventory_item_id,
    name: row.name,
    unit: row.unit,
    recipeUnit: row.pr_unit,
    quantity: row.quantity,
  }
}

/** One query for every product's recipe, grouped in memory (no query per product). */
function recipeLineMap(): Map<number, ProductRecipeLine[]> {
  const rows = sqliteAdapter.query<RecipeRow>(
    `SELECT pr.product_id, pr.inventory_item_id, pr.quantity, pr.quantity_milli, pr.unit AS pr_unit,
            i.name, i.unit
       FROM product_recipes pr
       JOIN inventory_items i ON i.id = pr.inventory_item_id
      ORDER BY pr.product_id ASC, i.name COLLATE NOCASE ASC`,
  )
  const byProduct = new Map<number, ProductRecipeLine[]>()
  for (const row of rows) {
    const lines = byProduct.get(row.product_id) ?? []
    lines.push(toRecipeLine(row))
    byProduct.set(row.product_id, lines)
  }
  return byProduct
}

function readRecipe(productId: number): ProductRecipeLine[] {
  return sqliteAdapter
    .query<RecipeRow>(
      `SELECT pr.product_id, pr.inventory_item_id, pr.quantity, pr.quantity_milli, pr.unit AS pr_unit,
              i.name, i.unit
         FROM product_recipes pr
         JOIN inventory_items i ON i.id = pr.inventory_item_id
        WHERE pr.product_id = ?
        ORDER BY i.name COLLATE NOCASE ASC`,
      [productId],
    )
    .map(toRecipeLine)
}

function replaceRecipe(
  productId: number,
  lines: Array<{ inventoryItemId: number; quantity: number; quantityMilli: bigint; unit: string | null }>,
): void {
  sqliteAdapter.execute('DELETE FROM product_recipes WHERE product_id = ?', [productId])
  if (lines.length === 0) return
  const placeholders = lines.map(() => '(?, ?, ?, ?, ?)').join(', ')
  sqliteAdapter.execute(
    `INSERT INTO product_recipes (product_id, inventory_item_id, quantity, quantity_milli, unit)
     VALUES ${placeholders}`,
    lines.flatMap((line) => [
      productId,
      line.inventoryItemId,
      line.quantity,
      Number(line.quantityMilli),
      line.unit,
    ]),
  )
}

function normalizeRecipe(
  value: unknown,
): Array<{ inventoryItemId: number; quantity: number; quantityMilli: bigint; unit: string | null }> {
  if (!Array.isArray(value)) {
    throw new AppError('VALIDATION_ERROR', 'Recipe must be a list of ingredients.')
  }
  if (value.length > MAX_RECIPE_LINES) {
    throw new AppError(
      'VALIDATION_ERROR',
      `A recipe can have at most ${MAX_RECIPE_LINES} ingredients.`,
    )
  }
  const itemRows = sqliteAdapter.query<{ id: number; unit: string }>(
    'SELECT id, unit FROM inventory_items',
  )
  const itemById = new Map(itemRows.map((row) => [row.id, row.unit]))
  const conversions = new Set(
    sqliteAdapter
      .query<{ inventory_item_id: number; unit: string }>(
        'SELECT inventory_item_id, unit FROM inventory_unit_conversions',
      )
      .map((row) => `${row.inventory_item_id}:${row.unit.toLowerCase()}`),
  )
  const seen = new Set<number>()
  return value.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Every recipe ingredient needs a stock item and a quantity.',
      )
    }
    const record = entry as Record<string, unknown>
    const inventoryItemId =
      typeof record.inventoryItemId === 'number'
        ? record.inventoryItemId
        : Number(record.inventoryItemId)
    const quantityMilli = decimalToMilli(record.quantity, 'Recipe quantity')
    if (quantityMilli <= 0n) {
      throw new AppError('VALIDATION_ERROR', 'Recipe quantities must be greater than zero.')
    }
    const baseUnit = itemById.get(inventoryItemId)
    if (!Number.isInteger(inventoryItemId) || !baseUnit) {
      throw new AppError('VALIDATION_ERROR', 'Every recipe ingredient must be an existing stock item.')
    }
    let unit: string | null = null
    if (typeof record.unit === 'string' && record.unit.trim()) {
      const requested = record.unit.trim()
      if (requested.toLowerCase() !== baseUnit.toLowerCase()) {
        if (!conversions.has(`${inventoryItemId}:${requested.toLowerCase()}`)) {
          throw new AppError(
            'VALIDATION_ERROR',
            `No conversion is configured from "${requested}" to "${baseUnit}" for this stock item.`,
          )
        }
        unit = requested
      }
    }
    if (seen.has(inventoryItemId)) {
      throw new AppError('VALIDATION_ERROR', 'A stock item can appear only once in a recipe.')
    }
    seen.add(inventoryItemId)
    return {
      inventoryItemId,
      quantity: milliToNumber(quantityMilli),
      quantityMilli,
      unit,
    }
  })
}

interface VariantRow {
  id: number
  product_id: number
  name: string
  price_delta_cents: number
  sort_order: number
}

interface OptionGroupRow {
  id: number
  product_id: number
  name: string
  min_select: number
  max_select: number
  sort_order: number
}

interface OptionChoiceRow {
  id: number
  group_id: number
  name: string
  price_delta_cents: number
  sort_order: number
}

interface MenuExtras {
  variants: Map<number, ProductVariantRecord[]>
  optionGroups: Map<number, ProductOptionGroupRecord[]>
}

/** Sizes and option groups for all products, or one product, in three queries. */
function readMenuExtras(productId?: number): MenuExtras {
  const productFilter = productId === undefined ? '' : 'WHERE product_id = ?'
  const params = productId === undefined ? [] : [productId]
  const variants = new Map<number, ProductVariantRecord[]>()
  const optionGroups = new Map<number, ProductOptionGroupRecord[]>()
  const groupById = new Map<number, ProductOptionGroupRecord>()

  const variantRows = sqliteAdapter.query<VariantRow>(
    `SELECT id, product_id, name, price_delta_cents, sort_order
       FROM product_variants ${productFilter}
      ORDER BY sort_order ASC, name COLLATE NOCASE ASC`,
    params,
  )
  for (const row of variantRows) {
    const list = variants.get(row.product_id) ?? []
    list.push({
      id: row.id,
      name: row.name,
      priceDelta: toRupees(row.price_delta_cents),
      sortOrder: row.sort_order,
    })
    variants.set(row.product_id, list)
  }

  const groupRows = sqliteAdapter.query<OptionGroupRow>(
    `SELECT id, product_id, name, min_select, max_select, sort_order
       FROM product_option_groups ${productFilter}
      ORDER BY sort_order ASC, name COLLATE NOCASE ASC`,
    params,
  )
  for (const row of groupRows) {
    const record: ProductOptionGroupRecord = {
      id: row.id,
      name: row.name,
      minSelect: row.min_select,
      maxSelect: row.max_select,
      choices: [],
    }
    groupById.set(row.id, record)
    const list = optionGroups.get(row.product_id) ?? []
    list.push(record)
    optionGroups.set(row.product_id, list)
  }

  const choiceFilter = productId === undefined ? '' : 'WHERE g.product_id = ?'
  const choiceRows = sqliteAdapter.query<OptionChoiceRow>(
    `SELECT c.id, c.group_id, c.name, c.price_delta_cents, c.sort_order
       FROM product_option_choices c
       JOIN product_option_groups g ON g.id = c.group_id
       ${choiceFilter}
      ORDER BY c.sort_order ASC, c.name COLLATE NOCASE ASC`,
    params,
  )
  for (const row of choiceRows) {
    groupById.get(row.group_id)?.choices.push({
      id: row.id,
      name: row.name,
      priceDelta: toRupees(row.price_delta_cents),
    })
  }

  return { variants, optionGroups }
}

function normalizeVariants(
  value: unknown,
): Array<{ name: string; priceDelta: number; sortOrder: number }> {
  if (!Array.isArray(value)) {
    throw new AppError('VALIDATION_ERROR', 'Sizes must be a list.')
  }
  if (value.length > MAX_VARIANTS) {
    throw new AppError('VALIDATION_ERROR', `At most ${MAX_VARIANTS} sizes are allowed.`)
  }
  const seen = new Set<string>()
  return value.map((entry, index) => {
    const record = objectInput(entry)
    const name = requiredText(record.name, 'Size name', MAX_NAME)
    const key = name.toLowerCase()
    if (seen.has(key)) {
      throw new AppError('VALIDATION_ERROR', `Size "${name}" is repeated.`)
    }
    seen.add(key)
    const priceDelta = priceIn(record.priceDelta ?? 0, 'Size price', true)
    return { name, priceDelta, sortOrder: index }
  })
}

function normalizeOptionGroups(value: unknown): Array<{
  name: string
  minSelect: number
  maxSelect: number
  sortOrder: number
  choices: Array<{ name: string; priceDelta: number }>
}> {
  if (!Array.isArray(value)) {
    throw new AppError('VALIDATION_ERROR', 'Option groups must be a list.')
  }
  if (value.length > MAX_OPTION_GROUPS) {
    throw new AppError('VALIDATION_ERROR', `At most ${MAX_OPTION_GROUPS} option groups are allowed.`)
  }
  const seenGroups = new Set<string>()
  return value.map((entry, index) => {
    const record = objectInput(entry)
    const name = requiredText(record.name, 'Option group name', MAX_NAME)
    const key = name.toLowerCase()
    if (seenGroups.has(key)) {
      throw new AppError('VALIDATION_ERROR', `Option group "${name}" is repeated.`)
    }
    seenGroups.add(key)
    if (!Array.isArray(record.choices) || record.choices.length === 0) {
      throw new AppError('VALIDATION_ERROR', `Option group "${name}" needs at least one choice.`)
    }
    if (record.choices.length > MAX_OPTION_CHOICES) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Option group "${name}" can have at most ${MAX_OPTION_CHOICES} choices.`,
      )
    }
    const seenChoices = new Set<string>()
    const choices = record.choices.map((choiceEntry) => {
      const choice = objectInput(choiceEntry)
      const choiceName = requiredText(choice.name, 'Choice name', MAX_NAME)
      const choiceKey = choiceName.toLowerCase()
      if (seenChoices.has(choiceKey)) {
        throw new AppError('VALIDATION_ERROR', `Choice "${choiceName}" is repeated.`)
      }
      seenChoices.add(choiceKey)
      return { name: choiceName, priceDelta: priceIn(choice.priceDelta ?? 0, 'Choice price', true) }
    })
    const minSelect = wholeNumber(record.minSelect, 'Minimum selections', 0)
    const maxSelect = wholeNumber(record.maxSelect, 'Maximum selections', 1)
    if (maxSelect < 1 || minSelect > maxSelect) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Option group "${name}" needs a maximum of at least one and a minimum no greater than the maximum.`,
      )
    }
    if (maxSelect > choices.length) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Option group "${name}" allows more selections than it has choices.`,
      )
    }
    return { name, minSelect, maxSelect, sortOrder: index, choices }
  })
}

function replaceVariants(
  productId: number,
  variants: Array<{ name: string; priceDelta: number; sortOrder: number }>,
): void {
  sqliteAdapter.execute('DELETE FROM product_variants WHERE product_id = ?', [productId])
  if (variants.length === 0) return
  const placeholders = variants.map(() => '(?, ?, ?, ?)').join(', ')
  sqliteAdapter.execute(
    `INSERT INTO product_variants (product_id, name, price_delta_cents, sort_order)
     VALUES ${placeholders}`,
    variants.flatMap((variant) => [productId, variant.name, variant.priceDelta, variant.sortOrder]),
  )
}

function replaceOptionGroups(
  productId: number,
  groups: Array<{
    name: string
    minSelect: number
    maxSelect: number
    sortOrder: number
    choices: Array<{ name: string; priceDelta: number }>
  }>,
): void {
  sqliteAdapter.execute('DELETE FROM product_option_groups WHERE product_id = ?', [productId])
  for (const group of groups) {
    const created = sqliteAdapter.execute(
      `INSERT INTO product_option_groups (product_id, name, min_select, max_select, sort_order)
       VALUES (?, ?, ?, ?, ?)`,
      [productId, group.name, group.minSelect, group.maxSelect, group.sortOrder],
    )
    const placeholders = group.choices.map(() => '(?, ?, ?, ?)').join(', ')
    sqliteAdapter.execute(
      `INSERT INTO product_option_choices (group_id, name, price_delta_cents, sort_order)
       VALUES ${placeholders}`,
      group.choices.flatMap((choice, index) => [
        created.lastInsertRowid,
        choice.name,
        choice.priceDelta,
        index,
      ]),
    )
  }
}

function requireProduct(idInput: unknown): ProductRow {
  const id = typeof idInput === 'number' ? idInput : Number(idInput)
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid menu item id is required.')
  }
  const row = readProductRowById(id)
  if (!row) throw new AppError('NOT_FOUND', 'Menu item not found.')
  return row
}

function requireProductByRef(refInput: unknown): ProductRow {
  if (typeof refInput === 'number' && Number.isInteger(refInput) && refInput > 0) {
    return requireProduct(refInput)
  }
  if (typeof refInput === 'string' && refInput.trim()) {
    const ref = refInput.trim()
    if (/^\d+$/.test(ref)) {
      const byId = readProductRowById(Number(ref))
      if (byId) return byId
    }
    const byUid = readProductRowByUid(ref)
    if (byUid) return byUid
    const bySku = sqliteAdapter.queryOne<ProductRow>(`${SELECT_PRODUCTS} WHERE p.sku = ?`, [ref])
    if (bySku) return bySku
  }
  throw new AppError('NOT_FOUND', 'Menu item not found.')
}

function requireCategoryRow(id: number): CategoryRow {
  const row = sqliteAdapter.queryOne<CategoryRow>(
    `SELECT id, uid, key, name, description, sort_order, is_archived, origin_branch_uid,
            created_at, updated_at
       FROM product_categories WHERE id = ?`,
    [id],
  )
  if (!row) throw new AppError('NOT_FOUND', 'Menu category not found.')
  return row
}

function resolveCategoryRaw(value: unknown): number {
  const input = objectInput(value)
  if (typeof input.categoryId === 'number' && Number.isInteger(input.categoryId) && input.categoryId > 0) {
    return requireCategoryRow(input.categoryId).id
  }
  const key = typeof input.categoryKey === 'string'
    ? input.categoryKey.trim()
    : typeof input.category === 'string'
      ? input.category.trim()
      : ''
  if (key) {
    const row = sqliteAdapter.queryOne<{ id: number }>(
      'SELECT id FROM product_categories WHERE key = ?',
      [key],
    )
    if (row) return row.id
  }
  const fallback = sqliteAdapter.queryOne<{ id: number }>(
    'SELECT id FROM product_categories ORDER BY sort_order ASC, id ASC LIMIT 1',
  )
  if (!fallback) throw new AppError('VALIDATION_ERROR', 'Create a menu category first.')
  return fallback.id
}

function normalizeCategoryInput(raw: unknown): { key: string; name: string; description: string; sortOrder: number } {
  const value = objectInput(raw)
  const key = requiredText(value.key, 'Category key', 60)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
  if (!key) throw new AppError('VALIDATION_ERROR', 'Category key is required.')
  const name = requiredText(value.name, 'Category name', MAX_NAME)
  const description = optionalText(value.description, 'Description', MAX_DESCRIPTION)
  const sortOrderRaw = value.sortOrder === undefined ? 0 : value.sortOrder
  const sortOrder = typeof sortOrderRaw === 'number' ? sortOrderRaw : Number(sortOrderRaw)
  if (!Number.isInteger(sortOrder) || sortOrder < 0) {
    throw new AppError('VALIDATION_ERROR', 'Sort order must be a whole number of zero or more.')
  }
  return { key, name, description, sortOrder }
}

function normalizeProductInput(
  raw: unknown,
  existing?: ProductRow,
  allowAutoCode = false,
): ProductInput {
  const value = objectInput(raw)
  const name = requiredText(value.name, 'Name', MAX_NAME)
  const codeRaw = value.code ?? value.sku ?? existing?.sku ?? ''
  const code = typeof codeRaw === 'string' ? codeRaw.trim() : ''
  if (!code && !allowAutoCode) {
    throw new AppError('VALIDATION_ERROR', 'Item code is required.')
  }
  if (code.length > MAX_SKU) {
    throw new AppError('VALIDATION_ERROR', `Item code must be ${MAX_SKU} characters or fewer.`)
  }
  const description = optionalText(value.description, 'Description', MAX_DESCRIPTION)
  const price =
    value.price !== undefined
      ? priceIn(value.price, 'Price')
      : existing
        ? existing.price_cents
        : priceIn(undefined, 'Price')
  const costPrice =
    value.costPrice !== undefined
      ? priceIn(value.costPrice, 'Cost price', true)
      : existing
        ? existing.cost_price_cents
        : 0
  const imageRaw = value.image !== undefined ? value.image : value.imageRef
  let imageRef: string | null
  if (imageRaw !== undefined) {
    imageRef = storeImageReference(imageRaw, code || name)
  } else {
    imageRef = existing?.image_ref ?? null
  }
  const categoryId =
    value.categoryId !== undefined || value.categoryKey !== undefined || value.category !== undefined
      ? resolveCategoryRaw(value)
      : existing?.category_id ?? resolveCategoryRaw({})
  let badge: string | null
  if (value.badge === undefined) {
    badge = existing?.badge ?? null
  } else if (value.badge === null || value.badge === '') {
    badge = null
  } else {
    badge = requiredText(value.badge, 'Badge', MAX_BADGE)
  }
  const tags = value.tags === undefined ? parseJsonStringList(existing?.tags_json ?? '[]') : stringList(value.tags, 'Tags')
  const modifiers =
    value.modifiers === undefined
      ? parseJsonStringList(existing?.modifiers_json ?? '[]')
      : stringList(value.modifiers, 'Modifiers')
  let isAvailable = existing ? existing.is_available === 1 : true
  if (value.isAvailable !== undefined) {
    if (typeof value.isAvailable !== 'boolean') {
      throw new AppError('VALIDATION_ERROR', 'Availability must be true or false.')
    }
    isAvailable = value.isAvailable
  }
  const sortOrderRaw = value.sortOrder === undefined ? existing?.sort_order ?? 0 : value.sortOrder
  const sortOrder = typeof sortOrderRaw === 'number' ? sortOrderRaw : Number(sortOrderRaw)
  if (!Number.isInteger(sortOrder) || sortOrder < 0) {
    throw new AppError('VALIDATION_ERROR', 'Sort order must be a whole number of zero or more.')
  }
  const station =
    value.station === undefined
      ? existing?.station ?? 'kitchen'
      : requiredText(value.station, 'Kitchen station', MAX_STATION)
  const taxGroup =
    value.taxGroup === undefined
      ? existing?.tax_group ?? 'standard'
      : requiredText(value.taxGroup, 'Tax group', MAX_TAX_GROUP)
  return {
    name,
    code,
    description,
    price,
    costPrice,
    image: imageRef ?? '',
    categoryId,
    categoryKey: null,
    badge,
    tags,
    modifiers,
    station,
    taxGroup,
    recipe: value.recipe === undefined ? null : normalizeRecipe(value.recipe),
    variants: value.variants === undefined ? null : normalizeVariants(value.variants),
    optionGroups: value.optionGroups === undefined ? null : normalizeOptionGroups(value.optionGroups),
    isAvailable,
    sortOrder,
  }
}

function assertUniqueSku(sku: string, excludeId?: number): void {
  const row = sqliteAdapter.queryOne<{ id: number }>('SELECT id FROM products WHERE sku = ?', [sku])
  if (row && row.id !== excludeId) {
    throw new AppError('VALIDATION_ERROR', `Item code "${sku}" is already in use.`)
  }
}

/** Category-based SKU prefix: "hot-dishes" -> HD, "dessert" -> DES. */
export function productCodePrefix(categoryKey: string): string {
  const words = categoryKey.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  if (words.length === 0) return 'MN'
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase()
  return words.map((word) => word[0]).join('').slice(0, 4).toUpperCase()
}

/** Next unused code for the category, computed inside the write transaction. */
function nextProductCode(categoryKey: string, reserved: Set<string> = new Set()): string {
  const prefix = productCodePrefix(categoryKey)
  const rows = sqliteAdapter.query<{ sku: string }>('SELECT sku FROM products WHERE sku LIKE ?', [
    `${prefix}-%`,
  ])
  const pattern = new RegExp(`^${prefix}-(\\d+)$`)
  let max = 0
  for (const row of rows) {
    const match = pattern.exec(row.sku)
    if (match) max = Math.max(max, Number(match[1]))
  }
  let next = max + 1
  let code = `${prefix}-${String(next).padStart(3, '0')}`
  while (
    reserved.has(code) ||
    sqliteAdapter.queryOne<{ id: number }>('SELECT id FROM products WHERE sku = ?', [code])
  ) {
    next += 1
    code = `${prefix}-${String(next).padStart(3, '0')}`
  }
  return code
}

function isUniqueSkuError(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed: products\.sku/i.test(error.message)
}

// ---------------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------------

export function listCategories(): ProductCategoryRecord[] {
  return sqliteAdapter.query<CategoryRow>(SELECT_CATEGORIES).map(toCategoryRecord)
}

export function createCategory(input: unknown, actor: ActorContext): ProductCategoryRecord {
  requireContextPermission(actor, 'menu.manage')
  assertPolicy('menu.addLocalItems')
  const data = normalizeCategoryInput(input)
  const duplicate = sqliteAdapter.queryOne<{ id: number }>(
    'SELECT id FROM product_categories WHERE key = ?',
    [data.key],
  )
  if (duplicate) {
    throw new AppError('VALIDATION_ERROR', `Category key "${data.key}" is already in use.`)
  }
  const result = sqliteAdapter.execute(
    `INSERT INTO product_categories (key, name, description, sort_order, is_archived, origin_branch_uid, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, ?, datetime('now'), datetime('now'))`,
    [data.key, data.name, data.description, data.sortOrder, currentBranchId()],
  )
  const row = requireCategoryRow(result.lastInsertRowid)
  recordAudit({
    userId: actor.userId,
    action: 'menu.category.created',
    module: 'menu',
    recordRef: `category:${row.id}`,
    after: { key: row.key, name: row.name },
  })
  return toCategoryRecord(row)
}

export function updateCategory(idInput: unknown, input: unknown, actor: ActorContext): ProductCategoryRecord {
  requireContextPermission(actor, 'menu.manage')
  const id = typeof idInput === 'number' ? idInput : Number(idInput)
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid category id is required.')
  }
  const before = requireCategoryRow(id)
  if (!before.origin_branch_uid) {
    throw new AppError('FORBIDDEN', 'Head office menu categories can only be changed by head office.')
  }
  assertPolicy('menu.editLocalItems')
  const data = normalizeCategoryInput(input)
  const duplicate = sqliteAdapter.queryOne<{ id: number }>(
    'SELECT id FROM product_categories WHERE key = ? AND id <> ?',
    [data.key, id],
  )
  if (duplicate) {
    throw new AppError('VALIDATION_ERROR', `Category key "${data.key}" is already in use.`)
  }
  sqliteAdapter.execute(
    `UPDATE product_categories
        SET key = ?, name = ?, description = ?, sort_order = ?, updated_at = datetime('now')
      WHERE id = ?`,
    [data.key, data.name, data.description, data.sortOrder, id],
  )
  const after = requireCategoryRow(id)
  recordAudit({
    userId: actor.userId,
    action: 'menu.category.updated',
    module: 'menu',
    recordRef: `category:${id}`,
    before: { key: before.key, name: before.name },
    after: { key: after.key, name: after.name },
  })
  return toCategoryRecord(after)
}

export function archiveCategory(idInput: unknown, archived: boolean, actor: ActorContext): ProductCategoryRecord {
  requireContextPermission(actor, 'menu.manage')
  const id = typeof idInput === 'number' ? idInput : Number(idInput)
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid category id is required.')
  }
  const before = requireCategoryRow(id)
  if (!before.origin_branch_uid) {
    throw new AppError('FORBIDDEN', 'Head office menu categories can only be changed by head office.')
  }
  assertPolicy('menu.editLocalItems')
  sqliteAdapter.execute(
    `UPDATE product_categories SET is_archived = ?, updated_at = datetime('now') WHERE id = ?`,
    [archived ? 1 : 0, id],
  )
  const after = requireCategoryRow(id)
  recordAudit({
    userId: actor.userId,
    action: archived ? 'menu.category.archived' : 'menu.category.restored',
    module: 'menu',
    recordRef: `category:${id}`,
    before: { isArchived: before.is_archived === 1 },
    after: { isArchived: archived },
  })
  return toCategoryRecord(after)
}

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

export function listProducts(): ProductRecord[] {
  const recipes = recipeLineMap()
  const extras = readMenuExtras()
  const canOverride = isPolicyEnabled('menu.overridePrices')
  return sqliteAdapter
    .query<ProductRow>(`${SELECT_PRODUCTS} ORDER BY p.sort_order ASC, p.name COLLATE NOCASE ASC, p.id ASC`)
    .map((row) => ({
      ...toProductRecord(row, canOverride),
      recipe: recipes.get(row.id) ?? [],
      variants: extras.variants.get(row.id) ?? [],
      optionGroups: extras.optionGroups.get(row.id) ?? [],
    }))
}

/** Read-only preview for signed-out desktop demo mode (no session required). */
export function previewProducts(): ProductRecord[] {
  return listProducts()
}

export function getProduct(idOrUid: unknown): ProductRecord {
  const row = requireProductByRef(idOrUid)
  const extras = readMenuExtras(row.id)
  return {
    ...toProductRecord(row),
    recipe: readRecipe(row.id),
    variants: extras.variants.get(row.id) ?? [],
    optionGroups: extras.optionGroups.get(row.id) ?? [],
  }
}

export function createProduct(input: unknown, actor: ActorContext): ProductRecord {
  requireContextPermission(actor, 'menu.manage')
  assertPolicy('menu.addLocalItems')
  const raw = objectInput(input)
  const autoCode = raw.autoCode === true
  const data = normalizeProductInput(input, undefined, autoCode)
  // Auto-coded items always get a fresh code inside the write transaction so
  // two users adding at the same time can never end up with the same code.
  if (autoCode) data.code = ''
  if (data.code) assertUniqueSku(data.code)
  const category = requireCategoryRow(data.categoryId)
  let productId = 0

  sqliteAdapter.transaction(() => {
    // The INSERT plus all child rows are one write. Auto codes are re-read
    // inside the transaction so concurrent adds can never reuse a code.
    const reserved = new Set<string>()
    for (let attempt = 0; attempt < 25; attempt += 1) {
      const sku = data.code || nextProductCode(category.key, reserved)
      try {
        const result = sqliteAdapter.execute(
          `INSERT INTO products
             (sku, name, description, category_id, price_cents, cost_price_cents, image_ref, badge,
              tags_json, modifiers_json, station, tax_group, is_available, stock_tracked, stock_qty,
              is_archived, sort_order, origin_branch_uid, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, datetime('now'), datetime('now'))`,
          [
            sku,
            data.name,
            data.description,
            data.categoryId,
            data.price,
            data.costPrice,
            data.image || null,
            data.badge,
            JSON.stringify(data.tags),
            JSON.stringify(data.modifiers),
            data.station,
            data.taxGroup,
            data.isAvailable ? 1 : 0,
            data.sortOrder,
            currentBranchId(),
          ],
        )
        productId = result.lastInsertRowid
        replaceRecipe(productId, data.recipe ?? [])
        replaceVariants(productId, data.variants ?? [])
        replaceOptionGroups(productId, data.optionGroups ?? [])
        return
      } catch (error) {
        if (!isUniqueSkuError(error)) throw error
        if (data.code) {
          throw new AppError('VALIDATION_ERROR', `Item code "${sku}" is already in use.`)
        }
        reserved.add(sku)
      }
    }
  })
  if (!productId) {
    throw new AppError('VALIDATION_ERROR', 'Unable to generate a unique item code. Try again.')
  }

  const row = readProductRowById(productId)!
  recordAudit({
    userId: actor.userId,
    action: 'menu.product.created',
    module: 'menu',
    recordRef: `product:${row.id}`,
    after: { sku: row.sku, name: row.name, priceCents: row.price_cents },
  })
  const extras = readMenuExtras(row.id)
  return {
    ...toProductRecord(row),
    recipe: readRecipe(row.id),
    variants: extras.variants.get(row.id) ?? [],
    optionGroups: extras.optionGroups.get(row.id) ?? [],
  }
}

export function updateProduct(idInput: unknown, input: unknown, actor: ActorContext): ProductRecord {
  requireContextPermission(actor, 'menu.manage')
  const before = requireProduct(idInput)
  if (!before.origin_branch_uid) {
    throw new AppError(
      'FORBIDDEN',
      'Head office menu items can only be edited by head office. You can mark sold out or change the branch price if allowed.',
    )
  }
  assertPolicy('menu.editLocalItems')
  const data = normalizeProductInput(input, before)
  assertUniqueSku(data.code, before.id)
  sqliteAdapter.transaction(() => {
    sqliteAdapter.execute(
      `UPDATE products
          SET sku = ?, name = ?, description = ?, category_id = ?, price_cents = ?,
              cost_price_cents = ?, image_ref = ?, badge = ?, tags_json = ?, modifiers_json = ?,
              station = ?, tax_group = ?, is_available = ?, sort_order = ?, updated_at = datetime('now')
        WHERE id = ?`,
      [
        data.code,
        data.name,
        data.description,
        data.categoryId,
        data.price,
        data.costPrice,
        data.image || null,
        data.badge,
        JSON.stringify(data.tags),
        JSON.stringify(data.modifiers),
        data.station,
        data.taxGroup,
        data.isAvailable ? 1 : 0,
        data.sortOrder,
        before.id,
      ],
    )
    if (data.recipe !== null) replaceRecipe(before.id, data.recipe)
    if (data.variants !== null) replaceVariants(before.id, data.variants)
    if (data.optionGroups !== null) replaceOptionGroups(before.id, data.optionGroups)
  })
  const after = readProductRowById(before.id)!
  recordAudit({
    userId: actor.userId,
    action: 'menu.product.updated',
    module: 'menu',
    recordRef: `product:${before.id}`,
    before: { sku: before.sku, name: before.name, priceCents: before.price_cents },
    after: { sku: after.sku, name: after.name, priceCents: after.price_cents },
  })
  const extras = readMenuExtras(after.id)
  return {
    ...toProductRecord(after),
    recipe: readRecipe(after.id),
    variants: extras.variants.get(after.id) ?? [],
    optionGroups: extras.optionGroups.get(after.id) ?? [],
  }
}

/**
 * Never physically deletes a product: past receipts reference it. Products are
 * archived so they disappear from the till while history stays intact.
 */
export function archiveProduct(idInput: unknown, archived: boolean, actor: ActorContext): ProductRecord {
  requireContextPermission(actor, 'menu.manage')
  const before = requireProduct(idInput)
  if (!before.origin_branch_uid) {
    throw new AppError('FORBIDDEN', 'Head office menu items can only be archived by head office.')
  }
  assertPolicy('menu.editLocalItems')
  sqliteAdapter.execute(
    `UPDATE products SET is_archived = ?, updated_at = datetime('now') WHERE id = ?`,
    [archived ? 1 : 0, before.id],
  )
  const after = readProductRowById(before.id)!
  recordAudit({
    userId: actor.userId,
    action: archived ? 'menu.product.archived' : 'menu.product.restored',
    module: 'menu',
    recordRef: `product:${before.id}`,
    before: { isArchived: before.is_archived === 1 },
    after: { isArchived: archived },
  })
  return { ...toProductRecord(after), recipe: readRecipe(after.id) }
}

export function deleteProduct(idInput: unknown, actor: ActorContext): ProductRecord {
  return archiveProduct(idInput, true, actor)
}

function upsertBranchProductState(
  product: ProductRow,
  patch: { isSoldOut?: boolean; hasPriceOverride?: boolean; priceOverrideCents?: number | null },
): void {
  const existing = sqliteAdapter.queryOne<{
    uid: string
    is_sold_out: number
    price_override_cents: number | null
  }>(
    'SELECT uid, is_sold_out, price_override_cents FROM branch_product_state WHERE product_uid = ?',
    [product.uid],
  )
  const nextSoldOut =
    patch.isSoldOut === undefined ? (existing?.is_sold_out ?? 0) : patch.isSoldOut ? 1 : 0
  const nextOverride =
    patch.hasPriceOverride === true
      ? (patch.priceOverrideCents ?? null)
      : (existing?.price_override_cents ?? null)
  if (!existing) {
    sqliteAdapter.execute(
      `INSERT INTO branch_product_state (uid, product_uid, is_sold_out, price_override_cents)
       VALUES (?, ?, ?, ?)`,
      [crypto.randomUUID().replace(/-/g, ''), product.uid, nextSoldOut, nextOverride],
    )
    return
  }
  sqliteAdapter.execute(
    `UPDATE branch_product_state
        SET is_sold_out = ?, price_override_cents = ?
      WHERE uid = ?`,
    [nextSoldOut, nextOverride, existing.uid],
  )
}

export function setProductSoldOut(
  idInput: unknown,
  isSoldOut: boolean,
  actor: ActorContext,
): ProductRecord {
  requireContextPermission(actor, 'menu.markSoldOut')
  assertPolicy('menu.markSoldOut')
  if (typeof isSoldOut !== 'boolean') {
    throw new AppError('VALIDATION_ERROR', 'Sold-out flag must be true or false.')
  }
  const before = requireProduct(idInput)
  upsertBranchProductState(before, { isSoldOut })
  const after = readProductRowById(before.id)!
  recordAudit({
    userId: actor.userId,
    action: isSoldOut ? 'menu.product.sold_out' : 'menu.product.available',
    module: 'menu',
    recordRef: `product:${before.id}`,
    before: { isSoldOut: before.is_sold_out === 1 },
    after: { isSoldOut },
  })
  return toProductRecord(after)
}

export function setProductPriceOverride(
  idInput: unknown,
  priceInput: unknown,
  actor: ActorContext,
): ProductRecord {
  requireContextPermission(actor, 'menu.manage')
  assertPolicy('menu.overridePrices')
  const before = requireProduct(idInput)
  let overrideCents: number | null = null
  if (priceInput !== null && priceInput !== undefined && priceInput !== '') {
    overrideCents = priceIn(priceInput, 'Branch price')
  }
  upsertBranchProductState(before, {
    hasPriceOverride: true,
    priceOverrideCents: overrideCents,
  })
  const after = readProductRowById(before.id)!
  recordAudit({
    userId: actor.userId,
    action: overrideCents === null ? 'menu.product.price_override_cleared' : 'menu.product.price_overridden',
    module: 'menu',
    recordRef: `product:${before.id}`,
    before: { priceOverrideCents: before.price_override_cents },
    after: { priceOverrideCents: overrideCents },
  })
  return toProductRecord(after)
}

export interface SellingProduct {
  id: number
  uid: string
  name: string
  priceCents: number
  isSoldOut: boolean
  isArchived: boolean
  variants: Array<{ id: number; name: string; priceDeltaCents: number }>
  optionGroups: Array<{
    id: number
    name: string
    minSelect: number
    maxSelect: number
    choices: Array<{ id: number; name: string; priceDeltaCents: number }>
  }>
}

/** Price check used by createPosSale (main process decides the price). */
export function findProductForSale(productId: string): SellingProduct | null {
  const row = readProductRowByUid(productId) ?? readProductRowById(Number(productId))
  if (!row) return null
  const extras = readMenuExtras(row.id)
  return {
    id: row.id,
    uid: row.uid,
    name: row.name,
    priceCents: effectivePriceCents(row, isPolicyEnabled('menu.overridePrices')),
    isSoldOut: row.is_sold_out === 1,
    isArchived: row.is_archived === 1,
    variants: (extras.variants.get(row.id) ?? []).map((variant) => ({
      id: variant.id,
      name: variant.name,
      priceDeltaCents: toCents(variant.priceDelta),
    })),
    optionGroups: (extras.optionGroups.get(row.id) ?? []).map((group) => ({
      id: group.id,
      name: group.name,
      minSelect: group.minSelect,
      maxSelect: group.maxSelect,
      choices: group.choices.map((choice) => ({
        id: choice.id,
        name: choice.name,
        priceDeltaCents: toCents(choice.priceDelta),
      })),
    })),
  }
}
