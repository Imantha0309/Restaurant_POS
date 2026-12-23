import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

import { usePolicies } from '../../hooks/usePolicies'
import { PinPad } from '../../components/common/PinPad'
import { getElectronApi, unwrap } from '../../services/ipc'
import type { PublicUser, RoleInfo } from '../../types/electron-api'

interface AdminUsersProps {
  token: string
  canManage: boolean
}

const EMPTY_FORM = { username: '', fullName: '', email: '', password: '', roleKeys: [] as string[] }

export function AdminUsers({ token, canManage }: AdminUsersProps) {
  const { policies } = usePolicies(token)
  const lockedByHeadOffice = policies.find((policy) => policy.key === 'staff.manageLocal')?.enabled === false
  const canEditStaff = canManage && !lockedByHeadOffice
  const [users, setUsers] = useState<PublicUser[] | null>(null)
  const [roles, setRoles] = useState<RoleInfo[] | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [draft, setDraft] = useState(EMPTY_FORM)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [pinFor, setPinFor] = useState<PublicUser | null>(null)
  const [pinDraft, setPinDraft] = useState('')
  const [pinSaving, setPinSaving] = useState(false)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const result = await getElectronApi().auth.listUsers(token)
        if (active) {
          setUsers(unwrap(result))
          setError(null)
        }
      } catch (cause) {
        if (active) {
          setUsers([])
          setError(cause instanceof Error ? cause.message : 'Unable to load users.')
        }
      }
    })()
    return () => {
      active = false
    }
  }, [token, reloadKey])

  useEffect(() => {
    let active = true
    if (!canManage) return () => { active = false }
    void (async () => {
      try {
        const result = await getElectronApi().rbac.assignableRoles(token)
        if (active) setRoles(unwrap(result))
      } catch {
        // Without users.manage the create form falls back to "ask an owner".
        if (active) setRoles([])
      }
    })()
    return () => {
      active = false
    }
  }, [token, canManage])

  const toggleActive = async (user: PublicUser) => {
    setBusyId(user.id)
    setError(null)
    setNotice(null)
    try {
      const updated = unwrap(
        await getElectronApi().auth.setUserActive(token, user.id, !user.isActive),
      )
      setUsers((current) => (current ?? []).map((item) => (item.id === updated.id ? updated : item)))
      setNotice(`${updated.fullName || updated.username} ${updated.isActive ? 'reactivated' : 'deactivated'}.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update the user.')
    } finally {
      setBusyId(null)
    }
  }

  const savePin = async () => {
    if (!pinFor) return
    setPinSaving(true)
    setError(null)
    setNotice(null)
    try {
      unwrap(await getElectronApi().auth.setPin(token, pinFor.id, pinDraft))
      setNotice(`Temporary PIN set for ${pinFor.fullName || pinFor.username}. They must change it at first sign-in.`)
      setPinFor(null)
      setPinDraft('')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to set the PIN.')
    } finally {
      setPinSaving(false)
    }
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setFormError(null)
    if (draft.username.trim().length < 3) {
      setFormError('Username must be at least 3 characters.')
      return
    }
    if (draft.fullName.trim().length === 0) {
      setFormError('Full name is required.')
      return
    }
    if (draft.password.length < 8) {
      setFormError('Password must be at least 8 characters.')
      return
    }
    if (draft.roleKeys.length === 0) {
      setFormError('Choose at least one role.')
      return
    }

    setSaving(true)
    try {
      unwrap(
        await getElectronApi().auth.createUser(token, {
          username: draft.username.trim(),
          fullName: draft.fullName.trim(),
          email: draft.email.trim() || undefined,
          password: draft.password,
          roleKeys: draft.roleKeys,
        }),
      )
      setDraft(EMPTY_FORM)
      setFormOpen(false)
      setNotice('User created.')
      setReloadKey((key) => key + 1)
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : 'Unable to create the user.')
    } finally {
      setSaving(false)
    }
  }

  const toggleRole = (roleKey: string, checked: boolean) => {
    setDraft((current) => ({
      ...current,
      roleKeys: checked
        ? [...current.roleKeys, roleKey]
        : current.roleKeys.filter((key) => key !== roleKey),
    }))
  }

  const rolesAvailable = (roles?.length ?? 0) > 0

  return (
    <section className="settings-section">
      <div className="settings-section-head">
        <h2>Users</h2>
        <p>
          Staff accounts, their roles, and whether they can sign in.
          {lockedByHeadOffice ? ' Controlled by head office.' : ''}
        </p>
      </div>
      <div className="settings-admin">
        {error ? <div className="settings-banner settings-banner-error" role="alert">{error}</div> : null}
        {notice ? <div className="settings-banner settings-banner-success" role="status">{notice}</div> : null}

        <div className="settings-toolbar">
          <span className="settings-toolbar-meta">
            {users === null ? 'Loading users...' : `${users.length} account${users.length === 1 ? '' : 's'}`}
          </span>
          {canEditStaff ? (
            <button
              type="button"
              className="settings-btn"
              onClick={() => {
                setFormError(null)
                setFormOpen((open) => !open)
              }}
            >
              {formOpen ? 'Close form' : 'Add user'}
            </button>
          ) : lockedByHeadOffice ? (
            <span className="settings-field-desc">Controlled by head office</span>
          ) : null}
        </div>

        {formOpen && canEditStaff ? (
          <form className="settings-form" onSubmit={(event) => void submit(event)}>
            <div className="settings-form-grid">
              <label className="settings-field">
                <span className="settings-field-label">Username</span>
                <input
                  type="text"
                  value={draft.username}
                  onChange={(e) => setDraft((current) => ({ ...current, username: e.target.value }))}
                />
              </label>
              <label className="settings-field">
                <span className="settings-field-label">Full name</span>
                <input
                  type="text"
                  value={draft.fullName}
                  onChange={(e) => setDraft((current) => ({ ...current, fullName: e.target.value }))}
                />
              </label>
              <label className="settings-field">
                <span className="settings-field-label">Email (optional)</span>
                <input
                  type="email"
                  value={draft.email}
                  onChange={(e) => setDraft((current) => ({ ...current, email: e.target.value }))}
                  placeholder="staff@example.com"
                />
              </label>
              <label className="settings-field">
                <span className="settings-field-label">Password</span>
                <input
                  type="password"
                  value={draft.password}
                  onChange={(e) => setDraft((current) => ({ ...current, password: e.target.value }))}
                />
              </label>
            </div>
            <div className="settings-role-list">
              <span className="settings-field-label">Roles</span>
              {rolesAvailable ? (
                (roles ?? []).map((role) => (
                  <label key={role.key} className="settings-role">
                    <input
                      type="checkbox"
                      checked={draft.roleKeys.includes(role.key)}
                      onChange={(e) => toggleRole(role.key, e.target.checked)}
                    />
                    <span>{role.name}</span>
                  </label>
                ))
              ) : (
                <span className="settings-field-desc">
                  Roles are not available for your sign-in. Ask an owner to create the account and
                  assign a role.
                </span>
              )}
            </div>
            {formError ? <div className="settings-banner settings-banner-error" role="alert">{formError}</div> : null}
            <div className="settings-form-actions">
              <button type="submit" className="settings-btn settings-btn-primary" disabled={saving || !rolesAvailable}>
                {saving ? 'Creating...' : 'Create user'}
              </button>
            </div>
          </form>
        ) : null}

        {users !== null && users.length === 0 ? (
          <div className="settings-empty">No user accounts yet.</div>
        ) : null}

        {users !== null && users.length > 0 ? (
          <div className="settings-table-wrap">
            <table className="settings-table">
              <thead>
                <tr>
                  <th>Username</th>
                  <th>Full name</th>
                  <th>Email</th>
                  <th>Roles</th>
                  <th>Status</th>
                  {canManage ? <th aria-label="Actions" /> : null}
                </tr>
              </thead>
              <tbody>
                {users.map((user) => (
                  <tr key={user.id}>
                    <td>{user.username}</td>
                    <td>{user.fullName}</td>
                    <td>{user.email ?? '—'}</td>
                    <td>{user.roles.length > 0 ? user.roles.join(', ') : '—'}</td>
                    <td>
                      <span className={user.isActive ? 'settings-badge settings-badge-on' : 'settings-badge'}>
                        {user.isActive ? 'Active' : 'Inactive'}
                      </span>
                      {user.origin === 'head_office' ? (
                        <span className="settings-field-desc"> Head office</span>
                      ) : null}
                      {user.renameRequired && user.pendingUsername ? (
                        <span className="settings-field-desc"> Rename needed (was {user.pendingUsername})</span>
                      ) : null}
                    </td>
                    {canManage ? (
                      <td>
                        <button
                          type="button"
                          className="settings-btn settings-btn-ghost"
                          disabled={busyId === user.id || !canEditStaff || user.origin === 'head_office'}
                          title={
                            user.origin === 'head_office'
                              ? 'Head office accounts can only be changed by head office'
                              : lockedByHeadOffice
                                ? 'Controlled by head office'
                                : undefined
                          }
                          onClick={() => void toggleActive(user)}
                        >
                          {busyId === user.id ? 'Saving...' : user.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                        <button
                          type="button"
                          className="settings-btn settings-btn-ghost"
                          disabled={!canEditStaff || user.origin === 'head_office'}
                          onClick={() => {
                            setPinFor(user)
                            setPinDraft('')
                            setError(null)
                            setNotice(null)
                          }}
                        >
                          Set PIN
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}

        {pinFor ? (
          <form
            className="settings-form"
            onSubmit={(event) => {
              event.preventDefault()
              void savePin()
            }}
          >
            <div className="settings-form-grid">
              <div className="settings-field">
                <span className="settings-field-label">
                  Temporary PIN for {pinFor.fullName || pinFor.username}
                </span>
                <PinPad
                  value={pinDraft}
                  onChange={setPinDraft}
                  minLength={4}
                  maxLength={6}
                  label="temporary PIN"
                  disabled={pinSaving}
                  onSubmit={() => {
                    if (pinDraft.length >= 4) void savePin()
                  }}
                />
              </div>
            </div>
            <p className="settings-field-desc">The user must change this PIN at first sign-in.</p>
            <div className="settings-form-actions">
              <button
                type="submit"
                className="settings-btn settings-btn-primary"
                disabled={pinSaving || pinDraft.length < 4}
              >
                {pinSaving ? 'Saving...' : 'Set PIN'}
              </button>
              <button type="button" className="settings-btn" onClick={() => setPinFor(null)}>
                Cancel
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </section>
  )
}
