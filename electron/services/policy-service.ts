import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'

export const POLICY_KEYS = [
  'menu.markSoldOut',
  'menu.addLocalItems',
  'menu.editLocalItems',
  'menu.overridePrices',
  'staff.manageLocal',
  'billing.overrideRates',
  'features.manageLocal',
] as const

export type PolicyKey = (typeof POLICY_KEYS)[number]

export interface PolicyDefinition {
  key: PolicyKey
  label: string
  description: string
  defaultEnabled: boolean
}

export const POLICY_DEFINITIONS: PolicyDefinition[] = [
  {
    key: 'menu.markSoldOut',
    label: 'Mark items sold out',
    description: 'Allow this branch to mark menu items as sold out.',
    defaultEnabled: true,
  },
  {
    key: 'menu.addLocalItems',
    label: 'Add local menu items',
    description: 'Allow this branch to add items that exist only in this branch.',
    defaultEnabled: false,
  },
  {
    key: 'menu.editLocalItems',
    label: 'Edit local menu items',
    description: 'Allow this branch to edit or archive its own local menu items.',
    defaultEnabled: false,
  },
  {
    key: 'menu.overridePrices',
    label: 'Override menu prices',
    description: 'Allow this branch to change the selling price of a head office item.',
    defaultEnabled: false,
  },
  {
    key: 'staff.manageLocal',
    label: 'Manage local staff',
    description: 'Allow this branch to create and disable its own staff accounts.',
    defaultEnabled: true,
  },
  {
    key: 'billing.overrideRates',
    label: 'Override tax and charges',
    description: 'Allow this branch to change tax, service charge and cash rounding.',
    defaultEnabled: false,
  },
  {
    key: 'features.manageLocal',
    label: 'Manage local features',
    description: 'Allow this branch to turn optional features on or off.',
    defaultEnabled: false,
  },
]

export const POLICY_DEFAULTS: Record<PolicyKey, boolean> = Object.fromEntries(
  POLICY_DEFINITIONS.map((definition) => [definition.key, definition.defaultEnabled]),
) as Record<PolicyKey, boolean>

export interface PolicyView extends PolicyDefinition {
  enabled: boolean
  source: 'branch' | 'default' | 'unconnected'
  lockedByHeadOffice: boolean
}

function isPolicyKey(key: string): key is PolicyKey {
  return (POLICY_KEYS as readonly string[]).includes(key)
}

/** True once this PC has connected to a head-office server. */
export function isBranchConnected(): boolean {
  try {
    const row = sqliteAdapter.queryOne<{ branch_id: string | null }>(
      'SELECT branch_id FROM sync_connection WHERE id = 1',
    )
    return Boolean(row?.branch_id)
  } catch {
    return false
  }
}

export function isPolicyEnabled(key: PolicyKey): boolean {
  if (!isPolicyKey(key)) return false
  if (!isBranchConnected()) return true
  const row = sqliteAdapter.queryOne<{ enabled: number }>(
    'SELECT enabled FROM branch_policies WHERE key = ?',
    [key],
  )
  if (row) return row.enabled === 1
  return POLICY_DEFAULTS[key] ?? false
}

/** Write operations call this so head-office switches are enforced offline. */
export function assertPolicy(key: PolicyKey): void {
  if (!isPolicyEnabled(key)) {
    const definition = POLICY_DEFINITIONS.find((item) => item.key === key)
    throw new AppError(
      'POLICY_DISABLED',
      `Controlled by head office: ${definition?.label ?? key} is turned off for this branch.`,
    )
  }
}

export function listPolicies(): PolicyView[] {
  const connected = isBranchConnected()
  const rows = connected
    ? sqliteAdapter.query<{ key: string; enabled: number }>('SELECT key, enabled FROM branch_policies')
    : []
  const stored = new Map(rows.map((row) => [row.key, row.enabled === 1]))
  return POLICY_DEFINITIONS.map((definition) => {
    const hasBranchValue = stored.has(definition.key)
    const enabled = !connected
      ? true
      : hasBranchValue
        ? stored.get(definition.key) === true
        : definition.defaultEnabled
    return {
      ...definition,
      enabled,
      source: !connected ? 'unconnected' : hasBranchValue ? 'branch' : 'default',
      lockedByHeadOffice: connected && !enabled,
    }
  })
}

export function effectivePolicyMap(): Record<PolicyKey, boolean> {
  const connected = isBranchConnected()
  const stored = new Map(
    connected
      ? sqliteAdapter
          .query<{ key: string; enabled: number }>('SELECT key, enabled FROM branch_policies')
          .map((row) => [row.key, row.enabled === 1])
      : [],
  )
  const out = {} as Record<PolicyKey, boolean>
  for (const key of POLICY_KEYS) {
    out[key] = !connected ? true : stored.has(key) ? stored.get(key) === true : POLICY_DEFAULTS[key]
  }
  return out
}

/** Used while applying a pulled page (sync_state.applying = 1). */
export function replacePoliciesFromSync(policies: Record<string, unknown>): void {
  for (const key of POLICY_KEYS) {
    if (typeof policies[key] !== 'boolean') continue
    sqliteAdapter.execute(
      `INSERT INTO branch_policies (key, enabled) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET enabled = excluded.enabled`,
      [key, policies[key] ? 1 : 0],
    )
  }
}
