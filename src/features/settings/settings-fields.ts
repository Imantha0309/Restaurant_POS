import { parseDbTime } from '../tables/utils'

export type SettingsMap = Record<string, unknown>

export interface FieldDef {
  key: string
  label: string
  type: 'text' | 'number' | 'boolean' | 'select' | 'fixed'
  description?: string
  options?: Array<{ value: string; label: string }>
  min?: number
  max?: number
  step?: number
  /** Shown read-only when the backend only accepts one value. */
  fixedValue?: string
  required?: boolean
}

export interface SectionDef {
  title: string
  description: string
  fields: FieldDef[]
}

export const SECTIONS: SectionDef[] = [
  {
    title: 'Restaurant',
    description: 'Basic identity shown across receipts and the shell.',
    fields: [
      {
        key: 'restaurant.name',
        label: 'Restaurant name',
        type: 'text',
        required: true,
      },
      {
        key: 'branch.name',
        label: 'Branch name',
        type: 'text',
        required: true,
      },
      {
        key: 'branch.code',
        label: 'Branch code',
        type: 'text',
        description: '2-8 letters or digits. Receipts and orders are numbered BR1-TERM-01-000001.',
        required: true,
      },
    ],
  },
  {
    title: 'Localization',
    description: 'Language and the fixed regional values used for money and dates.',
    fields: [
      {
        key: 'localization.language',
        label: 'Language',
        type: 'select',
        options: [
          { value: 'en', label: 'English' },
          { value: 'si', label: 'Sinhala' },
          { value: 'ta', label: 'Tamil' },
        ],
      },
      {
        key: 'localization.currency',
        label: 'Currency',
        type: 'fixed',
        fixedValue: 'LKR',
        description: 'Sri Lankan rupees only in this release.',
      },
      {
        key: 'localization.dateFormat',
        label: 'Date format',
        type: 'fixed',
        fixedValue: 'DD/MM/YYYY',
        description: 'Fixed for this release.',
      },
      {
        key: 'localization.timezone',
        label: 'Timezone',
        type: 'fixed',
        fixedValue: 'Asia/Colombo',
        description: 'Fixed for this release.',
      },
    ],
  },
  {
    title: 'Billing & Tax',
    description: 'Tax, service charge and cash rounding used when a bill is closed.',
    fields: [
      { key: 'billing.taxEnabled', label: 'Enable tax', type: 'boolean' },
      { key: 'billing.taxRate', label: 'Tax rate (%)', type: 'number', min: 0, max: 100, step: 0.01 },
      { key: 'billing.serviceChargeEnabled', label: 'Enable service charge', type: 'boolean' },
      {
        key: 'billing.serviceChargeRate',
        label: 'Service charge rate (%)',
        type: 'number',
        min: 0,
        max: 100,
        step: 0.01,
      },
      {
        key: 'billing.cashRounding',
        label: 'Cash rounding',
        type: 'select',
        options: [
          { value: 'none', label: 'None' },
          { value: 'up', label: 'Round up' },
          { value: 'down', label: 'Round down' },
          { value: 'nearest', label: 'Nearest' },
        ],
      },
    ],
  },
  {
    title: 'Devices & Integrations',
    description: 'Terminal, kitchen display and receipt printer configuration.',
    fields: [
      {
        key: 'terminal.id',
        label: 'Terminal ID',
        type: 'text',
        description: 'Shown in the top bar and POS status.',
        required: true,
      },
      { key: 'kds.enabled', label: 'Enable KDS integration', type: 'boolean' },
      {
        key: 'kds.endpointUrl',
        label: 'KDS endpoint URL',
        type: 'text',
        description: 'HTTP/WS endpoint for kitchen display health checks.',
      },
      {
        key: 'printer.receiptName',
        label: 'Receipt printer name',
        type: 'text',
        description: 'Configured receipt printer name (Electron can match OS printers).',
      },
      {
        key: 'printer.receiptFooter',
        label: 'Receipt footer',
        type: 'text',
        description: 'Printed at the bottom of every receipt.',
      },
    ],
  },
  {
    title: 'Security',
    description: 'Screen lock and session protection.',
    fields: [
      {
        key: 'security.idleLockMinutes',
        label: 'Lock screen after (minutes)',
        type: 'number',
        description: 'The screen locks after this many minutes without activity.',
        min: 1,
        max: 120,
        step: 1,
      },
    ],
  },
  {
    title: 'Kitchen Display',
    description: 'Ticket timer limits shown on the kitchen screen.',
    fields: [
      {
        key: 'kitchen.warnMinutes',
        label: 'Warning after (minutes)',
        type: 'number',
        min: 1,
        max: 120,
        step: 1,
      },
      {
        key: 'kitchen.lateMinutes',
        label: 'Late after (minutes)',
        type: 'number',
        min: 1,
        max: 120,
        step: 1,
      },
    ],
  },
  {
    title: 'System',
    description: 'Operational system preferences.',
    fields: [
      {
        key: 'system.backupLocation',
        label: 'Backup location',
        type: 'text',
        description: 'Local folder path for backups. Leave empty to use the app data folder.',
      },
    ],
  },
]

