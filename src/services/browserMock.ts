/**
 * Browser development mock for ElectronApi.
 *
 * Used automatically when window.electronAPI is not present (i.e. running
 * via `npm run dev` in a browser instead of inside Electron). It persists
 * users and sessions in localStorage so the full auth flow works without
 * the desktop backend.
 */

import type { AvailabilityRecord, AuthIdentity, ElectronApi, InventoryMovementRecord, InventoryUnitConversionRecord, IpcResult, MenuCategory, MenuImageFetchResult, MenuImageSearchResult, MenuProduct, PolicyView, PositionRecord, StaffRecord } from '../types/electron-api'
import { CATEGORIES, PRODUCTS } from '../features/pos/data/sampleData'
import type { TablesSnapshot } from '../features/tables/types'
import { SAMPLE_TABLES_SNAPSHOT } from '../features/tables/data/sampleData'

// ΓöÇΓöÇ Storage keys ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
const USERS_KEY = 'mock_users'
const SESSIONS_KEY = 'mock_sessions'
const CUSTOMERS_KEY = 'mock_customers'
const DEVICES_KEY = 'mock_devices'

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
  ] },
  { key: 'kitchen', label: 'Kitchen Management', permissions: [
    { key: 'kitchen.view', description: 'View kitchen tickets' },
    { key: 'kitchen.updateStatus', description: 'Change food preparation status' },
  ] },
  { key: 'billing', label: 'Billing Management', permissions: [
    { key: 'pos.access', description: 'Use POS billing' },
    { key: 'billing.print', description: 'Print bills and receipts' },
  ] },
  { key: 'payments', label: 'Payment Management', permissions: [
    { key: 'payments.take', description: 'Take payments' },
  ] },
  { key: 'tables', label: 'Table Management', permissions: [
    { key: 'tables.view', description: 'View tables' },
    { key: 'tables.operate', description: 'Run table service' },
  ] },
]

const MOCK_ROLES: Array<{ id: number; key: string; name: string; description: string | null; isSystem: boolean; isActive: boolean }> = [
  { id: 1, key: 'owner', name: 'Owner', description: 'Full access', isSystem: true, isActive: true },
  { id: 2, key: 'branch_manager', name: 'Branch Manager', description: 'Runs one branch', isSystem: true, isActive: true },
  { id: 3, key: 'cashier', name: 'Cashier', description: 'Billing and payments', isSystem: true, isActive: true },
  { id: 4, key: 'waiter', name: 'Waiter', description: 'Takes orders', isSystem: true, isActive: true },
  { id: 5, key: 'kitchen_staff', name: 'Kitchen Staff', description: 'Prepares food', isSystem: true, isActive: true },
]
const OWNER_PERMISSIONS = [
  'dashboard.view', 'dashboard.export', 'pos.access', 'orders.view', 'tables.view', 'tables.manage',
  'tables.operate', 'tables.assign_waiter', 'tables.modify_others', 'reservations.manage',
  'billing.reopen', 'billing.print', 'kitchen.view', 'menu.view', 'menu.manage',
  'inventory.view', 'inventory.manage', 'suppliers.view', 'customers.view', 'cash.view',
  'reports.view', 'reports.viewAll', 'reports.viewBranch', 'users.view', 'users.manage', 'users.create', 'users.update', 'users.delete',
  'roles.view', 'roles.manage', 'roles.create', 'roles.update', 'roles.delete', 'roles.assign',
  'permissions.view', 'permissions.manage', 'settings.view',
  'settings.manage', 'features.manage', 'devices.manage', 'operations.view',
  'backup.create', 'backup.restore', 'audit.view', 'staff.view', 'staff.manage',
  'delivery_platforms.view', 'delivery_platforms.manage', 'branches.view', 'branches.manage',
]

const MOCK_ROLE_PERMISSIONS = new Map<number, string[]>([
  [1, OWNER_PERMISSIONS],
  [2, ['dashboard.view', 'orders.view', 'tables.view', 'kitchen.view', 'reports.view', 'reports.viewBranch', 'users.view', 'roles.view', 'branches.view']],
  [3, ['pos.access', 'orders.view', 'payments.take', 'billing.print', 'dashboard.view']],
  [4, ['orders.view', 'tables.view', 'tables.operate', 'orders.create', 'menu.view']],
  [5, ['kitchen.view', 'kitchen.updateStatus', 'orders.view']],
])

