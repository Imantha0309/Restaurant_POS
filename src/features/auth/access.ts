import type { AppView } from '../shell/navigation'

export interface AccessProfile {
  roleKey: string
  label: string
  landing: AppView
  views: AppView[]
}

const ALL_VIEWS: AppView[] = [
  'dashboard',
  'pos',
  'orders',
  'tables',
  'products',
  'customers',
  'inventory',
  'staff',
  'kitchen',
  'reports',
  'sales',
  'payments',
  'shifts',
  'cash',
  'settings',
  'employees',
  'roles',
  'menu',
  'coming-soon',
]

/** Screens a user may open, derived only from their permissions. */
const PERMISSION_VIEWS: Array<[string, AppView]> = [
  ['dashboard.view', 'dashboard'],
  ['pos.access', 'pos'],
  ['orders.view', 'orders'],
  ['tables.view', 'tables'],
  ['menu.view', 'products'],
  ['menu.view', 'menu'],
  ['customers.view', 'customers'],
  ['inventory.view', 'inventory'],
  ['staff.view', 'staff'],
  ['kitchen.view', 'kitchen'],
  ['reports.view', 'reports'],
  ['reports.view', 'sales'],
  ['operations.view', 'reports'],
  ['cash.view', 'payments'],
  ['cash.view', 'cash'],
  ['shifts.view', 'shifts'],
  ['settings.view', 'settings'],
  ['users.view', 'employees'],
  ['roles.view', 'roles'],
  ['roles.manage', 'roles'],
]

/** Landing order: operators start at their main work screen. */
const LANDING_ORDER: AppView[] = [
  'pos',
  'kitchen',
  'tables',
  'menu',
  'employees',
  'roles',
  'dashboard',
  'orders',
  'products',
  'inventory',
  'customers',
  'staff',
  'reports',
  'sales',
  'payments',
  'shifts',
  'cash',
  'settings',
]

/**
 * One central access map for the canonical roles. Custom roles get screens
 * from their permissions, so a new role works without a code change.
 */
const PROFILES: Record<string, AccessProfile> = {
  owner: { roleKey: 'owner', label: 'Owner', landing: 'dashboard', views: ALL_VIEWS },
  system_admin: { roleKey: 'system_admin', label: 'System Admin', landing: 'dashboard', views: ALL_VIEWS },
  branch_manager: {
    roleKey: 'branch_manager',
    label: 'Branch Manager',
    landing: 'dashboard',
    views: ALL_VIEWS,
  },
  cashier: {
    roleKey: 'cashier',
    label: 'Cashier',
    landing: 'pos',
    views: ['pos', 'menu', 'orders', 'reports', 'sales', 'payments', 'shifts', 'cash'],
  },
  accountant: {
    roleKey: 'accountant',
    label: 'Accountant',
    landing: 'reports',
    views: ['dashboard', 'reports', 'sales', 'payments', 'cash'],
  },
  waiter: { roleKey: 'waiter', label: 'Waiter', landing: 'tables', views: ['tables', 'orders', 'menu'] },
  kitchen_staff: {
    roleKey: 'kitchen_staff',
    label: 'Kitchen',
    landing: 'kitchen',
    views: ['kitchen'],
  },
}

const ROLE_LABELS: Record<string, string> = {
  owner: 'Owner',
  system_admin: 'System Admin',
  branch_manager: 'Branch Manager',
  cashier: 'Cashier',
  captain: 'Captain',
  waiter: 'Waiter',
  kitchen_staff: 'Kitchen',
  bartender: 'Bartender',
  storekeeper: 'Storekeeper',
  accountant: 'Accountant',
  delivery_rider: 'Delivery Rider',
}

export const CANONICAL_ROLE_KEYS = Object.keys(PROFILES)

export function roleLabel(key: string): string {
  return ROLE_LABELS[key] ?? key.replace(/_/g, ' ').replace(/^custom /, '').replace(/\b\w/g, (c) => c.toUpperCase())
}

export function profileFromPermissions(label: string, permissions: string[]): AccessProfile | null {
  const set = new Set(permissions)
  const views = PERMISSION_VIEWS.filter(([permission]) => set.has(permission)).map(([, view]) => view)
  const uniqueViews = [...new Set(views)]
  if (uniqueViews.length === 0) return null
  const landing = LANDING_ORDER.find((view) => uniqueViews.includes(view)) ?? uniqueViews[0]!
  return { roleKey: 'custom', label, landing, views: uniqueViews }
}

/**
 * The profile for a signed-in user. Users with only unknown roles get null,
 * which the app turns into the "No access" screen - never a blank page or
 * full access.
 */
export function accessProfileFor(roles: string[], permissions: string[] = []): AccessProfile | null {
  for (const role of roles) {
    const profile = PROFILES[role]
    if (profile) return profile
  }
  if (roles.length > 0 && permissions.length > 0) {
    return profileFromPermissions(roles.map(roleLabel).join(', '), permissions)
  }
  if (permissions.length > 0) {
    return profileFromPermissions('Employee', permissions)
  }
  return null
}

export function primaryRoleLabel(roles: string[]): string {
  const profile = accessProfileFor(roles)
  if (profile) return profile.label
  return roles.length > 0 ? roles.map(roleLabel).join(', ') : 'No role'
}

/** Role identity key used for colour tokens on `data-role` elements. */
export function roleKeyFor(roles: string[]): string {
  const primary = accessProfileFor(roles)?.roleKey ?? roles[0] ?? ''
  if (primary === 'system_admin') return 'owner'
  if (primary === 'storekeeper' || primary === 'inventory') return 'inventory_staff'
  if (primary === 'kitchen') return 'kitchen_staff'
  if (
    primary === 'owner' ||
    primary === 'branch_manager' ||
    primary === 'cashier' ||
    primary === 'waiter' ||
    primary === 'kitchen_staff' ||
    primary === 'inventory_staff' ||
    primary === 'accountant'
  ) {
    return primary
  }
  return ''
}

/**
 * Where to go when a role asks for a screen it may not open.
 * Null means "stay put": either the screen is allowed, or we are already at
 * the landing path and navigating again would loop forever.
 */
export function redirectTarget(
  profile: AccessProfile | null,
  currentView: AppView,
  currentPath: string,
  landingPath: string,
): string | null {
  if (!profile) return null
  if (profile.views.includes(currentView)) return null
  return currentPath === landingPath ? null : landingPath
}