const TEXT_LIMITS: Record<string, number> = {
  'restaurant.name': 120,
  'branch.name': 120,
  'terminal.id': 40,
  'system.backupLocation': 260,
  'kds.endpointUrl': 2048,
  'printer.receiptName': 120,
  'printer.receiptFooter': 200,
}

const REQUIRED_TEXT = new Set(['restaurant.name', 'branch.name', 'terminal.id'])

/**
 * Client-side mirror of electron/services/settings-service.ts. The main process
 * still validates everything; this only stops an obviously bad value from
 * being sent and gives the field a message to show.
 */
export function validateSetting(key: string, value: unknown): string | null {
  if (key in TEXT_LIMITS) {
    if (typeof value !== 'string') return 'Enter text.'
    const trimmed = value.trim()
    if (REQUIRED_TEXT.has(key) && trimmed.length === 0) return 'This field is required.'
    if (trimmed.length > TEXT_LIMITS[key]) return `Use at most ${TEXT_LIMITS[key]} characters.`
    if (key === 'kds.endpointUrl' && trimmed.length > 0 && !/^(https?|wss?):\/\/\S+$/i.test(trimmed)) {
      return 'Use a full http://, https://, ws:// or wss:// address.'
    }
    return null
  }

  switch (key) {
    case 'branch.code':
      if (typeof value !== 'string' || !/^[A-Za-z0-9]{2,8}$/.test(value.trim())) {
        return 'Use 2-8 letters or digits, for example BR1.'
      }
      return null
    case 'localization.language':
      return ['en', 'si', 'ta'].includes(String(value)) ? null : 'Choose a supported language.'
    case 'localization.currency':
      return value === 'LKR' ? null : 'Only LKR is supported.'
    case 'localization.dateFormat':
      return value === 'DD/MM/YYYY' ? null : 'Only DD/MM/YYYY is supported.'
    case 'localization.timezone':
      return value === 'Asia/Colombo' ? null : 'Only Asia/Colombo is supported.'
    case 'billing.taxRate':
    case 'billing.serviceChargeRate':
      if (typeof value !== 'number' || !Number.isFinite(value)) return 'Enter a number.'
      if (value < 0 || value > 100) return 'Use a rate between 0 and 100.'
      return null
    case 'billing.taxEnabled':
    case 'billing.serviceChargeEnabled':
    case 'kds.enabled':
      return typeof value === 'boolean' ? null : 'Choose on or off.'
    case 'billing.cashRounding':
      return ['none', 'up', 'down', 'nearest'].includes(String(value))
        ? null
        : 'Choose a rounding option.'
    case 'security.idleLockMinutes':
      if (typeof value !== 'number' || !Number.isInteger(value)) return 'Enter a whole number.'
      if (value < 1 || value > 120) return 'Use between 1 and 120 minutes.'
      return null
    case 'kitchen.warnMinutes':
    case 'kitchen.lateMinutes':
      if (typeof value !== 'number' || !Number.isInteger(value)) return 'Enter a whole number.'
      if (value < 1 || value > 120) return 'Use between 1 and 120 minutes.'
      return null
    default:
      return null
  }
}

export function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

export function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function asBool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatTimestamp(value: string): string {
  if (!value) return '—'
  const date = parseDbTime(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}
