import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useNavigate } from 'react-router-dom'

import { AppIcon } from '../../../components/common/AppIcon'
import { ThemeToggle } from '../../../components/common/ThemeToggle'
import type { AuthIdentity, SyncStatus } from '../../../types/electron-api'
import { primaryRoleLabel, roleKeyFor } from '../../auth/access'
import { settingString } from '../hooks/useAppSettings'
import type { DeviceStatuses } from '../hooks/useDeviceStatus'
import { SEARCH_ITEMS } from '../navigation'

interface TopNavigationProps {
  collapsed: boolean
  onToggleSidebar: () => void
  mobileNavOpen: boolean
  onToggleMobileNav: () => void
  identity: AuthIdentity | null
  settings: Record<string, unknown>
  devices: DeviceStatuses
  sync: SyncStatus
  lastSyncLabel: string
  connectionLabel: string
  syncError: string | null
  onEnableSync: () => Promise<void>
  onDisableSync: () => Promise<void>
  onSyncNow: () => Promise<void>
  onCheckConnection: () => Promise<void>
  onConfigureServer: () => void
  syncBusy: boolean
  multiBranchEnabled: boolean
  onLogout: () => void
  onSignIn: () => void
  onSwitchUser: () => void
}

type OpenPanel = 'branch' | 'notifications' | 'profile' | 'search' | 'terminal' | 'kds' | 'printer' | 'sync' | null

const BRANCHES = ['Main Branch', 'Colombo Fort Branch', 'Kandy Branch']

const NOTIFICATIONS = [
  { title: 'Low stock: Chicken', detail: '2.4 kg remaining · demo alert', time: '2m ago' },
  { title: 'New order LS-1042', detail: 'Dine-In · Rs. 4,680.00', time: '6m ago' },
  { title: 'KDS gateway connected', detail: 'All kitchen terminals responding', time: '18m ago' },
]

function subscribeToNetwork(onChange: () => void): () => void {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => {
    window.removeEventListener('online', onChange)
    window.removeEventListener('offline', onChange)
  }
}

const isOnline = () => navigator.onLine

