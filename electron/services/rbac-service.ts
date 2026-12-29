import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { assertPolicy } from './policy-service'

export const ROLE_KEYS = [
  'owner',
  'branch_manager',
  'cashier',
  'captain',
  'waiter',
  'kitchen_staff',
  'bartender',
  'storekeeper',
  'accountant',
  'delivery_rider',
  'system_admin',
] as const

export const PERMISSION_KEYS = [
  'app.access',
  'users.view',
  'users.manage',
  'roles.manage',
  'features.manage',
  'settings.view',
  'settings.manage',
  'audit.view',
  'backup.create',
  'backup.restore',
  'orders.create',
  'payments.take',
  'orders.cancelSent',
  'refunds.issue',
  'discount.apply',
  'kitchen.updateStatus',
  'menu.markSoldOut',
  'reports.viewAll',
  'reports.viewBranch',
  'reports.viewShift',
  'devices.manage',
  'operations.view',
] as const

export type RoleKey = (typeof ROLE_KEYS)[number]
export type PermissionKey = (typeof PERMISSION_KEYS)[number]

/** Roles that keep a global (all-branch) scope. */
export const GLOBAL_ROLE_KEYS = ['owner', 'system_admin'] as const
/** Roles a branch manager may grant to branch staff by default. */
export const MANAGER_ASSIGNABLE_ROLE_KEYS = ['cashier', 'waiter', 'kitchen_staff'] as const

export interface RoleRow {
  id: number
  key: string
  name: string
  description: string | null
  isSystem: boolean
  isActive: boolean
}

export interface RoleDetail extends RoleRow {
  permissionKeys: string[]
  userCount: number
}

export interface PermissionRow {
  id: number
  key: string
  description: string | null
}

export interface PermissionCatalogItem {
  key: string
  description: string
}

export interface PermissionGroup {
  key: string
  label: string
  permissions: PermissionCatalogItem[]
}

export interface PermissionContext {
  roles: string[]
  permissions: string[]
}

/** The signed-in identity passed to main-process services. */
export interface ActorContext extends PermissionContext {
  userId: number
  username?: string
  fullName?: string
  /** Branch ids assigned to the user. Empty for global roles. */
  branchIds?: number[]
}

export interface RoleInput {
  key?: unknown
  name: unknown
  description?: unknown
  permissionKeys?: unknown
  isActive?: unknown
}

/**
 * Grouped permission catalogue shown in the Role Management screen.
 * Each permission is meaningful for its module: modules that have no write
 * flow (for example suppliers or expenses) only expose the actions they use.
 */
