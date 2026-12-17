import { useEffect, useState, type FormEvent } from 'react'
import { api } from './api'
import { BranchesPage } from './pages/BranchesPage'
import { MenuPage } from './pages/MenuPage'
import { PoliciesPage } from './pages/PoliciesPage'
import { ReportsPage } from './pages/ReportsPage'
import { SettingsPage } from './pages/SettingsPage'
import { StaffPage } from './pages/StaffPage'

type AdminSessionUser = { id: string; username: string; fullName: string; role: string }
type Tab = 'branches' | 'menu' | 'settings' | 'policies' | 'staff' | 'reports'

const TABS: Array<{ key: Tab; label: string }> = [
  { key: 'branches', label: 'Branches' },
  { key: 'menu', label: 'Menu' },
  { key: 'settings', label: 'Tax & rounding' },
  { key: 'policies', label: 'Permissions' },
  { key: 'staff', label: 'Staff' },
  { key: 'reports', label: 'Reports' },
]

function SignIn({ onSignedIn }: { onSignedIn: (user: AdminSessionUser) => void }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const result = await api<{ user: AdminSessionUser }>('/v1/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      })
      setPassword('')
      onSignedIn(result.user)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Sign in failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="signin-wrap">
      <form className="card signin-card" onSubmit={(event) => void submit(event)}>
        <h1>LankaServe Head Office</h1>
        <p className="muted">Sign in to manage branches, the menu and branch permissions.</p>
        <label>
          Username
          <input value={username} onChange={(event) => setUsername(event.target.value)} autoFocus />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        {error ? <div className="error">{error}</div> : null}
        <button type="submit" disabled={busy || !username || !password}>
          {busy ? 'Signing in...' : 'Sign in'}
        </button>
      </form>
    </div>
  )
}

function AdminShell({ user, onLogout }: { user: AdminSessionUser; onLogout: () => void }) {
  const [tab, setTab] = useState<Tab>('branches')
  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <strong>LankaServe Head Office</strong>
          <span className="muted"> · {user.fullName || user.username}</span>
        </div>
        <button type="button" className="secondary" onClick={onLogout}>
          Sign out
        </button>
      </header>
      <nav className="tabs">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={tab === item.key ? 'tab active' : 'tab'}
            onClick={() => setTab(item.key)}
          >
            {item.label}
          </button>
        ))}
      </nav>
      <main className="content">
        {tab === 'branches' ? <BranchesPage /> : null}
        {tab === 'menu' ? <MenuPage /> : null}
        {tab === 'settings' ? <SettingsPage /> : null}
        {tab === 'policies' ? <PoliciesPage /> : null}
        {tab === 'staff' ? <StaffPage /> : null}
        {tab === 'reports' ? <ReportsPage /> : null}
      </main>
    </div>
  )
}

export function App() {
  const [user, setUser] = useState<AdminSessionUser | null | undefined>(undefined)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const result = await api<{ user: AdminSessionUser }>('/v1/admin/auth/me')
        if (active) setUser(result.user)
      } catch {
        if (active) setUser(null)
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const logout = async () => {
    try {
      await api('/v1/admin/auth/logout', { method: 'POST' })
    } catch {
      // Cookie is cleared server-side; ignore network errors.
    }
    setUser(null)
  }

  if (user === undefined) return <div className="center muted">Loading...</div>
  if (user === null) return <SignIn onSignedIn={setUser} />
  return <AdminShell user={user} onLogout={() => void logout()} />
}
