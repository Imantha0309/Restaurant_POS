import { useCallback, useEffect, useState } from 'react'

import { getElectronApi, unwrap } from '../services/ipc'
import type { AuthIdentity } from '../types/electron-api'

export type AuthStatus = 'initializing' | 'authenticated' | 'unauthenticated'

// One restore call per page load, shared so React Strict Mode's double effect
// does not run it twice (the first run clears an expired saved token).
let pendingRestore: ReturnType<ReturnType<typeof getElectronApi>['auth']['restore']> | null = null

function restoreSavedSession() {
  if (!pendingRestore) {
    pendingRestore = getElectronApi()
      .auth.restore()
      .finally(() => {
        pendingRestore = null
      })
  }
  return pendingRestore
}

/**
 * Auth for the current window. On startup it asks the main process for the
 * saved session and only accepts it after the backend validates the token.
 */
export function useAuth() {
  const [status, setStatus] = useState<AuthStatus>('initializing')
  const [token, setToken] = useState<string | null>(null)
  const [identity, setIdentity] = useState<AuthIdentity | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sessionNotice, setSessionNotice] = useState<string | null>(null)

  // Restore a saved session once per page load before any route guard runs.
  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const result = await restoreSavedSession()
        if (!active) return
        if (result.ok) {
          if (result.data) {
            setToken(result.data.token)
            setIdentity(result.data.identity)
            setError(null)
            setStatus('authenticated')
            return
          }
          setStatus('unauthenticated')
          return
        }
        setSessionNotice(result.error || 'Your session has expired. Please sign in again.')
        setStatus('unauthenticated')
      } catch (cause: unknown) {
        if (!active) return
        setError(cause instanceof Error ? cause.message : 'Unable to restore session.')
        setStatus('unauthenticated')
      }
    })()
    return () => {
      active = false
    }
  }, [])

  // Re-check a session after sign-in (a revoked account is dropped).
  useEffect(() => {
    let active = true
    if (!token) {
      return () => {
        active = false
      }
    }
    void (async () => {
      try {
        const result = await getElectronApi().auth.session(token)
        if (!active) return
        if (result.ok) {
          setIdentity(result.data)
        } else {
          setToken(null)
          setIdentity(null)
          setStatus('unauthenticated')
          if (result.code === 'SESSION_EXPIRED' || result.code === 'UNAUTHORIZED') {
            setSessionNotice(result.error || 'Your session has expired. Please sign in again.')
          }
        }
      } catch (cause: unknown) {
        if (active) {
          setError(cause instanceof Error ? cause.message : 'Unable to check session.')
        }
      }
    })()
    return () => {
      active = false
    }
  }, [token])

  const login = useCallback(async (username: string, password: string) => {
    setError(null)
    try {
      const result = await getElectronApi().auth.login(username, password)
      const session = unwrap(result)
      setToken(session.token)
      setIdentity(session.identity)
      setSessionNotice(null)
      setStatus('authenticated')
      return session.identity
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Unable to sign in.'
      setError(message)
      throw cause instanceof Error ? cause : new Error(message)
    }
  }, [])

  const loginPin = useCallback(async (userId: number, pin: string) => {
    setError(null)
    try {
      const result = await getElectronApi().auth.loginPin(userId, pin)
      const session = unwrap(result)
      setToken(session.token)
      setIdentity(session.identity)
      setSessionNotice(null)
      setStatus('authenticated')
      return session
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Unable to sign in.'
      setError(message)
      throw cause instanceof Error ? cause : new Error(message)
    }
  }, [])

  const changePin = useCallback(
    async (currentPin: string, newPin: string) => {
      if (!token) throw new Error('Please sign in first.')
      setError(null)
      try {
        unwrap(await getElectronApi().auth.changePin(token, currentPin, newPin))
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : 'Unable to change the PIN.'
        setError(message)
        throw new Error(message)
      }
    },
    [token],
  )

  const listPinUsers = useCallback(async () => {
    return unwrap(await getElectronApi().auth.listPinUsers())
  }, [])

  const unlockUser = useCallback(
    async (targetUserId: number, managerUserId: number, managerPin: string) => {
      return unwrap(
        await getElectronApi().auth.unlockUser(targetUserId, managerUserId, managerPin),
      )
    },
    [],
  )

  const setupOwner = useCallback(
    async (input: { username: string; fullName: string; password: string }) => {
      setError(null)
      try {
        unwrap(await getElectronApi().auth.setupOwner(input))
        return await login(input.username, input.password)
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : 'Unable to create the owner account.'
        setError(message)
        throw new Error(message)
      }
    },
    [login],
  )

  const logout = useCallback(async () => {
    if (token) {
      try {
        await getElectronApi().auth.logout(token)
      } catch {
        // Local sign-out should still work if desktop IPC is unavailable.
      }
    }
    setToken(null)
    setIdentity(null)
    setSessionNotice(null)
    setStatus('unauthenticated')
  }, [token])

  return {
    status,
    token,
    identity,
    error,
    sessionNotice,
    login,
    loginPin,
    changePin,
    listPinUsers,
    unlockUser,
    setupOwner,
    logout,
  }
}

export type AuthState = ReturnType<typeof useAuth>
