import { useCallback, useEffect, useMemo, useState } from 'react'

import { getElectronApi, unwrap } from '../../services/ipc'
import type { AuthIdentity, BranchView } from '../../types/electron-api'

export function isGlobalIdentity(identity: AuthIdentity | null): boolean {
  if (!identity) return false
  if (identity.roles.includes('owner') || identity.roles.includes('system_admin')) return true
  return Array.isArray(identity.branchIds) && identity.branchIds.length === 0
}

export interface BranchScope {
  branches: BranchView[]
  loading: boolean
  error: string | null
  /** Global actors choose explicitly when multiple branches exist. */
  isGlobal: boolean
  /** Fixed branch for branch-scoped actors, null when unassigned or still resolving. */
  fixedBranchId: number | null
  /** Selected branch for global actors (or resolved single-branch fallback). */
  selectedBranchId: number | null
  setSelectedBranchId: (branchId: number | null) => void
  /** Branch id safe to send on financial requests (global requires a choice). */
  financialBranchId: number | null
  /** True when the actor must pick a branch before a financial action. */
  needsExplicitBranch: boolean
  reload: () => void
}

interface BranchFetchState {
  key: string
  branches: BranchView[]
  error: string | null
}

const NO_BRANCHES: BranchView[] = []

export function useBranchScope(token: string | null, identity: AuthIdentity | null): BranchScope {
  const isGlobal = useMemo(() => isGlobalIdentity(identity), [identity])
  const [fetchState, setFetchState] = useState<BranchFetchState | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const [reloadToken, setReloadToken] = useState(0)
  const requestKey = token ? `${token}|${reloadToken}` : null

  const fixedBranchId = useMemo(() => {
    if (isGlobal) return null
    const ids = identity?.branchIds ?? []
    return ids.length > 0 ? ids[0] : null
  }, [identity, isGlobal])

  useEffect(() => {
    if (!token) return
    const key = `${token}|${reloadToken}`
    let cancelled = false
    void getElectronApi()
      .branches.list(token)
      .then((result) => unwrap(result))
      .then((list) => {
        if (!cancelled) {
          setFetchState({ key, branches: list.filter((branch) => branch.isActive), error: null })
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setFetchState({
            key,
            branches: [],
            error: err instanceof Error ? err.message : 'Could not load branches.',
          })
        }
      })
    return () => {
      cancelled = true
    }
  }, [token, reloadToken])

  const current = requestKey !== null && fetchState?.key === requestKey ? fetchState : null
  const branches = current?.branches ?? NO_BRANCHES
  const loading = requestKey !== null && current === null
  const error = current?.error ?? null

  // Auto-resolve branch when the actor has exactly one accessible branch, or a
  // global actor has a single-branch installation. Multi-branch globals choose.
  const accessible = useMemo(() => {
    if (isGlobal) return branches
    if (!fixedBranchId) return []
    return branches.filter((branch) => branch.id === fixedBranchId)
  }, [branches, fixedBranchId, isGlobal])

  const effectiveSelected = useMemo(() => {
    if (!isGlobal) return fixedBranchId
    if (selected !== null && accessible.some((branch) => branch.id === selected)) return selected
    if (accessible.length === 1) return accessible[0].id
    return null
  }, [accessible, fixedBranchId, isGlobal, selected])

  const needsExplicitBranch = isGlobal && accessible.length > 1 && effectiveSelected === null

  const reload = useCallback(() => setReloadToken((value) => value + 1), [])

  return {
    branches: accessible,
    loading,
    error,
    isGlobal,
    fixedBranchId,
    selectedBranchId: effectiveSelected,
    setSelectedBranchId: setSelected,
    financialBranchId: effectiveSelected,
    needsExplicitBranch,
    reload,
  }
}
