import { useCallback, useEffect, useState } from 'react'

import { getElectronApi, unwrap } from '../../services/ipc'
import type { SalesReport } from '../../types/electron-api'

export interface SalesReportState {
  report: SalesReport | null
  loading: boolean
  error: string | null
  reload: () => void
}

interface ReportFetchState {
  key: string
  report: SalesReport | null
  error: string | null
}

/**
 * Fetch `reports.sales` whenever the token or filter changes.
 * Ignores stale responses from superseded requests.
 */
export function useSalesReport(
  token: string | null,
  filter: Record<string, unknown> | null,
): SalesReportState {
  const [fetchState, setFetchState] = useState<ReportFetchState | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const filterKey = filter ? JSON.stringify(filter) : ''
  const requestKey = token && filter ? `${token}|${filterKey}|${reloadToken}` : null

  useEffect(() => {
    if (!token || !filter) return
    const key = `${token}|${filterKey}|${reloadToken}`
    let cancelled = false
    void getElectronApi()
      .reports.sales(token, filter)
      .then((result) => unwrap(result))
      .then((data) => {
        if (!cancelled) setFetchState({ key, report: data, error: null })
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setFetchState({
            key,
            report: null,
            error: err instanceof Error ? err.message : 'Could not load the sales report.',
          })
        }
      })
    return () => {
      cancelled = true
    }
    // filterKey captures the filter contents; the filter object identity is fresh each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, filterKey, reloadToken])

  const current = requestKey !== null && fetchState?.key === requestKey ? fetchState : null
  const reload = useCallback(() => setReloadToken((value) => value + 1), [])

  return {
    report: current?.report ?? null,
    loading: requestKey !== null && current === null,
    error: current?.error ?? null,
    reload,
  }
}
