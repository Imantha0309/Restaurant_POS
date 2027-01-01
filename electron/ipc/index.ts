import { ipcMain } from 'electron'
import { createHmac, timingSafeEqual } from 'node:crypto'

import { getPlatform } from '../platform/runtime'
import {
  changePin,
  createUser,
  listPinUsers,
  listUsers,
  login,
  loginWithPin,
  logout as logoutSession,
  requirePermission,
  resetPassword,
  setPin,
  setUserActive,
  setupOwner,
  unlockUser,
  updateUser,
  validateSession,
} from '../services/auth-service'
import {
  createBranch,
  listBranchesForActor,
  setBranchActive,
  updateBranch,
} from '../services/branch-service'
import { listBackups, createBackup, restoreBackup } from '../services/backup-service'
import { createPairingCode, listDevices, pairDevice, revokeDevice } from '../services/device-service'
import { handleIpc, handleIpcAsync } from '../services/error-handling'
import { advanceKitchenTicket, getKitchenBoard } from '../services/kitchen-service'
import { getOperationsSnapshot } from '../services/operations-service'
import { createRefund, listRefunds } from '../services/refund-service'
import {
  applyPreset,
  listFeatures,
  listPresets,
  setFeatureEnabled,
} from '../services/feature-service'
import { listAudit } from '../services/audit-service'
import { toCents, toRupees } from '../services/money'
import {
  getBranchPerformance,
  getCashierPerformance,
  getCategoryPerformance,
  getDailySalesTrend,
  getPaymentMethodBreakdown,
  getSalesReport,
  getSalesSummary,
  getTopSellingProducts,
  type ReportDateFilter,
} from '../services/report-service'
import {
  closeShift,
  closeShiftById,
  expectedCashForShift,
  getActiveShift,
  getShift,
  getShiftCashSummary,
  listShifts,
  openShift,
  recordCashMovement,
  reviewShift,
} from '../services/cash-service'
import {
  assertBranchAccess,
  assignRoleToUser,
  branchFilterClause,
  createRole,
  deleteRole,
  duplicateRole,
  getAccessibleBranchIds,
  getPermissionCatalog,
  getRole,
  listAssignableRoles,
  listPermissions,
  listRoles,
  listRolesDetailed,
  listUsersForRole,
  requireAnyPermission,
  resolveWriteBranchId,
  setRoleActive,
  updateRole,
} from '../services/rbac-service'
import { createPosSale, getPosSale, listPosSales } from '../services/pos-sales-service'
import {
  archiveCategory,
  archiveProduct,
  createCategory,
  createProduct,
  listCategories,
  listProducts,
  setProductPriceOverride,
  setProductSoldOut,
  updateCategory,
  updateProduct,
} from '../services/products-service'
import { fetchMenuImage, searchMenuImages } from '../services/menu-image-service'
import { listPolicies } from '../services/policy-service'
import { connectSync, disconnectSync, enableSync, getSyncStatus, scheduleSyncSoon, syncNow, checkConnection, disableSync } from '../services/sync-service'
import {
  adjustInventoryStock,
  createInventoryItem,
  listInventoryItems,
  listInventoryMovements,
  listUnitConversions,
  manualRestoreStock,
  previewInventoryItems,
  removeInventoryItem,
  removeUnitConversion,
  setUnitConversion,
  updateInventoryItem,
} from '../services/inventory-service'
import {
  createAvailability,
  createPosition,
  createStaff,
  ensureBranches,
  listAvailability,
  listBranches,
  listPositions,
  listStaff,
  previewAvailability,
  previewPositions,
  previewStaff,
  removeAvailability,
  removePosition,
  removeStaff,
  updateAvailability,
  updatePosition,
  updateStaff,
} from '../services/staff-service'
import { createCustomer, listCustomers, getCustomer, updateCustomer, removeCustomer, type CreateCustomerInput } from '../services/customers-service'
import { sqliteAdapter } from '../services/database-adapter'
import { getSettings, updateSettings } from '../services/settings-service'
import { registerTablesIpcHandlers } from './tables-handlers'

function integer(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(`${label} must be a whole number.`)
  }; return value
}

/** Audit columns are stored as JSON text; a corrupt row must not break the list. */
function parseStoredJson(value: string | null): unknown {
  if (value === null) return null
  try {
    return JSON.parse(value) as unknown
  } catch {
    return null
  }
}

function backupDirectory(): string {
  const configured = getSettings()['system.backupLocation']
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured
  }; return getPlatform().paths.backupsDir
}

// The session token stays in the main-process credential store (encrypted with
// the platform cipher when available). The renderer gets it back only after
// the backend validates it again.
const SESSION_TOKEN_CREDENTIAL = 'auth.session'

function rememberSessionToken(token: string): void {
  try {
    getPlatform().credentials.write(SESSION_TOKEN_CREDENTIAL, token)
  } catch {
    // Sign-in still works when storage is unavailable; only refresh restore is skipped.
  }
}

function readRememberedSessionToken(): string | null {
  try {
    return getPlatform().credentials.read(SESSION_TOKEN_CREDENTIAL)
  } catch {
    return null
  }
}

function forgetSessionToken(): void {
  try {
    getPlatform().credentials.remove(SESSION_TOKEN_CREDENTIAL)
  } catch {
    // Removing an absent token is not an error.
  }
}