/** Dev-demo accounts: the browser mock only runs in development (npm run dev). */
const DEMO_USERS: StoredUser[] = [
  { id: 1, username: 'owner', fullName: 'Demo Owner', password: 'DemoPass123!', pin: '1000', roles: ['owner'], permissions: OWNER_PERMISSIONS, branchId: null, employmentStatus: 'active', isActive: true },
  { id: 2, username: 'manager', fullName: 'Demo Branch Manager', password: 'DemoPass123!', pin: '2000', roles: ['branch_manager'], permissions: MOCK_ROLE_PERMISSIONS.get(2) ?? [], branchId: 1, employmentStatus: 'active', isActive: true },
  { id: 3, username: 'cashier', fullName: 'Demo Cashier', password: 'DemoPass123!', pin: '3000', roles: ['cashier'], permissions: MOCK_ROLE_PERMISSIONS.get(3) ?? [], branchId: 1, employmentStatus: 'active', isActive: true },
  { id: 4, username: 'waiter', fullName: 'Demo Waiter', password: 'DemoPass123!', pin: '4000', roles: ['waiter'], permissions: MOCK_ROLE_PERMISSIONS.get(4) ?? [], branchId: 1, employmentStatus: 'active', isActive: true },
  { id: 5, username: 'kitchen', fullName: 'Demo Kitchen Staff', password: 'DemoPass123!', pin: '5000', roles: ['kitchen_staff'], permissions: MOCK_ROLE_PERMISSIONS.get(5) ?? [], branchId: 1, employmentStatus: 'active', isActive: true },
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
function readUsers(): StoredUser[] {
  try {
    const stored = localStorage.getItem(USERS_KEY)
    if (stored) return JSON.parse(stored) as StoredUser[]
    writeUsers(DEMO_USERS)
    return DEMO_USERS.map((user) => ({ ...user }))
  } catch {
    return []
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
  if (stored && Array.isArray(stored.tables) && Array.isArray(stored.zones)) return stored
  const seed = clone(SAMPLE_TABLES_SNAPSHOT)
  writeJson(TABLES_MOCK_KEY, seed)
  return seed
}

function writeTablesSnapshot(snapshot: TablesSnapshot): void {
  writeJson(TABLES_MOCK_KEY, snapshot)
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
        permissions: [
          'dashboard.view',
          'pos.access',
          'orders.view',
          'tables.view',
          'tables.manage',
          'tables.operate',
          'tables.assign_waiter',
          'tables.modify_others',
          'reservations.manage',
          'billing.reopen',
          'billing.print',
          'kitchen.view',
          'menu.view',
          'inventory.view',
          'suppliers.view',
          'customers.view',
          'cash.view',
          'reports.view',
          'users.view',
          'users.manage',
          'settings.view',
          'features.manage',
        ],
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
      const identity: AuthIdentity = {
        userId: user.id,
        username: user.username,
        fullName: user.fullName,
        roles: user.roles,
        permissions: user.permissions,
      }
      const token = makeToken()
      const sessions = readSessions()
      sessions[token] = identity
      writeSessions(sessions)
      return ok({ token, identity })
    },

    async logout(token) {
      const sessions = readSessions()
      delete sessions[token]
      writeSessions(sessions)
      return ok({ signedOut: true })
    },

    async session(token) {
      const sessions = readSessions()
      const identity = sessions[token]
      if (!identity) return fail('Session expired.')
      return ok(identity)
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
      const user: StoredUser = {
        id,
        username: input.username,
        fullName: input.fullName,
        email: input.email ?? null,
        phone: input.phone ?? '',
        employeeId: input.employeeId ?? null,
        employmentStatus: input.employmentStatus ?? 'active',
        branchId: input.branchId ?? 1,
        password: input.password,
        roles: input.roleKeys,
        permissions: [...rolePerms],
        isActive: true,
      }
      writeUsers([...users, user])
      return ok({ id: user.id, username: user.username, fullName: user.fullName, email: user.email ?? null, phone: user.phone ?? '', employeeId: user.employeeId ?? null, employmentStatus: user.employmentStatus ?? 'active', branchId: user.branchId ?? 1, branchName: MOCK_BRANCHES.find((b) => b.id === user.branchId)?.name ?? null, roles: user.roles, permissions: user.permissions ?? [], isActive: true })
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
      const updated: StoredUser = {
        ...existing,
        fullName: input.fullName ?? existing.fullName,
        email: input.email ?? existing.email,
        phone: input.phone ?? existing.phone,
        employeeId: input.employeeId ?? existing.employeeId,
        employmentStatus: input.employmentStatus ?? existing.employmentStatus,
        branchId: input.branchId ?? existing.branchId,
        roles: roleKeys,
        permissions: [...rolePerms],
      }
      writeUsers(users.map((u) => (u.id === userId ? updated : u)))
      return ok({ id: updated.id, username: updated.username, fullName: updated.fullName, email: updated.email ?? null, phone: updated.phone ?? '', employeeId: updated.employeeId ?? null, employmentStatus: updated.employmentStatus ?? 'active', branchId: updated.branchId ?? null, branchName: MOCK_BRANCHES.find((b) => b.id === updated.branchId)?.name ?? null, roles: updated.roles, isActive: updated.isActive })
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
      const identity: AuthIdentity = {
        userId: user.id,
        username: user.username,
        fullName: user.fullName,
        roles: user.roles,
        permissions: user.permissions,
      }
      const token = makeToken()
      const sessions = readSessions()
      sessions[token] = identity
      writeSessions(sessions)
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
      async addLine(_token: string, orderId: number, line: any) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); const allLines=snap.orders.flatMap((x:any)=>x.lines||[]); const id=nextId(allLines.length?allLines:[{id:1000}]); o.lines.push({id, orderId, name:line.name, unitPrice:line.unitPrice, quantity:line.quantity, modifier:line.modifier??null, imageRef:null, sortOrder:o.lines.length, kitchenStatus:'new', station:line.station??'kitchen', productId:line.productId??null}); writeTablesSnapshot(snap); return ok(o) },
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
      async sendFromPos(_token: string, input: any) { const snap=readTablesSnapshot(); const id=nextId(snap.orders); const payload=(typeof input==='object'&&input!==null?input:{}) as any; const lines=Array.isArray(payload.lines)?payload.lines:[]; if(lines.length===0) return fail('Add items before sending to the kitchen.'); const order:any={id, orderNo:'KIT-'+String(id).padStart(6,'0'), tableId:null, tableName:null, customerId:null, customerName:null, reservationId:null, orderType:payload.orderType??'takeaway', status:'new', paymentStatus:'unpaid', paymentMethod:null, cashierUserId:1, cashierName:'Demo', discountAmount:0, serviceCharge:0, taxAmount:0, note:payload.note??null, isSplit:false, isKitchenTicket:true, mergedIntoOrderId:null, createdAt:new Date().toISOString(), billPrintedAt:null, completedAt:null, lines:lines.map((l:any, i:number)=>({ id:id*1000+i, orderId:id, name:String(l.name??'Item'), unitPrice:Number(l.unitPrice)||0, quantity:Number(l.quantity)||1, modifier:l.modifier??null, imageRef:null, sortOrder:i, kitchenStatus:'sent', sentAt:new Date().toISOString(), station:l.station??'kitchen', productId:l.productId??null})), payments:[]}; snap.orders.unshift(order); touchSummary(snap); writeTablesSnapshot(snap); return ok(order) },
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
    async createSale(_token: string, input: unknown) {
      const payload = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
      const lines = Array.isArray(payload.lines) ? payload.lines as Array<Record<string, unknown>> : []
      const total = typeof payload.total === 'number' ? payload.total : 0
      const tendered = typeof payload.tenderedAmount === 'number' ? payload.tenderedAmount : total
      const now = new Date()
      const receiptNo = `POS-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getTime()).slice(-6)}`
      const barcode = `BILL-${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getTime()).slice(-6)}${Math.floor(Math.random() * 9000) + 1000}`
      const splitInput = Array.isArray(payload.payments)
        ? (payload.payments as Array<Record<string, unknown>>).map((entry, index) => ({
            id: Date.now() + index,
            paymentMethod: String(entry.paymentMethod ?? 'cash'),
            amount: Number(entry.amount) || 0,
            paymentReference: typeof entry.paymentReference === 'string' ? entry.paymentReference : null,
            createdAt: now.toISOString(),
          }))
        : [{
            id: Date.now(),
            paymentMethod: String(payload.paymentMethod ?? 'cash'),
            amount: total,
            paymentReference: typeof payload.paymentReference === 'string' ? payload.paymentReference : null,
            createdAt: now.toISOString(),
          }]
      const distinctSplitMethods = [...new Set(splitInput.map((entry) => entry.paymentMethod))]
      return ok({
        id: Date.now(),
        receiptNo,
        barcode,
        orderType: String(payload.orderType ?? 'dine-in'),
        paymentMethod: splitInput.length > 1 && distinctSplitMethods.length > 1
          ? 'split'
          : String(payload.paymentMethod ?? 'cash'),
        paymentStatus: 'paid',
        subtotal: typeof payload.subtotal === 'number' ? payload.subtotal : 0,
        serviceCharge: typeof payload.serviceCharge === 'number' ? payload.serviceCharge : 0,
        taxAmount: typeof payload.taxAmount === 'number' ? payload.taxAmount : 0,
        discountAmount: typeof payload.discountAmount === 'number' ? payload.discountAmount : 0,
        total,
        tenderedAmount: tendered,
        changeAmount: Math.max(0, tendered - total),
        paymentReference: typeof payload.paymentReference === 'string' ? payload.paymentReference : null,
        terminalId: typeof payload.terminalId === 'string' ? payload.terminalId : null,
        cashierName: 'Browser Demo',
        createdAt: now.toISOString(),
        payments: splitInput,
        lines: lines.map((l) => ({
          name: String(l.name ?? ''),
          unitPrice: typeof l.unitPrice === 'number' ? l.unitPrice : 0,
          quantity: typeof l.quantity === 'number' ? l.quantity : 0,
          modifiers: Array.isArray(l.modifiers) ? l.modifiers.filter((m): m is string => typeof m === 'string') : [],
          lineTotal: (typeof l.unitPrice === 'number' ? l.unitPrice : 0) * (typeof l.quantity === 'number' ? l.quantity : 0),
        })),
      })
    },
    async listSales() {
      return ok([])
    },
    async getSale() {
      return fail('POS sale not found.')
    },
  },

  refunds: {
    async create(_token: string, input: unknown) {
      const payload = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
      return ok({
        id: Date.now(),
        saleId: typeof payload.saleId === 'number' ? payload.saleId : null,
        orderId: typeof payload.orderId === 'number' ? payload.orderId : null,
        receiptNo: null,
        amount: Number(payload.amount) || 0,
        paymentMethod: 'cash',
        refundPaymentMethod: typeof payload.refundPaymentMethod === 'string' ? payload.refundPaymentMethod : null,
        reason: String(payload.reason ?? ''),
        createdBy: null,
        createdByName: 'Demo',
        shiftId: null,
        supervisorPayout: false,
        createdAt: new Date().toISOString(),
      })
    },
    async list() {
      return ok([])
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
    async sales(_token: string, _filter: unknown) {
      return ok({
        summary: {
          grossSalesCents: 0,
          discountsCents: 0,
          netSalesCents: 0,
          refundsCents: 0,
          taxCents: 0,
          serviceChargeCents: 0,
          orderCount: 0,
          averageOrderValueCents: 0,
        },
        paymentMethodBreakdown: [],
        cashierPerformance: [],
        topSellingProducts: [],
        categoryPerformance: [],
        dailySalesTrend: [],
        branchPerformance: [],
        transactions: [],
      })
    },
    async summary() {
      return ok({
        grossSalesCents: 0,
        discountsCents: 0,
        netSalesCents: 0,
        refundsCents: 0,
        taxCents: 0,
        serviceChargeCents: 0,
        orderCount: 0,
        averageOrderValueCents: 0,
      })
    },
    async paymentMethods() {
      return ok([])
    },
    async cashiers() {
      return ok([])
    },
    async topProducts() {
      return ok([])
    },
    async categories() {
      return ok([])
    },
    async dailyTrend() {
      return ok([])
    },
    async branches() {
      return ok([])
    },
  },

  cash: {
    async openShift(_token: string, input: any) {
      return ok({
        id: Date.now(),
        shiftNo: `SHIFT-${String(Date.now()).slice(-6)}`,
        cashierUserId: 1,
        cashierName: 'Demo Cashier',
        branchId: 1,
        status: 'open',
        openedAt: new Date().toISOString(),
        closedAt: null,
        openingCashCents: Number(input?.openingCashCents) || 0,
        expectedCashCents: Number(input?.openingCashCents) || 0,
        actualCashCents: null,
        discrepancyCents: null,
        closedBy: null,
        closeNote: null,
        reviewStatus: 'pending',
        reviewedBy: null,
        reviewedAt: null,
        reviewNote: null,
      })
    },
    async closeShift(_token: string, input: any) {
      return ok({
        id: Date.now(),
        shiftNo: `SHIFT-${String(Date.now()).slice(-6)}`,
        cashierUserId: 1,
        cashierName: 'Demo Cashier',
        branchId: 1,
        status: 'closed',
        openedAt: new Date().toISOString(),
        closedAt: new Date().toISOString(),
        openingCashCents: 0,
        expectedCashCents: Number(input?.actualCashCents) || 0,
        actualCashCents: Number(input?.actualCashCents) || 0,
        discrepancyCents: 0,
        closedBy: 1,
        closeNote: typeof input?.note === 'string' ? input.note : null,
        reviewStatus: 'pending',
        reviewedBy: null,
        reviewedAt: null,
        reviewNote: null,
      })
    },
    async closeShiftById(_token: string, input: any) {
      return ok({
        id: typeof input?.shiftId === 'number' ? input.shiftId : Date.now(),
        shiftNo: `SHIFT-${String(Date.now()).slice(-6)}`,
        cashierUserId: 1,
        cashierName: 'Demo Cashier',
        branchId: 1,
        status: 'closed',
        openedAt: new Date().toISOString(),
        closedAt: new Date().toISOString(),
        openingCashCents: 0,
        expectedCashCents: Number(input?.actualCashCents) || 0,
        actualCashCents: Number(input?.actualCashCents) || 0,
        discrepancyCents: 0,
        closedBy: 1,
        closeNote: typeof input?.note === 'string' ? input.note : null,
        reviewStatus: 'pending',
        reviewedBy: null,
        reviewedAt: null,
        reviewNote: null,
      })
    },
    async reviewShift(_token: string, input: any) {
      return ok({
        id: typeof input?.shiftId === 'number' ? input.shiftId : Date.now(),
        shiftNo: `SHIFT-${String(Date.now()).slice(-6)}`,
        cashierUserId: 1,
        cashierName: 'Demo Cashier',
        branchId: 1,
        status: 'closed',
        openedAt: new Date().toISOString(),
        closedAt: new Date().toISOString(),
        openingCashCents: 0,
        expectedCashCents: 0,
        actualCashCents: 0,
        discrepancyCents: 0,
        closedBy: 1,
        closeNote: null,
        reviewStatus: typeof input?.reviewStatus === 'string' ? input.reviewStatus : 'pending',
        reviewedBy: 1,
        reviewedAt: new Date().toISOString(),
        reviewNote: typeof input?.note === 'string' ? input.note : null,
      })
    },
    async getActiveShift() {
      return ok(null)
    },
    async getShift() {
      return ok(null)
    },
    async listShifts() {
      return ok([])
    },
    async recordCashMovement(_token: string, input: any) {
      return ok({
        id: Date.now(),
        shiftId: typeof input?.shiftId === 'number' ? input.shiftId : 0,
        movementType: String(input?.movementType ?? 'adjustment'),
        amountCents: Number(input?.amountCents) || 0,
        balanceAfterCents: Number(input?.amountCents) || 0,
        sourceType: typeof input?.sourceType === 'string' ? input.sourceType : null,
        sourceId: typeof input?.sourceId === 'string' ? input.sourceId : null,
        reason: typeof input?.reason === 'string' ? input.reason : '',
        createdBy: 1,
        createdAt: new Date().toISOString(),
      })
    },
    async getShiftCashSummary() {
      return ok({
        shift: null,
        openingCashCents: 0,
        cashSalesCents: 0,
        cashPosSalesCents: 0,
        cashTableSalesCents: 0,
        cashInCents: 0,
        floatTopUpCents: 0,
        cashOutCents: 0,
        refundPayoutCents: 0,
        adjustmentsCents: 0,
        expectedCashCents: 0,
        actualCashCents: null,
        discrepancyCents: null,
        movementCount: 0,
      })
    },
    async expectedCashForShift() {
      return ok(0)
    },
  },
}
