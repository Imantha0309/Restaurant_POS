import { useEffect, useState, type FormEvent } from 'react'

import { PinPad } from '../../components/common/PinPad'
import type { PinUser } from '../../types/electron-api'
import { primaryRoleLabel } from './access'
import './login.css'

interface LoginPageProps {
  /** Shown after the idle lock: same screen, PIN to continue. */
  locked?: boolean
  onLogin: (username: string, password: string) => Promise<unknown>
  onLoginPin: (userId: number, pin: string) => Promise<{ mustChangePin: boolean }>
  onChangePin: (currentPin: string, newPin: string) => Promise<unknown>
  onListPinUsers: () => Promise<PinUser[]>
  onUnlockUser: (
    targetUserId: number,
    managerUserId: number,
    managerPin: string,
  ) => Promise<{ unlocked: boolean; userId: number }>
  onSetup: (input: { username: string; fullName: string; password: string }) => Promise<unknown>
  onSignedIn?: () => void
}

type Step =
  | 'users'
  | 'pin'
  | 'unlock'
  | 'unlockPin'
  | 'password'
  | 'setup'
  | 'changePin'

const PIN_MIN_LENGTH = 4
const PIN_MAX_LENGTH = 6
const MANAGER_ROLES = ['owner', 'system_admin', 'branch_manager']

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()
}

function messageOf(cause: unknown, fallback: string): string {
  return cause instanceof Error && cause.message ? cause.message : fallback
}

function errorCode(cause: unknown): string | undefined {
  return typeof cause === 'object' && cause !== null && 'code' in cause
    ? String((cause as { code?: unknown }).code)
    : undefined
}

