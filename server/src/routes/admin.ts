import { createHash, randomBytes } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import {
  auditAdmin,
  clearLoginFailures,
  clearSessionCookie,
  createAdminSession,
  hashPassword,
  isLoginLocked,
  recordLoginFailure,
  requireAdmin,
  revokeAdminSession,
  sessionCookie,
  verifyPassword,
  type AdminContext,
} from '../admin-auth.js'
import {
  emitFeaturesForBranch,
  emitPoliciesForAllBranches,
  emitPoliciesForBranch,
  emitSettingsSnapshot,
  isPolicyKey,
  POLICY_DEFINITIONS,
  POLICY_KEYS,
} from '../policies.js'
import {
  categoryPayload,
  emitCategory,
  emitProduct,
  emitUser,
  HEAD_OFFICE_BRANCH,
  productPayload,
  type CategoryRow,
  type ProductRow,
  type UserRow,
} from '../sync-payloads.js'

declare module 'fastify' {
  interface FastifyRequest {
    admin?: AdminContext
  }
}

function bodyObject(request: FastifyRequest): Record<string, unknown> {
  const body = request.body
  if (!body || typeof body !== 'object' || Array.isArray(body)) return {}
  return body as Record<string, unknown>
}

function text(value: unknown, label: string, max = 200, required = true): string {
  if (value === undefined || value === null) {
    if (!required) return ''
    throw new HttpError(400, `${label} is required`)
  }
  if (typeof value !== 'string') throw new HttpError(400, `${label} must be text`)
  const trimmed = value.trim()
  if (required && !trimmed) throw new HttpError(400, `${label} is required`)
  if (trimmed.length > max) throw new HttpError(400, `${label} must be ${max} characters or fewer`)
  return trimmed
}

function optionalText(value: unknown, label: string, max = 200): string | null {
  const result = text(value, label, max, false)
  return result ? result : null
}

function bool(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') throw new HttpError(400, `${label} must be true or false`)
  return value
}

function integer(value: unknown, label: string, fallback = 0): number {
  if (value === undefined || value === null || value === '') return fallback
  const n = Number(value)
  if (!Number.isInteger(n)) throw new HttpError(400, `${label} must be a whole number`)
  return n
}

function stringList(value: unknown, label: string): string[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new HttpError(400, `${label} must be a list`)
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
}

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function sendError(reply: FastifyReply, error: unknown, fallback: string) {
  if (error instanceof HttpError) return reply.code(error.status).send({ ok: false, error: error.message })
  // Avoid leaking SQL/password details from unexpected errors.
  return reply.code(500).send({ ok: false, error: fallback })
}

