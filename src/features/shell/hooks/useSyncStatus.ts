import { useCallback, useEffect, useState } from 'react'

import { getElectronApi, unwrap } from '../../../services/ipc'
import type { SyncStatus } from '../../../types/electron-api'

const EMPTY: SyncStatus = {
  connected: false,
  serverUrl: null,
  branchCode: null,
  branchName: null,
  lastSuccessAt: null,
  lastError: null,
  pendingCount: 0,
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

function summarize(status: SyncStatus): { stale: boolean; label: string; lastSyncLabel: string } {
  const lastMs = status.lastSuccessAt ? new Date(status.lastSuccessAt).getTime() : NaN
  const stale = status.connected && !Number.isNaN(lastMs) && Date.now() - lastMs > 4 * 60 * 60 * 1000
  const label = !status.connected
    ? 'Sync off'
    : stale
      ? 'Sync issue'
      : status.syncing
        ? 'Syncing...'
        : `Synced ${formatAge(status.lastSuccessAt)}`
  return { stale, label, lastSyncLabel: formatAge(status.lastSuccessAt) }
}

export function useSyncStatus(token: string | null) {
  const [status, setStatus] = useState<SyncStatus>(EMPTY)
  const [stale, setStale] = useState(false)
  const [syncLabel, setSyncLabel] = useState('Sync off')
  const [lastSyncLabel, setLastSyncLabel] = useState('never')

  const refresh = useCallback(async () => {
    try {
      const api = getElectronApi()
      const next = unwrap(await api.sync.status())
      const summary = summarize(next)
      setStatus(next)
      setStale(summary.stale)
      setSyncLabel(summary.label)
      setLastSyncLabel(summary.lastSyncLabel)
    } catch {
      // keep last known status; UI should remain quiet on transient errors
    }
  }, [])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const api = getElectronApi()
        const next = unwrap(await api.sync.status())
        if (active) {
          const summary = summarize(next)
          setStatus(next)
          setStale(summary.stale)
          setSyncLabel(summary.label)
          setLastSyncLabel(summary.lastSyncLabel)
        }
      } catch {
        // keep last known status; UI should remain quiet on transient errors
      }
    })()
    if (!token) return
    const t = window.setInterval(() => { void refresh() }, 15000)
    return () => window.clearInterval(t)
  }, [token, refresh])

  return { status, refresh, stale, syncLabel, lastSyncLabel }
}
