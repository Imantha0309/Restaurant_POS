import { useActionState, useEffect, useEffectEvent, useRef, useState } from 'react'

import { AppIcon } from '../../../components/common/AppIcon'
import { PinPad } from '../../../components/common/PinPad'
import type { PinUser } from '../../../types/electron-api'
import { groupUsersByRole, type RoleGroup } from '../../auth/roleGroups'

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
  /** When set, the PIN pad signs in to this account without a user-selection step. */
  pinLoginUserId?: number
}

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
  pinLoginUserId = 0,
}: SignInDialogProps) {
  const [mode, setMode] = useState<'login' | 'setup'>('login')
  const [method, setMethod] = useState<'password' | 'pin'>(locked ? 'pin' : initialMethod)
  const [username, setUsername] = useState('')
  const [fullName, setFullName] = useState('')
  const [password, setPassword] = useState('')
  const firstField = useRef<HTMLInputElement>(null)

  // PIN flow: choose the person, enter the PIN, then change it if it was temporary.
  const [pinUsers, setPinUsers] = useState<PinUser[] | null>(null)
  const [roleKey, setRoleKey] = useState<string | null>(null)
  const [selectedUser, setSelectedUser] = useState<PinUser | null>(null)
  const [pin, setPin] = useState('')
  const [pinBusy, setPinBusy] = useState(false)
  const [pinError, setPinError] = useState<string | null>(null)
  const [pinChangeFrom, setPinChangeFrom] = useState<string | null>(null)
  const [pinChangeStage, setPinChangeStage] = useState<'new' | 'confirm'>('new')
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const pinSubmitting = useRef(false)

  const handleEscape = useEffectEvent(() => {
    const pinBeingTyped =
      method === 'pin' && (pin.length > 0 || newPin.length > 0 || confirmPin.length > 0)
    // Escape clears a typed PIN first; a locked screen never closes.
    if (!pinBeingTyped && !locked) onClose()
  })

  useEffect(() => {
    firstField.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') handleEscape()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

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

  const ensurePinUsers = async () => {
    try {
      const users = pinUsers ?? (await onListPinUsers())
      if (pinUsers === null) setPinUsers(users)
      if (pinLoginUserId > 0) {
        const configured = users.find((user) => user.id === pinLoginUserId && user.hasPin)
        if (configured) setSelectedUser(configured)
      }
    } catch (cause) {
      setPinError(cause instanceof Error ? cause.message : 'Unable to load users.')
    }
  }

  const roleGroups = groupUsersByRole(pinUsers ?? [])
  const activeGroup = roleGroups.find((group) => group.key === roleKey) ?? null
  const roleUsers = activeGroup?.users ?? []

  const openPinMode = () => {
    setMethod('pin')
    setPinError(null)
    setRoleKey(null)
    setSelectedUser(null)
    setPin('')
    void ensurePinUsers()
  }

  const chooseRole = (group: RoleGroup) => {
    setPinError(null)
    setRoleKey(group.key)
    setPin('')
    if (group.users.length === 1) {
      setSelectedUser(group.users[0])
    } else {
      setSelectedUser(null)
    }
  }

  const backFromPin = () => {
    setSelectedUser(null)
    setPin('')
    setPinError(null)
    if (!activeGroup || activeGroup.users.length <= 1) setRoleKey(null)
  }

  // The locked screen opens straight in PIN mode, so load the users without a click.
  useEffect(() => {
    if (method !== 'pin' || pinUsers !== null) return
    let active = true
    onListPinUsers()
      .then((users) => {
        if (!active) return
        setPinUsers(users)
        if (pinLoginUserId > 0) {
          const configured = users.find((user) => user.id === pinLoginUserId && user.hasPin)
          if (configured) setSelectedUser(configured)
        }
      })
      .catch((cause: unknown) => {
        if (active) setPinError(cause instanceof Error ? cause.message : 'Unable to load users.')
      })
    return () => {
      active = false
    }
  }, [method, pinUsers, onListPinUsers, pinLoginUserId])

  const submitPin = async () => {
    if (pinSubmitting.current || !selectedUser || pin.length < PIN_MIN_LENGTH) return
    pinSubmitting.current = true
    setPinBusy(true)
    setPinError(null)
    try {
      const session = await onLoginPin(selectedUser.id, pin)
      if (session.mustChangePin) {
        setPinChangeFrom(pin)
        setPinChangeStage('new')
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
      pinSubmitting.current = false
      setPinBusy(false)
    }
  }

  const submitNewPin = async () => {
    if (pinSubmitting.current || !pinChangeFrom) return
    if (newPin.length < PIN_MIN_LENGTH) {
      setPinError(`The new PIN must be at least ${PIN_MIN_LENGTH} digits.`)
      return
    }
    if (newPin !== confirmPin) {
      setPinError('The new PINs do not match.')
      return
    }
    pinSubmitting.current = true
    setPinBusy(true)
    setPinError(null)
    try {
      await onChangePin(pinChangeFrom, newPin)
      onClose()
    } catch (cause) {
      setPinError(cause instanceof Error ? cause.message : 'Unable to change the PIN.')
    } finally {
      pinSubmitting.current = false
      setPinBusy(false)
    }
  }

  const shownError = pinError ?? localError ?? error

  const pinPanel = pinChangeFrom ? (
    <div className="shell-auth-pin">
      <p className="shell-auth-pin-title">
        Set a new PIN{selectedUser ? ` for ${selectedUser.fullName}` : ''}
      </p>
      <div className="shell-auth-pin-steps">
        <span className={pinChangeStage === 'new' ? 'is-active' : ''}>
          New PIN{pinChangeStage === 'new' && newPin.length > 0 ? ` (${newPin.length})` : ''}
        </span>
        <span className={pinChangeStage === 'confirm' ? 'is-active' : ''}>
          Confirm{pinChangeStage === 'confirm' && confirmPin.length > 0 ? ` (${confirmPin.length})` : ''}
        </span>
      </div>
      {pinChangeStage === 'new' ? (
        <PinPad
          value={newPin}
          onChange={setNewPin}
          minLength={PIN_MIN_LENGTH}
          maxLength={PIN_MAX_LENGTH}
          label="new PIN"
          autoFocus
          onSubmit={() => {
            if (newPin.length >= PIN_MIN_LENGTH) setPinChangeStage('confirm')
          }}
        />
      ) : (
        <>
          <PinPad
            value={confirmPin}
            onChange={setConfirmPin}
            minLength={PIN_MIN_LENGTH}
            maxLength={PIN_MAX_LENGTH}
            label="confirm PIN"
            autoFocus
            onSubmit={submitNewPin}
            disabled={pinBusy}
          />
          <button
            type="button"
            className="shell-auth-back"
            onClick={() => {
              setPinChangeStage('new')
              setConfirmPin('')
            }}
          >
            ← Back
          </button>
        </>
      )}
      {shownError ? (
        <p className="shell-auth-error" role="alert">
          {shownError}
        </p>
      ) : null}
    </div>
  ) : selectedUser === null ? (
    <div className="shell-auth-users">
      {pinUsers === null ? (
        <p className="shell-auth-hint">Loading users…</p>
      ) : pinUsers.length === 0 ? (
        <p className="shell-auth-hint">No active users.</p>
      ) : activeGroup === null ? (
        roleGroups.map((group) => (
          <button key={group.key} type="button" onClick={() => chooseRole(group)}>
            <span>{group.label}</span>
            <small>
              {group.users.length === 1
                ? group.users[0].fullName
                : `${group.users.length} accounts`}
            </small>
          </button>
        ))
      ) : (
        <>
          <button
            type="button"
            className="shell-auth-back"
            onClick={() => {
              setRoleKey(null)
              setPinError(null)
            }}
          >
            ← Roles
          </button>
          {roleUsers.map((user) => (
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
          ))}
        </>
      )}
      {shownError ? (
        <p className="shell-auth-error" role="alert">
          {shownError}
        </p>
      ) : null}
    </div>
  ) : (
    <div className="shell-auth-pin">
      <button type="button" className="shell-auth-back" onClick={backFromPin}>
        ← {activeGroup && roleUsers.length > 1 ? activeGroup.label : 'Roles'}
      </button>
      {shownError ? (
        <p className="shell-auth-error" role="alert">
          {shownError}
        </p>
      ) : null}
      <PinPad
        value={pin}
        onChange={setPin}
        onSubmit={submitPin}
        minLength={PIN_MIN_LENGTH}
        maxLength={PIN_MAX_LENGTH}
        label="PIN"
        autoFocus
        disabled={pinBusy}
      />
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
