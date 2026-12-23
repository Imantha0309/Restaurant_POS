import { useCallback, useEffect, useState } from 'react'

import { getElectronApi, unwrap } from '../../../services/ipc'
import type { OperationsSnapshot } from '../../../types/electron-api'

const REFRESH_MS = 30_000

/** Live operations for the manager home, refreshed every 30 seconds. */
export function useOperationsSnapshot(token: string | null) {
  const [snapshot, setSnapshot] = useState<OperationsSnapshot | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      setSnapshot(unwrap(await getElectronApi().operations.snapshot(token ?? '')))
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load live operations.')
    }
  }, [token])

  useEffect(() => {
    let active = true
    getElectronApi()
      .operations.snapshot(token ?? '')
      .then((result) => {
        if (!active) return
        setSnapshot(unwrap(result))
        setError(null)
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Unable to load live operations.')
        }
      })
    const timer = window.setInterval(() => {
      void refresh()
    }, REFRESH_MS)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [token, refresh])

  return { snapshot, error, refresh }
}
