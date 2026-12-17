import { useEffect, useState } from 'react'

import { usePolicies } from '../../hooks/usePolicies'
import { getElectronApi, unwrap } from '../../services/ipc'
import type { FeatureDefinition } from '../../types/electron-api'

interface AdminFeaturesProps {
  token: string
  canManage: boolean
}

export function AdminFeatures({ token, canManage }: AdminFeaturesProps) {
  const { policies } = usePolicies(token)
  const lockedByHeadOffice = policies.find((policy) => policy.key === 'features.manageLocal')?.enabled === false
  const [features, setFeatures] = useState<FeatureDefinition[] | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busyKey, setBusyKey] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const result = await getElectronApi().features.list(token)
        if (active) {
          setFeatures(unwrap(result))
          setError(null)
        }
      } catch (cause) {
        if (active) {
          setFeatures([])
          setError(cause instanceof Error ? cause.message : 'Unable to load features.')
        }
      }
    })()
    return () => {
      active = false
    }
  }, [token, reloadKey])

  const toggle = async (feature: FeatureDefinition, enabled: boolean) => {
    setBusyKey(feature.key)
    setError(null)
    setNotice(null)
    try {
      const updated = unwrap(await getElectronApi().features.set(token, feature.key, enabled))
      setFeatures((current) =>
        (current ?? []).map((item) => (item.key === updated.key ? updated : item)),
      )
      setNotice(`${updated.name} ${updated.enabled ? 'enabled' : 'disabled'}.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to change the feature.')
      setReloadKey((key) => key + 1)
    } finally {
      setBusyKey(null)
    }
  }

  const missingDependencies = (feature: FeatureDefinition): string[] =>
    feature.dependencies.filter(
      (dependency) => !(features ?? []).some((item) => item.key === dependency && item.enabled),
    )

  const blockedBy = (feature: FeatureDefinition): string[] =>
    (features ?? [])
      .filter((item) => item.enabled && item.dependencies.includes(feature.key))
      .map((item) => item.name)

  return (
    <section className="settings-section">
      <div className="settings-section-head">
        <h2>Feature access</h2>
        <p>
          Optional modules can be switched off per install. Core modules and modules that another
          enabled module depends on stay locked.
          {lockedByHeadOffice ? ' Controlled by head office.' : ''}
        </p>
      </div>
      <div className="settings-admin">
        {error ? <div className="settings-banner settings-banner-error" role="alert">{error}</div> : null}
        {notice ? <div className="settings-banner settings-banner-success" role="status">{notice}</div> : null}
        {features === null ? <div className="settings-empty">Loading features...</div> : null}

        {features !== null && features.length > 0 ? (
          <div className="settings-table-wrap">
            <table className="settings-table">
              <thead>
                <tr>
                  <th>Module</th>
                  <th>Type</th>
                  <th>Depends on</th>
                  <th>Enabled</th>
                </tr>
              </thead>
              <tbody>
                {features.map((feature) => {
                  const missing = missingDependencies(feature)
                  const dependants = blockedBy(feature)
                  const locked =
                    !canManage ||
                    lockedByHeadOffice ||
                    busyKey === feature.key ||
                    feature.classification === 'CORE' ||
                    (feature.enabled && dependants.length > 0) ||
                    (!feature.enabled && missing.length > 0)
                  return (
                    <tr key={feature.key}>
                      <td>{feature.name}</td>
                      <td>
                        <span className="settings-badge">{feature.classification}</span>
                      </td>
                      <td>
                        {feature.dependencies.length > 0 ? feature.dependencies.join(', ') : '—'}
                      </td>
                      <td>
                        <input
                          type="checkbox"
                          checked={feature.enabled}
                          disabled={locked}
                          aria-label={`${feature.name} enabled`}
                          onChange={(e) => void toggle(feature, e.target.checked)}
                        />
                        {locked && lockedByHeadOffice ? (
                          <span className="settings-field-desc">Controlled by head office</span>
                        ) : null}
                        {locked && !canManage ? (
                          <span className="settings-field-desc">Needs features.manage</span>
                        ) : null}
                        {locked && canManage && feature.enabled && dependants.length > 0 ? (
                          <span className="settings-field-desc">{dependants.join(', ')} depends on it</span>
                        ) : null}
                        {locked && canManage && !feature.enabled && missing.length > 0 ? (
                          <span className="settings-field-desc">Enable {missing.join(', ')} first</span>
                        ) : null}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </section>
  )
}
