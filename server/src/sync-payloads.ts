import { addSyncChange, type PolicyAwareDb } from './policies.js'

export const HEAD_OFFICE_BRANCH = '__head_office__'

export interface CategoryRow {
  uid: string
  key: string
  name: string
  description: string | null
  sort_order: number
  is_archived: boolean
  origin_branch_uid: string
}

export interface ProductRow {
  uid: string
  product_category_uid: string | null
  sku: string
  name: string
  description: string | null
  price_cents: string | number
  cost_price_cents: string | number
  image_ref: string | null
  badge: string | null
  tags_json: unknown
  modifiers_json: unknown
  is_available: boolean
  stock_tracked: boolean
  stock_qty: number
  is_archived: boolean
  sort_order: number
  origin_branch_uid: string
}

export interface UserRow {
  uid: string
  branch_id: string
  username: string
  full_name: string
  password_hash: string
  password_salt: string
  is_active: boolean
  origin: string
  origin_branch_uid: string
  role_keys_json: unknown
}

export interface BranchProductStateRow {
  uid: string
  product_uid: string
  is_sold_out: boolean
  price_override_cents: string | number | null
}

export function categoryPayload(row: CategoryRow): Record<string, unknown> {
  return {
    uid: row.uid,
    key: row.key,
    name: row.name,
    description: row.description,
    sort_order: row.sort_order,
    is_archived: row.is_archived === true,
    origin_branch_uid: row.origin_branch_uid ?? '',
  }
}

export function productPayload(row: ProductRow): Record<string, unknown> {
  return {
    uid: row.uid,
    product_category_uid: row.product_category_uid,
    sku: row.sku,
    name: row.name,
    description: row.description,
    price_cents: Number(row.price_cents ?? 0),
    cost_price_cents: Number(row.cost_price_cents ?? 0),
    image_ref: row.image_ref,
    badge: row.badge,
    tags_json: row.tags_json ?? [],
    modifiers_json: row.modifiers_json ?? [],
    is_available: row.is_available === true,
    stock_tracked: row.stock_tracked === true,
    stock_qty: Number(row.stock_qty ?? 0),
    is_archived: row.is_archived === true,
    sort_order: row.sort_order ?? 0,
    origin_branch_uid: row.origin_branch_uid ?? '',
  }
}

export function userPayload(row: UserRow): Record<string, unknown> {
  return {
    uid: row.uid,
    username: row.username,
    full_name: row.full_name,
    password_hash: row.password_hash,
    password_salt: row.password_salt,
    is_active: row.is_active === true,
    origin: row.origin,
    origin_branch_uid: row.origin_branch_uid ?? '',
    role_keys_json: row.role_keys_json ?? [],
  }
}

export function branchStatePayload(row: BranchProductStateRow): Record<string, unknown> {
  return {
    uid: row.uid,
    product_uid: row.product_uid,
    is_sold_out: row.is_sold_out === true,
    price_override_cents:
      row.price_override_cents === null || row.price_override_cents === undefined
        ? null
        : Number(row.price_override_cents),
  }
}

export async function emitCategory(db: PolicyAwareDb, branchScope: string | null, row: CategoryRow): Promise<void> {
  await addSyncChange(db, branchScope, 'category', row.uid, categoryPayload(row))
}

export async function emitProduct(db: PolicyAwareDb, branchScope: string | null, row: ProductRow): Promise<void> {
  await addSyncChange(db, branchScope, 'product', row.uid, productPayload(row))
}

export async function emitUser(db: PolicyAwareDb, branchId: string, row: UserRow): Promise<void> {
  await addSyncChange(db, branchId, 'user', row.uid, userPayload(row))
}

export async function emitBranchState(db: PolicyAwareDb, branchId: string, row: BranchProductStateRow): Promise<void> {
  await addSyncChange(db, branchId, 'branch_product_state', row.uid, branchStatePayload(row))
}
