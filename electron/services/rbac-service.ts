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

export interface RoleRow {
  id: number
  key: string
  name: string
}

export interface PermissionRow {
  id: number
  key: string
  description: string | null
}

export interface PermissionContext {
  roles: string[]
  permissions: string[]
}

/** The signed-in identity passed to main-process services. */
export interface ActorContext extends PermissionContext {
  userId: number
}

export function listRoles(): RoleRow[] {
  return sqliteAdapter.query<RoleRow>('SELECT id, key, name FROM roles ORDER BY id')
}

export function listPermissions(): PermissionRow[] {
  return sqliteAdapter.query<PermissionRow>(
    'SELECT id, key, description FROM permissions ORDER BY id',
  )
}

/**
 * Roles the signed-in user may grant when creating staff accounts.
 * A branch manager gets only the branch staff roles they may create.
 */
export function listAssignableRoles(actor: ActorContext): RoleRow[] {
  requirePermission(actor, 'users.manage')
  const ownerLevel = actor.roles.includes('owner') || actor.roles.includes('system_admin')
  const all = sqliteAdapter.query<RoleRow>(
    `SELECT id, key, name FROM roles WHERE key NOT IN ('owner', 'system_admin') ORDER BY id`,
  )
  if (ownerLevel) return all
  const managerRoles = new Set(['cashier', 'waiter', 'kitchen_staff'])
  return all.filter((role) => managerRoles.has(role.key))
}

export function getRolesForUser(userId: number): string[] {
  return sqliteAdapter
    .query<{ key: string }>(
      `SELECT r.key FROM roles r
         JOIN user_roles ur ON ur.role_id = r.id
        WHERE ur.user_id = ? ORDER BY r.id`,
      [userId],
    )
    .map((row) => row.key)
}

export function getPermissionsForUser(userId: number): string[] {
  return sqliteAdapter
    .query<{ key: string }>(
      `SELECT DISTINCT p.key FROM permissions p
         JOIN role_permissions rp ON rp.permission_id = p.id
         JOIN user_roles ur ON ur.role_id = rp.role_id
        WHERE ur.user_id = ? ORDER BY p.key`,
      [userId],
    )
    .map((row) => row.key)
}

export function hasPermission(context: PermissionContext, permission: string): boolean {
  return context.permissions.includes(permission)
}

/** Main-process guard. UI hiding is never used as the only security check. */
export function requirePermission(context: PermissionContext, permission: string): void {
  if (!hasPermission(context, permission)) {
    throw new AppError('FORBIDDEN', `You do not have permission to perform this action: ${permission}`)
  }
}

export function assignRoleToUser(userId: number, roleKey: string, actor: ActorContext): void {
  requirePermission(actor, 'roles.manage')
  assertPolicy('staff.manageLocal')
  if (!Number.isInteger(userId)) {
    throw new AppError('VALIDATION_ERROR', 'User id must be a whole number.')
  }
  if (!ROLE_KEYS.includes(roleKey as RoleKey)) {
    throw new AppError('VALIDATION_ERROR', 'Unknown role.')
  }
  if (roleKey === 'owner' || roleKey === 'system_admin') {
    throw new AppError('FORBIDDEN', 'A branch cannot grant the owner or system administrator role.')
  }
  sqliteAdapter.transaction(() => {
    const user = sqliteAdapter.queryOne<{ id: number; origin?: string }>(
      'SELECT id, origin FROM users WHERE id = ?',
      [userId],
    )
    if (!user) {
      throw new AppError('NOT_FOUND', 'User was not found.')
    }
    if (user.origin === 'head_office') {
      throw new AppError('FORBIDDEN', 'Head office accounts cannot be changed at a branch.')
    }
    const role = sqliteAdapter.queryOne<{ id: number }>('SELECT id FROM roles WHERE key = ?', [
      roleKey,
    ])
    if (!role) {
      throw new AppError('VALIDATION_ERROR', 'Role is not available in this database.')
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
