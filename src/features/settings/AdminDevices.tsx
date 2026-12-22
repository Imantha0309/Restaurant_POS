import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

import { getElectronApi, unwrap } from '../../services/ipc'
import type { DeviceRecord } from '../../types/electron-api'

interface AdminDevicesProps {
  token: string
}

export function AdminDevices({ token }: AdminDevicesProps) {
  const [devices, setDevices] = useState<DeviceRecord[] | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [name, setName] = useState('')
  const [pairing, setPairing] = useState<{ code: string; expiresAt: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const result = await getElectronApi().devices.list(token)
        if (active) {
          setDevices(unwrap(result))
          setError(null)
        }
      } catch (cause) {
        if (active) {
          setDevices([])
          setError(cause instanceof Error ? cause.message : 'Unable to load devices.')
        }
      }
    })()
    return () => {
      active = false
    }
  }, [token, reloadKey])

  const createCode = async (event: FormEvent) => {
    event.preventDefault()
    if (name.trim().length === 0) {
      setError('Enter a name for the device.')
      return
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = unwrap(await getElectronApi().devices.createPairingCode(token, name.trim()))
      setPairing({ code: result.code, expiresAt: result.expiresAt })
      setName('')
      setReloadKey((key) => key + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to create a pairing code.')
    } finally {
      setBusy(false)
    }
  }

  const revoke = async (device: DeviceRecord) => {
    if (!window.confirm(`Revoke "${device.name}"? It will no longer be allowed to connect.`)) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const updated = unwrap(await getElectronApi().devices.revoke(token, device.id))
      setDevices((current) => (current ?? []).map((item) => (item.id === updated.id ? updated : item)))
      setNotice(`${updated.name} revoked.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to revoke the device.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="settings-section">
      <div className="settings-section-head">
        <h2>Devices</h2>
        <p>Register POS terminals and tablets, and block a lost device.</p>
      </div>
      <div className="settings-admin">
        {error ? <div className="settings-banner settings-banner-error" role="alert">{error}</div> : null}
        {notice ? <div className="settings-banner settings-banner-success" role="status">{notice}</div> : null}

        <form className="settings-form" onSubmit={(event) => void createCode(event)}>
          <div className="settings-form-grid">
            <label className="settings-field">
              <span className="settings-field-label">Device name</span>
              <input
                type="text"
                value={name}
                maxLength={60}
                placeholder="Counter tablet 1"
                onChange={(event) => setName(event.target.value)}
              />
            </label>
          </div>
          <div className="settings-form-actions">
            <button type="submit" className="settings-btn settings-btn-primary" disabled={busy}>
              {busy ? 'Please wait...' : 'Create pairing code'}
            </button>
          </div>
        </form>

        {pairing ? (
          <div className="settings-banner settings-banner-success" role="status">
            Pairing code: <strong>{pairing.code}</strong> (valid until{' '}
            {new Date(pairing.expiresAt).toLocaleTimeString()}). Enter it on the new device.
          </div>
        ) : null}

        {devices !== null && devices.length === 0 ? (
          <div className="settings-empty">No devices registered yet.</div>
        ) : null}

        {devices !== null && devices.length > 0 ? (
          <div className="settings-table-wrap">
            <table className="settings-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Status</th>
                  <th>Paired</th>
                  <th>Created</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {devices.map((device) => (
                  <tr key={device.id}>
                    <td>{device.name}</td>
                    <td>
                      <span className={device.status === 'active' ? 'settings-badge settings-badge-on' : 'settings-badge'}>
                        {device.status}
                      </span>
                    </td>
                    <td>{device.pairedAt ? new Date(`${device.pairedAt}Z`).toLocaleString() : '—'}</td>
                    <td>{new Date(`${device.createdAt}Z`).toLocaleString()}</td>
                    <td>
                      <button
                        type="button"
                        className="settings-btn settings-btn-ghost"
                        disabled={busy || device.status === 'revoked'}
                        onClick={() => void revoke(device)}
                      >
                        Revoke
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </section>
  )
}
