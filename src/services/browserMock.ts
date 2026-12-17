/**
 * Browser development mock for ElectronApi.
 *
 * Used automatically when window.electronAPI is not present (i.e. running
 * via `npm run dev` in a browser instead of inside Electron). It persists
 * users and sessions in localStorage so the full auth flow works without
 * the desktop backend.
 */

import type { AvailabilityRecord, AuthIdentity, ElectronApi, IpcResult, PositionRecord, StaffRecord } from '../types/electron-api'
import type { TablesSnapshot } from '../features/tables/types'
import { SAMPLE_TABLES_SNAPSHOT } from '../features/tables/data/sampleData'

// ΓöÇΓöÇ Storage keys ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
const USERS_KEY = 'mock_users'
const SESSIONS_KEY = 'mock_sessions'

// ΓöÇΓöÇ Tiny types ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
interface StoredUser {
  id: number
  username: string
  fullName: string
  password: string
  roles: string[]
  permissions: string[]
  isActive: boolean
}

type SessionStore = Record<string, AuthIdentity>

// ΓöÇΓöÇ Helpers ΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇΓöÇ
function readUsers(): StoredUser[] {
  try {
    return JSON.parse(localStorage.getItem(USERS_KEY) ?? '[]') as StoredUser[]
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
  { id: 1, name: 'Alice Perera', email: 'alice@example.com', phone: '0771111111', positionId: 1, branch: 'Main Branch', active: true, createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z' },
  { id: 2, name: 'Nuwan Silva', email: null, phone: '0772222222', positionId: 2, branch: 'Main Branch', active: true, createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-01T08:00:00Z' },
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
          roles: u.roles,
          permissions: u.permissions ?? [],
          isActive: u.isActive,
        })),
      )
    },

    async createUser(_token, input) {
      const users = readUsers()
      const id = users.reduce((max, u) => Math.max(max, u.id), 0) + 1
      const user: StoredUser = {
        id,
        username: input.username,
        fullName: input.fullName,
        password: input.password,
        roles: input.roleKeys,
        permissions: [],
        isActive: true,
      }
      writeUsers([...users, user])
      return ok({ id: user.id, username: user.username, fullName: user.fullName, roles: user.roles, permissions: user.permissions ?? [], isActive: true })
    },

    async setUserActive(_token, userId, isActive) {
      const users = readUsers().map((u) => (u.id === userId ? { ...u, isActive } : u))
      writeUsers(users)
      const updated = users.find((u) => u.id === userId)
      if (!updated) return fail('User not found.')
      return ok({ id: updated.id, username: updated.username, fullName: updated.fullName, roles: updated.roles, permissions: updated.permissions ?? [], isActive: updated.isActive })
    },
  },

  rbac: {
    async listRoles() {
      return ok([{ id: 1, key: 'owner', name: 'Owner' }])
    },
    async listPermissions() {
      return ok([])
    },
    async assignRole() {
      return ok({ assigned: true })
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
        { key: 'inventory', name: 'Inventory', classification: 'OPTIONAL' as const, enabled: true, dependencies: [] },
        { key: 'reports_analytics', name: 'Reports & Analytics', classification: 'OPTIONAL' as const, enabled: true, dependencies: [] },
        { key: 'settings', name: 'Settings', classification: 'CORE' as const, enabled: true, dependencies: [] },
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
      async open(_token: string, input: any) { const snap=readTablesSnapshot(); const id=nextId(snap.orders); const table:any=snap.tables.find((t:any)=>t.id===input.tableId); const order:any={id, orderNo:'DEMO-' + String(id).padStart(6,'0'), tableId:input.tableId??null, tableName:table?.number??null, customerId:input.customerId??null, customerName:null, reservationId:input.reservationId??null, orderType:'dine_in', status:'new', paymentStatus:'unpaid', paymentMethod:null, cashierName:'Demo', discountAmount:0, serviceCharge:0, taxAmount:0, note:input.note??null, isSplit:false, mergedIntoOrderId:null, createdAt:new Date().toISOString(), billPrintedAt:null, completedAt:null, lines:[]}; snap.orders.unshift(order); if(table){ table.status='occupied'; table.occupancyStartedAt=table.occupancyStartedAt||new Date().toISOString(); table.lastOrderAt=new Date().toISOString(); if(input.guests) table.guests=input.guests; } touchSummary(snap); writeTablesSnapshot(snap); return ok(order) },
      async advance(_token: string, orderId: number, status: any) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); o.status=status; if(status==='completed'){ o.completedAt=new Date().toISOString(); o.paymentStatus='paid'; const t:any=snap.tables.find((x:any)=>x.id===o.tableId); if(t){ t.status='cleaning'; t.guests=0; t.occupancyStartedAt=null; } } touchSummary(snap); writeTablesSnapshot(snap); return ok(o) },
      async reopen(_token: string, orderId: number) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); o.status='new'; o.completedAt=null; o.paymentStatus='unpaid'; touchSummary(snap); writeTablesSnapshot(snap); return ok(o) },
      async addLine(_token: string, orderId: number, line: any) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); const allLines=snap.orders.flatMap((x:any)=>x.lines||[]); const id=nextId(allLines.length?allLines:[{id:1000}]); o.lines.push({id, orderId, name:line.name, unitPrice:line.unitPrice, quantity:line.quantity, modifier:line.modifier??null, imageRef:null, sortOrder:o.lines.length}); writeTablesSnapshot(snap); return ok(o) },
      async updateLine(_token: string, _orderId: number, lineId: number, patch: any) { const snap=readTablesSnapshot(); for(const o of snap.orders as any[]){ const l=(o.lines||[]).find((x:any)=>x.id===lineId); if(l){ if(patch.quantity!=null) l.quantity=patch.quantity; if(patch.unitPrice!=null) l.unitPrice=patch.unitPrice; if(patch.name!=null) l.name=patch.name; writeTablesSnapshot(snap); return ok(o); } } return fail('Line not found.') },
      async removeLine(_token: string, _orderId: number, lineId: number) { const snap=readTablesSnapshot(); for(const o of snap.orders as any[]){ const idx=(o.lines||[]).findIndex((x:any)=>x.id===lineId); if(idx>=0){ if(o.lines.length<=1) return fail('An order must keep at least one item.'); o.lines.splice(idx,1); writeTablesSnapshot(snap); return ok(o); } } return fail('Line not found.') },
      async setNote(_token: string, orderId: number, note: string | null) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); o.note=note; writeTablesSnapshot(snap); return ok(o) },
      async settle(_token: string, orderId: number) { const snap=readTablesSnapshot(); const o:any=snap.orders.find((x:any)=>x.id===orderId); if(!o) return fail('Order not found.'); o.status='completed'; o.paymentStatus='paid'; o.completedAt=new Date().toISOString(); const t:any=snap.tables.find((x:any)=>x.id===o.tableId); if(t){ t.status='cleaning'; t.guests=0; t.occupancyStartedAt=null; } touchSummary(snap); writeTablesSnapshot(snap); return ok(o) },
      async sendToKds() { return ok({ sent: true, ticketId: 1, orderNumber: 'DEMO' }) },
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
      const now = new Date().toISOString()
      const item: StoredStaff = {
        id: nextId(staff),
        name,
        email,
        phone: String(v.phone ?? '').trim(),
        positionId,
        branch,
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
      return ok({
        id: Date.now(),
        receiptNo,
        barcode,
        orderType: String(payload.orderType ?? 'dine-in'),
        paymentMethod: String(payload.paymentMethod ?? 'cash'),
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
        lines: lines.map((l) => ({
          name: String(l.name ?? ''),
          unitPrice: typeof l.unitPrice === 'number' ? l.unitPrice : 0,
          quantity: typeof l.quantity === 'number' ? l.quantity : 0,
          modifiers: Array.isArray(l.modifiers) ? l.modifiers.filter((m): m is string => typeof m === 'string') : [],
          lineTotal: (typeof l.unitPrice === 'number' ? l.unitPrice : 0) * (typeof l.quantity === 'number' ? l.quantity : 0),
        })),
      })
    },
  },

  sync: {
    async status() {
      return ok({
        connected: false,
        serverUrl: null,
        branchCode: null,
        branchName: null,
        lastSuccessAt: null,
        lastError: null,
        pendingCount: 0,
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
  },
}