export const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    permissions: [
      { key: 'dashboard.view', description: 'View the dashboard' },
      { key: 'dashboard.export', description: 'Export dashboard data' },
    ],
  },
  {
    key: 'branches',
    label: 'Branch Management',
    permissions: [
      { key: 'branches.view', description: 'View branches' },
      { key: 'branches.manage', description: 'Create, edit, activate and deactivate branches' },
    ],
  },
  {
    key: 'employees',
    label: 'Employee Management',
    permissions: [
      { key: 'users.view', description: 'View employees' },
      { key: 'users.manage', description: 'Create and update employees' },
      { key: 'staff.view', description: 'View staff directory, positions and availability' },
      { key: 'staff.manage', description: 'Manage staff directory, positions and availability' },
    ],
  },
  {
    key: 'roles',
    label: 'Role Management',
    permissions: [
      { key: 'roles.view', description: 'View roles and permissions' },
      { key: 'roles.manage', description: 'Create and edit roles and permissions' },
    ],
  },
  {
    key: 'menu',
    label: 'Menu Management',
    permissions: [
      { key: 'menu.view', description: 'View the menu' },
      { key: 'menu.manage', description: 'Create, edit and archive menu items' },
      { key: 'menu.markSoldOut', description: 'Mark menu items sold out' },
    ],
  },
  {
    key: 'categories',
    label: 'Category Management',
    permissions: [
      { key: 'categories.view', description: 'View menu categories' },
      { key: 'categories.manage', description: 'Create, edit and archive menu categories' },
    ],
  },
  {
    key: 'tables',
    label: 'Table Management',
    permissions: [
      { key: 'tables.view', description: 'View tables and floor plan' },
      { key: 'tables.manage', description: 'Create, edit and manage tables and floor plan' },
      { key: 'tables.operate', description: 'Open orders, change table status and run table service' },
      { key: 'tables.assign_waiter', description: 'Assign or reassign a waiter to a table' },
      { key: 'tables.modify_others', description: 'Modify tables assigned to another waiter' },
      { key: 'reservations.manage', description: 'Create and manage table reservations' },
    ],
  },
  {
    key: 'orders',
    label: 'Order Management',
    permissions: [
      { key: 'orders.view', description: 'View orders' },
      { key: 'orders.create', description: 'Create customer orders' },
      { key: 'orders.cancelSent', description: 'Cancel or remove items already sent to the kitchen' },
      { key: 'customers.view', description: 'View customers' },
      { key: 'customers.manage', description: 'Create and edit customers' },
      { key: 'delivery_platforms.view', description: 'View delivery platform orders' },
      { key: 'delivery_platforms.manage', description: 'Manage delivery platform orders' },
    ],
  },
  {
    key: 'kitchen',
    label: 'Kitchen Management',
    permissions: [
      { key: 'kitchen.view', description: 'View kitchen tickets' },
      { key: 'kitchen.updateStatus', description: 'Change food preparation status' },
    ],
  },
  {
    key: 'billing',
    label: 'Billing Management',
    permissions: [
      { key: 'pos.access', description: 'Use POS billing' },
      { key: 'billing.print', description: 'Print bills and receipts' },
      { key: 'billing.reopen', description: 'Reopen a completed order' },
    ],
  },
  {
    key: 'payments',
    label: 'Payment Management',
    permissions: [
      { key: 'payments.take', description: 'Take payments for orders' },
    ],
  },
  {
    key: 'refunds',
    label: 'Refund Management',
    permissions: [
      { key: 'refunds.issue', description: 'Request or issue refunds' },
      { key: 'refunds.approve', description: 'Approve refunds' },
    ],
  },
  {
    key: 'discounts',
    label: 'Discount Management',
    permissions: [
      { key: 'discount.apply', description: 'Apply authorised discounts' },
      { key: 'discount.approve', description: 'Approve discounts above the cashier limit' },
    ],
  },
  {
    key: 'inventory',
    label: 'Inventory Management',
    permissions: [
      { key: 'inventory.view', description: 'View inventory' },
      { key: 'inventory.manage', description: 'Create, edit, remove and adjust inventory' },
      { key: 'inventory.override', description: 'Override stock shortages and manually restore deducted stock' },
    ],
  },
  {
    key: 'suppliers',
    label: 'Supplier Management',
    permissions: [
      { key: 'suppliers.view', description: 'View suppliers' },
      { key: 'suppliers.manage', description: 'Create and edit suppliers' },
    ],
  },
  {
    key: 'purchases',
    label: 'Purchase Management',
    permissions: [
      { key: 'purchases.view', description: 'View purchases' },
      { key: 'purchases.manage', description: 'Create and edit purchases' },
    ],
  },
  {
    key: 'expenses',
    label: 'Expense Management',
    permissions: [
      { key: 'expenses.view', description: 'View expenses' },
      { key: 'expenses.manage', description: 'Create and edit expenses' },
    ],
  },
  {
    key: 'attendance',
    label: 'Attendance Management',
    permissions: [
      { key: 'attendance.view', description: 'View attendance' },
      { key: 'attendance.manage', description: 'Record and edit attendance' },
    ],
  },
  {
    key: 'shifts',
    label: 'Shift Management',
    permissions: [
      { key: 'shifts.view', description: 'View cashier shifts' },
      { key: 'shifts.manage', description: 'Open and close cashier shifts' },
    ],
  },
  {
    key: 'reports',
    label: 'Reports & Analytics',
    permissions: [
      { key: 'reports.view', description: 'View reports and analytics' },
      { key: 'reports.viewAll', description: 'View reports for all branches' },
      { key: 'reports.viewBranch', description: 'View reports for the assigned branch' },
      { key: 'reports.viewShift', description: 'View reports for the own shift' },
      { key: 'reports.export', description: 'Export reports' },
      { key: 'operations.view', description: 'View the live operations board' },
      { key: 'cash.view', description: 'View cash management' },
    ],
  },
  {
    key: 'cash',
    label: 'Cash Management',
    permissions: [
      { key: 'cash.view', description: 'View cash management' },
      { key: 'cash.manage', description: 'Open/close shifts and record cash movements' },
    ],
  },
  {
    key: 'settings',
    label: 'System Settings',
    permissions: [
      { key: 'settings.view', description: 'View system settings' },
      { key: 'settings.manage', description: 'Change system settings' },
      { key: 'features.manage', description: 'Enable or disable optional features' },
      { key: 'devices.manage', description: 'Manage paired devices' },
      { key: 'backup.create', description: 'Create database backups' },
      { key: 'backup.restore', description: 'Restore database backups' },
    ],
  },
  {
    key: 'audit',
    label: 'Audit Logs',
    permissions: [
      { key: 'audit.view', description: 'View audit logs' },
      { key: 'audit.export', description: 'Export audit logs' },
    ],
  },
]

export const CATALOG_PERMISSION_KEYS: string[] = PERMISSION_GROUPS.flatMap((group) =>
  group.permissions.map((permission) => permission.key),
)

export function isGlobalActor(context: PermissionContext): boolean {
  return (GLOBAL_ROLE_KEYS as readonly string[]).some((role) => context.roles.includes(role))
}

export function listRoles(): RoleRow[] {
  return sqliteAdapter
    .query<{
      id: number
      key: string
      name: string
      description: string | null
      is_system: number
      is_active: number
    }>('SELECT id, key, name, description, is_system, is_active FROM roles ORDER BY id')
    .map((row) => ({
      id: row.id,
      key: row.key,
      name: row.name,
      description: row.description,
      isSystem: row.is_system === 1,
      isActive: row.is_active !== 0,
    }))
}

