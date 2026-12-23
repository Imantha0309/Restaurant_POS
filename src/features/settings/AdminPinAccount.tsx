import { useEffect, useState } from 'react'

import { getElectronApi, unwrap } from '../../services/ipc'
import type { PinUser } from '../../types/electron-api'

interface AdminPinAccountProps {
  token: string
  value: number
  canManage: boolean
  onSaved: (settings: Record<string, unknown>) => void
}

/**
 * Chooses the account the PIN pad signs in to. With an account configured the
 * pad appears immediately; with 0 the sign-in screen asks which user it is.
 */
export function AdminPinAccount({ token, value, canManage, onSaved }: AdminPinAccountProps) {
  const [users, setUsers] = useState<PinUser[] | null>(null)
  const [selected, setSelected] = useState(value)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const list = unwrap(await getElectronApi().auth.listPinUsers())
        if (active) setUsers(list)
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load users.')
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const save = async () => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const updated = unwrap(
        await getElectronApi().settings.update(token, {
          'security.pinLoginUserId': selected,
        }),
      )
      onSaved(updated)
      setNotice(
        selected === 0
          ? 'PIN sign-in will ask which user is signing in.'
          : 'PIN sign-in account saved.',
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save the PIN account.')
    } finally {
      setBusy(false)
    }
  }

  const usersWithPin = (users ?? []).filter((user) => user.hasPin)

  return (
    <section className="settings-section">
      <div className="settings-section-head">
        <h2>PIN sign-in</h2>
        <p>Choose the account the number pad signs in to. Set its PIN under Users.</p>
      </div>
      <div className="settings-admin">
        {error ? (
          <div className="settings-banner settings-banner-error" role="alert">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="settings-banner settings-banner-success" role="status">
            {notice}
          </div>
        ) : null}

        <div className="settings-form">
          <div className="settings-form-grid">
            <label className="settings-field">
              <span className="settings-field-label">PIN account</span>
              <select
                value={selected}
                disabled={!canManage || busy}
                onChange={(event) => setSelected(Number(event.target.value))}
              >
                <option value={0}>Ask which user (show the user list)</option>
                {usersWithPin.map((user) => (
                  <option key={user.id} value={user.id}>
                    {user.fullName} ({user.roles.join(', ')})
                  </option>
                ))}
              </select>
              {users !== null && usersWithPin.length === 0 ? (
                <span className="settings-field-desc">
                  No account has a PIN yet. Set one in Users below.
                </span>
              ) : null}
            </label>
          </div>
          <div className="settings-form-actions">
            <button
              type="button"
              className="settings-btn settings-btn-primary"
              disabled={!canManage || busy}
              onClick={() => void save()}
            >
              {busy ? 'Saving...' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
