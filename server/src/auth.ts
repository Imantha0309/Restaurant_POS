import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { FastifyInstance, FastifyRequest } from 'fastify'

export interface BranchContext {
  branchId: string
  branchCode: string
  branchName: string
}

export function hashToken(raw: string): string {
  return createHash('sha256').update(raw, 'utf8').digest('hex')
}

export function generateToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url')
}

export function safeHashEquals(a: string, b: string): boolean {
  const aa = Buffer.from(a)
  const bb = Buffer.from(b)
  return aa.length === bb.length && timingSafeEqual(aa, bb)
}

function readBearer(request: FastifyRequest): string | null {
  const header = request.headers.authorization
  if (typeof header !== 'string') return null
  const [scheme, value] = header.split(' ', 2)
  if (scheme?.toLowerCase() !== 'bearer' || !value) return null
  return value.trim()
}

export async function requireBranch(
  app: FastifyInstance,
  request: FastifyRequest,
): Promise<BranchContext | null> {
  const token = readBearer(request)
  if (!token) return null
  const tokenHash = hashToken(token)
  const result = await app.db.query<{
    branch_id: string
    branch_code: string
    branch_name: string
    token_hash: string
  }>(
    `SELECT t.token_hash, b.id AS branch_id, b.code AS branch_code, b.name AS branch_name
       FROM branch_tokens t
       JOIN branches b ON b.id = t.branch_id
      WHERE t.token_hash = $1
        AND t.revoked_at IS NULL
        AND b.is_active = TRUE
      LIMIT 1`,
    [tokenHash],
  )
  const row = result.rows[0]
  if (!row || !safeHashEquals(row.token_hash, tokenHash)) return null
  await app.db.query('UPDATE branch_tokens SET last_used_at = now() WHERE token_hash = $1', [
    tokenHash,
  ])
  return { branchId: row.branch_id, branchCode: row.branch_code, branchName: row.branch_name }
}

export interface DbQuery {
  query: (sql: string) => Promise<unknown>
}

export async function ensureAuthTables(db: DbQuery): Promise<void> {
  await db.query(`
    CREATE TABLE IF NOT EXISTS branches (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT TRUE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS branch_codes (
      code_hash TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
      expires_at TIMESTAMPTZ NOT NULL,
      used_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS branch_tokens (
      token_hash TEXT PRIMARY KEY,
      branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      revoked_at TIMESTAMPTZ,
      last_used_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_branch_tokens_branch ON branch_tokens(branch_id);
    CREATE INDEX IF NOT EXISTS idx_branch_codes_branch ON branch_codes(branch_id);
  `)
}
