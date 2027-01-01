import { useAuth } from '../../hooks/useAuth'
import { AppShell } from '../shell/AppShell'
import { LoginPage } from './LoginPage'

/**
 * The whole app sits behind this gate: nothing from the shell loads or is
 * reachable until someone signs in. It runs in Electron and the browser demo.
 */
export function SessionGate() {
  const auth = useAuth()

  // While a saved session is being checked, never run the route guard on empty
  // data and never show the login page for a moment.
  if (auth.status === 'initializing' || (auth.token && !auth.identity)) {
    return (
      <div className="login-splash" role="status">
        Signing in…
      </div>
    )
  }

  if (auth.status !== 'authenticated' || !auth.token || !auth.identity) {
    return (
      <LoginPage
        onLogin={auth.login}
        onLoginPin={auth.loginPin}
        onChangePin={auth.changePin}
        onListPinUsers={auth.listPinUsers}
        onUnlockUser={auth.unlockUser}
        onSetup={auth.setupOwner}
        initialNotice={auth.sessionNotice}
      />
    )
  }

  return <AppShell auth={auth} />
}