export function listPermissions(): PermissionRow[] {
  return sqliteAdapter.query<PermissionRow>(
    'SELECT id, key, description FROM permissions ORDER BY id',
  )
}

/** Permission catalogue with descriptions from the database when present. */
export function getPermissionCatalog(actor: ActorContext): PermissionGroup[] {
  requireAnyPermission(actor, ['roles.view', 'roles.manage', 'users.view', 'users.manage'])
  const stored = new Map(
    sqliteAdapter
      .query<{ key: string; description: string | null }>('SELECT key, description FROM permissions')
      .map((row) => [row.key, row.description]),
  )
  return PERMISSION_GROUPS.map((group) => ({
    ...group,
    permissions: group.permissions.map((permission) => ({
      key: permission.key,
      description: stored.get(permission.key) ?? permission.description,
    })),
  }))
}

function getRoleRowById(roleId: number) {
  return sqliteAdapter.queryOne<{
    id: number
    key: string
    name: string
    description: string | null
    is_system: number
    is_active: number
  }>('SELECT id, key, name, description, is_system, is_active FROM roles WHERE id = ?', [roleId])
}

function getRolePermissionKeys(roleId: number): string[] {
  return sqliteAdapter
    .query<{ key: string }>(
      `SELECT p.key FROM permissions p
         JOIN role_permissions rp ON rp.permission_id = p.id
        WHERE rp.role_id = ? ORDER BY p.key`,
      [roleId],
    )
    .map((row) => row.key)
}

function toRoleDetail(role: {
  id: number
  key: string
  name: string
  description: string | null
  is_system: number
  is_active: number
}): RoleDetail {
  const userCount = sqliteAdapter.queryOne<{ count: number }>(
    'SELECT COUNT(*) AS count FROM user_roles WHERE role_id = ?',
    [role.id],
  )!.count
  return {
    id: role.id,
    key: role.key,
    name: role.name,
    description: role.description,
    isSystem: role.is_system === 1,
    isActive: role.is_active !== 0,
    permissionKeys: getRolePermissionKeys(role.id),
    userCount,
  }
}

/** Roles with their permissions and assigned user counts. */
export function listRolesDetailed(actor: ActorContext): RoleDetail[] {
  requireAnyPermission(actor, ['roles.view', 'roles.manage'])
  return sqliteAdapter
    .query<{
      id: number
      key: string
      name: string
      description: string | null
      is_system: number
      is_active: number
    }>('SELECT id, key, name, description, is_system, is_active FROM roles ORDER BY is_system DESC, id')
    .map(toRoleDetail)
}

export function getRole(roleIdInput: unknown, actor: ActorContext): RoleDetail {
  requireAnyPermission(actor, ['roles.view', 'roles.manage'])
  const roleId = positiveInt(roleIdInput, 'Role id')
  const role = getRoleRowById(roleId)
  if (!role) throw new AppError('NOT_FOUND', 'Role was not found.')
  return toRoleDetail(role)
}

export function listUsersForRole(roleIdInput: unknown, actor: ActorContext) {
  requireAnyPermission(actor, ['roles.view', 'roles.manage', 'users.view'])
  const roleId = positiveInt(roleIdInput, 'Role id')
  const role = getRoleRowById(roleId)
  if (!role) throw new AppError('NOT_FOUND', 'Role was not found.')
  const rows = sqliteAdapter.query<{
    id: number
    username: string
    full_name: string
    is_active: number
    branch_id: number | null
  }>(
    `SELECT u.id, u.username, u.full_name, u.is_active, u.branch_id
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
      WHERE ur.role_id = ?
      ORDER BY u.full_name, u.id`,
    [roleId],
  )
  const accessible = getAccessibleBranchIds(actor)
  return rows
    .filter((row) => accessible === null || (row.branch_id !== null && accessible.includes(row.branch_id)))
    .map((row) => ({
      id: row.id,
      username: row.username,
      fullName: row.full_name,
      isActive: row.is_active === 1,
      branchId: row.branch_id,
    }))
}

/** Only owner-level actors may grant or change roles that can reach every branch. */
export function assertCanManageRoles(actor: ActorContext): void {
  requirePermission(actor, 'roles.manage')
  if (!isGlobalActor(actor)) {
    // A non-global actor may only manage roles with permissions they already hold.
    // Custom role mutations are checked per permission below.
    const blocked = actor.permissions.includes('settings.manage') && actor.permissions.includes('users.manage')
    if (!blocked) {
      throw new AppError('FORBIDDEN', 'Only an owner can create or change roles.')
    }
  }
}

function normalizePermissionKeys(keysInput: unknown): string[] {
  if (!Array.isArray(keysInput)) {
    throw new AppError('VALIDATION_ERROR', 'Permission list must be an array.')
  }
  const known = new Set(
    sqliteAdapter.query<{ key: string }>('SELECT key FROM permissions').map((row) => row.key),
  )
  const unique = new Set<string>()
  for (const value of keysInput) {
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new AppError('VALIDATION_ERROR', 'Permission keys must be text.')
    }
    const key = value.trim()
    if (!known.has(key)) {
      throw new AppError('VALIDATION_ERROR', `Unknown permission: ${key}`)
    }
    unique.add(key)
  }
  return [...unique].sort()
}

