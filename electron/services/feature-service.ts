import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { assertPolicy } from './policy-service'
import {
  requirePermission as requireContextPermission,
  type ActorContext,
} from './rbac-service'

export type FeatureClassification = 'CORE' | 'OPTIONAL'

export interface FeatureDefinition {
  key: string
  name: string
  classification: FeatureClassification
  enabled: boolean
  dependencies: string[]
}

interface FeatureRow {
  key: string
  name: string
  classification: FeatureClassification
  enabled: number
  dependencies_json: string
}

function toDefinition(row: FeatureRow): FeatureDefinition {
  let dependencies: string[] = []
  try {
    const parsed: unknown = JSON.parse(row.dependencies_json)
    if (Array.isArray(parsed)) {
      dependencies = parsed.filter((item): item is string => typeof item === 'string')
    }
  } catch {
    dependencies = []
  }
  return {
    key: row.key,
    name: row.name,
    classification: row.classification,
    enabled: row.enabled === 1,
    dependencies,
  }
}

export function listFeatures(): FeatureDefinition[] {
  return sqliteAdapter
    .query<FeatureRow>('SELECT * FROM feature_definitions ORDER BY key')
    .map(toDefinition)
}

export function isFeatureEnabled(key: string): boolean {
  const row = sqliteAdapter.queryOne<{ enabled: number }>(
    'SELECT enabled FROM feature_definitions WHERE key = ?',
    [key],
  )
  return row?.enabled === 1
}

/** Write operations call this so data belonging to a disabled feature stays read-only. */
export function assertFeatureWritable(key: string): void {
  if (!isFeatureEnabled(key)) {
    throw new AppError('FEATURE_DISABLED', `The "${key}" feature is currently disabled.`)
  }
}

function assertDependenciesEnabled(definition: FeatureDefinition, enabledKeys: Set<string>): void {
  for (const dependency of definition.dependencies) {
    if (!enabledKeys.has(dependency)) {
      throw new AppError(
        'DEPENDENCY_REQUIRED',
        `"${definition.name}" requires "${dependency}" to be enabled first.`,
      )
    }
  }
}

export function setFeatureEnabled(
  key: string,
  enabled: boolean,
  actor: ActorContext,
): FeatureDefinition {
  requireContextPermission(actor, 'features.manage')
  assertPolicy('features.manageLocal')

  const features = listFeatures()
  const target = features.find((feature) => feature.key === key)
  if (!target) {
    throw new AppError('NOT_FOUND', 'Unknown feature.')
  }
  if (target.classification === 'CORE' && !enabled) {
    throw new AppError('CORE_FEATURE', 'Core features cannot be disabled.')
  }

  const enabledKeys = new Set(features.filter((feature) => feature.enabled).map((f) => f.key))

  if (enabled) {
    assertDependenciesEnabled(target, enabledKeys)
  } else {
    const blocking = features.filter(
      (feature) => feature.enabled && feature.dependencies.includes(key),
    )
    if (blocking.length > 0) {
      throw new AppError(
        'DEPENDENCY_BLOCKED',
        `Cannot disable "${target.name}" because ${blocking.map((f) => f.name).join(', ')} depends on it.`,
      )
    }
  }

  sqliteAdapter.execute(
    `UPDATE feature_definitions
        SET enabled = ?, updated_at = datetime('now')
      WHERE key = ?`,
    [enabled ? 1 : 0, key],
  )
  recordAudit({
    userId: actor.userId,
    action: enabled ? 'feature.enabled' : 'feature.disabled',
    module: 'feature_flags',
    recordRef: `feature:${key}`,
    before: { enabled: target.enabled },
    after: { enabled },
  })
  return { ...target, enabled }
}

export function applyPreset(presetKey: string, actor: ActorContext): FeatureDefinition[] {
  requireContextPermission(actor, 'features.manage')
  assertPolicy('features.manageLocal')

  const preset = sqliteAdapter.queryOne<{ key: string; name: string }>(
    'SELECT key, name FROM preset_definitions WHERE key = ?',
    [presetKey],
  )
  if (!preset) {
    throw new AppError('NOT_FOUND', 'Unknown preset.')
  }

  const features = listFeatures()
  const presetFeatures = new Set(
    sqliteAdapter
      .query<{ feature_key: string }>(
        'SELECT feature_key FROM preset_features WHERE preset_key = ? AND enabled = 1',
        [presetKey],
      )
      .map((row) => row.feature_key),
  )
  const finalEnabled = new Set(
    features.filter((f) => f.classification === 'CORE' || presetFeatures.has(f.key)).map((f) => f.key),
  )

  for (const feature of features) {
    if (finalEnabled.has(feature.key)) {
      assertDependenciesEnabled(feature, finalEnabled)
    }
  }

  sqliteAdapter.transaction(() => {
    for (const feature of features) {
      sqliteAdapter.execute(
        `UPDATE feature_definitions
            SET enabled = ?, updated_at = datetime('now')
          WHERE key = ?`,
        [finalEnabled.has(feature.key) ? 1 : 0, feature.key],
      )
    }
  })
  recordAudit({
    userId: actor.userId,
    action: 'feature.preset_applied',
    module: 'feature_flags',
    recordRef: `preset:${presetKey}`,
    after: { preset: preset.name, enabled: [...finalEnabled] },
  })
  return listFeatures()
}

export function listPresets(): Array<{ key: string; name: string; description: string | null }> {
  return sqliteAdapter.query<{ key: string; name: string; description: string | null }>(
    'SELECT key, name, description FROM preset_definitions ORDER BY key',
  )
}
