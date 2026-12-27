import { useCallback, useEffect, useRef, useState } from 'react'

import { keepIfSame } from '../../../utils/keepIfSame'
import { loadTables } from '../services/tablesApi'
import type { TablesSnapshot } from '../types'

interface MutationResult {
  ok: boolean
  error?: string
}

export function useTablesData(token: string | null) {
  const [snapshot, setSnapshot] = useState<TablesSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Only the newest request may write state, so a slow old response cannot overwrite it.
  const latestRequest = useRef(0)

  const load = useCallback(() => {
    const request = ++latestRequest.current
    return loadTables(token).then(
      (data) => {
        if (request !== latestRequest.current) return true
        setSnapshot(keepIfSame<TablesSnapshot | null>(data))
        setError(null)
        setLoading(false)
        return true
      },
      (cause: unknown) => {
        if (request !== latestRequest.current) return false
        setError(cause instanceof Error ? cause.message : 'Unable to load tables.')
        setLoading(false)
        return false
      },
    )
  }, [token])

  useEffect(() => {
    void load()
  }, [load])

  // Live refresh: keep the floor in sync when another window/process mutates data.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'hidden') return
      void load()
    }
    const onFocus = () => { void load() }
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void load()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onVisibility)
    const timer = window.setInterval(refresh, 5000)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onVisibility)
      window.clearInterval(timer)
    }
  }, [load])

  const mutate = useCallback(
    async (work: () => Promise<unknown>): Promise<MutationResult> => {
      setBusy(true)
      try {
        await work()
        await load()
        return { ok: true }
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : 'Unable to save changes.'
        setError(message)
        return { ok: false, error: message }
      } finally {
        setBusy(false)
      }
    },
    [load],
  )

  const clearError = useCallback(() => setError(null), [])

  return { snapshot, loading, busy, error, load, mutate, clearError }
}
