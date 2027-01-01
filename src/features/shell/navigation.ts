import {
  BarChart3,
  Boxes,
  CalendarCheck,
  ChefHat,
  ClipboardCheck,
  ClipboardList,
  Clock,
  CreditCard,
  LayoutDashboard,
  LayoutGrid,
  ReceiptText,
  ScanLine,
  Settings,
  ShieldCheck,
  Store,
  Tags,
  Truck,
  UserRound,
  UsersRound,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

export type AppView =
  | 'dashboard'
  | 'pos'
  | 'orders'
  | 'tables'
  | 'products'
  | 'customers'
  | 'inventory'
  | 'staff'
  | 'kitchen'
  | 'reports'
  | 'sales'
  | 'payments'
  | 'shifts'
  | 'cash'
  | 'settings'
  | 'employees'
  | 'roles'
  | 'menu'
  | 'coming-soon'

export interface NavigationItem {
  key: string
  label: string
  path: string
  icon: LucideIcon
  featureKey: string
  permission: string
  view: AppView
  module?: string
  badge?: number
  implemented: boolean
  children?: NavigationItem[]
}

export interface NavigationGroup {
  key: string
  label: string
  items: NavigationItem[]
}

export const ROUTE_PATHS = {
  dashboard: '/',
  pos: '/pos',
  orders: '/orders',
  tables: '/tables',
  products: '/products',
  customers: '/customers',
  inventory: '/inventory',
  staff: '/staff',
  kitchen: '/kitchen',
  reports: '/reports',
  sales: '/sales',
  payments: '/payments',
  shifts: '/shifts',
  cash: '/cash',
  settings: '/settings',
  employees: '/employees',
  roles: '/roles',
  menu: '/menu',
  reservations: '/tables/reservations',
} as const

/**
 * Central navigation source of truth.
 *
 * Items marked `implemented: false` are intentionally hidden from the rail.
 * They remain here so future pages can be wired in without restructuring the shell.
 */
export const NAVIGATION_GROUPS: NavigationGroup[] = [
  {
    key: 'main',
    label: 'Main',
    items: [
      {
        key: 'dashboard',
        label: 'Dashboard',
        path: ROUTE_PATHS.dashboard,
        icon: LayoutDashboard,
        featureKey: 'dashboard',
        permission: 'dashboard.view',
        view: 'dashboard',
        implemented: true,
      },
    ],
  },
  {
    key: 'operations',
    label: 'Operations',
    items: [
      {
        key: 'pos',
        label: 'POS Billing',
        path: ROUTE_PATHS.pos,
        icon: ScanLine,
        featureKey: 'pos_billing',
        permission: 'pos.access',
        view: 'pos',
        implemented: true,
      },
      {
        key: 'orders',
        label: 'Orders',
        path: ROUTE_PATHS.orders,
        icon: ClipboardList,
        featureKey: 'orders',
        permission: 'orders.view',
        view: 'orders',
        implemented: true,
      },
      {
        key: 'menu',
        label: 'Menu & Ordering',
        path: ROUTE_PATHS.menu,
        icon: UtensilsCrossed,
        featureKey: 'menu_management',
        permission: 'menu.view',
        view: 'menu',
        implemented: true,
      },
      {
        key: 'tables',
        label: 'Tables & Floor Plan',
        path: ROUTE_PATHS.tables,
        icon: LayoutGrid,
        featureKey: 'tables',
        permission: 'tables.view',
        view: 'tables',
        implemented: true,
        children: [
          {
            key: 'tables-floor-plan',
            label: 'Floor Plan',
            path: ROUTE_PATHS.tables,
            icon: LayoutGrid,
            featureKey: 'tables',
            permission: 'tables.view',
            view: 'tables',
            implemented: true,
          },
          {
            key: 'reservations',
            label: 'Reservations',
            path: ROUTE_PATHS.reservations,
            icon: CalendarCheck,
            featureKey: 'tables',
            permission: 'tables.view',
            view: 'tables',
            module: 'reservations',
            implemented: true,
          },
        ],
      },
      {
        key: 'kitchen',
        label: 'Kitchen Display System',
        path: '/kitchen',
        icon: ChefHat,
        featureKey: 'kitchen_kot',
        permission: 'kitchen.view',
        view: 'kitchen',
        module: 'Kitchen KOT',
        implemented: true,
      },
      {
        key: 'delivery-orders',
        label: 'Delivery Orders',
        path: '/delivery-orders',
        icon: Truck,
        featureKey: 'delivery_platforms',
        permission: 'delivery_platforms.view',
        view: 'orders',
        implemented: true,
      },
      {
        key: 'takeaway',
        label: 'Takeaway / Delivery',
        path: '/takeaway',
        icon: Truck,
        featureKey: 'pos_billing',
        permission: 'pos.access',
        view: 'pos',
        implemented: false,
      },
      {
        key: 'staff',
        label: 'Staff',
        path: ROUTE_PATHS.staff,
        icon: UserRound,
        featureKey: 'staff',
        permission: 'staff.view',
        view: 'staff',
        implemented: true,
      },
    ],
  },
  {
    key: 'customers-products',
    label: 'Customers & Products',
    items: [
      {
        key: 'customers',
        label: 'Customers',
        path: '/customers',
        icon: UsersRound,
        featureKey: 'customers',
        permission: 'customers.view',
        view: 'customers',
        implemented: true,
      },
      {
        key: 'products',
        label: 'Products / Menu',
        path: '/products',
        icon: UtensilsCrossed,
        featureKey: 'menu_management',
        permission: 'menu.view',
        view: 'products',
        module: 'Menu Management',
        implemented: true,
      },
      {
        key: 'categories',
        label: 'Categories',
        path: '/categories',
        icon: Tags,
        featureKey: 'menu_management',
        permission: 'menu.view',
        view: 'coming-soon',
        module: 'Categories',
        implemented: false,
      },
      {
        key: 'inventory',
        label: 'Inventory / Stock',
        path: '/inventory',
        icon: Boxes,
        featureKey: 'inventory',
        permission: 'inventory.view',
        view: 'inventory',
        implemented: true,
      },
      {
        key: 'suppliers',
        label: 'Suppliers',
        path: '/suppliers',
        icon: Truck,
        featureKey: 'suppliers',
        permission: 'suppliers.view',
        view: 'coming-soon',
        module: 'Suppliers',
        implemented: false,
      },
    ],
  },
  {
    key: 'business',
    label: 'Business Management',
    items: [
      {
        key: 'employees',
        label: 'Employees',
        path: ROUTE_PATHS.employees,
        icon: UserRound,
        featureKey: 'rbac',
        permission: 'users.view',
        view: 'employees',
        module: 'Employees',
        implemented: true,
      },
      {
        key: 'roles',
        label: 'Roles & Permissions',
        path: ROUTE_PATHS.roles,
        icon: ShieldCheck,
        featureKey: 'rbac',
        permission: 'roles.view',
        view: 'roles',
        module: 'Roles & Permissions',
        implemented: true,
      },
      {
        key: 'sales',
        label: 'Sales & Transactions',
        path: ROUTE_PATHS.sales,
        icon: ReceiptText,
        featureKey: 'reports_analytics',
        permission: 'reports.view',
        view: 'sales',
        module: 'Sales & Transactions',
        implemented: true,
      },
      {
        key: 'payments',
        label: 'Payments',
        path: ROUTE_PATHS.payments,
        icon: CreditCard,
        featureKey: 'cash_management',
        permission: 'cash.view',
        view: 'payments',
        module: 'Payments',
        implemented: true,
      },
      {
        key: 'shifts',
        label: 'Shift Management',
        path: ROUTE_PATHS.shifts,
        icon: Clock,
        featureKey: 'cash_management',
        permission: 'shifts.view',
        view: 'shifts',
        module: 'Shift Management',
        implemented: true,
      },
      {
        key: 'cash',
        label: 'Cash Management',
        path: ROUTE_PATHS.cash,
        icon: Wallet,
        featureKey: 'cash_management',
        permission: 'cash.view',
        view: 'cash',
        module: 'Cash Management',
        implemented: true,
      },
      {
        key: 'reports',
        label: 'Reports & Analytics',
        path: ROUTE_PATHS.reports,
        icon: BarChart3,
        featureKey: 'reports_analytics',
        permission: 'reports.view',
        view: 'reports',
        implemented: true,
      },
    ],
  },
  {
    key: 'administration',
    label: 'Administration',
    items: [
      {
        key: 'branches',
        label: 'Branch Management',
        path: '/branches',
        icon: Store,
        featureKey: 'multi_branch',
        permission: 'settings.view',
        view: 'coming-soon',
        module: 'Branch Management',
        implemented: false,
      },
      {
        key: 'settings',
        label: 'Settings',
        path: '/settings',
        icon: Settings,
        featureKey: 'settings',
        permission: 'settings.view',
        view: 'settings',
        implemented: true,
      },

      {
        key: 'approvals',
        label: 'Approvals',
        path: '/approvals',
        icon: ClipboardCheck,
        featureKey: 'rbac',
        permission: 'users.manage',
        view: 'coming-soon',
        module: 'Approvals',
        implemented: false,
      },
      {
        key: 'features',
        label: 'Feature Access',
        path: '/feature-access',
        icon: ShieldCheck,
        featureKey: 'feature_flags',
        permission: 'features.manage',
        view: 'coming-soon',
        module: 'Feature Flags',
        implemented: false,
      },
    ],
  },
]

export const SEARCH_ITEMS = NAVIGATION_GROUPS.flatMap((group) =>
  group.items.filter((item) => item.implemented).map((item) => ({
    key: item.key,
    label: item.label,
    path: item.path,
  })),
)

export interface ResolvedRoute {
  view: AppView
  module: string | null
  orderId?: string
  tableStatus?: string | null
  focusReservations?: boolean
}

export function resolveRoute(pathname: string, search = ''): ResolvedRoute {
  if (pathname === '/' || pathname === ROUTE_PATHS.dashboard) {
    return { view: 'dashboard', module: null }
  }

  if (pathname === ROUTE_PATHS.pos) {
    return { view: 'pos', module: null }
  }

  if (pathname === ROUTE_PATHS.orders) {
    return { view: 'orders', module: null }
  }

  const orderMatch = pathname.match(/^\/orders\/([^/]+)$/)
  if (orderMatch) {
    let orderId = orderMatch[1] ?? ''
    try {
      orderId = decodeURIComponent(orderId)
    } catch {
      orderId = orderMatch[1] ?? ''
    }
    return { view: 'orders', module: orderId, orderId }
  }

  if (pathname === ROUTE_PATHS.reservations) {
    return { view: 'tables', module: 'reservations', focusReservations: true }
  }

  if (pathname === ROUTE_PATHS.tables) {
    const status = new URLSearchParams(search).get('status')
    return { view: 'tables', module: status, tableStatus: status }
  }

  if (pathname === ROUTE_PATHS.products) {
    return { view: 'products', module: null }
  }

  if (pathname === ROUTE_PATHS.customers) {
    return { view: 'customers', module: null }
  }

  if (pathname === ROUTE_PATHS.inventory) {
    return { view: 'inventory', module: null }
  }

  if (pathname === ROUTE_PATHS.staff) {
    return { view: 'staff', module: null }
  }

  if (pathname === ROUTE_PATHS.kitchen) {
    return { view: 'kitchen', module: null }
  }

  if (pathname === ROUTE_PATHS.reports) {
    return { view: 'reports', module: null }
  }

  if (pathname === ROUTE_PATHS.sales) {
    return { view: 'sales', module: null }
  }

  if (pathname === ROUTE_PATHS.payments) {
    return { view: 'payments', module: null }
  }

  if (pathname === ROUTE_PATHS.shifts) {
    return { view: 'shifts', module: null }
  }

  if (pathname === ROUTE_PATHS.cash) {
    return { view: 'cash', module: null }
  }

  if (pathname === ROUTE_PATHS.settings) {
    return { view: 'settings', module: null }
  }

  if (pathname === ROUTE_PATHS.employees) {
    return { view: 'employees', module: null }
  }

  if (pathname === ROUTE_PATHS.roles) {
    return { view: 'roles', module: null }
  }

  if (pathname === ROUTE_PATHS.menu) {
    return { view: 'menu', module: null }
  }

  return { view: 'dashboard', module: null }
}

export function pathForView(view: AppView, module?: string | null): string {
  switch (view) {
    case 'dashboard':
      return ROUTE_PATHS.dashboard
    case 'pos':
      return ROUTE_PATHS.pos
    case 'orders':
      return module ? `${ROUTE_PATHS.orders}/${encodeURIComponent(module)}` : ROUTE_PATHS.orders
    case 'tables':
      if (module === 'reservations') return ROUTE_PATHS.reservations
      return module
        ? `${ROUTE_PATHS.tables}?status=${encodeURIComponent(module)}`
        : ROUTE_PATHS.tables
    case 'coming-soon':
      return ROUTE_PATHS.dashboard
    case 'customers':
      return ROUTE_PATHS.customers
    case 'inventory':
      return ROUTE_PATHS.inventory
    case 'staff':
      return ROUTE_PATHS.staff
    case 'kitchen':
      return ROUTE_PATHS.kitchen
    case 'reports':
      return ROUTE_PATHS.reports
    case 'sales':
      return ROUTE_PATHS.sales
    case 'payments':
      return ROUTE_PATHS.payments
    case 'shifts':
      return ROUTE_PATHS.shifts
    case 'cash':
      return ROUTE_PATHS.cash
    case 'settings':
      return ROUTE_PATHS.settings
    case 'products':
      return ROUTE_PATHS.products
    case 'employees':
      return ROUTE_PATHS.employees
    case 'roles':
      return ROUTE_PATHS.roles
    case 'menu':
      return ROUTE_PATHS.menu
  }
}

export function isActivePath(itemPath: string, currentPath: string): boolean {
  if (itemPath === '/') return currentPath === '/'
  return currentPath === itemPath || currentPath.startsWith(`${itemPath}/`)
}

export function isNavigationItemAllowed(
  item: NavigationItem,
  isEnabled: (key: string) => boolean,
  permissions: string[],
): boolean {
  return item.implemented && isEnabled(item.featureKey) && permissions.includes(item.permission)
}

export function getVisibleNavigation(
  isEnabled: (key: string) => boolean,
  permissions: string[],
  allowedViews?: AppView[],
): NavigationGroup[] {
  const isAllowed = (item: NavigationItem) =>
    isNavigationItemAllowed(item, isEnabled, permissions) &&
    (!allowedViews || allowedViews.includes(item.view))
  return NAVIGATION_GROUPS.map((group) => ({
    ...group,
    items: group.items
      .filter(isAllowed)
      .map((item) => ({
        ...item,
        children: item.children?.filter(isAllowed),
      })),
  })).filter((group) => group.items.length > 0)
}
