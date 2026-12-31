import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'

import { getElectronApi, unwrap, usingBrowserMock } from '../../services/ipc'
import type { BranchView, PositionRecord, PublicUser, RoleInfo } from '../../types/electron-api'
import { roleLabel } from '../auth/access'
import '../rbac/rbac.css'

interface EmployeesPageProps {
  token: string | null
  permissions: string[]
}

interface FormState {
  id: number | null
  username: string
  fullName: string
  email: string
  phone: string
  employeeId: string
  branchId: string
  positionId: string
  employmentStatus: string
  password: string
  roleKeys: string[]
}

const EMPTY_FORM: FormState = {
  id: null,
  username: '',
  fullName: '',
  email: '',
  phone: '',
  employeeId: '',
  branchId: '',
  positionId: '',
  employmentStatus: 'active',
  password: '',
  roleKeys: [],
}

export function EmployeesPage({ token, permissions }: EmployeesPageProps) {
  const mock = usingBrowserMock()
  const canManage = mock || permissions.includes('users.manage')
  const [users, setUsers] = useState<PublicUser[]>([])
  const [roles, setRoles] = useState<RoleInfo[]>([])
  const [branches, setBranches] = useState<BranchView[]>([])
  const [positions, setPositions] = useState<PositionRecord[]>([])
  const [form, setForm] = useState<FormState | null>(null)
  const [search, setSearch] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [dropdownsBusy, setDropdownsBusy] = useState(false)
  const [dropdownsError, setDropdownsError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const branchNames = useMemo(() => new Map(branches.map((branch) => [branch.id, branch.name])), [branches])
  const positionNames = useMemo(() => new Map(positions.map((p) => [p.id, p.name])), [positions])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const api = getElectronApi()
        const userResult = unwrap(await api.auth.listUsers(token ?? ''))
        if (!active) return
        setUsers(userResult)
        setError(null)
      } catch (cause) {
        if (!active) return
        setError(cause instanceof Error ? cause.message : 'Unable to load employees.')
      }
    })()
    return () => {
      active = false
    }
  }, [token, reloadKey])

  useEffect(() => {
    let active = true
    void (async () => {
      setDropdownsBusy(true)
      setDropdownsError(null)
      try {
        const api = getElectronApi()

        // Load each dropdown independently so one failure doesn't block the others.
        const [
          roleResult,
          branchResult,
          positionResult,
        ] = await Promise.allSettled([
          canManage ? api.rbac.assignableRoles(token ?? '') : Promise.resolve({ ok: true as const, data: [] }),
          canManage ? api.branches.list(token ?? '') : Promise.resolve({ ok: true as const, data: [] }),
          canManage ? api.staff.positions.list(token ?? '') : Promise.resolve({ ok: true as const, data: [] }),
        ])

        if (!active) return

        if (roleResult.status === 'fulfilled' && roleResult.value.ok) {
          setRoles(roleResult.value.data)
        }
        if (branchResult.status === 'fulfilled' && branchResult.value.ok) {
          setBranches(branchResult.value.data)
        } else if (branchResult.status === 'rejected') {
          setDropdownsError(branchResult.reason instanceof Error
            ? branchResult.reason.message
            : 'Failed to load branches.')
        } else if (branchResult.value && !branchResult.value.ok) {
          setDropdownsError(branchResult.value.error || 'Failed to load branches.')
        }
        if (positionResult.status === 'fulfilled' && positionResult.value.ok) {
          setPositions(positionResult.value.data)
        } else if (positionResult.status === 'rejected') {
          setDropdownsError(positionResult.reason instanceof Error
            ? positionResult.reason.message
            : 'Failed to load positions.')
        } else if (positionResult.value && !positionResult.value.ok) {
          setDropdownsError(positionResult.value.error || 'Failed to load positions.')
        }
      } catch (cause) {
        setDropdownsError(cause instanceof Error ? cause.message : 'Failed to load dropdown data.')
      } finally {
        if (active) setDropdownsBusy(false)
      }
    })()
    return () => {
      active = false
    }
  }, [token, canManage, permissions, mock, reloadKey])

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return users
    return users.filter((user) =>
      [
        user.fullName,
        user.username,
        user.email ?? '',
        user.employeeId ?? '',
        branchNames.get(user.branchId ?? -1) ?? '',
        positionNames.get(user.positionId ?? -1) ?? '',
        ...user.roles.map(roleLabel),
      ].some((value) => value.toLowerCase().includes(term)),
    )
  }, [users, branchNames, positionNames, search])

  const openCreate = () => {
    setForm({
      ...EMPTY_FORM,
      branchId: branches.length === 1 ? String(branches[0]!.id) : '',
      positionId: '',
    })
    setError(null)
    setNotice(null)
  }

  const openEdit = (user: PublicUser) => {
    setForm({
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      email: user.email ?? '',
      phone: user.phone ?? '',
      employeeId: user.employeeId ?? '',
      branchId: user.branchId ? String(user.branchId) : '',
      positionId: user.positionId ? String(user.positionId) : '',
      employmentStatus: user.employmentStatus ?? 'active',
      password: '',
      roleKeys: user.roles,
    })
    setError(null)
    setNotice(null)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!form) return
    if (form.fullName.trim().length === 0) {
      setError('Full name is required.')
      return
    }
    if (form.id === null && form.username.trim().length < 3) {
      setError('Username must be at least 3 characters.')
      return
    }
    if (form.id === null && form.password.length < 8) {
      setError('Password must be at least 8 characters.')
      return
    }
    if (form.roleKeys.length === 0) {
      setError('Choose at least one role.')
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const api = getElectronApi()
      const branchId = form.branchId ? Number(form.branchId) : undefined
      const positionId = form.positionId ? Number(form.positionId) : undefined
      if (form.id === null) {
        unwrap(
          await api.auth.createUser(token ?? '', {
            username: form.username.trim(),
            fullName: form.fullName.trim(),
            email: form.email.trim() || undefined,
            phone: form.phone.trim() || undefined,
            employeeId: form.employeeId.trim() || undefined,
            employmentStatus: form.employmentStatus,
            branchId,
            positionId,
            password: form.password,
            roleKeys: form.roleKeys,
          }),
        )
        setNotice('Employee created.')
      } else {
        unwrap(
          await api.auth.updateUser(token ?? '', form.id, {
            fullName: form.fullName.trim(),
            email: form.email.trim(),
            phone: form.phone.trim(),
            employeeId: form.employeeId.trim(),
            employmentStatus: form.employmentStatus,
            branchId,
            positionId,
            roleKeys: form.roleKeys,
          }),
        )
        setNotice('Employee updated.')
      }
      setForm(null)
      setReloadKey((key) => key + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save the employee.')
    } finally {
      setBusy(false)
    }
  }

  const toggleActive = async (user: PublicUser) => {
    if (!canManage) return
    setBusy(true)
    setError(null)
    try {
      unwrap(await getElectronApi().auth.setUserActive(token ?? '', user.id, !user.isActive))
      setNotice(`${user.fullName || user.username} ${user.isActive ? 'deactivated' : 'activated'}.`)
      setReloadKey((key) => key + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update the employee.')
    } finally {
      setBusy(false)
    }
  }

  const resetPassword = async (user: PublicUser) => {
    if (!canManage) return
    const password = window.prompt(`New password for ${user.fullName || user.username} (at least 8 characters)`)
    if (!password) return
    setBusy(true)
    setError(null)
    try {
      unwrap(await getElectronApi().auth.resetPassword(token ?? '', user.id, password))
      setNotice(`Password reset for ${user.fullName || user.username}.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reset the password.')
    } finally {
      setBusy(false)
    }
  }

  const toggleRole = (key: string, checked: boolean) => {
    setForm((current) => {
      if (!current) return current
      return {
        ...current,
        roleKeys: checked
          ? [...current.roleKeys, key]
          : current.roleKeys.filter((item) => item !== key),
      }
    })
  }

  return (
    <div className="rbac-page">
      <header className="rbac-header">
        <div>
          <h1>Employees</h1>
          <p>Create employee accounts, assign roles and branches, and control sign-in.</p>
        </div>
        {canManage ? (
          <button type="button" className="rbac-btn rbac-btn-primary" onClick={openCreate}>
            New employee
          </button>
        ) : null}
      </header>

      {error ? <div className="rbac-banner rbac-banner-error" role="alert">{error}</div> : null}
      {notice ? <div className="rbac-banner rbac-banner-success" role="status">{notice}</div> : null}
      {dropdownsError ? (
        <div className="rbac-banner rbac-banner-error" role="alert">
          {dropdownsError}
        </div>
      ) : null}
      {dropdownsBusy ? (
        <div className="rbac-banner" role="status">Loading positions and branches…</div>
      ) : null}
      <div className="rbac-toolbar">
        <input
          type="search"
          placeholder="Search employees"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>

      <section className="rbac-card">
        <div className="rbac-table-wrap">
          <table className="rbac-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Username</th>
                <th>Position</th>
                <th>Roles</th>
                <th>Branch</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {filtered.map((user) => (
                <tr key={user.id}>
                  <td>
                    <strong>{user.fullName}</strong>
                    {user.employeeId ? <span className="rbac-muted"> · {user.employeeId}</span> : null}
                  </td>
                  <td>{user.username}</td>
                  <td>{positionNames.get(user.positionId ?? -1) ?? '—'}</td>
                  <td>{user.roles.map(roleLabel).join(', ') || 'No role'}</td>
                  <td>
                    {user.branchName ?? branchNames.get(user.branchId ?? -1) ?? (user.branchId ? `Branch ${user.branchId}` : 'Global')}
                  </td>
                  <td>
                    <span className={`rbac-pill${user.isActive ? ' is-active' : ' is-inactive'}`}>
                      {user.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="rbac-row-actions">
                    {canManage ? (
                      <>
                        <button type="button" className="rbac-btn" onClick={() => openEdit(user)}>
                          Edit
                        </button>
                        <button type="button" className="rbac-btn" disabled={busy} onClick={() => void toggleActive(user)}>
                          {user.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                        <button type="button" className="rbac-btn" disabled={busy} onClick={() => void resetPassword(user)}>
                          Reset password
                        </button>
                      </>
                    ) : null}
                  </td>
                </tr>
              ))}
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="rbac-empty-cell">No employees found.</td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </section>

      {form ? (
        <div className="rbac-dialog-backdrop" role="dialog" aria-modal="true" aria-label="Employee form">
          <form className="rbac-dialog" onSubmit={(event) => void submit(event)}>
            <div className="rbac-editor-head">
              <h2>{form.id === null ? 'New employee' : 'Edit employee'}</h2>
              <button type="button" className="rbac-btn" onClick={() => setForm(null)}>
                Close
              </button>
            </div>
            <div className="rbac-form-grid">
              <label>
                <span>Full name</span>
                <input type="text" value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} required />
              </label>
              <label>
                <span>Username</span>
                <input
                  type="text"
                  value={form.username}
                  disabled={form.id !== null}
                  onChange={(event) => setForm({ ...form, username: event.target.value })}
                  required
                />
              </label>
              <label>
                <span>Email</span>
                <input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
              </label>
              <label>
                <span>Phone</span>
                <input type="text" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
              </label>
              <label>
                <span>Employee ID</span>
                <input type="text" value={form.employeeId} onChange={(event) => setForm({ ...form, employeeId: event.target.value })} />
              </label>
              <label>
                <span>Branch</span>
                <select
                  value={form.branchId}
                  onChange={(event) => setForm({ ...form, branchId: event.target.value })}
                  disabled={!canManage || form.id !== null}
                >
                  <option value="">Default branch</option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id} disabled={!branch.isActive}>
                      {branch.name}{branch.isActive ? '' : ' (inactive)'}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Position</span>
                <select
                  value={form.positionId}
                  onChange={(event) => setForm({ ...form, positionId: event.target.value })}
                >
                  <option value="">None</option>
                  {positions.map((position) => (
                    <option key={position.id} value={position.id}>
                      {position.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Employment status</span>
                <select value={form.employmentStatus} onChange={(event) => setForm({ ...form, employmentStatus: event.target.value })}>
                  <option value="active">Active</option>
                  <option value="inactive">Inactive</option>
                  <option value="suspended">Suspended</option>
                </select>
              </label>
              {form.id === null ? (
                <label>
                  <span>Password</span>
                  <input type="password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required />
                </label>
              ) : null}
            </div>
            <fieldset className="rbac-roles-picker">
              <legend>Roles</legend>
              {roles.map((role) => (
                <label key={role.key} className="rbac-check">
                  <input
                    type="checkbox"
                    checked={form.roleKeys.includes(role.key)}
                    onChange={(event) => toggleRole(role.key, event.target.checked)}
                  />
                  <span>{roleLabel(role.key)}</span>
                </label>
              ))}
            </fieldset>
            <div className="rbac-form-actions">
              <button type="button" className="rbac-btn" onClick={() => setForm(null)}>
                Cancel
              </button>
              <button type="submit" className="rbac-btn rbac-btn-primary" disabled={busy}>
                {busy ? 'Saving...' : 'Save employee'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  )
}
