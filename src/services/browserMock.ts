/**
 * Browser development mock for ElectronApi.
 *
 * Used automatically when window.electronAPI is not present (i.e. running
 * via `npm run dev` in a browser instead of inside Electron). It persists
 * users and sessions in localStorage so the full auth flow works without
 * the desktop backend.
 */

import type {
  AvailabilityRecord,
  AuthIdentity,
  BranchPerformance,
  CashierPerformance,
  CashMovementRecord,
  CashShiftRecord,
  CategoryPerformance,
  DailySalesTrend,
  ElectronApi,
  InventoryMovementRecord,
  InventoryUnitConversionRecord,
  IpcResult,
  MenuCategory,
  MenuImageFetchResult,
  MenuImageSearchResult,
  MenuProduct,
  PaymentMethodBreakdown,
  PolicyView,
  PosSaleRecord,
  PositionRecord,
  RefundRecord,
  SalesReport,
  SalesReportRow,
  SalesSummary,
  ShiftCashSummary,
  StaffRecord,
  TopSellingProduct,
} from '../types/electron-api'
import { CATEGORIES, PRODUCTS } from '../features/pos/data/sampleData'
import type { TableOrderRecord, TablesSnapshot } from '../features/tables/types'
import { SAMPLE_TABLES_SNAPSHOT } from '../features/tables/data/sampleData'

// ΓöÇΓöÇ Storage keys ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
const USERS_KEY = 'mock_users'
const SESSIONS_KEY = 'mock_sessions'
const CURRENT_SESSION_KEY = 'mock_current_session'
const CUSTOMERS_KEY = 'mock_customers'
const DEVICES_KEY = 'mock_devices'
const FINANCE_KEY = 'mock_finance_state_v1'

// ΓöÇΓöÇ Tiny types ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
interface StoredUser {
  id: number
  username: string
  fullName: string
  email?: string | null
  phone?: string
  employeeId?: string | null
  employmentStatus?: string
  branchId?: number | null
  positionId?: number | null
  password: string
  pin?: string
  mustChangePin?: boolean
  roles: string[]
  permissions: string[]
  isActive: boolean
}

const MOCK_BRANCHES = [
  { id: 1, uid: null, name: 'Main Branch', code: 'BR1', address: '', phone: '', isActive: true, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
  { id: 2, uid: null, name: 'Colombo Fort Branch', code: 'BR2', address: '', phone: '', isActive: true, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
  { id: 3, uid: null, name: 'Kandy Branch', code: 'BR3', address: '', phone: '', isActive: true, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
]

const MOCK_PERMISSION_CATALOG = [
  { key: 'dashboard', label: 'Dashboard', permissions: [
    { key: 'dashboard.view', description: 'View the dashboard' },
    { key: 'dashboard.export', description: 'Export dashboard data' },
  ] },
  { key: 'employees', label: 'Employee Management', permissions: [
    { key: 'users.view', description: 'View employees' },
    { key: 'users.manage', description: 'Create and update employees' },
  ] },
  { key: 'roles', label: 'Role Management', permissions: [
    { key: 'roles.view', description: 'View roles and permissions' },
    { key: 'roles.manage', description: 'Create and edit roles and permissions' },
  ] },
  { key: 'orders', label: 'Order Management', permissions: [
    { key: 'orders.view', description: 'View orders' },
    { key: 'orders.create', description: 'Create customer orders' },
    { key: 'orders.cancelSent', description: 'Cancel sent order items' },
  ] },
  { key: 'delivery_platforms', label: 'Delivery Platforms', permissions: [
    { key: 'delivery_platforms.view', description: 'View delivery platform connections' },
    { key: 'delivery_platforms.manage', description: 'Manage delivery platform connections' },
  ] },
  { key: 'kitchen', label: 'Kitchen Management', permissions: [
    { key: 'kitchen.view', description: 'View kitchen tickets' },
    { key: 'kitchen.updateStatus', description: 'Change food preparation status' },
  ] },
  { key: 'menu', label: 'Menu Management', permissions: [
    { key: 'menu.view', description: 'View the menu' },
    { key: 'menu.manage', description: 'Create and edit menu items' },
    { key: 'menu.markSoldOut', description: 'Mark menu items sold out' },
  ] },
  { key: 'categories', label: 'Menu Categories', permissions: [
    { key: 'categories.view', description: 'View menu categories' },
    { key: 'categories.manage', description: 'Manage menu categories' },
  ] },
  { key: 'billing', label: 'Billing Management', permissions: [
    { key: 'pos.access', description: 'Use POS billing' },
    { key: 'billing.print', description: 'Print bills and receipts' },
    { key: 'billing.reopen', description: 'Reopen a completed bill' },
    { key: 'payments.take', description: 'Take payments' },
    { key: 'refunds.issue', description: 'Issue refunds' },
    { key: 'refunds.approve', description: 'Approve refunds' },
    { key: 'discount.apply', description: 'Apply discounts' },
    { key: 'discount.approve', description: 'Approve discounts' },
  ] },
  { key: 'tables', label: 'Table Management', permissions: [
    { key: 'tables.view', description: 'View tables' },
    { key: 'tables.manage', description: 'Manage the table layout' },
    { key: 'tables.operate', description: 'Run table service' },
    { key: 'tables.assign_waiter', description: 'Assign waiters to tables' },
    { key: 'tables.modify_others', description: 'Modify other waiters orders' },
    { key: 'reservations.manage', description: 'Manage reservations' },
  ] },
  { key: 'customers', label: 'Customer Management', permissions: [
    { key: 'customers.view', description: 'View customers' },
    { key: 'customers.manage', description: 'Create and edit customers' },
  ] },
  { key: 'inventory', label: 'Inventory', permissions: [
    { key: 'inventory.view', description: 'View inventory' },
    { key: 'inventory.manage', description: 'Manage inventory' },
    { key: 'inventory.override', description: 'Override inventory checks' },
  ] },
  { key: 'suppliers', label: 'Supplier Management', permissions: [
    { key: 'suppliers.view', description: 'View suppliers' },
    { key: 'suppliers.manage', description: 'Manage suppliers' },
  ] },
  { key: 'purchases', label: 'Purchase Management', permissions: [
    { key: 'purchases.view', description: 'View purchases' },
    { key: 'purchases.manage', description: 'Manage purchases' },
  ] },
  { key: 'expenses', label: 'Expense Management', permissions: [
    { key: 'expenses.view', description: 'View expenses' },
    { key: 'expenses.manage', description: 'Manage expenses' },
  ] },
  { key: 'staff', label: 'Staff Management', permissions: [
    { key: 'staff.view', description: 'View staff' },
    { key: 'staff.manage', description: 'Manage staff' },
    { key: 'attendance.view', description: 'View attendance' },
    { key: 'attendance.manage', description: 'Manage attendance' },
    { key: 'devices.manage', description: 'Manage devices' },
  ] },
  { key: 'finance', label: 'Finance & Reporting', permissions: [
    { key: 'reports.view', description: 'View reports' },
    { key: 'reports.viewAll', description: 'View reports across all branches' },
    { key: 'reports.viewBranch', description: 'View branch reports' },
    { key: 'reports.viewShift', description: 'View shift reports' },
    { key: 'reports.export', description: 'Export reports' },
    { key: 'shifts.view', description: 'View cashier shifts' },
    { key: 'shifts.manage', description: 'Open and close cashier shifts' },
    { key: 'shifts.review', description: 'Review shift cash discrepancies' },
    { key: 'cash.view', description: 'View cash drawer summaries' },
    { key: 'cash.manage', description: 'Record cash movements' },
    { key: 'operations.view', description: 'View branch operations' },
  ] },
  { key: 'settings', label: 'Settings & System', permissions: [
    { key: 'settings.view', description: 'View settings' },
    { key: 'settings.manage', description: 'Update settings' },
    { key: 'features.manage', description: 'Manage optional features' },
    { key: 'branches.view', description: 'View branches' },
    { key: 'branches.manage', description: 'Manage branches' },
    { key: 'audit.view', description: 'View audit logs' },
    { key: 'audit.export', description: 'Export audit logs' },
    { key: 'backup.create', description: 'Create backups' },
    { key: 'backup.restore', description: 'Restore backups' },
  ] },
]

const MOCK_ROLES: Array<{ id: number; key: string; name: string; description: string | null; isSystem: boolean; isActive: boolean }> = [
  { id: 1, key: 'owner', name: 'Owner', description: 'Full access', isSystem: true, isActive: true },
  { id: 2, key: 'branch_manager', name: 'Branch Manager', description: 'Runs one branch', isSystem: true, isActive: true },
  { id: 3, key: 'cashier', name: 'Cashier', description: 'Billing and payments', isSystem: true, isActive: true },
  { id: 4, key: 'waiter', name: 'Waiter', description: 'Takes orders', isSystem: true, isActive: true },
  { id: 5, key: 'kitchen_staff', name: 'Kitchen Staff', description: 'Prepares food', isSystem: true, isActive: true },
  { id: 6, key: 'accountant', name: 'Accountant', description: 'Views financial reports', isSystem: true, isActive: true },
]

const OWNER_PERMISSIONS = [
  'app.access', 'users.view', 'users.manage', 'roles.view', 'roles.manage', 'features.manage',
  'settings.view', 'settings.manage', 'audit.view', 'audit.export', 'backup.create', 'backup.restore',
  'dashboard.view', 'dashboard.export', 'branches.view', 'branches.manage', 'staff.view', 'staff.manage',
  'menu.view', 'menu.manage', 'menu.markSoldOut', 'categories.view', 'categories.manage',
  'tables.view', 'tables.manage', 'tables.operate', 'tables.assign_waiter', 'tables.modify_others',
  'reservations.manage', 'orders.view', 'orders.create', 'orders.cancelSent', 'customers.view',
  'customers.manage', 'delivery_platforms.view', 'delivery_platforms.manage', 'kitchen.view',
  'kitchen.updateStatus', 'pos.access', 'billing.print', 'billing.reopen', 'payments.take',
  'refunds.issue', 'refunds.approve', 'discount.apply', 'discount.approve', 'inventory.view',
  'inventory.manage', 'inventory.override', 'suppliers.view', 'suppliers.manage', 'purchases.view',
  'purchases.manage', 'expenses.view', 'expenses.manage', 'attendance.view', 'attendance.manage',
  'shifts.view', 'shifts.manage', 'shifts.review', 'reports.view', 'reports.viewAll',
  'reports.viewBranch', 'reports.viewShift', 'reports.export', 'operations.view', 'cash.view',
  'cash.manage',
]

const BRANCH_MANAGER_PERMISSIONS = [
  'app.access', 'dashboard.view', 'users.view', 'users.manage', 'roles.view', 'settings.view',
  'audit.view', 'backup.create', 'branches.view', 'operations.view', 'pos.access', 'orders.view',
  'orders.create', 'orders.cancelSent', 'tables.view', 'tables.manage', 'tables.operate',
  'tables.assign_waiter', 'tables.modify_others', 'reservations.manage', 'billing.print',
  'kitchen.view', 'kitchen.updateStatus', 'menu.view', 'menu.manage', 'menu.markSoldOut',
  'inventory.view', 'inventory.manage', 'inventory.override', 'suppliers.view', 'staff.view',
  'staff.manage', 'devices.manage', 'customers.view', 'cash.view', 'cash.manage', 'shifts.view',
  'shifts.manage', 'shifts.review', 'reports.view', 'reports.viewBranch', 'refunds.issue',
  'payments.take', 'discount.apply',
]

const CASHIER_PERMISSIONS = [
  'app.access', 'dashboard.view', 'pos.access', 'orders.view', 'orders.create', 'customers.view',
  'payments.take', 'discount.apply', 'billing.print', 'reservations.manage', 'reports.view',
  'reports.viewShift', 'shifts.view', 'shifts.manage', 'cash.view', 'cash.manage',
  'menu.view', 'tables.view', 'tables.operate',
]

const ACCOUNTANT_PERMISSIONS = [
  'app.access', 'settings.view', 'dashboard.view', 'cash.view', 'reports.view',
]

const MOCK_ROLE_PERMISSIONS = new Map<number, string[]>([
  [1, OWNER_PERMISSIONS],
  [2, BRANCH_MANAGER_PERMISSIONS],
  [3, CASHIER_PERMISSIONS],
  [4, ['app.access', 'dashboard.view', 'orders.view', 'tables.view', 'tables.operate', 'orders.create', 'menu.view', 'billing.print', 'reservations.manage']],
  [5, ['app.access', 'kitchen.view', 'kitchen.updateStatus', 'orders.view', 'menu.view', 'menu.markSoldOut']],
  [6, ACCOUNTANT_PERMISSIONS],
])

/** Dev-demo accounts: the browser mock only runs in development (npm run dev). */
const DEMO_USERS: StoredUser[] = [
  { id: 1, username: 'owner', fullName: 'Demo Owner', password: 'DemoPass123!', pin: '1000', roles: ['owner'], permissions: OWNER_PERMISSIONS, branchId: null, employmentStatus: 'active', isActive: true },
  { id: 2, username: 'manager', fullName: 'Demo Branch Manager', password: 'DemoPass123!', pin: '2000', roles: ['branch_manager'], permissions: BRANCH_MANAGER_PERMISSIONS, branchId: 1, employmentStatus: 'active', isActive: true },
  { id: 3, username: 'cashier', fullName: 'Demo Cashier', password: 'DemoPass123!', pin: '3000', roles: ['cashier'], permissions: CASHIER_PERMISSIONS, branchId: 1, employmentStatus: 'active', isActive: true },
  { id: 4, username: 'waiter', fullName: 'Demo Waiter', password: 'DemoPass123!', pin: '4000', roles: ['waiter'], permissions: MOCK_ROLE_PERMISSIONS.get(4) ?? [], branchId: 1, employmentStatus: 'active', isActive: true },
  { id: 5, username: 'kitchen', fullName: 'Demo Kitchen Staff', password: 'DemoPass123!', pin: '5000', roles: ['kitchen_staff'], permissions: MOCK_ROLE_PERMISSIONS.get(5) ?? [], branchId: 1, employmentStatus: 'active', isActive: true },
  { id: 6, username: 'accountant', fullName: 'Demo Accountant', password: 'DemoPass123!', pin: '6000', roles: ['accountant'], permissions: ACCOUNTANT_PERMISSIONS, branchId: 1, employmentStatus: 'active', isActive: true },
  { id: 7, username: 'cashier2', fullName: 'Demo Cashier Two', password: 'DemoPass123!', pin: '7000', roles: ['cashier'], permissions: CASHIER_PERMISSIONS, branchId: 2, employmentStatus: 'active', isActive: true },
]

type SessionStore = Record<string, AuthIdentity>

interface StoredDevice {
  id: number
  name: string
  status: 'pending' | 'active' | 'revoked'
  code?: string
  expiresAt?: string
  pairedAt?: string | null
  lastSeenAt?: string | null
  createdAt: string
}

function readDevices(): StoredDevice[] {
  try {
    return JSON.parse(localStorage.getItem(DEVICES_KEY) ?? '[]') as StoredDevice[]
  } catch {
    return []
  }
}

function writeDevices(devices: StoredDevice[]): void {
  localStorage.setItem(DEVICES_KEY, JSON.stringify(devices))
}

function toDeviceResult(device: StoredDevice) {
  return {
    id: device.id,
    name: device.name,
    status: device.status,
    pairedAt: device.pairedAt ?? null,
    lastSeenAt: device.lastSeenAt ?? null,
    createdAt: device.createdAt,
  }
}

// ΓöÇΓöÇ Helpers ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
function migrateUsers(raw: StoredUser[]): StoredUser[] {
  const byId = new Map(raw.map((user) => [user.id, user]))
  const next: StoredUser[] = raw.map((user) => ({ ...user }))
  for (const demo of DEMO_USERS) {
    const existing = byId.get(demo.id)
    const rolePerms = new Set<string>()
    for (const roleKey of existing?.roles ?? demo.roles) {
      const role = MOCK_ROLES.find((item) => item.key === roleKey)
      if (role) for (const key of MOCK_ROLE_PERMISSIONS.get(role.id) ?? []) rolePerms.add(key)
    }
    if (existing) {
      existing.roles = existing.roles.length > 0 ? existing.roles : demo.roles
      existing.permissions = demo.roles.some((r) => existing.roles.includes(r)) && existing.roles.every((r) => demo.roles.includes(r))
        ? [...(MOCK_ROLE_PERMISSIONS.get(MOCK_ROLES.find((r) => r.key === existing.roles[0])?.id ?? 0) ?? [])]
        : [...rolePerms]
      existing.branchId = demo.branchId
      existing.employmentStatus = existing.employmentStatus ?? demo.employmentStatus
      existing.pin = existing.pin ?? demo.pin
      existing.password = existing.password ?? demo.password
    } else {
      next.push({ ...demo })
    }
  }
  next.sort((a, b) => a.id - b.id)
  return next
}

function readUsers(): StoredUser[] {
  try {
    const stored = localStorage.getItem(USERS_KEY)
    if (stored) {
      const parsed = JSON.parse(stored) as StoredUser[]
      if (Array.isArray(parsed)) {
        const migrated = migrateUsers(parsed)
        writeUsers(migrated)
        return migrated
      }
    }
    writeUsers(DEMO_USERS)
    return DEMO_USERS.map((user) => ({ ...user }))
  } catch {
    return []
  }
}

function identityFromUser(user: StoredUser): AuthIdentity {
  const isGlobal = user.roles.includes('owner') || user.roles.includes('system_admin')
  return {
    userId: user.id,
    username: user.username,
    fullName: user.fullName,
    roles: user.roles,
    permissions: user.permissions ?? [],
    branchIds: isGlobal ? [] : user.branchId != null ? [user.branchId] : [],
  }
}

function writeUsers(users: StoredUser[]): void {
  localStorage.setItem(USERS_KEY, JSON.stringify(users))
}

function readSessions(): SessionStore {
  try {
    return JSON.parse(localStorage.getItem(SESSIONS_KEY) ?? '{}') as SessionStore
  } catch {
    return {}
  }
}

function writeSessions(sessions: SessionStore): void {
  localStorage.setItem(SESSIONS_KEY, JSON.stringify(sessions))
}

// Keeps the signed-in token across reloads in the browser demo. Only the
// random session token is stored, never the password or PIN.
function rememberBrowserSession(token: string): void {
  try { localStorage.setItem(CURRENT_SESSION_KEY, token) } catch { /* ignore */ }
}

function forgetBrowserSession(): void {
  try { localStorage.removeItem(CURRENT_SESSION_KEY) } catch { /* ignore */ }
}

function readBrowserSessionToken(): string | null {
  try { return localStorage.getItem(CURRENT_SESSION_KEY) } catch { return null }
}

function makeToken(): string {
  return `mock_${Date.now()}_${Math.random().toString(36).slice(2)}`
}

function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data }
}

function fail(error: string): IpcResult<never> {
  return { ok: false, error }
}


function readJson<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback } catch { return fallback }
}
function writeJson(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)) } catch { /* ignore */ }
}
const TABLES_MOCK_KEY = 'mock_tables_snapshot'

function clone<T>(v: T): T { return JSON.parse(JSON.stringify(v)) }

function readTablesSnapshot(): TablesSnapshot {
  const stored = readJson<TablesSnapshot | null>(TABLES_MOCK_KEY, null)
  const snapshot = stored && Array.isArray(stored.tables) && Array.isArray(stored.zones)
    ? stored
    : clone(SAMPLE_TABLES_SNAPSHOT)
  let changed = !stored
  for (const order of readFinance().seededOrders) {
    if (!snapshot.orders.some((existing) => existing.id === order.id)) {
      snapshot.orders.push(clone(order))
      changed = true
    }
  }
  if (changed) {
    touchSummary(snapshot)
    writeJson(TABLES_MOCK_KEY, snapshot)
  }
  return snapshot
}

function writeTablesSnapshot(snapshot: TablesSnapshot): void {
  writeJson(TABLES_MOCK_KEY, snapshot)
}

interface MockResolvedLine {
  error?: string
  name: string
  unitPrice: number
  quantity: number
  modifier: string | null
  station: string
  productId: string | null
}

/** Mirrors the main process: price comes from the menu, options are validated. */
function mockResolveOrderLine(line: any): MockResolvedLine {
  const quantity = Math.max(1, Math.floor(Number(line?.quantity) || 1))
  const station = String(line?.station || 'kitchen').toLowerCase()
  const ref = line?.productId ?? line?.productUid
  if (ref === undefined || ref === null || ref === '') {
    return {
      name: String(line?.name ?? 'Item'),
      unitPrice: Number(line?.unitPrice) || 0,
      quantity,
      modifier: typeof line?.modifier === 'string' && line.modifier.trim() ? line.modifier.trim() : null,
      station,
      productId: null,
    }
  }
  const menu = readMenuState()
  const product = menu.products.find(
    (p: any) => p.uid === ref || String(p.id) === String(ref) || p.sku === ref,
  )
  if (!product) return { error: 'Menu item not found.', name: '', unitPrice: 0, quantity, modifier: null, station, productId: null }
  if (!product.isAvailable || product.isSoldOut || product.isArchived) {
    return { error: 'This menu item is not available.', name: product.name, unitPrice: 0, quantity, modifier: null, station, productId: product.uid }
  }
  let cents = Math.round((product.effectivePrice ?? product.price) * 100)
  const labels: string[] = []
  const variants: any[] = Array.isArray(product.variants) ? product.variants : []
  const variantId = line?.variantId === undefined || line?.variantId === null || line?.variantId === '' ? null : Number(line.variantId)
  if (variantId !== null) {
    const variant = variants.find((v: any) => v.id === variantId)
    if (!variant) return { error: `A size of "${product.name}" is no longer available.`, name: product.name, unitPrice: 0, quantity, modifier: null, station, productId: product.uid }
    cents += Math.round(Number(variant.priceDelta) * 100)
    labels.push(variant.name)
  } else if (variants.length > 0) {
    return { error: `Choose a size for "${product.name}".`, name: product.name, unitPrice: 0, quantity, modifier: null, station, productId: product.uid }
  }
  const groups: any[] = Array.isArray(product.optionGroups) ? product.optionGroups : []
  const choices = Array.isArray(line?.optionChoiceIds) ? line.optionChoiceIds.map((n: any) => Number(n)) : []
  if (new Set(choices).size !== choices.length) {
    return { error: 'An option was chosen twice.', name: product.name, unitPrice: 0, quantity, modifier: null, station, productId: product.uid }
  }
  for (const group of groups) {
    const count = (group.choices || []).filter((c: any) => choices.includes(Number(c.id))).length
    const min = Number(group.minSelect) || 0
    const max = Number(group.maxSelect) || 0
    if (count < min || count > max) {
      const needed = min === max ? String(min) : `${min}-${max}`
      return { error: `Choose ${needed} for "${group.name}" on "${product.name}".`, name: product.name, unitPrice: 0, quantity, modifier: null, station, productId: product.uid }
    }
  }
  for (const choiceId of choices) {
    const group = groups.find((g: any) => (g.choices || []).some((c: any) => Number(c.id) === choiceId))
    const choice = group?.choices?.find((c: any) => Number(c.id) === choiceId)
    if (!choice) return { error: `An option of "${product.name}" is no longer available.`, name: product.name, unitPrice: 0, quantity, modifier: null, station, productId: product.uid }
    cents += Math.round(Number(choice.priceDelta) * 100)
    labels.push(choice.name)
  }
  const note = typeof line?.modifier === 'string' && line.modifier.trim() ? line.modifier.trim() : ''
  const modifier = [note, ...labels].filter(Boolean).join(', ') || null
  return {
    name: product.name,
    unitPrice: cents / 100,
    quantity,
    modifier,
    station,
    productId: product.uid,
  }
}

const INVENTORY_KEY = 'mock_inventory'
const INVENTORY_MOVEMENTS_KEY = 'mock_inventory_movements'
const INVENTORY_CONVERSIONS_KEY = 'mock_inventory_conversions'

interface StoredInventoryItem {
  id: number
  sku: string
  name: string
  category: string
  unit: string
  stockTracked: boolean
  stockQty: number
  reorderLevel: number
  createdAt: string
  updatedAt: string
}

