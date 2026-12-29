import { sqliteAdapter } from './database-adapter'
import type { DeviceIdentity, DeviceIdentityProvider, DeviceType } from '../platform/contracts'

interface DeviceIdentityRow {
  device_uid: string
  terminal_id: string | null
  display_name: string
  device_type: DeviceType
  created_at: string
  updated_at: string
}

function readRow(): DeviceIdentityRow | undefined {
  return sqliteAdapter.queryOne<DeviceIdentityRow>(
    `SELECT device_uid, terminal_id, display_name, device_type, created_at, updated_at
       FROM local_device_identity WHERE id = 1`,
  )
}

function toIdentity(row: DeviceIdentityRow): DeviceIdentity {
  return {
    deviceUid: row.device_uid,
    terminalId: row.terminal_id,
    displayName: row.display_name,
    deviceType: row.device_type,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** Stable identifier for this installation, created by migration 037. */
export function getLocalDeviceIdentity(): DeviceIdentity {
  let row = readRow()
  if (!row) {
    sqliteAdapter.execute(
      `INSERT OR IGNORE INTO local_device_identity (id, device_uid, device_type)
       VALUES (1, lower(hex(randomblob(16))), 'unknown')`,
    )
    row = readRow()
  }
  if (!row) {
    throw new Error('Local device identity is not available.')
  }
  return toIdentity(row)
}

export function createSqliteDeviceIdentityProvider(): DeviceIdentityProvider {
  return {
    getIdentity: getLocalDeviceIdentity,
  }
}
