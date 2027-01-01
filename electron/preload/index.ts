import { contextBridge, ipcRenderer } from 'electron'

import type {
  BillSplitRecord,
  CustomerRecord,
  DiningTableRecord,
  ReservationRecord,
  TableOrderRecord,
  TablesSnapshot,
  UnmergeResult,
  ZoneRecord,
} from '../services/tables-types'

type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string; code?: string }

interface DeviceRecord {
  id: number
  name: string
  status: 'pending' | 'active' | 'revoked'
  pairedAt: string | null
  lastSeenAt: string | null
  createdAt: string
}

interface KitchenLineRecord {
  id: number
  name: string
  quantity: number
  modifier: string | null
  status: string
  sentAt: string | null
  readyAt: string | null
  cancelReason: string | null
  station: string
}

interface KitchenTicketRecord {
  orderId: number
  orderNo: string
  tableName: string | null
  customerName: string | null
  orderType: string
  note: string | null
  createdAt: string
  lines: KitchenLineRecord[]
}

interface OperationsSnapshot {
  generatedAt: string
  openOrders: number
  lateTickets: number
  occupiedTables: number
  todaySalesCents: number
  todayOrderCount: number
  lowStock: Array<{
    id: number
    name: string
    unit: string
    stockQty: number
    reorderLevel: number
  }>
  sync: {
    enabled: boolean
    connected: boolean
    pendingCount: number
    lastError: string | null
  }
}

interface PosSaleRecord {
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
  payments: Array<{
    id: number
    paymentMethod: string
    amount: number
    paymentReference: string | null
    createdAt: string
  }>
  lines: Array<{
    name: string
    unitPrice: number
    quantity: number
    modifiers: string[]
    lineTotal: number
  }>
}

interface RefundRecord {
  id: number
  saleId: number | null
  orderId: number | null
  receiptNo: string | null
  amount: number
  paymentMethod: string
  refundPaymentMethod: string | null
  reason: string
  createdBy: number | null
  createdByName: string | null
  shiftId: number | null
  supervisorPayout: boolean
  createdAt: string
}

interface SyncStatus {
  enabled: boolean
  connected: boolean
  connectionStatus: 'connected' | 'disconnected' | 'checking' | 'not-configured'
  serverUrl: string | null
  branchCode: string | null
  branchName: string | null
  lastSuccessAt: string | null
  lastError: string | null
  pendingCount: number
  failedCount: number
  lastPushAttemptAt: string | null
  syncing: boolean
}

interface AuthIdentity {
  userId: number
  username: string
  fullName: string
  roles: string[]
  permissions: string[]
}

interface FeatureDefinition {
  key: string
  name: string
  classification: 'CORE' | 'OPTIONAL'
  enabled: boolean
  dependencies: string[]
}

interface AuditEntry {
  id: number
  userId: number | null
  action: string
  module: string
  recordRef: string | null
  before: unknown
  after: unknown
  createdAt: string
}

