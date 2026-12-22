import crypto from 'node:crypto'

import { recordAudit } from './audit-service'
import { hashPassword, verifyPassword } from './auth-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { requirePermission as requireContextPermission, type ActorContext } from './rbac-service'

const PAIRING_CODE_TTL_MINUTES = 15
const MAX_DEVICE_NAME_LENGTH = 60

export interface DeviceRecord {
  id: number
  name: string
  status: 'pending' | 'active' | 'revoked'
  pairedAt: string | null
  lastSeenAt: string | null
  createdAt: string
}

interface DeviceRow {
  id: number
  name: string
  pairing_code_hash: string | null
  pairing_code_salt: string | null
  pairing_expires_at: string | null
  status: string
  paired_at: string | null
  last_seen_at: string | null
  created_at: string
}

function toDeviceRecord(row: DeviceRow): DeviceRecord {
  return {
    id: row.id,
    name: row.name,
    status: row.status as DeviceRecord['status'],
    pairedAt: row.paired_at,
    lastSeenAt: row.last_seen_at,
    createdAt: row.created_at,
  }
}

function validateName(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value.trim().length === 0 ||
    value.trim().length > MAX_DEVICE_NAME_LENGTH
  ) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Device name is required and must be at most ${MAX_DEVICE_NAME_LENGTH} characters.`,
    )
  }
  return value.trim()
}

function validateId(value: unknown): number {
  const id = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid device id is required.')
  }
  return id
}

/** A manager or owner creates a one-time code for a new device. */
export function createPairingCode(
  nameInput: unknown,
  actor: ActorContext,
): { deviceId: number; code: string; expiresAt: string } {
  requireContextPermission(actor, 'devices.manage')
  const name = validateName(nameInput)
  const code = String(crypto.randomInt(0, 100_000_000)).padStart(8, '0')
  const { hash, salt } = hashPassword(code)
  const expiresAt = new Date(Date.now() + PAIRING_CODE_TTL_MINUTES * 60_000).toISOString()

  const created = sqliteAdapter.execute(
    `INSERT INTO devices (name, pairing_code_hash, pairing_code_salt, pairing_expires_at, status)
     VALUES (?, ?, ?, ?, 'pending')`,
    [name, hash, salt, expiresAt],
  )
  recordAudit({
    userId: actor.userId,
    action: 'device.pairing_code_created',
    module: 'devices',
    recordRef: `device:${created.lastInsertRowid}`,
    after: { name, expiresAt },
  })
  return { deviceId: created.lastInsertRowid, code, expiresAt }
}

/**
 * The new device redeems its code. No session exists yet, so the code itself is
 * the credential: it is single-use, expires, and is stored only as a hash.
 */
export function pairDevice(codeInput: unknown): DeviceRecord {
  if (typeof codeInput !== 'string' || !/^\d{8}$/.test(codeInput.trim())) {
    throw new AppError('VALIDATION_ERROR', 'Enter the 8-digit pairing code.')
  }
  const code = codeInput.trim()
  const candidates = sqliteAdapter.query<DeviceRow>(
    `SELECT * FROM devices
      WHERE status = 'pending' AND pairing_code_hash IS NOT NULL AND pairing_expires_at > ?
      ORDER BY id`,
    [new Date().toISOString()],
  )
  const match = candidates.find(
    (row) =>
      row.pairing_code_salt !== null &&
      row.pairing_code_hash !== null &&
      verifyPassword(code, row.pairing_code_salt, row.pairing_code_hash),
  )
  if (!match) {
    throw new AppError('UNAUTHORIZED', 'Invalid or expired pairing code.')
  }

  sqliteAdapter.execute(
    `UPDATE devices
        SET status = 'active', paired_at = datetime('now'),
            pairing_code_hash = NULL, pairing_code_salt = NULL, pairing_expires_at = NULL,
            updated_at = datetime('now')
      WHERE id = ?`,
    [match.id],
  )
  recordAudit({
    userId: null,
    action: 'device.paired',
    module: 'devices',
    recordRef: `device:${match.id}`,
    after: { name: match.name },
  })
  return toDeviceRecord(sqliteAdapter.queryOne<DeviceRow>('SELECT * FROM devices WHERE id = ?', [match.id])!)
}

export function listDevices(actor: ActorContext): DeviceRecord[] {
  requireContextPermission(actor, 'devices.manage')
  return sqliteAdapter
    .query<DeviceRow>('SELECT * FROM devices ORDER BY id DESC')
    .map(toDeviceRecord)
}

export function revokeDevice(idInput: unknown, actor: ActorContext): DeviceRecord {
  requireContextPermission(actor, 'devices.manage')
  const id = validateId(idInput)
  const before = sqliteAdapter.queryOne<DeviceRow>('SELECT * FROM devices WHERE id = ?', [id])
  if (!before) {
    throw new AppError('NOT_FOUND', 'Device not found.')
  }
  sqliteAdapter.execute(
    `UPDATE devices SET status = 'revoked', revoked_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`,
    [id],
  )
  recordAudit({
    userId: actor.userId,
    action: 'device.revoked',
    module: 'devices',
    recordRef: `device:${id}`,
    before: { status: before.status },
    after: { status: 'revoked' },
  })
  return toDeviceRecord(sqliteAdapter.queryOne<DeviceRow>('SELECT * FROM devices WHERE id = ?', [id])!)
}