function assertCanGrantPermissions(actor: ActorContext, permissionKeys: string[]): void {
  if (isGlobalActor(actor)) return
  const own = new Set(actor.permissions)
  const extra = permissionKeys.filter((key) => !own.has(key))
  if (extra.length > 0) {
    throw new AppError(
      'FORBIDDEN',
      'You cannot grant a permission that you do not have yourself.',
    )
  }
}

function slugFromName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32)
  return slug.length > 0 ? slug : 'role'
}

function uniqueRoleKey(desired: string): string {
  const base = desired.startsWith('custom_') ? desired : `custom_${desired}`
  let candidate = base.slice(0, 48)
  let suffix = 2
  while (sqliteAdapter.queryOne('SELECT id FROM roles WHERE key = ?', [candidate])) {
    candidate = `${base.slice(0, 42)}_${suffix}`
    suffix += 1
  }
  return candidate
}

function replaceRolePermissions(roleId: number, permissionKeys: string[]): void {
  sqliteAdapter.execute('DELETE FROM role_permissions WHERE role_id = ?', [roleId])
  for (const key of permissionKeys) {
    const permission = sqliteAdapter.queryOne<{ id: number }>(
      'SELECT id FROM permissions WHERE key = ?',
      [key],
    )
    if (!permission) throw new AppError('VALIDATION_ERROR', `Unknown permission: ${key}`)
    sqliteAdapter.execute(
      'INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)',
      [roleId, permission.id],
    )
  }
}

function parseRoleName(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Role name is required.')
  }
  const name = value.trim()
  if (name.length > 80) {
    throw new AppError('VALIDATION_ERROR', 'Role name must be 80 characters or fewer.')
  }
  return name
}

function parseRoleDescription(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', 'Role description must be text.')
  }
  return value.trim().slice(0, 300) || null
}

export function createRole(input: RoleInput, actor: ActorContext): RoleDetail {
  requirePermission(actor, 'roles.manage')
  const name = parseRoleName(input.name)
  const description = parseRoleDescription(input.description)
  const permissionKeys = normalizePermissionKeys(input.permissionKeys ?? [])
  assertCanGrantPermissions(actor, permissionKeys)
  const isActive = input.isActive === undefined ? true : input.isActive === true

  let requestedKey: string
  if (input.key === undefined || input.key === null || input.key === '') {
    requestedKey = slugFromName(name)
  } else {
    if (typeof input.key !== 'string' || !/^[a-z][a-z0-9_]{1,47}$/.test(input.key.trim())) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Role key must start with a letter and use lowercase letters, numbers or underscores.',
      )
    }
    requestedKey = input.key.trim()
    if ((ROLE_KEYS as readonly string[]).includes(requestedKey) || requestedKey.startsWith('custom_') === false) {
      // Non-system keys are always namespaced so they cannot shadow built-in roles.
      requestedKey = uniqueRoleKey(requestedKey)
    }
  }
  if ((ROLE_KEYS as readonly string[]).includes(requestedKey)) {
    throw new AppError('VALIDATION_ERROR', 'Role key is reserved for a system role.')
  }
  if (!requestedKey.startsWith('custom_')) requestedKey = uniqueRoleKey(requestedKey)
  if (sqliteAdapter.queryOne('SELECT id FROM roles WHERE key = ?', [requestedKey])) {
    requestedKey = uniqueRoleKey(requestedKey)
  }

  const roleId = sqliteAdapter.transaction(() => {
    const created = sqliteAdapter.execute(
      `INSERT INTO roles (key, name, description, is_system, is_active, updated_at)
       VALUES (?, ?, ?, 0, ?, datetime('now'))`,
      [requestedKey, name, description, isActive ? 1 : 0],
    )
    replaceRolePermissions(created.lastInsertRowid, permissionKeys)
    return created.lastInsertRowid
  })
  const role = toRoleDetail(getRoleRowById(roleId)!)
  recordAudit({
    userId: actor.userId,
    action: 'role.created',
    module: 'roles',
    recordRef: `role:${roleId}`,
    after: { key: role.key, name: role.name, permissionKeys: role.permissionKeys },
  })
  return role
}