// Only these explicit functions are available to React.
// No database object, no filesystem, no Node.js modules, no arbitrary SQL.
contextBridge.exposeInMainWorld('electronAPI', {
  auth: {
    hashPolicy: (): Promise<IpcResult<{ algorithm: string; keyLength: number }>> =>
      ipcRenderer.invoke('auth:hashPolicy'),
    setupOwner: (input: {
      username: string
      fullName: string
      password: string
    }): Promise<IpcResult<AuthIdentity>> => ipcRenderer.invoke('auth:setupOwner', input),
    login: (username: string, password: string): Promise<IpcResult<{ token: string; identity: AuthIdentity }>> => ipcRenderer.invoke('auth:login', username, password),
    logout: (token: string): Promise<IpcResult<{ signedOut: boolean }>> => ipcRenderer.invoke('auth:logout', token),
    session: (token: string): Promise<IpcResult<AuthIdentity>> => ipcRenderer.invoke('auth:session', token),
    restore: (): Promise<IpcResult<{ token: string; identity: AuthIdentity } | null>> => ipcRenderer.invoke('auth:restore'),
    listUsers: (token: string): Promise<IpcResult<Array<{
      id: number
      username: string
      fullName: string
      roles: string[]
      isActive: boolean
    }>>> => ipcRenderer.invoke('auth:listUsers', token),
    createUser: (
      token: string,
      input: { username: string; fullName: string; email?: string; phone?: string; employeeId?: string; employmentStatus?: string; branchId?: number; password: string; roleKeys: string[] },
    ): Promise<IpcResult<{ id: number; username: string; fullName: string; roles: string[]; isActive: boolean }>> => ipcRenderer.invoke('auth:createUser', token, input),
    updateUser: (token: string, userId: number, input: Record<string, unknown>): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('auth:updateUser', token, userId, input),
    resetPassword: (token: string, userId: number, newPassword: string): Promise<IpcResult<{ reset: boolean; userId: number }>> =>
      ipcRenderer.invoke('auth:resetPassword', token, userId, newPassword),
    setUserActive: (
      token: string,
      userId: number,
      isActive: boolean,
    ): Promise<IpcResult<{ id: number; username: string; fullName: string; roles: string[]; isActive: boolean }>> => ipcRenderer.invoke('auth:setUserActive', token, userId, isActive),
    listPinUsers: (): Promise<IpcResult<Array<{ id: number; fullName: string; roles: string[]; hasPin: boolean }>>> =>
      ipcRenderer.invoke('auth:listPinUsers'),
    loginPin: (userId: number, pin: string): Promise<IpcResult<{ token: string; identity: AuthIdentity; mustChangePin: boolean }>> =>
      ipcRenderer.invoke('auth:loginPin', userId, pin),
    setPin: (token: string, userId: number, pin: string): Promise<IpcResult<{ userId: number; mustChangePin: boolean }>> =>
      ipcRenderer.invoke('auth:setPin', token, userId, pin),
    changePin: (token: string, currentPin: string, newPin: string): Promise<IpcResult<{ changed: boolean }>> =>
      ipcRenderer.invoke('auth:changePin', token, currentPin, newPin),
    unlockUser: (
      targetUserId: number,
      managerUserId: number,
      managerPin: string,
    ): Promise<IpcResult<{ unlocked: boolean; userId: number }>> =>
      ipcRenderer.invoke('auth:unlockUser', targetUserId, managerUserId, managerPin),
  },

  devices: {
    createPairingCode: (
      token: string,
      name: string,
    ): Promise<IpcResult<{ deviceId: number; code: string; expiresAt: string }>> =>
      ipcRenderer.invoke('devices:createPairingCode', token, name),
    pair: (code: string): Promise<IpcResult<DeviceRecord>> =>
      ipcRenderer.invoke('devices:pair', code),
    list: (token: string): Promise<IpcResult<DeviceRecord[]>> =>
      ipcRenderer.invoke('devices:list', token),
    revoke: (token: string, id: number): Promise<IpcResult<DeviceRecord>> =>
      ipcRenderer.invoke('devices:revoke', token, id),
  },

  kitchen: {
    board: (token: string): Promise<IpcResult<KitchenTicketRecord[]>> =>
      ipcRenderer.invoke('kitchen:board', token),
    advance: (
      token: string,
      orderId: number,
      action: 'start' | 'ready' | 'served' | 'undo',
    ): Promise<IpcResult<KitchenTicketRecord>> =>
      ipcRenderer.invoke('kitchen:advance', token, orderId, action),
  },

  operations: {
    snapshot: (token: string): Promise<IpcResult<OperationsSnapshot>> =>
      ipcRenderer.invoke('operations:snapshot', token),
  },

  rbac: {
    listRoles: (token: string): Promise<IpcResult<Array<{ id: number; key: string; name: string }>>> =>
      ipcRenderer.invoke('rbac:listRoles', token),
    listRolesDetailed: (token: string): Promise<IpcResult<unknown[]>> =>
      ipcRenderer.invoke('rbac:listRolesDetailed', token),
    getRole: (token: string, roleId: number): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('rbac:getRole', token, roleId),
    createRole: (token: string, input: unknown): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('rbac:createRole', token, input),
    updateRole: (token: string, roleId: number, patch: unknown): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('rbac:updateRole', token, roleId, patch),
    deleteRole: (token: string, roleId: number): Promise<IpcResult<{ deleted: boolean; id: number }>> =>
      ipcRenderer.invoke('rbac:deleteRole', token, roleId),
    duplicateRole: (token: string, roleId: number, name?: string): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('rbac:duplicateRole', token, roleId, name),
    setRoleActive: (token: string, roleId: number, isActive: boolean): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('rbac:setRoleActive', token, roleId, isActive),
    listUsersForRole: (token: string, roleId: number): Promise<IpcResult<unknown[]>> =>
      ipcRenderer.invoke('rbac:listUsersForRole', token, roleId),
    permissionCatalog: (token: string): Promise<IpcResult<unknown[]>> =>
      ipcRenderer.invoke('rbac:permissionCatalog', token),
    assignableRoles: (token: string): Promise<IpcResult<Array<{ id: number; key: string; name: string }>>> =>
      ipcRenderer.invoke('rbac:assignableRoles', token),
    listPermissions: (
      token: string,
    ): Promise<IpcResult<Array<{ id: number; key: string; description: string | null }>>> =>
      ipcRenderer.invoke('rbac:listPermissions', token),
    assignRole: (
      token: string,
      userId: number,
      roleKey: string,
    ): Promise<IpcResult<{ assigned: boolean }>> =>
      ipcRenderer.invoke('rbac:assignRole', token, userId, roleKey),
  },

  branches: {
    list: (token: string): Promise<IpcResult<unknown[]>> => ipcRenderer.invoke('branches:list', token),
    create: (token: string, input: unknown): Promise<IpcResult<unknown>> => ipcRenderer.invoke('branches:create', token, input),
    update: (token: string, branchId: number, input: unknown): Promise<IpcResult<unknown>> => ipcRenderer.invoke('branches:update', token, branchId, input),
    setActive: (token: string, branchId: number, isActive: boolean): Promise<IpcResult<unknown>> => ipcRenderer.invoke('branches:setActive', token, branchId, isActive),
  },

  features: {
    list: (token: string): Promise<IpcResult<FeatureDefinition[]>> =>
      ipcRenderer.invoke('features:list', token),
    listPresets: (
      token: string,
    ): Promise<IpcResult<Array<{ key: string; name: string; description: string | null }>>> =>
      ipcRenderer.invoke('features:listPresets', token),
    set: (token: string, key: string, enabled: boolean): Promise<IpcResult<FeatureDefinition>> =>
      ipcRenderer.invoke('features:set', token, key, enabled),
    applyPreset: (token: string, presetKey: string): Promise<IpcResult<FeatureDefinition[]>> =>
      ipcRenderer.invoke('features:applyPreset', token, presetKey),
  },

  settings: {
    get: (token: string): Promise<IpcResult<Record<string, unknown>>> =>
      ipcRenderer.invoke('settings:get', token),
    update: (
      token: string,
      changes: Record<string, unknown>,
    ): Promise<IpcResult<Record<string, unknown>>> =>
      ipcRenderer.invoke('settings:update', token, changes),
  },

  audit: {
    list: (token: string, limit?: number): Promise<IpcResult<AuditEntry[]>> =>
      ipcRenderer.invoke('audit:list', token, limit ?? 100),
  },

  backup: {
    create: (token: string): Promise<IpcResult<{
      filePath: string
      sizeBytes: number
      validated: boolean
      createdAt: string
    }>> => ipcRenderer.invoke('backup:create', token),
    list: (token: string): Promise<IpcResult<unknown[]>> => ipcRenderer.invoke('backup:list', token),
    restore: (
      token: string,
      filePath: string,
    ): Promise<IpcResult<{ message: string; restoredAt: string }>> =>
      ipcRenderer.invoke('backup:restore', token, filePath),
  },

  inventory: {
    list: (token: string): Promise<IpcResult<unknown[]>> =>
      ipcRenderer.invoke('inventory:list', token),
    preview: (): Promise<IpcResult<unknown[]>> => ipcRenderer.invoke('inventory:preview'),
    create: (token: string, input: unknown): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('inventory:create', token, input),
    update: (token: string, id: number, input: unknown): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('inventory:update', token, id, input),
    remove: (token: string, id: number): Promise<IpcResult<{ deleted: boolean; id: number }>> =>
      ipcRenderer.invoke('inventory:remove', token, id),
    adjust: (token: string, id: number, input: unknown): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('inventory:adjust', token, id, input),
    movements: (token: string, itemId?: number): Promise<IpcResult<unknown[]>> =>
      ipcRenderer.invoke('inventory:movements', token, itemId),
    restore: (token: string, input: unknown): Promise<IpcResult<{ restored: number; itemId: number }>> =>
      ipcRenderer.invoke('inventory:restore', token, input),
    conversions: (token: string, itemId: number): Promise<IpcResult<unknown[]>> =>
      ipcRenderer.invoke('inventory:conversions', token, itemId),
    setConversion: (token: string, input: unknown): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('inventory:conversion:set', token, input),
    removeConversion: (token: string, itemId: number, unit: string): Promise<IpcResult<{ deleted: boolean }>> =>
      ipcRenderer.invoke('inventory:conversion:remove', token, itemId, unit),
  },

  staff: {
    list: (token: string): Promise<IpcResult<unknown[]>> =>
      ipcRenderer.invoke('staff:list', token),
    preview: (): Promise<IpcResult<unknown[]>> =>
      ipcRenderer.invoke('staff:preview'),
    create: (token: string, input: unknown): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('staff:create', token, input),
    update: (token: string, id: number, input: unknown): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('staff:update', token, id, input),
    remove: (token: string, id: number): Promise<IpcResult<{ deleted: boolean; id: number }>> =>
      ipcRenderer.invoke('staff:remove', token, id),
    branches: (): Promise<IpcResult<unknown[]>> =>
      ipcRenderer.invoke('staff:branches'),
    ensureBranches: (): Promise<IpcResult<unknown[]>> =>
      ipcRenderer.invoke('staff:ensureBranches'),
    positions: {
      list: (token: string): Promise<IpcResult<unknown[]>> =>
        ipcRenderer.invoke('staff:positions', token),
      preview: (): Promise<IpcResult<unknown[]>> =>
        ipcRenderer.invoke('staff:positions:preview'),
      create: (token: string, input: unknown): Promise<IpcResult<unknown>> =>
        ipcRenderer.invoke('staff:position:create', token, input),
      update: (token: string, id: number, input: unknown): Promise<IpcResult<unknown>> =>
        ipcRenderer.invoke('staff:position:update', token, id, input),
      remove: (token: string, id: number): Promise<IpcResult<{ deleted: boolean; id: number }>> =>
        ipcRenderer.invoke('staff:position:remove', token, id),
    },
    availability: {
      list: (token: string): Promise<IpcResult<unknown[]>> =>
        ipcRenderer.invoke('staff:availability:list', token),
      preview: (): Promise<IpcResult<unknown[]>> =>
        ipcRenderer.invoke('staff:availability:preview'),
      create: (token: string, input: unknown): Promise<IpcResult<unknown>> =>
        ipcRenderer.invoke('staff:availability:create', token, input),
      update: (token: string, id: number, input: unknown): Promise<IpcResult<unknown>> =>
        ipcRenderer.invoke('staff:availability:update', token, id, input),
      remove: (token: string, id: number): Promise<IpcResult<{ deleted: boolean; id: number }>> =>
        ipcRenderer.invoke('staff:availability:remove', token, id),
    },
  },

  customers: {
    list: (token: string): Promise<IpcResult<CustomerRecord[]>> =>
      ipcRenderer.invoke('customers:list', token),
    create: (token: string, input: {
      name: string
      phone: string | null
      email: string | null
      notes: string | null
    }): Promise<IpcResult<{ id: number; name: string; phone: string | null; email: string | null; notes: string | null }>> =>
      ipcRenderer.invoke('customers:create', token, input),
    get: (token: string, id: number): Promise<IpcResult<CustomerRecord>> =>
      ipcRenderer.invoke('customers:get', token, id),
    update: (
      token: string,
      id: number,
      input: Partial<{
        name: string
        phone: string | null
        email: string | null
        notes: string | null
      }>,
    ): Promise<IpcResult<CustomerRecord>> =>
      ipcRenderer.invoke('customers:update', token, id, input),
    remove: (token: string, id: number): Promise<IpcResult<{ deleted: boolean }>> =>
      ipcRenderer.invoke('customers:remove', token, id),
  },

  tables: {
    list: (token: string): Promise<IpcResult<TablesSnapshot>> =>
      ipcRenderer.invoke('tables:list', token),
    preview: (): Promise<IpcResult<TablesSnapshot>> =>
      ipcRenderer.invoke('tables:preview'),
    summary: (): Promise<IpcResult<Record<'total' | 'available' | 'occupied' | 'reserved' | 'cleaning', number>>> =>
      ipcRenderer.invoke('tables:summary'),
    create: (token: string, input: unknown): Promise<IpcResult<DiningTableRecord>> =>
      ipcRenderer.invoke('tables:create', token, input),
    update: (token: string, input: unknown): Promise<IpcResult<DiningTableRecord>> =>
      ipcRenderer.invoke('tables:update', token, input),
    delete: (token: string, tableId: number): Promise<IpcResult<{ deleted: boolean }>> =>
      ipcRenderer.invoke('tables:delete', token, tableId),
    setStatus: (
      token: string,
      tableId: number,
      status: string,
    ): Promise<IpcResult<DiningTableRecord>> =>
      ipcRenderer.invoke('tables:setStatus', token, tableId, status),
    saveLayout: (
      token: string,
      positions: Array<{ id: number; x: number; y: number; width: number; height: number }>,
    ): Promise<IpcResult<DiningTableRecord[]>> =>
      ipcRenderer.invoke('tables:saveLayout', token, positions),
    createZone: (token: string, input: unknown): Promise<IpcResult<ZoneRecord>> =>
      ipcRenderer.invoke('tables:createZone', token, input),
    updateZone: (token: string, input: unknown): Promise<IpcResult<ZoneRecord>> =>
      ipcRenderer.invoke('tables:updateZone', token, input),
    deleteZone: (token: string, zoneId: number): Promise<IpcResult<{ deleted: boolean }>> =>
      ipcRenderer.invoke('tables:deleteZone', token, zoneId),
    archiveZone: (token: string, zoneId: number, archived: boolean): Promise<IpcResult<ZoneRecord>> =>
      ipcRenderer.invoke('tables:archiveZone', token, zoneId, archived),
    assignWaiter: (
      token: string,
      tableId: number,
      userId: number | null,
    ): Promise<IpcResult<DiningTableRecord>> =>
      ipcRenderer.invoke('tables:assignWaiter', token, tableId, userId),
    assignZoneWaiter: (
      token: string,
      zoneId: number,
      userId: number | null,
    ): Promise<IpcResult<{ zoneId: number; userId: number | null; tablesUpdated: number }>> =>
      ipcRenderer.invoke('tables:assignZoneWaiter', token, zoneId, userId),
    setGuests: (
      token: string,
      tableId: number,
      guests: number,
    ): Promise<IpcResult<DiningTableRecord>> =>
      ipcRenderer.invoke('tables:setGuests', token, tableId, guests),
    seatGuests: (
      token: string,
      tableId: number,
      guests: number,
    ): Promise<IpcResult<DiningTableRecord>> =>
      ipcRenderer.invoke('tables:seatGuests', token, tableId, guests),

    reservations: {
      create: (token: string, input: unknown): Promise<IpcResult<ReservationRecord>> =>
        ipcRenderer.invoke('reservations:create', token, input),
      update: (token: string, input: unknown): Promise<IpcResult<ReservationRecord>> =>
        ipcRenderer.invoke('reservations:update', token, input),
      assign: (
        token: string,
        reservationId: number,
        tableId: number,
      ): Promise<IpcResult<ReservationRecord>> =>
        ipcRenderer.invoke('reservations:assign', token, reservationId, tableId),
      checkIn: (token: string, reservationId: number): Promise<IpcResult<ReservationRecord>> =>
        ipcRenderer.invoke('reservations:checkIn', token, reservationId),
      seat: (token: string, reservationId: number): Promise<IpcResult<ReservationRecord>> =>
        ipcRenderer.invoke('reservations:seat', token, reservationId),
      complete: (token: string, reservationId: number): Promise<IpcResult<ReservationRecord>> =>
        ipcRenderer.invoke('reservations:complete', token, reservationId),
      cancel: (token: string, reservationId: number): Promise<IpcResult<ReservationRecord>> =>
        ipcRenderer.invoke('reservations:cancel', token, reservationId),
    },

    orders: {
      open: (token: string, input: unknown): Promise<IpcResult<TableOrderRecord>> =>
        ipcRenderer.invoke('tableOrders:open', token, input),
      advance: (
        token: string,
        orderId: number,
        status: string,
        reason?: string,
      ): Promise<IpcResult<TableOrderRecord>> =>
        ipcRenderer.invoke('tableOrders:advance', token, orderId, status, reason),
      reopen: (token: string, orderId: number): Promise<IpcResult<TableOrderRecord>> =>
        ipcRenderer.invoke('tableOrders:reopen', token, orderId),
      applyCharges: (token: string, orderId: number): Promise<IpcResult<TableOrderRecord>> =>
        ipcRenderer.invoke('tableOrders:applyCharges', token, orderId),
      addLine: (token: string, orderId: number, line: unknown): Promise<IpcResult<TableOrderRecord>> =>
        ipcRenderer.invoke('tableOrders:addLine', token, orderId, line),
      updateLine: (
        token: string,
        orderId: number,
        lineId: number,
        patch: unknown,
      ): Promise<IpcResult<TableOrderRecord>> =>
        ipcRenderer.invoke('tableOrders:updateLine', token, orderId, lineId, patch),
      removeLine: (token: string, orderId: number, lineId: number): Promise<IpcResult<TableOrderRecord>> =>
        ipcRenderer.invoke('tableOrders:removeLine', token, orderId, lineId),
      sendToKitchen: (
        token: string,
        orderId: number,
        stockOverride?: unknown,
      ): Promise<IpcResult<TableOrderRecord>> =>
        ipcRenderer.invoke('tableOrders:sendToKitchen', token, orderId, stockOverride),
      sendFromPos: (token: string, input: unknown): Promise<IpcResult<TableOrderRecord>> =>
        ipcRenderer.invoke('tableOrders:sendFromPos', token, input),
      setLineStatus: (
        token: string,
        orderId: number,
        lineId: number,
        status: 'preparing' | 'ready' | 'served',
      ): Promise<IpcResult<TableOrderRecord>> =>
        ipcRenderer.invoke('tableOrders:setLineStatus', token, orderId, lineId, status),
      cancelLine: (
        token: string,
        orderId: number,
        lineId: number,
        reason: string,
      ): Promise<IpcResult<TableOrderRecord>> =>
        ipcRenderer.invoke('tableOrders:cancelLine', token, orderId, lineId, reason),
      setNote: (token: string, orderId: number, note: string | null): Promise<IpcResult<TableOrderRecord>> =>
        ipcRenderer.invoke('tableOrders:setNote', token, orderId, note),
      settle: (token: string, orderId: number): Promise<IpcResult<TableOrderRecord>> =>
        ipcRenderer.invoke('tableOrders:settle', token, orderId),
      recordPayment: (
        token: string,
        orderId: number,
        payment: unknown,
      ): Promise<IpcResult<TableOrderRecord>> =>
        ipcRenderer.invoke('tableOrders:recordPayment', token, orderId, payment),
      requestBill: (token: string, orderId: number): Promise<IpcResult<TableOrderRecord>> =>
        ipcRenderer.invoke('tableOrders:requestBill', token, orderId),
      sendToKds: (token: string, orderId: number): Promise<IpcResult<{ ticketId: number; orderNumber: string }>> =>
        ipcRenderer.invoke('kds:sendOrder', token, { orderId }),
    },

    transfer: (
      token: string,
      sourceTableId: number,
      destinationTableId: number,
    ): Promise<IpcResult<TableOrderRecord>> =>
      ipcRenderer.invoke('tables:transfer', token, sourceTableId, destinationTableId),
    merge: (
      token: string,
      primaryTableId: number,
      tableIds: number[],
    ): Promise<IpcResult<TableOrderRecord>> =>
      ipcRenderer.invoke('tables:merge', token, primaryTableId, tableIds),
    splitBill: (
      token: string,
      orderId: number,
      splits: unknown,
    ): Promise<IpcResult<BillSplitRecord[]>> =>
      ipcRenderer.invoke('tables:splitBill', token, orderId, splits),
    printBill: (token: string, orderId: number): Promise<IpcResult<TableOrderRecord>> =>
      ipcRenderer.invoke('tableOrders:printBill', token, orderId),
    unmerge: (token: string, mergeId: number): Promise<IpcResult<UnmergeResult>> =>
      ipcRenderer.invoke('tables:unmerge', token, mergeId),
  },

  pos: {
    createSale: (token: string, input: unknown): Promise<IpcResult<PosSaleRecord>> =>
      ipcRenderer.invoke('pos:createSale', token, input),
    listSales: (token: string, limit?: number): Promise<IpcResult<PosSaleRecord[]>> =>
      ipcRenderer.invoke('pos:listSales', token, limit),
    getSale: (token: string, id: number): Promise<IpcResult<PosSaleRecord>> =>
      ipcRenderer.invoke('pos:getSale', token, id),
  },

  refunds: {
    create: (
      token: string,
      input: {
        saleId?: number
        orderId?: number
        amount?: number
        reason: string
        refundPaymentMethod?: string
        payoutShiftId?: number
        idempotencyKey?: string
      },
    ): Promise<IpcResult<RefundRecord>> => ipcRenderer.invoke('refunds:create', token, input),
    list: (
      token: string,
      filter?: { saleId?: number; orderId?: number },
    ): Promise<IpcResult<RefundRecord[]>> => ipcRenderer.invoke('refunds:list', token, filter),
  },

  menu: {
    categories: (token?: string | null): Promise<IpcResult<unknown[]>> =>
      ipcRenderer.invoke('menu:categories', token ?? null),
    products: (token?: string | null): Promise<IpcResult<unknown[]>> =>
      ipcRenderer.invoke('menu:products', token ?? null),
    createCategory: (token: string, input: unknown): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('menu:createCategory', token, input),
    updateCategory: (token: string, id: number, input: unknown): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('menu:updateCategory', token, id, input),
    archiveCategory: (token: string, id: number, archived: boolean): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('menu:archiveCategory', token, id, archived),
    createProduct: (token: string, input: unknown): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('menu:createProduct', token, input),
    updateProduct: (token: string, id: number, input: unknown): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('menu:updateProduct', token, id, input),
    archiveProduct: (token: string, id: number, archived: boolean): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('menu:archiveProduct', token, id, archived),
    setSoldOut: (token: string, id: number, isSoldOut: boolean): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('menu:setSoldOut', token, id, isSoldOut),
    setPriceOverride: (token: string, id: number, price: number | null): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('menu:setPriceOverride', token, id, price),
    searchImages: (token: string, query: string): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('menu:searchImages', token, query),
    fetchImage: (token: string, url: string): Promise<IpcResult<unknown>> =>
      ipcRenderer.invoke('menu:fetchImage', token, url),
  },

  policies: {
    list: (token?: string | null): Promise<IpcResult<unknown[]>> =>
      ipcRenderer.invoke('policies:list', token ?? null),
  },

  sync: {
    status: (): Promise<IpcResult<SyncStatus>> => ipcRenderer.invoke('sync:status'),
    connect: (
      token: string,
      input: { serverUrl: string; code: string },
    ): Promise<IpcResult<SyncStatus>> => ipcRenderer.invoke('sync:connect', token, input),
    disconnect: (token: string): Promise<IpcResult<SyncStatus>> =>
      ipcRenderer.invoke('sync:disconnect', token),
    enable: (token: string): Promise<IpcResult<SyncStatus>> =>
      ipcRenderer.invoke('sync:enable', token),
    disable: (token: string): Promise<IpcResult<SyncStatus>> =>
      ipcRenderer.invoke('sync:disable', token),
    now: (token: string): Promise<IpcResult<SyncStatus>> => ipcRenderer.invoke('sync:now', token),
    checkConnection: (): Promise<IpcResult<{ status: 'connected' | 'disconnected' | 'checking' | 'not-configured'; serverUrl: string | null }>> =>
      ipcRenderer.invoke('sync:checkConnection'),
    onApplied: (callback: () => void): (() => void) => {
      const listener = () => callback()
      ipcRenderer.on('sync:applied', listener)
      return () => ipcRenderer.removeListener('sync:applied', listener)
    },
  },

  printer: {
    printReceipt: (input: {
      paperWidth: '58' | '80'
      heightMm: number
    }): Promise<IpcResult<{ printed: boolean; reason: string | null; paperWidth: '58' | '80'; heightMm: number }>> =>
      ipcRenderer.invoke('printer:printReceipt', input),
  },

  delivery: {
    selectPlatform: (): Promise<IpcResult<{ platforms: Array<{ key: string; name: string }> }>> =>
      ipcRenderer.invoke('delivery:selectPlatform'),
    receiveOrder: (
      token: string,
      platform: string,
      externalOrderId: string,
      orderData: unknown,
    ): Promise<IpcResult<{ orderId: number; orderNo: string; platform: string; externalOrderId: string }>> =>
      ipcRenderer.invoke('delivery:receiveOrder', token, { platform, externalOrderId, orderData }),
    acceptOrder: (token: string, orderId: number): Promise<IpcResult<{ orderAccepted: boolean; kioskTicketSent: boolean; ticketId: number }>> =>
      ipcRenderer.invoke('delivery:acceptOrder', token, orderId),
    rejectOrder: (token: string, orderId: unknown, reason?: string) =>
      ipcRenderer.invoke('delivery:rejectOrder', token, orderId, reason ?? ''),
    getIncomingOrders: (token: string): Promise<IpcResult<{ incomingOrders: Array<{
      id: number
      orderNo: string
      platform: string
      externalOrderId: string
      platformOrderTotal: number
      platformPaymentStatus: string
      status: string
      createdAt: string
      lines: { name: string; quantity: number }[]
    }> }>> => ipcRenderer.invoke('delivery:getIncomingOrders', token),
    getOrdersByPlatform: (token: string, platform: string) =>
      ipcRenderer.invoke('delivery:getOrdersByPlatform', token, platform),
    updateStatus: (token: string, orderId: number, newStatus: string) =>
      ipcRenderer.invoke('delivery:updateStatus', token, { orderId, newStatus }),
  },

  reports: {
    sales: (token: string, filter: unknown) =>
      ipcRenderer.invoke('reports:sales', token, filter),
    summary: (token: string, filter: unknown) =>
      ipcRenderer.invoke('reports:sales:summary', token, filter),
    paymentMethods: (token: string, filter: unknown) =>
      ipcRenderer.invoke('reports:sales:payment-methods', token, filter),
    cashiers: (token: string, filter: unknown) =>
      ipcRenderer.invoke('reports:sales:cashiers', token, filter),
    topProducts: (token: string, filter: unknown) =>
      ipcRenderer.invoke('reports:sales:top-products', token, filter),
    categories: (token: string, filter: unknown) =>
      ipcRenderer.invoke('reports:sales:categories', token, filter),
    dailyTrend: (token: string, filter: unknown) =>
      ipcRenderer.invoke('reports:sales:daily-trend', token, filter),
    branches: (token: string, filter: unknown) =>
      ipcRenderer.invoke('reports:sales:branches', token, filter),
  },

  cash: {
    openShift: (token: string, input: { openingCashCents: number; note?: string; branchId?: number }) =>
      ipcRenderer.invoke('cash:openShift', token, input),
    closeShift: (token: string, input: { actualCashCents: number; note?: string; branchId?: number }) =>
      ipcRenderer.invoke('cash:closeShift', token, input),
    closeShiftById: (
      token: string,
      input: { shiftId: number; actualCashCents: number; note?: string },
    ) => ipcRenderer.invoke('cash:closeShiftById', token, input),
    reviewShift: (
      token: string,
      input: { shiftId: number; reviewStatus: 'pending' | 'accepted' | 'resolved'; note?: string },
    ) => ipcRenderer.invoke('cash:reviewShift', token, input),
    getActiveShift: (token: string, branchId?: number) =>
      ipcRenderer.invoke('cash:getActiveShift', token, branchId),
    getShift: (token: string, shiftId: number) =>
      ipcRenderer.invoke('cash:getShift', token, shiftId),
    listShifts: (token: string, branchId?: number) =>
      ipcRenderer.invoke('cash:listShifts', token, branchId),
    recordCashMovement: (token: string, input: {
      shiftId: number
      movementType: string
      amountCents: number
      sourceType?: string | null
      sourceId?: string | null
      reason?: string
    }) => ipcRenderer.invoke('cash:recordCashMovement', token, input),
    getShiftCashSummary: (token: string, shiftId: number) =>
      ipcRenderer.invoke('cash:getShiftCashSummary', token, shiftId),
    expectedCashForShift: (token: string, shiftId: number) =>
      ipcRenderer.invoke('cash:expectedCashForShift', token, shiftId),
  },
})

// Keep a single erased type for renderer helpers that only need the customer shape.
export type { CustomerRecord }