function roleLabel(identity: AuthIdentity | null): string {
  if (!identity) return 'Demo session'
  return primaryRoleLabel(identity.roles)
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

export function TopNavigation({
  collapsed,
  onToggleSidebar,
  mobileNavOpen,
  onToggleMobileNav,
  identity,
  settings,
  devices,
  sync,
  lastSyncLabel,
  connectionLabel,
  syncError,
  onEnableSync,
  onDisableSync,
  onSyncNow,
  onCheckConnection,
  onConfigureServer,
  syncBusy,
  multiBranchEnabled,
  onLogout,
  onSignIn,
  onSwitchUser,
}: TopNavigationProps) {
  const navigate = useNavigate()
  const [openPanel, setOpenPanel] = useState<OpenPanel>(null)
  const [branchOverride, setBranchOverride] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [notificationsRead, setNotificationsRead] = useState(false)
  const online = useSyncExternalStore(subscribeToNetwork, isOnline)
  // The Kitchen role gets a minimal top bar: no search, printer or sync controls.
  const kitchenRole =
    identity?.roles.includes('kitchen_staff') === true &&
    !identity.roles.some((role) => role === 'owner' || role === 'branch_manager')
  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)

  const restaurantName = settingString(settings, 'restaurant.name', 'LankaServe RMS')
  const branch = branchOverride ?? settingString(settings, 'branch.name', 'Main Branch')
  const terminalId = settingString(settings, 'terminal.id', 'TERM-01')
  const userName = identity?.fullName ?? 'Demo User'
  const { kds, printer, checkKds, checkPrinter } = devices
  const matchedSuggestions = SEARCH_ITEMS.filter((item) =>
    item.label.toLowerCase().includes(query.trim().toLowerCase()),
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const isPosView = Boolean(document.querySelector('.shell-app.has-pos-view'))
      if (
        !isPosView &&
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault()
        setOpenPanel('search')
        window.setTimeout(() => searchRef.current?.focus(), 0)
      }
      if (event.key === 'Escape') setOpenPanel(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpenPanel(null)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [])

  const toggle = (panel: OpenPanel) => {
    setOpenPanel((current) => (current === panel ? null : panel))
  }

  return (
    <header
      className={`shell-topnav${kitchenRole ? ' is-kitchen-role' : ''}`}
      ref={rootRef}
    >
      <button
        type="button"
        className="shell-top-icon-button shell-mobile-nav-button"
        onClick={onToggleMobileNav}
        aria-expanded={mobileNavOpen}
        aria-label={mobileNavOpen ? 'Close navigation' : 'Open navigation'}
        title={mobileNavOpen ? 'Close navigation' : 'Open navigation'}
      >
        <AppIcon name={mobileNavOpen ? 'close' : 'list'} size={17} />
      </button>

      <button
        type="button"
        className="shell-top-icon-button shell-desktop-collapse-button"
        onClick={onToggleSidebar}
        aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
      >
        <AppIcon name={collapsed ? 'chevronRight' : 'chevronLeft'} size={16} />
      </button>

      <div className="shell-top-brand">
        <span className="shell-top-brand-mark">
          <AppIcon name="brand" size={18} />
        </span>
        <div>
          <strong>{restaurantName}</strong>
          <span>RMS · Management Console</span>
        </div>
      </div>

      <div className="shell-top-branch">
        {multiBranchEnabled ? (
          <>
            <button
              type="button"
              onClick={() => toggle('branch')}
              aria-expanded={openPanel === 'branch'}
              title="Select branch"
            >
              <AppIcon name="store" size={14} />
              <span>{branch}</span>
              <AppIcon name="chevronDown" size={12} />
            </button>
            {openPanel === 'branch' ? (
              <div className="shell-dropdown shell-branch-dropdown">
                <span className="shell-dropdown-title">Select branch</span>
                {BRANCHES.map((option) => (
                  <button
                    key={option}
                    type="button"
                    className={branch === option ? 'is-active' : ''}
                    onClick={() => {
                      setBranchOverride(option)
                      setOpenPanel(null)
                    }}
                  >
                    <AppIcon name="store" size={14} />
                    {option}
                  </button>
                ))}
              </div>
            ) : null}
          </>
        ) : (
          <div className="shell-branch-static" title="Single-branch mode">
            <AppIcon name="store" size={14} />
            <span>{branch}</span>
          </div>
        )}
      </div>

      <div className="shell-top-search">
        <AppIcon name="search" size={14} />
        <input
          ref={searchRef}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => setOpenPanel('search')}
          placeholder="Search modules, orders, items..."
          aria-label="Global search"
        />
        <kbd>Ctrl K</kbd>
        {openPanel === 'search' ? (
          <div className="shell-dropdown shell-search-dropdown">
            <span className="shell-dropdown-title">
              {query.trim() ? 'Matching modules' : 'Suggested modules'}
            </span>
            {matchedSuggestions.length > 0 ? (
              matchedSuggestions.map((suggestion) => (
                <button
                  key={suggestion.key}
                  type="button"
                  onClick={() => {
                    navigate(suggestion.path)
                    setOpenPanel(null)
                  }}
                >
                  <AppIcon name="search" size={14} />
                  {suggestion.label}
                </button>
              ))
            ) : (
              <span className="shell-dropdown-empty">No matching modules</span>
            )}
          </div>
        ) : null}
      </div>

      <div className="shell-top-statuses">
        <span className={`shell-status-pill${online ? ' is-connected' : ''}`} title={online ? 'Network online' : 'Network offline'}>
          <AppIcon name="activity" size={14} />
          {online ? 'Live' : 'Offline'}
        </span>

        <div className="shell-status-wrap">
          <button
            type="button"
            className="shell-status-pill shell-status-button is-connected"
            title={`Terminal ${terminalId}`}
            onClick={() => toggle('terminal')}
            aria-expanded={openPanel === 'terminal'}
          >
            <AppIcon name="pos" size={14} />
            {terminalId}
          </button>
          {openPanel === 'terminal' ? (
            <div className="shell-dropdown shell-status-dropdown">
              <span className="shell-dropdown-title">Terminal</span>
              <div className="shell-status-detail"><strong>ID</strong><span>{terminalId}</span></div>
              <div className="shell-status-detail"><strong>Branch</strong><span>{branch}</span></div>
              <div className="shell-status-detail"><strong>User</strong><span>{userName}</span></div>
            </div>
          ) : null}
        </div>

        <div className="shell-status-wrap">
          <button
            type="button"
            className={`shell-status-pill shell-status-button${kds.state === 'connected' ? ' is-connected' : kds.state === 'disconnected' ? ' is-disconnected' : ''}`}
            title={`KDS: ${kds.label}`}
            onClick={() => toggle('kds')}
            aria-expanded={openPanel === 'kds'}
          >
            <AppIcon name="wifi" size={14} />
            KDS
          </button>
          {openPanel === 'kds' ? (
            <div className="shell-dropdown shell-status-dropdown">
              <span className="shell-dropdown-title">KDS Status</span>
              <div className="shell-status-detail"><strong>State</strong><span>{kds.label}</span></div>
              <div className="shell-status-detail"><strong>Detail</strong><span>{kds.detail}</span></div>
              {kds.lastCheckedAt ? <div className="shell-status-detail"><strong>Checked</strong><span>{kds.lastCheckedAt}</span></div> : null}
              <button type="button" className="shell-status-action" onClick={() => void checkKds()}>Retry check</button>
            </div>
          ) : null}
        </div>

        <div className="shell-status-wrap shell-status-printer">
          <button
            type="button"
            className={`shell-status-pill shell-status-button${printer.state === 'connected' ? ' is-connected' : printer.state === 'disconnected' ? ' is-disconnected' : ''}`}
            title={`Printer: ${printer.label}`}
            onClick={() => toggle('printer')}
            aria-expanded={openPanel === 'printer'}
          >
            <AppIcon name="printer" size={14} />
            Printer
          </button>
          {openPanel === 'printer' ? (
            <div className="shell-dropdown shell-status-dropdown">
              <span className="shell-dropdown-title">Printer Status</span>
              <div className="shell-status-detail"><strong>State</strong><span>{printer.label}</span></div>
              <div className="shell-status-detail"><strong>Detail</strong><span>{printer.detail}</span></div>
              {printer.lastCheckedAt ? <div className="shell-status-detail"><strong>Checked</strong><span>{printer.lastCheckedAt}</span></div> : null}
              <button type="button" className="shell-status-action" onClick={checkPrinter}>Refresh</button>
            </div>
          ) : null}
        </div>

        <div className="shell-status-wrap shell-status-sync">
          <button
            type="button"
            className={`shell-status-pill shell-status-button${sync.enabled ? ' is-connected' : ' is-disconnected'}`}
            title={sync.enabled ? 'Head office sync is on' : 'Head office sync is off'}
            onClick={() => toggle('sync')}
            aria-expanded={openPanel === 'sync'}
            aria-pressed={sync.enabled}
          >
            <AppIcon name="activity" size={14} />
            {sync.enabled ? 'Sync On' : 'Sync Off'}
          </button>
          {openPanel === 'sync' ? (
            <div className="shell-dropdown shell-status-dropdown">
              <span className="shell-dropdown-title">Head office sync</span>
              <div className="shell-status-detail"><strong>Sync state</strong><span>{sync.enabled ? 'On' : 'Off'}</span></div>
              <div className="shell-status-detail"><strong>Server</strong><span>{sync.serverUrl ?? 'Not set'}</span></div>
              <div className="shell-status-detail"><strong>Connection</strong><span>{connectionLabel}</span></div>
              {sync.branchCode ? <div className="shell-status-detail"><strong>Branch</strong><span>{sync.branchName ?? sync.branchCode}</span></div> : null}
              <div className="shell-status-detail"><strong>Last sync</strong><span>{lastSyncLabel}</span></div>
              <div className="shell-status-detail"><strong>Pending changes</strong><span>{sync.pendingCount}</span></div>
              <div className="shell-status-detail"><strong>Failed changes</strong><span>{sync.failedCount}</span></div>
              {sync.syncing ? (
                <div className="shell-status-detail"><strong>Sync progress</strong><span>Synchronizing…</span></div>
              ) : null}
              {typeof sync.lastError === 'string' && sync.lastError.length > 0 ? (
                <div className="shell-status-detail"><strong>Last error</strong><span>{sync.lastError}</span></div>
              ) : null}
              {syncError ? (
                <div className="shell-status-detail"><strong>Error</strong><span>{syncError}</span></div>
              ) : null}
              {!sync.serverUrl ? (
                <div className="shell-status-detail"><strong>Configuration</strong><span>Head Office server is not configured.</span></div>
              ) : null}
              <div className="shell-status-actions">
                {!sync.serverUrl ? (
                  <>
                    <button
                      type="button"
                      className="shell-status-action shell-status-action-primary"
                      onClick={() => { void onConfigureServer(); setOpenPanel(null) }}
                    >
                      Configure server
                    </button>
                    <p className="shell-status-hint">
                      Connect to Head Office from Settings to get a server URL and branch code, then return here to switch sync on.
                    </p>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className={`shell-status-toggle${sync.enabled ? ' is-on' : ' is-off'}`}
                      onClick={() => { void (sync.enabled ? onDisableSync() : onEnableSync()); setOpenPanel(null) }}
                      disabled={syncBusy}
                      aria-pressed={sync.enabled}
                      title={sync.enabled ? 'Turn off Head Office sync' : 'Turn on Head Office sync'}
                    >
                      <span className="shell-status-toggle-label">{sync.enabled ? 'ON' : 'OFF'}</span>
                      <span className="shell-status-toggle-text">{sync.enabled ? 'Head Office sync is on' : 'Head Office sync is off'}</span>
                    </button>
                    <button
                      type="button"
                      className="shell-status-action"
                      onClick={() => { void onSyncNow(); setOpenPanel(null) }}
                      disabled={!sync.enabled || syncBusy}
                    >
                      Sync now
                    </button>
                    <button type="button" className="shell-status-action" onClick={() => { void onCheckConnection(); setOpenPanel(null) }}>
                      Check connection
                    </button>
                  </>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="shell-top-actions">
        <ThemeToggle />
        <button
          type="button"
          className="shell-top-icon-button has-badge"
          onClick={() => toggle('notifications')}
          aria-expanded={openPanel === 'notifications'}
          aria-label="Notifications"
          title="Notifications"
        >
          <AppIcon name="bell" size={16} />
          {!notificationsRead ? <span className="shell-icon-badge">3</span> : null}
        </button>
        {openPanel === 'notifications' ? (
          <div className="shell-dropdown shell-notification-dropdown">
            <div className="shell-dropdown-heading">
              <span>Notifications</span>
              <button type="button" onClick={() => setNotificationsRead(true)}>
                Mark all read
              </button>
            </div>
            {NOTIFICATIONS.map((notification) => (
              <div key={notification.title} className="shell-notification-item">
                <span className="shell-notification-dot" />
                <div>
                  <strong>{notification.title}</strong>
                  <span>{notification.detail}</span>
                </div>
                <small>{notification.time}</small>
              </div>
            ))}
          </div>
        ) : null}

        <button
          type="button"
          className="shell-top-icon-button"
          onClick={onSwitchUser}
          aria-label="Switch user"
          title="Switch user"
        >
          <AppIcon name="users" size={16} />
        </button>

        <div className="shell-profile-wrap">
          <button
            type="button"
            className="shell-profile-button"
            data-role={roleKeyFor(identity?.roles ?? []) || undefined}
            onClick={() => toggle('profile')}
            aria-expanded={openPanel === 'profile'}
            title="User profile"
          >
            <span className="shell-avatar" aria-hidden="true">{initials(userName)}</span>
            <span className="shell-profile-copy">
              <strong>{userName}</strong>
              <small>{roleLabel(identity)}</small>
            </span>
            <AppIcon name="chevronDown" size={12} />
          </button>
          {openPanel === 'profile' ? (
            <div className="shell-dropdown shell-profile-dropdown">
              <div
                className="shell-profile-summary"
                data-role={roleKeyFor(identity?.roles ?? []) || undefined}
              >
                <span className="shell-avatar" aria-hidden="true">{initials(userName)}</span>
                <div>
                  <strong>{userName}</strong>
                  <span>{roleLabel(identity)}</span>
                </div>
              </div>
              {identity ? (
                <button type="button" onClick={onLogout}>
                  <AppIcon name="logout" size={14} />
                  Sign out
                </button>
              ) : (
                <button type="button" onClick={onSignIn}>
                  <AppIcon name="signIn" size={14} />
                  Sign in to manage
                </button>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </header>
  )
}
