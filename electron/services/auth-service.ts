import crypto from 'node:crypto'

import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { assertPolicy } from './policy-service'
import {
  getPermissionsForUser,
  getRolesForUser,
  requirePermission as requireContextPermission,
  ROLE_KEYS,
  type ActorContext,
  type PermissionContext,
  type RoleKey,
} from './rbac-service'

const SESSION_DURATION_HOURS = 4
const KEY_LENGTH = 64
const MAX_USERNAME_LENGTH = 64
const MAX_PASSWORD_LENGTH = 128
const MAX_FULL_NAME_LENGTH = 120
const LOGIN_FAILURE_LIMIT = 5
const LOGIN_LOCKOUT_MINUTES = 5
const PIN_MIN_LENGTH = 4
const PIN_MAX_LENGTH = 6
const PIN_SESSION_DURATION_HOURS = 12

/** Roles a branch manager may create and disable. The owner is not limited. */
const MANAGER_MANAGEABLE_ROLES = new Set(['cashier', 'waiter', 'kitchen_staff'])

function isOwnerLevel(actor: ActorContext): boolean {
  return actor.roles.includes('owner') || actor.roles.includes('system_admin')
}

function validatePin(pin: unknown): string {
  if (
    typeof pin !== 'string' ||
    pin.length < PIN_MIN_LENGTH ||
    pin.length > PIN_MAX_LENGTH ||
    !/^\d+$/.test(pin)
  ) {
    throw new AppError(
      'VALIDATION_ERROR',
      `PIN must be ${PIN_MIN_LENGTH} to ${PIN_MAX_LENGTH} digits.`,
    )
  }
  return pin
}

function pinAttemptKey(userId: number): string {
  return `pin:${userId}`
}

interface UserRow {
  id: number
  username: string
  full_name: string
  email?: string | null
  password_hash: string
  password_salt: string
  is_active: number
  pin_hash?: string | null
  pin_salt?: string | null
  must_change_pin?: number
  origin?: string
  origin_branch_uid?: string
  rename_required?: number
  pending_username?: string | null
}

interface SessionRow {
  token_hash: string
  user_id: number
  expires_at: string
  revoked_at: string | null
}

export interface AuthIdentity extends PermissionContext {
  userId: number
  username: string
  fullName: string
}

export interface PublicUser {
  id: number
  username: string
  fullName: string
  email: string | null
  roles: string[]
  isActive: boolean
  origin?: 'branch' | 'head_office'
  renameRequired?: boolean
  pendingUsername?: string | null
}

/** Minimal identity shown on the PIN sign-in screen. */
export interface PinUser {
  id: number
  fullName: string
  roles: string[]
  hasPin: boolean
}

function toPublicUser(user: UserRow): PublicUser {
  return {
    id: user.id,
    username: user.username,
    fullName: user.full_name,
    email: user.email ?? null,
    roles: getRolesForUser(user.id),
    isActive: user.is_active === 1,
    origin: user.origin === 'head_office' ? 'head_office' : 'branch',
    renameRequired: user.rename_required === 1,
    pendingUsername: user.pending_username ?? null,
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

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}

function validateEmail(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', 'Email must be text.')
  }
  const email = value.trim().toLowerCase()
  if (email.length === 0) return null
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('VALIDATION_ERROR', 'Enter a valid email address.')
  }
  return email
}

