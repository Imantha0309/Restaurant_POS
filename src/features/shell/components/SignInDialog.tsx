import { useActionState, useEffect, useEffectEvent, useRef, useState } from 'react'

import { AppIcon } from '../../../components/common/AppIcon'
import type { PinUser } from '../../../types/electron-api'

interface SignInDialogProps {
  error: string | null
  onLogin: (username: string, password: string) => Promise<unknown>
  onLoginPin: (userId: number, pin: string) => Promise<{ mustChangePin: boolean }>
  onChangePin: (currentPin: string, newPin: string) => Promise<unknown>
  onListPinUsers: () => Promise<PinUser[]>
  onSetup: (input: { username: string; fullName: string; password: string }) => Promise<unknown>
  onClose: () => void
  /** The screen locked itself: the dialog cannot be dismissed until sign-in. */
  locked?: boolean
  initialMethod?: 'password' | 'pin'
}

const KEYPAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'clear', '0', 'back'] as const
const PIN_MIN_LENGTH = 4
const PIN_MAX_LENGTH = 6

export function SignInDialog({
  error,
  onLogin,
  onLoginPin,
  onChangePin,
  onListPinUsers,
  onSetup,
  onClose,
  locked = false,
  initialMethod = 'password',
}: SignInDialogProps) {
  const [mode, setMode] = useState<'login' | 'setup'>('login')
  const [method, setMethod] = useState<'password' | 'pin'>(locked ? 'pin' : initialMethod)
  const [username, setUsername] = useState('')
  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')
  const firstField = useRef<HTMLInputElement>(null)

  // PIN flow: choose the person, enter the PIN, then change it if it was temporary.
  const [pinUsers, setPinUsers] = useState<PinUser[] | null>(null)
  const [selectedUser, setSelectedUser] = useState<PinUser | null>(null)
  const [pin, setPin] = useState('')
  const [pinBusy, setPinBusy] = useState(false)
  const [pinError, setPinError] = useState<string | null>(null)
  const [pinChangeFrom, setPinChangeFrom] = useState<string | null>(null)
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')

  const close = useEffectEvent(() => {
    if (!locked) onClose()
  })

  useEffect(() => {
    firstField.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      // A locked screen must not be dismissible with Escape.
      if (event.key === 'Escape' && !locked) close()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [locked])

  const [localError, submit, busy] = useActionState(async () => {
    try {
      if (mode === 'login') {
        await onLogin(username, password)
      } else {
        await onSetup({ username, fullName, password })
      }
      onClose()
      return null
    } catch (cause) {
      return cause instanceof Error ? cause.message : 'Unable to sign in.'
    }
  }, null)

  const openPinMode = async () => {
    setMethod('pin')
    setPinError(null)
    setSelectedUser(null)
    setPin('')
    if (pinUsers === null) {
      try {
        setPinUsers(await onListPinUsers())
      } catch (cause) {
        setPinError(cause instanceof Error ? cause.message : 'Unable to load users.')
      }
    }
  }

  const pressKey = (key: string) => {
    if (key === 'clear') {
      setPin('')
      return
    }
    if (key === 'back') {
      setPin((current) => current.slice(0, -1))
      return
    }
    setPin((current) => (current.length >= PIN_MAX_LENGTH ? current : current + key))
  }

  const submitPin = async () => {
    if (!selectedUser || pin.length < PIN_MIN_LENGTH) return
    setPinBusy(true)
    setPinError(null)
    try {
      const session = await onLoginPin(selectedUser.id, pin)
      if (session.mustChangePin) {
        setPinChangeFrom(pin)
        setPin('')
        setNewPin('')
        setConfirmPin('')
      } else {
        onClose()
      }
    } catch (cause) {
      setPinError(cause instanceof Error ? cause.message : 'Unable to sign in.')
      setPin('')
    } finally {
      setPinBusy(false)
    }
  }

  const submitNewPin = async () => {
    if (!pinChangeFrom) return
    if (newPin.length < PIN_MIN_LENGTH) {
      setPinError(`The new PIN must be at least ${PIN_MIN_LENGTH} digits.`)
      return
    }
    if (newPin !== confirmPin) {
      setPinError('The new PINs do not match.')
      return
    }
    setPinBusy(true)
    setPinError(null)
    try {
      await onChangePin(pinChangeFrom, newPin)
      onClose()
    } catch (cause) {
      setPinError(cause instanceof Error ? cause.message : 'Unable to change the PIN.')
    } finally {
      setPinBusy(false)
    }
  }

  const shownError = pinError ?? localError ?? error

  const pinPanel = pinChangeFrom ? (
    <div className="shell-auth-pin">
      <p className="shell-auth-pin-title">
        Set a new PIN{selectedUser ? ` for ${selectedUser.fullName}` : ''}
      </p>
      <label>
        <span>New PIN</span>
        <input
          type="password"
          inputMode="numeric"
          value={newPin}
          maxLength={PIN_MAX_LENGTH}
          onChange={(event) => setNewPin(event.target.value.replace(/\D/g, ''))}
          placeholder={`${PIN_MIN_LENGTH}-${PIN_MAX_LENGTH} digits`}
        />
      </label>
      <label>
        <span>Confirm PIN</span>
        <input
          type="password"
          inputMode="numeric"
          value={confirmPin}
          maxLength={PIN_MAX_LENGTH}
          onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, ''))}
          placeholder="Repeat the new PIN"
        />
      </label>
      {shownError ? (
        <p className="shell-auth-error" role="alert">
          {shownError}
        </p>
      ) : null}
      <button type="button" onClick={submitNewPin} disabled={pinBusy}>
        {pinBusy ? 'Please wait…' : 'Save new PIN'}
      </button>
    </div>
  ) : selectedUser === null ? (
    <div className="shell-auth-users">
      {pinUsers === null ? (
        <p className="shell-auth-hint">Loading users…</p>
      ) : pinUsers.length === 0 ? (
        <p className="shell-auth-hint">No active users.</p>
      ) : (
        pinUsers.map((user) => (
          <button
            key={user.id}
            type="button"
            disabled={!user.hasPin}
            onClick={() => {
              setSelectedUser(user)
              setPin('')
              setPinError(null)
            }}
          >
            <span>{user.fullName}</span>
            <small>
              {user.roles.join(', ')}
              {user.hasPin ? '' : ' · no PIN set'}
            </small>
          </button>
        ))
      )}
      {shownError ? (
        <p className="shell-auth-error" role="alert">
          {shownError}
        </p>
      ) : null}
    </div>
  ) : (
    <div className="shell-auth-pin">
      <button
        type="button"
        className="shell-auth-back"
        onClick={() => {
          setSelectedUser(null)
          setPin('')
          setPinError(null)
        }}
      >
        ← {selectedUser.fullName}
      </button>
      <div className="shell-auth-pin-display" aria-label="PIN">
        {pin.length > 0 ? '•'.repeat(pin.length) : 'Enter PIN'}
      </div>
      {shownError ? (
        <p className="shell-auth-error" role="alert">
          {shownError}
        </p>
      ) : null}
      <div className="shell-auth-keypad">
        {KEYPAD.map((key) => (
          <button key={key} type="button" onClick={() => pressKey(key)}>
            {key === 'clear' ? 'Clear' : key === 'back' ? '⌫' : key}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="shell-auth-pin-submit"
        onClick={submitPin}
        disabled={pinBusy || pin.length < PIN_MIN_LENGTH}
      >
        {pinBusy ? 'Please wait…' : 'Sign in'}
      </button>
    </div>
  )

  return (
    <div className="shell-auth-scrim" onMouseDown={locked ? undefined : onClose}>
      <div
        className="shell-auth-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={locked ? 'Screen locked' : 'Sign in'}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header>
          <div>
            <span className="shell-auth-eyebrow">{locked ? 'Idle lock' : 'Management access'}</span>
            <h2>
              {pinChangeFrom
                ? 'Change PIN'
                : locked
                  ? 'Screen locked'
                  : mode === 'login'
                    ? 'Sign in'
                    : 'Create owner account'}
            </h2>
            <p>{locked ? 'Enter your PIN to continue.' : 'Required for table, reservation and billing changes.'}</p>
          </div>
          {locked ? null : (
            <button type="button" onClick={onClose} aria-label="Close sign in" title="Close">
              <AppIcon name="close" size={16} />
            </button>
          )}
        </header>

        {pinChangeFrom ? (
          pinPanel
        ) : (
          <>
            {locked ? null : (
              <div className="shell-auth-tabs" role="tablist" aria-label="Account mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'login'}
                  className={mode === 'login' ? 'is-active' : ''}
                  onClick={() => setMode('login')}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'setup'}
                  className={mode === 'setup' ? 'is-active' : ''}
                  onClick={() => setMode('setup')}
                >
                  First-time setup
                </button>
              </div>
            )}

            {mode === 'login' ? (
              <div className="shell-auth-method" role="tablist" aria-label="Sign-in method">
                <button
                  type="button"
                  role="tab"
                  aria-selected={method === 'pin'}
                  className={method === 'pin' ? 'is-active' : ''}
                  onClick={openPinMode}
                >
                  PIN
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={method === 'password'}
                  className={method === 'password' ? 'is-active' : ''}
                  onClick={() => setMethod('password')}
                >
                  Password
                </button>
              </div>
            ) : null}

            {mode === 'login' && method === 'pin' ? (
              pinPanel
            ) : (
              <form action={submit}>
                {mode === 'setup' ? (
                  <label>
                    <span>Full name</span>
                    <input
                      ref={firstField}
                      value={fullName}
                      onChange={(event) => setFullName(event.target.value)}
                      placeholder="Owner name"
                      required
                    />
                  </label>
                ) : null}
                <label>
                  <span>Username</span>
                  <input
                    ref={mode === 'login' ? firstField : undefined}
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    placeholder="Username"
                    minLength={3}
                    required
                  />
                </label>
                <label>
                  <span>Password</span>
                  <input
                    type="password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="At least 8 characters"
                    minLength={8}
                    required
                  />
                </label>
                {shownError ? (
                  <p className="shell-auth-error" role="alert">
                    {shownError}
                  </p>
                ) : null}
                <button type="submit" disabled={busy}>
                  <AppIcon name="signIn" size={14} />
                  {busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create owner'}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  )
}
