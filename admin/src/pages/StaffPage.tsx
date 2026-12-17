import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { api, formatDate } from '../api'

interface BranchOption {
  id: string
  code: string
  name: string
}

interface StaffRow {
  uid: string
  branchId: string
  username: string
  fullName: string
  roleKeys: string[]
  isActive: boolean
  createdAt: string
}

export function StaffPage() {
  const [branches, setBranches] = useState<BranchOption[]>([])
  const [staff, setStaff] = useState<StaffRow[]>([])
  const [reloadKey, setReloadKey] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [branchId, setBranchId] = useState('')
  const [username, setUsername] = useState('')
  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const [branchResult, staffResult] = await Promise.all([
          api<{ branches: BranchOption[] }>('/v1/admin/branches'),
          api<{ staff: StaffRow[] }>('/v1/admin/staff'),
        ])
        if (!active) return
        setBranches(branchResult.branches)
        setStaff(staffResult.staff)
        setBranchId((current) => current || branchResult.branches[0]?.id || '')
        setError(null)
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load staff')
      }
    })()
    return () => {
      active = false
    }
  }, [reloadKey])

  const branchMap = useMemo(
    () => new Map(branches.map((branch) => [branch.id, branch])),
    [branches],
  )

  const createStaff = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await api('/v1/admin/staff', {
        method: 'POST',
        body: JSON.stringify({
          branchId,
          username,
          fullName,
          password,
          roleKeys: ['branch_manager'],
        }),
      })
      setUsername('')
      setFullName('')
      setPassword('')
      setNotice('Branch manager created. It reaches the branch at its next sync.')
      setReloadKey((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to create staff account')
    } finally {
      setBusy(false)
    }
  }

  const toggleActive = async (member: StaffRow) => {
    setError(null)
    setNotice(null)
    try {
      await api(`/v1/admin/staff/${encodeURIComponent(member.uid)}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !member.isActive }),
      })
      setNotice(
        member.isActive
          ? 'Account disabled. Active sessions end when the branch syncs.'
          : 'Account enabled.',
      )
      setReloadKey((value) => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update staff account')
    }
  }

  return (
    <section>
      <h2>Branch managers</h2>
      <p className="muted">
        Head office manager accounts sign in at their branch offline and cannot be edited by branch staff.
      </p>
      {error ? <div className="error">{error}</div> : null}
      {notice ? <div className="notice">{notice}</div> : null}

      <form className="card inline-form" onSubmit={(event) => void createStaff(event)}>
        <label>
          Branch
          <select value={branchId} onChange={(event) => setBranchId(event.target.value)}>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.code} — {branch.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Username
          <input value={username} onChange={(event) => setUsername(event.target.value)} />
        </label>
        <label>
          Full name
          <input value={fullName} onChange={(event) => setFullName(event.target.value)} />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="At least 8 characters"
          />
        </label>
        <button
          type="submit"
          disabled={busy || !branchId || !username.trim() || !fullName.trim() || password.length < 8}
        >
          Create manager
        </button>
      </form>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Branch</th>
              <th>Username</th>
              <th>Name</th>
              <th>Roles</th>
              <th>Status</th>
              <th>Created</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {staff.map((member) => (
              <tr key={member.uid}>
                <td>{branchMap.get(member.branchId)?.code ?? member.branchId}</td>
                <td>{member.username}</td>
                <td>{member.fullName}</td>
                <td>{member.roleKeys.join(', ')}</td>
                <td>{member.isActive ? 'Active' : 'Disabled'}</td>
                <td>{formatDate(member.createdAt)}</td>
                <td>
                  <button type="button" className="secondary" onClick={() => void toggleActive(member)}>
                    {member.isActive ? 'Disable' : 'Enable'}
                  </button>
                </td>
              </tr>
            ))}
            {staff.length === 0 ? (
              <tr>
                <td colSpan={7} className="muted">
                  No branch manager accounts yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </section>
  )
}
