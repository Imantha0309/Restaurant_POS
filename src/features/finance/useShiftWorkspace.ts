import { useCallback, useEffect, useState } from 'react'

import { getElectronApi, unwrap } from '../../services/ipc'
import type {
  CashMovementRecord,
  CashShiftRecord,
  ShiftCashSummary,
} from '../../types/electron-api'

export interface OpenShiftInput {
  openingCashCents: number
  note?: string
  branchId?: number
}

export interface CloseShiftInput {
  actualCashCents: number
  note?: string
  branchId?: number
}

export interface CloseShiftByIdInput {
  shiftId: number
  actualCashCents: number
  note?: string
}

export interface RecordMovementInput {
  shiftId: number
  movementType: string
  amountCents: number
  reason?: string
  sourceType?: string | null
  sourceId?: string | null
}

export interface ReviewShiftInput {
  shiftId: number
  reviewStatus: 'pending' | 'accepted' | 'resolved'
  note?: string
}

export interface ShiftWorkspace {
  activeShift: CashShiftRecord | null
  summary: ShiftCashSummary | null
  shifts: CashShiftRecord[]
  loading: boolean
  error: string | null
  reload: () => void
  openShift: (input: OpenShiftInput) => Promise<CashShiftRecord>
  closeShift: (input: CloseShiftInput) => Promise<CashShiftRecord>
  closeShiftById: (input: CloseShiftByIdInput) => Promise<CashShiftRecord>
  reviewShift: (input: ReviewShiftInput) => Promise<CashShiftRecord>
  recordMovement: (input: RecordMovementInput) => Promise<CashMovementRecord>
  fetchSummary: (shiftId: number) => Promise<ShiftCashSummary>
}

interface ShiftFetchState {
  key: string
  activeShift: CashShiftRecord | null
  summary: ShiftCashSummary | null
  shifts: CashShiftRecord[]
  error: string | null
}

/**
 * Shared shift/cash data layer. `branchId` is the resolved branch the page is
 * operating on; `null` keeps the workspace idle (e.g. global actor resolving).
 */
export function useShiftWorkspace(token: string | null, branchId: number | null): ShiftWorkspace {
  const [fetchState, setFetchState] = useState<ShiftFetchState | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const requestKey = token && branchId !== null ? `${token}|${branchId}|${reloadToken}` : null

  const reload = useCallback(() => setReloadToken((value) => value + 1), [])

  useEffect(() => {
    if (!token || branchId === null) return
    const key = `${token}|${branchId}|${reloadToken}`
    let cancelled = false
    const api = getElectronApi()
    void (async () => {
      try {
        const [activeResult, shiftsResult] = await Promise.all([
          api.cash.getActiveShift(token, branchId),
          api.cash.listShifts(token, branchId),
        ])
        const active = unwrap(activeResult)
        const list = unwrap(shiftsResult)
        if (cancelled) return
        let summary: ShiftCashSummary | null = null
        if (active) {
          summary = unwrap(await api.cash.getShiftCashSummary(token, active.id))
          if (cancelled) return
        }
        setFetchState({ key, activeShift: active, summary, shifts: list, error: null })
      } catch (err: unknown) {
        if (cancelled) return
        setFetchState({
          key,
          activeShift: null,
          summary: null,
          shifts: [],
          error: err instanceof Error ? err.message : 'Could not load shifts.',
        })
      }
    })()
    return () => {
      cancelled = true
    }
  }, [token, branchId, reloadToken])

  const current = requestKey !== null && fetchState?.key === requestKey ? fetchState : null

  const fetchSummary = useCallback(
    async (shiftId: number): Promise<ShiftCashSummary> => {
      if (!token) throw new Error('Not signed in.')
      return unwrap(await getElectronApi().cash.getShiftCashSummary(token, shiftId))
    },
    [token],
  )

  const openShift = useCallback(
    async (input: OpenShiftInput): Promise<CashShiftRecord> => {
      if (!token) throw new Error('Not signed in.')
      const record = unwrap(await getElectronApi().cash.openShift(token, input))
      reload()
      return record
    },
    [token, reload],
  )

  const closeShift = useCallback(
    async (input: CloseShiftInput): Promise<CashShiftRecord> => {
      if (!token) throw new Error('Not signed in.')
      const record = unwrap(await getElectronApi().cash.closeShift(token, input))
      reload()
      return record
    },
    [token, reload],
  )

  const closeShiftById = useCallback(
    async (input: CloseShiftByIdInput): Promise<CashShiftRecord> => {
      if (!token) throw new Error('Not signed in.')
      const record = unwrap(await getElectronApi().cash.closeShiftById(token, input))
      reload()
      return record
    },
    [token, reload],
  )

  const reviewShift = useCallback(
    async (input: ReviewShiftInput): Promise<CashShiftRecord> => {
      if (!token) throw new Error('Not signed in.')
      const record = unwrap(await getElectronApi().cash.reviewShift(token, input))
      reload()
      return record
    },
    [token, reload],
  )

  const recordMovement = useCallback(
    async (input: RecordMovementInput): Promise<CashMovementRecord> => {
      if (!token) throw new Error('Not signed in.')
      const record = unwrap(await getElectronApi().cash.recordCashMovement(token, input))
      reload()
      return record
    },
    [token, reload],
  )

  return {
    activeShift: current?.activeShift ?? null,
    summary: current?.summary ?? null,
    shifts: current?.shifts ?? [],
    loading: requestKey !== null && current === null,
    error: current?.error ?? null,
    reload,
    openShift,
    closeShift,
    closeShiftById,
    reviewShift,
    recordMovement,
    fetchSummary,
  }
}