export function updateRole(
  roleIdInput: unknown,
  patch: RoleInput,
  actor: ActorContext,
): RoleDetail {
  requirePermission(actor, 'roles.manage')
  assertPolicy('staff.manageLocal')
  const roleId = positiveInt(roleIdInput, 'Role id')
  const before = getRoleRowById(roleId)
  if (!before) throw new AppError('NOT_FOUND', 'Role was not found.')
  if (before.is_system === 1) {
    throw new AppError('FORBIDDEN', 'Built-in roles cannot be changed. Duplicate the role to customise it.')
  }
  const name = patch.name === undefined ? before.name : parseRoleName(patch.name)
  const description =
    patch.description === undefined ? before.description : parseRoleDescription(patch.description)
  const beforePermissions = getRolePermissionKeys(roleId)
  const permissionKeys =
    patch.permissionKeys === undefined
      ? beforePermissions
      : normalizePermissionKeys(patch.permissionKeys)
  assertCanGrantPermissions(actor, permissionKeys)
  const removed = beforePermissions.filter((key) => !permissionKeys.includes(key))
  if (!isGlobalActor(actor) && removed.length > 0) {
    const stillOwned = new Set(actor.permissions)
    if (removed.some((key) => !stillOwned.has(key))) {
      throw new AppError('FORBIDDEN', 'You cannot change permissions that you do not hold.')
    }
  }
  const isActive =
    patch.isActive === undefined
      ? before.is_active !== 0
      : (() => {
          if (typeof patch.isActive !== 'boolean') {
            throw new AppError('VALIDATION_ERROR', 'Active flag must be true or false.')
          }
          return patch.isActive
        })()

  sqliteAdapter.transaction(() => {
    sqliteAdapter.execute(
      `UPDATE roles SET name = ?, description = ?, is_active = ?, updated_at = datetime('now')
        WHERE id = ?`,
      [name, description, isActive ? 1 : 0, roleId],
    )
    if (patch.permissionKeys !== undefined) replaceRolePermissions(roleId, permissionKeys)
  })
  const after = toRoleDetail(getRoleRowById(roleId)!)
  recordAudit({
    userId: actor.userId,
    action: 'role.updated',
    module: 'roles',
    recordRef: `role:${roleId}`,
    before: {
      name: before.name,
      description: before.description,
      isActive: before.is_active !== 0,
      permissionKeys: beforePermissions,
    },
    after: {
      name: after.name,
      description: after.description,
      isActive: after.isActive,
      permissionKeys: after.permissionKeys,
    },
  })
  return after
}

export function deleteRole(roleIdInput: unknown, actor: ActorContext): { deleted: boolean; id: number } {
  requirePermission(actor, 'roles.manage')
  const roleId = positiveInt(roleIdInput, 'Role id')
  const role = getRoleRowById(roleId)
  if (!role) throw new AppError('NOT_FOUND', 'Role was not found.')
  if (role.is_system === 1) {
    throw new AppError('FORBIDDEN', 'Built-in roles cannot be deleted.')
  }
  const assigned = sqliteAdapter.queryOne<{ count: number }>(
    'SELECT COUNT(*) AS count FROM user_roles WHERE role_id = ?',
    [roleId],
  )!.count
  if (assigned > 0) {
    throw new AppError('VALIDATION_ERROR', 'Remove this role from all employees before deleting it.')
  }
  sqliteAdapter.execute('DELETE FROM roles WHERE id = ?', [roleId])
  recordAudit({
    userId: actor.userId,
    action: 'role.deleted',
    module: 'roles',
    recordRef: `role:${roleId}`,
    before: { key: role.key, name: role.name },
  })
  return { deleted: true, id: roleId }
}

export function duplicateRole(
  roleIdInput: unknown,
  actor: ActorContext,
  nameInput?: unknown,
): RoleDetail {
  requirePermission(actor, 'roles.manage')
  const roleId = positiveInt(roleIdInput, 'Role id')
  const source = getRoleRowById(roleId)
  if (!source) throw new AppError('NOT_FOUND', 'Role was not found.')
  const permissionKeys = getRolePermissionKeys(roleId)
  assertCanGrantPermissions(actor, permissionKeys)
  const name =
    nameInput === undefined || (typeof nameInput === 'string' && nameInput.trim() === '')
      ? `${source.name} Copy`
      : parseRoleName(nameInput)
  const key = uniqueRoleKey(slugFromName(name))
  const newId = sqliteAdapter.transaction(() => {
    const created = sqliteAdapter.execute(
      `INSERT INTO roles (key, name, description, is_system, is_active, updated_at)
       VALUES (?, ?, ?, 0, 1, datetime('now'))`,
      [key, name, source.description],
    )
    replaceRolePermissions(created.lastInsertRowid, permissionKeys)
    return created.lastInsertRowid
  })
  const role = toRoleDetail(getRoleRowById(newId)!)
  recordAudit({
    userId: actor.userId,
    action: 'role.duplicated',
    module: 'roles',
    recordRef: `role:${newId}`,
    after: { sourceKey: source.key, key: role.key, name: role.name },
  })
  return role
}

