interface NoAccessScreenProps {
  onSwitchUser: () => void
}

/** Shown when a signed-in user's roles don't map to any access profile. */
export function NoAccessScreen({ onSwitchUser }: NoAccessScreenProps) {
  return (
    <div className="login-screen">
      <div className="login-card login-no-access">
        <span className="login-eyebrow">LankaServe RMS</span>
        <h1>No access</h1>
        <p className="login-hint">
          Your account has no screens assigned. Ask your manager to give you a role.
        </p>
        <button type="button" className="login-submit" onClick={onSwitchUser}>
          Switch user
        </button>
      </div>
    </div>
  )
}