function validateCredentials(username: unknown, password: unknown): { username: string; password: string } {
  if (
    typeof username !== 'string' ||
    typeof password !== 'string' ||
    username.trim().length < 3 ||
    username.trim().length > MAX_USERNAME_LENGTH ||
    password.length < 8 ||
    password.length > MAX_PASSWORD_LENGTH
  ) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Username must be 3-${MAX_USERNAME_LENGTH} characters and password 8-${MAX_PASSWORD_LENGTH} characters.`,
    )
  }
  return { username: username.trim(), password }
}

function assertLoginAllowed(username: string): void {
  const row = sqliteAdapter.queryOne<{ failure_count: number; locked_until: string | null }>(
    'SELECT failure_count, locked_until FROM login_attempts WHERE username = ?',
    [username],
  )
  if (!row) return
  if (row.locked_until !== null && row.locked_until > new Date().toISOString()) {
    throw new AppError('RATE_LIMITED', 'Too many failed sign-in attempts. Please try again shortly.')
  }
  if (row.locked_until !== null && row.locked_until <= new Date().toISOString()) {
    // Lockout expired: reset the counter so the user can try again.
    sqliteAdapter.execute(
      'UPDATE login_attempts SET failure_count = 0, locked_until = NULL, updated_at = datetime(\'now\') WHERE username = ?',
      [username],
    )
  }
}

function registerFailedLogin(username: string): void {
  const row = sqliteAdapter.queryOne<{ failure_count: number }>(
    'SELECT failure_count FROM login_attempts WHERE username = ?',
    [username],
  )
  const nextCount = (row?.failure_count ?? 0) + 1
  const lockedUntil = nextCount >= LOGIN_FAILURE_LIMIT
    ? new Date(Date.now() + LOGIN_LOCKOUT_MINUTES * 60 * 1000).toISOString()
    : null
  sqliteAdapter.execute(
    `INSERT INTO login_attempts (username, failure_count, locked_until, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(username) DO UPDATE SET
       failure_count = excluded.failure_count,
       locked_until = excluded.locked_until,
       updated_at = excluded.updated_at`,
    [username, nextCount, lockedUntil],
  )
}

function clearFailedLogins(username: string): void {
  sqliteAdapter.execute(
    'DELETE FROM login_attempts WHERE username = ?',
    [username],
  )
}

export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const useSalt = salt ?? crypto.randomBytes(16).toString('hex')
  const derived = crypto.scryptSync(password, useSalt, KEY_LENGTH).toString('hex')
  return { hash: derived, salt: useSalt }
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashPassword(password, salt).hash, 'hex')
  const expected = Buffer.from(expectedHash, 'hex')
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
}

function identityFor(user: UserRow): AuthIdentity {
  return {
    userId: user.id,
    username: user.username,
    fullName: user.full_name,
    roles: getRolesForUser(user.id),
    permissions: getPermissionsForUser(user.id),
  }
}

function createSession(user: UserRow, durationHours: number): string {
  const token = crypto.randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + durationHours * 60 * 60 * 1000).toISOString()
  sqliteAdapter.execute(
    `INSERT INTO user_sessions (user_id, token_hash, expires_at)
     VALUES (?, ?, ?)`,
    [user.id, hashToken(token), expiresAt],
  )
  return token
}

export function setupOwner(input: {
  username: unknown
  fullName: unknown
  password: unknown
}): AuthIdentity {
  const { username, password } = validateCredentials(input.username, input.password)
  if (
    typeof input.fullName !== 'string' ||
    input.fullName.trim().length === 0 ||
    input.fullName.trim().length > MAX_FULL_NAME_LENGTH
  ) {
    throw new AppError('VALIDATION_ERROR', 'Full name is required and must be at most 120 characters.')
  }
  const fullName = input.fullName.trim()

  const result = sqliteAdapter.transaction(() => {
    const count = sqliteAdapter.queryOne<{ count: number }>(
      'SELECT COUNT(*) AS count FROM users',
    )!.count
    if (count > 0) {
      throw new AppError('SETUP_CLOSED', 'The owner account has already been created.')
    }
    const ownerRole = sqliteAdapter.queryOne<{ id: number }>(
      'SELECT id FROM roles WHERE key = ?',
      ['owner'],
    )
    if (!ownerRole) {
      throw new AppError('VALIDATION_ERROR', 'The owner role is not available.')
    }
    const { hash, salt } = hashPassword(password)
    const created = sqliteAdapter.execute(
      `INSERT INTO users (username, full_name, password_hash, password_salt, is_active)
       VALUES (?, ?, ?, ?, 1)`,
      [username, fullName, hash, salt],
    )
    sqliteAdapter.execute('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [
      created.lastInsertRowid,
      ownerRole.id,
    ])
    sqliteAdapter.execute(
      `UPDATE users SET role_keys_json = '["owner"]', updated_at = datetime('now') WHERE id = ?`,
      [created.lastInsertRowid],
    )
    return created.lastInsertRowid
  })

  const owner = sqliteAdapter.queryOne<UserRow>('SELECT * FROM users WHERE id = ?', [result])!
  recordAudit({
    userId: owner.id,
    action: 'owner.setup',
    module: 'auth',
    recordRef: `user:${owner.id}`,
    after: { username: owner.username },
  })
  return identityFor(owner)
}

export function login(username: unknown, password: unknown): {
  token: string
  identity: AuthIdentity
} {
  const credentials = validateCredentials(username, password)
  assertLoginAllowed(credentials.username)
  const user = sqliteAdapter.queryOne<UserRow>(
    'SELECT * FROM users WHERE (username = ? OR lower(email) = lower(?)) AND is_active = 1',
    [credentials.username, credentials.username],
  )

  if (!user || !verifyPassword(credentials.password, user.password_salt, user.password_hash)) {
    registerFailedLogin(credentials.username)
    recordAudit({
      userId: user?.id ?? null,
      action: 'login.failed',
      module: 'auth',
      recordRef: user ? `user:${user.id}` : null,
      after: { username: credentials.username },
    })
    throw new AppError('UNAUTHORIZED', 'Invalid username or password.')
  }

  const token = createSession(user, SESSION_DURATION_HOURS)
  clearFailedLogins(credentials.username)
  recordAudit({
    userId: user.id,
    action: 'login.success',
    module: 'auth',
    recordRef: `user:${user.id}`,
  })
  return { token, identity: identityFor(user) }
}

export function validateSession(token: unknown): AuthIdentity {
  if (typeof token !== 'string' || token.length === 0) {
    throw new AppError('UNAUTHORIZED', 'Please sign in to continue.')
  }
  const session = sqliteAdapter.queryOne<SessionRow>(
    'SELECT token_hash, user_id, expires_at, revoked_at FROM user_sessions WHERE token_hash = ?',
    [hashToken(token)],
  )
  if (!session || session.revoked_at !== null || session.expires_at <= new Date().toISOString()) {
    throw new AppError('SESSION_EXPIRED', 'Your session has expired. Please sign in again.')
  }
  const user = sqliteAdapter.queryOne<UserRow>(
    'SELECT * FROM users WHERE id = ? AND is_active = 1',
    [session.user_id],
  )
  if (!user) {
    throw new AppError('UNAUTHORIZED', 'This user is no longer active.')
  }
  sqliteAdapter.execute(
    `DELETE FROM user_sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL`,
    [new Date().toISOString()],
  )
  return identityFor(user)
}

export function logout(token: unknown): void {
  if (typeof token !== 'string') {
    return
  }
  let userId: number | null = null
  try {
    const identity = validateSession(token)
    userId = identity.userId
  } catch {
    // An expired token can still be safely marked as revoked.
  }
  sqliteAdapter.execute(
    `UPDATE user_sessions SET revoked_at = datetime('now')
      WHERE token_hash = ? AND revoked_at IS NULL`,
    [hashToken(token)],
  )
  recordAudit({ userId, action: 'logout', module: 'auth' })
}

export function requirePermission(token: unknown, permission: string): AuthIdentity {
  const identity = validateSession(token)
  requireContextPermission(identity, permission)
  return identity
}

export function listUsers(): PublicUser[] {
  return sqliteAdapter.query<UserRow>('SELECT * FROM users ORDER BY id').map(toPublicUser)
}

export function createUser(
  input: {
    username: unknown
    fullName: unknown
    email?: unknown
    password: unknown
    roleKeys: unknown
  },
  actor: ActorContext,
): PublicUser {
  requireContextPermission(actor, 'users.manage')
  assertPolicy('staff.manageLocal')
  const { username, password } = validateCredentials(input.username, input.password)
  if (
    typeof input.fullName !== 'string' ||
    input.fullName.trim().length === 0 ||
    input.fullName.trim().length > MAX_FULL_NAME_LENGTH
  ) {
    throw new AppError('VALIDATION_ERROR', 'Full name is required and must be at most 120 characters.')
  }
  const fullName = input.fullName.trim()
  const email = validateEmail(input.email)

  if (!Array.isArray(input.roleKeys) || input.roleKeys.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'At least one role is required.')
  }
  const roleKeys = input.roleKeys.map((key) => {
    if (typeof key !== 'string' || !ROLE_KEYS.includes(key as RoleKey)) {
      throw new AppError('VALIDATION_ERROR', 'Unknown role in role list.')
    }
    return key
  })
  if (roleKeys.includes('owner') || roleKeys.includes('system_admin')) {
    throw new AppError(
      'FORBIDDEN',
      'A branch cannot create an owner or system administrator account.',
    )
  }
  if (!isOwnerLevel(actor)) {
    const disallowed = roleKeys.filter((key) => !MANAGER_MANAGEABLE_ROLES.has(key))
    if (disallowed.length > 0) {
      throw new AppError(
        'FORBIDDEN',
        'A branch manager can only create cashier, waiter or kitchen staff accounts.',
      )
    }
  }

  const newUserId = sqliteAdapter.transaction(() => {
    const duplicate = sqliteAdapter.queryOne<{ id: number }>(
      'SELECT id FROM users WHERE username = ?',
      [username],
    )
    if (duplicate) {
      throw new AppError('VALIDATION_ERROR', 'That username is already in use.')
    }
    if (email !== null) {
      const duplicateEmail = sqliteAdapter.queryOne<{ id: number }>(
        'SELECT id FROM users WHERE lower(email) = ?',
        [email],
      )
      if (duplicateEmail) {
        throw new AppError('VALIDATION_ERROR', 'That email is already in use.')
      }
    }

    const { hash, salt } = hashPassword(password)
    const created = sqliteAdapter.execute(
      `INSERT INTO users
         (username, full_name, email, password_hash, password_salt, is_active, origin,
          origin_branch_uid, role_keys_json)
       VALUES (?, ?, ?, ?, ?, 1, 'branch', ?, ?)`,
      [username, fullName, email, hash, salt, currentBranchId(), JSON.stringify(roleKeys)],
    )
    const userId = created.lastInsertRowid
    for (const roleKey of roleKeys) {
      const role = sqliteAdapter.queryOne<{ id: number }>('SELECT id FROM roles WHERE key = ?', [
        roleKey,
      ])
      if (!role) {
        throw new AppError('VALIDATION_ERROR', 'Role is not available in this database.')
      }
      sqliteAdapter.execute('INSERT INTO user_roles (user_id, role_id) VALUES (?, ?)', [
        userId,
        role.id,
      ])
    }
    return userId
  })

  const user = sqliteAdapter.queryOne<UserRow>('SELECT * FROM users WHERE id = ?', [newUserId])!
  recordAudit({
    userId: actor.userId,
    action: 'user.created',
    module: 'users',
    recordRef: `user:${user.id}`,
    after: { username: user.username, fullName: user.full_name, roles: roleKeys },
  })
  return {
    ...toPublicUser(user),
    roles: roleKeys,
  }
}

export function setUserActive(
  userId: number,
  isActive: boolean,
  actor: ActorContext,
): PublicUser {
  requireContextPermission(actor, 'users.manage')
  assertPolicy('staff.manageLocal')
  if (!Number.isInteger(userId)) {
    throw new AppError('VALIDATION_ERROR', 'User id must be a whole number.')
  }
  const before = sqliteAdapter.queryOne<UserRow>('SELECT * FROM users WHERE id = ?', [userId])
  if (!before) {
    throw new AppError('NOT_FOUND', 'User not found.')
  }
  if (before.origin === 'head_office') {
    throw new AppError(
      'FORBIDDEN',
      'Head office accounts cannot be changed at a branch. Contact head office.',
    )
  }
  if (!isOwnerLevel(actor)) {
    const targetRoles = getRolesForUser(before.id)
    if (targetRoles.some((key) => !MANAGER_MANAGEABLE_ROLES.has(key))) {
      throw new AppError(
        'FORBIDDEN',
        'A branch manager can only manage cashier, waiter or kitchen staff accounts.',
      )
    }
  }
  if (!isActive) {
    const targetRoles = getRolesForUser(before.id)
    if (targetRoles.includes('owner')) {
      const otherOwners = sqliteAdapter.queryOne<{ count: number }>(
        `SELECT COUNT(*) AS count FROM users u
           JOIN user_roles ur ON ur.user_id = u.id
           JOIN roles r ON r.id = ur.role_id
          WHERE r.key = 'owner' AND u.is_active = 1 AND u.id <> ?`,
        [before.id],
      )!.count
      if (otherOwners === 0) {
        throw new AppError('FORBIDDEN', 'At least one active owner must remain.')
      }
    }
  }
  sqliteAdapter.execute(
    `UPDATE users SET is_active = ?, updated_at = datetime('now') WHERE id = ?`,
    [isActive ? 1 : 0, userId],
  )
  if (!isActive) {
    sqliteAdapter.execute(
      `UPDATE user_sessions SET revoked_at = datetime('now')
        WHERE user_id = ? AND revoked_at IS NULL`,
      [userId],
    )
  }
  recordAudit({
    userId: actor.userId,
    action: isActive ? 'user.activated' : 'user.deactivated',
    module: 'users',
    recordRef: `user:${userId}`,
    before: { isActive: before.is_active === 1 },
    after: { isActive },
  })
  return {
    ...toPublicUser({ ...before, is_active: isActive ? 1 : 0 }),
    roles: getRolesForUser(before.id),
    isActive,
  }
}

/** A manager or owner unlocks an account after too many failed PINs. */
export function unlockUser(
  targetUserIdInput: unknown,
  managerUserIdInput: unknown,
  managerPinInput: unknown,
): { unlocked: boolean; userId: number } {
  const targetId =
    typeof targetUserIdInput === 'number' ? targetUserIdInput : Number(targetUserIdInput)
  const managerId =
    typeof managerUserIdInput === 'number' ? managerUserIdInput : Number(managerUserIdInput)
  if (
    !Number.isInteger(targetId) ||
    targetId <= 0 ||
    !Number.isInteger(managerId) ||
    managerId <= 0
  ) {
    throw new AppError('VALIDATION_ERROR', 'Valid user ids are required.')
  }
  const pin = validatePin(managerPinInput)
  const target = sqliteAdapter.queryOne<{ id: number; username: string; email: string | null }>(
    'SELECT id, username, email FROM users WHERE id = ?',
    [targetId],
  )
  if (!target) throw new AppError('NOT_FOUND', 'User was not found.')

  const manager = sqliteAdapter.queryOne<UserRow>(
    'SELECT * FROM users WHERE id = ? AND is_active = 1',
    [managerId],
  )
  const managerRoles = manager ? getRolesForUser(manager.id) : []
  if (
    !manager ||
    !managerRoles.some((role) => ['owner', 'system_admin', 'branch_manager'].includes(role))
  ) {
    throw new AppError('FORBIDDEN', 'Only a manager or owner can unlock an account.')
  }

  const attemptKey = pinAttemptKey(manager.id)
  assertLoginAllowed(attemptKey)
  if (!manager.pin_hash || !manager.pin_salt || !verifyPassword(pin, manager.pin_salt, manager.pin_hash)) {
    registerFailedLogin(attemptKey)
    throw new AppError('UNAUTHORIZED', 'Manager PIN was not recognised.')
  }
  clearFailedLogins(attemptKey)
  sqliteAdapter.execute(
    'DELETE FROM login_attempts WHERE username IN (?, ?, ?)',
    [target.username, target.email ?? '', pinAttemptKey(target.id)],
  )
  recordAudit({
    userId: manager.id,
    action: 'user.unlocked',
    module: 'users',
    recordRef: `user:${target.id}`,
  })
  return { unlocked: true, userId: target.id }
}

/** Users that can sign in on the PIN screen. No secrets leave the main process. */
export function listPinUsers(): PinUser[] {
  const rows = sqliteAdapter.query<{ id: number; full_name: string; pin_hash: string | null }>(
    'SELECT id, full_name, pin_hash FROM users WHERE is_active = 1 ORDER BY full_name',
  )
  return rows.map((row) => ({
    id: row.id,
    fullName: row.full_name,
    roles: getRolesForUser(row.id),
    hasPin: Boolean(row.pin_hash),
  }))
}

/**
 * PIN sign-in for the POS. The user is chosen first, so one scrypt check is
 * enough per attempt and the lockout counter is tied to that user.
 */
export function loginWithPin(
  userIdInput: unknown,
  pinInput: unknown,
): { token: string; identity: AuthIdentity; mustChangePin: boolean } {
  const userId = typeof userIdInput === 'number' ? userIdInput : Number(userIdInput)
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new AppError('VALIDATION_ERROR', 'Choose a user to sign in.')
  }
  const pin = validatePin(pinInput)
  const attemptKey = pinAttemptKey(userId)
  assertLoginAllowed(attemptKey)

  const user = sqliteAdapter.queryOne<UserRow>(
    'SELECT * FROM users WHERE id = ? AND is_active = 1',
    [userId],
  )
  if (!user || !user.pin_hash || !user.pin_salt || !verifyPassword(pin, user.pin_salt, user.pin_hash)) {
    registerFailedLogin(attemptKey)
    recordAudit({
      userId: user?.id ?? null,
      action: 'login.failed',
      module: 'auth',
      recordRef: user ? `user:${user.id}` : null,
      after: { method: 'pin' },
    })
    throw new AppError('UNAUTHORIZED', 'Invalid PIN.')
  }

  const token = createSession(user, PIN_SESSION_DURATION_HOURS)
  clearFailedLogins(attemptKey)
  recordAudit({
    userId: user.id,
    action: 'login.success',
    module: 'auth',
    recordRef: `user:${user.id}`,
    after: { method: 'pin' },
  })
  return { token, identity: identityFor(user), mustChangePin: user.must_change_pin === 1 }
}

/** A manager or owner gives a user a temporary PIN; the user must change it. */
export function setPin(
  userIdInput: unknown,
  pinInput: unknown,
  actor: ActorContext,
): { userId: number; mustChangePin: boolean } {
  requireContextPermission(actor, 'users.manage')
  assertPolicy('staff.manageLocal')
  const userId = typeof userIdInput === 'number' ? userIdInput : Number(userIdInput)
  if (!Number.isInteger(userId) || userId <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid user id is required.')
  }
  const pin = validatePin(pinInput)
  const target = sqliteAdapter.queryOne<UserRow>('SELECT * FROM users WHERE id = ?', [userId])
  if (!target) {
    throw new AppError('NOT_FOUND', 'User was not found.')
  }
  if (target.origin === 'head_office') {
    throw new AppError(
      'FORBIDDEN',
      'Head office accounts cannot be changed at a branch. Contact head office.',
    )
  }
  if (!isOwnerLevel(actor)) {
    const targetRoles = getRolesForUser(userId)
    if (targetRoles.some((key) => !MANAGER_MANAGEABLE_ROLES.has(key))) {
      throw new AppError(
        'FORBIDDEN',
        'A branch manager can only manage cashier, waiter or kitchen staff accounts.',
      )
    }
  }

  const { hash, salt } = hashPassword(pin)
  sqliteAdapter.execute(
    `UPDATE users
        SET pin_hash = ?, pin_salt = ?, pin_updated_at = datetime('now'),
            must_change_pin = 1, updated_at = datetime('now')
      WHERE id = ?`,
    [hash, salt, userId],
  )
  recordAudit({
    userId: actor.userId,
    action: 'user.pin_set',
    module: 'users',
    recordRef: `user:${userId}`,
  })
  return { userId, mustChangePin: true }
}

/** The signed-in user replaces their own PIN (first login or later). */
export function changePin(
  currentPinInput: unknown,
  newPinInput: unknown,
  actor: ActorContext,
): { changed: boolean } {
  const currentPin = validatePin(currentPinInput)
  const newPin = validatePin(newPinInput)
  if (currentPin === newPin) {
    throw new AppError('VALIDATION_ERROR', 'The new PIN must be different from the current PIN.')
  }
  const user = sqliteAdapter.queryOne<UserRow>(
    'SELECT * FROM users WHERE id = ? AND is_active = 1',
    [actor.userId],
  )
  if (
    !user ||
    !user.pin_hash ||
    !user.pin_salt ||
    !verifyPassword(currentPin, user.pin_salt, user.pin_hash)
  ) {
    registerFailedLogin(pinAttemptKey(actor.userId))
    throw new AppError('UNAUTHORIZED', 'The current PIN is incorrect.')
  }

  const { hash, salt } = hashPassword(newPin)
  sqliteAdapter.execute(
    `UPDATE users
        SET pin_hash = ?, pin_salt = ?, pin_updated_at = datetime('now'),
            must_change_pin = 0, updated_at = datetime('now')
      WHERE id = ?`,
    [hash, salt, actor.userId],
  )
  clearFailedLogins(pinAttemptKey(actor.userId))
  recordAudit({
    userId: actor.userId,
    action: 'user.pin_changed',
    module: 'users',
    recordRef: `user:${actor.userId}`,
  })
  return { changed: true }
}
