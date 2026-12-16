import type {
  BillSplitRecord,
  DiningTableRecord,
  ReservationRecord,
  TableOrderRecord,
  TablesSnapshot,
  UnmergeResult,
  ZoneRecord,
} from '../features/tables/types'

export type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string; code?: string }

export interface AuthIdentity {
  userId: number
  username: string
  fullName: string
  roles: string[]
  permissions: string[]
}

export interface PublicUser {
  id: number
  username: string
  fullName: string
  roles: string[]
  isActive: boolean
}

export interface AuditEntry {
  id: number
  userId: number | null
  action: string
  module: string
  recordRef: string | null
  before: unknown
  after: unknown
  createdAt: string
}

export interface RoleInfo {
  id: number
  key: string
  name: string
}

export interface PermissionInfo {
  id: number
  key: string
  description: string | null
}

export interface FeatureDefinition {
  key: string
  name: string
  classification: 'CORE' | 'OPTIONAL'
  enabled: boolean
  dependencies: string[]
}

export interface PresetInfo {
  key: string
  name: string
  description: string | null
}

export interface BackupInfo {
  filePath: string
  sizeBytes: number
  validated: boolean
  createdAt: string
}

export interface PosSaleRecord {
  id: number
  receiptNo: string
  barcode: string
  orderType: string
  paymentMethod: string
  paymentStatus: string
  subtotal: number
  serviceCharge: number
  taxAmount: number
  discountAmount: number
  total: number
  tenderedAmount: number
  changeAmount: number
  paymentReference: string | null
  terminalId: string | null
  cashierName: string | null
  createdAt: string
  lines: Array<{
    name: string
    unitPrice: number
    quantity: number
    modifiers: string[]
    lineTotal: number
  }>
}

