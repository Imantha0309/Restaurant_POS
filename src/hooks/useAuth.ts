import { useCallback, useEffect, useState } from 'react'

import { getElectronApi, unwrap } from '../services/ipc'
import type { AuthIdentity } from '../types/electron-api'

/**
 * Auth for the current window. Deliberately starts signed out: the last
 * session is never restored, so the profile picker always comes first.
 */
export function useAuth() {
  const [token, setToken] = useState<string | null>(null)
  const [identity, setIdentity] = useState<AuthIdentity | null>(null)
  const [error, setError] = useState<string | null>(null)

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
  }, [token])

  return {
    token,
    identity,
    error,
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
