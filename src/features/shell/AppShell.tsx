import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { AuthState } from '../../hooks/useAuth'
import { useFeatureFlags } from '../../hooks/useFeatureFlags'
import { useIdleLock } from '../../hooks/useIdleLock'
import { accessProfileFor, redirectTarget, roleKeyFor } from '../auth/access'
import { LoginPage } from '../auth/LoginPage'
import { NoAccessScreen } from '../auth/NoAccessScreen'
import { DashboardPage } from '../dashboard/DashboardPage'
import { POSPage } from '../pos/POSPage'
import { AppSidebar } from './components/AppSidebar'
import { ComingSoonPage } from './components/ComingSoonPage'
import { SignInDialog } from './components/SignInDialog'
import { TopNavigation } from './components/TopNavigation'
import { useAppSettings } from './hooks/useAppSettings'
import { useDeviceStatus } from './hooks/useDeviceStatus'
import { useSyncStatus } from './hooks/useSyncStatus'
import {
  getVisibleNavigation,
  pathForView,
  resolveRoute,
  type AppView,
} from './navigation'
import './shell.css'

// The start screen and the till load up front; other screens load when first opened.
const CustomersPage = lazy(() => import('../customers/CustomersPage').then((m) => ({ default: m.CustomersPage })))
const InventoryPage = lazy(() => import('../inventory/InventoryPage').then((m) => ({ default: m.InventoryPage })))
const OrdersPage = lazy(() => import('../orders/OrdersPage').then((m) => ({ default: m.OrdersPage })))
const ProductsPage = lazy(() => import('../products/ProductsPage').then((m) => ({ default: m.ProductsPage })))
const ReportsPage = lazy(() => import('../reports/ReportsPage').then((m) => ({ default: m.ReportsPage })))
const TablesPage = lazy(() => import('../tables/TablesPage').then((m) => ({ default: m.TablesPage })))
const SettingsPage = lazy(() => import('../settings/SettingsPage').then((m) => ({ default: m.SettingsPage })))
const DeliveryOrdersPage = lazy(() => import('../delivery/DeliveryOrdersPage').then((m) => ({ default: m.DeliveryOrdersPage })))
const StaffPage = lazy(() => import('../staff/StaffPage').then((m) => ({ default: m.StaffPage })))
const KitchenPage = lazy(() => import('../kitchen/KitchenPage').then((m) => ({ default: m.KitchenPage })))
const EmployeesPage = lazy(() => import('../employees/EmployeesPage').then((m) => ({ default: m.EmployeesPage })))
const RolesPage = lazy(() => import('../roles/RolesPage').then((m) => ({ default: m.RolesPage })))
const SalesPage = lazy(() => import('../sales/SalesPage').then((m) => ({ default: m.SalesPage })))
const PaymentsPage = lazy(() => import('../payments/PaymentsPage').then((m) => ({ default: m.PaymentsPage })))
const ShiftsPage = lazy(() => import('../shifts/ShiftsPage').then((m) => ({ default: m.ShiftsPage })))
const CashPage = lazy(() => import('../cash/CashPage').then((m) => ({ default: m.CashPage })))
const CashierMenuPage = lazy(() => import('../cashier-menu/CashierMenuPage').then((m) => ({ default: m.CashierMenuPage })))

/** Screens that need a feature flag and a permission. */
const GATES: Partial<Record<AppView, { feature: string; permission: string; label: string }>> = {
  dashboard: { feature: 'dashboard', permission: 'dashboard.view', label: 'Dashboard' },
  orders: { feature: 'orders', permission: 'orders.view', label: 'Orders' },
  tables: { feature: 'tables', permission: 'tables.view', label: 'Tables & Floor Plan' },
  products: { feature: 'menu_management', permission: 'menu.view', label: 'Menu Management' },
  customers: { feature: 'customers', permission: 'customers.view', label: 'Customers' },
  inventory: { feature: 'inventory', permission: 'inventory.view', label: 'Inventory / Stock' },
  staff: { feature: 'staff', permission: 'staff.view', label: 'Staff' },
  kitchen: { feature: 'kitchen_kot', permission: 'kitchen.view', label: 'Kitchen Display' },
  reports: { feature: 'reports_analytics', permission: 'reports.view', label: 'Reports & Analytics' },
  sales: { feature: 'reports_analytics', permission: 'reports.view', label: 'Sales & Transactions' },
  payments: { feature: 'cash_management', permission: 'cash.view', label: 'Payments' },
  shifts: { feature: 'cash_management', permission: 'shifts.view', label: 'Shift Management' },
  cash: { feature: 'cash_management', permission: 'cash.view', label: 'Cash Management' },
  settings: { feature: 'settings', permission: 'settings.view', label: 'Settings' },
  employees: { feature: 'rbac', permission: 'users.view', label: 'Employees' },
  roles: { feature: 'rbac', permission: 'roles.view', label: 'Roles & Permissions' },
  menu: { feature: 'menu_management', permission: 'menu.view', label: 'Menu' },
}

