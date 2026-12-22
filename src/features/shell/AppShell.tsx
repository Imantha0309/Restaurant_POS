import { lazy, Suspense, useCallback, useMemo, useState, type ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../hooks/useAuth'
import { useFeatureFlags } from '../../hooks/useFeatureFlags'
import { useIdleLock } from '../../hooks/useIdleLock'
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

/** Screens that need a feature flag and a permission. */
const GATES: Partial<Record<AppView, { feature: string; permission: string; label: string }>> = {
  dashboard: { feature: 'dashboard', permission: 'dashboard.view', label: 'Dashboard' },
  orders: { feature: 'orders', permission: 'orders.view', label: 'Orders' },
  tables: { feature: 'tables', permission: 'tables.view', label: 'Tables & Floor Plan' },
  products: { feature: 'menu_management', permission: 'menu.view', label: 'Menu Management' },
  customers: { feature: 'customers', permission: 'customers.view', label: 'Customers' },
  inventory: { feature: 'inventory', permission: 'inventory.view', label: 'Inventory / Stock' },
  staff: { feature: 'staff', permission: 'staff.view', label: 'Staff' },
  reports: { feature: 'reports_analytics', permission: 'reports.view', label: 'Reports & Analytics' },
  settings: { feature: 'settings', permission: 'settings.view', label: 'Settings' },
}

/** Preview permissions used only when there is no authenticated session. */
const DEMO_PERMISSIONS = [
  'dashboard.view',
  'pos.access',
  'orders.view',
  'tables.view',
  'kitchen.view',
  'menu.view',
  'inventory.view',
  'staff.view',
  'suppliers.view',
  'customers.view',
  'cash.view',
  'reports.view',
  'users.view',
  'users.manage',
  'roles.manage',
  'settings.view',
  'settings.manage',
  'features.manage',
  'backup.create',
  'backup.restore',
  'audit.view',
]

export function AppShell() {
  const { token, identity, error: authError, login, loginPin, changePin, listPinUsers, setupOwner, logout } = useAuth()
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

  const demoMode = token === null || identity === null
  const idleLockMinutes =
    typeof settings['security.idleLockMinutes'] === 'number'
      ? settings['security.idleLockMinutes']
      : 5
  useIdleLock(!demoMode && !locked && !signInOpen, idleLockMinutes, () => setLocked(true))
  const effectiveIsEnabled = useCallback(
    (key: string) => (demoMode ? true : isEnabled(key)),
    [demoMode, isEnabled],
  )
  const permissions = demoMode ? DEMO_PERMISSIONS : identity.permissions
  const groups = useMemo(
    () => getVisibleNavigation(effectiveIsEnabled, permissions),
    [effectiveIsEnabled, permissions],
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

  const gated = (view: AppView, page: ReactNode) => (isAllowed(view) ? page : comingSoonPage)

  const dashboardPage = gated(
    'dashboard',
    <DashboardPage
      identity={identity}
      settings={settings}
      isEnabled={effectiveIsEnabled}
      permissions={permissions}
      onNavigate={navigate}
    />,
  )
  const posPage = <POSPage token={token} settings={settings} devices={devices} />
  const ordersPage = gated('orders', <OrdersPage focusOrderId={route.orderId ?? null} onNavigate={navigate} />)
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
  const settingsPage = gated(
    'settings',
    <SettingsPage token={token} identity={identity} onSaved={applySettings} onRequestSignIn={() => setSignInOpen(true)} />,
  )
  const deliveryOrdersPage =
    effectiveIsEnabled('delivery_platforms') && permissions.includes('delivery_platforms.view')
      ? <DeliveryOrdersPage />
      : comingSoonPage

  return (
    <div className={`shell-app${resolvedView === 'pos' ? ' has-pos-view' : ''}`}>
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
          onLogout={() => void logout()}
          onSignIn={() => setSignInOpen(true)}
        />

        <main
          key={locationKey}
          className={`shell-content${resolvedView === 'pos' ? ' is-pos' : ''}${resolvedView === 'tables' ? ' is-tables' : ''}${resolvedView === 'products' ? ' is-products' : ''}${resolvedView === 'customers' ? ' is-customers' : ''}${resolvedView === 'inventory' ? ' is-inventory' : ''}${resolvedView === 'reports' ? ' is-reports' : ''}${resolvedView === 'settings' ? ' is-settings' : ''}`}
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
                <Route path="/reports" element={reportsPage} />
                <Route path="/delivery-orders" element={deliveryOrdersPage} />
                <Route path="/settings" element={settingsPage} />
                <Route path="/tables" element={tablesPage} />
                <Route path="/tables/reservations" element={tablesPage} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </div>
        </main>
      </div>

      {signInOpen || locked ? (
        <SignInDialog
          error={authError}
          locked={locked}
          initialMethod={locked ? 'pin' : 'password'}
          onLogin={login}
          onLoginPin={loginPin}
          onChangePin={changePin}
          onListPinUsers={listPinUsers}
          onSetup={setupOwner}
          onClose={() => {
            setSignInOpen(false)
            setLocked(false)
          }}
        />
      ) : null}
    </div>
  )
}
