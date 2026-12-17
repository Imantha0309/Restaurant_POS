import { useCallback, useEffect, useState } from 'react'

import { getElectronApi, unwrap } from '../services/ipc'
import type { PolicyView } from '../types/electron-api'

export function usePolicies(token: string | null = null) {
  const [policies, setPolicies] = useState<PolicyView[]>([])
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      setPolicies(unwrap(await getElectronApi().policies.list(token)))
    } catch {
      setPolicies([])
    } finally {
      setLoading(false)
    }
  }, [token])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const next = unwrap(await getElectronApi().policies.list(token))
        if (active) setPolicies(next)
      } catch {
        if (active) setPolicies([])
      } finally {
        if (active) setLoading(false)
      }
    })()
    let off: (() => void) | undefined
    try {
      off = getElectronApi().sync.onApplied(() => void refresh())
    } catch {
      // Older preload without the subscription.
    }
    return () => {
      active = false
      off?.()
    }
  }, [token, refresh])

  return { policies, loading, refresh }
}