const EMPTY_PERMISSIONS: string[] = []

export function AppShell({ auth }: { auth: AuthState }) {
  const { token, identity, error: authError, login, loginPin, changePin, listPinUsers, unlockUser, setupOwner, logout } = auth
  const { isEnabled } = useFeatureFlags(token)
  const { settings, applySettings } = useAppSettings(token)
  const devices = useDeviceStatus(settings)
  const sync = useSyncStatus(token)
  const location = useLocation()
  const routerNavigate = useNavigate()

  const locationKey = `${location.pathname}${location.search}`
  const [sidebarExpanded, setSidebarExpanded] = useState(false)
  const [mobileNav, setMobileNav] = useState(() => ({ key: locationKey, open: false }))
  const [signInOpen, setSignInOpen] = useState(false)
  const [locked, setLocked] = useState(false)
  const beforeSignOut = useRef<(() => void) | null>(null)

  const permissions = identity?.permissions ?? EMPTY_PERMISSIONS
  const profile = accessProfileFor(identity?.roles ?? [], permissions)
  const idleLockMinutes =
    typeof settings['security.idleLockMinutes'] === 'number'
      ? settings['security.idleLockMinutes']
      : 5
  const registerBeforeSignOut = useCallback((handler: (() => void) | null) => {
    beforeSignOut.current = handler
  }, [])
  const lockTerminal = useCallback(() => {
    // Never lose an unfinished order: the POS holds it before the screen locks.
    beforeSignOut.current?.()
    setLocked(true)
  }, [])
  // The kitchen display never locks: it is a shared device showing the board.
  useIdleLock(
    !locked && !signInOpen && location.pathname !== '/kitchen',
    idleLockMinutes,
    lockTerminal,
  )
  const effectiveIsEnabled = isEnabled
  const groups = useMemo(
    () => getVisibleNavigation(effectiveIsEnabled, permissions, profile?.views),
    [effectiveIsEnabled, permissions, profile],
  )

  const mobileNavOpen = mobileNav.key === locationKey && mobileNav.open
  const closeMobileNav = useCallback(() => {
    setMobileNav({ key: locationKey, open: false })
  }, [locationKey])
  const toggleMobileNav = useCallback(() => {
    setMobileNav((current) => ({
      key: locationKey,
      open: !(current.key === locationKey && current.open),
    }))
  }, [locationKey])

  const toggleSidebar = useCallback(() => {
    setSidebarExpanded((expanded) => !expanded)
  }, [])

  const route = useMemo(
    () => resolveRoute(location.pathname, location.search),
    [location.pathname, location.search],
  )

  // Collapse the sidebar on navigation, adjusting state during render instead of in an effect.
  const [sidebarLocationKey, setSidebarLocationKey] = useState(locationKey)
  if (sidebarLocationKey !== locationKey) {
    setSidebarLocationKey(locationKey)
    setSidebarExpanded(false)
  }

  const navigate = useCallback(
    (view: AppView, module?: string) => {
      routerNavigate(pathForView(view, module))
    },
    [routerNavigate],
  )

  // Direct URLs are blocked too: a role only opens its own screens. The
  // redirect is one-shot and never targets the current path (which would loop).
  const landingPath = profile ? pathForView(profile.landing) : ''
  const redirectTo = redirectTarget(profile, route.view, location.pathname, landingPath)
  useEffect(() => {
    if (locked || redirectTo === null) return
    routerNavigate(redirectTo, { replace: true })
  }, [locked, redirectTo, routerNavigate])

  const switchUser = async () => {
    // Hold any unfinished order before the session is cleared.
    beforeSignOut.current?.()
    // Reset the URL so the next user doesn't inherit this page.
    routerNavigate('/', { replace: true })
    await logout()
    setLocked(false)
  }

  // Idle lock: the same full-screen sign-in, and it cannot be dismissed.
  if (locked) {
    return (
      <LoginPage
        locked
        onLogin={login}
        onLoginPin={loginPin}
        onChangePin={changePin}
        onListPinUsers={listPinUsers}
        onUnlockUser={unlockUser}
        onSetup={setupOwner}
        onSignedIn={() => setLocked(false)}
      />
    )
  }

  // Users whose roles don't map to a profile get a clear message, never a
  // blank page or full access.
  if (!profile) {
    return <NoAccessScreen onSwitchUser={() => void switchUser()} />
  }

  // Direct URLs are blocked too: a role only opens its own screens.
  if (redirectTo !== null) {
    // If the landing route itself is blocked, explain it instead of looping.
    return location.pathname === landingPath ? (
      <NoAccessScreen onSwitchUser={() => void switchUser()} />
    ) : null
  }

  const isAllowed = (view: AppView) => {
    const gate = GATES[view]
    return !gate || (effectiveIsEnabled(gate.feature) && permissions.includes(gate.permission))
  }
  const restricted = !isAllowed(route.view)
  const resolvedView: AppView = restricted ? 'coming-soon' : route.view
  const resolvedModule = (restricted ? GATES[route.view]?.label : route.module) ?? 'Selected Module'

  const comingSoonPage = (
    <ComingSoonPage
      module={resolvedModule}
      restricted={restricted}
      onBack={() => navigate('dashboard')}
    />
  )

  const signInDialog =
    signInOpen || locked ? (
      <SignInDialog
        error={authError}
        locked={locked}
        initialMethod={locked ? 'pin' : 'password'}
        onLogin={login}
        onLoginPin={loginPin}
        onChangePin={changePin}
        onListPinUsers={listPinUsers}
        onSetup={setupOwner}
        pinLoginUserId={
          typeof settings['security.pinLoginUserId'] === 'number'
            ? settings['security.pinLoginUserId']
            : 0
        }
        onClose={() => {
          setSignInOpen(false)
          setLocked(false)
        }}
      />
    ) : null

  const gated = (view: AppView, page: ReactNode) => (isAllowed(view) ? page : comingSoonPage)

  const dashboardPage = gated(
    'dashboard',
    <DashboardPage
      token={token}
      identity={identity}
      settings={settings}
      isEnabled={effectiveIsEnabled}
      permissions={permissions}
      onNavigate={navigate}
    />,
  )
  const posPage = (
    <POSPage
      token={token}
      settings={settings}
      devices={devices}
      cashierName={identity?.fullName ?? ''}
      registerBeforeSignOut={registerBeforeSignOut}
    />
  )
  const ordersPage = gated(
    'orders',
    <OrdersPage
      token={token}
      settings={settings}
      focusOrderId={route.orderId ?? null}
      onNavigate={navigate}
    />,
  )
  const tablesPage = gated(
    'tables',
    <TablesPage
      token={token}
      identity={identity}
      onNavigate={navigate}
      onRequestSignIn={() => setSignInOpen(true)}
      initialStatus={route.tableStatus}
      focusReservations={route.focusReservations}
      timersEnabled={effectiveIsEnabled('table_timers')}
      minChargeEnabled={effectiveIsEnabled('table_min_charge')}
    />,
  )
  const productsPage = gated('products', <ProductsPage token={token} />)
  const customersPage = gated('customers', <CustomersPage token={token} identity={identity} onNavigate={navigate} />)
  const inventoryPage = gated('inventory', <InventoryPage token={token} identity={identity} />)
  const staffPage = gated('staff', <StaffPage token={token} identity={identity} />)
  const reportsPage = gated('reports', <ReportsPage token={token} identity={identity} />)
  const salesPage = gated('sales', <SalesPage token={token} identity={identity} />)
  const paymentsPage = gated('payments', <PaymentsPage token={token} identity={identity} />)
  const shiftsPage = gated('shifts', <ShiftsPage token={token} identity={identity} />)
  const cashPage = gated('cash', <CashPage token={token} identity={identity} />)
  const kitchenPage = gated(
    'kitchen',
    <KitchenPage
      token={token}
      warnMinutes={
        typeof settings['kitchen.warnMinutes'] === 'number' ? settings['kitchen.warnMinutes'] : 5
      }
      lateMinutes={
        typeof settings['kitchen.lateMinutes'] === 'number' ? settings['kitchen.lateMinutes'] : 15
      }
    />,
  )
  const settingsPage = gated(
    'settings',
    <SettingsPage token={token} identity={identity} onSaved={applySettings} onRequestSignIn={() => setSignInOpen(true)} />,
  )
  const employeesPage = gated(
    'employees',
    <EmployeesPage token={token} permissions={permissions} />,
  )
  const rolesPage = gated('roles', <RolesPage token={token} permissions={permissions} />)
  const menuOrderingPage = gated(
    'menu',
    <CashierMenuPage
      token={token}
      settings={settings}
      cashierName={identity?.fullName ?? ''}
      permissions={permissions}
      identity={identity}
    />,
  )
  const deliveryOrdersPage =
    effectiveIsEnabled('delivery_platforms') && permissions.includes('delivery_platforms.view')
      ? <DeliveryOrdersPage />
      : comingSoonPage

  return (
    <div
      className={`shell-app${resolvedView === 'pos' ? ' has-pos-view' : ''}`}
      data-role={roleKeyFor(identity?.roles ?? []) || undefined}
    >
      {mobileNavOpen ? (
        <button
          type="button"
          className="shell-nav-scrim"
          onClick={closeMobileNav}
          aria-label="Close navigation"
        />
      ) : null}

      <AppSidebar
        groups={groups}
        currentPath={location.pathname}
        expanded={sidebarExpanded}
        mobileOpen={mobileNavOpen}
        onToggleExpanded={toggleSidebar}
        onCloseMobile={closeMobileNav}
      />

      <div className="shell-main">
        <TopNavigation
          collapsed={!sidebarExpanded}
          onToggleSidebar={toggleSidebar}
          mobileNavOpen={mobileNavOpen}
          onToggleMobileNav={toggleMobileNav}
          identity={identity}
          settings={settings}
          devices={devices}
          sync={sync.status}
          lastSyncLabel={sync.lastSyncLabel}
          connectionLabel={sync.connectionLabel}
          syncError={sync.error}
          onEnableSync={sync.enable}
          onDisableSync={sync.disable}
          onSyncNow={sync.syncNow}
          onCheckConnection={sync.checkConnection}
          onConfigureServer={() => routerNavigate('/settings')}
          syncBusy={sync.busy}
          multiBranchEnabled={effectiveIsEnabled('multi_branch')}
          onLogout={() => {
            // Hold any unfinished order before the session is cleared.
            beforeSignOut.current?.()
            routerNavigate('/', { replace: true })
            void logout()
          }}
          onSignIn={() => setSignInOpen(true)}
          onSwitchUser={() => void switchUser()}
        />

        <main
          key={locationKey}
          className={`shell-content${resolvedView === 'pos' ? ' is-pos' : ''}${resolvedView === 'tables' ? ' is-tables' : ''}${resolvedView === 'kitchen' ? ' is-kitchen' : ''}${resolvedView === 'menu' ? ' is-cashier-menu' : ''}${resolvedView === 'products' ? ' is-products' : ''}${resolvedView === 'customers' ? ' is-customers' : ''}${resolvedView === 'inventory' ? ' is-inventory' : ''}${resolvedView === 'reports' ? ' is-reports' : ''}${resolvedView === 'settings' ? ' is-settings' : ''}`}
        >
          <div className="shell-page-transition">
            <Suspense fallback={null}>
              <Routes location={location}>
                <Route path="/" element={dashboardPage} />
                <Route path="/dashboard" element={dashboardPage} />
                <Route path="/pos" element={posPage} />
                <Route path="/orders" element={ordersPage} />
                <Route path="/orders/:orderId" element={ordersPage} />
                <Route path="/products" element={productsPage} />
                <Route path="/customers" element={customersPage} />
                <Route path="/inventory" element={inventoryPage} />
                <Route path="/staff" element={staffPage} />
                <Route path="/kitchen" element={kitchenPage} />
                <Route path="/reports" element={reportsPage} />
                <Route path="/sales" element={salesPage} />
                <Route path="/payments" element={paymentsPage} />
                <Route path="/shifts" element={shiftsPage} />
                <Route path="/cash" element={cashPage} />
                <Route path="/delivery-orders" element={deliveryOrdersPage} />
                <Route path="/settings" element={settingsPage} />
                <Route path="/employees" element={employeesPage} />
                <Route path="/roles" element={rolesPage} />
                <Route path="/menu" element={menuOrderingPage} />
                <Route path="/tables" element={tablesPage} />
                <Route path="/tables/reservations" element={tablesPage} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </div>
        </main>
      </div>

      {signInDialog}
    </div>
  )
}
