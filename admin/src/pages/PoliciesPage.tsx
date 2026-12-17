import { useEffect, useState } from 'react'
import { api } from '../api'

interface PolicyDefinition {
  key: string
  label: string
  description: string
  defaultEnabled: boolean
}

interface BranchPolicies {
  id: string
  code: string
  name: string
  overrides: Record<string, boolean>
  policies: Record<string, boolean>
}

interface PoliciesResponse {
  definitions: PolicyDefinition[]
  defaults: Record<string, boolean>
  branches: BranchPolicies[]
}

function overrideValue(branch: BranchPolicies, key: string): string {
  if (!(key in branch.overrides)) return ''
  return branch.overrides[key] ? 'true' : 'false'
}

export function PoliciesPage() {
  const [data, setData] = useState<PoliciesResponse | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const result = await api<PoliciesResponse>('/v1/admin/policies')
        if (active) {
          setData(result)
          setError(null)
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load permissions')
      }
    })()
    return () => {
      active = false
    }
  }, [reloadKey])

  const setDefault = async (key: string, enabled: boolean) => {
    setError(null)
    setNotice(null)
    try {
      await api(`/v1/admin/policy-defaults/${encodeURIComponent(key)}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      })
      setNotice('Default updated and sent to branches at their next sync.')
      setReloadKey((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update default')
    }
  }

  const setBranchOverride = async (branchId: string, key: string, value: string) => {
    setError(null)
    setNotice(null)
    const enabled = value === '' ? null : value === 'true'
    try {
      await api(`/v1/admin/policies/${encodeURIComponent(branchId)}/${encodeURIComponent(key)}`, {
        method: 'PUT',
        body: JSON.stringify({ enabled }),
      })
      setNotice(value === '' ? 'Branch now uses the default.' : 'Branch override saved.')
      setReloadKey((current) => current + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update branch policy')
    }
  }

  if (!data) {
    return (
      <section>
        <h2>Permissions</h2>
        {error ? <div className="error">{error}</div> : <p className="muted">Loading...</p>}
      </section>
    )
  }

  return (
    <section>
      <h2>Permissions</h2>
      <p className="muted">
        Each switch can use the default or be set for one branch. Branches enforce their copy offline
        after their next sync.
      </p>
      {error ? <div className="error">{error}</div> : null}
      {notice ? <div className="notice">{notice}</div> : null}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Branch</th>
              {data.definitions.map((definition) => (
                <th key={definition.key} title={definition.description}>
                  {definition.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="default-row">
              <td>
                <strong>Default (all branches)</strong>
              </td>
              {data.definitions.map((definition) => (
                <td key={definition.key}>
                  <label className="checkbox">
                    <input
                      type="checkbox"
                      checked={data.defaults[definition.key] === true}
                      onChange={(event) => void setDefault(definition.key, event.target.checked)}
                    />
                    {data.defaults[definition.key] ? 'On' : 'Off'}
                  </label>
                </td>
              ))}
            </tr>
            {data.branches.map((branch) => (
              <tr key={branch.id}>
                <td>
                  <strong>{branch.code}</strong>
                  <div className="muted">{branch.name}</div>
                </td>
                {data.definitions.map((definition) => (
                  <td key={definition.key}>
                    <select
                      value={overrideValue(branch, definition.key)}
                      aria-label={`${branch.code} ${definition.label}`}
                      onChange={(event) =>
                        void setBranchOverride(branch.id, definition.key, event.target.value)
                      }
                    >
                      <option value="">Default ({data.defaults[definition.key] ? 'On' : 'Off'})</option>
                      <option value="true">On</option>
                      <option value="false">Off</option>
                    </select>
                    <div className="muted small">
                      Effective: {branch.policies[definition.key] ? 'On' : 'Off'}
                    </div>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
