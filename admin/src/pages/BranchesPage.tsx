import { useEffect, useState, type FormEvent } from 'react'
import { api, formatDate } from '../api'

interface BranchRow {
  id: string
  code: string
  name: string
  is_active: boolean
  created_at: string
  last_sync_at: string | null
  last_token_used_at: string | null
  active_tokens: number
}

export function BranchesPage() {
  const [branches, setBranches] = useState<BranchRow[]>([])
  const [reloadKey, setReloadKey] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const result = await api<{ branches: BranchRow[] }>('/v1/admin/branches')
        if (active) {
          setBranches(result.branches)
          setError(null)
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load branches')
      }
    })()
    return () => {
      active = false
    }
  }, [reloadKey])

  const createBranch = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = await api<{ branch: { code: string }; connectCode: string; expiresAt: string }>(
        '/v1/admin/branches',
        { method: 'POST', body: JSON.stringify({ code, name }) },
      )
      setCode('')
      setName('')
      setNotice(
        `Branch ${result.branch.code} created. One-time connect code: ${result.connectCode} (expires ${formatDate(result.expiresAt)})`,
      )
      setReloadKey((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to create branch')
    } finally {
      setBusy(false)
    }
  }

  const newCode = async (branch: BranchRow) => {
    setError(null)
    setNotice(null)
    try {
      const result = await api<{ connectCode: string; expiresAt: string }>(
        `/v1/admin/branches/${encodeURIComponent(branch.id)}/connect-code`,
        { method: 'POST' },
      )
      setNotice(
        `New one-time code for ${branch.code}: ${result.connectCode} (expires ${formatDate(result.expiresAt)})`,
      )
      setReloadKey((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to create connect code')
    }
  }

  const revoke = async (branch: BranchRow) => {
    if (!window.confirm(`Revoke all tills for ${branch.code}?`)) return
    setError(null)
    setNotice(null)
    try {
      await api(`/v1/admin/branches/${encodeURIComponent(branch.id)}/revoke`, { method: 'POST' })
      setNotice(`Revoked all tokens for ${branch.code}.`)
      setReloadKey((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to revoke branch')
    }
  }

  return (
    <section>
      <h2>Branches</h2>
      {error ? <div className="error">{error}</div> : null}
      {notice ? <div className="notice">{notice}</div> : null}

      <form className="card inline-form" onSubmit={(event) => void createBranch(event)}>
        <label>
          Branch code
          <input value={code} onChange={(event) => setCode(event.target.value)} placeholder="COLOMBO1" />
        </label>
        <label>
          Branch name
          <input value={name} onChange={(event) => setName(event.target.value)} placeholder="Colombo Fort" />
        </label>
        <button type="submit" disabled={busy || !code.trim() || !name.trim()}>
          Add branch
        </button>
      </form>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Code</th>
              <th>Name</th>
              <th>Status</th>
              <th>Last sync</th>
              <th>Active tills</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {branches.map((branch) => (
              <tr key={branch.id}>
                <td>{branch.code}</td>
                <td>{branch.name}</td>
                <td>{branch.is_active ? 'Active' : 'Revoked'}</td>
                <td>{formatDate(branch.last_sync_at)}</td>
                <td>{branch.active_tokens}</td>
                <td className="actions">
                  <button type="button" className="secondary" onClick={() => void newCode(branch)}>
                    New connect code
                  </button>
                  <button type="button" className="danger" onClick={() => void revoke(branch)}>
                    Revoke
                  </button>
                </td>
              </tr>
            ))}
            {branches.length === 0 ? (
              <tr>
                <td colSpan={6} className="muted">
                  No branches yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  )
}