function publicAdminUser(row: Record<string, unknown>) {
  return {
    uid: row.uid,
    branchId: row.branch_id,
    username: row.username,
    fullName: row.full_name,
    roleKeys: Array.isArray(row.role_keys_json) ? row.role_keys_json : [],
    isActive: row.is_active === true,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function parsePolicyOverrides(rows: Array<{ branch_id: string; key: string; enabled: boolean }>) {
  const map = new Map<string, Record<string, boolean>>()
  for (const row of rows) {
    const current = map.get(row.branch_id) ?? {}
    current[row.key] = row.enabled === true
    map.set(row.branch_id, current)
  }
  return map
}

async function nextConnectCode(app: FastifyInstance, branchId: string): Promise<{ connectCode: string; expiresAt: string }> {
  const connectCode = randomBytes(18).toString('base64url')
  const codeHash = createHash('sha256').update(connectCode, 'utf8').digest('hex')
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
  await app.db.query('INSERT INTO branch_codes (code_hash, branch_id, expires_at) VALUES ($1, $2, $3)', [
    codeHash,
    branchId,
    expiresAt,
  ])
  return { connectCode, expiresAt }
}

async function resolveCategoryUid(
  app: FastifyInstance,
  raw: Record<string, unknown>,
  branchScope: string | null,
): Promise<string | null> {
  const uid = typeof raw.categoryUid === 'string' ? raw.categoryUid.trim() : ''
  if (uid) {
    const found = await app.db.query<{ uid: string }>(
      `SELECT uid FROM product_categories
        WHERE uid = $1 AND (branch_id = $2 OR ($3::text IS NOT NULL AND branch_id = $3))
        LIMIT 1`,
      [uid, HEAD_OFFICE_BRANCH, branchScope],
    )
    if (!found.rows[0]) throw new HttpError(400, 'Category not found')
    return found.rows[0].uid
  }
  const key = typeof raw.categoryKey === 'string' ? raw.categoryKey.trim() : ''
  if (key) {
    const found = await app.db.query<{ uid: string }>(
      `SELECT uid FROM product_categories
        WHERE key = $1 AND (branch_id = $2 OR ($3::text IS NOT NULL AND branch_id = $3))
        ORDER BY CASE WHEN branch_id = $2 THEN 0 ELSE 1 END
        LIMIT 1`,
      [key, HEAD_OFFICE_BRANCH, branchScope],
    )
    if (!found.rows[0]) throw new HttpError(400, 'Category not found')
    return found.rows[0].uid
  }
  return null
}

async function readProductByUid(app: FastifyInstance, uid: string): Promise<ProductRow | null> {
  const result = await app.db.query<ProductRow>('SELECT * FROM products WHERE uid = $1', [uid])
  return result.rows[0] ?? null
}

async function readCategoryByUid(app: FastifyInstance, uid: string): Promise<CategoryRow | null> {
  const result = await app.db.query<CategoryRow>('SELECT * FROM product_categories WHERE uid = $1', [uid])
  return result.rows[0] ?? null
}

async function readUserByUid(app: FastifyInstance, uid: string): Promise<UserRow | null> {
  const result = await app.db.query<UserRow>('SELECT * FROM users WHERE uid = $1', [uid])
  return result.rows[0] ?? null
}

async function branchExists(app: FastifyInstance, branchId: string): Promise<boolean> {
  const result = await app.db.query<{ id: string }>('SELECT id FROM branches WHERE id = $1', [branchId])
  return Boolean(result.rows[0])
}

const SETTING_KEYS = new Set([
  'billing.taxEnabled',
  'billing.taxRate',
  'billing.serviceChargeEnabled',
  'billing.serviceChargeRate',
  'billing.cashRounding',
])

function validateSettingValue(key: string, value: unknown): unknown {
  switch (key) {
    case 'billing.taxEnabled':
    case 'billing.serviceChargeEnabled':
      if (typeof value !== 'boolean') throw new HttpError(400, `${key} must be true or false`)
      return value
    case 'billing.taxRate':
    case 'billing.serviceChargeRate':
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
        throw new HttpError(400, `${key} must be between 0 and 100`)
      }
      return value
    case 'billing.cashRounding':
      if (!['none', 'up', 'down', 'nearest'].includes(String(value))) {
        throw new HttpError(400, 'Unknown cash rounding option')
      }
      return String(value)
    default:
      throw new HttpError(400, `Unknown setting ${key}`)
  }
}

function registerProtectedRoutes(app: FastifyInstance): void {
  app.addHook('preHandler', async (request, reply) => {
    const admin = await requireAdmin(app.db, request)
    if (!admin) {
      return reply.code(401).send({ ok: false, error: 'Unauthorized' })
    }
    request.admin = admin
  })

  // -------------------------------------------------------------------------
  // Branches
  // -------------------------------------------------------------------------

  app.get('/v1/admin/auth/me', async (request, reply) => {
    const admin = request.admin
    if (!admin) return reply.code(401).send({ ok: false, error: 'Unauthorized' })
    return reply.send({
      ok: true,
      user: { id: admin.userId, username: admin.username, fullName: admin.fullName, role: admin.role },
    })
  })

  app.get('/v1/admin/branches', async (_request, reply) => {
    const result = await app.db.query(
      `SELECT b.id, b.code, b.name, b.is_active, b.created_at, b.last_sync_at,
              (SELECT MAX(t.last_used_at) FROM branch_tokens t WHERE t.branch_id = b.id) AS last_token_used_at,
              (SELECT COUNT(*)::int FROM branch_tokens t WHERE t.branch_id = b.id AND t.revoked_at IS NULL) AS active_tokens
         FROM branches b
        ORDER BY b.created_at ASC, b.code ASC`,
    )
    return reply.send({ ok: true, branches: result.rows })
  })

  app.post('/v1/admin/branches', async (request, reply) => {
    try {
      const body = bodyObject(request)
      const code = text(body.code, 'Branch code', 12).toUpperCase()
      if (!/^[A-Z0-9]{2,12}$/.test(code)) throw new HttpError(400, 'Branch code must be 2-12 letters or digits')
      const name = text(body.name, 'Branch name', 120)
      const branchId = randomBytes(8).toString('hex')
      const inserted = await app.db.query(
        `INSERT INTO branches (id, code, name) VALUES ($1, $2, $3)
         ON CONFLICT (code) DO NOTHING RETURNING id`,
        [branchId, code, name],
      )
      if (!inserted.rows[0]) throw new HttpError(409, 'Branch code already exists')
      const { connectCode, expiresAt } = await nextConnectCode(app, branchId)
      await auditAdmin(app.db, request.admin ?? null, 'branch.created', 'branch', branchId, null, { code, name })
      return reply.code(201).send({ ok: true, branch: { id: branchId, code, name }, connectCode, expiresAt })
    } catch (error) {
      return sendError(reply, error, 'Unable to create branch')
    }
  })

  app.post<{ Params: { id: string } }>('/v1/admin/branches/:id/connect-code', async (request, reply) => {
    try {
      if (!(await branchExists(app, request.params.id))) throw new HttpError(404, 'Branch not found')
      await app.db.query('UPDATE branches SET is_active = TRUE WHERE id = $1', [request.params.id])
      const { connectCode, expiresAt } = await nextConnectCode(app, request.params.id)
      await auditAdmin(app.db, request.admin ?? null, 'branch.connect_code', 'branch', request.params.id, null, {
        expiresAt,
      })
      return reply.send({ ok: true, connectCode, expiresAt })
    } catch (error) {
      return sendError(reply, error, 'Unable to create connect code')
    }
  })

  app.post<{ Params: { id: string } }>('/v1/admin/branches/:id/revoke', async (request, reply) => {
    try {
      if (!(await branchExists(app, request.params.id))) throw new HttpError(404, 'Branch not found')
      const revoked = await app.db.query(
        `UPDATE branch_tokens SET revoked_at = now() WHERE branch_id = $1 AND revoked_at IS NULL`,
        [request.params.id],
      )
      await app.db.query('UPDATE branches SET is_active = FALSE WHERE id = $1', [request.params.id])
      await auditAdmin(app.db, request.admin ?? null, 'branch.revoked', 'branch', request.params.id, null, {
        revokedTokens: revoked.rowCount ?? 0,
      })
      return reply.send({ ok: true, revokedTokens: revoked.rowCount ?? 0 })
    } catch (error) {
      return sendError(reply, error, 'Unable to revoke branch')
    }
  })

  // -------------------------------------------------------------------------
  // Menu
  // -------------------------------------------------------------------------

  app.get<{ Querystring: { branchId?: string } }>('/v1/admin/menu/categories', async (request, reply) => {
    const branchId = request.query.branchId?.trim() || null
    const result = await app.db.query<CategoryRow>(
      `SELECT * FROM product_categories
        WHERE branch_id = $1 OR ($2::text IS NOT NULL AND branch_id = $2)
        ORDER BY sort_order ASC, name ASC`,
      [HEAD_OFFICE_BRANCH, branchId],
    )
    return reply.send({
      ok: true,
      categories: result.rows.map((row) => ({
        ...categoryPayload(row),
        branchId: row.origin_branch_uid || null,
      })),
    })
  })

  app.post('/v1/admin/menu/categories', async (request, reply) => {
    try {
      const body = bodyObject(request)
      const branchId = optionalText(body.branchId, 'Branch id', 80)
      if (branchId && !(await branchExists(app, branchId))) throw new HttpError(404, 'Branch not found')
      const key = text(body.key, 'Category key', 60).toLowerCase().replace(/[^a-z0-9_-]+/g, '-')
      const name = text(body.name, 'Category name', 120)
      const description = optionalText(body.description, 'Description', 500)
      const sortOrder = integer(body.sortOrder, 'Sort order', 0)
      const uid = randomBytes(16).toString('hex')
      const scope = branchId ?? HEAD_OFFICE_BRANCH
      const clash = await app.db.query(
        `SELECT 1 FROM product_categories WHERE key = $1 AND (branch_id = $2 OR branch_id = $3) LIMIT 1`,
        [key, HEAD_OFFICE_BRANCH, scope],
      )
      if (clash.rows[0]) throw new HttpError(409, 'Category key is already in use')
      await app.db.query(
        `INSERT INTO product_categories
           (uid, branch_id, key, name, description, sort_order, is_archived, origin_branch_uid, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, FALSE, $7, now(), now())`,
        [uid, scope, key, name, description, sortOrder, branchId ?? ''],
      )
      const saved = await readCategoryByUid(app, uid)
      if (!saved) throw new HttpError(500, 'Category was not saved')
      await emitCategory(app.db, branchId, saved)
      await auditAdmin(app.db, request.admin ?? null, 'menu.category.created', 'category', uid, null, categoryPayload(saved))
      return reply.code(201).send({ ok: true, category: categoryPayload(saved) })
    } catch (error) {
      return sendError(reply, error, 'Unable to create category')
    }
  })

  app.put<{ Params: { uid: string } }>('/v1/admin/menu/categories/:uid', async (request, reply) => {
    try {
      const before = await readCategoryByUid(app, request.params.uid)
      if (!before) throw new HttpError(404, 'Category not found')
      const branchId = before.origin_branch_uid || null
      const body = bodyObject(request)
      const key = body.key === undefined ? before.key : text(body.key, 'Category key', 60).toLowerCase().replace(/[^a-z0-9_-]+/g, '-')
      const name = body.name === undefined ? before.name : text(body.name, 'Category name', 120)
      const description =
        body.description === undefined ? before.description : optionalText(body.description, 'Description', 500)
      const sortOrder = body.sortOrder === undefined ? before.sort_order : integer(body.sortOrder, 'Sort order', 0)
      await app.db.query(
        `UPDATE product_categories
            SET key = $1, name = $2, description = $3, sort_order = $4, updated_at = now()
          WHERE uid = $5`,
        [key, name, description, sortOrder, before.uid],
      )
      const saved = await readCategoryByUid(app, before.uid)
      if (!saved) throw new HttpError(404, 'Category not found')
      await emitCategory(app.db, branchId, saved)
      await auditAdmin(app.db, request.admin ?? null, 'menu.category.updated', 'category', saved.uid, categoryPayload(before), categoryPayload(saved))
      return reply.send({ ok: true, category: categoryPayload(saved) })
    } catch (error) {
      return sendError(reply, error, 'Unable to update category')
    }
  })

  app.post<{ Params: { uid: string } }>('/v1/admin/menu/categories/:uid/archive', async (request, reply) => {
    try {
      const before = await readCategoryByUid(app, request.params.uid)
      if (!before) throw new HttpError(404, 'Category not found')
      const archived = bool(bodyObject(request).archived, 'Archived')
      await app.db.query('UPDATE product_categories SET is_archived = $1, updated_at = now() WHERE uid = $2', [
        archived,
        before.uid,
      ])
      const saved = await readCategoryByUid(app, before.uid)
      if (!saved) throw new HttpError(404, 'Category not found')
      await emitCategory(app.db, before.origin_branch_uid || null, saved)
      await auditAdmin(app.db, request.admin ?? null, archived ? 'menu.category.archived' : 'menu.category.restored', 'category', saved.uid, { is_archived: before.is_archived }, { is_archived: archived })
      return reply.send({ ok: true, category: categoryPayload(saved) })
    } catch (error) {
      return sendError(reply, error, 'Unable to archive category')
    }
  })

  app.get<{ Querystring: { branchId?: string } }>('/v1/admin/menu/products', async (request, reply) => {
    const branchId = request.query.branchId?.trim() || null
    const result = await app.db.query<ProductRow & { category_name?: string | null }>(
      `SELECT p.*, c.name AS category_name
         FROM products p
         LEFT JOIN product_categories c ON c.uid = p.product_category_uid
        WHERE p.branch_id = $1 OR ($2::text IS NOT NULL AND p.branch_id = $2)
        ORDER BY p.sort_order ASC, p.name ASC`,
      [HEAD_OFFICE_BRANCH, branchId],
    )
    return reply.send({
      ok: true,
      products: result.rows.map((row) => ({
        ...productPayload(row),
        categoryName: row.category_name ?? null,
        branchId: row.origin_branch_uid || null,
        origin: row.origin_branch_uid ? 'branch' : 'head_office',
      })),
    })
  })

  app.post('/v1/admin/menu/products', async (request, reply) => {
    try {
      const body = bodyObject(request)
      const branchId = optionalText(body.branchId, 'Branch id', 80)
      if (branchId && !(await branchExists(app, branchId))) throw new HttpError(404, 'Branch not found')
      const name = text(body.name, 'Item name', 120)
      const sku = text(body.sku, 'Item code', 40)
      const description = optionalText(body.description, 'Description', 500)
      const categoryUid = await resolveCategoryUid(app, body, branchId)
      const priceCents = integer(body.priceCents, 'Price', -1)
      if (priceCents < 0) throw new HttpError(400, 'Price must be zero or more')
      const costPriceCents = integer(body.costPriceCents, 'Cost price', 0)
      if (costPriceCents < 0) throw new HttpError(400, 'Cost price must be zero or more')
      const imageRef = optionalText(body.imageRef, 'Image', 4_000_000)
      const badge = optionalText(body.badge, 'Badge', 40)
      const tags = stringList(body.tags, 'Tags')
      const modifiers = stringList(body.modifiers, 'Modifiers')
      const isAvailable = body.isAvailable === undefined ? true : bool(body.isAvailable, 'Available')
      const stockTracked = body.stockTracked === undefined ? false : bool(body.stockTracked, 'Stock tracked')
      const stockQty = Number(body.stockQty ?? 0)
      if (!Number.isFinite(stockQty)) throw new HttpError(400, 'Stock quantity is invalid')
      const sortOrder = integer(body.sortOrder, 'Sort order', 0)
      const uid = randomBytes(16).toString('hex')
      const scope = branchId ?? HEAD_OFFICE_BRANCH
      const duplicateSku = await app.db.query(
        'SELECT 1 FROM products WHERE sku = $1 AND branch_id = $2 LIMIT 1',
        [sku, scope],
      )
      if (duplicateSku.rows[0]) throw new HttpError(409, 'Item code is already in use')
      await app.db.query(
        `INSERT INTO products
           (uid, branch_id, product_category_uid, sku, name, description, price_cents, cost_price_cents,
            image_ref, badge, tags_json, modifiers_json, is_available, stock_tracked, stock_qty,
            is_archived, sort_order, origin_branch_uid, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13, $14, $15,
                 FALSE, $16, $17, now(), now())`,
        [
          uid,
          scope,
          categoryUid,
          sku,
          name,
          description,
          priceCents,
          costPriceCents,
          imageRef,
          badge,
          JSON.stringify(tags),
          JSON.stringify(modifiers),
          isAvailable,
          stockTracked,
          stockQty,
          sortOrder,
          branchId ?? '',
        ],
      )
      const saved = await readProductByUid(app, uid)
      if (!saved) throw new HttpError(500, 'Item was not saved')
      await emitProduct(app.db, branchId, saved)
      await auditAdmin(app.db, request.admin ?? null, 'menu.product.created', 'product', uid, null, productPayload(saved))
      return reply.code(201).send({ ok: true, product: productPayload(saved) })
    } catch (error) {
      return sendError(reply, error, 'Unable to create menu item')
    }
  })

  app.put<{ Params: { uid: string } }>('/v1/admin/menu/products/:uid', async (request, reply) => {
    try {
      const before = await readProductByUid(app, request.params.uid)
      if (!before) throw new HttpError(404, 'Menu item not found')
      const branchId = before.origin_branch_uid || null
      const body = bodyObject(request)
      const name = body.name === undefined ? before.name : text(body.name, 'Item name', 120)
      const sku = body.sku === undefined ? before.sku : text(body.sku, 'Item code', 40)
      const description =
        body.description === undefined ? before.description : optionalText(body.description, 'Description', 500)
      const categoryUid =
        body.categoryUid !== undefined || body.categoryKey !== undefined
          ? await resolveCategoryUid(app, body, branchId)
          : before.product_category_uid
      const priceCents = body.priceCents === undefined ? Number(before.price_cents) : integer(body.priceCents, 'Price', -1)
      if (priceCents < 0) throw new HttpError(400, 'Price must be zero or more')
      const costPriceCents =
        body.costPriceCents === undefined
          ? Number(before.cost_price_cents)
          : integer(body.costPriceCents, 'Cost price', 0)
      const imageRef = body.imageRef === undefined ? before.image_ref : optionalText(body.imageRef, 'Image', 4_000_000)
      const badge = body.badge === undefined ? before.badge : optionalText(body.badge, 'Badge', 40)
      const tags = body.tags === undefined ? before.tags_json : stringList(body.tags, 'Tags')
      const modifiers = body.modifiers === undefined ? before.modifiers_json : stringList(body.modifiers, 'Modifiers')
      const isAvailable = body.isAvailable === undefined ? before.is_available : bool(body.isAvailable, 'Available')
      const stockTracked = body.stockTracked === undefined ? before.stock_tracked : bool(body.stockTracked, 'Stock tracked')
      const stockQty = body.stockQty === undefined ? before.stock_qty : Number(body.stockQty)
      if (!Number.isFinite(stockQty)) throw new HttpError(400, 'Stock quantity is invalid')
      const sortOrder = body.sortOrder === undefined ? before.sort_order : integer(body.sortOrder, 'Sort order', 0)
      const scope = branchId ?? HEAD_OFFICE_BRANCH
      if (sku !== before.sku) {
        const duplicateSku = await app.db.query(
          'SELECT 1 FROM products WHERE sku = $1 AND branch_id = $2 AND uid <> $3 LIMIT 1',
          [sku, scope, before.uid],
        )
        if (duplicateSku.rows[0]) throw new HttpError(409, 'Item code is already in use')
      }
      await app.db.query(
        `UPDATE products
            SET product_category_uid = $1, sku = $2, name = $3, description = $4, price_cents = $5,
                cost_price_cents = $6, image_ref = $7, badge = $8, tags_json = $9::jsonb,
                modifiers_json = $10::jsonb, is_available = $11, stock_tracked = $12, stock_qty = $13,
                sort_order = $14, updated_at = now()
          WHERE uid = $15`,
        [
          categoryUid,
          sku,
          name,
          description,
          priceCents,
          costPriceCents,
          imageRef,
          badge,
          JSON.stringify(tags),
          JSON.stringify(modifiers),
          isAvailable,
          stockTracked,
          stockQty,
          sortOrder,
          before.uid,
        ],
      )
      const saved = await readProductByUid(app, before.uid)
      if (!saved) throw new HttpError(404, 'Menu item not found')
      await emitProduct(app.db, branchId, saved)
      await auditAdmin(app.db, request.admin ?? null, 'menu.product.updated', 'product', saved.uid, productPayload(before), productPayload(saved))
      return reply.send({ ok: true, product: productPayload(saved) })
    } catch (error) {
      return sendError(reply, error, 'Unable to update menu item')
    }
  })

  app.post<{ Params: { uid: string } }>('/v1/admin/menu/products/:uid/archive', async (request, reply) => {
    try {
      const before = await readProductByUid(app, request.params.uid)
      if (!before) throw new HttpError(404, 'Menu item not found')
      const archived = bool(bodyObject(request).archived, 'Archived')
      await app.db.query('UPDATE products SET is_archived = $1, updated_at = now() WHERE uid = $2', [
        archived,
        before.uid,
      ])
      const saved = await readProductByUid(app, before.uid)
      if (!saved) throw new HttpError(404, 'Menu item not found')
      await emitProduct(app.db, before.origin_branch_uid || null, saved)
      await auditAdmin(app.db, request.admin ?? null, archived ? 'menu.product.archived' : 'menu.product.restored', 'product', saved.uid, { is_archived: before.is_archived }, { is_archived: archived })
      return reply.send({ ok: true, product: productPayload(saved) })
    } catch (error) {
      return sendError(reply, error, 'Unable to archive menu item')
    }
  })

  // -------------------------------------------------------------------------
  // Tax, service charge and rounding
  // -------------------------------------------------------------------------

  app.get('/v1/admin/settings', async (_request, reply) => {
    const result = await app.db.query<{ key: string; value_json: unknown }>(
      'SELECT key, value_json FROM head_office_settings',
    )
    const settings: Record<string, unknown> = {}
    for (const row of result.rows) settings[row.key] = row.value_json
    return reply.send({ ok: true, settings })
  })

  app.put('/v1/admin/settings', async (request, reply) => {
    const client = await app.db.connect()
    try {
      const body = bodyObject(request)
      const input =
        body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings)
          ? (body.settings as Record<string, unknown>)
          : body
      const entries = Object.entries(input).filter(([key]) => SETTING_KEYS.has(key))
      if (entries.length === 0) throw new HttpError(400, 'No billing settings supplied')
      const validated: Record<string, unknown> = {}
      for (const [key, value] of entries) validated[key] = validateSettingValue(key, value)

      const beforeRows = await client.query<{ key: string; value_json: unknown }>(
        'SELECT key, value_json FROM head_office_settings',
      )
      const before: Record<string, unknown> = {}
      for (const row of beforeRows.rows) before[row.key] = row.value_json

      await client.query('BEGIN')
      await client.query(
        `INSERT INTO head_office_settings (key, value_json, updated_at)
         SELECT k, v::jsonb, now()
           FROM unnest($1::text[], $2::text[]) AS t(k, v)
         ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = now()`,
        [Object.keys(validated), Object.values(validated).map((value) => JSON.stringify(value))],
      )
      await emitSettingsSnapshot(client as never)
      await auditAdmin(client as never, request.admin ?? null, 'settings.updated', 'settings', null, before, validated)
      await client.query('COMMIT')
      const after = await app.db.query<{ key: string; value_json: unknown }>(
        'SELECT key, value_json FROM head_office_settings',
      )
      const settings: Record<string, unknown> = {}
      for (const row of after.rows) settings[row.key] = row.value_json
      return reply.send({ ok: true, settings })
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined)
      return sendError(reply, error, 'Unable to save settings')
    } finally {
      client.release()
    }
  })

  // -------------------------------------------------------------------------
  // Policies (permission grid)
  // -------------------------------------------------------------------------

  app.get('/v1/admin/policies', async (_request, reply) => {
    const defaultsRows = await app.db.query<{ key: string; enabled: boolean }>('SELECT key, enabled FROM policy_defaults')
    const branches = await app.db.query<{ id: string; code: string; name: string }>(
      'SELECT id, code, name FROM branches ORDER BY code ASC',
    )
    const overrides = await app.db.query<{ branch_id: string; key: string; enabled: boolean }>(
      'SELECT branch_id, key, enabled FROM branch_policies',
    )
    const overrideMap = parsePolicyOverrides(overrides.rows)
    const defaults: Record<string, boolean> = {}
    for (const def of POLICY_DEFINITIONS) defaults[def.key] = def.defaultEnabled
    for (const row of defaultsRows.rows) defaults[row.key] = row.enabled === true
    const branchViews = branches.rows.map((branch) => {
      const branchOverrides = overrideMap.get(branch.id) ?? {}
      const effective: Record<string, boolean> = {}
      for (const key of POLICY_KEYS) {
        effective[key] = branchOverrides[key] ?? defaults[key] ?? false
      }
      return { ...branch, overrides: branchOverrides, policies: effective }
    })
    return reply.send({
      ok: true,
      definitions: POLICY_DEFINITIONS,
      defaults,
      branches: branchViews,
    })
  })

  app.put<{ Params: { key: string } }>('/v1/admin/policy-defaults/:key', async (request, reply) => {
    try {
      const key = request.params.key
      if (!isPolicyKey(key)) throw new HttpError(400, 'Unknown policy key')
      const enabled = bool(bodyObject(request).enabled, 'Enabled')
      const before = await app.db.query<{ enabled: boolean }>(
        'SELECT enabled FROM policy_defaults WHERE key = $1',
        [key],
      )
      await app.db.query(
        `INSERT INTO policy_defaults (key, enabled) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET enabled = EXCLUDED.enabled`,
        [key, enabled],
      )
      await emitPoliciesForAllBranches(app.db)
      await auditAdmin(app.db, request.admin ?? null, 'policy.default_updated', 'policy', key, { enabled: before.rows[0]?.enabled ?? null }, { enabled })
      return reply.send({ ok: true, key, enabled })
    } catch (error) {
      return sendError(reply, error, 'Unable to update policy default')
    }
  })

  app.put<{ Params: { branchId: string; key: string } }>(
    '/v1/admin/policies/:branchId/:key',
    async (request, reply) => {
      try {
        const { branchId, key } = request.params
        if (!isPolicyKey(key)) throw new HttpError(400, 'Unknown policy key')
        if (!(await branchExists(app, branchId))) throw new HttpError(404, 'Branch not found')
        const body = bodyObject(request)
        const enabled = body.enabled
        if (enabled !== null && typeof enabled !== 'boolean') {
          throw new HttpError(400, 'Enabled must be true, false or null to use the default')
        }
        const before = await app.db.query(
          'SELECT enabled FROM branch_policies WHERE branch_id = $1 AND key = $2',
          [branchId, key],
        )
        if (enabled === null) {
          await app.db.query('DELETE FROM branch_policies WHERE branch_id = $1 AND key = $2', [branchId, key])
        } else {
          await app.db.query(
            `INSERT INTO branch_policies (branch_id, key, enabled) VALUES ($1, $2, $3)
             ON CONFLICT (branch_id, key) DO UPDATE SET enabled = EXCLUDED.enabled`,
            [branchId, key, enabled],
          )
        }
        const effective = await emitPoliciesForBranch(app.db, branchId)
        await auditAdmin(
          app.db,
          request.admin ?? null,
          enabled === null ? 'policy.override_cleared' : 'policy.override_set',
          'policy',
          `${branchId}:${key}`,
          { enabled: before.rows[0]?.enabled ?? null },
          { override: enabled, effective },
        )
        return reply.send({ ok: true, branchId, key, override: enabled, effective })
      } catch (error) {
        return sendError(reply, error, 'Unable to update branch policy')
      }
    },
  )

  app.get<{ Querystring: { branchId?: string } }>('/v1/admin/features', async (request, reply) => {
    const branchId = request.query.branchId?.trim() || ''
    const result = branchId
      ? await app.db.query('SELECT key, enabled FROM branch_features WHERE branch_id = $1 ORDER BY key', [branchId])
      : await app.db.query('SELECT branch_id, key, enabled FROM branch_features ORDER BY branch_id, key')
    return reply.send({ ok: true, features: result.rows })
  })

  app.put<{ Params: { branchId: string } }>('/v1/admin/features/:branchId', async (request, reply) => {
    try {
      const branchId = request.params.branchId
      if (!(await branchExists(app, branchId))) throw new HttpError(404, 'Branch not found')
      const body = bodyObject(request)
      const key = text(body.key, 'Feature key', 80)
      if (!/^[a-z0-9_.-]+$/i.test(key)) throw new HttpError(400, 'Feature key is invalid')
      const enabled = bool(body.enabled, 'Enabled')
      await app.db.query(
        `INSERT INTO branch_features (branch_id, key, enabled) VALUES ($1, $2, $3)
         ON CONFLICT (branch_id, key) DO UPDATE SET enabled = EXCLUDED.enabled`,
        [branchId, key, enabled],
      )
      await emitFeaturesForBranch(app.db, branchId)
      await auditAdmin(app.db, request.admin ?? null, 'feature.updated', 'feature', `${branchId}:${key}`, null, { enabled })
      return reply.send({ ok: true, branchId, key, enabled })
    } catch (error) {
      return sendError(reply, error, 'Unable to update feature')
    }
  })

  // -------------------------------------------------------------------------
  // Branch manager staff accounts
  // -------------------------------------------------------------------------

  app.get<{ Querystring: { branchId?: string } }>('/v1/admin/staff', async (request, reply) => {
    const branchId = request.query.branchId?.trim() || null
    const result = await app.db.query<UserRow>(
      `SELECT * FROM users
        WHERE origin = 'head_office'
          AND ($1::text IS NULL OR branch_id = $1)
        ORDER BY created_at DESC`,
      [branchId],
    )
    return reply.send({ ok: true, staff: result.rows.map((row) => publicAdminUser(row as unknown as Record<string, unknown>)) })
  })

  app.post('/v1/admin/staff', async (request, reply) => {
    try {
      const body = bodyObject(request)
      const branchId = text(body.branchId, 'Branch', 80)
      if (!(await branchExists(app, branchId))) throw new HttpError(404, 'Branch not found')
      const username = text(body.username, 'Username', 40)
      if (username.length < 3) throw new HttpError(400, 'Username must be at least 3 characters')
      const fullName = text(body.fullName, 'Full name', 120)
      const password = text(body.password, 'Password', 200)
      if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters')
      const roleKeys = stringList(body.roleKeys, 'Roles')
      const roles = roleKeys.length > 0 ? roleKeys : ['branch_manager']
      if (roles.includes('owner') || roles.includes('system_admin')) {
        throw new HttpError(403, 'Owner and system administrator accounts cannot be created here')
      }
      const clash = await app.db.query(
        'SELECT 1 FROM users WHERE branch_id = $1 AND lower(username) = lower($2) LIMIT 1',
        [branchId, username],
      )
      if (clash.rows[0]) throw new HttpError(409, 'Username is already in use at this branch')
      const { hash, salt } = hashPassword(password)
      const uid = randomBytes(16).toString('hex')
      await app.db.query(
        `INSERT INTO users
           (uid, branch_id, username, full_name, password_hash, password_salt, is_active,
            origin, origin_branch_uid, role_keys_json, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, TRUE, 'head_office', '', $7::jsonb, now(), now())`,
        [uid, branchId, username, fullName, hash, salt, JSON.stringify(roles)],
      )
      const saved = await readUserByUid(app, uid)
      if (!saved) throw new HttpError(500, 'Staff account was not saved')
      await emitUser(app.db, branchId, saved)
      const view = publicAdminUser(saved as unknown as Record<string, unknown>)
      await auditAdmin(app.db, request.admin ?? null, 'staff.created', 'staff', uid, null, view)
      return reply.code(201).send({ ok: true, staff: view })
    } catch (error) {
      return sendError(reply, error, 'Unable to create staff account')
    }
  })

  app.put<{ Params: { uid: string } }>('/v1/admin/staff/:uid', async (request, reply) => {
    try {
      const before = await readUserByUid(app, request.params.uid)
      if (!before || before.origin !== 'head_office') throw new HttpError(404, 'Staff account not found')
      const body = bodyObject(request)
      const fullName = body.fullName === undefined ? before.full_name : text(body.fullName, 'Full name', 120)
      const isActive = body.isActive === undefined ? before.is_active === true : bool(body.isActive, 'Active')
      let passwordHash = before.password_hash
      let passwordSalt = before.password_salt
      if (body.password !== undefined && body.password !== null && body.password !== '') {
        const password = text(body.password, 'Password', 200)
        if (password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters')
        const hashed = hashPassword(password)
        passwordHash = hashed.hash
        passwordSalt = hashed.salt
      }
      await app.db.query(
        `UPDATE users
            SET full_name = $1, is_active = $2, password_hash = $3, password_salt = $4, updated_at = now()
          WHERE uid = $5`,
        [fullName, isActive, passwordHash, passwordSalt, before.uid],
      )
      const saved = await readUserByUid(app, before.uid)
      if (!saved) throw new HttpError(404, 'Staff account not found')
      await emitUser(app.db, before.branch_id, saved)
      const beforeView = publicAdminUser(before as unknown as Record<string, unknown>)
      const view = publicAdminUser(saved as unknown as Record<string, unknown>)
      await auditAdmin(app.db, request.admin ?? null, 'staff.updated', 'staff', before.uid, beforeView, view)
      return reply.send({ ok: true, staff: view })
    } catch (error) {
      return sendError(reply, error, 'Unable to update staff account')
    }
  })

  // -------------------------------------------------------------------------
  // Reports
  // -------------------------------------------------------------------------

  app.get<{ Querystring: { from?: string; to?: string; branchId?: string } }>(
    '/v1/admin/reports/sales-by-day',
    async (request, reply) => {
      const { from, to, branchId } = request.query
      const result = await app.db.query(
        `SELECT to_char((s.created_at AT TIME ZONE 'Asia/Colombo')::date, 'YYYY-MM-DD') AS day,
                COUNT(*)::int AS sales,
                COALESCE(SUM(s.total_cents), 0)::bigint AS total_cents
           FROM pos_sales s
          WHERE ($1::timestamptz IS NULL OR s.created_at >= $1::timestamptz)
            AND ($2::timestamptz IS NULL OR s.created_at < $2::timestamptz)
            AND ($3::text IS NULL OR s.branch_id = $3)
          GROUP BY 1
          ORDER BY 1 ASC`,
        [from ?? null, to ?? null, branchId ?? null],
      )
      return reply.send({ ok: true, rows: result.rows })
    },
  )

  app.get<{ Querystring: { from?: string; to?: string } }>(
    '/v1/admin/reports/sales-by-branch',
    async (request, reply) => {
      const { from, to } = request.query
      const result = await app.db.query(
        `SELECT s.branch_id, COALESCE(b.code, s.branch_id) AS branch_code, COALESCE(b.name, s.branch_id) AS branch_name,
                COUNT(*)::int AS sales,
                COALESCE(SUM(s.total_cents), 0)::bigint AS total_cents
           FROM pos_sales s
           LEFT JOIN branches b ON b.id = s.branch_id
          WHERE ($1::timestamptz IS NULL OR s.created_at >= $1::timestamptz)
            AND ($2::timestamptz IS NULL OR s.created_at < $2::timestamptz)
          GROUP BY s.branch_id, b.code, b.name
          ORDER BY total_cents DESC`,
        [from ?? null, to ?? null],
      )
      return reply.send({ ok: true, rows: result.rows })
    },
  )

  app.get<{ Querystring: { from?: string; to?: string; branchId?: string } }>(
    '/v1/admin/reports/sales-by-item',
    async (request, reply) => {
      const { from, to, branchId } = request.query
      const result = await app.db.query(
        `SELECT COALESCE(l.product_uid, '') AS product_uid,
                l.name,
                COALESCE(SUM(l.quantity), 0)::bigint AS quantity,
                COALESCE(SUM(l.line_total_cents), 0)::bigint AS total_cents
           FROM pos_sale_lines l
           JOIN pos_sales s ON s.uid = l.sale_uid
          WHERE ($1::timestamptz IS NULL OR s.created_at >= $1::timestamptz)
            AND ($2::timestamptz IS NULL OR s.created_at < $2::timestamptz)
            AND ($3::text IS NULL OR s.branch_id = $3)
          GROUP BY l.product_uid, l.name
          ORDER BY total_cents DESC
          LIMIT 200`,
        [from ?? null, to ?? null, branchId ?? null],
      )
      return reply.send({ ok: true, rows: result.rows })
    },
  )

  app.get<{ Querystring: { from?: string; to?: string; branchId?: string } }>(
    '/v1/admin/reports/sales-by-payment-type',
    async (request, reply) => {
      const { from, to, branchId } = request.query
      const result = await app.db.query(
        `SELECT COALESCE(s.payment_method, 'unknown') AS payment_method,
                COUNT(*)::int AS sales,
                COALESCE(SUM(s.total_cents), 0)::bigint AS total_cents
           FROM pos_sales s
          WHERE ($1::timestamptz IS NULL OR s.created_at >= $1::timestamptz)
            AND ($2::timestamptz IS NULL OR s.created_at < $2::timestamptz)
            AND ($3::text IS NULL OR s.branch_id = $3)
          GROUP BY s.payment_method
          ORDER BY total_cents DESC`,
        [from ?? null, to ?? null, branchId ?? null],
      )
      return reply.send({ ok: true, rows: result.rows })
    },
  )

  app.get('/v1/admin/reports/duplicate-receipts', async (_request, reply) => {
    const result = await app.db.query(
      `SELECT receipt_no, COUNT(*)::int AS copies,
              array_agg(branch_id ORDER BY branch_id) AS branch_ids,
              MIN(created_at) AS first_seen_at,
              MAX(created_at) AS last_seen_at
         FROM pos_sales
        WHERE receipt_no IS NOT NULL
        GROUP BY receipt_no
       HAVING COUNT(*) > 1
        ORDER BY copies DESC, receipt_no ASC
        LIMIT 200`,
    )
    return reply.send({ ok: true, rows: result.rows })
  })

  app.get<{ Querystring: { branchId?: string } }>('/v1/admin/reports/summary', async (request, reply) => {
    const branchId = request.query.branchId?.trim() || null
    const result = await app.db.query(
      `SELECT COUNT(*)::int AS sales, COALESCE(SUM(total_cents), 0)::bigint AS total_cents
         FROM pos_sales
        WHERE ($1::text IS NULL OR branch_id = $1)`,
      [branchId],
    )
    return reply.send({ ok: true, summary: result.rows[0] ?? { sales: 0, total_cents: 0 } })
  })

  app.get('/v1/admin/audit', async (_request, reply) => {
    const result = await app.db.query(
      `SELECT id, actor_username, action, entity, entity_id, created_at
         FROM admin_audit_logs
        ORDER BY id DESC
        LIMIT 200`,
    )
    return reply.send({ ok: true, entries: result.rows })
  })
}