export function setRoleActive(
  roleIdInput: unknown,
  isActive: unknown,
  actor: ActorContext,
): RoleDetail {
  requirePermission(actor, 'roles.manage')
  if (typeof isActive !== 'boolean') {
    throw new AppError('VALIDATION_ERROR', 'Active flag must be true or false.')
  }
  const roleId = positiveInt(roleIdInput, 'Role id')
  const role = getRoleRowById(roleId)
  if (!role) throw new AppError('NOT_FOUND', 'Role was not found.')
  if (role.is_system === 1) {
    throw new AppError('FORBIDDEN', 'Built-in roles cannot be deactivated.')
  }
  sqliteAdapter.execute(
    `UPDATE roles SET is_active = ?, updated_at = datetime('now') WHERE id = ?`,
    [isActive ? 1 : 0, roleId],
  )
  if (!isActive) {
    // Deactivating a role ends the sessions of users whose only role it is.
    sqliteAdapter.execute(
      `UPDATE user_sessions SET revoked_at = datetime('now')
        WHERE revoked_at IS NULL
          AND user_id IN (
            SELECT ur.user_id FROM user_roles ur
             WHERE ur.role_id = ?
               AND NOT EXISTS (
                 SELECT 1 FROM user_roles other
                   JOIN roles r2 ON r2.id = other.role_id
                  WHERE other.user_id = ur.user_id AND other.role_id <> ? AND r2.is_active = 1
               )
          )`,
      [roleId, roleId],
    )
  }
  const detail = toRoleDetail(getRoleRowById(roleId)!)
  recordAudit({
    userId: actor.userId,
    action: isActive ? 'role.activated' : 'role.deactivated',
    module: 'roles',
    recordRef: `role:${roleId}`,
    before: { isActive: role.is_active !== 0 },
    after: { isActive },
  })
  return detail
}

export function listAssignableRoles(actor: ActorContext): RoleRow[] {
  requirePermission(actor, 'users.manage')
  const all = listRoles().filter((role) => role.isActive)
  const assignable = all.filter((role) => !['owner', 'system_admin'].includes(role.key))
  if (isGlobalActor(actor)) return assignable
  const managerKeys = new Set<string>(MANAGER_ASSIGNABLE_ROLE_KEYS)
  const own = new Set(actor.permissions)
  return assignable.filter((role) => {
    if (managerKeys.has(role.key)) return true
    if (role.isSystem) return false
    const keys = getRolePermissionKeys(role.id)
    return keys.length > 0 && keys.every((key) => own.has(key))
  })
}

/** Active roles only: a deactivated role grants no access. */
export function getRolesForUser(userId: number): string[] {
  return sqliteAdapter
    .query<{ key: string }>(
      `SELECT r.key FROM roles r
         JOIN user_roles ur ON ur.role_id = r.id
        WHERE ur.user_id = ? AND r.is_active = 1 ORDER BY r.id`,
      [userId],
    )
    .map((row) => row.key)
}

export function getPermissionsForUser(userId: number): string[] {
  const roles = getRolesForUser(userId)
  if ((GLOBAL_ROLE_KEYS as readonly string[]).some((role) => roles.includes(role))) {
    return sqliteAdapter
      .query<{ key: string }>('SELECT key FROM permissions ORDER BY key')
      .map((row) => row.key)
  }
  return sqliteAdapter
    .query<{ key: string }>(
      `SELECT DISTINCT p.key FROM permissions p
         JOIN role_permissions rp ON rp.permission_id = p.id
         JOIN user_roles ur ON ur.role_id = rp.role_id
         JOIN roles r ON r.id = ur.role_id
        WHERE ur.user_id = ? AND r.is_active = 1 ORDER BY p.key`,
      [userId],
    )
    .map((row) => row.key)
}

export function hasPermission(context: PermissionContext, permission: string): boolean {
  if (isGlobalActor(context)) return true
  return context.permissions.includes(permission)
}

/** Main-process guard. UI hiding is never used as the only security check. */
export function requirePermission(context: PermissionContext, permission: string): void {
  if (!hasPermission(context, permission)) {
    throw new AppError('FORBIDDEN', `You do not have permission to perform this action: ${permission}`)
  }
}

export function requireAnyPermission(context: PermissionContext, permissions: string[]): void {
  if (isGlobalActor(context)) return
  if (!permissions.some((permission) => context.permissions.includes(permission))) {
    throw new AppError(
      'FORBIDDEN',
      `You do not have permission to perform this action: ${permissions.join(' or ')}`,
    )
  }
}

// ---------------------------------------------------------------------------
// Branch isolation
// ---------------------------------------------------------------------------

/** Branch ids assigned to a user (primary branch plus extra assignments). */
export function getBranchIdsForUser(userId: number): number[] {
  return sqliteAdapter
    .query<{ branch_id: number }>(
      `SELECT branch_id FROM users WHERE id = ? AND branch_id IS NOT NULL
       UNION
       SELECT branch_id FROM user_branch_assignments WHERE user_id = ?`,
      [userId, userId],
    )
    .map((row) => row.branch_id)
}

/**
 * Branches the actor may access. Null means every branch (global role).
 * Non-owner users only reach their assigned branch.
 */
export function getAccessibleBranchIds(actor: ActorContext): number[] | null {
  if (isGlobalActor(actor)) return null
  if (actor.branchIds && actor.branchIds.length > 0) return actor.branchIds
  return getBranchIdsForUser(actor.userId)
}

export function canAccessBranch(actor: ActorContext, branchId: number | null | undefined): boolean {
  const accessible = getAccessibleBranchIds(actor)
  if (accessible === null) return true
  if (branchId === null || branchId === undefined) return false
  return accessible.includes(branchId)
}

export function assertBranchAccess(actor: ActorContext, branchId: number | null | undefined): void {
  if (!canAccessBranch(actor, branchId)) {
    throw new AppError('FORBIDDEN', 'You do not have access to this branch.')
  }
}

