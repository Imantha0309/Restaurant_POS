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
  'settings',
  'coming-soon',
]

/**
 * One central access map for the canonical roles. The menu, the route guard
 * and the backend permissions all derive from the same role names.
 */
const PROFILES: Record<string, AccessProfile> = {
  owner: { roleKey: 'owner', label: 'Owner', landing: 'dashboard', views: ALL_VIEWS },
  branch_manager: {
    roleKey: 'branch_manager',
    label: 'Branch Manager',
    landing: 'dashboard',
    views: ALL_VIEWS,
  },
  cashier: { roleKey: 'cashier', label: 'Cashier', landing: 'pos', views: ['pos', 'orders'] },
  waiter: { roleKey: 'waiter', label: 'Waiter', landing: 'tables', views: ['tables', 'orders'] },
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
  return ROLE_LABELS[key] ?? key.replace(/_/g, ' ')
}

/**
 * The profile for a signed-in user. Users with only "extra" roles get null,
 * which the app turns into the "No access" screen - never a blank page or
 * full access.
 */
export function accessProfileFor(roles: string[]): AccessProfile | null {
  for (const role of roles) {
    const profile = PROFILES[role]
    if (profile) return profile
  }
  return null
}

export function primaryRoleLabel(roles: string[]): string {
  const profile = accessProfileFor(roles)
  if (profile) return profile.label
  return roles.length > 0 ? roles.map(roleLabel).join(', ') : 'No role'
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
