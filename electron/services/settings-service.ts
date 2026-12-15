import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import {
  requirePermission as requireContextPermission,
  type ActorContext,
} from './rbac-service'

export type SettingsMap = Record<string, unknown>

export const DEFAULT_SETTINGS: SettingsMap = {
  'restaurant.name': 'My Restaurant',
  'restaurant.details': {},
  'branch.name': 'Main Branch',
  'branch.code': 'BR1',
  'terminal.id': 'TERM-01',
  'localization.language': 'en',
  'localization.currency': 'LKR',
  'localization.dateFormat': 'DD/MM/YYYY',
  'localization.timezone': 'Asia/Colombo',
  'billing.taxEnabled': true,
  'billing.taxRate': 8,
  'billing.serviceChargeEnabled': true,
  'billing.serviceChargeRate': 10,
  'billing.cashRounding': 'none',
  'system.backupLocation': '',
  'kds.enabled': false,
  'kds.endpointUrl': '',
  'printer.receiptName': '',
  'printer.receiptFooter': '',
}

const ALLOWED = new Set(Object.keys(DEFAULT_SETTINGS))

function validate(key: string, value: unknown): void {
  switch (key) {
    case 'localization.language':
      if (!['en', 'si', 'ta'].includes(String(value))) {
        throw new AppError('VALIDATION_ERROR', 'Language must be English, Sinhala or Tamil.')
      }
      break
    case 'localization.currency':
      if (value !== 'LKR') {
        throw new AppError('VALIDATION_ERROR', 'Currency must be LKR.')
      }
      break
    case 'localization.dateFormat':
      if (value !== 'DD/MM/YYYY') {
        throw new AppError('VALIDATION_ERROR', 'Date format must be DD/MM/YYYY.')
      }
      break
    case 'localization.timezone':
      if (value !== 'Asia/Colombo') {
        throw new AppError('VALIDATION_ERROR', 'Timezone must be Asia/Colombo.')
      }
      break
    case 'billing.taxRate':
    case 'billing.serviceChargeRate':
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
        throw new AppError('VALIDATION_ERROR', 'Rate must be a number between 0 and 100.')
      }
      break
    case 'billing.taxEnabled':
    case 'billing.serviceChargeEnabled':
    case 'kds.enabled':
      if (typeof value !== 'boolean') {
        throw new AppError('VALIDATION_ERROR', 'This setting must be true or false.')
      }
      break
    case 'billing.cashRounding':
      if (!['none', 'up', 'down', 'nearest'].includes(String(value))) {
        throw new AppError('VALIDATION_ERROR', 'Unknown cash rounding option.')
      }
      break
    case 'restaurant.name':
    case 'branch.name':
    case 'terminal.id':
    case 'system.backupLocation':
    case 'kds.endpointUrl':
    case 'printer.receiptName':
    case 'printer.receiptFooter':
      if (typeof value !== 'string') {
        throw new AppError('VALIDATION_ERROR', 'This setting must be text.')
      }
      break
    case 'branch.code':
      if (typeof value !== 'string' || !/^[A-Za-z0-9]{2,8}$/.test(value.trim())) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Branch code must be 2 to 8 letters or digits, for example BR1.',
        )
      }
      break
    case 'restaurant.details':
      if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new AppError('VALIDATION_ERROR', 'Restaurant details must be an object.')
      }
      break
    default:
      throw new AppError('VALIDATION_ERROR', 'Unknown setting.')
  }
}

export function getSettings(): SettingsMap {
  const result: SettingsMap = { ...DEFAULT_SETTINGS }
  const rows = sqliteAdapter.query<{ key: string; value_json: string }>(
    'SELECT key, value_json FROM settings',
  )
  for (const row of rows) {
    try {
      result[row.key] = JSON.parse(row.value_json) as unknown
    } catch {
      // Keep the default when a stored value is corrupt.
    }
  }
  return result
}

export function updateSettings(
  changes: Record<string, unknown>,
  actor: ActorContext,
): SettingsMap {
  requireContextPermission(actor, 'settings.manage')
  if (typeof changes !== 'object' || changes === null || Array.isArray(changes)) {
    throw new AppError('VALIDATION_ERROR', 'Settings must be an object.')
  }

  const before = getSettings()
  const applied: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(changes)) {
    if (!ALLOWED.has(key)) {
      throw new AppError('VALIDATION_ERROR', `Unknown setting: ${key}`)
    }
    validate(key, value)
    applied[key] = value
  }

  sqliteAdapter.transaction(() => {
    for (const [key, value] of Object.entries(applied)) {
      sqliteAdapter.execute(
        `INSERT INTO settings (key, value_json, updated_at, updated_by)
         VALUES (?, ?, datetime('now'), ?)
         ON CONFLICT(key) DO UPDATE SET
           value_json = excluded.value_json,
           updated_at = excluded.updated_at,
           updated_by = excluded.updated_by`,
        [key, JSON.stringify(value), actor.userId],
      )
    }
  })

  recordAudit({
    userId: actor.userId,
    action: 'settings.updated',
    module: 'settings',
    recordRef: Object.keys(applied).join(','),
    before: Object.fromEntries(Object.keys(applied).map((key) => [key, before[key]])),
    after: applied,
  })
  return getSettings()
}