/** Branch stamped on new records created by the actor. */
export function resolveWriteBranchId(actor: ActorContext): number | null {
  const accessible = getAccessibleBranchIds(actor)
  if (accessible !== null) return accessible[0] ?? null
  if (actor.branchIds && actor.branchIds.length > 0) return actor.branchIds[0] ?? null
  const row = sqliteAdapter.queryOne<{ id: number }>(
    'SELECT id FROM branches ORDER BY id LIMIT 1',
  )
  return row?.id ?? null
}

/**
 * Explicit operating-branch resolver for financial operations.
 *
 * Never silently defaults a global actor (owner / system_admin) to the first
 * branch when more than one branch exists. Rules:
 *   - A supplied branchId is validated against the actor's access and used.
 *   - A branch actor with exactly one accessible branch resolves that branch.
 *   - A branch actor with several accessible branches must pass branchId.
 *   - A global actor must pass branchId unless the installation has exactly
 *     one branch.
 */
export function resolveFinancialBranchId(
  actor: ActorContext,
  branchIdInput?: unknown,
): number {
  const accessible = getAccessibleBranchIds(actor)
  const requested =
    branchIdInput === undefined || branchIdInput === null || branchIdInput === ''
      ? null
      : Number(branchIdInput)
  if (requested !== null) {
    if (!Number.isInteger(requested) || requested <= 0) {
      throw new AppError('VALIDATION_ERROR', 'A valid branch id is required.')
    }
    assertBranchAccess(actor, requested)
    return requested
  }

  if (accessible !== null) {
    if (accessible.length === 0) {
      throw new AppError('FORBIDDEN', 'No operating branch is assigned to this user.')
    }
    if (accessible.length === 1) return accessible[0]!
    throw new AppError(
      'VALIDATION_ERROR',
      'Select an operating branch before continuing.',
    )
  }

  const branches = sqliteAdapter.query<{ id: number }>('SELECT id FROM branches ORDER BY id')
  if (branches.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'No branch exists. Create a branch first.')
  }
  if (branches.length === 1) return branches[0]!.id
  throw new AppError(
    'VALIDATION_ERROR',
    'Select an operating branch before continuing.',
  )
}

/** True when the actor holds one of the named roles. */
export function hasAnyRole(context: PermissionContext, roleKeys: readonly string[]): boolean {
  return roleKeys.some((role) => context.roles.includes(role))
}

/** Manager-level actor for financial review/override workflows. */
export function isManagerActor(context: PermissionContext): boolean {
  return isGlobalActor(context) || context.roles.includes('branch_manager')
}

/** SQL fragment and parameters for branch-filtered list queries. */
export function branchFilterClause(
  column: string,
  actor: ActorContext,
): { clause: string; params: unknown[] } {
  const accessible = getAccessibleBranchIds(actor)
  if (accessible === null) return { clause: '', params: [] }
  if (accessible.length === 0) return { clause: '1 = 0', params: [] }
  return {
    clause: `${column} IN (SELECT value FROM json_each(?))`,
    params: [JSON.stringify(accessible)],
  }
}

// ---------------------------------------------------------------------------
// Role assignment
// ---------------------------------------------------------------------------

function getRolePermissionsByKey(roleKey: string): string[] {
  return sqliteAdapter
    .query<{ key: string }>(
      `SELECT p.key FROM permissions p
         JOIN role_permissions rp ON rp.permission_id = p.id
         JOIN roles r ON r.id = rp.role_id
        WHERE r.key = ? ORDER BY p.key`,
      [roleKey],
    )
    .map((row) => row.key)
}

function assertCanAssignRoleKey(actor: ActorContext, roleKey: string, roleIsSystem: boolean): void {
  if ((GLOBAL_ROLE_KEYS as readonly string[]).includes(roleKey)) {
    throw new AppError('FORBIDDEN', 'The owner or system administrator role cannot be granted here.')
  }
  if (isGlobalActor(actor)) return
  if ((MANAGER_ASSIGNABLE_ROLE_KEYS as readonly string[]).includes(roleKey)) return
  const keys = getRolePermissionsByKey(roleKey)
  const own = new Set(actor.permissions)
  if (roleIsSystem || keys.length === 0 || keys.some((key) => !own.has(key))) {
    throw new AppError('FORBIDDEN', 'You cannot assign a role with more access than your own.')
  }
}

function applyUserRoles(userId: number, roleKeys: string[]): void {
  const ids: number[] = []
  for (const roleKey of roleKeys) {
    const role = sqliteAdapter.queryOne<{ id: number }>(
      'SELECT id FROM roles WHERE key = ? AND is_active = 1',
      [roleKey],
    )
    if (!role) throw new AppError('VALIDATION_ERROR', 'Role is not available or is inactive.')
    ids.push(role.id)
  }
  sqliteAdapter.execute('DELETE FROM user_roles WHERE user_id = ?', [userId])
  for (const roleId of ids) {
    sqliteAdapter.execute('INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)', [
      userId,
      roleId,
    ])
  }
  const keys = getRolesForUser(userId)
  sqliteAdapter.execute(
    `UPDATE users SET role_keys_json = ?, updated_at = datetime('now') WHERE id = ?`,
    [JSON.stringify(keys), userId],
  )
}