export function registerAdminRoutes(app: FastifyInstance): void {
  app.post('/v1/admin/auth/login', async (request, reply) => {
    try {
      const body = bodyObject(request)
      const username = text(body.username, 'Username', 80)
      const password = typeof body.password === 'string' ? body.password : ''
      if (!password) throw new HttpError(400, 'Password is required')

      const normalizedUsername = username.toLowerCase()
      if (await isLoginLocked(app.db, normalizedUsername)) {
        return reply.code(429).send({ ok: false, error: 'Too many sign-in attempts. Try again later.' })
      }
      const found = await app.db.query<{
        id: string
        username: string
        full_name: string
        password_hash: string
        password_salt: string
        role: string
        is_active: boolean
      }>(
        `SELECT id, username, full_name, password_hash, password_salt, role, is_active
           FROM admin_users WHERE lower(username) = lower($1) LIMIT 1`,
        [username],
      )
      const user = found.rows[0]
      if (!user || user.is_active !== true || !verifyPassword(password, user.password_salt, user.password_hash)) {
        await recordLoginFailure(app.db, normalizedUsername)
        return reply.code(401).send({ ok: false, error: 'Invalid username or password' })
      }
      await clearLoginFailures(app.db, normalizedUsername)
      const session = await createAdminSession(app.db, user.id)
      await auditAdmin(app.db, { userId: user.id, username: user.username }, 'auth.signed_in', 'admin_user', user.id)
      reply.header('set-cookie', sessionCookie(session.token))
      return reply.send({
        ok: true,
        user: { id: user.id, username: user.username, fullName: user.full_name, role: user.role },
      })
    } catch (error) {
      return sendError(reply, error, 'Unable to sign in')
    }
  })

  app.post('/v1/admin/auth/logout', async (request, reply) => {
    const admin = await requireAdmin(app.db, request)
    if (admin) await revokeAdminSession(app.db, admin.tokenHash)
    reply.header('set-cookie', clearSessionCookie())
    return reply.send({ ok: true })
  })

  app.register(async (protectedApp) => {
    registerProtectedRoutes(protectedApp)
  })
}