export interface InventoryItemRecord {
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

export interface InventoryItemInput {
  sku: string
  name: string
  category: string
  unit: string
  stockTracked: boolean
  stockQty: number
  reorderLevel: number
}

export interface SyncStatus {
  connected: boolean
  serverUrl: string | null
  branchCode: string | null
  branchName: string | null
  lastSuccessAt: string | null
  lastError: string | null
  pendingCount: number
  lastPushAttemptAt: string | null
  syncing: boolean
}

export interface ElectronApi {
  auth: {
    hashPolicy(): Promise<IpcResult<{ algorithm: string; keyLength: number }>>
    setupOwner(input: {
      username: string
      fullName: string
      password: string
    }): Promise<IpcResult<AuthIdentity>>
    login(username: string, password: string): Promise<IpcResult<{ token: string; identity: AuthIdentity }>>
    logout(token: string): Promise<IpcResult<{ signedOut: boolean }>>
    session(token: string): Promise<IpcResult<AuthIdentity>>
    listUsers(token: string): Promise<IpcResult<PublicUser[]>>
    createUser(
      token: string,
      input: { username: string; fullName: string; password: string; roleKeys: string[] },
    ): Promise<IpcResult<PublicUser>>
    setUserActive(
      token: string,
      userId: number,
      isActive: boolean,
    ): Promise<IpcResult<PublicUser>>
  }
  rbac: {
    listRoles(token: string): Promise<IpcResult<RoleInfo[]>>
    listPermissions(token: string): Promise<IpcResult<PermissionInfo[]>>
    assignRole(
      token: string,
      userId: number,
      roleKey: string,
    ): Promise<IpcResult<{ assigned: boolean }>>
  }
  features: {
    list(token: string): Promise<IpcResult<FeatureDefinition[]>>
    listPresets(token: string): Promise<IpcResult<PresetInfo[]>>
    set(token: string, key: string, enabled: boolean): Promise<IpcResult<FeatureDefinition>>
    applyPreset(token: string, presetKey: string): Promise<IpcResult<FeatureDefinition[]>>
  }
  settings: {
    get(token: string): Promise<IpcResult<Record<string, unknown>>>
    update(
      token: string,
      changes: Record<string, unknown>,
    ): Promise<IpcResult<Record<string, unknown>>>
  }
  audit: {
    list(token: string, limit?: number): Promise<IpcResult<AuditEntry[]>>
  }
  backup: {
    create(token: string): Promise<IpcResult<BackupInfo>>
    list(token: string): Promise<IpcResult<BackupInfo[]>>
    restore(token: string, filePath: string): Promise<IpcResult<{ message: string; restoredAt: string }>>
  }
  tables: {
    list(token: string): Promise<IpcResult<TablesSnapshot>>
    preview(): Promise<IpcResult<TablesSnapshot>>
    create(token: string, input: unknown): Promise<IpcResult<DiningTableRecord>>
    update(token: string, input: unknown): Promise<IpcResult<DiningTableRecord>>
    delete(token: string, tableId: number): Promise<IpcResult<{ deleted: boolean }>>
    setStatus(token: string, tableId: number, status: string): Promise<IpcResult<DiningTableRecord>>
    saveLayout(
      token: string,
      positions: Array<{ id: number; x: number; y: number; width: number; height: number }>,
    ): Promise<IpcResult<DiningTableRecord[]>>
    createZone(token: string, input: unknown): Promise<IpcResult<ZoneRecord>>
    updateZone(token: string, input: unknown): Promise<IpcResult<ZoneRecord>>
    deleteZone(token: string, zoneId: number): Promise<IpcResult<{ deleted: boolean }>>
    archiveZone(token: string, zoneId: number, archived: boolean): Promise<IpcResult<ZoneRecord>>
    assignWaiter(token: string, tableId: number, userId: number | null): Promise<IpcResult<DiningTableRecord>>
    assignZoneWaiter(
      token: string,
      zoneId: number,
      userId: number | null,
    ): Promise<IpcResult<{ zoneId: number; userId: number | null; tablesUpdated: number }>>
    setGuests(token: string, tableId: number, guests: number): Promise<IpcResult<DiningTableRecord>>
    reservations: {
      create(token: string, input: unknown): Promise<IpcResult<ReservationRecord>>
      update(token: string, input: unknown): Promise<IpcResult<ReservationRecord>>
      assign(token: string, reservationId: number, tableId: number): Promise<IpcResult<ReservationRecord>>
      checkIn(token: string, reservationId: number): Promise<IpcResult<ReservationRecord>>
      seat(token: string, reservationId: number): Promise<IpcResult<ReservationRecord>>
      complete(token: string, reservationId: number): Promise<IpcResult<ReservationRecord>>
      cancel(token: string, reservationId: number): Promise<IpcResult<ReservationRecord>>
    }
    orders: {
      open(token: string, input: unknown): Promise<IpcResult<TableOrderRecord>>
      advance(token: string, orderId: number, status: string): Promise<IpcResult<TableOrderRecord>>
      reopen(token: string, orderId: number): Promise<IpcResult<TableOrderRecord>>
      addLine(token: string, orderId: number, line: unknown): Promise<IpcResult<TableOrderRecord>>
      updateLine(token: string, orderId: number, lineId: number, patch: unknown): Promise<IpcResult<TableOrderRecord>>
      removeLine(token: string, orderId: number, lineId: number): Promise<IpcResult<TableOrderRecord>>
      setNote(token: string, orderId: number, note: string | null): Promise<IpcResult<TableOrderRecord>>
      settle(token: string, orderId: number): Promise<IpcResult<TableOrderRecord>>
      sendToKds(token: string, orderId: number): Promise<IpcResult<{ ticketId: number; orderNumber: string }>>
    }
    transfer(token: string, sourceTableId: number, destinationTableId: number): Promise<IpcResult<TableOrderRecord>>
    merge(token: string, primaryTableId: number, tableIds: number[]): Promise<IpcResult<TableOrderRecord>>
    splitBill(token: string, orderId: number, splits: unknown): Promise<IpcResult<BillSplitRecord[]>>
    printBill(token: string, orderId: number): Promise<IpcResult<TableOrderRecord>>
    unmerge(token: string, mergeId: number): Promise<IpcResult<UnmergeResult>>
  }
  inventory: {
    list(token: string): Promise<IpcResult<InventoryItemRecord[]>>
    preview(): Promise<IpcResult<InventoryItemRecord[]>>
    create(token: string, input: unknown): Promise<IpcResult<InventoryItemRecord>>
    update(token: string, id: number, input: unknown): Promise<IpcResult<InventoryItemRecord>>
    remove(token: string, id: number): Promise<IpcResult<{ deleted: boolean; id: number }>>
  }
  pos: {
    createSale(token: string, input: unknown): Promise<IpcResult<PosSaleRecord>>
  }
  sync: {
    status(): Promise<IpcResult<SyncStatus>>
    connect(token: string, input: { serverUrl: string; code: string }): Promise<IpcResult<SyncStatus>>
    disconnect(token: string): Promise<IpcResult<SyncStatus>>
  }
  printer: {
    printReceipt(input: {
      paperWidth: '58' | '80'
      heightMm: number
    }): Promise<IpcResult<{ printed: boolean; reason: string | null; paperWidth: '58' | '80'; heightMm: number }>>
  }
}

declare global {
  interface Window {
    electronAPI?: ElectronApi
  }
}
