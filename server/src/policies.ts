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

export const POLICY_DEFINITIONS: Array<{
  key: PolicyKey
  label: string
  description: string
  defaultEnabled: boolean
}> = [
  { key: 'menu.markSoldOut', label: 'Mark items sold out', description: 'Allow this branch to mark menu items as sold out.', defaultEnabled: true },
  { key: 'menu.addLocalItems', label: 'Add local menu items', description: 'Allow this branch to add items that exist only in this branch.', defaultEnabled: false },
  { key: 'menu.editLocalItems', label: 'Edit local menu items', description: 'Allow this branch to edit or archive its own local menu items.', defaultEnabled: false },
  { key: 'menu.overridePrices', label: 'Override menu prices', description: 'Allow this branch to change the selling price of a head office item.', defaultEnabled: false },
  { key: 'staff.manageLocal', label: 'Manage local staff', description: 'Allow this branch to create and disable its own staff accounts.', defaultEnabled: true },
  { key: 'billing.overrideRates', label: 'Override tax and charges', description: 'Allow this branch to change tax, service charge and cash rounding.', defaultEnabled: false },
  { key: 'features.manageLocal', label: 'Manage local features', description: 'Allow this branch to turn optional features on or off.', defaultEnabled: false },
]

export const POLICY_DEFAULTS: Record<PolicyKey, boolean> = Object.fromEntries(
  POLICY_DEFINITIONS.map((item) => [item.key, item.defaultEnabled]),
) as Record<PolicyKey, boolean>

export function isPolicyKey(value: unknown): value is PolicyKey {
  return typeof value === 'string' && (POLICY_KEYS as readonly string[]).includes(value)
}

export interface PolicyAwareDb {
  query: <R = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<{ rows: R[] }>
}

async function readPolicies(
  db: PolicyAwareDb,
  branchId: string | null,
): Promise<Record<string, Record<PolicyKey, boolean>>> {
  const defaults = await db.query<{ key: string; enabled: boolean }>('SELECT key, enabled FROM policy_defaults')
  const overrides =
    branchId === null
      ? await db.query<{ branch_id: string; key: string; enabled: boolean }>(
          'SELECT branch_id, key, enabled FROM branch_policies',
        )
      : await db.query<{ branch_id: string; key: string; enabled: boolean }>(
          'SELECT branch_id, key, enabled FROM branch_policies WHERE branch_id = $1',
          [branchId],
        )
  const defaultMap = new Map(defaults.rows.map((row) => [row.key, row.enabled]))
  const overrideMap = new Map<string, Map<string, boolean>>()
  for (const row of overrides.rows) {
    const branchOverrides = overrideMap.get(row.branch_id) ?? new Map<string, boolean>()
    branchOverrides.set(row.key, row.enabled)
    overrideMap.set(row.branch_id, branchOverrides)
  }
  const branches =
    branchId === null
      ? (await db.query<{ id: string }>('SELECT id FROM branches ORDER BY id')).rows.map((row) => row.id)
      : [branchId]
  const result: Record<string, Record<PolicyKey, boolean>> = {}
  for (const id of branches) {
    const branchOverrides = overrideMap.get(id)
    const out = {} as Record<PolicyKey, boolean>
    for (const key of POLICY_KEYS) {
      const override = branchOverrides?.get(key)
      if (override !== undefined) out[key] = override === true
      else if (defaultMap.has(key)) out[key] = defaultMap.get(key) === true
      else out[key] = POLICY_DEFAULTS[key]
    }
    result[id] = out
  }
  return result
}

/** Effective value = branch override if present, otherwise the default. */
export async function effectivePolicies(db: PolicyAwareDb, branchId: string): Promise<Record<PolicyKey, boolean>> {
  const all = await readPolicies(db, branchId)
  return all[branchId] ?? ({} as Record<PolicyKey, boolean>)
}

/** Emit one policy snapshot per branch in a single bulk insert (no query in a loop). */
export async function emitPoliciesForAllBranches(db: PolicyAwareDb): Promise<void> {
  const all = await readPolicies(db, null)
  const branchIds = Object.keys(all)
  if (branchIds.length === 0) return
  const uids = branchIds.map((id) => `policies:${id}`)
  const payloads = branchIds.map((id) => JSON.stringify({ policies: all[id] }))
  await db.query(
    `INSERT INTO sync_changes (branch_id, kind, uid, op, data)
     SELECT branch_id, 'policies', uid, 'upsert', payload::jsonb
       FROM unnest($1::text[], $2::text[], $3::text[]) AS t(branch_id, uid, payload)`,
    [branchIds, uids, payloads],
  )
}

/** Store a pull-stream change. branchId null means all branches receive it. */
export async function addSyncChange(
  db: PolicyAwareDb,
  branchId: string | null,
  kind: string,
  uid: string,
  data: Record<string, unknown> | null,
  op: 'upsert' | 'delete' = 'upsert',
): Promise<void> {
  await db.query(
    `INSERT INTO sync_changes (branch_id, kind, uid, op, data) VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [branchId, kind, uid, op, data === null ? null : JSON.stringify(data)],
  )
}

export async function emitPoliciesForBranch(db: PolicyAwareDb, branchId: string): Promise<Record<PolicyKey, boolean>> {
  const policies = await effectivePolicies(db, branchId)
  await addSyncChange(db, branchId, 'policies', `policies:${branchId}`, { policies })
  return policies
}

export async function emitSettingsSnapshot(db: PolicyAwareDb): Promise<void> {
  const rows = await db.query<{ key: string; value_json: unknown }>('SELECT key, value_json FROM head_office_settings')
  const settings: Record<string, unknown> = {}
  for (const row of rows.rows) settings[row.key] = row.value_json
  await addSyncChange(db, null, 'settings', 'head_office_settings', { settings })
}

export async function emitFeaturesForBranch(db: PolicyAwareDb, branchId: string): Promise<void> {
  const rows = await db.query<{ key: string; enabled: boolean }>(
    'SELECT key, enabled FROM branch_features WHERE branch_id = $1',
    [branchId],
  )
  const features: Record<string, boolean> = {}
  for (const row of rows.rows) features[row.key] = row.enabled === true
  await addSyncChange(db, branchId, 'features', `features:${branchId}`, { features })
}

/**
 * A branch may upload a change if the policy is currently on, or if the policy
 * was turned off after the branch last pulled (offline work done before it knew).
 */
export async function isUploadAllowed(
  db: PolicyAwareDb,
  branchId: string,
  key: PolicyKey,
  pullCursor: number,
): Promise<boolean> {
  const policies = await effectivePolicies(db, branchId)
  if (policies[key]) return true
  if (!Number.isFinite(pullCursor) || pullCursor <= 0) return false
  const rows = await db.query<{ seq: string | number }>(
    `SELECT seq FROM sync_changes
      WHERE kind = 'policies'
        AND (branch_id IS NULL OR branch_id = $1)
        AND data -> 'policies' ->> $2 = 'false'
      ORDER BY seq DESC
      LIMIT 1`,
    [branchId, key],
  )
  const latestOff = rows.rows[0]
  if (!latestOff) {
    // Policy was never explicitly switched off in the pull stream: treat as off now.
    return false
  }
  return pullCursor < Number(latestOff.seq)
}