export function assignRoleToUser(userId: number, roleKey: string, actor: ActorContext): void {
  requirePermission(actor, 'roles.manage')
  assertPolicy('staff.manageLocal')
  if (!Number.isInteger(userId)) {
    throw new AppError('VALIDATION_ERROR', 'User id must be a whole number.')
  }
  if (typeof roleKey !== 'string' || roleKey.trim().length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Choose a role.')
  }
  const role = sqliteAdapter.queryOne<{
    id: number
    key: string
    is_system: number
    is_active: number
  }>('SELECT id, key, is_system, is_active FROM roles WHERE key = ?', [roleKey])
  if (!role) throw new AppError('VALIDATION_ERROR', 'Role is not available in this database.')
  if (role.is_active === 0) throw new AppError('VALIDATION_ERROR', 'This role is inactive.')
  assertCanAssignRoleKey(actor, role.key, role.is_system === 1)

  sqliteAdapter.transaction(() => {
    const user = sqliteAdapter.queryOne<{ id: number; origin?: string; branch_id: number | null }>(
      'SELECT id, origin, branch_id FROM users WHERE id = ?',
      [userId],
    )
    if (!user) throw new AppError('NOT_FOUND', 'User was not found.')
    if (user.origin === 'head_office') {
      throw new AppError('FORBIDDEN', 'Head office accounts cannot be changed at a branch.')
    }
    if (!isGlobalActor(actor)) {
      if (!canAccessBranch(actor, user.branch_id)) {
        throw new AppError('FORBIDDEN', 'This user is in another branch.')
      }
    }
    sqliteAdapter.execute(
      'INSERT OR IGNORE INTO user_roles (user_id, role_id) VALUES (?, ?)',
      [userId, role.id],
    )
    const keys = getRolesForUser(userId)
    sqliteAdapter.execute(
      `UPDATE users SET role_keys_json = ?, updated_at = datetime('now') WHERE id = ?`,
      [JSON.stringify(keys), userId],
    )
  })
  recordAudit({
    userId: actor.userId,
    action: 'user.role_assigned',
    module: 'users',
    recordRef: `user:${userId}`,
    after: { role: roleKey },
  })
}

/** Replace all roles of a user (used by the employee editor). */
export function setUserRoles(userId: number, roleKeysInput: unknown, actor: ActorContext): string[] {
  requirePermission(actor, 'users.manage')
  assertPolicy('staff.manageLocal')
  const userIdValue = positiveInt(userId, 'User id')
  if (!Array.isArray(roleKeysInput) || roleKeysInput.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'At least one role is required.')
  }
  const roleKeys = [...new Set(roleKeysInput.map((key) => String(key)))]
  const before = getRolesForUser(userIdValue)
  for (const key of roleKeys) {
    const role = sqliteAdapter.queryOne<{ is_system: number; is_active: number }>(
      'SELECT is_system, is_active FROM roles WHERE key = ?',
      [key],
    )
    if (!role) throw new AppError('VALIDATION_ERROR', `Unknown role: ${key}`)
    if (role.is_active === 0) throw new AppError('VALIDATION_ERROR', 'This role is inactive.')
    assertCanAssignRoleKey(actor, key, role.is_system === 1)
  }
  const target = sqliteAdapter.queryOne<{ id: number; origin: string; branch_id: number | null }>(
    'SELECT id, origin, branch_id FROM users WHERE id = ?',
    [userIdValue],
  )
  if (!target) throw new AppError('NOT_FOUND', 'User was not found.')
  if (target.origin === 'head_office') {
    throw new AppError('FORBIDDEN', 'Head office accounts cannot be changed at a branch.')
  }
  if (!isGlobalActor(actor) && !canAccessBranch(actor, target.branch_id)) {
    throw new AppError('FORBIDDEN', 'This user is in another branch.')
  }
  if (!isGlobalActor(actor)) {
    const existing = getRolesForUser(userIdValue)
    if (existing.some((key) => !(MANAGER_ASSIGNABLE_ROLE_KEYS as readonly string[]).includes(key) && key !== 'owner')) {
      // Let the subset rule above decide; a manager still may not edit a peer manager.
      const targetHasManager = existing.some((key) => key === 'branch_manager' || key === 'captain')
      if (targetHasManager) {
        throw new AppError('FORBIDDEN', 'A branch manager can only manage branch staff accounts.')
      }
    }
  }
  sqliteAdapter.transaction(() => applyUserRoles(userIdValue, roleKeys))
  recordAudit({
    userId: actor.userId,
    action: 'user.roles_updated',
    module: 'users',
    recordRef: `user:${userIdValue}`,
    before: { roles: before },
    after: { roles: roleKeys },
  })
  return getRolesForUser(userIdValue)
}

function positiveInt(value: unknown, label: string): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a positive whole number.`)
  }
  return parsed
}