const DEMO_INVENTORY: StoredInventoryItem[] = [
  { id: 1, sku: 'RM-001', name: 'Basmati Rice', category: 'Raw Materials', stockTracked: true, stockQty: 42, reorderLevel: 15, unit: 'kg', createdAt: '2026-12-04T08:30:00Z', updatedAt: '2026-12-04T08:30:00Z' },
  { id: 2, sku: 'RM-002', name: 'Chicken Breast', category: 'Raw Materials', stockTracked: true, stockQty: 8, reorderLevel: 10, unit: 'kg', createdAt: '2026-12-04T07:45:00Z', updatedAt: '2026-12-04T07:45:00Z' },
  { id: 3, sku: 'RM-003', name: 'Cheese', category: 'Raw Materials', stockTracked: true, stockQty: 0, reorderLevel: 5, unit: 'kg', createdAt: '2026-12-03T18:10:00Z', updatedAt: '2026-12-03T18:10:00Z' },
  { id: 4, sku: 'BV-001', name: 'Coca-Cola 330ml', category: 'Beverages', stockTracked: true, stockQty: 96, reorderLevel: 24, unit: 'cans', createdAt: '2026-12-04T09:00:00Z', updatedAt: '2026-12-04T09:00:00Z' },
  { id: 5, sku: 'BV-002', name: 'Bottled Water', category: 'Beverages', stockTracked: true, stockQty: 18, reorderLevel: 20, unit: 'bottles', createdAt: '2026-12-04T09:00:00Z', updatedAt: '2026-12-04T09:00:00Z' },
  { id: 6, sku: 'DS-001', name: 'Chocolate Cake Slice', category: 'Desserts', stockTracked: false, stockQty: 0, reorderLevel: 0, unit: 'pcs', createdAt: '2026-12-02T12:00:00Z', updatedAt: '2026-12-02T12:00:00Z' },
  { id: 7, sku: 'SP-001', name: 'Chili Powder', category: 'Spices', stockTracked: true, stockQty: 6, reorderLevel: 3, unit: 'kg', createdAt: '2026-12-04T06:20:00Z', updatedAt: '2026-12-04T06:20:00Z' },
  { id: 8, sku: 'PK-001', name: 'Takeaway Containers', category: 'Packaging', stockTracked: true, stockQty: 140, reorderLevel: 50, unit: 'pcs', createdAt: '2026-12-04T08:00:00Z', updatedAt: '2026-12-04T08:00:00Z' },
]

function readInventory(): StoredInventoryItem[] {
  const stored = readJson<StoredInventoryItem[] | null>(INVENTORY_KEY, null)
  if (stored && Array.isArray(stored)) return stored
  writeJson(INVENTORY_KEY, DEMO_INVENTORY)
  return DEMO_INVENTORY.map((i) => ({ ...i }))
}

function writeInventory(items: StoredInventoryItem[]): void {
  writeJson(INVENTORY_KEY, items)
}

function readMovements(): InventoryMovementRecord[] {
  return readJson<InventoryMovementRecord[]>(INVENTORY_MOVEMENTS_KEY, [])
}

function readConversions(): InventoryUnitConversionRecord[] {
  return readJson<InventoryUnitConversionRecord[]>(INVENTORY_CONVERSIONS_KEY, [])
}

function normalizeMockVariants(value: unknown): MenuProduct['variants'] {
  if (!Array.isArray(value)) return []
  const base = Date.now()
  return value.map((entry, index) => {
    const record = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>
    return {
      id: base + index,
      name: String(record.name ?? '').trim() || `Size ${index + 1}`,
      priceDelta: Number(record.priceDelta) || 0,
      sortOrder: index,
    }
  })
}

function normalizeMockOptionGroups(value: unknown): MenuProduct['optionGroups'] {
  if (!Array.isArray(value)) return []
  const base = Date.now()
  return value.map((entry, index) => {
    const record = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>
    const groupId = base + 1000 + index * 100
    const choices = Array.isArray(record.choices) ? record.choices : []
    return {
      id: groupId,
      name: String(record.name ?? '').trim() || `Options ${index + 1}`,
      minSelect: Number(record.minSelect) || 0,
      maxSelect: Number(record.maxSelect) || 1,
      choices: choices.map((choiceEntry, choiceIndex) => {
        const choice = (typeof choiceEntry === 'object' && choiceEntry !== null ? choiceEntry : {}) as Record<string, unknown>
        return {
          id: groupId + choiceIndex + 1,
          name: String(choice.name ?? '').trim() || `Choice ${choiceIndex + 1}`,
          priceDelta: Number(choice.priceDelta) || 0,
        }
      }),
    }
  })
}

function normalizeMockRecipe(value: unknown): MenuProduct['recipe'] {
  if (!Array.isArray(value)) return []
  const byId = new Map(readInventory().map((item) => [item.id, item]))
  const seen = new Set<number>()
  const lines: MenuProduct['recipe'] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue
    const record = entry as Record<string, unknown>
    const inventoryItemId = Number(record.inventoryItemId)
    const quantity = Number(record.quantity)
    const item = byId.get(inventoryItemId)
    if (!item || !Number.isFinite(quantity) || quantity <= 0 || seen.has(inventoryItemId)) continue
    seen.add(inventoryItemId)
    lines.push({ inventoryItemId, name: item.name, unit: item.unit, quantity })
  }
  return lines
}

interface StoredCustomer {
  id: number
  name: string
  phone: string | null
  email: string | null
  notes: string | null
  createdAt: string
  updatedAt: string
  orderCount: number
  lastOrderAt: string | null
}

function readCustomers(): StoredCustomer[] {
  const stored = readJson<StoredCustomer[] | null>(CUSTOMERS_KEY, null)
  if (stored && Array.isArray(stored)) return stored
  return []
}

function writeCustomers(items: StoredCustomer[]): void {
  writeJson(CUSTOMERS_KEY, items)
}

function nextId(items: Array<{ id: number }>): number {
  return items.reduce((max, item) => Math.max(max, item.id), 0) + 1
}

// Staff directory demo storage (positions, staff, availability shifts).
const STAFF_KEY = 'mock_staff'
const POSITIONS_KEY = 'mock_positions'
const AVAILABILITY_KEY = 'mock_staff_availability'

interface StoredPosition {
  id: number
  name: string
  description: string
  sortOrder: number
  createdAt: string
  updatedAt: string
}

interface StoredStaff {
  id: number
  name: string
  email: string | null
  phone: string
  positionId: number | null
  branch: string
  branchId: number | null
  active: boolean
  createdAt: string
  updatedAt: string
}

interface StoredAvailability {
  id: number
  staffId: number
  dayOfWeek: number
  startTime: string
  endTime: string
  createdAt: string
  updatedAt: string
}

