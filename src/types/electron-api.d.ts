import type {
  BillSplitRecord,
  CustomerRecord,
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
  branchIds?: number[]
}

export interface PublicUser {
  id: number
  username: string
  fullName: string
  email?: string | null
  roles: string[]
  isActive: boolean
  origin?: 'branch' | 'head_office'
  renameRequired?: boolean
  pendingUsername?: string | null
  branchId?: number | null
  branchName?: string | null
  positionId?: number | null
  positionName?: string | null
  phone?: string
  employeeId?: string | null
  employmentStatus?: string
  createdAt?: string
}

export interface BranchView {
  id: number
  uid: string | null
  name: string
  code: string
  address: string
  phone: string
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface RoleDetail extends RoleInfo {
  description: string | null
  isSystem: boolean
  isActive: boolean
  permissionKeys: string[]
  userCount: number
}

export interface PermissionCatalogGroup {
  key: string
  label: string
  permissions: Array<{ key: string; description: string }>
}

export interface RoleInputPayload {
  key?: string
  name: string
  description?: string
  permissionKeys?: string[]
  isActive?: boolean
}

export interface EmployeeInputPayload {
  username?: string
  fullName: string
  email?: string
  phone?: string
  employeeId?: string
  employmentStatus?: string
  branchId?: number
  password?: string
  roleKeys?: string[]
}

export interface PinUser {
  id: number
  fullName: string
  roles: string[]
  hasPin: boolean
}

export interface DeviceRecord {
  id: number
  name: string
  status: 'pending' | 'active' | 'revoked'
  pairedAt: string | null
  lastSeenAt: string | null
  createdAt: string
}

export interface KitchenLineRecord {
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

export interface KitchenTicketRecord {
  orderId: number
  orderNo: string
  tableName: string | null
  customerName: string | null
  orderType: string
  note: string | null
  createdAt: string
  lines: KitchenLineRecord[]
}

export interface OperationsSnapshot {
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

export interface MenuCategory {
  id: number
  uid: string | null
  key: string
  name: string
  description: string | null
  sortOrder: number
  isArchived: boolean
  origin: 'head_office' | 'local'
  createdAt: string
  updatedAt: string
}

export interface MenuProduct {
  id: number
  uid: string
  sku: string
  code: string
  name: string
  description: string
  categoryId: number
  categoryKey: string
  categoryLabel: string
  price: number
  basePrice: number
  effectivePrice: number
  priceOverride: number | null
  costPrice: number
  image: string
  imageRef: string | null
  badge: string | null
  tags: string[]
  modifiers: string[]
  station: string
  taxGroup: string
  recipe: Array<{ inventoryItemId: number; name: string; unit: string; quantity: number }>
  variants: Array<{ id: number; name: string; priceDelta: number; sortOrder: number }>
  optionGroups: Array<{
    id: number
    name: string
    minSelect: number
    maxSelect: number
    choices: Array<{ id: number; name: string; priceDelta: number }>
  }>
  isAvailable: boolean
  isSoldOut: boolean
  stockTracked: boolean
  stockQty: number
  isArchived: boolean
  origin: 'head_office' | 'local'
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface MenuImageSearchResult {
  id: string
  title: string
  thumbnailUrl: string
  imageUrl: string
  license: string
  licenseVersion: string
  creator: string
  landingUrl: string
  source: string
}

export interface MenuImageFetchResult {
  dataUrl: string
  mime: string
  bytes: number
}

export interface PolicyView {
  key: string
  label: string
  description: string
  defaultEnabled: boolean
  enabled: boolean
  source: 'branch' | 'default' | 'unconnected'
  lockedByHeadOffice: boolean
}

export interface AuditEntry {
  id: number
  userId: number | null
  actorName?: string | null
  branchId?: number | null
  branchName?: string | null
  action: string
  module: string
  recordRef: string | null
  before: unknown
  after: unknown
  context?: unknown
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

export interface RefundRecord {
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

export interface InventoryMovementRecord {
  id: number
  inventoryItemId: number
  inventoryItemName: string
  inventoryItemUnit: string
  branchId: number | null
  movementType:
    | 'SALE_DEDUCTION'
    | 'STOCK_RESTORATION'
    | 'MANUAL_ADJUSTMENT'
    | 'PURCHASE_RECEIVED'
    | 'WASTE'
    | 'SPOILAGE'
  quantity: number
  balanceAfter: number
  sourceType: string | null
  sourceId: string | null
  sourceLineId: number | null
  reversesMovementId: number | null
  userId: number | null
  reason: string
  createdAt: string
}

export interface InventoryUnitConversionRecord {
  id: number
  inventoryItemId: number
  unit: string
  factorNum: number
  factorDen: number
}

export interface PositionRecord {
  id: number
  uid: string | null
  name: string
  description: string
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface PositionInput {
  name: string
  description: string
  sortOrder: number
}

export interface StaffRecord {
  id: number
  uid: string | null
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

export interface StaffInput {
  name: string
  email: string | null
  phone: string
  positionId: number | null
  branch: string
  branchId: number | null
  active: boolean
}

export interface BranchRecord {
  id: number
  uid: string | null
  name: string
  code: string
  createdAt: string
  updatedAt: string
}

export interface AvailabilityRecord {
  id: number
  uid: string | null
  staffId: number
  staffName: string | null
  dayOfWeek: number
  startTime: string
  endTime: string
  createdAt: string
  updatedAt: string
}

export interface AvailabilityInput {
  staffId: number
  dayOfWeek: number
  startTime: string
  endTime: string
}

export interface SyncStatus {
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
    /** Return the saved session after the main process validates it, or null when there is none. */
    restore(): Promise<IpcResult<{ token: string; identity: AuthIdentity } | null>>
    listUsers(token: string): Promise<IpcResult<PublicUser[]>>
    createUser(
      token: string,
      input: { username: string; fullName: string; email?: string; phone?: string; employeeId?: string; employmentStatus?: string; branchId?: number; positionId?: number; password: string; roleKeys: string[] },
    ): Promise<IpcResult<PublicUser>>
    updateUser(
      token: string,
      userId: number,
      input: { fullName?: string; email?: string; phone?: string; employeeId?: string; employmentStatus?: string; branchId?: number; positionId?: number; roleKeys?: string[] },
    ): Promise<IpcResult<PublicUser>>
    resetPassword(token: string, userId: number, newPassword: string): Promise<IpcResult<{ reset: boolean; userId: number }>>
    setUserActive(
      token: string,
      userId: number,
      isActive: boolean,
    ): Promise<IpcResult<PublicUser>>
    listPinUsers(): Promise<IpcResult<PinUser[]>>
    loginPin(
      userId: number,
      pin: string,
    ): Promise<IpcResult<{ token: string; identity: AuthIdentity; mustChangePin: boolean }>>
    setPin(
      token: string,
      userId: number,
      pin: string,
    ): Promise<IpcResult<{ userId: number; mustChangePin: boolean }>>
    changePin(
      token: string,
      currentPin: string,
      newPin: string,
    ): Promise<IpcResult<{ changed: boolean }>>
    unlockUser(
      targetUserId: number,
      managerUserId: number,
      managerPin: string,
    ): Promise<IpcResult<{ unlocked: boolean; userId: number }>>
  }
  devices: {
    createPairingCode(
      token: string,
      name: string,
    ): Promise<IpcResult<{ deviceId: number; code: string; expiresAt: string }>>
    pair(code: string): Promise<IpcResult<DeviceRecord>>
    list(token: string): Promise<IpcResult<DeviceRecord[]>>
    revoke(token: string, id: number): Promise<IpcResult<DeviceRecord>>
  }
  kitchen: {
    board(token: string): Promise<IpcResult<KitchenTicketRecord[]>>
    advance(
      token: string,
      orderId: number,
      action: 'start' | 'ready' | 'served' | 'undo',
    ): Promise<IpcResult<KitchenTicketRecord>>
  }
  operations: {
    snapshot(token: string): Promise<IpcResult<OperationsSnapshot>>
  }
  rbac: {
    listRoles(token: string): Promise<IpcResult<RoleInfo[]>>
    listRolesDetailed(token: string): Promise<IpcResult<RoleDetail[]>>
    getRole(token: string, roleId: number): Promise<IpcResult<RoleDetail>>
    createRole(token: string, input: RoleInputPayload): Promise<IpcResult<RoleDetail>>
    updateRole(token: string, roleId: number, patch: Partial<RoleInputPayload>): Promise<IpcResult<RoleDetail>>
    deleteRole(token: string, roleId: number): Promise<IpcResult<{ deleted: boolean; id: number }>>
    duplicateRole(token: string, roleId: number, name?: string): Promise<IpcResult<RoleDetail>>
    setRoleActive(token: string, roleId: number, isActive: boolean): Promise<IpcResult<RoleDetail>>
    listUsersForRole(token: string, roleId: number): Promise<IpcResult<Array<{ id: number; username: string; fullName: string; isActive: boolean; branchId: number | null }>>>
    permissionCatalog(token: string): Promise<IpcResult<PermissionCatalogGroup[]>>
    assignableRoles(token: string): Promise<IpcResult<RoleInfo[]>>
    listPermissions(token: string): Promise<IpcResult<PermissionInfo[]>>
    assignRole(
      token: string,
      userId: number,
      roleKey: string,
    ): Promise<IpcResult<{ assigned: boolean }>>
  }
  branches: {
    list(token: string): Promise<IpcResult<BranchView[]>>
    create(token: string, input: { name: string; code: string; address?: string; phone?: string }): Promise<IpcResult<BranchView>>
    update(token: string, branchId: number, input: { name?: string; code?: string; address?: string; phone?: string }): Promise<IpcResult<BranchView>>
    setActive(token: string, branchId: number, isActive: boolean): Promise<IpcResult<BranchView>>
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
    summary(): Promise<IpcResult<Record<'total' | 'available' | 'occupied' | 'reserved' | 'cleaning', number>>>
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
    seatGuests(token: string, tableId: number, guests: number): Promise<IpcResult<DiningTableRecord>>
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
      advance(token: string, orderId: number, status: string, reason?: string): Promise<IpcResult<TableOrderRecord>>
      reopen(token: string, orderId: number): Promise<IpcResult<TableOrderRecord>>
      applyCharges(token: string, orderId: number): Promise<IpcResult<TableOrderRecord>>
      addLine(token: string, orderId: number, line: unknown): Promise<IpcResult<TableOrderRecord>>
      updateLine(token: string, orderId: number, lineId: number, patch: unknown): Promise<IpcResult<TableOrderRecord>>
      removeLine(token: string, orderId: number, lineId: number): Promise<IpcResult<TableOrderRecord>>
      sendToKitchen(
      token: string,
      orderId: number,
      stockOverride?: unknown,
    ): Promise<IpcResult<TableOrderRecord>>
      sendFromPos(token: string, input: unknown): Promise<IpcResult<TableOrderRecord>>
      setLineStatus(
        token: string,
        orderId: number,
        lineId: number,
        status: 'preparing' | 'ready' | 'served',
      ): Promise<IpcResult<TableOrderRecord>>
      cancelLine(
        token: string,
        orderId: number,
        lineId: number,
        reason: string,
      ): Promise<IpcResult<TableOrderRecord>>
      setNote(token: string, orderId: number, note: string | null): Promise<IpcResult<TableOrderRecord>>
      settle(token: string, orderId: number): Promise<IpcResult<TableOrderRecord>>
      recordPayment(token: string, orderId: number, payment: unknown): Promise<IpcResult<TableOrderRecord>>
      requestBill(token: string, orderId: number): Promise<IpcResult<TableOrderRecord>>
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
    adjust(token: string, id: number, input: unknown): Promise<IpcResult<InventoryItemRecord>>
    movements(token: string, itemId?: number): Promise<IpcResult<InventoryMovementRecord[]>>
    restore(token: string, input: unknown): Promise<IpcResult<{ restored: number; itemId: number }>>
    conversions(token: string, itemId: number): Promise<IpcResult<InventoryUnitConversionRecord[]>>
    setConversion(token: string, input: unknown): Promise<IpcResult<InventoryUnitConversionRecord>>
    removeConversion(token: string, itemId: number, unit: string): Promise<IpcResult<{ deleted: boolean }>>
  }
  customers: {
    list(token: string): Promise<IpcResult<CustomerRecord[]>>
    create(token: string, input: { name: string; phone: string | null; email: string | null; notes: string | null }): Promise<IpcResult<{ id: number; name: string; phone: string | null; email: string | null; notes: string | null; orderCount: number; lastOrderAt: string | null }>>
    get(token: string, id: number): Promise<IpcResult<CustomerRecord>>
    update(token: string, id: number, input: Partial<{ name: string; phone: string | null; email: string | null; notes: string | null }>): Promise<IpcResult<CustomerRecord>>
    remove(token: string, id: number): Promise<IpcResult<{ deleted: boolean }>>
  }
  staff: {
    list(token: string): Promise<IpcResult<StaffRecord[]>>
    preview(): Promise<IpcResult<StaffRecord[]>>
    create(token: string, input: unknown): Promise<IpcResult<StaffRecord>>
    update(token: string, id: number, input: unknown): Promise<IpcResult<StaffRecord>>
    remove(token: string, id: number): Promise<IpcResult<{ deleted: boolean; id: number }>>
    branches(): Promise<IpcResult<BranchRecord[]>>
    ensureBranches(): Promise<IpcResult<BranchRecord[]>>
    positions: {
      list(token: string): Promise<IpcResult<PositionRecord[]>>
      preview(): Promise<IpcResult<PositionRecord[]>>
      create(token: string, input: unknown): Promise<IpcResult<PositionRecord>>
      update(token: string, id: number, input: unknown): Promise<IpcResult<PositionRecord>>
      remove(token: string, id: number): Promise<IpcResult<{ deleted: boolean; id: number }>>
    }
    availability: {
      list(token: string): Promise<IpcResult<AvailabilityRecord[]>>
      preview(): Promise<IpcResult<AvailabilityRecord[]>>
      create(token: string, input: unknown): Promise<IpcResult<AvailabilityRecord>>
      update(token: string, id: number, input: unknown): Promise<IpcResult<AvailabilityRecord>>
      remove(token: string, id: number): Promise<IpcResult<{ deleted: boolean; id: number }>>
    }
  }
  pos: {
    createSale(token: string, input: unknown): Promise<IpcResult<PosSaleRecord>>
    listSales(token: string, limit?: number): Promise<IpcResult<PosSaleRecord[]>>
    getSale(token: string, id: number): Promise<IpcResult<PosSaleRecord>>
  }
  refunds: {
    create(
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
    ): Promise<IpcResult<RefundRecord>>
    list(
      token: string,
      filter?: { saleId?: number; orderId?: number },
    ): Promise<IpcResult<RefundRecord[]>>
  }
  menu: {
    categories(token?: string | null): Promise<IpcResult<MenuCategory[]>>
    products(token?: string | null): Promise<IpcResult<MenuProduct[]>>
    createCategory(token: string, input: unknown): Promise<IpcResult<MenuCategory>>
    updateCategory(token: string, id: number, input: unknown): Promise<IpcResult<MenuCategory>>
    archiveCategory(token: string, id: number, archived: boolean): Promise<IpcResult<MenuCategory>>
    createProduct(token: string, input: unknown): Promise<IpcResult<MenuProduct>>
    updateProduct(token: string, id: number, input: unknown): Promise<IpcResult<MenuProduct>>
    archiveProduct(token: string, id: number, archived: boolean): Promise<IpcResult<MenuProduct>>
    setSoldOut(token: string, id: number, isSoldOut: boolean): Promise<IpcResult<MenuProduct>>
    setPriceOverride(token: string, id: number, price: number | null): Promise<IpcResult<MenuProduct>>
    searchImages(token: string, query: string): Promise<IpcResult<MenuImageSearchResult[]>>
    fetchImage(token: string, url: string): Promise<IpcResult<MenuImageFetchResult>>
  }
  policies: {
    list(token?: string | null): Promise<IpcResult<PolicyView[]>>
  }
  sync: {
    status(): Promise<IpcResult<SyncStatus>>
    connect(token: string, input: { serverUrl: string; code: string }): Promise<IpcResult<SyncStatus>>
    disconnect(token: string): Promise<IpcResult<SyncStatus>>
    enable(token: string): Promise<IpcResult<SyncStatus>>
    disable(token: string): Promise<IpcResult<SyncStatus>>
    now(token: string): Promise<IpcResult<SyncStatus>>
    checkConnection(): Promise<IpcResult<{ status: 'connected' | 'disconnected' | 'checking' | 'not-configured'; serverUrl: string | null }>>
    onApplied(callback: () => void): () => void
  }
  printer: {
    printReceipt(input: {
      paperWidth: '58' | '80'
      heightMm: number
    }): Promise<IpcResult<{ printed: boolean; reason: string | null; paperWidth: '58' | '80'; heightMm: number }>>
  }
  reports: {
    sales(token: string, filter: unknown): Promise<IpcResult<SalesReport>>
    summary(token: string, filter: unknown): Promise<IpcResult<SalesSummary>>
    paymentMethods(token: string, filter: unknown): Promise<IpcResult<PaymentMethodBreakdown[]>>
    cashiers(token: string, filter: unknown): Promise<IpcResult<CashierPerformance[]>>
    topProducts(token: string, filter: unknown): Promise<IpcResult<TopSellingProduct[]>>
    categories(token: string, filter: unknown): Promise<IpcResult<CategoryPerformance[]>>
    dailyTrend(token: string, filter: unknown): Promise<IpcResult<DailySalesTrend[]>>
    branches(token: string, filter: unknown): Promise<IpcResult<BranchPerformance[]>>
  }
  cash: {
    openShift(
      token: string,
      input: { openingCashCents: number; note?: string; branchId?: number },
    ): Promise<IpcResult<CashShiftRecord>>
    closeShift(
      token: string,
      input: { actualCashCents: number; note?: string; branchId?: number },
    ): Promise<IpcResult<CashShiftRecord>>
    closeShiftById(
      token: string,
      input: { shiftId: number; actualCashCents: number; note?: string },
    ): Promise<IpcResult<CashShiftRecord>>
    reviewShift(
      token: string,
      input: { shiftId: number; reviewStatus: 'pending' | 'accepted' | 'resolved'; note?: string },
    ): Promise<IpcResult<CashShiftRecord>>
    getActiveShift(token: string, branchId?: number): Promise<IpcResult<CashShiftRecord | null>>
    getShift(token: string, shiftId: number): Promise<IpcResult<CashShiftRecord | null>>
    listShifts(token: string, branchId?: number): Promise<IpcResult<CashShiftRecord[]>>
    recordCashMovement(token: string, input: {
      shiftId: number
      movementType: string
      amountCents: number
      sourceType?: string | null
      sourceId?: string | null
      reason?: string
    }): Promise<IpcResult<CashMovementRecord>>
    getShiftCashSummary(token: string, shiftId: number): Promise<IpcResult<ShiftCashSummary>>
    expectedCashForShift(token: string, shiftId: number): Promise<IpcResult<number>>
  }
}

export interface SalesReport {
  summary: SalesSummary
  paymentMethodBreakdown: PaymentMethodBreakdown[]
  cashierPerformance: CashierPerformance[]
  topSellingProducts: TopSellingProduct[]
  categoryPerformance: CategoryPerformance[]
  dailySalesTrend: DailySalesTrend[]
  branchPerformance: BranchPerformance[]
  transactions: SalesReportRow[]
}

export interface SalesReportRow {
  source: 'pos' | 'table'
  id: number
  receiptNo: string
  orderType: string
  paymentMethod: string
  paymentStatus: string
  cashierUserId: number | null
  cashierName: string | null
  branchId: number | null
  branchName: string | null
  grossCents: number
  discountsCents: number
  taxCents: number
  serviceChargeCents: number
  refundedCents: number
  netCents: number
  createdAt: string
}

export interface SalesSummary {
  grossSalesCents: number
  discountsCents: number
  netSalesCents: number
  refundsCents: number
  taxCents: number
  serviceChargeCents: number
  orderCount: number
  averageOrderValueCents: number
}

export interface PaymentMethodBreakdown {
  paymentMethod: string
  orderCount: number
  grossCents: number
  netCents: number
  refundedCents: number
  payoutCents: number
}

export interface CashierPerformance {
  cashierName: string
  cashierUserId: number | null
  orderCount: number
  grossCents: number
  netCents: number
  refundedCents: number
}

export interface TopSellingProduct {
  productId: string | null
  productName: string
  quantitySold: number
  grossCents: number
  netCents: number
}

export interface CategoryPerformance {
  categoryId: number | null
  categoryName: string
  quantitySold: number
  grossCents: number
  netCents: number
}

export interface DailySalesTrend {
  date: string
  grossCents: number
  netCents: number
  orderCount: number
}

export interface BranchPerformance {
  branchId: number
  branchName: string
  branchCode: string | null
  orderCount: number
  grossCents: number
  netCents: number
  refundedCents: number
}

export interface CashShiftRecord {
  id: number
  shiftNo: string
  cashierUserId: number
  cashierName: string
  branchId: number
  status: 'open' | 'closed'
  openedAt: string
  closedAt: string | null
  openingCashCents: number
  expectedCashCents: number
  actualCashCents: number | null
  discrepancyCents: number | null
  closedBy: number | null
  closeNote: string | null
  reviewStatus: 'pending' | 'accepted' | 'resolved'
  reviewedBy: number | null
  reviewedAt: string | null
  reviewNote: string | null
}

export interface CashMovementRecord {
  id: number
  shiftId: number
  movementType: string
  amountCents: number
  balanceAfterCents: number
  sourceType: string | null
  sourceId: string | null
  reason: string
  createdBy: number
  createdAt: string
}

export interface ShiftCashSummary {
  shift: CashShiftRecord | null
  openingCashCents: number
  cashSalesCents: number
  cashPosSalesCents: number
  cashTableSalesCents: number
  cashInCents: number
  floatTopUpCents: number
  cashOutCents: number
  refundPayoutCents: number
  adjustmentsCents: number
  expectedCashCents: number
  actualCashCents: number | null
  discrepancyCents: number | null
  movementCount: number
}

declare global {
  interface Window {
    electronAPI?: ElectronApi
  }
}
