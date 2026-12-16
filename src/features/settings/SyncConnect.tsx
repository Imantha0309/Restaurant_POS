import { useState } from 'react'

import { getElectronApi, unwrap } from '../../services/ipc'
import type { SyncStatus } from '../../types/electron-api'

interface SyncConnectProps {
  token: string
}

/** "Connect to head office" box. Requires settings.manage (checked in the main process). */
export function SyncConnect({ token }: SyncConnectProps) {
  const [serverUrl, setServerUrl] = useState('')
  const [code, setCode] = useState('')
  const [status, setStatus] = useState<SyncStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const connect = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = unwrap(await getElectronApi().sync.connect(token, { serverUrl, code }))
      setStatus(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to connect to head office.')
    } finally {
      setBusy(false)
    }
  }

  const disconnect = async () => {
    setBusy(true)
    setError(null)
    try {
      const result = unwrap(await getElectronApi().sync.disconnect(token))
      setStatus(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to disconnect from head office.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="settings-section">
      <div className="settings-section-head">
        <h2>Head office sync</h2>
        <p>Connect this branch to the head office using a one-time code from the server.</p>
      </div>
      <div className="settings-fields">
        <label className="settings-field">
          <span className="settings-field-label">Server URL</span>
          <input
            type="text"
            value={serverUrl}
            disabled={busy || status?.connected === true}
            onChange={(event) => setServerUrl(event.target.value)}
            placeholder="https://head-office.example.com"
          />
        </label>
        <label className="settings-field">
          <span className="settings-field-label">One-time code</span>
          <input
            type="text"
            value={code}
            disabled={busy || status?.connected === true}
            onChange={(event) => setCode(event.target.value)}
            placeholder="Code printed by the server"
          />
        </label>
        <div className="settings-field">
          <button
            type="button"
            className="settings-btn settings-btn-primary"
            disabled={busy || !serverUrl || !code || status?.connected === true}
            onClick={() => void connect()}
          >
            {status?.connected ? 'Disconnect' : 'Connect'}
          </button>
          {status?.connected ? (
            <button type="button" className="settings-btn settings-btn-ghost" disabled={busy} onClick={() => void disconnect()}>
              Disconnect
            </button>
          ) : null}
        </div>
        {error ? <span className="settings-field-error" role="alert">{error}</span> : null}
        {status ? (
          <div className="settings-field">
            <span className="settings-field-label">Connected</span>
            <span>Branch: {status.branchName ?? status.branchCode ?? 'unknown'}</span>
            <span>Server: {status.serverUrl ?? 'unknown'}</span>
            {typeof status.lastError === 'string' ? <span>Last error: {status.lastError}</span> : null}
          </div>
        ) : null}
      </div>
    </section>
  )
}