export function registerIpcHandlers(): void {
  ipcMain.handle('auth:hashPolicy', () => handleIpc(() => ({ algorithm: 'scrypt', keyLength: 64 })))

  ipcMain.handle('auth:setupOwner', (_event, input: unknown) => handleIpc(() => { if (typeof input !== 'object' || input === null) { throw new Error('Invalid setup details.') }; const value = input as Record<string, unknown>; return setupOwner({ username: value.username, fullName: value.fullName, password: value.password }) }))

  ipcMain.handle('auth:login', (_event, username: unknown, password: unknown) => handleIpc(() => { const session = login(username, password); rememberSessionToken(session.token); return session }))

  ipcMain.handle('auth:logout', (_event, token: unknown) => handleIpc(() => { logoutSession(token); forgetSessionToken(); return { signedOut: true } }))

  ipcMain.handle('auth:session', (_event, token: unknown) => handleIpc(() => validateSession(token)))

  ipcMain.handle('auth:restore', () => handleIpc(() => {
    const token = readRememberedSessionToken()
    if (!token) return null
    try {
      const identity = validateSession(token)
      return { token, identity }
    } catch (error) {
      forgetSessionToken()
      throw error
    }
  }))

  ipcMain.handle('auth:listUsers', (_event, token: unknown) => handleIpc(() => { const actor = requirePermission(token, 'users.view'); return listUsers(actor) }))

  ipcMain.handle('auth:createUser', (_event, token: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'users.manage'); if (typeof input !== 'object' || input === null) { throw new Error('Invalid user details.') }; const value = input as Record<string, unknown>; return createUser({ username: value.username, fullName: value.fullName, email: value.email, phone: value.phone, employeeId: value.employeeId, employmentStatus: value.employmentStatus, branchId: value.branchId, positionId: value.positionId, password: value.password, roleKeys: value.roleKeys }, actor) }))

  ipcMain.handle('auth:updateUser', (_event, token: unknown, userId: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'users.manage'); if (typeof input !== 'object' || input === null) { throw new Error('Invalid employee details.') }; const value = input as Record<string, unknown>; return updateUser(userId, { fullName: value.fullName, email: value.email, phone: value.phone, employeeId: value.employeeId, employmentStatus: value.employmentStatus, branchId: value.branchId, positionId: value.positionId, roleKeys: value.roleKeys }, actor) }))

  ipcMain.handle('auth:resetPassword', (_event, token: unknown, userId: unknown, newPassword: unknown) => handleIpc(() => { const actor = requirePermission(token, 'users.manage'); return resetPassword(userId, newPassword, actor) }))

  ipcMain.handle('auth:setUserActive', (_event, token: unknown, userId: unknown, isActive: unknown) => handleIpc(() => { const actor = requirePermission(token, 'users.manage'); if (typeof userId !== 'number' || typeof isActive !== 'boolean') { throw new Error('Invalid user update request.') }; return setUserActive(userId, isActive, actor) }))

  ipcMain.handle('auth:listPinUsers', () => handleIpc(() => listPinUsers()))

  ipcMain.handle('auth:loginPin', (_event, userId: unknown, pin: unknown) => handleIpc(() => { const session = loginWithPin(userId, pin); rememberSessionToken(session.token); return session }))

  ipcMain.handle('auth:setPin', (_event, token: unknown, userId: unknown, pin: unknown) => handleIpc(() => { const actor = requirePermission(token, 'users.manage'); return setPin(userId, pin, actor) }))

  ipcMain.handle('auth:changePin', (_event, token: unknown, currentPin: unknown, newPin: unknown) => handleIpc(() => { const actor = validateSession(token); return changePin(currentPin, newPin, actor) }))

  ipcMain.handle('auth:unlockUser', (_event, targetUserId: unknown, managerUserId: unknown, managerPin: unknown) => handleIpc(() => unlockUser(targetUserId, managerUserId, managerPin)))

  ipcMain.handle('devices:createPairingCode', (_event, token: unknown, name: unknown) => handleIpc(() => { const actor = requirePermission(token, 'devices.manage'); return createPairingCode(name, actor) }))

  ipcMain.handle('devices:pair', (_event, code: unknown) => handleIpc(() => pairDevice(code)))

  ipcMain.handle('devices:list', (_event, token: unknown) => handleIpc(() => { const actor = requirePermission(token, 'devices.manage'); return listDevices(actor) }))

  ipcMain.handle('devices:revoke', (_event, token: unknown, id: unknown) => handleIpc(() => { const actor = requirePermission(token, 'devices.manage'); return revokeDevice(id, actor) }))

  ipcMain.handle('kitchen:board', (_event, token: unknown) => handleIpc(() => { const actor = requirePermission(token, 'kitchen.view'); return getKitchenBoard(actor) }))

  ipcMain.handle('kitchen:advance', (_event, token: unknown, orderId: unknown, action: unknown) => handleIpc(() => advanceKitchenTicket(token, orderId, action)))

  ipcMain.handle('operations:snapshot', (_event, token: unknown) => handleIpc(() => { const actor = requirePermission(token, 'operations.view'); return getOperationsSnapshot(actor) }))

  ipcMain.handle('rbac:listRoles', (_event, token: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); requireAnyPermission(actor, ['roles.view', 'roles.manage', 'users.manage']); return listRoles() }))

  ipcMain.handle('rbac:listRolesDetailed', (_event, token: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); return listRolesDetailed(actor) }))

  ipcMain.handle('rbac:getRole', (_event, token: unknown, roleId: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); return getRole(roleId, actor) }))

  ipcMain.handle('rbac:createRole', (_event, token: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); const value = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>; return createRole({ key: value.key, name: value.name, description: value.description, permissionKeys: value.permissionKeys }, actor) }))

  ipcMain.handle('rbac:updateRole', (_event, token: unknown, roleId: unknown, patch: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); const value = (typeof patch === 'object' && patch !== null ? patch : {}) as Record<string, unknown>; return updateRole(roleId, { name: value.name, description: value.description, permissionKeys: value.permissionKeys, isActive: value.isActive }, actor) }))

  ipcMain.handle('rbac:deleteRole', (_event, token: unknown, roleId: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); return deleteRole(roleId, actor) }))

  ipcMain.handle('rbac:duplicateRole', (_event, token: unknown, roleId: unknown, name: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); return duplicateRole(roleId, actor, name) }))

  ipcMain.handle('rbac:setRoleActive', (_event, token: unknown, roleId: unknown, isActive: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); return setRoleActive(roleId, isActive, actor) }))

  ipcMain.handle('rbac:listUsersForRole', (_event, token: unknown, roleId: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); return listUsersForRole(roleId, actor) }))

  ipcMain.handle('rbac:permissionCatalog', (_event, token: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); return getPermissionCatalog(actor) }))

  ipcMain.handle('rbac:assignableRoles', (_event, token: unknown) => handleIpc(() => { const actor = requirePermission(token, 'users.manage'); return listAssignableRoles(actor) }))

  ipcMain.handle('rbac:listPermissions', (_event, token: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); requireAnyPermission(actor, ['roles.view', 'roles.manage']); return listPermissions() }))

  ipcMain.handle('rbac:assignRole', (_event, token: unknown, userId: unknown, roleKey: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); if (typeof userId !== 'number' || !Number.isInteger(userId) || typeof roleKey !== 'string') { throw new Error('Invalid role assignment request.') } assignRoleToUser(userId, roleKey, actor); return { assigned: true } }))

  ipcMain.handle('branches:list', (_event, token: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); return listBranchesForActor(actor) }))

  ipcMain.handle('branches:create', (_event, token: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); return createBranch(input, actor) }))

  ipcMain.handle('branches:update', (_event, token: unknown, branchId: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); return updateBranch(branchId, input, actor) }))

  ipcMain.handle('branches:setActive', (_event, token: unknown, branchId: unknown, isActive: unknown) => handleIpc(() => { const actor = requirePermission(token, 'app.access'); return setBranchActive(branchId, isActive, actor) }))

  ipcMain.handle('features:list', (_event, token: unknown) => handleIpc(() => { requirePermission(token, 'app.access'); return listFeatures() }))

  ipcMain.handle('features:listPresets', (_event, token: unknown) => handleIpc(() => { requirePermission(token, 'app.access'); return listPresets() }))

  ipcMain.handle('features:set', (_event, token: unknown, key: unknown, enabled: unknown) => handleIpc(() => { const actor = requirePermission(token, 'features.manage'); if (typeof key !== 'string' || typeof enabled !== 'boolean') { throw new Error('Invalid feature update request.') }; return setFeatureEnabled(key, enabled, actor) }))

  ipcMain.handle('features:applyPreset', (_event, token: unknown, presetKey: unknown) => handleIpc(() => { const actor = requirePermission(token, 'features.manage'); if (typeof presetKey !== 'string') { throw new Error('Invalid preset request.') }; return applyPreset(presetKey, actor) }))

  ipcMain.handle('settings:get', (_event, token: unknown) => handleIpc(() => { requirePermission(token, 'settings.view'); return getSettings() }))

  ipcMain.handle('settings:update', (_event, token: unknown, changes: unknown) => handleIpc(() => { const actor = requirePermission(token, 'settings.manage'); if (typeof changes !== 'object' || changes === null || Array.isArray(changes)) { throw new Error('Invalid settings request.') }; return updateSettings(changes as Record<string, unknown>, actor) }))

  ipcMain.handle('audit:list', (_event, token: unknown, limit: unknown) => handleIpc(() => { const actor = requirePermission(token, 'audit.view'); return listAudit(typeof limit === 'number' ? limit : 100, getAccessibleBranchIds(actor)).map((row) => ({ id: row.id, userId: row.user_id, actorName: row.actor_name, branchId: row.branch_id, branchName: row.branch_name, action: row.action, module: row.module, recordRef: row.record_ref, before: parseStoredJson(row.before_json), after: parseStoredJson(row.after_json), context: parseStoredJson(row.context_json), createdAt: row.created_at })) }))

  ipcMain.handle('backup:create', (_event, token: unknown) => handleIpcAsync(async () => { const actor = requirePermission(token, 'backup.create'); return createBackup(backupDirectory(), actor) }))

  ipcMain.handle('backup:list', (_event, token: unknown) => handleIpc(() => { requirePermission(token, 'backup.create'); return listBackups() }))

  ipcMain.handle('backup:restore', (_event, token: unknown, filePath: unknown) => handleIpc(() => { const actor = requirePermission(token, 'backup.restore'); if (typeof filePath !== 'string') { throw new Error('Invalid backup path.') }; return restoreBackup(filePath, backupDirectory(), actor) }))

  ipcMain.handle('inventory:list', (_event, token: unknown) => handleIpc(() => listInventoryItems(requirePermission(token, 'inventory.view'))))

  ipcMain.handle('inventory:preview', () => handleIpc(() => previewInventoryItems()))

  ipcMain.handle('inventory:create', (_event, token: unknown, input: unknown) => handleIpc(() => createInventoryItem(input, requirePermission(token, 'inventory.manage'))))

  ipcMain.handle('inventory:update', (_event, token: unknown, id: unknown, input: unknown) => handleIpc(() => updateInventoryItem(id, input, requirePermission(token, 'inventory.manage'))))

  ipcMain.handle('inventory:remove', (_event, token: unknown, id: unknown) => handleIpc(() => removeInventoryItem(id, requirePermission(token, 'inventory.manage'))))

  ipcMain.handle('inventory:adjust', (_event, token: unknown, id: unknown, input: unknown) => handleIpc(() => adjustInventoryStock(id, input, requirePermission(token, 'inventory.manage'))))

  ipcMain.handle('inventory:movements', (_event, token: unknown, itemId?: unknown) => handleIpc(() => listInventoryMovements(requirePermission(token, 'inventory.view'), itemId)))

  ipcMain.handle('inventory:restore', (_event, token: unknown, input: unknown) => handleIpc(() => manualRestoreStock(input, requirePermission(token, 'inventory.manage'))))

  ipcMain.handle('inventory:conversions', (_event, token: unknown, itemId: unknown) => handleIpc(() => listUnitConversions(itemId, requirePermission(token, 'inventory.view'))))

  ipcMain.handle('inventory:conversion:set', (_event, token: unknown, input: unknown) => handleIpc(() => setUnitConversion(input, requirePermission(token, 'inventory.manage'))))

  ipcMain.handle('inventory:conversion:remove', (_event, token: unknown, itemId: unknown, unit: unknown) => handleIpc(() => removeUnitConversion(itemId, unit, requirePermission(token, 'inventory.manage'))))

  ipcMain.handle('staff:positions', (_event, token: unknown) => handleIpc(() => listPositions(requirePermission(token, 'staff.view'))))

  ipcMain.handle('staff:positions:preview', () => handleIpc(() => previewPositions()))

  ipcMain.handle('staff:position:create', (_event, token: unknown, input: unknown) => handleIpc(() => createPosition(input, requirePermission(token, 'staff.manage'))))

  ipcMain.handle('staff:position:update', (_event, token: unknown, id: unknown, input: unknown) => handleIpc(() => updatePosition(id, input, requirePermission(token, 'staff.manage'))))

  ipcMain.handle('staff:position:remove', (_event, token: unknown, id: unknown) => handleIpc(() => removePosition(id, requirePermission(token, 'staff.manage'))))

  ipcMain.handle('staff:list', (_event, token: unknown) => handleIpc(() => listStaff(requirePermission(token, 'staff.view'))))

  ipcMain.handle('staff:preview', () => handleIpc(() => previewStaff()))

  ipcMain.handle('staff:create', (_event, token: unknown, input: unknown) => handleIpc(() => createStaff(input, requirePermission(token, 'staff.manage'))))

  ipcMain.handle('staff:update', (_event, token: unknown, id: unknown, input: unknown) => handleIpc(() => updateStaff(id, input, requirePermission(token, 'staff.manage'))))

  ipcMain.handle('staff:remove', (_event, token: unknown, id: unknown) => handleIpc(() => removeStaff(id, requirePermission(token, 'staff.manage'))))

  ipcMain.handle('staff:branches', (_event, token: unknown) => handleIpc(() => { requirePermission(token, 'staff.view'); return listBranches() }))

  ipcMain.handle('staff:ensureBranches', (_event, token: unknown) => handleIpc(() => { requirePermission(token, 'staff.manage'); return ensureBranches() }))

  ipcMain.handle('staff:availability:list', (_event, token: unknown) => handleIpc(() => listAvailability(requirePermission(token, 'staff.view'))))

  ipcMain.handle('staff:availability:preview', () => handleIpc(() => previewAvailability()))

  ipcMain.handle('staff:availability:create', (_event, token: unknown, input: unknown) => handleIpc(() => createAvailability(input, requirePermission(token, 'staff.manage'))))

  ipcMain.handle('staff:availability:update', (_event, token: unknown, id: unknown, input: unknown) => handleIpc(() => updateAvailability(id, input, requirePermission(token, 'staff.manage'))))

  ipcMain.handle('staff:availability:remove', (_event, token: unknown, id: unknown) => handleIpc(() => removeAvailability(id, requirePermission(token, 'staff.manage'))))

  ipcMain.handle('pos:createSale', (_event, token: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'pos.access'); const sale = createPosSale(input, actor); scheduleSyncSoon(); return sale }))

  ipcMain.handle('pos:listSales', (_event, token: unknown, limit: unknown) => handleIpc(() => { const actor = requirePermission(token, 'pos.access'); return listPosSales(actor, limit) }))

  ipcMain.handle('pos:getSale', (_event, token: unknown, id: unknown) => handleIpc(() => { const actor = requirePermission(token, 'pos.access'); return getPosSale(id, actor) }))

  ipcMain.handle('refunds:create', (_event, token: unknown, input: unknown) => handleIpc(() => createRefund(token, input)))

  ipcMain.handle('refunds:list', (_event, token: unknown, filter: unknown) => handleIpc(() => { const value = typeof filter === 'object' && filter !== null ? filter as Record<string, unknown> : {}; return listRefunds(token, { saleId: value.saleId, orderId: value.orderId }) }))

  ipcMain.handle('printer:printReceipt', (event, input: unknown) => handleIpcAsync(async () => getPlatform().printer.printReceipt(input, { origin: event.sender })))

  ipcMain.handle('delivery:selectPlatform', () => handleIpc(() => { return { platforms: [ { key: 'ubereats', name: 'Uber Eats' }, { key: 'pickme', name: 'PickMe Food' } ] } }))

  ipcMain.handle('delivery:receiveOrder', (_event, token: unknown, input: unknown) => handleIpcAsync(async () => { const actor = requirePermission(token, 'delivery_platforms.manage'); const payload = (typeof input === 'object' && input !== null ? input : {}) as Record<string, any>; const platform = payload.platform ?? ''; const externalOrderId = payload.externalOrderId ?? ''; const orderData = payload.orderData ?? {}; if (!platform || !externalOrderId) { throw new Error('Platform and external order ID are required.') }; const existingEvent = sqliteAdapter.queryOne<{ id: number }>('SELECT id FROM delivery_webhook_events WHERE platform = ? AND external_order_id = ?', [platform, externalOrderId]); if (existingEvent) { const existingOrder = sqliteAdapter.queryOne<{ id: number; branch_id: number | null }>('SELECT id, branch_id FROM table_orders WHERE external_order_id = ? AND platform = ?', [externalOrderId, platform]); if (existingOrder) { assertBranchAccess(actor, existingOrder.branch_id); return { ok: true, data: { orderId: existingOrder.id, orderNo: '' } } }; const event = sqliteAdapter.queryOne<{ verification_status: string; webhook_data: string }>('SELECT verification_status, webhook_data FROM delivery_webhook_events WHERE id = ?', [existingEvent.id]); return { ok: true, data: { alreadyProcessed: true, verificationStatus: event?.verification_status ?? 'pending', webhookData: event?.webhook_data ?? {} } } }; const result = sqliteAdapter.execute(`INSERT INTO delivery_webhook_events (platform, external_order_id, event_type, webhook_data, verification_status) VALUES (?, ?, ?, ?, 'pending')`, [platform, externalOrderId, orderData.eventType ?? 'order.created', JSON.stringify(orderData)]); const orderNo = `DEL-${String(Date.now()).padStart(8, '0')}`; const cashierName = actor.fullName || null; const inserted = sqliteAdapter.execute(`INSERT INTO table_orders (order_no, table_id, customer_id, reservation_id, order_type, status, payment_status, payment_method, cashier_name, note, platform, external_order_id, platform_order_total_cents, platform_payment_status, platform_payment_method, delivery_fee_cents, service_fee_cents, tax_fee_cents, branch_id) VALUES (?, ?, ?, ?, 'delivery', 'new', 'unpaid', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [orderNo, null, null, null, cashierName, orderData.note ?? null, platform, externalOrderId, toCents(orderData.platform_order_total ?? 0), 'prepaid', 'credit_card', toCents(orderData.delivery_fee ?? 0), toCents(orderData.service_fee ?? 0), toCents(orderData.tax_fee ?? 0), resolveWriteBranchId(actor)]); const newOrderId = Number(inserted.lastInsertRowid); sqliteAdapter.execute(`UPDATE delivery_webhook_events SET processed = 1, processed_at = datetime('now') WHERE id = ?`, [result.lastInsertRowid]); return { ok: true, data: { orderId: newOrderId, orderNo, platform, externalOrderId } } }))

  ipcMain.handle('delivery:acceptOrder', (_event, token: unknown, orderId: unknown) => handleIpcAsync(async () => { const actor = requirePermission(token, 'delivery_platforms.manage'); const orderIdNum = typeof orderId === 'number' ? orderId : integer(orderId, 'Order id'); const order = sqliteAdapter.queryOne<{ id: number; platform: string; external_order_id: string; status: string; platform_payment_status: string; branch_id: number | null }>('SELECT id, platform, external_order_id, status, platform_payment_status, platform_order_total_cents, branch_id FROM table_orders WHERE id = ?', [orderIdNum]); if (!order) { throw new Error('Order not found.') }; assertBranchAccess(actor, order.branch_id); if (order.status !== 'new') { throw new Error('Only new incoming orders can be accepted.') }; sqliteAdapter.execute(`UPDATE table_orders SET status = 'preparing', updated_at = datetime('now') WHERE id = ?`, [orderIdNum]); const kdsTicketId = Date.now(); return { ok: true, data: { orderAccepted: true, kioskTicketSent: true, ticketId: kdsTicketId } } }))

  ipcMain.handle('delivery:rejectOrder', (_event, token: unknown, orderId: unknown, reason?: unknown) => handleIpcAsync(async () => { const actor = requirePermission(token, 'delivery_platforms.manage'); const orderIdNum = typeof orderId === 'number' ? orderId : integer(orderId, 'Order id'); const rejectReason = reason ? String(reason) : null; const order = sqliteAdapter.queryOne<{ id: number; platform: string; external_order_id: string; status: string; branch_id: number | null }>('SELECT id, platform, external_order_id, status, branch_id FROM table_orders WHERE id = ?', [orderIdNum]); if (!order) { throw new Error('Order not found.') }; assertBranchAccess(actor, order.branch_id); if (order.status === 'rejected') { return { ok: true, data: { alreadyRejected: true } } }; sqliteAdapter.execute(`UPDATE table_orders SET status = 'rejected', updated_at = datetime('now') WHERE id = ?`, [orderIdNum]); return { ok: true, data: { orderRejected: true, rejectReason } } }))

  ipcMain.handle('delivery:getIncomingOrders', (_event, token: unknown) => handleIpc(() => { const actor = requirePermission(token, 'delivery_platforms.view'); const scope = branchFilterClause('o.branch_id', actor); const orders = sqliteAdapter.query<{ id: number; order_no: string; platform: string; external_order_id: string; platform_order_total_cents: number; platform_payment_status: string; status: string; created_at: string; lines: string }>(`SELECT o.id, o.order_no, o.platform, o.external_order_id, o.platform_order_total_cents, o.platform_payment_status, o.status, o.created_at, json_group_array(json_object('name', ol.name, 'quantity', ol.quantity)) as lines FROM table_orders o LEFT JOIN order_lines ol ON o.id = ol.order_id WHERE o.platform IN ('ubereats', 'pickme') AND o.status IN ('new', 'preparing', 'ready', 'completed') ${scope.clause ? `AND ${scope.clause}` : ''} GROUP BY o.id ORDER BY o.created_at DESC`, scope.params).map((row) => ({ id: row.id, orderNo: row.order_no, platform: row.platform, externalOrderId: row.external_order_id, platformOrderTotal: toRupees(row.platform_order_total_cents), platformPaymentStatus: row.platform_payment_status, status: row.status, createdAt: row.created_at, lines: row.lines ? JSON.parse(row.lines) : [] })); return { ok: true, data: { incomingOrders: orders } } }))

  ipcMain.handle('delivery:getOrdersByPlatform', (_event, token: unknown, platform: unknown) => handleIpc(() => { const actor = requirePermission(token, 'delivery_platforms.view'); const platformKey = String(platform); const scope = branchFilterClause('o.branch_id', actor); const orders = sqliteAdapter.query<{ id: number; order_no: string; platform: string; external_order_id: string; platform_order_total_cents: number; platform_payment_status: string; status: string; created_at: string; lines: string }>(`SELECT o.id, o.order_no, o.platform, o.external_order_id, o.platform_order_total_cents, o.platform_payment_status, o.status, o.created_at, json_group_array(json_object('name', ol.name, 'quantity', ol.quantity)) as lines FROM table_orders o LEFT JOIN order_lines ol ON o.id = ol.order_id WHERE o.platform = ? ${scope.clause ? `AND ${scope.clause}` : ''} ORDER BY o.created_at DESC`, [platformKey, ...scope.params]).map((row) => ({ id: row.id, orderNo: row.order_no, platform: row.platform, externalOrderId: row.external_order_id, platformOrderTotal: toRupees(row.platform_order_total_cents), platformPaymentStatus: row.platform_payment_status, status: row.status, createdAt: row.created_at, lines: row.lines ? JSON.parse(row.lines) : [] })); return { ok: true, data: { orders } } }))

  ipcMain.handle('kds:sendOrder', (_event, token: unknown, input: unknown) => handleIpcAsync(async () => { const actor = (() => { try { return requirePermission(token, 'kitchen.view') } catch { return requirePermission(token, 'tables.operate') } })(); const payload = (typeof input === 'object' && input !== null ? input : {}) as Record<string, any>; const orderId = payload.orderId ?? 0; const order = sqliteAdapter.queryOne<{ id: number; order_no: string; platform: string; external_order_id: string; status: string; platform_order_total_cents: number; platform_payment_status: string; branch_id: number | null }>('SELECT id, order_no, platform, external_order_id, status, platform_order_total_cents, platform_payment_status, branch_id FROM table_orders WHERE id = ?', [orderId]); if (!order) { throw new Error('Order not found.') }; assertBranchAccess(actor, order.branch_id); const lines = sqliteAdapter.query<{ name: string; unit_price_cents: number; quantity: number; modifier: string | null }>('SELECT name, unit_price_cents, quantity, modifier FROM order_lines WHERE order_id = ?', [orderId]); const ticketId = Date.now(); return { ok: true, data: { ticketId, orderNumber: order.order_no, platform: order.platform, externalOrderId: order.external_order_id, status: order.status, items: lines.map((line) => ({ name: line.name, quantity: line.quantity, modifier: line.modifier, price: toRupees(line.unit_price_cents) })), total: toRupees(order.platform_order_total_cents), receivedAt: new Date().toISOString() } } }))

  ipcMain.handle('delivery:updateStatus', (_event, token: unknown, input: unknown) => handleIpcAsync(async () => { const actor = requirePermission(token, 'delivery_platforms.manage'); const payload = (typeof input === 'object' && input !== null ? input : {}) as Record<string, any>; const orderId = payload.orderId ?? 0; const newStatus = payload.newStatus ?? payload.status ?? ''; if (!orderId || !newStatus) { throw new Error('Order ID and status are required.') }; const validStatuses = ['new', 'preparing', 'ready', 'completed', 'cancelled', 'rejected']; if (!validStatuses.includes(newStatus)) { throw new Error(`Invalid status: ${newStatus}`) }; const order = sqliteAdapter.queryOne<{ id: number; platform: string; external_order_id: string; platform_payment_status: string; branch_id: number | null }>('SELECT id, platform, external_order_id, platform_payment_status, branch_id FROM table_orders WHERE id = ?', [orderId]); if (!order) { throw new Error('Order not found.') }; assertBranchAccess(actor, order.branch_id); if (newStatus === 'completed' && order.platform_payment_status === 'prepaid') { }; sqliteAdapter.execute(`UPDATE table_orders SET status = ?, updated_at = datetime('now') WHERE id = ?`, [newStatus, orderId]); return { ok: true, data: { success: true, orderId, newStatus } } }))

  ipcMain.handle('delivery:webhook:ubereats', (_event, token: unknown, payload: unknown) => handleIpcAsync(async () => {
    requirePermission(token, 'delivery_platforms.manage'); const webhookPayload = (typeof payload === 'object' && payload !== null ? payload : {}) as Record<string, any>; const signature = webhookPayload?.['x-ubermarket-signature'] ?? ''
    const timestamp = webhookPayload?.['x-ubermarket-timestamp'] ?? ''
    const orderId = webhookPayload?.order?.order_id ?? ''
    const eventType = webhookPayload?.event_type ?? ''
    if (!signature || !timestamp || !orderId || !eventType) {
      throw new Error('Invalid webhook payload: missing required fields.')
    }; const secret = process.env.UBER_EATS_WEBHOOK_SECRET; if (!secret || secret.trim().length === 0) {
      // Fail closed: never accept webhooks without a configured signing secret.
      throw new Error('Webhook signing secret is not configured.')
    }

    // Expected signature format: v1sha256=<hex-digest>
    const prefix = 'v1sha256='
    if (!signature.startsWith(prefix)) {
      throw new Error('Webhook signature verification failed.')
    }; const providedDigest = signature.slice(prefix.length); if (!/^[a-f0-9]{64}$/.test(providedDigest)) {
      throw new Error('Webhook signature verification failed.')
    }

    // Canonical signed message over the integrity-critical fields.
    const signedMessage = `${timestamp}.${orderId}.${eventType}`; const expectedDigest = createHmac('sha256', secret)
      .update(signedMessage)
      .digest('hex'); const providedBuf = Buffer.from(providedDigest, 'hex'); const expectedBuf = Buffer.from(expectedDigest, 'hex'); if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
      throw new Error('Webhook signature verification failed.')
    }; return { ok: true, data: { verified: true } }
  }))

  ipcMain.handle('menu:categories', (_event, token: unknown) => handleIpc(() => { if (typeof token === 'string' && token) requirePermission(token, 'menu.view'); return listCategories() }))

  ipcMain.handle('menu:products', (_event, token: unknown) => handleIpc(() => { if (typeof token === 'string' && token) requirePermission(token, 'menu.view'); return listProducts() }))

  ipcMain.handle('menu:createCategory', (_event, token: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'menu.manage'); const result = createCategory(input, actor); scheduleSyncSoon(); return result }))

  ipcMain.handle('menu:updateCategory', (_event, token: unknown, id: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'menu.manage'); const result = updateCategory(id, input, actor); scheduleSyncSoon(); return result }))

  ipcMain.handle('menu:archiveCategory', (_event, token: unknown, id: unknown, archived: unknown) => handleIpc(() => { const actor = requirePermission(token, 'menu.manage'); if (typeof archived !== 'boolean') throw new Error('Archive flag must be true or false.'); const result = archiveCategory(id, archived, actor); scheduleSyncSoon(); return result }))

  ipcMain.handle('menu:createProduct', (_event, token: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'menu.manage'); const result = createProduct(input, actor); scheduleSyncSoon(); return result }))

  ipcMain.handle('menu:updateProduct', (_event, token: unknown, id: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'menu.manage'); const result = updateProduct(id, input, actor); scheduleSyncSoon(); return result }))

  ipcMain.handle('menu:archiveProduct', (_event, token: unknown, id: unknown, archived: unknown) => handleIpc(() => { const actor = requirePermission(token, 'menu.manage'); if (typeof archived !== 'boolean') throw new Error('Archive flag must be true or false.'); const result = archiveProduct(id, archived, actor); scheduleSyncSoon(); return result }))

  ipcMain.handle('menu:setSoldOut', (_event, token: unknown, id: unknown, isSoldOut: unknown) => handleIpc(() => { const actor = requirePermission(token, 'menu.markSoldOut'); if (typeof isSoldOut !== 'boolean') throw new Error('Sold-out flag must be true or false.'); const result = setProductSoldOut(id, isSoldOut, actor); scheduleSyncSoon(); return result }))

  ipcMain.handle('menu:setPriceOverride', (_event, token: unknown, id: unknown, price: unknown) => handleIpc(() => { const actor = requirePermission(token, 'menu.manage'); const result = setProductPriceOverride(id, price, actor); scheduleSyncSoon(); return result }))
ipcMain.handle('menu:searchImages', (_event, token: unknown, query: unknown) => handleIpcAsync(async () => { requirePermission(token, 'menu.manage'); return searchMenuImages(query) }))
ipcMain.handle('menu:fetchImage', (_event, token: unknown, url: unknown) => handleIpcAsync(async () => { requirePermission(token, 'menu.manage'); return fetchMenuImage(url) }))

  ipcMain.handle('policies:list', (_event, token: unknown) => handleIpc(() => { if (typeof token === 'string' && token) requirePermission(token, 'app.access'); return listPolicies() }))

  ipcMain.handle('sync:status', () => handleIpc(() => getSyncStatus()))

  ipcMain.handle('sync:now', (_event, token: unknown) => handleIpcAsync(async () => { requirePermission(token, 'settings.manage'); return syncNow() }))

  ipcMain.handle('sync:connect', (_event, token: unknown, input: unknown) => handleIpcAsync(async () => { const actor = requirePermission(token, 'settings.manage'); return connectSync(input, actor) }))

  ipcMain.handle('sync:disconnect', (_event, token: unknown) => handleIpc(() => { const actor = requirePermission(token, 'settings.manage'); return disconnectSync(actor) }))

  ipcMain.handle('sync:enable', (_event, token: unknown) => handleIpcAsync(async () => { const actor = requirePermission(token, 'settings.manage'); return enableSync(token, actor) }))

  ipcMain.handle('sync:disable', (_event, token: unknown) => handleIpc(() => { const actor = requirePermission(token, 'settings.manage'); return disableSync(actor) }))

  ipcMain.handle('sync:checkConnection', () => handleIpcAsync(async () => checkConnection()))

  ipcMain.handle('customers:create', (_event, token: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'customers.manage'); const inputObj = (typeof input === 'object' && input !== null ? input : {}) as CreateCustomerInput; return createCustomer(inputObj, actor) }))

  ipcMain.handle('customers:list', (_event, token: unknown) => handleIpc(() => { requirePermission(token, 'customers.view'); return listCustomers() }))

  ipcMain.handle('customers:get', (_event, token: unknown, id: unknown) => handleIpc(() => { requirePermission(token, 'customers.view'); const customerId = typeof id === 'number' ? id : Number(id); return getCustomer(customerId) }))

  ipcMain.handle('customers:update', (_event, token: unknown, id: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'customers.manage'); const customerId = typeof id === 'number' ? id : Number(id); const inputObj = typeof input === 'object' && input !== null ? input : {}; return updateCustomer(customerId, inputObj, actor) }))

  ipcMain.handle('customers:remove', (_event, token: unknown, id: unknown) => handleIpc(() => { const actor = requirePermission(token, 'customers.manage'); const customerId = typeof id === 'number' ? id : Number(id); return removeCustomer(customerId, actor) }))

  ipcMain.handle('reports:sales', (_event, token: unknown, filter: unknown) => handleIpc(() => { const actor = requirePermission(token, 'reports.view'); const f = (typeof filter === 'object' && filter !== null ? filter : {}) as ReportDateFilter; return getSalesReport(actor, f) }))

  ipcMain.handle('reports:sales:summary', (_event, token: unknown, filter: unknown) => handleIpc(() => { const actor = requirePermission(token, 'reports.view'); const f = (typeof filter === 'object' && filter !== null ? filter : {}) as ReportDateFilter; return getSalesSummary(actor, f) }))

  ipcMain.handle('reports:sales:payment-methods', (_event, token: unknown, filter: unknown) => handleIpc(() => { const actor = requirePermission(token, 'reports.view'); const f = (typeof filter === 'object' && filter !== null ? filter : {}) as ReportDateFilter; return getPaymentMethodBreakdown(actor, f) }))

  ipcMain.handle('reports:sales:cashiers', (_event, token: unknown, filter: unknown) => handleIpc(() => { const actor = requirePermission(token, 'reports.view'); const f = (typeof filter === 'object' && filter !== null ? filter : {}) as ReportDateFilter; return getCashierPerformance(actor, f) }))

  ipcMain.handle('reports:sales:top-products', (_event, token: unknown, filter: unknown) => handleIpc(() => { const actor = requirePermission(token, 'reports.view'); const f = (typeof filter === 'object' && filter !== null ? filter : {}) as ReportDateFilter; return getTopSellingProducts(actor, f) }))

  ipcMain.handle('reports:sales:categories', (_event, token: unknown, filter: unknown) => handleIpc(() => { const actor = requirePermission(token, 'reports.view'); const f = (typeof filter === 'object' && filter !== null ? filter : {}) as ReportDateFilter; return getCategoryPerformance(actor, f) }))

  ipcMain.handle('reports:sales:daily-trend', (_event, token: unknown, filter: unknown) => handleIpc(() => { const actor = requirePermission(token, 'reports.view'); const f = (typeof filter === 'object' && filter !== null ? filter : {}) as ReportDateFilter; return getDailySalesTrend(actor, f) }))

  ipcMain.handle('reports:sales:branches', (_event, token: unknown, filter: unknown) => handleIpc(() => { const actor = requirePermission(token, 'reports.view'); const f = (typeof filter === 'object' && filter !== null ? filter : {}) as ReportDateFilter; return getBranchPerformance(actor, f) }))

  ipcMain.handle('cash:openShift', (_event, token: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'shifts.manage'); const value = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>; const openingCashCents = typeof value.openingCashCents === 'number' ? value.openingCashCents : Number(value.openingCashCents); const note = typeof value.note === 'string' ? value.note : undefined; return openShift(actor, openingCashCents, note, value.branchId) }))

  ipcMain.handle('cash:closeShift', (_event, token: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'shifts.manage'); const value = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>; const actualCashCents = typeof value.actualCashCents === 'number' ? value.actualCashCents : Number(value.actualCashCents); const note = typeof value.note === 'string' ? value.note : undefined; return closeShift(actor, actualCashCents, note, value.branchId) }))

  ipcMain.handle('cash:closeShiftById', (_event, token: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'shifts.manage'); const value = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>; const actualCashCents = typeof value.actualCashCents === 'number' ? value.actualCashCents : Number(value.actualCashCents); const note = typeof value.note === 'string' ? value.note : undefined; return closeShiftById(actor, value.shiftId, actualCashCents, note) }))

  ipcMain.handle('cash:reviewShift', (_event, token: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'shifts.review'); const value = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>; const note = typeof value.note === 'string' ? value.note : undefined; return reviewShift(actor, value.shiftId, value.reviewStatus, note) }))

  ipcMain.handle('cash:getActiveShift', (_event, token: unknown, branchId?: unknown) => handleIpc(() => { const actor = validateSession(token); requireAnyPermission(actor, ['shifts.view', 'cash.view']); return getActiveShift(actor, branchId) }))

  ipcMain.handle('cash:getShift', (_event, token: unknown, shiftId: unknown) => handleIpc(() => { const actor = validateSession(token); requireAnyPermission(actor, ['shifts.view', 'cash.view']); return getShift(actor, shiftId) }))

  ipcMain.handle('cash:listShifts', (_event, token: unknown, branchId?: unknown) => handleIpc(() => { const actor = validateSession(token); requireAnyPermission(actor, ['shifts.view', 'cash.view']); return listShifts(actor, branchId) }))

  ipcMain.handle('cash:recordCashMovement', (_event, token: unknown, input: unknown) => handleIpc(() => { const actor = requirePermission(token, 'cash.manage'); const value = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>; return recordCashMovement(actor, value.shiftId, value.movementType, value.amountCents, value.sourceType, value.sourceId, value.reason) }))

  ipcMain.handle('cash:getShiftCashSummary', (_event, token: unknown, shiftId: unknown) => handleIpc(() => { const actor = validateSession(token); requireAnyPermission(actor, ['shifts.view', 'cash.view']); return getShiftCashSummary(actor, shiftId) }))

  ipcMain.handle('cash:expectedCashForShift', (_event, token: unknown, shiftId: unknown) => handleIpc(() => { const actor = validateSession(token); requireAnyPermission(actor, ['shifts.view', 'cash.view']); getShift(actor, shiftId); return expectedCashForShift(shiftId) }))

  registerTablesIpcHandlers()
}



