import { keepIfSame } from '../../../utils/keepIfSame'
import { useCallback, useEffect, useState } from 'react'

import { getElectronApi, unwrap } from '../../../services/ipc'
import type { SyncStatus } from '../../../types/electron-api'

const EMPTY: SyncStatus = {
  enabled: false,
  connected: false,
  connectionStatus: 'not-configured',
  serverUrl: null,
  branchCode: null,
  branchName: null,
  lastSuccessAt: null,
  lastError: null,
  pendingCount: 0,
  failedCount: 0,
  lastPushAttemptAt: null,
  syncing: false,
}

function formatAge(iso: string | null): string {
  if (!iso) return 'never'
  const time = new Date(iso).getTime()
  if (Number.isNaN(time)) return 'unknown'
  const minutes = Math.floor((Date.now() - time) / 60000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} hr ago`
  const days = Math.floor(hours / 24)
  return `${days} day${days === 1 ? '' : 's'} ago`
}

function summarize(status: SyncStatus): {
  stale: boolean
  label: string
  lastSyncLabel: string
  connectionLabel: string
} {
  const lastMs = status.lastSuccessAt ? new Date(status.lastSuccessAt).getTime() : NaN
  const stale = status.enabled && status.connected && !Number.isNaN(lastMs) && Date.now() - lastMs > 4 * 60 * 60 * 1000

  let label: string
  let connectionLabel: string
  if (!status.enabled) {
    label = 'Sync off'
    connectionLabel = 'Off'
  } else if (status.connectionStatus === 'not-configured') {
    label = 'Not configured'
    connectionLabel = 'Not set'
  } else if (status.connectionStatus === 'disconnected') {
    label = 'Disconnected'
    connectionLabel = 'Disconnected'
  } else if (status.syncing) {
    label = 'Syncing…'
    connectionLabel = 'Connected'
  } else if (stale) {
    label = 'Sync issue'
    connectionLabel = 'Connected'
  } else if (status.lastError) {
    label = 'Sync failed'
    connectionLabel = 'Connected'
  } else if (status.pendingCount > 0) {
    label = 'Pending changes'
    connectionLabel = 'Connected'
  } else {
    label = `Synced ${formatAge(status.lastSuccessAt)}`
    connectionLabel = 'Connected'
  }

  return {
    stale,
    label,
    lastSyncLabel: formatAge(status.lastSuccessAt),
    connectionLabel,
  }
}

interface SyncActions {
  status: SyncStatus
  enabled: boolean
  busy: boolean
  error: string | null
  stale: boolean
  syncLabel: string
  lastSyncLabel: string
  connectionLabel: string
  refresh: () => Promise<void>
  enable: () => Promise<void>
  disable: () => Promise<void>
  syncNow: () => Promise<void>
  checkConnection: () => Promise<void>
}

export function useSyncStatus(token: string | null): SyncActions {
  const [status, setStatus] = useState<SyncStatus>(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setError(null)
      const api = getElectronApi()
      const next = unwrap(await api.sync.status())
      setStatus(keepIfSame(next))
    } catch (err) {
      // keep last known status; UI should remain quiet on transient errors
      setError(err instanceof Error ? err.message : 'Failed to read sync status.')
    }
  }, [])

  const enable = useCallback(async () => {
    if (!token) return
    setBusy(true)
    setError(null)
    try {
      const api = getElectronApi()
      const next = unwrap(await api.sync.enable(token))
      setStatus(next)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to enable sync.'
      setError(message)
      throw err
    } finally {
      setBusy(false)
    }
  }, [token])

  const disable = useCallback(async () => {
    if (!token) return
    setBusy(true)
    setError(null)
    try {
      const api = getElectronApi()
      const next = unwrap(await api.sync.disable(token))
      setStatus(next)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to disable sync.'
      setError(message)
      throw err
    } finally {
      setBusy(false)
    }
  }, [token])

  const syncNow = useCallback(async () => {
    if (!token) return
    setBusy(true)
    setError(null)
    try {
      const api = getElectronApi()
      const next = unwrap(await api.sync.now(token))
      setStatus(next)
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sync failed.'
      setError(message)
      throw err
    } finally {
      setBusy(false)
    }
  }, [token])

  const checkConnection = useCallback(async () => {
    if (!token) return
    setBusy(true)
    setError(null)
    try {
      const api = getElectronApi()
      await unwrap(await api.sync.checkConnection())
      // Re-read status after checking connection.
      void refresh()
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Connection check failed.'
      setError(message)
      throw err
    } finally {
      setBusy(false)
    }
  }, [token, refresh])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const api = getElectronApi()
        const next = unwrap(await api.sync.status())
        if (active) {
          setStatus(next)
        }
      } catch {
        // keep last known status
      }
    })()
    if (!token) return
    const t = window.setInterval(() => { void refresh() }, 15000)
    return () => window.clearInterval(t)
  }, [token, refresh])

  const summary = summarize(status)

  return {
    status,
    enabled: status.enabled,
    refresh,
    enable,
    disable,
    syncNow,
    checkConnection,
    busy,
    error,
    stale: summary.stale,
    syncLabel: summary.label,
    lastSyncLabel: summary.lastSyncLabel,
    connectionLabel: summary.connectionLabel,
  }
}