export function LoginPage({
  locked = false,
  onLogin,
  onLoginPin,
  onChangePin,
  onListPinUsers,
  onUnlockUser,
  onSetup,
  onSignedIn,
}: LoginPageProps) {
  const [users, setUsers] = useState<PinUser[] | null>(null)
  const [step, setStep] = useState<Step>('users')
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [selectedUser, setSelectedUser] = useState<PinUser | null>(null)
  const [pin, setPin] = useState('')
  const [currentPin, setCurrentPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [pinStage, setPinStage] = useState<'new' | 'confirm'>('new')
  const [manager, setManager] = useState<PinUser | null>(null)
  const [managerPin, setManagerPin] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')

  useEffect(() => {
    let active = true
    onListPinUsers()
      .then((list) => {
        if (!active) return
        setUsers(list)
        if (list.length === 0) setStep('setup')
      })
      .catch((cause: unknown) => {
        if (active) setError(messageOf(cause, 'Unable to load the accounts.'))
      })
    return () => {
      active = false
    }
  }, [onListPinUsers])

  const backToUsers = () => {
    setStep('users')
    setSelectedUser(null)
    setManager(null)
    setPin('')
    setManagerPin('')
    setNewPin('')
    setConfirmPin('')
    setPinStage('new')
    setError(null)
  }

  const chooseUser = (user: PinUser) => {
    setSelectedUser(user)
    setPin('')
    setError(null)
    setNotice(null)
    setStep('pin')
  }

  const submitPin = async () => {
    if (!selectedUser || pin.length < PIN_MIN_LENGTH || busy) return
    setBusy(true)
    setError(null)
    try {
      const session = await onLoginPin(selectedUser.id, pin)
      if (session.mustChangePin) {
        setCurrentPin(pin)
        setPin('')
        setPinStage('new')
        setStep('changePin')
      } else {
        onSignedIn?.()
      }
    } catch (cause) {
      setPin('')
      if (errorCode(cause) === 'RATE_LIMITED') {
        setError(
          'This account is locked after 5 wrong PINs. A manager or owner can unlock it.',
        )
        setStep('unlock')
      } else {
        setError(messageOf(cause, 'Unable to sign in.'))
      }
    } finally {
      setBusy(false)
    }
  }

  const submitUnlock = async () => {
    if (!selectedUser || !manager || managerPin.length < PIN_MIN_LENGTH || busy) return
    setBusy(true)
    setError(null)
    try {
      await onUnlockUser(selectedUser.id, manager.id, managerPin)
      setManagerPin('')
      setManager(null)
      setPin('')
      setNotice('Account unlocked. Enter your PIN again.')
      setStep('pin')
    } catch (cause) {
      setManagerPin('')
      setError(messageOf(cause, 'Unable to unlock the account.'))
    } finally {
      setBusy(false)
    }
  }

  const submitNewPin = async () => {
    if (busy) return
    if (newPin.length < PIN_MIN_LENGTH) {
      setError(`The new PIN must be at least ${PIN_MIN_LENGTH} digits.`)
      return
    }
    if (newPin !== confirmPin) {
      setError('The new PINs do not match.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onChangePin(currentPin, newPin)
      onSignedIn?.()
    } catch (cause) {
      setError(messageOf(cause, 'Unable to change the PIN.'))
    } finally {
      setBusy(false)
    }
  }

  const submitPassword = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await onLogin(username.trim(), password)
      onSignedIn?.()
    } catch (cause) {
      setError(messageOf(cause, 'Unable to sign in.'))
    } finally {
      setBusy(false)
    }
  }

  const submitSetup = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await onSetup({ username: username.trim(), fullName: fullName.trim(), password })
      onSignedIn?.()
    } catch (cause) {
      setError(messageOf(cause, 'Unable to create the owner account.'))
    } finally {
      setBusy(false)
    }
  }

  const managers = (users ?? []).filter(
    (user) => user.hasPin && user.roles.some((role) => MANAGER_ROLES.includes(role)),
  )

  return (
    <div className="login-screen">
      <div className="login-card">
        <header className="login-brand">
          <span className="login-eyebrow">LankaServe RMS</span>
          <h1>
            {locked
              ? 'Screen locked'
              : step === 'users'
                ? "Who's using LankaServe?"
                : 'Sign in'}
          </h1>
          <p>
            {locked
              ? 'Enter your PIN to continue.'
              : step === 'users'
                ? 'Pick your profile, then enter your PIN.'
                : 'Sign in to open the terminal.'}
          </p>
        </header>

        {error ? (
          <div className="login-error" role="alert">
            {error}
          </div>
        ) : null}
        {notice ? (
          <div className="login-notice" role="status">
            {notice}
          </div>
        ) : null}

        {step === 'users' ? (
          <>
            <div className="login-users" role="list">
              {users === null ? <p className="login-hint">Loading accounts…</p> : null}
              {(users ?? []).map((user) => (
                <button
                  key={user.id}
                  type="button"
                  role="listitem"
                  className="login-user-card"
                  onClick={() => chooseUser(user)}
                >
                  <span className="login-avatar" aria-hidden="true">
                    {initials(user.fullName)}
                  </span>
                  <strong>{user.fullName}</strong>
                  <small>{primaryRoleLabel(user.roles)}</small>
                </button>
              ))}
            </div>
            <div className="login-links">
              <button
                type="button"
                onClick={() => {
                  setError(null)
                  setStep('password')
                }}
              >
                Sign in with email and password
              </button>
              {users !== null && users.length === 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setError(null)
                    setStep('setup')
                  }}
                >
                  Create the owner account
                </button>
              ) : null}
            </div>
          </>
        ) : null}

        {step === 'pin' && selectedUser ? (
          <div className="login-panel">
            <button type="button" className="login-back" onClick={backToUsers}>
              ← Back
            </button>
            <div className="login-selected">
              <span className="login-avatar" aria-hidden="true">
                {initials(selectedUser.fullName)}
              </span>
              <div>
                <h2>{selectedUser.fullName}</h2>
                <p>{primaryRoleLabel(selectedUser.roles)}</p>
              </div>
            </div>
            {selectedUser.hasPin ? (
              <PinPad
                value={pin}
                onChange={setPin}
                onSubmit={() => void submitPin()}
                minLength={PIN_MIN_LENGTH}
                maxLength={PIN_MAX_LENGTH}
                label="PIN"
                disabled={busy}
                autoFocus
              />
            ) : (
              <p className="login-hint">This account has no PIN. Sign in with details instead.</p>
            )}
            <button
              type="button"
              className="login-link"
              onClick={() => {
                setError(null)
                setStep('password')
              }}
            >
              Sign in with email and password
            </button>
            <button
              type="button"
              className="login-link"
              onClick={() => {
                setError(null)
                setManager(null)
                setManagerPin('')
                setStep('unlock')
              }}
            >
              Account locked? Unlock with a manager PIN
            </button>
          </div>
        ) : null}

        {step === 'unlock' ? (
          <div className="login-panel">
            <button type="button" className="login-back" onClick={() => setStep('pin')}>
              ← Back
            </button>
            <h2>Unlock {selectedUser?.fullName}</h2>
            <p className="login-hint">Choose the manager or owner account to approve with their PIN.</p>
            <div className="login-accounts">
              {managers.map((user) => (
                <button
                  key={user.id}
                  type="button"
                  className="login-account"
                  onClick={() => {
                    setManager(user)
                    setManagerPin('')
                    setError(null)
                    setStep('unlockPin')
                  }}
                >
                  <strong>{user.fullName}</strong>
                  <small>{primaryRoleLabel(user.roles)}</small>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {step === 'unlockPin' && manager ? (
          <div className="login-panel">
            <button type="button" className="login-back" onClick={() => setStep('unlock')}>
              ← Managers
            </button>
            <h2>{manager.fullName}</h2>
            <PinPad
              value={managerPin}
              onChange={setManagerPin}
              onSubmit={() => void submitUnlock()}
              minLength={PIN_MIN_LENGTH}
              maxLength={PIN_MAX_LENGTH}
              label="manager PIN"
              disabled={busy}
              autoFocus
            />
          </div>
        ) : null}

        {step === 'password' ? (
          <form className="login-panel login-form" onSubmit={(event) => void submitPassword(event)}>
            <button type="button" className="login-back" onClick={backToUsers}>
              ← Back
            </button>
            <h2>Sign in with details</h2>
            <label className="login-field">
              <span>Email or username</span>
              <input value={username} onChange={(event) => setUsername(event.target.value)} autoFocus required />
            </label>
            <label className="login-field">
              <span>Password</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
            <button type="submit" className="login-submit" disabled={busy}>
              {busy ? 'Please wait…' : 'Sign in'}
            </button>
          </form>
        ) : null}

        {step === 'setup' ? (
          <form className="login-panel login-form" onSubmit={(event) => void submitSetup(event)}>
            <h2>Create the owner account</h2>
            <label className="login-field">
              <span>Full name</span>
              <input value={fullName} onChange={(event) => setFullName(event.target.value)} autoFocus required />
            </label>
            <label className="login-field">
              <span>Username</span>
              <input value={username} onChange={(event) => setUsername(event.target.value)} required />
            </label>
            <label className="login-field">
              <span>Password</span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={8}
                required
              />
            </label>
            <button type="submit" className="login-submit" disabled={busy}>
              {busy ? 'Please wait…' : 'Create owner'}
            </button>
          </form>
        ) : null}

        {step === 'changePin' ? (
          <div className="login-panel">
            <h2>Set a new PIN</h2>
            <div className="login-steps">
              <span className={pinStage === 'new' ? 'is-active' : ''}>New PIN</span>
              <span className={pinStage === 'confirm' ? 'is-active' : ''}>Confirm</span>
            </div>
            {pinStage === 'new' ? (
              <PinPad
                value={newPin}
                onChange={setNewPin}
                onSubmit={() => {
                  if (newPin.length >= PIN_MIN_LENGTH) setPinStage('confirm')
                }}
                minLength={PIN_MIN_LENGTH}
                maxLength={PIN_MAX_LENGTH}
                label="new PIN"
                autoFocus
              />
            ) : (
              <>
                <PinPad
                  value={confirmPin}
                  onChange={setConfirmPin}
                  onSubmit={() => void submitNewPin()}
                  minLength={PIN_MIN_LENGTH}
                  maxLength={PIN_MAX_LENGTH}
                  label="confirm PIN"
                  disabled={busy}
                  autoFocus
                />
                <button
                  type="button"
                  className="login-back"
                  onClick={() => {
                    setPinStage('new')
                    setConfirmPin('')
                  }}
                >
                  ← Back
                </button>
              </>
            )}
          </div>
        ) : null}
      </div>
    </div>
  )
}
