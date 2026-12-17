import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import type { FastifyRequest } from 'fastify'

export const ADMIN_COOKIE = 'admin_session'
export const SESSION_TTL_HOURS = 12
export const MAX_LOGIN_FAILURES = 5
export const LOGIN_WINDOW_MINUTES = 15

export interface AdminContext {
  userId: string
  username: string
  fullName: string
  role: string
  tokenHash: string
}

interface Queryable {
  query: <R = Record<string, unknown>>(
    sql: string,
    params?: unknown[],
  ) => Promise<{ rows: R[]; rowCount?: number | null }>
}

/** Same scrypt settings as hashPassword in the desktop auth service. */
export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt ?? randomBytes(16).toString('hex')
  const hash = scryptSync(password, actualSalt, 64).toString('hex')
  return { hash, salt: actualSalt }
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const actual = scryptSync(password, salt, 64)
  const expected = Buffer.from(expectedHash, 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

export function newSessionToken(): string {
  return randomBytes(32).toString('base64url')
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!header) return out
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index <= 0) continue
    const key = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (!key) continue
    try {
      out[key] = decodeURIComponent(value)
    } catch {
      out[key] = value
    }
  }
  return out
}

export function sessionCookie(token: string, maxAgeSeconds = SESSION_TTL_HOURS * 3600): string {
  return `${ADMIN_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeSeconds}`
}

export function clearSessionCookie(): string {
  return `${ADMIN_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`
}

export async function createAdminSession(db: Queryable, userId: string): Promise<{ token: string; expiresAt: Date }> {
  const token = newSessionToken()
  const tokenHash = hashSessionToken(token)
  const expiresAt = new Date(Date.now() + SESSION_TTL_HOURS * 3600 * 1000)
  await db.query(
    `INSERT INTO admin_sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`,
    [tokenHash, userId, expiresAt.toISOString()],
  )
  return { token, expiresAt }
}

/** Validates the session cookie on the server for every admin endpoint. */
export async function requireAdmin(db: Queryable, request: FastifyRequest): Promise<AdminContext | null> {
  const cookies = parseCookies(request.headers.cookie)
  const token = cookies[ADMIN_COOKIE]
  if (!token) return null
  const tokenHash = hashSessionToken(token)
  const result = await db.query<{
    id: string
    username: string
    full_name: string
    role: string
  }>(
    `SELECT u.id, u.username, u.full_name, u.role
       FROM admin_sessions s
       JOIN admin_users u ON u.id = s.user_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > now()
        AND u.is_active = TRUE
      LIMIT 1`,
    [tokenHash],
  )
  const row = result.rows[0]
  if (!row) return null
  return { userId: row.id, username: row.username, fullName: row.full_name, role: row.role, tokenHash }
}

export async function revokeAdminSession(db: Queryable, tokenHash: string): Promise<void> {
  await db.query('UPDATE admin_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL', [
    tokenHash,
  ])
}

export async function isLoginLocked(db: Queryable, username: string): Promise<boolean> {
  const result = await db.query<{ count: string | number }>(
    `SELECT COUNT(*) AS count FROM admin_login_failures
      WHERE username = $1 AND failed_at > now() - interval '${LOGIN_WINDOW_MINUTES} minutes'`,
    [username],
  )
  return Number(result.rows[0]?.count ?? 0) >= MAX_LOGIN_FAILURES
}

export async function recordLoginFailure(db: Queryable, username: string): Promise<void> {
  await db.query('INSERT INTO admin_login_failures (username) VALUES ($1)', [username])
  // Keep the table small.
  await db.query(`DELETE FROM admin_login_failures WHERE failed_at < now() - interval '1 day'`)
}

export async function clearLoginFailures(db: Queryable, username: string): Promise<void> {
  await db.query('DELETE FROM admin_login_failures WHERE username = $1', [username])
}

export async function auditAdmin(
  db: Queryable,
  actor: Pick<AdminContext, 'userId' | 'username'> | null,
  action: string,
  entity: string,
  entityId: string | null,
  before: unknown = null,
  after: unknown = null,
): Promise<void> {
  await db.query(
    `INSERT INTO admin_audit_logs (actor_user_id, actor_username, action, entity, entity_id, before_json, after_json)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)`,
    [
      actor?.userId ?? null,
      actor?.username ?? null,
      action,
      entity,
      entityId,
      before === undefined || before === null ? null : JSON.stringify(before),
      after === undefined || after === null ? null : JSON.stringify(after),
    ],
  )
}
