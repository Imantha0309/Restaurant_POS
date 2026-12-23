import { FeatureGate } from '../../components/common/FeatureGate'
import type { AuthIdentity } from '../../types/electron-api'
import { settingString } from '../shell/hooks/useAppSettings'
import type { AppView } from '../shell/navigation'
import {
  DashboardHeader,
  FeaturedMenuItem,
  LowStockAlerts,
  OrderStatusChart,
  PaymentBreakdown,
  QuickActionsPanel,
  RecentTransactions,
  SalesOverview,
  TableStatusPanel,
  TopSellingItems,
} from './components'
import { OperationsBoard } from './components/OperationsBoard'
import { useDashboardState } from './hooks/useDashboardState'
import { useOperationsSnapshot } from './hooks/useOperationsSnapshot'
import './dashboard.css'

interface DashboardPageProps {
  token: string | null
  identity: AuthIdentity | null
  settings: Record<string, unknown>
  isEnabled: (key: string) => boolean
  permissions: string[]
  onNavigate: (view: AppView, module?: string) => void
}

export function DashboardPage({
  token,
  identity,
  settings,
  isEnabled,
  permissions,
  onNavigate,
}: DashboardPageProps) {
  const state = useDashboardState()
  const operations = useOperationsSnapshot(token)
  const restaurantName = settingString(settings, 'restaurant.name', 'LankaServe RMS')
  const timezone = settingString(settings, 'localization.timezone', 'Asia/Colombo')

  return (
    <div className="dash-page">
      <DashboardHeader
        identity={identity}
        restaurantName={restaurantName}
        timezone={timezone}
        dateRange={state.dateRange}
        onDateRangeChange={state.setDateRange}
        now={state.now}
        lastRefreshed={state.lastRefreshed}
        onRefresh={state.refresh}
      />

      <OperationsBoard
        snapshot={operations.snapshot}
        error={operations.error}
        onNavigate={onNavigate}
      />

      <section className="dash-analytics-grid">
        <SalesOverview
          points={state.salesPoints}
          metric={state.metric}
          onMetricChange={state.setMetric}
          dateRange={state.dateRange}
        />
        <OrderStatusChart />
      </section>

      <section className="dash-operations-grid">
        <QuickActionsPanel
          isEnabled={isEnabled}
          permissions={permissions}
          onNavigate={onNavigate}
        />
        <TopSellingItems />
        <PaymentBreakdown />
      </section>

      <section className="dash-detail-grid">
        <FeatureGate featureKey="tables" isEnabled={isEnabled}>
          {permissions.includes('tables.view') ? (
            <TableStatusPanel onNavigate={onNavigate} />
          ) : null}
        </FeatureGate>

        <FeatureGate featureKey="inventory" isEnabled={isEnabled}>
          {permissions.includes('inventory.view') ? (
            <LowStockAlerts />
          ) : null}
        </FeatureGate>

        <FeaturedMenuItem
          item={state.featuredItem}
          onPrevious={state.previousFeature}
          onNext={state.nextFeature}
        />
      </section>

      <RecentTransactions
        onViewAll={() => onNavigate('orders')}
        onTransactionClick={(id) => onNavigate('orders', id)}
      />
    </div>
  )
}