const DEMO_POSITIONS: StoredPosition[] = [
  { id: 1, name: 'Waiter', description: 'Serves customers', sortOrder: 1, createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z' },
  { id: 2, name: 'Cook', description: 'Prepares food', sortOrder: 2, createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z' },
]

const DEMO_STAFF: StoredStaff[] = [
  { id: 1, name: 'Alice Perera', email: 'alice@example.com', phone: '0771111111', positionId: 1, branch: 'Main Branch', branchId: 1, active: true, createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z' },
  { id: 2, name: 'Nuwan Silva', email: null, phone: '0772222222', positionId: 2, branch: 'Main Branch', branchId: 1, active: true, createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z' },
]

const DEMO_AVAILABILITY: StoredAvailability[] = [
  { id: 1, staffId: 1, dayOfWeek: 0, startTime: '09:00', endTime: '17:00', createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z' },
  { id: 2, staffId: 1, dayOfWeek: 1, startTime: '09:00', endTime: '17:00', createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z' },
  { id: 3, staffId: 2, dayOfWeek: 0, startTime: '12:00', endTime: '21:00', createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z' },
]

function readStaffStore(): StoredStaff[] {
  const stored = readJson<StoredStaff[] | null>(STAFF_KEY, null)
  if (stored && Array.isArray(stored)) return stored
  writeJson(STAFF_KEY, DEMO_STAFF)
  return DEMO_STAFF.map((s) => ({ ...s }))
}

function writeStaffStore(items: StoredStaff[]): void {
  writeJson(STAFF_KEY, items)
}

function readPositionStore(): StoredPosition[] {
  const stored = readJson<StoredPosition[] | null>(POSITIONS_KEY, null)
  if (stored && Array.isArray(stored)) return stored
  writeJson(POSITIONS_KEY, DEMO_POSITIONS)
  return DEMO_POSITIONS.map((p) => ({ ...p }))
}

function writePositionStore(items: StoredPosition[]): void {
  writeJson(POSITIONS_KEY, items)
}

function readAvailabilityStore(): StoredAvailability[] {
  const stored = readJson<StoredAvailability[] | null>(AVAILABILITY_KEY, null)
  if (stored && Array.isArray(stored)) return stored
  writeJson(AVAILABILITY_KEY, DEMO_AVAILABILITY)
  return DEMO_AVAILABILITY.map((a) => ({ ...a }))
}

function writeAvailabilityStore(items: StoredAvailability[]): void {
  writeJson(AVAILABILITY_KEY, items)
}

function toPositionRecord(p: StoredPosition): PositionRecord {
  return {
    id: p.id,
    uid: null,
    name: p.name,
    description: p.description,
    sortOrder: p.sortOrder,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  }
}

function toStaffRecord(s: StoredStaff): StaffRecord {
  return {
    id: s.id,
    uid: null,
    name: s.name,
    email: s.email,
    phone: s.phone,
    positionId: s.positionId,
    branch: s.branch,
    branchId: s.branchId,
    active: s.active,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
  }
}

function toAvailabilityRecord(a: StoredAvailability, staffName: string | null): AvailabilityRecord {
  return {
    id: a.id,
    uid: null,
    staffId: a.staffId,
    staffName,
    dayOfWeek: a.dayOfWeek,
    startTime: a.startTime,
    endTime: a.endTime,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  }
}

function staffNameFor(id: number): string | null {
  const staff = readStaffStore()
  const found = staff.find((s) => s.id === id)
  return found ? found.name : null
}

function touchSummary(snapshot: TablesSnapshot): void {
  const tables = snapshot.tables as any[]
  const orders = snapshot.orders as any[]
  const reservations = snapshot.reservations as any[]
  const activeOrders = orders.filter((o) => !['completed', 'cancelled', 'refunded', 'merged', 'split'].includes(o.status))
  snapshot.summary = {
    total: tables.length,
    available: tables.filter((t) => t.status === 'available').length,
    occupied: tables.filter((t) => t.status === 'occupied').length,
    reserved: tables.filter((t) => t.status === 'reserved').length,
    cleaning: tables.filter((t) => t.status === 'cleaning').length,
    free: tables.filter((t) => t.status === 'available').length,
    ordered: activeOrders.filter((o) => ['new', 'preparing', 'ready'].includes(o.status)).length,
    billPrinted: activeOrders.filter((o) => !!o.billPrintedAt).length,
    paid: orders.filter((o) => o.paymentStatus === 'paid').length,
    activeOrders: activeOrders.length,
    upcomingReservations: reservations.filter((r) => r.status === 'upcoming').length,
  } as any
}

const MENU_KEY = 'mock_menu_state_v2'

function mockCodePrefix(categoryKey: string): string {
  const words = categoryKey.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  if (words.length === 0) return 'MN'
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase()
  return words.map((word) => word[0]).join('').slice(0, 4).toUpperCase()
}

function mockNextCode(categoryKey: string, existing: string[]): string {
  const prefix = mockCodePrefix(categoryKey)
  const pattern = new RegExp(`^${prefix}-(\\d+)$`)
  const taken = new Set(existing.map((code) => code.trim().toUpperCase()))
  let max = 0
  for (const code of taken) {
    const match = pattern.exec(code)
    if (match) max = Math.max(max, Number(match[1]))
  }
  let next = max + 1
  let code = `${prefix}-${String(next).padStart(3, '0')}`
  while (taken.has(code)) {
    next += 1
    code = `${prefix}-${String(next).padStart(3, '0')}`
  }
  return code
}

export interface MockMenuState {
  categories: MenuCategory[]
  products: MenuProduct[]
}

function initialMenuState(): MockMenuState {
  const now = new Date().toISOString()
  const categoryIds = new Map<string, number>()
  const categories: MenuCategory[] = CATEGORIES.filter((c) => c.key !== 'all').map((c, index) => {
    const id = index + 1
    categoryIds.set(c.key, id)
    return {
      id,
      uid: `mock-cat-${c.key}`,
      key: c.key,
      name: c.label,
      description: null,
      sortOrder: index,
      isArchived: false,
      origin: 'head_office',
      createdAt: now,
      updatedAt: now,
    }
  })
  const products: MenuProduct[] = PRODUCTS.map((p, index) => {
    const key = p.categories[0] ?? 'hot-dishes'
    const category = categories.find((c) => c.key === key) ?? categories[0]
    return {
      id: index + 1,
      uid: `mock-prod-${p.id}`,
      sku: p.code,
      code: p.code,
      name: p.name,
      description: p.description,
      categoryId: category?.id ?? 1,
      categoryKey: category?.key ?? key,
      categoryLabel: category?.name ?? key,
      price: p.price,
      basePrice: p.price,
      effectivePrice: p.price,
      priceOverride: null,
      costPrice: 0,
      image: p.image,
      imageRef: null,
      badge: p.badge ?? null,
      tags: p.tags,
      modifiers: p.modifiers,
      station: 'kitchen',
      taxGroup: 'standard',
      recipe: [],
      variants: [],
      optionGroups: [],
      isAvailable: true,
      isSoldOut: false,
      stockTracked: false,
      stockQty: 0,
      isArchived: false,
      origin: 'head_office',
      sortOrder: index,
      createdAt: now,
      updatedAt: now,
    }
  })
  return { categories, products }
}

function readMenuState(): MockMenuState {
  const stored = readJson<MockMenuState | null>(MENU_KEY, null)
  if (stored && Array.isArray(stored.categories) && Array.isArray(stored.products)) return stored
  const seed = initialMenuState()
  writeJson(MENU_KEY, seed)
  return seed
}

function writeMenuState(state: MockMenuState): void {
  writeJson(MENU_KEY, state)
}

const MOCK_POLICIES: Array<{ key: string; label: string; description: string; defaultEnabled: boolean }> = [
  { key: 'menu.markSoldOut', label: 'Mark items sold out', description: 'Allow this branch to mark menu items as sold out.', defaultEnabled: true },
  { key: 'menu.addLocalItems', label: 'Add local menu items', description: 'Allow this branch to add items that exist only in this branch.', defaultEnabled: false },
  { key: 'menu.editLocalItems', label: 'Edit local menu items', description: 'Allow this branch to edit or archive its own local menu items.', defaultEnabled: false },
  { key: 'menu.overridePrices', label: 'Override menu prices', description: 'Allow this branch to change the selling price of a head office item.', defaultEnabled: false },
  { key: 'staff.manageLocal', label: 'Manage local staff', description: 'Allow this branch to create and disable its own staff accounts.', defaultEnabled: true },
  { key: 'billing.overrideRates', label: 'Override tax and charges', description: 'Allow this branch to change tax, service charge and cash rounding.', defaultEnabled: false },
  { key: 'features.manageLocal', label: 'Manage local features', description: 'Allow this branch to turn optional features on or off.', defaultEnabled: false },
]

// ── Finance mock engine (POS sales, refunds, shifts, cash, reports) ────────
class MockFailure extends Error {}

function mockFail(message: string): never {
  throw new MockFailure(message)
}

async function mockRun<T>(fn: () => T | Promise<T>): Promise<IpcResult<T>> {
  try {
    return ok(await fn())
  } catch (error) {
    return fail(error instanceof Error ? error.message : String(error))
  }
}

interface StoredPosSale {
  id: number
  receiptNo: string
  barcode: string
  orderType: string
  paymentMethod: string
  paymentStatus: string
  subtotalCents: number
  serviceChargeCents: number
  taxCents: number
  discountCents: number
  totalCents: number
  tenderedCents: number
  changeCents: number
  paymentReference: string | null
  terminalId: string | null
  cashierUserId: number
  cashierName: string
  branchId: number
  shiftId: number | null
  createdAt: string
  idempotencyKey: string | null
  fingerprint: string | null
  payments: Array<{ id: number; paymentMethod: string; amountCents: number; paymentReference: string | null; createdAt: string }>
  lines: Array<{ productId: string | null; name: string; unitPriceCents: number; quantity: number; modifiers: string[]; lineTotalCents: number }>
}

interface StoredRefund {
  id: number
  saleId: number | null
  orderId: number | null
  receiptNo: string | null
  amountCents: number
  paymentMethod: string
  refundPaymentMethod: string | null
  reason: string
  createdBy: number | null
  createdByName: string | null
  branchId: number | null
  shiftId: number | null
  supervisorPayout: boolean
  idempotencyKey: string | null
  fingerprint: string | null
  createdAt: string
}

interface MockFinanceState {
  posSales: StoredPosSale[]
  refunds: StoredRefund[]
  shifts: CashShiftRecord[]
  movements: CashMovementRecord[]
  nextPosId: number
  nextRefundId: number
  nextShiftId: number
  nextMovementId: number
  shiftCounter: number
  branchByOrder: Record<number, number>
  seededOrders: TableOrderRecord[]
}

interface MockActor {
  userId: number
  username: string
  fullName: string
  roles: string[]
  permissions: string[]
  branchIds: number[]
  isGlobal: boolean
  isManager: boolean
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function toCents(value: number): number {
  return Math.round(value * 100)
}

function fromCents(value: number): number {
  return value / 100
}

function colomboDateKey(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const colombo = new Date(date.getTime() + (5 * 60 + 30) * 60 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${colombo.getUTCFullYear()}-${pad(colombo.getUTCMonth() + 1)}-${pad(colombo.getUTCDate())}`
}

function hashMock(value: unknown): string {
  const text = JSON.stringify(value)
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function seedFinanceState(): MockFinanceState {
  const now = Date.now()
  const ago = (days: number, hours = 0) => new Date(now - days * 86_400_000 - hours * 3_600_000).toISOString()
  const menu = initialMenuState()
  const productById = new Map(menu.products.map((product) => [product.id, product]))

  const makePos = (config: {
    id: number
    branchId: number
    cashierUserId: number
    cashierName: string
    createdAt: string
    orderType?: string
    items: Array<{ productId: number; quantity: number; modifiers?: string[] }>
    payments: Array<{ method: string; cents?: number; ref?: string }>
    paymentStatus?: string
  }): StoredPosSale => {
    const lines = config.items.map((item) => {
      const product = productById.get(item.productId)
      const unitPriceCents = Math.round((product?.effectivePrice ?? product?.price ?? 0) * 100)
      return {
        productId: product?.uid ?? null,
        name: product?.name ?? `Item ${item.productId}`,
        unitPriceCents,
        quantity: item.quantity,
        modifiers: item.modifiers ?? [],
        lineTotalCents: unitPriceCents * item.quantity,
      }
    })
    const subtotalCents = lines.reduce((sum, line) => sum + line.lineTotalCents, 0)
    const serviceChargeCents = Math.round(subtotalCents * 0.1)
    const taxCents = Math.round(subtotalCents * 0.08)
    const totalCents = subtotalCents + serviceChargeCents + taxCents
    const payments = config.payments.map((entry, index) => ({
      id: config.id * 10 + index,
      paymentMethod: entry.method,
      amountCents: entry.cents ?? 0,
      paymentReference: entry.ref ?? null,
      createdAt: config.createdAt,
    }))
    const filled = payments.reduce((sum, entry) => sum + entry.amountCents, 0)
    if (filled !== totalCents) {
      const last = payments[payments.length - 1]
      if (last) last.amountCents += totalCents - filled
    }
    const methods = [...new Set(payments.map((entry) => entry.paymentMethod))]
    const paymentMethod = methods.length > 1 ? 'split' : methods[0] ?? 'cash'
    const hasCash = payments.some((entry) => entry.paymentMethod === 'cash')
    const tenderedCents = hasCash ? totalCents : totalCents
    const receiptNo = `POS-${colomboDateKey(config.createdAt).replace(/-/g, '')}-${String(100000 + config.id).slice(-6)}`
    return {
      id: config.id,
      receiptNo,
      barcode: `BILL-${String(config.id).padStart(8, '0')}`,
      orderType: config.orderType ?? 'counter',
      paymentMethod,
      paymentStatus: config.paymentStatus ?? 'paid',
      subtotalCents,
      serviceChargeCents,
      taxCents,
      discountCents: 0,
      totalCents,
      tenderedCents,
      changeCents: Math.max(0, tenderedCents - totalCents),
      paymentReference: payments.find((entry) => entry.paymentReference)?.paymentReference ?? null,
      terminalId: 'TERM-01',
      cashierUserId: config.cashierUserId,
      cashierName: config.cashierName,
      branchId: config.branchId,
      shiftId: null,
      createdAt: config.createdAt,
      idempotencyKey: null,
      fingerprint: null,
      payments,
      lines,
    }
  }

  const posSales: StoredPosSale[] = [
    makePos({ id: 1, branchId: 1, cashierUserId: 3, cashierName: 'Demo Cashier', createdAt: ago(0, 2), items: [{ productId: 1, quantity: 1 }], payments: [{ method: 'cash' }] }),
    makePos({ id: 2, branchId: 1, cashierUserId: 3, cashierName: 'Demo Cashier', createdAt: ago(0, 1), orderType: 'takeaway', items: [{ productId: 2, quantity: 2 }], payments: [{ method: 'cash', cents: 200000 }, { method: 'card' }] }),
    makePos({ id: 3, branchId: 1, cashierUserId: 3, cashierName: 'Demo Cashier', createdAt: ago(1, 2), items: [{ productId: 5, quantity: 1 }], payments: [{ method: 'card', ref: 'CARD-0031' }] }),
    makePos({ id: 4, branchId: 2, cashierUserId: 7, cashierName: 'Demo Cashier Two', createdAt: ago(2, 1), items: [{ productId: 9, quantity: 2 }], payments: [{ method: 'lanka-qr', ref: 'QR-2204' }] }),
    makePos({ id: 5, branchId: 2, cashierUserId: 7, cashierName: 'Demo Cashier Two', createdAt: ago(3, 4), items: [{ productId: 11, quantity: 1 }], payments: [{ method: 'card', ref: 'CARD-0042' }], paymentStatus: 'refunded' }),
    makePos({ id: 6, branchId: 1, cashierUserId: 3, cashierName: 'Demo Cashier', createdAt: ago(5, 3), items: [{ productId: 6, quantity: 3 }], payments: [{ method: 'cash' }] }),
    makePos({ id: 7, branchId: 3, cashierUserId: 1, cashierName: 'Demo Owner', createdAt: ago(8, 2), items: [{ productId: 17, quantity: 1 }], payments: [{ method: 'card', ref: 'CARD-0088' }] }),
    makePos({ id: 8, branchId: 1, cashierUserId: 3, cashierName: 'Demo Cashier', createdAt: ago(35, 2), items: [{ productId: 4, quantity: 2 }], payments: [{ method: 'card', ref: 'CARD-0090' }] }),
    makePos({ id: 9, branchId: 2, cashierUserId: 7, cashierName: 'Demo Cashier Two', createdAt: ago(0, 0.5), items: [{ productId: 10, quantity: 4 }], payments: [{ method: 'cash' }] }),
    makePos({ id: 10, branchId: 2, cashierUserId: 7, cashierName: 'Demo Cashier Two', createdAt: ago(0, 0.25), orderType: 'takeaway', items: [{ productId: 14, quantity: 3 }], payments: [{ method: 'lanka-qr', ref: 'QR-2299' }] }),
  ]

  const shifts: CashShiftRecord[] = [
    {
      id: 1, shiftNo: 'SHIFT-000001', cashierUserId: 3, cashierName: 'Demo Cashier', branchId: 1,
      status: 'closed', openedAt: ago(5, 5), closedAt: ago(5, 1), openingCashCents: 500000,
      expectedCashCents: 730100, actualCashCents: 729100, discrepancyCents: -1000, closedBy: 3,
      closeNote: 'Short by ten rupees.', reviewStatus: 'pending', reviewedBy: null, reviewedAt: null, reviewNote: null,
    },
    {
      id: 2, shiftNo: 'SHIFT-000002', cashierUserId: 3, cashierName: 'Demo Cashier', branchId: 1,
      status: 'closed', openedAt: ago(2, 5), closedAt: ago(2, 1), openingCashCents: 300000,
      expectedCashCents: 480000, actualCashCents: 482000, discrepancyCents: 2000, closedBy: 3,
      closeNote: 'Extra two thousand cents.', reviewStatus: 'accepted', reviewedBy: 2, reviewedAt: ago(2, 0.5), reviewNote: 'Counted twice, accepted.',
    },
    {
      id: 3, shiftNo: 'SHIFT-000003', cashierUserId: 7, cashierName: 'Demo Cashier Two', branchId: 2,
      status: 'closed', openedAt: ago(3, 5), closedAt: ago(3, 1), openingCashCents: 400000,
      expectedCashCents: 550000, actualCashCents: 550000, discrepancyCents: 0, closedBy: 7,
      closeNote: null, reviewStatus: 'resolved', reviewedBy: 2, reviewedAt: ago(3, 0.5), reviewNote: 'Balanced.',
    },
    {
      id: 4, shiftNo: 'SHIFT-000004', cashierUserId: 7, cashierName: 'Demo Cashier Two', branchId: 2,
      status: 'open', openedAt: ago(0, 1), closedAt: null, openingCashCents: 350000,
      expectedCashCents: 350000, actualCashCents: null, discrepancyCents: null, closedBy: null,
      closeNote: null, reviewStatus: 'pending', reviewedBy: null, reviewedAt: null, reviewNote: null,
    },
  ]

  const movements: CashMovementRecord[] = [
    { id: 1, shiftId: 1, movementType: 'sale_deposit', amountCents: 230100, balanceAfterCents: 730100, sourceType: 'pos_sale', sourceId: '6', reason: 'POS sale POS-0006', createdBy: 3, createdAt: ago(5, 3) },
    { id: 2, shiftId: 2, movementType: 'sale_deposit', amountCents: 180000, balanceAfterCents: 480000, sourceType: 'pos_sale', sourceId: 'seed-2', reason: 'POS sale POS-0002', createdBy: 3, createdAt: ago(2, 4) },
    { id: 3, shiftId: 3, movementType: 'sale_deposit', amountCents: 150000, balanceAfterCents: 550000, sourceType: 'pos_sale', sourceId: 'seed-3', reason: 'POS sale POS-0003', createdBy: 7, createdAt: ago(3, 4) },
    { id: 4, shiftId: 4, movementType: 'sale_deposit', amountCents: 306800, balanceAfterCents: 656800, sourceType: 'pos_sale', sourceId: '9', reason: 'POS sale POS-0009', createdBy: 7, createdAt: ago(0, 0.5) },
    { id: 5, shiftId: 4, movementType: 'refund_payout', amountCents: -10000, balanceAfterCents: 646800, sourceType: 'refund', sourceId: '4', reason: 'Refund POS-0009: Item returned', createdBy: 7, createdAt: ago(0, 0.4) },
  ]

  const refunds: StoredRefund[] = [
    {
      id: 1, saleId: 3, orderId: null, receiptNo: posSales[2]!.receiptNo, amountCents: 30000,
      paymentMethod: 'card', refundPaymentMethod: 'card', reason: 'Customer changed order', createdBy: 3,
      createdByName: 'Demo Cashier', branchId: 1, shiftId: null, supervisorPayout: false,
      idempotencyKey: null, fingerprint: null, createdAt: ago(1, 1),
    },
    {
      id: 2, saleId: 5, orderId: null, receiptNo: posSales[4]!.receiptNo, amountCents: posSales[4]!.totalCents,
      paymentMethod: 'card', refundPaymentMethod: 'card', reason: 'Wrong item served', createdBy: 7,
      createdByName: 'Demo Cashier Two', branchId: 2, shiftId: null, supervisorPayout: false,
      idempotencyKey: null, fingerprint: null, createdAt: ago(3, 2),
    },
    {
      id: 3, saleId: null, orderId: 203, receiptNo: 'BR1-TBL-000203', amountCents: 20000,
      paymentMethod: 'cash', refundPaymentMethod: 'card', reason: 'Dessert not delivered', createdBy: 2,
      createdByName: 'Demo Branch Manager', branchId: 1, shiftId: null, supervisorPayout: false,
      idempotencyKey: null, fingerprint: null, createdAt: ago(4, 1),
    },
    {
      id: 4, saleId: 9, orderId: null, receiptNo: posSales[8]!.receiptNo, amountCents: 10000,
      paymentMethod: 'cash', refundPaymentMethod: 'cash', reason: 'Item returned', createdBy: 7,
      createdByName: 'Demo Cashier Two', branchId: 2, shiftId: 4, supervisorPayout: false,
      idempotencyKey: null, fingerprint: null, createdAt: ago(0, 0.4),
    },
  ]

  const makeOrder = (config: {
    id: number
    branchId: number
    branchCode: string
    cashierUserId: number
    cashierName: string
    createdAt: string
    items: Array<{ productId: number; quantity: number }>
    payments: Array<{ method: string; cents: number; ref?: string }>
    paymentStatus?: string
  }): { order: TableOrderRecord; branchId: number } => {
    const lines = config.items.map((item, index) => {
      const product = productById.get(item.productId)
      return {
        id: config.id * 100 + index + 1,
        orderId: config.id,
        name: product?.name ?? `Item ${item.productId}`,
        unitPrice: product?.effectivePrice ?? product?.price ?? 0,
        quantity: item.quantity,
        modifier: null,
        imageRef: null,
        sortOrder: index,
        kitchenStatus: 'served' as const,
        productId: item.productId,
      }
    })
    const subtotalCents = lines.reduce((sum, line) => sum + toCents(line.unitPrice) * line.quantity, 0)
    const serviceChargeCents = Math.round(subtotalCents * 0.1)
    const taxCents = Math.round(subtotalCents * 0.08)
    const methods = [...new Set(config.payments.map((payment) => payment.method))]
    const payments = config.payments.map((payment, index) => ({
      id: config.id * 10 + index,
      paymentMethod: payment.method,
      amount: fromCents(payment.cents),
      paymentReference: payment.ref ?? null,
      shiftId: null,
      cashierUserId: config.cashierUserId,
      cashierName: config.cashierName,
      createdAt: config.createdAt,
    }))
    const order = {
      id: config.id,
      orderNo: `${config.branchCode}-TBL-${String(config.id).padStart(6, '0')}`,
      tableId: null,
      tableName: 'Takeaway',
      customerId: null,
      customerName: 'Walk-in',
      reservationId: null,
      orderType: 'takeaway',
      status: 'completed',
      paymentStatus: config.paymentStatus ?? 'paid',
      paymentMethod: methods.length > 1 ? 'split' : methods[0] ?? 'cash',
      cashierUserId: config.cashierUserId,
      cashierName: config.cashierName,
      discountAmount: 0,
      serviceCharge: fromCents(serviceChargeCents),
      taxAmount: fromCents(taxCents),
      note: null,
      isSplit: false,
      mergedIntoOrderId: null,
      createdAt: config.createdAt,
      billPrintedAt: config.createdAt,
      completedAt: config.createdAt,
      lines,
      payments,
    } as unknown as TableOrderRecord
    return { order, branchId: config.branchId }
  }

  const builtOrders = [
    makeOrder({ id: 201, branchId: 1, branchCode: 'BR1', cashierUserId: 3, cashierName: 'Demo Cashier', createdAt: ago(0, 3), items: [{ productId: 1, quantity: 1 }, { productId: 19, quantity: 1 }], payments: [{ method: 'cash', cents: 0 }] }),
    makeOrder({ id: 202, branchId: 2, branchCode: 'BR2', cashierUserId: 7, cashierName: 'Demo Cashier Two', createdAt: ago(1, 3), items: [{ productId: 7, quantity: 2 }, { productId: 20, quantity: 1 }], payments: [{ method: 'card', cents: 200000, ref: 'CARD-0202' }, { method: 'lanka-qr', cents: 0, ref: 'QR-0202' }] }),
    makeOrder({ id: 203, branchId: 1, branchCode: 'BR1', cashierUserId: 3, cashierName: 'Demo Cashier', createdAt: ago(4, 3), items: [{ productId: 16, quantity: 1 }, { productId: 5, quantity: 1 }], payments: [{ method: 'cash', cents: 0 }] }),
    makeOrder({ id: 204, branchId: 3, branchCode: 'BR3', cashierUserId: 1, cashierName: 'Demo Owner', createdAt: ago(8, 3), items: [{ productId: 8, quantity: 1 }, { productId: 21, quantity: 1 }], payments: [{ method: 'card', cents: 0, ref: 'CARD-0204' }] }),
  ]
  const branchByOrder: Record<number, number> = {}
  for (const { order, branchId } of builtOrders) {
    branchByOrder[order.id] = branchId
    const subtotalCents = order.lines.reduce((sum, line) => sum + toCents(line.unitPrice) * line.quantity, 0)
    const totalCents = subtotalCents + toCents(order.serviceCharge) + toCents(order.taxAmount)
    const paid = order.payments.reduce((sum, payment) => sum + toCents(payment.amount), 0)
    const last = order.payments[order.payments.length - 1]
    if (last && paid !== totalCents) {
      last.amount = fromCents(toCents(last.amount) + totalCents - paid)
    }
  }

  return {
    posSales,
    refunds,
    shifts,
    movements,
    nextPosId: Math.max(...posSales.map((sale) => sale.id)) + 1,
    nextRefundId: Math.max(...refunds.map((refund) => refund.id)) + 1,
    nextShiftId: Math.max(...shifts.map((shift) => shift.id)) + 1,
    nextMovementId: Math.max(...movements.map((movement) => movement.id)) + 1,
    shiftCounter: shifts.length,
    branchByOrder,
    seededOrders: builtOrders.map((entry) => entry.order),
  }
}

function readFinance(): MockFinanceState {
  const stored = readJson<MockFinanceState | null>(FINANCE_KEY, null)
  if (stored && Array.isArray(stored.posSales) && Array.isArray(stored.shifts)) return stored
  const seed = seedFinanceState()
  writeJson(FINANCE_KEY, seed)
  return seed
}

function writeFinance(state: MockFinanceState): void {
  writeJson(FINANCE_KEY, state)
}

function resolveActor(token: unknown): MockActor {
  const sessions = readSessions()
  const identity = typeof token === 'string' ? sessions[token] : undefined
  if (!identity) mockFail('Session expired.')
  const user = readUsers().find((item) => item.id === identity!.userId)
  const fresh = user ? identityFromUser(user) : identity!
  const isGlobal = fresh.roles.includes('owner') || fresh.roles.includes('system_admin')
  return {
    userId: fresh.userId,
    username: fresh.username,
    fullName: fresh.fullName,
    roles: fresh.roles,
    permissions: fresh.permissions ?? [],
    branchIds: fresh.branchIds ?? [],
    isGlobal,
    isManager: isGlobal || fresh.roles.includes('branch_manager'),
  }
}

function actorHasPermission(actor: MockActor, permission: string): boolean {
  return actor.isGlobal || actor.permissions.includes(permission)
}

function requireActorPermission(actor: MockActor, permission: string): void {
  if (!actorHasPermission(actor, permission)) {
    mockFail(`You do not have permission to perform this action: ${permission}`)
  }
}

function requireActorAnyPermission(actor: MockActor, permissions: string[]): void {
  if (actor.isGlobal || permissions.some((permission) => actor.permissions.includes(permission))) return
  mockFail(`You do not have permission to perform this action: ${permissions.join(' or ')}`)
}

function actorAccessibleBranchIds(actor: MockActor): number[] | null {
  if (actor.isGlobal) return null
  return actor.branchIds
}

function actorCanAccessBranch(actor: MockActor, branchId: number | null | undefined): boolean {
  const accessible = actorAccessibleBranchIds(actor)
  if (accessible === null) return true
  return branchId != null && accessible.includes(branchId)
}

function assertActorBranchAccess(actor: MockActor, branchId: number | null | undefined): void {
  if (!actorCanAccessBranch(actor, branchId)) mockFail('You do not have access to this branch.')
}

function resolveFinancialBranch(actor: MockActor, branchIdInput: unknown): number {
  const accessible = actorAccessibleBranchIds(actor)
  const requested =
    branchIdInput === undefined || branchIdInput === null || branchIdInput === ''
      ? null
      : Number(branchIdInput)
  if (requested !== null) {
    if (!Number.isInteger(requested) || requested <= 0) mockFail('A valid branch id is required.')
    assertActorBranchAccess(actor, requested)
    return requested
  }
  if (accessible !== null) {
    if (accessible.length === 0) mockFail('No operating branch is assigned to this user.')
    if (accessible.length === 1) return accessible[0]!
    mockFail('Select an operating branch before continuing.')
  }
  if (MOCK_BRANCHES.length === 0) mockFail('No branch exists. Create a branch first.')
  if (MOCK_BRANCHES.length === 1) return MOCK_BRANCHES[0]!.id
  mockFail('Select an operating branch before continuing.')
}

function resolveWriteBranch(actor: MockActor): number {
  const accessible = actorAccessibleBranchIds(actor)
  if (accessible !== null) {
    if (accessible.length === 0) mockFail('No operating branch is assigned to this user.')
    return accessible[0]!
  }
  const first = [...MOCK_BRANCHES].sort((a, b) => a.id - b.id)[0]
  if (!first) mockFail('No branch exists. Create a branch first.')
  return first.id
}

function branchName(branchId: number): string {
  return MOCK_BRANCHES.find((branch) => branch.id === branchId)?.name ?? 'Unknown'
}

function toPosPublic(sale: StoredPosSale): PosSaleRecord {
  return {
    id: sale.id,
    receiptNo: sale.receiptNo,
    barcode: sale.barcode,
    orderType: sale.orderType,
    paymentMethod: sale.paymentMethod,
    paymentStatus: sale.paymentStatus,
    subtotal: fromCents(sale.subtotalCents),
    serviceCharge: fromCents(sale.serviceChargeCents),
    taxAmount: fromCents(sale.taxCents),
    discountAmount: fromCents(sale.discountCents),
    total: fromCents(sale.totalCents),
    tenderedAmount: fromCents(sale.tenderedCents),
    changeAmount: fromCents(sale.changeCents),
    paymentReference: sale.paymentReference,
    terminalId: sale.terminalId,
    cashierName: sale.cashierName,
    createdAt: sale.createdAt,
    payments: sale.payments.map((payment) => ({
      id: payment.id,
      paymentMethod: payment.paymentMethod,
      amount: fromCents(payment.amountCents),
      paymentReference: payment.paymentReference,
      createdAt: payment.createdAt,
    })),
    lines: sale.lines.map((line) => ({
      name: line.name,
      unitPrice: fromCents(line.unitPriceCents),
      quantity: line.quantity,
      modifiers: line.modifiers,
      lineTotal: fromCents(line.lineTotalCents),
    })),
  }
}

function toRefundPublic(refund: StoredRefund): RefundRecord {
  return {
    id: refund.id,
    saleId: refund.saleId,
    orderId: refund.orderId,
    receiptNo: refund.receiptNo,
    amount: fromCents(refund.amountCents),
    paymentMethod: refund.paymentMethod,
    refundPaymentMethod: refund.refundPaymentMethod,
    reason: refund.reason,
    createdBy: refund.createdBy,
    createdByName: refund.createdByName,
    shiftId: refund.shiftId,
    supervisorPayout: refund.supervisorPayout,
    createdAt: refund.createdAt,
  }
}

function findOpenShift(state: MockFinanceState, userId: number, branchId: number | null): CashShiftRecord | undefined {
  if (branchId === null) return undefined
  return state.shifts.find(
    (shift) => shift.cashierUserId === userId && shift.branchId === branchId && shift.status === 'open',
  )
}

function shiftMovements(state: MockFinanceState, shiftId: number): CashMovementRecord[] {
  return state.movements.filter((movement) => movement.shiftId === shiftId).sort((a, b) => a.id - b.id)
}

const SYSTEM_MOVEMENT_SOURCES = new Set(['pos_sale', 'table_order_payment', 'refund'])
const NEGATIVE_MOVEMENT_TYPES = new Set(['cash_out', 'refund_payout'])

function appendMovement(
  state: MockFinanceState,
  input: {
    shiftId: number
    movementType: string
    amountCents: number
    sourceType: string | null
    sourceId: string | null
    reason: string
    createdBy: number
  },
): CashMovementRecord {
  const signed = NEGATIVE_MOVEMENT_TYPES.has(input.movementType)
    ? -Math.abs(input.amountCents)
    : input.movementType === 'adjustment'
      ? input.amountCents
      : Math.abs(input.amountCents)
  if (signed === 0) mockFail('Amount must be a non-zero whole number of cents.')
  if (input.sourceType !== null && input.sourceId !== null && SYSTEM_MOVEMENT_SOURCES.has(input.sourceType)) {
    const existing = state.movements.find(
      (movement) => movement.sourceType === input.sourceType && movement.sourceId === input.sourceId,
    )
    if (existing) return existing
  }
  const shift = state.shifts.find((item) => item.id === input.shiftId)
  if (!shift || shift.status !== 'open') {
    mockFail('No open shift found for that id, or the shift is already closed.')
  }
  const previous = shiftMovements(state, input.shiftId).at(-1)
  const priorBalance = previous?.balanceAfterCents ?? shift.openingCashCents
  const balanceAfter = priorBalance + signed
  const movement: CashMovementRecord = {
    id: state.nextMovementId++,
    shiftId: input.shiftId,
    movementType: input.movementType,
    amountCents: signed,
    balanceAfterCents: balanceAfter,
    sourceType: input.sourceType,
    sourceId: input.sourceId,
    reason: input.reason,
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
  }
  state.movements.push(movement)
  return movement
}

function summarizeShift(state: MockFinanceState, shift: CashShiftRecord): ShiftCashSummary {
  const movements = shiftMovements(state, shift.id)
  let cashPosSalesCents = 0
  let cashTableSalesCents = 0
  let cashInCents = 0
  let floatTopUpCents = 0
  let cashOutCents = 0
  let refundPayoutCents = 0
  let adjustmentsCents = 0
  for (const movement of movements) {
    switch (movement.movementType) {
      case 'sale_deposit':
        if (movement.sourceType === 'table_order_payment') cashTableSalesCents += movement.amountCents
        else cashPosSalesCents += movement.amountCents
        break
      case 'cash_in': cashInCents += movement.amountCents; break
      case 'float_top_up': floatTopUpCents += movement.amountCents; break
      case 'cash_out': cashOutCents += -movement.amountCents; break
      case 'refund_payout': refundPayoutCents += -movement.amountCents; break
      case 'adjustment': adjustmentsCents += movement.amountCents; break
    }
  }
  const expectedCashCents = shift.openingCashCents + movements.reduce((sum, movement) => sum + movement.amountCents, 0)
  return {
    shift,
    openingCashCents: shift.openingCashCents,
    cashSalesCents: cashPosSalesCents + cashTableSalesCents,
    cashPosSalesCents,
    cashTableSalesCents,
    cashInCents,
    floatTopUpCents,
    cashOutCents,
    refundPayoutCents,
    adjustmentsCents,
    expectedCashCents,
    actualCashCents: shift.actualCashCents,
    discrepancyCents: shift.actualCashCents === null ? null : shift.actualCashCents - expectedCashCents,
    movementCount: movements.length,
  }
}

function assertShiftViewAccess(actor: MockActor, shift: CashShiftRecord): void {
  assertActorBranchAccess(actor, shift.branchId)
  if (actor.isManager) return
  if (shift.cashierUserId !== actor.userId) mockFail('You can only view your own shifts.')
}

interface ReportFilterInput {
  range?: string
  startDate?: string | null
  endDate?: string | null
  branchId?: number | string | null
}

interface ReportBounds {
  startMs: number | null
  endMs: number | null
}

function resolveReportBounds(filter: ReportFilterInput): ReportBounds {
  const range = filter.range
  if (range === 'all') return { startMs: null, endMs: null }
  const now = new Date()
  const colomboNow = new Date(now.getTime() + (5 * 60 + 30) * 60 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  const localToday = colomboNow.toISOString().slice(0, 10)
  let startDate: string | null = null
  let endDate: string | null = null
  switch (range) {
    case 'today':
      startDate = localToday; endDate = localToday; break
    case 'yesterday': {
      const yesterday = new Date(colomboNow.getTime() - 86_400_000)
      startDate = yesterday.toISOString().slice(0, 10); endDate = startDate; break
    }
    case 'last7d': {
      const start = new Date(colomboNow.getTime() - 6 * 86_400_000)
      startDate = start.toISOString().slice(0, 10); endDate = localToday; break
    }
    case 'last30d': {
      const start = new Date(colomboNow.getTime() - 29 * 86_400_000)
      startDate = start.toISOString().slice(0, 10); endDate = localToday; break
    }
    case 'thisWeek': {
      const start = new Date(colomboNow.getTime() - colomboNow.getUTCDay() * 86_400_000)
      startDate = start.toISOString().slice(0, 10); endDate = localToday; break
    }
    case 'thisMonth':
      startDate = `${colomboNow.getUTCFullYear()}-${pad(colomboNow.getUTCMonth() + 1)}-01`; endDate = localToday; break
    case 'previousMonth': {
      const firstOfThisMonth = new Date(Date.UTC(colomboNow.getUTCFullYear(), colomboNow.getUTCMonth(), 1))
      const lastOfPrevMonth = new Date(firstOfThisMonth.getTime() - 1)
      const firstOfPrevMonth = new Date(Date.UTC(lastOfPrevMonth.getUTCFullYear(), lastOfPrevMonth.getUTCMonth(), 1))
      startDate = firstOfPrevMonth.toISOString().slice(0, 10); endDate = lastOfPrevMonth.toISOString().slice(0, 10); break
    }
    case 'custom':
      if (!filter.startDate || !filter.endDate) mockFail('Custom range requires startDate and endDate.')
      startDate = filter.startDate; endDate = filter.endDate; break
    default:
      return { startMs: null, endMs: null }
  }
  if (startDate === null || endDate === null) return { startMs: null, endMs: null }
  const startMs = new Date(`${startDate}T00:00:00+05:30`).getTime()
  const endMs = new Date(`${endDate}T23:59:59.999+05:30`).getTime()
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) mockFail('Invalid date range.')
  return { startMs, endMs }
}

function buildMockReport(actor: MockActor, filterInput: unknown): SalesReport {
  requireActorPermission(actor, 'reports.view')
  if (!filterInput || typeof filterInput !== 'object' || Array.isArray(filterInput)) {
    mockFail('A report range is required.')
  }
  const filter = filterInput as ReportFilterInput
  let explicitBranchId: number | null = null
  if (filter.branchId !== undefined && filter.branchId !== null && filter.branchId !== '') {
    const parsed = Number(filter.branchId)
    if (!Number.isInteger(parsed) || parsed <= 0) mockFail('A valid branch id is required.')
    assertActorBranchAccess(actor, parsed)
    explicitBranchId = parsed
  }
  const bounds = resolveReportBounds(filter)
  const accessible = actorAccessibleBranchIds(actor)
  const inScope = (branchId: number, createdAt: string): boolean => {
    if (accessible !== null && !accessible.includes(branchId)) return false
    if (explicitBranchId !== null && branchId !== explicitBranchId) return false
    if (bounds.startMs !== null && bounds.endMs !== null) {
      const time = new Date(createdAt).getTime()
      if (Number.isNaN(time) || time < bounds.startMs || time > bounds.endMs) return false
    }
    return true
  }

  const state = readFinance()
  const snapshot = readTablesSnapshot()
  const refundedBySale = new Map<number, number>()
  const refundedByOrder = new Map<number, number>()
  for (const refund of state.refunds) {
    if (refund.saleId !== null) refundedBySale.set(refund.saleId, (refundedBySale.get(refund.saleId) ?? 0) + refund.amountCents)
    if (refund.orderId !== null) refundedByOrder.set(refund.orderId, (refundedByOrder.get(refund.orderId) ?? 0) + refund.amountCents)
  }

  const transactions: SalesReportRow[] = []
  const includedPos = new Map<number, StoredPosSale>()
  const includedOrders = new Map<number, TableOrderRecord>()
  for (const sale of state.posSales) {
    if (!['paid', 'refunded'].includes(sale.paymentStatus)) continue
    if (!inScope(sale.branchId, sale.createdAt)) continue
    const refundedCents = refundedBySale.get(sale.id) ?? 0
    includedPos.set(sale.id, sale)
    transactions.push({
      source: 'pos', id: sale.id, receiptNo: sale.receiptNo, orderType: sale.orderType,
      paymentMethod: sale.paymentMethod, paymentStatus: sale.paymentStatus,
      cashierUserId: sale.cashierUserId, cashierName: sale.cashierName,
      branchId: sale.branchId, branchName: branchName(sale.branchId),
      grossCents: sale.totalCents, discountsCents: sale.discountCents, taxCents: sale.taxCents,
      serviceChargeCents: sale.serviceChargeCents, refundedCents,
      netCents: sale.totalCents - refundedCents, createdAt: sale.createdAt,
    })
  }
  for (const order of snapshot.orders) {
    if (['cancelled', 'merged'].includes(order.status)) continue
    if (!['paid', 'refunded'].includes(order.paymentStatus)) continue
    const orderBranch = state.branchByOrder[order.id] ?? 1
    const txTime = order.completedAt ?? order.createdAt
    if (!inScope(orderBranch, txTime)) continue
    const lineSubtotalCents = order.lines.reduce((sum, line) => sum + toCents(line.unitPrice) * line.quantity, 0)
    const serviceCents = toCents(order.serviceCharge)
    const taxCents = toCents(order.taxAmount)
    const discountCents = toCents(order.discountAmount)
    const grossCents = lineSubtotalCents + serviceCents + taxCents - discountCents
    const refundedCents = refundedByOrder.get(order.id) ?? 0
    includedOrders.set(order.id, order)
    transactions.push({
      source: 'table', id: order.id, receiptNo: order.orderNo, orderType: order.orderType,
      paymentMethod: order.paymentMethod ?? '', paymentStatus: order.paymentStatus,
      cashierUserId: order.cashierUserId, cashierName: order.cashierName,
      branchId: orderBranch, branchName: branchName(orderBranch),
      grossCents, discountsCents: discountCents, taxCents, serviceChargeCents: serviceCents,
      refundedCents, netCents: grossCents - refundedCents, createdAt: txTime,
    })
  }

  let grossSalesCents = 0
  let discountsCents = 0
  let refundsCents = 0
  let taxCents = 0
  let serviceChargeCents = 0
  for (const tx of transactions) {
    grossSalesCents += tx.grossCents
    discountsCents += tx.discountsCents
    refundsCents += tx.refundedCents
    taxCents += tx.taxCents
    serviceChargeCents += tx.serviceChargeCents
  }
  const orderCount = transactions.length
  const netSalesCents = grossSalesCents - refundsCents
  const summary: SalesSummary = {
    grossSalesCents, discountsCents, netSalesCents, refundsCents, taxCents, serviceChargeCents,
    orderCount, averageOrderValueCents: orderCount > 0 ? Math.round(netSalesCents / orderCount) : 0,
  }

  // Payment method breakdown
  interface Bucket { paymentMethod: string; txKeys: Set<string>; grossCents: number; refundedCents: number }
  const buckets = new Map<string, Bucket>()
  const bucketFor = (method: string): Bucket => {
    const current = buckets.get(method) ?? { paymentMethod: method, txKeys: new Set<string>(), grossCents: 0, refundedCents: 0 }
    buckets.set(method, current)
    return current
  }
  for (const tx of transactions) {
    const key = `${tx.source}:${tx.id}`
    if (tx.source === 'pos') {
      const sale = includedPos.get(tx.id)
      const rows = sale?.payments ?? []
      if (rows.length > 0) {
        for (const row of rows) {
          const bucket = bucketFor(row.paymentMethod)
          bucket.txKeys.add(key)
          bucket.grossCents += row.amountCents
        }
      } else {
        const bucket = bucketFor(tx.paymentMethod || 'other')
        bucket.txKeys.add(key)
        bucket.grossCents += tx.grossCents
      }
    } else {
      const order = includedOrders.get(tx.id)
      const rows = order?.payments ?? []
      if (rows.length > 0) {
        for (const row of rows) {
          const bucket = bucketFor(row.paymentMethod)
          bucket.txKeys.add(key)
          bucket.grossCents += toCents(row.amount)
        }
      } else {
        const bucket = bucketFor(tx.paymentMethod || 'cash')
        bucket.txKeys.add(key)
        bucket.grossCents += tx.grossCents
      }
    }
  }
  for (const refund of state.refunds) {
    const txKey = refund.saleId !== null ? `pos:${refund.saleId}` : refund.orderId !== null ? `table:${refund.orderId}` : null
    if (!txKey) continue
    const included = refund.saleId !== null ? includedPos.has(refund.saleId) : refund.orderId !== null && includedOrders.has(refund.orderId)
    if (!included) continue
    const bucket = bucketFor(refund.refundPaymentMethod ?? refund.paymentMethod)
    bucket.refundedCents += refund.amountCents
  }
  const paymentMethodBreakdown: PaymentMethodBreakdown[] = [...buckets.values()]
    .map((bucket) => ({
      paymentMethod: bucket.paymentMethod, orderCount: bucket.txKeys.size, grossCents: bucket.grossCents,
      refundedCents: bucket.refundedCents, payoutCents: bucket.refundedCents, netCents: bucket.grossCents - bucket.refundedCents,
    }))
    .sort((a, b) => b.grossCents - a.grossCents)

  // Cashier performance
  const cashierMap = new Map<string, CashierPerformance>()
  for (const tx of transactions) {
    const key = tx.cashierUserId !== null ? `u:${tx.cashierUserId}` : `n:${tx.cashierName ?? 'Unknown'}`
    const current = cashierMap.get(key) ?? {
      cashierName: tx.cashierName ?? 'Unknown', cashierUserId: tx.cashierUserId, orderCount: 0, grossCents: 0, netCents: 0, refundedCents: 0,
    }
    current.orderCount += 1; current.grossCents += tx.grossCents; current.netCents += tx.netCents; current.refundedCents += tx.refundedCents
    cashierMap.set(key, current)
  }
  const cashierPerformance = [...cashierMap.values()].sort((a, b) => b.grossCents - a.grossCents)

  // Top products
  const txByKey = new Map(transactions.map((tx) => [`${tx.source}:${tx.id}`, tx]))
  const productMap = new Map<string | null, TopSellingProduct>()
  for (const tx of transactions) {
    if (tx.source === 'pos') {
      const sale = includedPos.get(tx.id)
      for (const line of sale?.lines ?? []) {
        const key = line.productId ?? null
        const current = productMap.get(key) ?? { productId: key, productName: line.name, quantitySold: 0, grossCents: 0, netCents: 0 }
        current.quantitySold += line.quantity
        current.grossCents += line.lineTotalCents
        current.netCents += tx.grossCents > 0 ? Math.round((line.lineTotalCents * (tx.grossCents - tx.refundedCents)) / tx.grossCents) : line.lineTotalCents
        productMap.set(key, current)
      }
    } else {
      const order = includedOrders.get(tx.id)
      for (const line of order?.lines ?? []) {
        const rawProductId = (line as unknown as { productId?: number | null }).productId
        const key = rawProductId !== null && rawProductId !== undefined ? String(rawProductId) : null
        const lineGross = toCents(line.unitPrice) * line.quantity
        const current = productMap.get(key) ?? { productId: key, productName: line.name, quantitySold: 0, grossCents: 0, netCents: 0 }
        current.quantitySold += line.quantity
        current.grossCents += lineGross
        current.netCents += tx.grossCents > 0 ? Math.round((lineGross * (tx.grossCents - tx.refundedCents)) / tx.grossCents) : lineGross
        productMap.set(key, current)
      }
    }
  }
  void txByKey
  const topSellingProducts = [...productMap.values()]
    .sort((a, b) => b.quantitySold - a.quantitySold)
    .slice(0, 20)
    .map((product) => ({ ...product }))

  // Category performance
  const menu = readMenuState()
  const categoryNameById = new Map(menu.categories.map((category) => [category.id, category.name]))
  const productCategoryById = new Map(menu.products.map((product) => [product.id, product.categoryId]))
  const categoryMap = new Map<number, CategoryPerformance>()
  for (const product of productMap.values()) {
    if (product.productId === null) continue
    const parsed = Number(product.productId)
    if (!Number.isInteger(parsed)) continue
    const categoryId = productCategoryById.get(parsed)
    if (categoryId === undefined) continue
    const current = categoryMap.get(categoryId) ?? {
      categoryId, categoryName: categoryNameById.get(categoryId) ?? 'Unknown', quantitySold: 0, grossCents: 0, netCents: 0,
    }
    current.quantitySold += product.quantitySold
    current.grossCents += product.grossCents
    current.netCents += product.netCents
    categoryMap.set(categoryId, current)
  }
  const categoryPerformance = [...categoryMap.values()].sort((a, b) => b.grossCents - a.grossCents).slice(0, 20)

  // Daily trend
  const dailyMap = new Map<string, DailySalesTrend>()
  for (const tx of transactions) {
    const date = colomboDateKey(tx.createdAt)
    if (!date) continue
    const current = dailyMap.get(date) ?? { date, grossCents: 0, netCents: 0, orderCount: 0 }
    current.grossCents += tx.grossCents
    current.netCents += tx.netCents
    current.orderCount += 1
    dailyMap.set(date, current)
  }
  const dailySalesTrend = [...dailyMap.values()].sort((a, b) => a.date.localeCompare(b.date))

  // Branch performance
  const branchMap = new Map<number, BranchPerformance>()
  for (const tx of transactions) {
    const bid = tx.branchId ?? 0
    const branch = MOCK_BRANCHES.find((item) => item.id === bid)
    const current = branchMap.get(bid) ?? {
      branchId: bid, branchName: branch?.name ?? 'Unknown', branchCode: branch?.code ?? null,
      orderCount: 0, grossCents: 0, netCents: 0, refundedCents: 0,
    }
    current.orderCount += 1; current.grossCents += tx.grossCents; current.netCents += tx.netCents; current.refundedCents += tx.refundedCents
    branchMap.set(bid, current)
  }
  const branchPerformance = [...branchMap.values()].sort((a, b) => b.grossCents - a.grossCents)

  return {
    summary, paymentMethodBreakdown, cashierPerformance, topSellingProducts, categoryPerformance,
    dailySalesTrend, branchPerformance,
    transactions: transactions.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  }
}

function parseIdempotency(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') mockFail('Idempotency key must be text.')
  const key = value.trim()
  const bad = Array.from(key).some((char) => {
    const code = char.charCodeAt(0)
    return code < 32 || code === 127
  })
  if (key.length === 0 || key.length > 200 || bad) {
    mockFail('Idempotency key must be 1-200 printable characters.')
  }
  return key
}

function integerIdOrNull(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null
  const id = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(id) || id <= 0) mockFail('A valid id is required.')
  return id
}

function parseWholeCents(value: unknown, label: string): number {
  const cents = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(cents) || cents < 0) {
    mockFail(`${label} must be a whole number of cents >= 0.`)
  }
  return cents
}

function parseShiftId(value: unknown): number {
  const id = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(id) || id <= 0) mockFail('A valid shift id is required.')
  return id
}

function makeFakeBarcode(saleId: number): string {
  return `BILL-${Date.now().toString(36).toUpperCase()}-${saleId}`
}

// ── POS sale mock ──────────────────────────────────────────────────────────
const MOCK_PAYMENT_METHODS = ['cash', 'card', 'lanka-qr'] as const
const MOCK_PAYOUT_METHODS = ['cash', 'card', 'lanka-qr', 'other'] as const
const MOCK_MAX_SPLIT_PAYMENTS = 10
const MOCK_IDEMPOTENCY_CONFLICT_SALE =
  'This sale was already submitted with different details. Please start a new sale.'
const MOCK_IDEMPOTENCY_CONFLICT_REFUND =
  'This refund was already submitted with different details. Please start a new refund.'

function mockAsString(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) mockFail(`${label} is required.`)
  return value.trim()
}

function mockAsNumber(value: unknown, label: string): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) mockFail(`${label} must be a number.`)
  return parsed
}

interface MockPosLine {
  productId: string | null
  name: string
  unitPriceCents: number
  quantity: number
  modifiers: string[]
  lineTotalCents: number
}

interface MockPosPayment {
  paymentMethod: string
  amountCents: number
  paymentReference: string | null
}

interface MockSaleRequest {
  orderType: string
  paymentMethod: string
  paymentReference: string | null
  terminalId: string | null
  note: string | null
  screenTotal: number
  tenderedAmount: number | null
  payments: MockPosPayment[] | null
  lines: MockPosLine[]
}

function parseMockSalePayments(value: unknown): MockPosPayment[] | null {
  if (value === undefined || value === null) return null
  if (!Array.isArray(value) || value.length === 0) mockFail('Split payments must be a non-empty list.')
  if (value.length > MOCK_MAX_SPLIT_PAYMENTS) {
    mockFail(`A sale can have at most ${MOCK_MAX_SPLIT_PAYMENTS} payment entries.`)
  }
  return value.map((raw) => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) mockFail('Invalid payment entry.')
    const entry = raw as Record<string, unknown>
    const method = mockAsString(entry.paymentMethod, 'Payment method')
    if (!(MOCK_PAYMENT_METHODS as readonly string[]).includes(method)) mockFail('Unsupported payment method.')
    const amount = round2(mockAsNumber(entry.amount, 'Payment amount'))
    if (amount <= 0) mockFail('Each payment amount must be greater than zero.')
    const amountCents = toCents(amount)
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) mockFail('Payment amount is out of range.')
    const paymentReference =
      typeof entry.paymentReference === 'string' && entry.paymentReference.trim()
        ? entry.paymentReference.trim()
        : null
    return { paymentMethod: method, amountCents, paymentReference }
  })
}

function parseMockSaleRequest(input: Record<string, unknown>): MockSaleRequest {
  const orderType = mockAsString(input.orderType, 'Order type')
  const payments = parseMockSalePayments(input.payments)
  let paymentMethod: string
  if (payments === null) {
    paymentMethod = mockAsString(input.paymentMethod, 'Payment method')
    if (!(MOCK_PAYMENT_METHODS as readonly string[]).includes(paymentMethod)) {
      mockFail('Unsupported payment method.')
    }
  } else {
    const distinct = [...new Set(payments.map((payment) => payment.paymentMethod))]
    paymentMethod = distinct.length === 1 ? distinct[0]! : 'split'
  }
  const rawReference =
    typeof input.paymentReference === 'string' && input.paymentReference.trim()
      ? input.paymentReference.trim()
      : null
  const paymentReference =
    rawReference ?? (payments !== null && payments.length === 1 ? payments[0]!.paymentReference : null)
  const terminalId =
    typeof input.terminalId === 'string' && input.terminalId.trim() ? input.terminalId.trim() : null
  const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim() : null
  if (!Array.isArray(input.lines) || input.lines.length === 0) mockFail('Sale must have at least one line.')
  const lines: MockPosLine[] = input.lines.map((raw) => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) mockFail('Invalid sale line.')
    const line = raw as Record<string, unknown>
    const name = mockAsString(line.name, 'Line name')
    const unitPrice = round2(mockAsNumber(line.unitPrice, 'Line unit price'))
    const quantity = Math.trunc(mockAsNumber(line.quantity, 'Line quantity'))
    if (unitPrice < 0) mockFail('Line unit price cannot be negative.')
    if (quantity <= 0) mockFail('Line quantity must be greater than zero.')
    const unitPriceCents = toCents(unitPrice)
    if (!Number.isSafeInteger(quantity) || !Number.isSafeInteger(unitPriceCents)) {
      mockFail('Line amount is out of range.')
    }
    const modifiers = Array.isArray(line.modifiers)
      ? line.modifiers.filter(
          (modifier): modifier is string => typeof modifier === 'string' && modifier.trim().length > 0,
        )
      : []
    const productId =
      typeof line.productId === 'string' && line.productId.trim() ? line.productId.trim() : null
    const lineTotalCents = unitPriceCents * quantity
    if (!Number.isSafeInteger(lineTotalCents)) mockFail('Line amount is out of range.')
    return { productId, name, unitPriceCents, quantity, modifiers, lineTotalCents }
  })
  const screenTotal = round2(mockAsNumber(input.total, 'Total'))
  const tenderedAmount =
    input.tenderedAmount === undefined || input.tenderedAmount === null
      ? null
      : round2(mockAsNumber(input.tenderedAmount, 'Tendered amount'))
  return {
    orderType,
    paymentMethod,
    paymentReference,
    terminalId,
    note,
    screenTotal,
    tenderedAmount,
    payments,
    lines,
  }
}

function createMockPosSale(actor: MockActor, input: unknown): PosSaleRecord {
  requireActorPermission(actor, 'pos.access')
  if (typeof input !== 'object' || input === null || Array.isArray(input)) mockFail('Invalid sale payload.')
  const payload = input as Record<string, unknown>
  const requestedKey = parseIdempotency(payload.idempotencyKey)
  const request = parseMockSaleRequest(payload)
  const branchId = resolveWriteBranch(actor)
  const fingerprint = hashMock({
    actorUserId: actor.userId,
    branchId,
    orderType: request.orderType,
    paymentMethod: request.paymentMethod,
    paymentReference: request.paymentReference,
    terminalId: request.terminalId,
    note: request.note,
    screenTotal: request.screenTotal,
    tenderedAmount: request.tenderedAmount,
    payments: request.payments,
    lines: request.lines,
  })
  const state = readFinance()
  if (requestedKey !== null) {
    const existing = state.posSales.find((sale) => sale.idempotencyKey === requestedKey)
    if (existing) {
      assertActorBranchAccess(actor, existing.branchId)
      if (existing.fingerprint !== fingerprint) mockFail(MOCK_IDEMPOTENCY_CONFLICT_SALE)
      return toPosPublic(existing)
    }
  }

  const menu = readMenuState()
  const lines = request.lines.map((line) => {
    let modifiers = line.modifiers
    if (line.productId !== null) {
      const product = menu.products.find((item) => item.uid === line.productId)
      if (!product) mockFail('A menu item in this sale no longer exists.')
      if (product.isArchived || product.isSoldOut) {
        mockFail(`"${product.name}" is not available for sale right now.`)
      }
      if (line.unitPriceCents !== toCents(product.effectivePrice ?? product.price)) {
        mockFail(`The price of "${product.name}" has changed. Please review the bill.`)
      }
      if (product.modifiers.length > 0 && modifiers.length === 0) modifiers = product.modifiers.slice(0, 1)
    }
    return { ...line, modifiers }
  })
  const subtotalCents = lines.reduce((sum, line) => sum + line.lineTotalCents, 0)
  const serviceChargeCents = Math.round((subtotalCents * 10) / 100)
  const taxCents = Math.round((subtotalCents * 8) / 100)
  const discountCents = 0
  const totalCents = subtotalCents + serviceChargeCents + taxCents - discountCents
  if (toCents(request.screenTotal) !== totalCents) {
    mockFail('The total has changed. Please review the bill.')
  }
  if (totalCents <= 0) mockFail('Total must be greater than zero.')

  const paymentRows: MockPosPayment[] =
    request.payments ?? [
      {
        paymentMethod: request.paymentMethod,
        amountCents: totalCents,
        paymentReference: request.paymentReference,
      },
    ]
  if (request.payments !== null) {
    const sumCents = paymentRows.reduce((sum, payment) => sum + payment.amountCents, 0)
    if (sumCents !== totalCents) mockFail('Payment amounts must add up to the total payable.')
  }
  const cashCents = paymentRows
    .filter((payment) => payment.paymentMethod === 'cash')
    .reduce((sum, payment) => sum + payment.amountCents, 0)
  const hasCash = cashCents > 0

  const activeShift = findOpenShift(state, actor.userId, branchId)
  if (hasCash && !activeShift) mockFail('Open a cashier shift before taking a cash payment.')
  const shiftId = activeShift?.id ?? null

  const totalRupees = fromCents(totalCents)
  const tenderedAmount = request.tenderedAmount ?? (request.paymentMethod === 'cash' ? 0 : totalRupees)
  if (toCents(tenderedAmount) < totalCents) {
    mockFail(
      request.paymentMethod === 'cash'
        ? 'Cash tendered is less than total payable.'
        : 'Tendered amount is less than total payable.',
    )
  }
  const tenderedCents = toCents(tenderedAmount)
  if (!Number.isSafeInteger(tenderedCents)) mockFail('Tendered amount is out of range.')
  const changeRupees =
    request.paymentMethod === 'cash' || hasCash
      ? round2(Math.max(0, tenderedAmount - totalRupees))
      : 0

  const id = state.nextPosId++
  const now = new Date()
  const createdAt = now.toISOString()
  const receiptNo = `POS-${colomboDateKey(createdAt).replace(/-/g, '')}-${String(100000 + id).slice(-6)}`
  const sale: StoredPosSale = {
    id,
    receiptNo,
    barcode: makeFakeBarcode(id),
    orderType: request.orderType,
    paymentMethod: request.paymentMethod,
    paymentStatus: 'paid',
    subtotalCents,
    serviceChargeCents,
    taxCents,
    discountCents,
    totalCents,
    tenderedCents,
    changeCents: toCents(changeRupees),
    paymentReference: request.paymentReference,
    terminalId: request.terminalId,
    cashierUserId: actor.userId,
    cashierName: actor.fullName || actor.username,
    branchId,
    shiftId,
    createdAt,
    idempotencyKey: requestedKey ?? `mock-${createdAt}-${id}`,
    fingerprint,
    payments: paymentRows.map((payment, index) => ({
      id: id * 10 + index,
      paymentMethod: payment.paymentMethod,
      amountCents: payment.amountCents,
      paymentReference: payment.paymentReference,
      createdAt,
    })),
    lines,
  }
  state.posSales.push(sale)
  if (shiftId !== null && cashCents > 0) {
    appendMovement(state, {
      shiftId,
      movementType: 'sale_deposit',
      amountCents: cashCents,
      sourceType: 'pos_sale',
      sourceId: String(id),
      reason: `POS sale ${receiptNo}`,
      createdBy: actor.userId,
    })
  }
  writeFinance(state)
  return toPosPublic(sale)
}

function listMockPosSales(actor: MockActor, limitInput?: unknown): PosSaleRecord[] {
  requireActorPermission(actor, 'pos.access')
  const limit =
    typeof limitInput === 'number' && Number.isInteger(limitInput) && limitInput > 0
      ? Math.min(limitInput, 500)
      : 100
  const state = readFinance()
  const accessible = actorAccessibleBranchIds(actor)
  return state.posSales
    .filter((sale) => accessible === null || accessible.includes(sale.branchId))
    .sort((a, b) => b.id - a.id)
    .slice(0, limit)
    .map(toPosPublic)
}

function getMockPosSale(actor: MockActor, idInput: unknown): PosSaleRecord {
  requireActorPermission(actor, 'pos.access')
  const id = typeof idInput === 'number' ? idInput : Number(idInput)
  if (!Number.isInteger(id) || id <= 0) mockFail('A valid sale id is required.')
  const sale = readFinance().posSales.find((item) => item.id === id)
  if (!sale) mockFail('POS sale not found.')
  assertActorBranchAccess(actor, sale.branchId)
  return toPosPublic(sale)
}

// ── Refund mock ────────────────────────────────────────────────────────────
function mockRefundFingerprint(
  actorId: number,
  input: {
    saleId: number | null
    orderId: number | null
    amount: unknown
    reason: string
    refundPaymentMethod: string | null
    payoutShiftId: number | null
  },
): string {
  return hashMock({
    actorUserId: actorId,
    saleId: input.saleId,
    orderId: input.orderId,
    amount:
      input.amount === undefined || input.amount === null
        ? null
        : typeof input.amount === 'number'
          ? input.amount
          : Number(input.amount),
    reason: input.reason,
    refundPaymentMethod: input.refundPaymentMethod,
    payoutShiftId: input.payoutShiftId,
  })
}

function createMockRefund(actor: MockActor, inputValue: unknown): RefundRecord {
  requireActorPermission(actor, 'refunds.issue')
  if (!inputValue || typeof inputValue !== 'object' || Array.isArray(inputValue)) {
    mockFail('Refund details are required.')
  }
  const input = inputValue as Record<string, unknown>
  const saleId = integerIdOrNull(input.saleId)
  const orderId = integerIdOrNull(input.orderId)
  if ((saleId === null) === (orderId === null)) mockFail('Refund either a POS sale or a table order.')
  if (typeof input.reason !== 'string' || input.reason.trim().length < 3) {
    mockFail('A refund reason is required.')
  }
  const reason = input.reason.trim().slice(0, 500)
  const refundPaymentMethodInput =
    typeof input.refundPaymentMethod === 'string' && input.refundPaymentMethod.trim()
      ? input.refundPaymentMethod.trim()
      : null
  if (
    refundPaymentMethodInput !== null &&
    !(MOCK_PAYOUT_METHODS as readonly string[]).includes(refundPaymentMethodInput)
  ) {
    mockFail('Refund payment method must be cash, card, lanka-qr or other.')
  }
  const payoutShiftIdInput = integerIdOrNull(input.payoutShiftId)
  const idempotencyKey = parseIdempotency(input.idempotencyKey)
  const fingerprint = mockRefundFingerprint(actor.userId, {
    saleId,
    orderId,
    amount: input.amount,
    reason,
    refundPaymentMethod: refundPaymentMethodInput,
    payoutShiftId: payoutShiftIdInput,
  })

  const state = readFinance()
  if (idempotencyKey !== null) {
    const existing = state.refunds.find((refund) => refund.idempotencyKey === idempotencyKey)
    if (existing) {
      if (existing.fingerprint !== fingerprint) mockFail(MOCK_IDEMPOTENCY_CONFLICT_REFUND)
      assertActorBranchAccess(actor, existing.branchId)
      return toRefundPublic(existing)
    }
  }

  const snapshot = readTablesSnapshot()
  let paidCents = 0
  let alreadyRefunded = 0
  let receiptNo: string | null = null
  let paymentMethod: string
  let refundPaymentMethod: string | null = refundPaymentMethodInput
  let sourceBranchId: number | null = null
  let allowedMethods: string[] = []
  let isSplitSource = false
  let saleRecord: StoredPosSale | undefined
  let orderRecord: TableOrderRecord | undefined

  if (saleId !== null) {
    const sale = state.posSales.find((item) => item.id === saleId)
    if (!sale) mockFail('POS sale not found.')
    assertActorBranchAccess(actor, sale.branchId)
    saleRecord = sale
    receiptNo = sale.receiptNo
    sourceBranchId = sale.branchId
    const rows = sale.payments
    const methods = rows.length > 0 ? [...new Set(rows.map((row) => row.paymentMethod))] : [sale.paymentMethod]
    allowedMethods = methods
    paymentMethod = methods.length > 1 || sale.paymentMethod === 'split' ? 'split' : (methods[0] ?? sale.paymentMethod)
    isSplitSource = paymentMethod === 'split' || methods.length > 1
    paidCents = sale.totalCents
    alreadyRefunded = state.refunds
      .filter((refund) => refund.saleId === saleId)
      .reduce((sum, refund) => sum + refund.amountCents, 0)
  } else {
    const order = snapshot.orders.find((item) => item.id === orderId)
    if (!order) mockFail('Table order not found.')
    const branchId = state.branchByOrder[order.id] ?? 1
    assertActorBranchAccess(actor, branchId)
    orderRecord = order
    receiptNo = order.orderNo
    sourceBranchId = branchId
    const rows = order.payments ?? []
    const methods = rows.length > 0 ? [...new Set(rows.map((row) => row.paymentMethod))] : order.paymentMethod ? [order.paymentMethod] : []
    allowedMethods = methods
    paymentMethod = methods.length > 1 ? 'split' : (methods[0] ?? order.paymentMethod ?? 'cash')
    isSplitSource = paymentMethod === 'split' || methods.length > 1
    if (rows.length > 0) {
      paidCents = rows.reduce((sum, row) => sum + toCents(row.amount), 0)
    } else {
      if (order.paymentStatus !== 'paid' && order.paymentStatus !== 'refunded') {
        mockFail('Only a paid order can be refunded.')
      }
      paidCents =
        order.lines.reduce((sum, line) => sum + toCents(line.unitPrice) * line.quantity, 0) +
        toCents(order.serviceCharge) +
        toCents(order.taxAmount) -
        toCents(order.discountAmount)
    }
    if (paidCents <= 0) mockFail('This order has no captured payment to refund.')
    alreadyRefunded = state.refunds
      .filter((refund) => refund.orderId === orderId)
      .reduce((sum, refund) => sum + refund.amountCents, 0)
  }

  if (refundPaymentMethod === null) {
    if (isSplitSource || allowedMethods.length > 1) {
      mockFail('This bill was paid with more than one method. Choose the refund payout method.')
    }
    refundPaymentMethod = allowedMethods[0] ?? paymentMethod ?? 'cash'
  }
  if (!(MOCK_PAYOUT_METHODS as readonly string[]).includes(refundPaymentMethod)) {
    mockFail('Refund payment method must be cash, card, lanka-qr or other.')
  }

  const remaining = paidCents - alreadyRefunded
  if (remaining <= 0) mockFail('This bill has already been fully refunded.')
  const requested =
    input.amount === undefined
      ? remaining / 100
      : typeof input.amount === 'number'
        ? input.amount
        : Number(input.amount)
  if (!Number.isFinite(requested) || requested <= 0) mockFail('Enter a refund amount greater than zero.')
  const amountCents = Math.round(requested * 100)
  if (!Number.isSafeInteger(amountCents)) mockFail('Enter a valid refund amount.')
  if (amountCents > remaining) {
    mockFail(`The refund cannot be more than the remaining ${(remaining / 100).toFixed(2)}.`)
  }

  let payoutShiftId: number | null = null
  let supervisorPayout = false
  if (refundPaymentMethod === 'cash') {
    const manager = actor.isManager
    const ownActiveShift = findOpenShift(state, actor.userId, sourceBranchId)
    if (payoutShiftIdInput !== null) {
      const target = state.shifts.find((shift) => shift.id === payoutShiftIdInput)
      if (!target) mockFail('Payout shift was not found.')
      if (!manager && target.id !== ownActiveShift?.id) {
        mockFail('You can only pay out cash from your own open shift.')
      }
      assertActorBranchAccess(actor, target.branchId)
      if (target.status !== 'open') mockFail('Cash refunds cannot be paid out from a closed shift.')
      if (target.branchId !== sourceBranchId) mockFail('The payout shift belongs to a different branch.')
      payoutShiftId = target.id
      if (manager && target.id !== ownActiveShift?.id) supervisorPayout = true
    } else if (ownActiveShift) {
      payoutShiftId = ownActiveShift.id
    } else if (manager) {
      supervisorPayout = true
    } else {
      mockFail('Open a cashier shift before issuing a cash refund.')
    }
  }

  const refund: StoredRefund = {
    id: state.nextRefundId++,
    saleId,
    orderId,
    receiptNo,
    amountCents,
    paymentMethod,
    refundPaymentMethod,
    reason,
    createdBy: actor.userId,
    createdByName: actor.fullName || actor.username,
    branchId: sourceBranchId,
    shiftId: payoutShiftId,
    supervisorPayout,
    idempotencyKey,
    fingerprint,
    createdAt: new Date().toISOString(),
  }
  state.refunds.push(refund)

  if (refundPaymentMethod === 'cash' && payoutShiftId !== null) {
    appendMovement(state, {
      shiftId: payoutShiftId,
      movementType: 'refund_payout',
      amountCents,
      sourceType: 'refund',
      sourceId: String(refund.id),
      reason: `Refund ${receiptNo ?? ''}: ${reason}`.trim(),
      createdBy: actor.userId,
    })
  }

  if (amountCents === remaining) {
    if (saleRecord) {
      saleRecord.paymentStatus = 'refunded'
    } else if (orderRecord) {
      orderRecord.paymentStatus = 'refunded'
      writeTablesSnapshot(snapshot)
    }
  }
  writeFinance(state)
  return toRefundPublic(refund)
}

function listMockRefunds(
  actor: MockActor,
  filter?: { saleId?: unknown; orderId?: unknown } | null,
): RefundRecord[] {
  requireActorPermission(actor, 'refunds.issue')
  const source = filter && typeof filter === 'object' ? filter : {}
  const saleId = integerIdOrNull(source.saleId)
  const orderId = integerIdOrNull(source.orderId)
  const accessible = actorAccessibleBranchIds(actor)
  const inScope = (refund: StoredRefund): boolean =>
    accessible === null || (refund.branchId !== null && accessible.includes(refund.branchId))
  const state = readFinance()
  if (saleId !== null) {
    return state.refunds
      .filter((refund) => refund.saleId === saleId && inScope(refund))
      .sort((a, b) => b.id - a.id)
      .map(toRefundPublic)
  }
  if (orderId !== null) {
    return state.refunds
      .filter((refund) => refund.orderId === orderId && inScope(refund))
      .sort((a, b) => b.id - a.id)
      .map(toRefundPublic)
  }
  return state.refunds
    .filter(inScope)
    .sort((a, b) => b.id - a.id)
    .slice(0, 200)
    .map(toRefundPublic)
}

// ── Cash shift mock ────────────────────────────────────────────────────────
const MOCK_BASE_MOVEMENT_TYPES = new Set(['cash_in', 'cash_out', 'float_top_up'])
const MOCK_MANAGER_MOVEMENT_TYPES = new Set(['cash_in', 'cash_out', 'float_top_up', 'adjustment'])

function mockInputObject(input: unknown): Record<string, unknown> {
  return input && typeof input === 'object' && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : {}
}

function requireShiftOrCashView(actor: MockActor): void {
  requireActorAnyPermission(actor, ['shifts.view', 'cash.view'])
}

function mockOpenShift(actor: MockActor, inputValue: unknown): CashShiftRecord {
  requireActorPermission(actor, 'shifts.manage')
  const input = mockInputObject(inputValue)
  const opening = parseWholeCents(input.openingCashCents, 'Opening cash')
  const branchId = resolveFinancialBranch(actor, input.branchId)
  assertActorBranchAccess(actor, branchId)
  const state = readFinance()
  if (state.shifts.some((shift) => shift.cashierUserId === actor.userId && shift.branchId === branchId && shift.status === 'open')) {
    mockFail('This cashier already has an open shift on this branch. Close it first.')
  }
  state.shiftCounter += 1
  const shift: CashShiftRecord = {
    id: state.nextShiftId++,
    shiftNo: `SHIFT-${String(state.shiftCounter).padStart(6, '0')}`,
    cashierUserId: actor.userId,
    cashierName: actor.fullName || actor.username,
    branchId,
    status: 'open',
    openedAt: new Date().toISOString(),
    closedAt: null,
    openingCashCents: opening,
    expectedCashCents: opening,
    actualCashCents: null,
    discrepancyCents: null,
    closedBy: null,
    closeNote: null,
    reviewStatus: 'pending',
    reviewedBy: null,
    reviewedAt: null,
    reviewNote: null,
  }
  state.shifts.push(shift)
  writeFinance(state)
  return { ...shift }
}

function closeMockShiftRecord(
  actor: MockActor,
  state: MockFinanceState,
  shift: CashShiftRecord,
  actual: number,
  note: string | undefined,
): CashShiftRecord {
  if (shift.status !== 'open') mockFail('This shift is already closed.')
  const expected = shift.openingCashCents + shiftMovements(state, shift.id).reduce((sum, movement) => sum + movement.amountCents, 0)
  const discrepancy = actual - expected
  shift.status = 'closed'
  shift.closedAt = new Date().toISOString()
  shift.expectedCashCents = expected
  shift.actualCashCents = actual
  shift.discrepancyCents = discrepancy
  shift.closedBy = actor.userId
  shift.closeNote = note ?? null
  return { ...shift }
}

function mockCloseShift(actor: MockActor, inputValue: unknown): CashShiftRecord {
  requireActorPermission(actor, 'shifts.manage')
  const input = mockInputObject(inputValue)
  const actual = parseWholeCents(input.actualCashCents, 'Actual cash')
  const branchId = resolveFinancialBranch(actor, input.branchId)
  assertActorBranchAccess(actor, branchId)
  const state = readFinance()
  const shift = state.shifts
    .filter((item) => item.cashierUserId === actor.userId && item.branchId === branchId && item.status === 'open')
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt) || b.id - a.id)[0]
  if (!shift) mockFail('No open shift found for this cashier on this branch.')
  const note = typeof input.note === 'string' ? input.note : undefined
  const result = closeMockShiftRecord(actor, state, shift, actual, note)
  writeFinance(state)
  return result
}

function mockCloseShiftById(actor: MockActor, inputValue: unknown): CashShiftRecord {
  requireActorPermission(actor, 'shifts.manage')
  if (!actor.isManager) mockFail('Only a manager can close another cashier’s shift.')
  const input = mockInputObject(inputValue)
  const shiftId = parseShiftId(input.shiftId)
  const actual = parseWholeCents(input.actualCashCents, 'Actual cash')
  const state = readFinance()
  const shift = state.shifts.find((item) => item.id === shiftId)
  if (!shift) mockFail('Shift was not found.')
  assertActorBranchAccess(actor, shift.branchId)
  const note = typeof input.note === 'string' ? input.note : undefined
  const result = closeMockShiftRecord(actor, state, shift, actual, note)
  writeFinance(state)
  return result
}

function mockReviewShift(actor: MockActor, inputValue: unknown): CashShiftRecord {
  requireActorPermission(actor, 'shifts.review')
  if (!actor.isManager) mockFail('Only a manager can review a shift discrepancy.')
  const input = mockInputObject(inputValue)
  const shiftId = parseShiftId(input.shiftId)
  const status = String(input.reviewStatus ?? '')
  if (!['pending', 'accepted', 'resolved'].includes(status)) {
    mockFail('Review status must be pending, accepted or resolved.')
  }
  const state = readFinance()
  const shift = state.shifts.find((item) => item.id === shiftId)
  if (!shift) mockFail('Shift was not found.')
  assertActorBranchAccess(actor, shift.branchId)
  if (shift.status !== 'closed') mockFail('Open shifts cannot be reviewed before closure.')
  shift.reviewStatus = status as CashShiftRecord['reviewStatus']
  shift.reviewedBy = actor.userId
  shift.reviewedAt = new Date().toISOString()
  shift.reviewNote = typeof input.note === 'string' && input.note.trim() ? input.note.trim().slice(0, 500) : null
  writeFinance(state)
  return { ...shift }
}

function mockGetActiveShift(actor: MockActor, branchIdInput?: unknown): CashShiftRecord | null {
  requireShiftOrCashView(actor)
  const branchId = resolveFinancialBranch(actor, branchIdInput)
  const state = readFinance()
  const shift = state.shifts
    .filter((item) => item.cashierUserId === actor.userId && item.branchId === branchId && item.status === 'open')
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt) || b.id - a.id)[0]
  return shift ? { ...shift } : null
}

function mockGetShift(actor: MockActor, shiftIdInput: unknown): CashShiftRecord | null {
  requireShiftOrCashView(actor)
  const shiftId = parseShiftId(shiftIdInput)
  const shift = readFinance().shifts.find((item) => item.id === shiftId)
  if (!shift) return null
  assertShiftViewAccess(actor, shift)
  return { ...shift }
}

function mockListShifts(actor: MockActor, branchIdInput?: unknown): CashShiftRecord[] {
  requireShiftOrCashView(actor)
  const state = readFinance()
  const accessible = actorAccessibleBranchIds(actor)
  const requested =
    branchIdInput === undefined || branchIdInput === null || branchIdInput === ''
      ? null
      : Number(branchIdInput)
  if (requested !== null) {
    if (!Number.isInteger(requested) || requested <= 0) mockFail('A valid branch id is required.')
    assertActorBranchAccess(actor, requested)
  }
  return state.shifts
    .filter((shift) => {
      if (accessible !== null && !accessible.includes(shift.branchId)) return false
      if (requested !== null && shift.branchId !== requested) return false
      if (!actor.isManager && shift.cashierUserId !== actor.userId) return false
      return true
    })
    .sort((a, b) => b.openedAt.localeCompare(a.openedAt) || b.id - a.id)
    .map((shift) => ({ ...shift }))
}

function mockRecordCashMovement(actor: MockActor, inputValue: unknown): CashMovementRecord {
  requireActorPermission(actor, 'cash.manage')
  const input = mockInputObject(inputValue)
  const shiftId = parseShiftId(input.shiftId)
  const movementType = String(input.movementType ?? '')
  const manager = actor.isManager
  const allowed = manager ? MOCK_MANAGER_MOVEMENT_TYPES : MOCK_BASE_MOVEMENT_TYPES
  if (!allowed.has(movementType)) {
    mockFail(
      manager
        ? 'Movement type must be cash_in, cash_out, float_top_up or adjustment.'
        : 'Movement type must be cash_in, cash_out or float_top_up.',
    )
  }
  const rawAmount = typeof input.amountCents === 'number' ? input.amountCents : Number(input.amountCents)
  if (!Number.isInteger(rawAmount) || rawAmount === 0) {
    mockFail('Amount must be a non-zero whole number of cents.')
  }
  if (movementType !== 'adjustment' && rawAmount < 0) {
    mockFail('Amount must be a positive whole number of cents.')
  }
  const sourceType =
    typeof input.sourceType === 'string' && input.sourceType.trim() ? input.sourceType.trim() : null
  const sourceId =
    typeof input.sourceId === 'string' && input.sourceId.trim() ? input.sourceId.trim() : null
  if (sourceType !== null && SYSTEM_MOVEMENT_SOURCES.has(sourceType)) {
    mockFail('System cash movement sources cannot be recorded manually.')
  }
  const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
  if (!reason) mockFail('A reason is required for every cash movement.')
  const state = readFinance()
  const shift = state.shifts.find((item) => item.id === shiftId)
  if (!shift) mockFail('Shift was not found.')
  assertActorBranchAccess(actor, shift.branchId)
  if (!manager && shift.cashierUserId !== actor.userId) {
    mockFail('You can only record movements on your own shift.')
  }
  if (shift.status !== 'open') mockFail('Cash movements cannot be recorded on a closed shift.')
  const movement = appendMovement(state, {
    shiftId,
    movementType,
    amountCents: rawAmount,
    sourceType,
    sourceId,
    reason,
    createdBy: actor.userId,
  })
  writeFinance(state)
  return { ...movement }
}

function mockGetShiftCashSummary(actor: MockActor, shiftIdInput: unknown): ShiftCashSummary {
  requireShiftOrCashView(actor)
  const shiftId = parseShiftId(shiftIdInput)
  const state = readFinance()
  const shift = state.shifts.find((item) => item.id === shiftId)
  if (!shift) mockFail('Shift was not found.')
  assertShiftViewAccess(actor, shift)
  return summarizeShift(state, shift)
}

function mockExpectedCashForShift(shiftIdInput: unknown): number {
  const shiftId = parseShiftId(shiftIdInput)
  const state = readFinance()
  const shift = state.shifts.find((item) => item.id === shiftId)
  if (!shift) mockFail('Shift was not found.')
  return shift.openingCashCents + shiftMovements(state, shiftId).reduce((sum, movement) => sum + movement.amountCents, 0)
}

export const browserMock: ElectronApi = {
  auth: {
    async hashPolicy() {
      return ok({ algorithm: 'bcrypt', keyLength: 60 })
    },

    async setupOwner(input) {
      const users = readUsers()
      if (users.length > 0) return fail('Owner already exists.')
      const identity: AuthIdentity = {
        userId: 1,
        username: input.username,
        fullName: input.fullName,
        roles: ['owner'],
        permissions: [...OWNER_PERMISSIONS],
        branchIds: [],
      }
      writeUsers([
        {
          id: 1,
          username: input.username,
          fullName: input.fullName,
          password: input.password,
          roles: identity.roles,
          permissions: identity.permissions,
          isActive: true,
        },
      ])
      return ok(identity)
    },

    async login(username, password) {
      const users = readUsers()
      const user = users.find(
        (u) => u.username === username && u.password === password && u.isActive,
      )
      if (!user) return fail('Invalid username or password.')
      const identity = identityFromUser(user)
      const token = makeToken()
      const sessions = readSessions()
      sessions[token] = identity
      writeSessions(sessions)
      rememberBrowserSession(token)
      return ok({ token, identity })
    },

    async logout(token) {
      const sessions = readSessions()
      delete sessions[token]
      writeSessions(sessions)
      forgetBrowserSession()
      return ok({ signedOut: true })
    },

    async session(token) {
      const sessions = readSessions()
      const identity = sessions[token]
      if (!identity) return fail('Session expired.')
      const user = readUsers().find((item) => item.id === identity.userId)
      const refreshed = user ? identityFromUser(user) : identity
      if (user) {
        sessions[token] = refreshed
        writeSessions(sessions)
      }
      return ok(refreshed)
    },

    async restore() {
      const token = readBrowserSessionToken()
      if (!token) return ok(null)
      const sessions = readSessions()
      const identity = sessions[token]
      const user = identity ? readUsers().find((u) => u.id === identity.userId && u.isActive) : undefined
      if (!identity || !user) {
        forgetBrowserSession()
        return fail('Your session has expired. Please sign in again.')
      }
      const refreshed = identityFromUser(user)
      sessions[token] = refreshed
      writeSessions(sessions)
      return ok({ token, identity: refreshed })
    },

    async listUsers() {
      return ok(
        readUsers().map((u) => ({
          id: u.id,
          username: u.username,
          fullName: u.fullName,
          email: u.email ?? null,
          phone: u.phone ?? '',
          employeeId: u.employeeId ?? null,
          employmentStatus: u.employmentStatus ?? 'active',
          branchId: u.branchId ?? null,
          branchName: MOCK_BRANCHES.find((b) => b.id === u.branchId)?.name ?? null,
          roles: u.roles,
          permissions: u.permissions ?? [],
          isActive: u.isActive,
        })),
      )
    },

    async createUser(_token, input) {
      const users = readUsers()
      const id = users.reduce((max, u) => Math.max(max, u.id), 0) + 1
      const rolePerms = new Set<string>()
      for (const roleKey of input.roleKeys) {
        const role = MOCK_ROLES.find((item) => item.key === roleKey)
        for (const key of MOCK_ROLE_PERMISSIONS.get(role?.id ?? 0) ?? []) rolePerms.add(key)
      }
      let positionId: number | null = null
      if (input.positionId !== null && input.positionId !== undefined) {
        if (typeof input.positionId !== 'number') return fail('Position id must be a whole number.')
        positionId = input.positionId
      }
      const user: StoredUser = {
        id,
        username: input.username,
        fullName: input.fullName,
        email: input.email ?? null,
        phone: input.phone ?? '',
        employeeId: input.employeeId ?? null,
        employmentStatus: input.employmentStatus ?? 'active',
        branchId: input.branchId ?? 1,
        positionId,
        password: input.password,
        roles: input.roleKeys,
        permissions: [...rolePerms],
        isActive: true,
      }
      writeUsers([...users, user])
      return ok({ id: user.id, username: user.username, fullName: user.fullName, email: user.email ?? null, phone: user.phone ?? '', employeeId: user.employeeId ?? null, employmentStatus: user.employmentStatus ?? 'active', branchId: user.branchId ?? 1, positionId: user.positionId ?? null, branchName: MOCK_BRANCHES.find((b) => b.id === user.branchId)?.name ?? null, positionName: user.positionId ? (readPositionStore().find((p) => p.id === user.positionId)?.name ?? null) : null, roles: user.roles, permissions: user.permissions ?? [], isActive: true })
    },

    async updateUser(_token, userId, input) {
      const users = readUsers()
      const existing = users.find((u) => u.id === userId)
      if (!existing) return fail('User not found.')
      const roleKeys = input.roleKeys ?? existing.roles
      const rolePerms = new Set<string>()
      for (const roleKey of roleKeys) {
        const role = MOCK_ROLES.find((item) => item.key === roleKey)
        for (const key of MOCK_ROLE_PERMISSIONS.get(role?.id ?? 0) ?? []) rolePerms.add(key)
      }
      let positionId = existing.positionId ?? null
      if (input.positionId !== undefined && input.positionId !== null) {
        if (typeof input.positionId !== 'number') return fail('Position id must be a whole number.')
        positionId = input.positionId
      }
      const updated: StoredUser = {
        ...existing,
        fullName: input.fullName ?? existing.fullName,
        email: input.email ?? existing.email,
        phone: input.phone ?? existing.phone,
        employeeId: input.employeeId ?? existing.employeeId,
        employmentStatus: input.employmentStatus ?? existing.employmentStatus,
        branchId: input.branchId ?? existing.branchId,
        positionId,
        roles: roleKeys,
        permissions: [...rolePerms],
      }
      writeUsers(users.map((u) => (u.id === userId ? updated : u)))
      return ok({ id: updated.id, username: updated.username, fullName: updated.fullName, email: updated.email ?? null, phone: updated.phone ?? '', employeeId: updated.employeeId ?? null, employmentStatus: updated.employmentStatus ?? 'active', branchId: updated.branchId ?? null, positionId: updated.positionId ?? null, branchName: MOCK_BRANCHES.find((b) => b.id === updated.branchId)?.name ?? null, positionName: updated.positionId ? (readPositionStore().find((p) => p.id === updated.positionId)?.name ?? null) : null, roles: updated.roles, isActive: updated.isActive })
    },

    async resetPassword(_token, userId, _newPassword) {
      if (!readUsers().some((u) => u.id === userId)) return fail('User not found.')
      return ok({ reset: true, userId })
    },

    async setUserActive(_token, userId, isActive) {
      const users = readUsers().map((u) => (u.id === userId ? { ...u, isActive } : u))
      writeUsers(users)
      const updated = users.find((u) => u.id === userId)
      if (!updated) return fail('User not found.')
      return ok({ id: updated.id, username: updated.username, fullName: updated.fullName, roles: updated.roles, permissions: updated.permissions ?? [], isActive: updated.isActive })
    },

    async listPinUsers() {
      return ok(
        readUsers()
          .filter((u) => u.isActive)
          .map((u) => ({ id: u.id, fullName: u.fullName, roles: u.roles, hasPin: Boolean(u.pin) })),
      )
    },

    async loginPin(userId, pin) {
      const user = readUsers().find((u) => u.id === userId && u.isActive)
      if (!user || !user.pin || user.pin !== pin) return fail('Invalid PIN.')
      const identity = identityFromUser(user)
      const token = makeToken()
      const sessions = readSessions()
      sessions[token] = identity
      writeSessions(sessions)
      rememberBrowserSession(token)
      return ok({ token, identity, mustChangePin: Boolean(user.mustChangePin) })
    },

    async setPin(_token, userId, pin) {
      const users = readUsers()
      if (!users.some((u) => u.id === userId)) return fail('User not found.')
      writeUsers(users.map((u) => (u.id === userId ? { ...u, pin, mustChangePin: true } : u)))
      return ok({ userId, mustChangePin: true })
    },

    async changePin(token, currentPin, newPin) {
      const identity = readSessions()[token]
      if (!identity) return fail('Session expired.')
      const users = readUsers()
      const user = users.find((u) => u.id === identity.userId)
      if (!user || user.pin !== currentPin) return fail('The current PIN is incorrect.')
      writeUsers(
        users.map((u) => (u.id === user.id ? { ...u, pin: newPin, mustChangePin: false } : u)),
      )
      return ok({ changed: true })
    },

    async unlockUser(_targetUserId: number, _managerUserId: number, _managerPin: string) {
      return ok({ unlocked: true, userId: _targetUserId })
    },
  },

  devices: {
    async createPairingCode(_token, name) {
      const devices = readDevices()
      const id = devices.reduce((max, device) => Math.max(max, device.id), 0) + 1
      const code = String(Math.floor(Math.random() * 100_000_000)).padStart(8, '0')
      const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString()
      devices.push({
        id,
        name,
        status: 'pending',
        code,
        expiresAt,
        createdAt: new Date().toISOString(),
      })
      writeDevices(devices)
      return ok({ deviceId: id, code, expiresAt })
    },

    async pair(code) {
      const devices = readDevices()
      const match = devices.find(
        (device) =>
          device.status === 'pending' &&
          device.code === code &&
          (device.expiresAt ?? '') > new Date().toISOString(),
      )
      if (!match) return fail('Invalid or expired pairing code.')
      match.status = 'active'
      match.pairedAt = new Date().toISOString()
      writeDevices(devices)
      return ok(toDeviceResult(match))
    },

    async list() {
      return ok(readDevices().map(toDeviceResult))
    },

    async revoke(_token, id) {
      const devices = readDevices()
      const device = devices.find((item) => item.id === id)
      if (!device) return fail('Device not found.')
      device.status = 'revoked'
      writeDevices(devices)
      return ok(toDeviceResult(device))
    },
  },

  kitchen: {
    async board() {
      const snap = readTablesSnapshot()
      const orders = (snap.orders as any[]).filter(
        (o: any) =>
          !['completed', 'cancelled', 'refunded', 'merged', 'split'].includes(o.status) &&
          (o.lines ?? []).some((l: any) =>
            ['sent', 'preparing', 'ready'].includes(l.kitchenStatus ?? 'new'),
          ),
      )
      return ok(
        orders.map((o: any) => ({
          orderId: o.id,
          orderNo: o.orderNo,
          tableName: o.tableName ?? null,
          customerName: o.customerName ?? null,
          orderType: o.orderType,
          note: o.note ?? null,
          createdAt: o.createdAt,
          lines: (o.lines ?? [])
            .filter((l: any) =>
              ['sent', 'preparing', 'ready', 'cancelled'].includes(l.kitchenStatus),
            )
            .map((l: any) => ({
              id: l.id,
              name: l.name,
              quantity: l.quantity,
              modifier: l.modifier ?? null,
              status: l.kitchenStatus,
              sentAt: l.sentAt ?? null,
              readyAt: l.readyAt ?? null,
              cancelReason: l.cancelReason ?? null,
              station: l.station ?? 'kitchen',
            })),
        })),
      )
    },
    async advance(_token, orderId, action) {
      const snap = readTablesSnapshot()
      const o: any = snap.orders.find((x: any) => x.id === orderId)
      if (!o) return fail('Kitchen ticket not found.')
      const lines = (o.lines ?? []).filter((l: any) =>
        ['sent', 'preparing', 'ready'].includes(l.kitchenStatus),
      )
      if (action === 'start') {
        for (const l of lines) if (l.kitchenStatus === 'sent') l.kitchenStatus = 'preparing'
      } else if (action === 'ready') {
        for (const l of lines) if (l.kitchenStatus === 'preparing') l.kitchenStatus = 'ready'
      } else if (action === 'served') {
        for (const l of lines) if (l.kitchenStatus === 'ready') l.kitchenStatus = 'served'
      } else if (lines.some((l: any) => l.kitchenStatus === 'ready')) {
        for (const l of lines) if (l.kitchenStatus === 'ready') l.kitchenStatus = 'preparing'
      } else {
        for (const l of lines) if (l.kitchenStatus === 'preparing') l.kitchenStatus = 'sent'
      }
      writeTablesSnapshot(snap)
      return ok({
        orderId,
        orderNo: o.orderNo,
        tableName: o.tableName ?? null,
        customerName: o.customerName ?? null,
        orderType: o.orderType,
        note: o.note ?? null,
        createdAt: o.createdAt,
        lines: [],
      })
    },
  },

  operations: {
    async snapshot() {
      const snap = readTablesSnapshot()
      const orders = snap.orders as any[]
      const tables = snap.tables as any[]
      const lowStock = readInventory()
        .filter((item) => item.stockTracked && item.stockQty <= item.reorderLevel)
        .map((item) => ({
          id: item.id,
          name: item.name,
          unit: item.unit,
          stockQty: item.stockQty,
          reorderLevel: item.reorderLevel,
        }))
      return ok({
        generatedAt: new Date().toISOString(),
        openOrders: orders.filter((order) => ['new', 'preparing', 'ready'].includes(order.status)).length,
        lateTickets: 0,
        occupiedTables: tables.filter((table) => table.status === 'occupied').length,
        todaySalesCents: 0,
        todayOrderCount: 0,
        lowStock,
        sync: { enabled: false, connected: false, pendingCount: 0, lastError: null },
      })
    },
  },

  rbac: {
    async listRoles() {
      return ok(MOCK_ROLES.map((r) => ({ id: r.id, key: r.key, name: r.name })))
    },
    async listRolesDetailed() {
      return ok(MOCK_ROLES.map((r) => ({ ...r, permissionKeys: MOCK_ROLE_PERMISSIONS.get(r.id) ?? [], userCount: readUsers().filter((u) => u.roles.includes(r.key)).length })))
    },
    async getRole(_token, roleId) {
      const role = MOCK_ROLES.find((r) => r.id === roleId)
      if (!role) return fail('Role was not found.')
      return ok({ ...role, permissionKeys: MOCK_ROLE_PERMISSIONS.get(role.id) ?? [], userCount: readUsers().filter((u) => u.roles.includes(role.key)).length })
    },
    async createRole(_token, input) {
      const id = MOCK_ROLES.reduce((max, r) => Math.max(max, r.id), 0) + 1
      const key = input.key ?? `custom_${input.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${id}`
      const role = { id, key, name: input.name, description: input.description ?? null, isSystem: false, isActive: input.isActive ?? true }
      MOCK_ROLES.push(role)
      MOCK_ROLE_PERMISSIONS.set(id, input.permissionKeys ?? [])
      return ok({ ...role, permissionKeys: input.permissionKeys ?? [], userCount: 0 })
    },
    async updateRole(_token, roleId, patch) {
      const role = MOCK_ROLES.find((r) => r.id === roleId)
      if (!role) return fail('Role was not found.')
      if (role.isSystem) return fail('Built-in roles cannot be changed.')
      if (patch.name !== undefined) role.name = patch.name
      if (patch.description !== undefined) role.description = patch.description ?? null
      if (patch.isActive !== undefined) role.isActive = patch.isActive
      if (patch.permissionKeys !== undefined) MOCK_ROLE_PERMISSIONS.set(roleId, patch.permissionKeys)
      return ok({ ...role, permissionKeys: MOCK_ROLE_PERMISSIONS.get(roleId) ?? [], userCount: readUsers().filter((u) => u.roles.includes(role.key)).length })
    },
    async deleteRole(_token, roleId) {
      const index = MOCK_ROLES.findIndex((r) => r.id === roleId)
      if (index < 0) return fail('Role was not found.')
      if (MOCK_ROLES[index]!.isSystem) return fail('Built-in roles cannot be deleted.')
      MOCK_ROLES.splice(index, 1)
      MOCK_ROLE_PERMISSIONS.delete(roleId)
      return ok({ deleted: true, id: roleId })
    },
    async duplicateRole(_token, roleId, name) {
      const source = MOCK_ROLES.find((r) => r.id === roleId)
      if (!source) return fail('Role was not found.')
      const id = MOCK_ROLES.reduce((max, r) => Math.max(max, r.id), 0) + 1
      const role = { ...source, id, key: `custom_${source.key}_copy_${id}`, name: name ?? `${source.name} Copy`, isSystem: false }
      MOCK_ROLES.push(role)
      MOCK_ROLE_PERMISSIONS.set(id, [...(MOCK_ROLE_PERMISSIONS.get(source.id) ?? [])])
      return ok({ ...role, permissionKeys: MOCK_ROLE_PERMISSIONS.get(id) ?? [], userCount: 0 })
    },
    async setRoleActive(_token, roleId, isActive) {
      const role = MOCK_ROLES.find((r) => r.id === roleId)
      if (!role) return fail('Role was not found.')
      if (role.isSystem) return fail('Built-in roles cannot be deactivated.')
      role.isActive = isActive
      return ok({ ...role, permissionKeys: MOCK_ROLE_PERMISSIONS.get(roleId) ?? [], userCount: 0 })
    },
    async listUsersForRole(_token, roleId) {
      const role = MOCK_ROLES.find((r) => r.id === roleId)
      if (!role) return fail('Role was not found.')
      return ok(readUsers().filter((u) => u.roles.includes(role.key)).map((u) => ({ id: u.id, username: u.username, fullName: u.fullName, isActive: u.isActive, branchId: u.branchId ?? null })))
    },
    async permissionCatalog() {
      return ok(MOCK_PERMISSION_CATALOG)
    },
    async assignableRoles() {
      return ok(MOCK_ROLES.filter((r) => r.key !== 'owner' && r.isActive).map((r) => ({ id: r.id, key: r.key, name: r.name })))
    },
    async listPermissions() {
      return ok(MOCK_PERMISSION_CATALOG.flatMap((group) => group.permissions.map((p, index) => ({ id: index + 1, key: p.key, description: p.description }))))
    },
    async assignRole(_token, userId, roleKey) {
      const users = readUsers().map((u) => (u.id === userId && !u.roles.includes(roleKey) ? { ...u, roles: [...u.roles, roleKey] } : u))
      writeUsers(users)
      return ok({ assigned: true })
    },
  },

  branches: {
    async list() {
      return ok(MOCK_BRANCHES)
    },
    async create(_token, input) {
      const id = MOCK_BRANCHES.reduce((max, b) => Math.max(max, b.id), 0) + 1
      const branch = { id, uid: null, name: input.name, code: input.code.toUpperCase(), address: input.address ?? '', phone: input.phone ?? '', isActive: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
      MOCK_BRANCHES.push(branch)
      return ok(branch)
    },
    async update(_token, branchId, input) {
      const branch = MOCK_BRANCHES.find((b) => b.id === branchId)
      if (!branch) return fail('Branch was not found.')
      Object.assign(branch, input, { code: (input.code ?? branch.code).toUpperCase(), updatedAt: new Date().toISOString() })
      return ok(branch)
    },
    async setActive(_token, branchId, isActive) {
      const branch = MOCK_BRANCHES.find((b) => b.id === branchId)
      if (!branch) return fail('Branch was not found.')
      branch.isActive = isActive
      return ok(branch)
    },
  },

  features: {
    async list() {
      return ok([
        { key: 'dashboard', name: 'Dashboard', classification: 'CORE' as const, enabled: true, dependencies: [] },
        { key: 'pos_billing', name: 'POS Billing', classification: 'CORE' as const, enabled: true, dependencies: [] },
        { key: 'orders', name: 'Orders', classification: 'CORE' as const, enabled: true, dependencies: [] },
        { key: 'tables', name: 'Tables', classification: 'CORE' as const, enabled: true, dependencies: [] },
        { key: 'table_timers', name: 'Seat and Last-Order Timers', classification: 'OPTIONAL' as const, enabled: false, dependencies: ['tables'] },
        { key: 'table_min_charge', name: 'Table and Area Minimum Charges', classification: 'OPTIONAL' as const, enabled: false, dependencies: ['tables'] },
        { key: 'customers', name: 'Customers', classification: 'OPTIONAL' as const, enabled: true, dependencies: [] },
        { key: 'menu_management', name: 'Menu Management', classification: 'OPTIONAL' as const, enabled: true, dependencies: [] },
        { key: 'kitchen_kot', name: 'Kitchen KOT', classification: 'OPTIONAL' as const, enabled: true, dependencies: ['dashboard'] },
        { key: 'staff', name: 'Staff Directory', classification: 'OPTIONAL' as const, enabled: true, dependencies: ['dashboard'] },
        { key: 'inventory', name: 'Inventory', classification: 'OPTIONAL' as const, enabled: true, dependencies: [] },
        { key: 'reports_analytics', name: 'Reports & Analytics', classification: 'OPTIONAL' as const, enabled: true, dependencies: [] },
        { key: 'cash_management', name: 'Cash Management', classification: 'OPTIONAL' as const, enabled: true, dependencies: ['dashboard'] },
        { key: 'settings', name: 'Settings', classification: 'CORE' as const, enabled: true, dependencies: [] },
        { key: 'rbac', name: 'Roles & Permissions', classification: 'CORE' as const, enabled: true, dependencies: [] },
      ])
    },
    async listPresets() {
      return ok([])
    },
    async set() {
      return fail('Not supported in browser mode.')
    },
    async applyPreset() {
      return fail('Not supported in browser mode.')
    },
  },

  settings: {
    async get() {
      return ok({
        'restaurant.name': 'LankaServe RMS',
        'branch.name': 'Main Branch',
        'terminal.id': 'TERM-01',
        'localization.timezone': 'Asia/Colombo',
        'security.pinLoginUserId': 0,
        'kitchen.warnMinutes': 5,
        'kitchen.lateMinutes': 15,
        'billing.serviceChargeEnabled': true,
        'billing.serviceChargeRate': 10,
        'billing.taxEnabled': true,
        'billing.taxRate': 8,
        'billing.cashRounding': 'none',
      })
    },
    async update() {
      return fail('Not supported in browser mode.')
    },
  },

  audit: {
    async list() {
      return ok([])
    },
  },

  backup: {
    async create() {
      return fail('Not supported in browser mode.')
    },
    async list() {
      return ok([])
    },
    async restore() {
      return fail('Not supported in browser mode.')
    },
  },

  tables: {
    async list() { return ok(readTablesSnapshot()) },
    async preview() { return ok(readTablesSnapshot()) },
    async summary() { return ok(readTablesSnapshot().summary) },
    async create(_token: string, input: any) {
      const snap = readTablesSnapshot(); const id = nextId(snap.tables)
      const zone: any = snap.zones.find((z:any) => z.id === input.zoneId) ?? snap.zones[0]
      const table: any = { id, number: input.number, shape: input.shape ?? 'square', seats: input.seats ?? 4, zoneId: zone?.id ?? 1, zoneName: zone?.name ?? 'Indoor', zoneKey: zone?.key ?? 'indoor', status: input.status ?? 'available', x: input.x ?? 40, y: input.y ?? 40, width: input.width ?? 96, height: input.height ?? 96, waiterUserId: input.waiterUserId ?? null, waiterName: input.waiterName ?? null, occupancyStartedAt: null, lastOrderAt: null, guests: input.guests ?? 0, minCharge: input.minCharge ?? 0, activeReservationId: null, notes: input.notes ?? null }
      snap.tables.push(table); touchSummary(snap); writeTablesSnapshot(snap); return ok(table)
    },
    async update(_token: string, input: any) { const snap=readTablesSnapshot(); const t:any=snap.tables.find((x:any)=>x.id===input.id); if(!t) return fail('Table not found.'); Object.assign(t,{ number: input.number ?? t.number, shape: input.shape ?? t.shape, seats: input.seats ?? t.seats, zoneId: input.zoneId ?? t.zoneId, status: input.status ?? t.status, x: input.x ?? t.x, y: input.y ?? t.y, width: input.width ?? t.width, height: input.height ?? t.height, waiterName: input.waiterName ?? t.waiterName, minCharge: input.minCharge ?? t.minCharge, notes: input.notes ?? t.notes }); const z:any=snap.zones.find((z:any)=>z.id===t.zoneId); if(z){ t.zoneName=z.name; t.zoneKey=z.key } touchSummary(snap); writeTablesSnapshot(snap); return ok(t) },
    async delete(_token: string, id: number) { const snap=readTablesSnapshot(); snap.tables = snap.tables.filter((t:any)=>t.id!==id) as any; touchSummary(snap); writeTablesSnapshot(snap); return ok({deleted:true}) },
    async setStatus(_token: string, tableId: number, status: any) { const snap=readTablesSnapshot(); const t:any=snap.tables.find((x:any)=>x.id===tableId); if(!t) return fail('Table not found.'); t.status=status; if(status==='available'){t.guests=0; t.occupancyStartedAt=null} if(status==='occupied' && !t.occupancyStartedAt) t.occupancyStartedAt=new Date().toISOString(); touchSummary(snap); writeTablesSnapshot(snap); return ok(t) },
    async saveLayout(_token: string, positions: any[]) { const snap=readTablesSnapshot(); for(const p of positions||[]){ const t:any=snap.tables.find((x:any)=>x.id===p.id); if(t){ Object.assign(t,{x:p.x,y:p.y,width:p.width,height:p.height}) } } writeTablesSnapshot(snap); return ok(snap.tables) },
    async createZone(_token: string, input: any) { const snap=readTablesSnapshot(); const z:any={id:nextId(snap.zones), key:(input.key||input.name||'zone').toLowerCase().replace(/[^a-z0-9]+/g,'_'), name:input.name, description:input.description??null, sortOrder:input.sortOrder??snap.zones.length+1, isArchived:false}; snap.zones.push(z); writeTablesSnapshot(snap); return ok(z) },
    async updateZone(_token: string, input: any) { const snap=readTablesSnapshot(); const z:any=snap.zones.find((x:any)=>x.id===input.id); if(!z) return fail('Zone not found.'); Object.assign(z,{name:input.name, description:input.description??null, sortOrder:input.sortOrder??z.sortOrder}); writeTablesSnapshot(snap); return ok(z) },
    async deleteZone(_token: string, zoneId: number) { const snap=readTablesSnapshot(); if(snap.tables.some((t:any)=>t.zoneId===zoneId)) return fail('Move or remove tables in this area first.'); snap.zones=snap.zones.filter((z:any)=>z.id!==zoneId) as any; writeTablesSnapshot(snap); return ok({deleted:true}) },
    async archiveZone(_token: string, zoneId: number, archived: boolean) { const snap=readTablesSnapshot(); const z:any=snap.zones.find((x:any)=>x.id===zoneId); if(!z) return fail('Zone not found.'); z.isArchived=!!archived; writeTablesSnapshot(snap); return ok(z) },
    async assignWaiter(_token: string, tableId: number, userId: number | null) { const snap=readTablesSnapshot(); const t:any=snap.tables.find((x:any)=>x.id===tableId); if(!t) return fail('Table not found.'); const staff:any=snap.staff.find((s:any)=>s.id===userId); t.waiterUserId=userId??null; t.waiterName=staff?.fullName??null; writeTablesSnapshot(snap); return ok(t) },
    async assignZoneWaiter(_token: string, zoneId: number, userId: number | null) { return ok({ zoneId, userId, tablesUpdated: 0 }) },
    async setGuests(_token: string, tableId: number, guests: number) { const snap=readTablesSnapshot(); const t:any=snap.tables.find((x:any)=>x.id===tableId); if(!t) return fail('Table not found.'); t.guests=guests; writeTablesSnapshot(snap); return ok(t) },
    async seatGuests(_token: string, tableId: number, guests: number) { const snap=readTablesSnapshot(); const t:any=snap.tables.find((x:any)=>x.id===tableId); if(!t) return fail('Table not found.'); t.status='occupied'; t.guests=guests; t.occupancyStartedAt=t.occupancyStartedAt||new Date().toISOString(); touchSummary(snap); writeTablesSnapshot(snap); return ok(t) },
    reservations: {
      async create(_token: string, input: any) { const snap=readTablesSnapshot(); const id=nextId(snap.reservations); const zone:any=snap.zones.find((z:any)=>z.id===input.preferredZoneId); const table:any=snap.tables.find((t:any)=>t.id===input.tableId); const rec:any={id, customerId:1, customerName:input.customerName, customerPhone:input.phone??null, tableId:input.tableId??null, tableName:table?.number??null, reservationAt:input.reservationAt, guests:input.guests, status:'upcoming', paymentStatus:'pending', notes:input.notes??null, checkedInAt:null, preferredZoneId:input.preferredZoneId??null, preferredZoneName:zone?.name??null, specialRequests:input.specialRequests??null}; snap.reservations.unshift(rec); if(table){ table.status='reserved'; table.activeReservationId=id; } touchSummary(snap); writeTablesSnapshot(snap); return ok(rec) },
      async update(_token: string, input: any) { const snap=readTablesSnapshot(); const r:any=snap.reservations.find((x:any)=>x.id===input.id); if(!r) return fail('Reservation not found.'); const zone:any=snap.zones.find((z:any)=>z.id===input.preferredZoneId); const table:any=snap.tables.find((t:any)=>t.id===input.tableId); Object.assign(r,{customerName:input.customerName, customerPhone:input.phone??null, tableId:input.tableId??null, tableName:table?.number??null, reservationAt:input.reservationAt, guests:input.guests, notes:input.notes??null, preferredZoneId:input.preferredZoneId??null, preferredZoneName:zone?.name??null, specialRequests:input.specialRequests??null}); writeTablesSnapshot(snap); return ok(r) },
      async assign(_token: string, reservationId: number, tableId: number) { const snap=readTablesSnapshot(); const r:any=snap.reservations.find((x:any)=>x.id===reservationId); if(!r) return fail('Reservation not found.'); r.tableId=tableId; const t:any=snap.tables.find((x:any)=>x.id===tableId); r.tableName=t?.number??null; if(t){t.status='reserved'; t.activeReservationId=r.id;} touchSummary(snap); writeTablesSnapshot(snap); return ok(r) },
      async checkIn(_token: string, reservationId: number) { const snap=readTablesSnapshot(); const r:any=snap.reservations.find((x:any)=>x.id===reservationId); if(!r) return fail('Reservation not found.'); r.checkedInAt=new Date().toISOString(); writeTablesSnapshot(snap); return ok(r) },
      async seat(_token: string, reservationId: number) { const snap=readTablesSnapshot(); const r:any=snap.reservations.find((x:any)=>x.id===reservationId); if(!r) return fail('Reservation not found.'); r.status='seated'; const t:any=snap.tables.find((x:any)=>x.id===r.tableId); if(t){t.status='occupied'; t.activeReservationId=null; t.occupancyStartedAt=new Date().toISOString(); t.guests=r.guests;} touchSummary(snap); writeTablesSnapshot(snap); return ok(r) },
      async complete(_token: string, reservationId: number) { const snap=readTablesSnapshot(); const r:any=snap.reservations.find((x:any)=>x.id===reservationId); if(!r) return fail('Reservation not found.'); r.status='completed'; touchSummary(snap); writeTablesSnapshot(snap); return ok(r) },
      async cancel(_token: string, reservationId: number) { const snap=readTablesSnapshot(); const r:any=snap.reservations.find((x:any)=>x.id===reservationId); if(!r) return fail('Reservation not found.'); r.status='cancelled'; const t:any=snap.tables.find((x:any)=>x.id===r.tableId); if(t && t.activeReservationId===r.id){ t.activeReservationId=null; if(t.status==='reserved') t.status='available'; } touchSummary(snap); writeTablesSnapshot(snap); return ok(r) },
    },
    orders: {
      async open(_token: string, input: any) { const snap=readTablesSnapshot(); const id=nextId(snap.orders); const table:any=snap.tables.find((t:any)=>t.id===input.tableId); const order:any={id, orderNo:'DEMO-' + String(id).padStart(6,'0'), tableId:input.tableId??null, tableName:table?.number??null, customerId:input.customerId??null, customerName:null, reservationId:input.reservationId??null, orderType:'dine_in', status:'new', paymentStatus:'unpaid', paymentMethod:null, cashierUserId:1, cashierName:'Demo', discountAmount:0, serviceCharge:0, taxAmount:0, note:input.note??null, isSplit:false, mergedIntoOrderId:null, createdAt:new Date().toISOString(), billPrintedAt:null, completedAt:null, lines:[], payments:[]}; snap.orders.unshift(order); if(table){ table.status='occupied'; table.occupancyStartedAt=table.occupancyStartedAt||new Date().toISOString(); table.lastOrderAt=new Date().toISOString(); if(input.guests) table.guests=input.guests; } touchSummary(snap); writeTablesSnapshot(snap); return ok(order) },
      async advance(_token: string, orderId: number, status: any) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); o.status=status; if(status==='completed'){ o.completedAt=new Date().toISOString(); const t:any=snap.tables.find((x:any)=>x.id===o.tableId); if(t){ t.status='cleaning'; t.guests=0; t.occupancyStartedAt=null; } } touchSummary(snap); writeTablesSnapshot(snap); return ok(o) },
      async reopen(_token: string, orderId: number) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); o.status='new'; o.completedAt=null; const total=(o.lines||[]).reduce((s:number,l:any)=>s+(Number(l.unitPrice)||0)*(Number(l.quantity)||0),0)+(Number(o.serviceCharge)||0)+(Number(o.taxAmount)||0)-(Number(o.discountAmount)||0); const paid=(o.payments||[]).reduce((s:number,p:any)=>s+(Number(p.amount)||0),0); o.paymentStatus=paid<=0?'unpaid':(total>0&&paid>=total?'paid':'partial'); touchSummary(snap); writeTablesSnapshot(snap); return ok(o) },
      async applyCharges(_token: string, orderId: number) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); const subtotal=(o.lines||[]).filter((l:any)=>l.kitchenStatus!=='cancelled').reduce((s:number,l:any)=>s+Math.round((Number(l.unitPrice)||0)*100)*(Number(l.quantity)||0),0); o.serviceCharge=Math.round(subtotal*0.1)/100; o.taxAmount=Math.round(subtotal*0.08)/100; writeTablesSnapshot(snap); return ok(o) },
      async addLine(_token: string, orderId: number, line: any) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); const resolved=mockResolveOrderLine(line); if(resolved.error) return fail(resolved.error); const allLines=snap.orders.flatMap((x:any)=>x.lines||[]); const id=nextId(allLines.length?allLines:[{id:1000}]); o.lines.push({id, orderId, name:resolved.name, unitPrice:resolved.unitPrice, quantity:resolved.quantity, modifier:resolved.modifier, imageRef:null, sortOrder:o.lines.length, kitchenStatus:'new', station:resolved.station, productId:resolved.productId}); writeTablesSnapshot(snap); return ok(o) },
      async updateLine(_token: string, _orderId: number, lineId: number, patch: any) { const snap=readTablesSnapshot(); for(const o of snap.orders as any[]){ const l=(o.lines||[]).find((x:any)=>x.id===lineId); if(l){ if(patch.quantity!=null) l.quantity=patch.quantity; if(patch.unitPrice!=null) l.unitPrice=patch.unitPrice; if(patch.name!=null) l.name=patch.name; writeTablesSnapshot(snap); return ok(o); } } return fail('Line not found.') },
      async removeLine(_token: string, _orderId: number, lineId: number) { const snap=readTablesSnapshot(); for(const o of snap.orders as any[]){ const idx=(o.lines||[]).findIndex((x:any)=>x.id===lineId); if(idx>=0){ if(o.lines.length<=1) return fail('An order must keep at least one item.'); o.lines.splice(idx,1); writeTablesSnapshot(snap); return ok(o); } } return fail('Line not found.') },
      async sendToKitchen(_token: string, orderId: number) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); const unsent=(o.lines||[]).filter((l:any)=>!l.kitchenStatus||l.kitchenStatus==='new'); if(unsent.length===0) return fail('There are no new items to send.'); for(const l of unsent){ l.kitchenStatus='sent'; l.sentAt=new Date().toISOString() } writeTablesSnapshot(snap); return ok(o) },
      async setLineStatus(_token: string, orderId: number, lineId: number, status: 'preparing'|'ready'|'served') { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); const l:any=o?.lines.find((x:any)=>x.id===lineId); if(!l) return fail('Line not found.'); l.kitchenStatus=status; if(status==='ready') l.readyAt=new Date().toISOString(); if(status==='served') l.servedAt=new Date().toISOString(); writeTablesSnapshot(snap); return ok(o) },
      async cancelLine(_token: string, orderId: number, lineId: number, reason: string) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); const l:any=o?.lines.find((x:any)=>x.id===lineId); if(!l) return fail('Line not found.'); l.kitchenStatus='cancelled'; l.cancelReason=reason; writeTablesSnapshot(snap); return ok(o) },
      async setNote(_token: string, orderId: number, note: string | null) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); o.note=note; writeTablesSnapshot(snap); return ok(o) },
      async settle(_token: string, orderId: number) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); if(o.paymentStatus!=='paid') return fail('Record full payment for this order before settling it.'); o.status='completed'; o.completedAt=new Date().toISOString(); const t:any=snap.tables.find((x:any)=>x.id===o.tableId); if(t){ t.status='cleaning'; t.guests=0; t.occupancyStartedAt=null; } touchSummary(snap); writeTablesSnapshot(snap); return ok(o) },
      async recordPayment(_token: string, orderId: number, payment: any) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); if(['cancelled','merged','refunded'].includes(o.status)) return fail('Payments cannot be recorded on this order.'); const total=(o.lines||[]).reduce((s:number,l:any)=>s+(Number(l.unitPrice)||0)*(Number(l.quantity)||0),0)+(Number(o.serviceCharge)||0)+(Number(o.taxAmount)||0)-(Number(o.discountAmount)||0); const already=(o.payments||[]).reduce((s:number,p:any)=>s+(Number(p.amount)||0),0); const remaining=total-already; if(total<=0) return fail('This order has no chargeable total.'); if(remaining<=0) return fail('This order is already paid in full.'); const entries:any[]=Array.isArray(payment?.payments)?payment.payments:[{paymentMethod:payment?.paymentMethod,amount:payment?.amount,paymentReference:payment?.paymentReference}]; let sum=0; const normalized=entries.map((e:any)=>{ const amount=e.amount===undefined||e.amount===''||e.amount===null?remaining:Math.round(Number(e.amount)*100); const method=String(e.paymentMethod??''); if(!['cash','card','lanka-qr'].includes(method)) throw new Error('Unsupported payment method.'); if(!Number.isFinite(amount)||amount<=0) throw new Error('Payment amount must be greater than zero.'); sum+=amount; return {paymentMethod:method,amountCents:amount,paymentReference:typeof e.paymentReference==='string'&&e.paymentReference.trim()?e.paymentReference.trim():null}; }); if(entries.length===1&&(payment?.amount===undefined||payment?.amount===null||payment?.amount==='')) normalized[0].amountCents=remaining; sum=normalized.reduce((s:number,e:any)=>s+e.amountCents,0); if(sum>remaining) return fail(`Payment cannot exceed the remaining balance of ${(remaining/100).toFixed(2)}.`); o.payments=o.payments||[]; for(const e of normalized){ o.payments.push({id:Date.now()+o.payments.length,paymentMethod:e.paymentMethod,amount:e.amountCents/100,paymentReference:e.paymentReference,shiftId:null,cashierUserId:1,cashierName:'Demo',createdAt:new Date().toISOString()}); } const paid=(o.payments||[]).reduce((s:number,p:any)=>s+Math.round((Number(p.amount)||0)*100),0); o.paymentStatus=paid>=total?'paid':'partial'; const methods=[...new Set((o.payments||[]).map((p:any)=>p.paymentMethod))]; o.paymentMethod=methods.length===1?methods[0]:'split'; touchSummary(snap); writeTablesSnapshot(snap); return ok(o) },
      async requestBill(_token: string, orderId: number) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); o.billRequestedAt=o.billRequestedAt||new Date().toISOString(); writeTablesSnapshot(snap); return ok(o) },
      async sendToKds() { return ok({ sent: true, ticketId: 1, orderNumber: 'DEMO' }) },
      async sendFromPos(_token: string, input: any) { const snap=readTablesSnapshot(); const id=nextId(snap.orders); const payload=(typeof input==='object'&&input!==null?input:{}) as any; const rawLines=Array.isArray(payload.lines)?payload.lines:[]; if(rawLines.length===0) return fail('Add items before sending to the kitchen.'); const resolvedLines: MockResolvedLine[]=[]; for(const raw of rawLines){ const r=mockResolveOrderLine(raw); if(r.error) return fail(r.error); resolvedLines.push(r) } const order:any={id, orderNo:'KIT-'+String(id).padStart(6,'0'), tableId:null, tableName:null, customerId:null, customerName:null, reservationId:null, orderType:payload.orderType??'takeaway', status:'new', paymentStatus:'unpaid', paymentMethod:null, cashierUserId:1, cashierName:'Demo', discountAmount:0, serviceCharge:0, taxAmount:0, note:payload.note??null, isSplit:false, isKitchenTicket:true, mergedIntoOrderId:null, createdAt:new Date().toISOString(), billPrintedAt:null, completedAt:null, lines:resolvedLines.map((l, i)=>({ id:id*1000+i, orderId:id, name:l.name, unitPrice:l.unitPrice, quantity:l.quantity, modifier:l.modifier, imageRef:null, sortOrder:i, kitchenStatus:'sent', sentAt:new Date().toISOString(), station:l.station, productId:l.productId})), payments:[]}; snap.orders.unshift(order); touchSummary(snap); writeTablesSnapshot(snap); return ok(order) },
    },
    async transfer(_token: string, sourceTableId: number, destinationTableId: number) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.tableId===sourceTableId && !['completed','cancelled'].includes(x.status)); if(!o) return fail('No active order.'); const from:any=snap.tables.find((t:any)=>t.id===sourceTableId); const to:any=snap.tables.find((t:any)=>t.id===destinationTableId); if(!to) return fail('Table not found.'); o.tableId=destinationTableId; o.tableName=to.number; if(from){from.status='available'; from.guests=0; from.occupancyStartedAt=null;} to.status='occupied'; to.occupancyStartedAt=to.occupancyStartedAt||new Date().toISOString(); touchSummary(snap); writeTablesSnapshot(snap); return ok(o) },
    async merge(_token: string, primaryTableId: number, _tableIds: number[]) { const snap=readTablesSnapshot(); const order:any=snap.orders.find((o:any)=>o.tableId===primaryTableId && !['completed','cancelled'].includes(o.status)); if(!order) return fail('No active order to merge.'); return ok(order) },
    async splitBill() { return fail('Split is not supported in browser demo mode.') },
    async printBill(_token: string, orderId: number) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); o.billPrintedAt=new Date().toISOString(); writeTablesSnapshot(snap); return ok(o) },
    async unmerge() { return fail('Unmerge is not supported in browser demo mode.') },
  },

  inventory: {
    async list() {
      return ok(readInventory())
    },
    async preview() {
      return ok(readInventory())
    },
    async create(_token: string, input: unknown) {
      const v = (input ?? {}) as Record<string, unknown>
      const sku = String(v.sku ?? '').trim()
      const name = String(v.name ?? '').trim()
      if (!sku) return fail('SKU is required.')
      if (!name) return fail('Name is required.')
      const items = readInventory()
      if (items.some((i) => i.sku.toLowerCase() === sku.toLowerCase())) {
        return fail(`SKU "${sku}" is already in use.`)
      }
      const now = new Date().toISOString()
      const stockTracked = v.stockTracked !== false
      const item: StoredInventoryItem = {
        id: Math.max(0, ...items.map((i) => i.id)) + 1,
        sku,
        name,
        category: String(v.category ?? '').trim(),
        unit: String(v.unit ?? 'pcs').trim() || 'pcs',
        stockTracked,
        stockQty: stockTracked ? Math.max(0, Number(v.stockQty ?? 0) || 0) : 0,
        reorderLevel: stockTracked ? Math.max(0, Number(v.reorderLevel ?? 0) || 0) : 0,
        createdAt: now,
        updatedAt: now,
      }
      writeInventory([...items, item])
      return ok(item)
    },
    async update(_token: string, id: unknown, input: unknown) {
      const itemId = Number(id)
      const items = readInventory()
      const idx = items.findIndex((i) => i.id === itemId)
      if (idx < 0) return fail('Stock item not found.')
      const v = (input ?? {}) as Record<string, unknown>
      const sku = String(v.sku ?? '').trim()
      const name = String(v.name ?? '').trim()
      if (!sku) return fail('SKU is required.')
      if (!name) return fail('Name is required.')
      if (items.some((i) => i.id !== itemId && i.sku.toLowerCase() === sku.toLowerCase())) {
        return fail(`SKU "${sku}" is already in use.`)
      }
      const stockTracked = v.stockTracked !== false
      const updated: StoredInventoryItem = {
        ...items[idx],
        sku,
        name,
        category: String(v.category ?? '').trim(),
        unit: String(v.unit ?? 'pcs').trim() || 'pcs',
        stockTracked,
        stockQty: stockTracked ? Math.max(0, Number(v.stockQty ?? 0) || 0) : 0,
        reorderLevel: stockTracked ? Math.max(0, Number(v.reorderLevel ?? 0) || 0) : 0,
        updatedAt: new Date().toISOString(),
      }
      const next = [...items]
      next[idx] = updated
      writeInventory(next)
      return ok(updated)
    },
    async remove(_token: string, id: unknown) {
      const itemId = Number(id)
      const items = readInventory()
      if (!items.some((i) => i.id === itemId)) return fail('Stock item not found.')
      writeInventory(items.filter((i) => i.id !== itemId))
      return ok({ deleted: true, id: itemId })
    },
    async adjust(_token: string, id: unknown, input: unknown) {
      const itemId = Number(id)
      const items = readInventory()
      const idx = items.findIndex((i) => i.id === itemId)
      if (idx < 0) return fail('Stock item not found.')
      const v = (input ?? {}) as Record<string, unknown>
      const reason = String(v.reason ?? '').trim()
      if (!reason) return fail('Reason is required.')
      const quantity = Number(v.quantity)
      if (!Number.isFinite(quantity) || quantity < 0) return fail('Quantity must be a non-negative number.')
      const movementType = String(v.movementType ?? 'MANUAL_ADJUSTMENT')
      const before = items[idx]
      const delta = Math.round((quantity - before.stockQty) * 1000) / 1000
      if (delta === 0) return ok(before)
      const updated = { ...before, stockQty: quantity, updatedAt: new Date().toISOString() }
      const next = [...items]
      next[idx] = updated
      writeInventory(next)
      const movements = readMovements()
      movements.unshift({
        id: Math.max(0, ...movements.map((m) => m.id)) + 1,
        inventoryItemId: itemId,
        inventoryItemName: before.name,
        inventoryItemUnit: before.unit,
        branchId: null,
        movementType: movementType as InventoryMovementRecord['movementType'],
        quantity: delta,
        balanceAfter: quantity,
        sourceType: 'manual_adjustment',
        sourceId: `inventory_item:${itemId}`,
        sourceLineId: null,
        reversesMovementId: null,
        userId: null,
        reason,
        createdAt: new Date().toISOString(),
      })
      writeJson(INVENTORY_MOVEMENTS_KEY, movements)
      return ok(updated)
    },
    async movements(_token: string, itemId?: number) {
      const rows = readMovements()
      return ok(itemId === undefined ? rows : rows.filter((m) => m.inventoryItemId === itemId))
    },
    async restore(_token: string, input: unknown) {
      const v = (input ?? {}) as Record<string, unknown>
      const reason = String(v.reason ?? '').trim()
      if (!reason) return fail('Reason is required.')
      const movementId = Number(v.movementId)
      const movements = readMovements()
      const deduction = movements.find((m) => m.id === movementId && m.movementType === 'SALE_DEDUCTION')
      if (!deduction) return fail('No original sale stock deduction was found to restore.')
      if (movements.some((m) => m.reversesMovementId === deduction.id)) {
        return fail('This deduction has already been restored.')
      }
      const items = readInventory()
      const idx = items.findIndex((i) => i.id === deduction.inventoryItemId)
      if (idx < 0) return fail('Stock item not found.')
      const balance = Math.round((items[idx].stockQty - deduction.quantity) * 1000) / 1000
      items[idx] = { ...items[idx], stockQty: balance, updatedAt: new Date().toISOString() }
      writeInventory(items)
      movements.unshift({
        id: Math.max(0, ...movements.map((m) => m.id)) + 1,
        inventoryItemId: deduction.inventoryItemId,
        inventoryItemName: deduction.inventoryItemName,
        inventoryItemUnit: deduction.inventoryItemUnit,
        branchId: deduction.branchId,
        movementType: 'STOCK_RESTORATION',
        quantity: -deduction.quantity,
        balanceAfter: balance,
        sourceType: deduction.sourceType,
        sourceId: deduction.sourceId,
        sourceLineId: deduction.sourceLineId,
        reversesMovementId: deduction.id,
        userId: deduction.userId,
        reason: `Manual restoration: ${reason}`,
        createdAt: new Date().toISOString(),
      })
      writeJson(INVENTORY_MOVEMENTS_KEY, movements)
      return ok({ restored: 1, itemId: deduction.inventoryItemId })
    },
    async conversions(_token: string, itemId: number) {
      return ok(readConversions().filter((c) => c.inventoryItemId === itemId))
    },
    async setConversion(_token: string, input: unknown) {
      const v = (input ?? {}) as Record<string, unknown>
      const conversions = readConversions()
      const record: InventoryUnitConversionRecord = {
        id: Math.max(0, ...conversions.map((c) => c.id)) + 1,
        inventoryItemId: Number(v.inventoryItemId),
        unit: String(v.unit ?? '').trim(),
        factorNum: Number(v.factorNum),
        factorDen: Number(v.factorDen),
      }
      const filtered = conversions.filter(
        (c) => !(c.inventoryItemId === record.inventoryItemId && c.unit.toLowerCase() === record.unit.toLowerCase()),
      )
      writeJson(INVENTORY_CONVERSIONS_KEY, [...filtered, record])
      return ok(record)
    },
    async removeConversion(_token: string, itemId: number, unit: string) {
      const conversions = readConversions()
      const next = conversions.filter(
        (c) => !(c.inventoryItemId === itemId && c.unit.toLowerCase() === unit.toLowerCase()),
      )
      writeJson(INVENTORY_CONVERSIONS_KEY, next)
      return ok({ deleted: next.length !== conversions.length })
    },
  },

  staff: {
    async list() {
      return ok(readStaffStore().map(toStaffRecord))
    },
    async preview() {
      return ok(readStaffStore().map(toStaffRecord))
    },
    async create(_token: string, input: unknown) {
      const v = (input ?? {}) as Record<string, unknown>
      const name = String(v.name ?? '').trim()
      if (!name) return fail('Name is required.')
      const staff = readStaffStore()
      if (v.email !== null && v.email !== undefined && v.email !== '') {
        if (typeof v.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) {
          return fail('Email must be a valid email address.')
        }
      }
      const email = typeof v.email === 'string' && v.email.trim() !== '' ? v.email.trim() : null
      if (email !== null && staff.some((s) => s.email !== null && s.email.toLowerCase() === email.toLowerCase())) {
        return fail(`Email "${email}" is already in use.`)
      }
      let positionId: number | null = null
      if (v.positionId !== null && v.positionId !== undefined && v.positionId !== '') {
        if (typeof v.positionId !== 'number') return fail('Position id must be a whole number.')
        if (!readPositionStore().some((p) => p.id === v.positionId)) {
          return fail('Position not found.')
        }
        positionId = v.positionId
      }
      const branch = String(v.branch ?? '').trim()
      if (branch !== '' && branch !== 'Main Branch') return fail(`Unknown branch "${branch}".`)
      const branchIdRaw = v.branchId
      const branchId = branchIdRaw !== null && branchIdRaw !== undefined && branchIdRaw !== '' ? Number(branchIdRaw) : null
      const now = new Date().toISOString()
      const item: StoredStaff = {
        id: nextId(staff),
        name,
        email,
        phone: String(v.phone ?? '').trim(),
        positionId,
        branch,
        branchId,
        active: v.active !== false,
        createdAt: now,
        updatedAt: now,
      }
      writeStaffStore([...staff, item])
      return ok(toStaffRecord(item))
    },
    async update(_token: string, id: unknown, input: unknown) {
      const itemId = Number(id)
      const staff = readStaffStore()
      const idx = staff.findIndex((s) => s.id === itemId)
      if (idx < 0) return fail('Staff member not found.')
      const v = (input ?? {}) as Record<string, unknown>
      const name = String(v.name ?? '').trim()
      if (!name) return fail('Name is required.')
      if (v.email !== null && v.email !== undefined && v.email !== '') {
        if (typeof v.email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) {
          return fail('Email must be a valid email address.')
        }
      }
      const email = typeof v.email === 'string' && v.email.trim() !== '' ? v.email.trim() : null
      if (email !== null && staff.some((s) => s.id !== itemId && s.email !== null && s.email.toLowerCase() === email.toLowerCase())) {
        return fail(`Email "${email}" is already in use.`)
      }
      let positionId: number | null = null
      if (v.positionId !== null && v.positionId !== undefined && v.positionId !== '') {
        if (typeof v.positionId !== 'number') return fail('Position id must be a whole number.')
        if (!readPositionStore().some((p) => p.id === v.positionId)) {
          return fail('Position not found.')
        }
        positionId = v.positionId
      }
      const branch = String(v.branch ?? '').trim()
      if (branch !== '' && branch !== 'Main Branch') return fail(`Unknown branch "${branch}".`)
      const updated: StoredStaff = {
        ...staff[idx],
        name,
        email,
        phone: String(v.phone ?? '').trim(),
        positionId,
        branch,
        active: v.active !== false,
        updatedAt: new Date().toISOString(),
      }
      const next = [...staff]
      next[idx] = updated
      writeStaffStore(next)
      return ok(toStaffRecord(updated))
    },
    async remove(_token: string, id: unknown) {
      const itemId = Number(id)
      const staff = readStaffStore()
      if (!staff.some((s) => s.id === itemId)) return fail('Staff member not found.')
      writeStaffStore(staff.filter((s) => s.id !== itemId))
      // Availability shifts belong to the staff member; remove them too.
      writeAvailabilityStore(readAvailabilityStore().filter((a) => a.staffId !== itemId))
      return ok({ deleted: true, id: itemId })
    },
    positions: {
      async list() {
        return ok(readPositionStore().map(toPositionRecord))
      },
      async preview() {
        return ok(readPositionStore().map(toPositionRecord))
      },
      async create(_token: string, input: unknown) {
        const v = (input ?? {}) as Record<string, unknown>
        const name = String(v.name ?? '').trim()
        if (!name) return fail('Name is required.')
        const positions = readPositionStore()
        if (positions.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
          return fail(`Position "${name}" is already in use.`)
        }
        const now = new Date().toISOString()
        const item: StoredPosition = {
          id: nextId(positions),
          name,
          description: String(v.description ?? '').trim(),
          sortOrder: typeof v.sortOrder === 'number' ? v.sortOrder : 0,
          createdAt: now,
          updatedAt: now,
        }
        writePositionStore([...positions, item])
        return ok(toPositionRecord(item))
      },
      async update(_token: string, id: unknown, input: unknown) {
        const itemId = Number(id)
        const positions = readPositionStore()
        const idx = positions.findIndex((p) => p.id === itemId)
        if (idx < 0) return fail('Position not found.')
        const v = (input ?? {}) as Record<string, unknown>
        const name = String(v.name ?? '').trim()
        if (!name) return fail('Name is required.')
        if (positions.some((p) => p.id !== itemId && p.name.toLowerCase() === name.toLowerCase())) {
          return fail(`Position "${name}" is already in use.`)
        }
        const updated: StoredPosition = {
          ...positions[idx],
          name,
          description: String(v.description ?? '').trim(),
          sortOrder: typeof v.sortOrder === 'number' ? v.sortOrder : 0,
          updatedAt: new Date().toISOString(),
        }
        const next = [...positions]
        next[idx] = updated
        writePositionStore(next)
        return ok(toPositionRecord(updated))
      },
      async remove(_token: string, id: unknown) {
        const itemId = Number(id)
        const positions = readPositionStore()
        if (!positions.some((p) => p.id === itemId)) return fail('Position not found.')
        // Staff keep their row; the position link is cleared first.
        const staff = readStaffStore().map((s) => (s.positionId === itemId ? { ...s, positionId: null } : s))
        writeStaffStore(staff)
        writePositionStore(positions.filter((p) => p.id !== itemId))
        return ok({ deleted: true, id: itemId })
      },
    },
    branches: async () => {
      // Browser mock: return the three standard branches as stored data.
      return ok([
        { id: 1, uid: 'branch-main', name: 'Main Branch', code: 'BR1', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
        { id: 2, uid: 'branch-colombo-fort', name: 'Colombo Fort Branch', code: 'BR2', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
        { id: 3, uid: 'branch-kandy', name: 'Kandy Branch', code: 'BR3', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      ])
    },
    ensureBranches: async () => {
      return ok([
        { id: 1, uid: 'branch-main', name: 'Main Branch', code: 'BR1', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
        { id: 2, uid: 'branch-colombo-fort', name: 'Colombo Fort Branch', code: 'BR2', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
        { id: 3, uid: 'branch-kandy', name: 'Kandy Branch', code: 'BR3', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
      ])
    },
    availability: {
      async list() {
        return ok(readAvailabilityStore().map((a) => toAvailabilityRecord(a, staffNameFor(a.staffId))))
      },
      async preview() {
        return ok(readAvailabilityStore().map((a) => toAvailabilityRecord(a, staffNameFor(a.staffId))))
      },
      async create(_token: string, input: unknown) {
        const v = (input ?? {}) as Record<string, unknown>
        const staffId = Number(v.staffId)
        const dayOfWeek = Number(v.dayOfWeek)
        const startTime = String(v.startTime ?? '').trim()
        const endTime = String(v.endTime ?? '').trim()
        if (!Number.isInteger(staffId) || staffId <= 0) return fail('A valid staff id is required.')
        if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
          return fail('Day of week must be 0 (Monday) to 6 (Sunday).')
        }
        if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime) || startTime >= endTime) {
          return fail('Start time must be before end time (HH:MM).')
        }
        const staff = readStaffStore()
        if (!staff.some((s) => s.id === staffId)) return fail('Staff member not found.')
        const avail = readAvailabilityStore()
        if (avail.some((a) => a.staffId === staffId && a.dayOfWeek === dayOfWeek)) {
          return fail('This staff member already has a shift for that day.')
        }
        const now = new Date().toISOString()
        const item: StoredAvailability = {
          id: nextId(avail),
          staffId,
          dayOfWeek,
          startTime,
          endTime,
          createdAt: now,
          updatedAt: now,
        }
        writeAvailabilityStore([...avail, item])
        return ok(toAvailabilityRecord(item, staffNameFor(item.staffId)))
      },
      async update(_token: string, id: unknown, input: unknown) {
        const itemId = Number(id)
        const avail = readAvailabilityStore()
        const idx = avail.findIndex((a) => a.id === itemId)
        if (idx < 0) return fail('Availability entry not found.')
        const v = (input ?? {}) as Record<string, unknown>
        const staffId = Number(v.staffId)
        const dayOfWeek = Number(v.dayOfWeek)
        const startTime = String(v.startTime ?? '').trim()
        const endTime = String(v.endTime ?? '').trim()
        if (!Number.isInteger(staffId) || staffId <= 0) return fail('A valid staff id is required.')
        if (!Number.isInteger(dayOfWeek) || dayOfWeek < 0 || dayOfWeek > 6) {
          return fail('Day of week must be 0 (Monday) to 6 (Sunday).')
        }
        if (!/^\d{2}:\d{2}$/.test(startTime) || !/^\d{2}:\d{2}$/.test(endTime) || startTime >= endTime) {
          return fail('Start time must be before end time (HH:MM).')
        }
        if (avail.some((a) => a.id !== itemId && a.staffId === staffId && a.dayOfWeek === dayOfWeek)) {
          return fail('This staff member already has a shift for that day.')
        }
        const updated: StoredAvailability = {
          ...avail[idx],
          staffId,
          dayOfWeek,
          startTime,
          endTime,
          updatedAt: new Date().toISOString(),
        }
        const next = [...avail]
        next[idx] = updated
        writeAvailabilityStore(next)
        return ok(toAvailabilityRecord(updated, staffNameFor(updated.staffId)))
      },
      async remove(_token: string, id: unknown) {
        const itemId = Number(id)
        const avail = readAvailabilityStore()
        if (!avail.some((a) => a.id === itemId)) return fail('Availability entry not found.')
        writeAvailabilityStore(avail.filter((a) => a.id !== itemId))
        return ok({ deleted: true, id: itemId })
      },
    },
  },

  customers: {
    async list(_token: string) {
      return ok(readCustomers())
    },
    async create(_token: string, input: { name: string; phone: string | null; email: string | null; notes: string | null }) {
      const items = readCustomers()
      const customer: StoredCustomer = {
        id: nextId(items),
        name: input.name.trim(),
        phone: input.phone ?? null,
        email: input.email ?? null,
        notes: input.notes ?? null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        orderCount: 0,
        lastOrderAt: null,
      }
      writeCustomers([...items, customer])
      return ok({ id: customer.id, name: customer.name, phone: customer.phone, email: customer.email, notes: customer.notes, orderCount: 0, lastOrderAt: null })
    },
    async get(_token: string, id: number) {
      const items = readCustomers()
      const customer = items.find((c) => c.id === id)
      if (!customer) return fail('Customer not found.')
      return ok({ id: customer.id, name: customer.name, phone: customer.phone, email: customer.email, notes: customer.notes, orderCount: customer.orderCount, lastOrderAt: customer.lastOrderAt })
    },
    async update(_token: string, id: number, input: Partial<{ name: string; phone: string | null; email: string | null; notes: string | null }>) {
      const items = readCustomers()
      const idx = items.findIndex((c) => c.id === id)
      if (idx === -1) return fail('Customer not found.')
      const updated: StoredCustomer = { ...items[idx], ...input, updatedAt: new Date().toISOString() }
      const next = [...items]
      next[idx] = updated
      writeCustomers(next)
      return ok({ id: updated.id, name: updated.name, phone: updated.phone, email: updated.email, notes: updated.notes, orderCount: updated.orderCount, lastOrderAt: updated.lastOrderAt })
    },
    async remove(_token: string, id: number) {
      const items = readCustomers()
      if (!items.some((c) => c.id === id)) return fail('Customer not found.')
      writeCustomers(items.filter((c) => c.id !== id))
      return ok({ deleted: true })
    },
  },

  printer: {
    async printReceipt(input: { paperWidth: '58' | '80'; heightMm: number }) {
      return ok({ printed: false, reason: 'Printing is not available in browser demo mode.', paperWidth: input.paperWidth, heightMm: input.heightMm })
    },
  },
  pos: {
    async createSale(token: string, input: unknown) {
      return mockRun(() => createMockPosSale(resolveActor(token), input))
    },
    async listSales(token: string, limit?: number) {
      return mockRun(() => listMockPosSales(resolveActor(token), limit))
    },
    async getSale(token: string, id: number) {
      return mockRun(() => getMockPosSale(resolveActor(token), id))
    },
  },

  refunds: {
    async create(token: string, input) {
      return mockRun(() => createMockRefund(resolveActor(token), input))
    },
    async list(token: string, filter) {
      return mockRun(() => listMockRefunds(resolveActor(token), filter))
    },
  },

  menu: {
    async categories() {
      return ok(readMenuState().categories)
    },
    async products() {
      return ok(readMenuState().products)
    },
    async createCategory(_token: string, input: unknown) {
      const v = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
      const state = readMenuState()
      const now = new Date().toISOString()
      const key = String(v.key ?? '').trim().toLowerCase()
      if (!key || !String(v.name ?? '').trim()) return fail('Category key and name are required.')
      if (state.categories.some((c) => c.key === key)) return fail('Category key is already in use.')
      const category: MenuCategory = {
        id: Math.max(0, ...state.categories.map((c) => c.id)) + 1,
        uid: `mock-cat-${Date.now()}`,
        key,
        name: String(v.name).trim(),
        description: typeof v.description === 'string' ? v.description.trim() : null,
        sortOrder: typeof v.sortOrder === 'number' ? v.sortOrder : 0,
        isArchived: false,
        origin: 'local',
        createdAt: now,
        updatedAt: now,
      }
      state.categories.push(category)
      writeMenuState(state)
      return ok(category)
    },
    async updateCategory(_token: string, id: number, input: unknown) {
      const v = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
      const state = readMenuState()
      const category = state.categories.find((c) => c.id === id)
      if (!category) return fail('Menu category not found.')
      if (category.origin !== 'local') return fail('Head office menu categories can only be changed by head office.')
      if (typeof v.name === 'string' && v.name.trim()) category.name = v.name.trim()
      if (typeof v.description === 'string') category.description = v.description.trim()
      if (typeof v.sortOrder === 'number') category.sortOrder = v.sortOrder
      category.updatedAt = new Date().toISOString()
      writeMenuState(state)
      return ok(category)
    },
    async archiveCategory(_token: string, id: number, archived: boolean) {
      const state = readMenuState()
      const category = state.categories.find((c) => c.id === id)
      if (!category) return fail('Menu category not found.')
      if (category.origin !== 'local') return fail('Head office menu categories can only be changed by head office.')
      category.isArchived = archived
      category.updatedAt = new Date().toISOString()
      writeMenuState(state)
      return ok(category)
    },
    async createProduct(_token: string, input: unknown) {
      const v = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
      const state = readMenuState()
      const now = new Date().toISOString()
      const name = String(v.name ?? '').trim()
      const price = Number(v.price)
      if (!name || !Number.isFinite(price) || price <= 0) return fail('Name and a valid price are required.')
      const categoryKey = String(v.categoryKey ?? v.category ?? 'hot-dishes')
      const category = state.categories.find((c) => c.key === categoryKey) ?? state.categories[0]
      const autoCode = v.autoCode === true
      const typedCode = String(v.code ?? '').trim()
      const code =
        autoCode || !typedCode
          ? mockNextCode(category?.key ?? categoryKey, state.products.map((p) => p.sku))
          : typedCode
      if (state.products.some((p) => p.sku === code)) return fail(`Item code "${code}" is already in use.`)
      const imageInput = typeof v.image === 'string' ? v.image.trim() : ''
      const savedImage = imageInput && imageInput.length < 1_500_000
        ? (() => { try { localStorage.setItem(`mock_menu_image_${Date.now()}`, imageInput); return `mock-image:${Date.now()}` } catch { return '' } })()
        : ''
      const product: MenuProduct = {
        id: Math.max(0, ...state.products.map((p) => p.id)) + 1,
        uid: `mock-prod-${Date.now()}`,
        sku: code,
        code,
        name,
        description: String(v.description ?? '').trim(),
        categoryId: category?.id ?? 1,
        categoryKey: category?.key ?? categoryKey,
        categoryLabel: category?.name ?? categoryKey,
        price,
        basePrice: price,
        effectivePrice: price,
        priceOverride: null,
        costPrice: Number(v.costPrice) || 0,
        image: savedImage ? imageInput : imageInput.startsWith('http') || imageInput.startsWith('/') ? imageInput : '',
        imageRef: savedImage || null,
        badge: typeof v.badge === 'string' && v.badge.trim() ? v.badge.trim() : null,
        tags: Array.isArray(v.tags) ? v.tags.filter((t): t is string => typeof t === 'string') : [],
        modifiers: Array.isArray(v.modifiers) ? v.modifiers.filter((t): t is string => typeof t === 'string') : [],
        station: typeof v.station === 'string' && v.station.trim() ? v.station.trim() : 'kitchen',
        taxGroup: typeof v.taxGroup === 'string' && v.taxGroup.trim() ? v.taxGroup.trim() : 'standard',
        recipe: normalizeMockRecipe(v.recipe),
        variants: normalizeMockVariants(v.variants),
        optionGroups: normalizeMockOptionGroups(v.optionGroups),
        isAvailable: v.isAvailable !== false,
        isSoldOut: false,
        stockTracked: false,
        stockQty: 0,
        isArchived: false,
        origin: 'local',
        sortOrder: typeof v.sortOrder === 'number' ? v.sortOrder : 0,
        createdAt: now,
        updatedAt: now,
      }
      state.products.push(product)
      writeMenuState(state)
      return ok(product)
    },
    async updateProduct(_token: string, id: number, input: unknown) {
      const v = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
      const state = readMenuState()
      const product = state.products.find((p) => p.id === id)
      if (!product) return fail('Menu item not found.')
      if (product.origin !== 'local') return fail('Head office menu items can only be edited by head office.')
      if (typeof v.name === 'string' && v.name.trim()) product.name = v.name.trim()
      if (typeof v.code === 'string' && v.code.trim()) product.sku = product.code = v.code.trim()
      if (typeof v.description === 'string') product.description = v.description.trim()
      if (typeof v.station === 'string' && v.station.trim()) product.station = v.station.trim()
      if (typeof v.taxGroup === 'string' && v.taxGroup.trim()) product.taxGroup = v.taxGroup.trim()
      if (v.recipe !== undefined) product.recipe = normalizeMockRecipe(v.recipe)
      if (v.variants !== undefined) product.variants = normalizeMockVariants(v.variants)
      if (v.optionGroups !== undefined) product.optionGroups = normalizeMockOptionGroups(v.optionGroups)
      if (Number.isFinite(Number(v.price)) && Number(v.price) > 0) product.price = product.basePrice = product.effectivePrice = Number(v.price)
      if (Number.isFinite(Number(v.costPrice))) product.costPrice = Number(v.costPrice)
      if (typeof v.categoryKey === 'string') {
        const category = state.categories.find((c) => c.key === v.categoryKey)
        if (category) {
          product.categoryId = category.id
          product.categoryKey = category.key
          product.categoryLabel = category.name
        }
      }
      product.updatedAt = new Date().toISOString()
      writeMenuState(state)
      return ok(product)
    },
    async archiveProduct(_token: string, id: number, archived: boolean) {
      const state = readMenuState()
      const product = state.products.find((p) => p.id === id)
      if (!product) return fail('Menu item not found.')
      if (product.origin !== 'local') return fail('Head office menu items can only be archived by head office.')
      product.isArchived = archived
      product.updatedAt = new Date().toISOString()
      writeMenuState(state)
      return ok(product)
    },
    async setSoldOut(_token: string, id: number, isSoldOut: boolean) {
      const state = readMenuState()
      const product = state.products.find((p) => p.id === id)
      if (!product) return fail('Menu item not found.')
      product.isSoldOut = isSoldOut
      product.updatedAt = new Date().toISOString()
      writeMenuState(state)
      return ok(product)
    },
    async setPriceOverride(_token: string, id: number, price: number | null) {
      const state = readMenuState()
      const product = state.products.find((p) => p.id === id)
      if (!product) return fail('Menu item not found.')
      product.priceOverride = price === null ? null : Number(price)
      product.effectivePrice = product.priceOverride ?? product.basePrice
      product.price = product.effectivePrice
      product.updatedAt = new Date().toISOString()
      writeMenuState(state)
      return ok(product)
    },
    async searchImages(_token: string, query: string) {
      const q = query.trim()
      if (q.length < 2) return fail('Enter at least 2 characters to search images.')
      const url = new URL('https://api.openverse.org/v1/images/')
      url.searchParams.set('q', q)
      url.searchParams.set('license', 'by,by-sa,cc0,pdm')
      url.searchParams.set('page_size', '16')
      url.searchParams.set('mature', 'false')
      try {
        const response = await fetch(url, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(15_000),
        })
        if (!response.ok) return fail('Image search is unavailable right now. Try again in a moment.')
        const payload = (await response.json()) as { results?: Array<Record<string, unknown>> }
        const allowedLicenses = new Set(['by', 'by-sa', 'cc0', 'pdm'])
        const seen = new Set<string>()
        const images: MenuImageSearchResult[] = []
        for (const entry of payload.results ?? []) {
          const id = typeof entry.id === 'string' ? entry.id : ''
          const imageUrl = typeof entry.url === 'string' ? entry.url : ''
          const thumbnailUrl = typeof entry.thumbnail === 'string' ? entry.thumbnail : ''
          const licenseKey = typeof entry.license === 'string' ? entry.license.toLowerCase() : ''
          if (!id || !imageUrl || !thumbnailUrl || seen.has(id)) continue
          if (!allowedLicenses.has(licenseKey)) continue
          if (!imageUrl.startsWith('https://') || !thumbnailUrl.startsWith('https://')) continue
          seen.add(id)
          images.push({
            id,
            title: typeof entry.title === 'string' && entry.title.trim() ? entry.title.trim() : 'Untitled image',
            thumbnailUrl,
            imageUrl,
            license: licenseKey.toUpperCase(),
            licenseVersion: typeof entry.license_version === 'string' ? entry.license_version : '',
            creator: typeof entry.creator === 'string' && entry.creator.trim() ? entry.creator.trim() : 'Unknown creator',
            landingUrl: typeof entry.foreign_landing_url === 'string' ? entry.foreign_landing_url : '',
            source: typeof entry.source === 'string' ? entry.source : 'Openverse',
          })
        }
        return ok(images)
      } catch {
        return fail('Image search needs an internet connection. Check the connection and try again.')
      }
    },
    async fetchImage(_token: string, imageUrl: string) {
      if (!imageUrl.trim().startsWith('https://')) return fail('Only secure https image addresses are allowed.')
      try {
        const parsed = new URL(imageUrl)
        const host = parsed.hostname.toLowerCase()
        if (
          !host.includes('.') ||
          host === 'localhost' ||
          host.endsWith('.localhost') ||
          host.endsWith('.local') ||
          /^[0-9.]+$/.test(host) ||
          host.includes(':')
        ) {
          return fail('The image address must point to a public website.')
        }
        const response = await fetch(parsed.toString(), { signal: AbortSignal.timeout(15_000) })
        if (!response.ok) return fail('The image could not be downloaded from its source.')
        const blob = await response.blob()
        if (!blob.type.startsWith('image/')) return fail('The selected link is not a supported image.')
        if (blob.size === 0) return fail('The downloaded image file is empty.')
        if (blob.size > 2 * 1024 * 1024) return fail('Image must be under 2MB.')
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
          reader.onerror = () => reject(new Error('Unable to read the image.'))
          reader.readAsDataURL(blob)
        })
        if (!dataUrl) return fail('Unable to download the image.')
        const result: MenuImageFetchResult = { dataUrl, mime: blob.type, bytes: blob.size }
        return ok(result)
      } catch {
        return fail('Unable to download the image. Check your internet connection and try again.')
      }
    },
  },

  policies: {
    async list() {
      const policies: PolicyView[] = MOCK_POLICIES.map((item) => ({
        ...item,
        enabled: true,
        source: 'unconnected' as const,
        lockedByHeadOffice: false,
      }))
      return ok(policies)
    },
  },

  sync: {
    async status() {
      return ok({
        enabled: false,
        connected: false,
        connectionStatus: 'not-configured',
        serverUrl: null,
        branchCode: null,
        branchName: null,
        lastSuccessAt: null,
        lastError: null,
        pendingCount: 0,
        failedCount: 0,
        lastPushAttemptAt: null,
        syncing: false,
      })
    },
    async connect() {
      return { ok: false, error: 'Head office sync is only available in the desktop app.', code: 'MOCK_UNAVAILABLE' }
    },
    async disconnect() {
      return { ok: false, error: 'Head office sync is only available in the desktop app.', code: 'MOCK_UNAVAILABLE' }
    },
    async enable() {
      return { ok: false, error: 'Head office sync is only available in the desktop app.', code: 'MOCK_UNAVAILABLE' }
    },
    async disable() {
      return { ok: false, error: 'Head office sync is only available in the desktop app.', code: 'MOCK_UNAVAILABLE' }
    },
    async now() {
      return { ok: false, error: 'Head office sync is only available in the desktop app.', code: 'MOCK_UNAVAILABLE' }
    },
    async checkConnection() {
      return ok({ status: 'not-configured' as const, serverUrl: null })
    },
    onApplied() {
      return () => {}
    },
  },

  reports: {
    async sales(token: string, filter: unknown) {
      return mockRun(() => buildMockReport(resolveActor(token), filter))
    },
    async summary(token: string, filter: unknown) {
      return mockRun(() => buildMockReport(resolveActor(token), filter).summary)
    },
    async paymentMethods(token: string, filter: unknown) {
      return mockRun(() => buildMockReport(resolveActor(token), filter).paymentMethodBreakdown)
    },
    async cashiers(token: string, filter: unknown) {
      return mockRun(() => buildMockReport(resolveActor(token), filter).cashierPerformance)
    },
    async topProducts(token: string, filter: unknown) {
      return mockRun(() => buildMockReport(resolveActor(token), filter).topSellingProducts)
    },
    async categories(token: string, filter: unknown) {
      return mockRun(() => buildMockReport(resolveActor(token), filter).categoryPerformance)
    },
    async dailyTrend(token: string, filter: unknown) {
      return mockRun(() => buildMockReport(resolveActor(token), filter).dailySalesTrend)
    },
    async branches(token: string, filter: unknown) {
      return mockRun(() => buildMockReport(resolveActor(token), filter).branchPerformance)
    },
  },

  cash: {
    async openShift(token: string, input) {
      return mockRun(() => mockOpenShift(resolveActor(token), input))
    },
    async closeShift(token: string, input) {
      return mockRun(() => mockCloseShift(resolveActor(token), input))
    },
    async closeShiftById(token: string, input) {
      return mockRun(() => mockCloseShiftById(resolveActor(token), input))
    },
    async reviewShift(token: string, input) {
      return mockRun(() => mockReviewShift(resolveActor(token), input))
    },
    async getActiveShift(token: string, branchId?: number) {
      return mockRun(() => mockGetActiveShift(resolveActor(token), branchId))
    },
    async getShift(token: string, shiftId: number) {
      return mockRun(() => mockGetShift(resolveActor(token), shiftId))
    },
    async listShifts(token: string, branchId?: number) {
      return mockRun(() => mockListShifts(resolveActor(token), branchId))
    },
    async recordCashMovement(token: string, input) {
      return mockRun(() => mockRecordCashMovement(resolveActor(token), input))
    },
    async getShiftCashSummary(token: string, shiftId: number) {
      return mockRun(() => mockGetShiftCashSummary(resolveActor(token), shiftId))
    },
    async expectedCashForShift(_token: string, shiftId: number) {
      return mockRun(() => mockExpectedCashForShift(shiftId))
    },
  },
}
