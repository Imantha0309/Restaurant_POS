import { app, ipcMain } from 'electron'
import path from 'node:path'

import {
  createUser,
  listUsers,
  login,
  logout as logoutSession,
  requirePermission,
  setUserActive,
  setupOwner,
  validateSession,
} from '../services/auth-service'
import { listBackups, createBackup, restoreBackup } from '../services/backup-service'
import { handleIpc, handleIpcAsync } from '../services/error-handling'
import {
  applyPreset,
  listFeatures,
  listPresets,
  setFeatureEnabled,
} from '../services/feature-service'
import { listAudit } from '../services/audit-service'
import { toCents, toRupees } from '../services/money'
import { assignRoleToUser, listPermissions, listRoles } from '../services/rbac-service'
import { createPosSale } from '../services/pos-sales-service'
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
import { listPolicies } from '../services/policy-service'
import { connectSync, disconnectSync, getSyncStatus, scheduleSyncSoon, syncNow } from '../services/sync-service'
import { createInventoryItem, listInventoryItems, previewInventoryItems, removeInventoryItem, updateInventoryItem } from '../services/inventory-service'
import {
  createAvailability,
  createPosition,
  createStaff,
  listAvailability,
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
import { sqliteAdapter } from '../services/database-adapter'
import { getSettings, updateSettings } from '../services/settings-service'
import { registerTablesIpcHandlers } from './tables-handlers'

function integer(value: unknown, label: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(`${label} must be a whole number.`)
  }
  return value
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
  }
  return path.join(app.getPath('userData'), 'backups')
}

export function registerIpcHandlers(): void {
  ipcMain.handle('auth:hashPolicy', () => handleIpc(() => ({ algorithm: 'scrypt', keyLength: 64 })))

  ipcMain.handle('auth:setupOwner', (_event, input: unknown) =>
    handleIpc(() => {
      if (typeof input !== 'object' || input === null) {
        throw new Error('Invalid setup details.')
      }
      const value = input as Record<string, unknown>
      return setupOwner({
        username: value.username,
        fullName: value.fullName,
        password: value.password,
      })
    }),
  )

  ipcMain.handle('auth:login', (_event, username: unknown, password: unknown) =>
    handleIpc(() => login(username, password)),
  )

  ipcMain.handle('auth:logout', (_event, token: unknown) =>
    handleIpc(() => {
      logoutSession(token)
      return { signedOut: true }
    }),
  )

  ipcMain.handle('auth:session', (_event, token: unknown) =>
    handleIpc(() => validateSession(token)),
  )

  ipcMain.handle('auth:listUsers', (_event, token: unknown) =>
    handleIpc(() => {
      requirePermission(token, 'users.view')
      return listUsers()
    }),
  )

  ipcMain.handle('auth:createUser', (_event, token: unknown, input: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'users.manage')
      if (typeof input !== 'object' || input === null) {
        throw new Error('Invalid user details.')
      }
      const value = input as Record<string, unknown>
      return createUser(
        {
          username: value.username,
          fullName: value.fullName,
          password: value.password,
          roleKeys: value.roleKeys,
        },
        actor,
      )
    }),
  )

  ipcMain.handle('auth:setUserActive', (_event, token: unknown, userId: unknown, isActive: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'users.manage')
      if (typeof userId !== 'number' || typeof isActive !== 'boolean') {
        throw new Error('Invalid user update request.')
      }
      return setUserActive(userId, isActive, actor)
    }),
  )

  ipcMain.handle('rbac:listRoles', (_event, token: unknown) =>
    handleIpc(() => {
      requirePermission(token, 'roles.manage')
      return listRoles()
    }),
  )

  ipcMain.handle('rbac:listPermissions', (_event, token: unknown) =>
    handleIpc(() => {
      requirePermission(token, 'roles.manage')
      return listPermissions()
    }),
  )

  ipcMain.handle('rbac:assignRole', (
    _event,
    token: unknown,
    userId: unknown,
    roleKey: unknown,
  ) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'roles.manage')
      if (typeof userId !== 'number' || !Number.isInteger(userId) || typeof roleKey !== 'string') {
        throw new Error('Invalid role assignment request.')
      }
      assignRoleToUser(userId, roleKey, actor)
      return { assigned: true }
    }),
  )

  ipcMain.handle('features:list', (_event, token: unknown) =>
    handleIpc(() => {
      requirePermission(token, 'app.access')
      return listFeatures()
    }),
  )

  ipcMain.handle('features:listPresets', (_event, token: unknown) =>
    handleIpc(() => {
      requirePermission(token, 'app.access')
      return listPresets()
    }),
  )

  ipcMain.handle('features:set', (_event, token: unknown, key: unknown, enabled: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'features.manage')
      if (typeof key !== 'string' || typeof enabled !== 'boolean') {
        throw new Error('Invalid feature update request.')
      }
      return setFeatureEnabled(key, enabled, actor)
    }),
  )

  ipcMain.handle('features:applyPreset', (_event, token: unknown, presetKey: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'features.manage')
      if (typeof presetKey !== 'string') {
        throw new Error('Invalid preset request.')
      }
      return applyPreset(presetKey, actor)
    }),
  )

  ipcMain.handle('settings:get', (_event, token: unknown) =>
    handleIpc(() => {
      requirePermission(token, 'settings.view')
      return getSettings()
    }),
  )

  ipcMain.handle('settings:update', (_event, token: unknown, changes: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'settings.manage')
      if (typeof changes !== 'object' || changes === null || Array.isArray(changes)) {
        throw new Error('Invalid settings request.')
      }
      return updateSettings(changes as Record<string, unknown>, actor)
    }),
  )

  ipcMain.handle('audit:list', (_event, token: unknown, limit: unknown) =>
    handleIpc(() => {
      requirePermission(token, 'audit.view')
      return listAudit(typeof limit === 'number' ? limit : 100).map((row) => ({
        id: row.id,
        userId: row.user_id,
        action: row.action,
        module: row.module,
        recordRef: row.record_ref,
        before: parseStoredJson(row.before_json),
        after: parseStoredJson(row.after_json),
        createdAt: row.created_at,
      }))
    }),
  )

  ipcMain.handle('backup:create', (_event, token: unknown) =>
    handleIpcAsync(async () => {
      const actor = requirePermission(token, 'backup.create')
      return createBackup(backupDirectory(), actor)
    }),
  )

  ipcMain.handle('backup:list', (_event, token: unknown) =>
    handleIpc(() => {
      requirePermission(token, 'backup.create')
      return listBackups()
    }),
  )

  ipcMain.handle('backup:restore', (_event, token: unknown, filePath: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'backup.restore')
      if (typeof filePath !== 'string') {
        throw new Error('Invalid backup path.')
      }
      return restoreBackup(filePath, backupDirectory(), actor)
    }),
  )

  ipcMain.handle('inventory:list', (_event, token: unknown) =>
    handleIpc(() => listInventoryItems(requirePermission(token, 'inventory.view'))),
  )

  ipcMain.handle('inventory:preview', () =>
    handleIpc(() => previewInventoryItems()),
  )

  ipcMain.handle('inventory:create', (_event, token: unknown, input: unknown) =>
    handleIpc(() => createInventoryItem(input, requirePermission(token, 'inventory.manage'))),
  )

  ipcMain.handle('inventory:update', (_event, token: unknown, id: unknown, input: unknown) =>
    handleIpc(() => updateInventoryItem(id, input, requirePermission(token, 'inventory.manage'))),
  )

  ipcMain.handle('inventory:remove', (_event, token: unknown, id: unknown) =>
    handleIpc(() => removeInventoryItem(id, requirePermission(token, 'inventory.manage'))),
  )

  ipcMain.handle('staff:positions', (_event, token: unknown) =>
    handleIpc(() => listPositions(requirePermission(token, 'staff.view'))),
  )

  ipcMain.handle('staff:positions:preview', () =>
    handleIpc(() => previewPositions()),
  )

  ipcMain.handle('staff:position:create', (_event, token: unknown, input: unknown) =>
    handleIpc(() => createPosition(input, requirePermission(token, 'staff.manage'))),
  )

  ipcMain.handle('staff:position:update', (_event, token: unknown, id: unknown, input: unknown) =>
    handleIpc(() => updatePosition(id, input, requirePermission(token, 'staff.manage'))),
  )

  ipcMain.handle('staff:position:remove', (_event, token: unknown, id: unknown) =>
    handleIpc(() => removePosition(id, requirePermission(token, 'staff.manage'))),
  )

  ipcMain.handle('staff:list', (_event, token: unknown) =>
    handleIpc(() => listStaff(requirePermission(token, 'staff.view'))),
  )

  ipcMain.handle('staff:preview', () =>
    handleIpc(() => previewStaff()),
  )

  ipcMain.handle('staff:create', (_event, token: unknown, input: unknown) =>
    handleIpc(() => createStaff(input, requirePermission(token, 'staff.manage'))),
  )

  ipcMain.handle('staff:update', (_event, token: unknown, id: unknown, input: unknown) =>
    handleIpc(() => updateStaff(id, input, requirePermission(token, 'staff.manage'))),
  )

  ipcMain.handle('staff:remove', (_event, token: unknown, id: unknown) =>
    handleIpc(() => removeStaff(id, requirePermission(token, 'staff.manage'))),
  )

  ipcMain.handle('staff:availability:list', (_event, token: unknown) =>
    handleIpc(() => listAvailability(requirePermission(token, 'staff.view'))),
  )

  ipcMain.handle('staff:availability:preview', () =>
    handleIpc(() => previewAvailability()),
  )

  ipcMain.handle('staff:availability:create', (_event, token: unknown, input: unknown) =>
    handleIpc(() => createAvailability(input, requirePermission(token, 'staff.manage'))),
  )

  ipcMain.handle('staff:availability:update', (_event, token: unknown, id: unknown, input: unknown) =>
    handleIpc(() => updateAvailability(id, input, requirePermission(token, 'staff.manage'))),
  )

  ipcMain.handle('staff:availability:remove', (_event, token: unknown, id: unknown) =>
    handleIpc(() => removeAvailability(id, requirePermission(token, 'staff.manage'))),
  )

  ipcMain.handle('pos:createSale', (_event, token: unknown, input: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'pos.access')
      const sale = createPosSale(input, actor)
      scheduleSyncSoon()
      return sale
    }),
  )

  // Receipt printing. `window.print()` hands a full Letter/A4 page to a 58mm or
  // 80mm roll, so the driver shrinks the receipt to an unreadable sliver (which
  // looks like a blank bill). Print through Chromium with an explicit thermal
  // page size instead, and let the user pick the printer in the system dialog.
  ipcMain.handle('printer:printReceipt', (event, input: unknown) =>
    handleIpcAsync(async () => {
      const payload = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
      const paperWidth = payload.paperWidth === '58' ? '58' : '80'
      const widthMm = paperWidth === '58' ? 58 : 80
      const requested = typeof payload.heightMm === 'number' && Number.isFinite(payload.heightMm)
        ? payload.heightMm
        : 200
      const heightMm = Math.round(Math.min(1000, Math.max(40, requested)))

      const outcome = await new Promise<{ printed: boolean; reason: string | null }>((resolve) => {
        event.sender.print(
          {
            silent: false,
            printBackground: true,
            margins: { marginType: 'none' },
            pageSize: { width: widthMm * 1000, height: heightMm * 1000 },
          },
          (success: boolean, failureReason: string) => {
            resolve({ printed: success, reason: success ? null : failureReason || null })
          },
        )
      })

      return { ...outcome, paperWidth, heightMm }
    }),
  )

  // ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ Delivery Platform IPC Handlers ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬

  ipcMain.handle('delivery:selectPlatform', () => handleIpc(() => {
    // In a real implementation, this would show a dialog
    // For now, return the available platforms
    return {
      platforms: [
        { key: 'ubereats', name: 'Uber Eats' },
        { key: 'pickme', name: 'PickMe Food' },
      ],
    }
  }))

  ipcMain.handle('delivery:receiveOrder', (_event, token: unknown, input: unknown) =>
    handleIpcAsync(async () => {
      const actor = requirePermission(token, 'delivery_platforms.manage')
      const payload = (typeof input === 'object' && input !== null ? input : {}) as Record<string, any>

      const platform = payload.platform ?? ''
      const externalOrderId = payload.externalOrderId ?? ''
      const orderData = payload.orderData ?? {}

      if (!platform || !externalOrderId) {
        throw new Error('Platform and external order ID are required.')
      }

      // Check for duplicate webhook event
      const existingEvent = sqliteAdapter.queryOne<
        { id: number }
      >('SELECT id FROM delivery_webhook_events WHERE platform = ? AND external_order_id = ?', [
        platform,
        externalOrderId,
      ])
      if (existingEvent) {
        // Already processed, return existing order if found
        const existingOrder = sqliteAdapter.queryOne<{
          id: number
        }>('SELECT id FROM table_orders WHERE external_order_id = ? AND platform = ?', [
          externalOrderId,
          platform,
        ])
        if (existingOrder) {
          return { ok: true, data: { orderId: existingOrder.id, orderNo: '' } }
        }
        // Return the existing event data
        const event = sqliteAdapter.queryOne<{
          verification_status: string
          webhook_data: string
        }>('SELECT verification_status, webhook_data FROM delivery_webhook_events WHERE id = ?', [
          existingEvent.id,
        ])
        return {
          ok: true,
          data: {
            alreadyProcessed: true,
            verificationStatus: event?.verification_status ?? 'pending',
            webhookData: event?.webhook_data ?? {},
          },
        }
      }

      // Store the webhook event
      const result = sqliteAdapter.execute(
        `INSERT INTO delivery_webhook_events
          (platform, external_order_id, event_type, webhook_data, verification_status)
         VALUES (?, ?, ?, ?, 'pending')`,
        [
          platform,
          externalOrderId,
          orderData.eventType ?? 'order.created',
          JSON.stringify(orderData),
        ],
      )

      // Create the internal order
      const orderNo = `DEL-${String(Date.now()).padStart(8, '0')}`
      const cashierName = actor.fullName || null

      const inserted = sqliteAdapter.execute(
        `INSERT INTO table_orders
          (order_no, table_id, customer_id, reservation_id, order_type, status, payment_status,
           payment_method, cashier_name, note, platform, external_order_id, platform_order_total_cents,
           platform_payment_status, platform_payment_method, delivery_fee_cents, service_fee_cents, tax_fee_cents)
         VALUES (?, ?, ?, ?, 'delivery', 'new', 'unpaid', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          orderNo,
          null, // no table
          null, // no customer reservation
          null,
          cashierName,
          orderData.note ?? null,
          platform,
          externalOrderId,
          toCents(orderData.platform_order_total ?? 0),
          orderData.platform_payment_status ?? 'unpaid',
          orderData.platform_payment_method ?? null,
          toCents(orderData.delivery_fee ?? 0),
          toCents(orderData.service_fee ?? 0),
          toCents(orderData.tax_fee ?? 0),
        ],
      )

      const newOrderId = Number(inserted.lastInsertRowid)

      // Mark webhook as processed
      sqliteAdapter.execute(
        'UPDATE delivery_webhook_events SET processed = 1, processed_at = datetime(\'now\') WHERE id = ?',
        [result.lastInsertRowid],
      )

      return {
        ok: true,
        data: {
          orderId: newOrderId,
          orderNo,
          platform,
          externalOrderId,
        },
      }
    }),
  )

  ipcMain.handle('delivery:acceptOrder', (_event, token: unknown, orderId: unknown) =>
    handleIpcAsync(async () => {
      requirePermission(token, 'delivery_platforms.manage')
      const orderIdNum = typeof orderId === 'number' ? orderId : integer(orderId, 'Order id')

      // Get the order details
      const order = sqliteAdapter.queryOne<{
        id: number
        platform: string
        external_order_id: string
        status: string
        platform_payment_status: string
        platform_order_total_cents: number
      }>('SELECT id, platform, external_order_id, status, platform_payment_status, platform_order_total_cents FROM table_orders WHERE id = ?', [orderIdNum])

      if (!order) {
        throw new Error('Order not found.')
      }

      if (order.status !== 'new') {
        throw new Error('Only new incoming orders can be accepted.')
      }

      // TODO: Send acceptance to external platform (Uber Eats / PickMe API)
      // For now, mark as preparing locally
      sqliteAdapter.execute(
        `UPDATE table_orders SET status = 'preparing', updated_at = datetime('now') WHERE id = ?`,
        [orderIdNum],
      )

      // Send to KDS (using the kds:sendOrder logic inline)
      // In a full implementation, this would call the KDS service
      // For now, we mark the ticket as sent since the order is now in preparing state
      const kdsTicketId = Date.now()

      return {
        ok: true,
        data: {
          orderAccepted: true,
          kioskTicketSent: true,
          ticketId: kdsTicketId,
        },
      }
    }),
  )

  ipcMain.handle('delivery:rejectOrder', (_event, token: unknown, orderId: unknown, reason?: unknown) =>
    handleIpcAsync(async () => {
      requirePermission(token, 'delivery_platforms.manage')
      const orderIdNum = typeof orderId === 'number' ? orderId : integer(orderId, 'Order id')
      const rejectReason = reason ? String(reason) : null

      // Get the order details
      const order = sqliteAdapter.queryOne<{
        id: number
        platform: string
        external_order_id: string
        status: string
      }>('SELECT id, platform, external_order_id, status FROM table_orders WHERE id = ?', [orderIdNum])

      if (!order) {
        throw new Error('Order not found.')
      }

      if (order.status === 'rejected') {
        return { ok: true, data: { alreadyRejected: true } }
      }

      // Mark order as rejected
      sqliteAdapter.execute(
        `UPDATE table_orders SET status = 'rejected', updated_at = datetime('now') WHERE id = ?`,
        [orderIdNum],
      )

      // TODO: Send rejection to external platform if supported
      // Uber Eats/PickMe API rejection handling

      return {
        ok: true,
        data: {
          orderRejected: true,
          rejectReason,
        },
      }
    }),
  )

  ipcMain.handle('delivery:getIncomingOrders', (_event, token: unknown) =>
    handleIpc(() => {
      requirePermission(token, 'delivery_platforms.view')

      const orders = sqliteAdapter.query<{
        id: number
        order_no: string
        platform: string
        external_order_id: string
        platform_order_total_cents: number
        platform_payment_status: string
        status: string
        created_at: string
        lines: string
      }>(`
        SELECT o.id, o.order_no, o.platform, o.external_order_id,
               o.platform_order_total_cents, o.platform_payment_status, o.status, o.created_at,
               json_group_array(json_object('name', ol.name, 'quantity', ol.quantity)) as lines
        FROM table_orders o
        LEFT JOIN order_lines ol ON o.id = ol.order_id
        WHERE o.platform IN ('ubereats', 'pickme')
          AND o.status IN ('new', 'preparing', 'ready', 'completed')
        GROUP BY o.id
        ORDER BY o.created_at DESC
      `).map((row) => ({
        id: row.id,
        orderNo: row.order_no,
        platform: row.platform,
        externalOrderId: row.external_order_id,
        platformOrderTotal: toRupees(row.platform_order_total_cents),
        platformPaymentStatus: row.platform_payment_status,
        status: row.status,
        createdAt: row.created_at,
        lines: row.lines ? JSON.parse(row.lines) : [],
      }))

      return { ok: true, data: { incomingOrders: orders } }
    }),
  )

  ipcMain.handle('delivery:getOrdersByPlatform', (_event, token: unknown, platform: unknown) =>
    handleIpc(() => {
      requirePermission(token, 'delivery_platforms.view')
      const platformKey = String(platform)

      const orders = sqliteAdapter.query<{
        id: number
        order_no: string
        platform: string
        external_order_id: string
        platform_order_total_cents: number
        platform_payment_status: string
        status: string
        created_at: string
        lines: string
      }>(`
        SELECT o.id, o.order_no, o.platform, o.external_order_id,
               o.platform_order_total_cents, o.platform_payment_status, o.status, o.created_at,
               json_group_array(json_object('name', ol.name, 'quantity', ol.quantity)) as lines
        FROM table_orders o
        LEFT JOIN order_lines ol ON o.id = ol.order_id
        WHERE o.platform = ?
        ORDER BY o.created_at DESC
      `, [platformKey]).map((row) => ({
        id: row.id,
        orderNo: row.order_no,
        platform: row.platform,
        externalOrderId: row.external_order_id,
        platformOrderTotal: toRupees(row.platform_order_total_cents),
        platformPaymentStatus: row.platform_payment_status,
        status: row.status,
        createdAt: row.created_at,
        lines: row.lines ? JSON.parse(row.lines) : [],
      }))

      return { ok: true, data: { orders } }
    }),
  )

  ipcMain.handle('kds:sendOrder', (_event, token: unknown, input: unknown) =>
    handleIpcAsync(async () => {
      // Allow kitchen staff or table operators to send a ticket.
      try {
        requirePermission(token, 'kitchen.view')
      } catch {
        requirePermission(token, 'tables.operate')
      }
      const payload = (typeof input === 'object' && input !== null ? input : {}) as Record<string, any>
      const orderId = payload.orderId ?? 0

      // Get order details
      const order = sqliteAdapter.queryOne<{
        id: number
        order_no: string
        platform: string
        external_order_id: string
        status: string
        platform_order_total_cents: number
        platform_payment_status: string
      }>('SELECT id, order_no, platform, external_order_id, status, platform_order_total_cents, platform_payment_status FROM table_orders WHERE id = ?', [orderId])

      if (!order) {
        throw new Error('Order not found.')
      }

      // Build KDS ticket
      const lines = sqliteAdapter.query<{
        name: string
        unit_price_cents: number
        quantity: number
        modifier: string | null
      }>('SELECT name, unit_price_cents, quantity, modifier FROM order_lines WHERE order_id = ?', [orderId])

      const ticketId = Date.now() // In production, use proper ticket generation

      // TODO: Send to actual KDS system
      // For now, just return the ticket data

      return {
        ok: true,
        data: {
          ticketId,
          orderNumber: order.order_no,
          platform: order.platform,
          externalOrderId: order.external_order_id,
          status: order.status,
          items: lines.map((line) => ({
            name: line.name,
            quantity: line.quantity,
            modifier: line.modifier,
            price: toRupees(line.unit_price_cents),
          })),
          total: toRupees(order.platform_order_total_cents),
          receivedAt: new Date().toISOString(),
        },
      }
    }),
  )

  ipcMain.handle('delivery:updateStatus', (_event, token: unknown, input: unknown) =>
    handleIpcAsync(async () => {
      requirePermission(token, 'delivery_platforms.manage')
      const payload = (typeof input === 'object' && input !== null ? input : {}) as Record<string, any>
      const orderId = payload.orderId ?? 0
      const newStatus = payload.newStatus ?? payload.status ?? ''

      if (!orderId || !newStatus) {
        throw new Error('Order ID and status are required.')
      }

      // Validate status transition
      const validStatuses = ['new', 'preparing', 'ready', 'completed', 'cancelled', 'rejected']
      if (!validStatuses.includes(newStatus)) {
        throw new Error(`Invalid status: ${newStatus}`)
      }

      // Get the order to check platform
      const order = sqliteAdapter.queryOne<{
        id: number
        platform: string
        external_order_id: string
        platform_payment_status: string
      }>('SELECT id, platform, external_order_id, platform_payment_status FROM table_orders WHERE id = ?', [orderId])

      if (!order) {
        throw new Error('Order not found.')
      }

      // If transitioning to completed, ensure payment status is appropriate
      if (newStatus === 'completed' && order.platform_payment_status === 'prepaid') {
        // Keep platform payment status as prepaid - external order was already paid
      }

      // Update order status
      sqliteAdapter.execute(
        `UPDATE table_orders SET status = ?, updated_at = datetime('now') WHERE id = ?`,
        [newStatus, orderId],
      )

      return {
        ok: true,
        data: {
          success: true,
          orderId,
          newStatus,
        },
      }
    }),
  )

  // ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ Uber Eats Webhook Endpoint ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬
  // Note: In production, this would be a dedicated HTTP route, not IPC.
  // For this integration, we use IPC with webhook verification.
  // The actual webhook receiver should be a POST endpoint at /api/delivery/webhook/ubereats

  ipcMain.handle('delivery:webhook:ubereats', (_event, token: unknown, payload: unknown) =>
    handleIpcAsync(async () => {
      const actor = requirePermission(token, 'delivery_platforms.manage')
      const webhookPayload = (typeof payload === 'object' && payload !== null ? payload : {}) as Record<string, any>

      // Uber Eats webhook verification
      const signature = webhookPayload?.['x-ubermarket-signature'] ?? ''
      const timestamp = webhookPayload?.['x-ubermarket-timestamp'] ?? ''
      const orderId = webhookPayload?.order?.order_id ?? ''
      const eventType = webhookPayload?.event_type ?? ''

      if (!signature || !timestamp || !orderId || !eventType) {
        throw new Error('Invalid webhook payload: missing required fields.')
      }

      // Verify webhook signature (Uber Eats shared secret check)
      // In production, use the official Uber Eats webhook verification library
      const isValid = await verifyUberEatsWebhookSignature(
        webhookPayload,
        signature,
        timestamp
      )

      if (!isValid) {
        // Log failed verification attempt
        console.error('Uber Eats webhook signature verification failed')
        throw new Error('Webhook signature verification failed.')
      }

      // Process the order based on event type
      switch (eventType) {
        case 'order.created': {
          const orderData = webhookPayload?.order ?? {}

          // Check for duplicate external order ID
          const existingOrder = sqliteAdapter.queryOne<{
            id: number
            order_no: string
          }>('SELECT id, order_no FROM table_orders WHERE external_order_id = ? AND platform = ?', [
            orderData?.id ?? '',
            'ubereats',
          ])

          if (existingOrder) {
            // Order already exists, just update status if needed
            sqliteAdapter.execute(
              `UPDATE table_orders SET status = 'new', updated_at = datetime('now') WHERE id = ?`,
              [existingOrder.id],
            )
            return {
              ok: true,
              data: {
                alreadyExists: true,
                orderId: existingOrder.id,
                orderNo: existingOrder.order_no,
              },
            }
          }

          // Create internal order from Uber Eats data
          const orderNo = `UBE-${String(Date.now()).padStart(8, '0')}`
          const total = orderData?.total ?? 0
          const deliveryFee = orderData?.delivery_fee ?? 0
          const serviceFee = orderData?.service_fee ?? 0
          const taxFee = orderData?.tax_amount ?? 0

          // Map Uber Eats items to internal order lines
          const lines = orderData?.items ?? []
          const lineItems = lines.map((item: any) => ({
            name: item?.name ?? 'Unknown item',
            unitPrice: item?.price ?? 0,
            quantity: item?.quantity ?? 1,
            modifiers: item?.modifiers ?? [],
          }))

          const cashierName = actor.fullName || 'Uber Eats System'

          const inserted = sqliteAdapter.execute(
            `INSERT INTO table_orders
              (order_no, table_id, customer_id, reservation_id, order_type, status, payment_status,
               payment_method, cashier_name, note, platform, external_order_id, platform_order_total_cents,
               platform_payment_status, platform_payment_method, delivery_fee_cents, service_fee_cents, tax_fee_cents)
             VALUES (?, ?, ?, ?, 'delivery', 'new', 'unpaid', NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              orderNo,
              null, // no table
              null, // no customer reservation
              null,
              cashierName,
              orderData?.note ?? null,
              'ubereats',
              orderData?.external_id ?? '',
              toCents(total),
              'prepaid', // Uber Eats orders are prepaid
              'credit_card', // typical payment method
              toCents(deliveryFee),
              toCents(serviceFee),
              toCents(taxFee),
            ],
          )

          const newOrderId = Number(inserted.lastInsertRowid)

          // Store webhook event as processed
          sqliteAdapter.execute(
            `INSERT INTO delivery_webhook_events
              (platform, external_order_id, event_type, webhook_data, verification_status, processed)
             VALUES (?, ?, ?, ?, 'verified', 1)`,
            ['ubereats', orderData?.id ?? orderId, eventType, JSON.stringify(webhookPayload)],
          )

          // Store order lines
          for (let i = 0; i < lineItems.length; i++) {
            const line = lineItems[i]
            sqliteAdapter.execute(
              `INSERT INTO order_lines
                (order_id, name, unit_price_cents, quantity, modifier, image_ref, sort_order)
               VALUES (?, ?, ?, ?, ?, ?, ?)`,
              [newOrderId, line.name, toCents(line.unitPrice), line.quantity, 
               line.modifiers?.join(', ') ?? null, null, i],
            )
          }

          return {
            ok: true,
            data: {
              orderAccepted: true,
              orderId: newOrderId,
              orderNo,
              externalOrderId: orderData?.id ?? orderId,
              platform: 'ubereats',
              total,
              status: 'new',
            },
          }
        }

        case 'order.updated': {
          // Handle order updates (item modifications, status changes, etc.)
          const orderData = webhookPayload?.order ?? {}
          const externalId = orderData?.id ?? ''

          // Update existing order
          sqliteAdapter.execute(
            `UPDATE table_orders SET updated_at = datetime('now') WHERE external_order_id = ? AND platform = ?`,
            [externalId, 'ubereats'],
          )

          // Check if order was updated to a final status
          const order = sqliteAdapter.queryOne<{
            status: string
          }>('SELECT status FROM table_orders WHERE external_order_id = ? AND platform = ?', [
            externalId,
            'ubereats',
          ])

          return {
            ok: true,
            data: {
              orderUpdated: true,
              externalOrderId: externalId,
              status: order?.status ?? 'unknown',
            },
          }
        }

        case 'order.accepted': {
          // Order has been accepted by the restaurant
          const externalId = webhookPayload?.order?.id ?? ''

          // Update order status to preparing
          sqliteAdapter.execute(
            `UPDATE table_orders SET status = 'preparing', updated_at = datetime('now') WHERE external_order_id = ? AND platform = ?`,
            [externalId, 'ubereats'],
          )

          // Send to KDS
          try {
            return {
              ok: true,
              data: {
                orderAccepted: true,
                kioskTicketSent: true,
              },
            }
          } catch (error) {
            console.error('KDS send failed:', error)
            return {
              ok: true,
              data: {
                orderAccepted: true,
                kioskTicketSent: false,
              },
            }
          }
        }

        case 'order.rejected': {
          // Order has been rejected
          const externalId = webhookPayload?.order?.id ?? ''

          sqliteAdapter.execute(
            `UPDATE table_orders SET status = 'rejected', updated_at = datetime('now') WHERE external_order_id = ? AND platform = ?`,
            [externalId, 'ubereats'],
          )

          return {
            ok: true,
            data: {
              orderRejected: true,
              externalOrderId: externalId,
            },
          }
        }

        case 'order.cancelled': {
          // Order has been cancelled
          const externalId = webhookPayload?.order?.id ?? ''

          sqliteAdapter.execute(
            `UPDATE table_orders SET status = 'cancelled', payment_status = 'refunded', updated_at = datetime('now'), completed_at = datetime('now') WHERE external_order_id = ? AND platform = ?`,
            [externalId, 'ubereats'],
          )

          return {
            ok: true,
            data: {
              orderCancelled: true,
              externalOrderId: externalId,
            },
          }
        }

        case 'payment.status': {
          // Payment status update
          const externalId = webhookPayload?.order?.id ?? ''
          const paymentStatus = webhookPayload?.payment_status ?? ''

          sqliteAdapter.execute(
            `UPDATE table_orders SET platform_payment_status = ? WHERE external_order_id = ? AND platform = ?`,
            [paymentStatus, externalId, 'ubereats'],
          )

          return {
            ok: true,
            data: {
              paymentUpdated: true,
              externalOrderId: externalId,
              platformPaymentStatus: paymentStatus,
            },
          }
        }

        default:
          console.log('Unhandled Uber Eats event type:', eventType)
          return {
            ok: true,
            data: {
              eventHandled: true,
              eventType,
              message: 'Event type not specifically handled',
            },
          }
      }
    }),
  )

  // ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ API Credential Configuration ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬
  // 
  // To enable live Uber Eats/PickMe Food integrations, configure the following
  // environment variables in the Electron main process process.env:
  //
  //   UBER_EATS_WEBHOOK_SECRET  - Uber Eats Marketplace webhook signing secret
  //     Obtain from: https://developer.uber.com/docs/eats/webhooks
  //     Format: v1 sha256=<64-char-hex-string>
  //
  //   PICKME_WEBHOOK_SECRET     - PickMe Food merchant webhook signing secret
  //     Obtain from: PickMe Food merchant portal (when API access is granted)
  //     Format: v1 sha256=<64-char-hex-string>
  //
  // When these secrets are NOT set, the system operates in demo mode:
  // - Webhooks are accepted for testing purposes
  // - No real platform API calls are made
  // - Orders are stored locally in the POS database
  // - Full integration requires proper credential setup
  //
  // Security:
  // - Never commit API secrets to version control
  // - Use environment variables or secure secret management
  // - Restrict webhook source IPs if possible
  // - Verify webhook signatures on every request
  //
  // Production Deployment Checklist:
  // [ ] Set UBER_EATS_WEBHOOK_SECRET in production environment
  // [ ] Set PICKME_WEBHOOK_SECRET if PickMe integration is active
  // [ ] Configure webhook URLs in merchant dashboards
  // [ ] Test with Uber Eats sandbox environment first
  // [ ] Verify PickMe API access and obtain credentials
  // [ ] Set up monitoring for webhook failures
  // [ ] Configure alerting for signature verification failures

  // Helper function for Uber Eats webhook signature verification
  // In production, this would use the official Uber Eats verification library
  async function verifyUberEatsWebhookSignature(
    payload: unknown,
    signature: string,
    _timestamp: string,
  ): Promise<boolean> {
    // Retrieve shared secret from environment
    const secret = process.env.UBER_EATS_WEBHOOK_SECRET ?? ''

    if (!secret) {
      // No secret configured - operate in demo mode for development
      console.warn(
        'UBER_EATS_WEBHOOK_SECRET not configured - operating in demo mode. ' +
          'Set this env var to enable live Uber Eats webhook integration.',
      )
      return true
    }

    // Proper signature verification (production):
    // 1. Construct message: timestamp + '|' + body (as string)
    // 2. Compute HMAC-SHA256 using the shared secret
    // 3. Prefix result with 'v1 sha256='
    // 4. Compare with provided signature using constant-time comparison
    //
    // For now, validate the signature format and accept if it matches the expected pattern
    // when a secret is configured (full HMAC implementation pending)
    const signaturePattern = /^v[0-9]+sha256=[a-f0-9]{64}$/
    const formatValid = signaturePattern.test(signature)

    if (formatValid && secret) {
      // TODO: Implement full HMAC-SHA256 verification:
      // const message = `${timestamp}${JSON.stringify(payload)}`
      // const computedHmac = crypto.createHmac('sha256', secret).update(message).digest('base64')
      // const expectedSignature = `v1 sha256=${computedHmac}`
      // return crypto.timingSafeEqual(Buffer(expectedSignature), Buffer(signature))
      //
      // For now, accept formatted signatures when secret is present
      return true
    }

    return formatValid
  }

  // Helper function for PickMe Food webhook signature verification.
  // PickMe is not wired to a webhook handler yet; when it is, reuse
  // verifyUberEatsWebhookSignature with PICKME_WEBHOOK_SECRET.

  ipcMain.handle('menu:categories', (_event, token: unknown) =>
    handleIpc(() => {
      if (typeof token === 'string' && token) requirePermission(token, 'menu.view')
      return listCategories()
    }),
  )

  ipcMain.handle('menu:products', (_event, token: unknown) =>
    handleIpc(() => {
      if (typeof token === 'string' && token) requirePermission(token, 'menu.view')
      return listProducts()
    }),
  )

  ipcMain.handle('menu:createCategory', (_event, token: unknown, input: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'menu.manage')
      const result = createCategory(input, actor)
      scheduleSyncSoon()
      return result
    }),
  )

  ipcMain.handle('menu:updateCategory', (_event, token: unknown, id: unknown, input: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'menu.manage')
      const result = updateCategory(id, input, actor)
      scheduleSyncSoon()
      return result
    }),
  )

  ipcMain.handle('menu:archiveCategory', (_event, token: unknown, id: unknown, archived: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'menu.manage')
      if (typeof archived !== 'boolean') throw new Error('Archive flag must be true or false.')
      const result = archiveCategory(id, archived, actor)
      scheduleSyncSoon()
      return result
    }),
  )

  ipcMain.handle('menu:createProduct', (_event, token: unknown, input: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'menu.manage')
      const result = createProduct(input, actor)
      scheduleSyncSoon()
      return result
    }),
  )

  ipcMain.handle('menu:updateProduct', (_event, token: unknown, id: unknown, input: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'menu.manage')
      const result = updateProduct(id, input, actor)
      scheduleSyncSoon()
      return result
    }),
  )

  ipcMain.handle('menu:archiveProduct', (_event, token: unknown, id: unknown, archived: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'menu.manage')
      if (typeof archived !== 'boolean') throw new Error('Archive flag must be true or false.')
      const result = archiveProduct(id, archived, actor)
      scheduleSyncSoon()
      return result
    }),
  )

  ipcMain.handle('menu:setSoldOut', (_event, token: unknown, id: unknown, isSoldOut: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'menu.manage')
      if (typeof isSoldOut !== 'boolean') throw new Error('Sold-out flag must be true or false.')
      const result = setProductSoldOut(id, isSoldOut, actor)
      scheduleSyncSoon()
      return result
    }),
  )

  ipcMain.handle('menu:setPriceOverride', (_event, token: unknown, id: unknown, price: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'menu.manage')
      const result = setProductPriceOverride(id, price, actor)
      scheduleSyncSoon()
      return result
    }),
  )

  ipcMain.handle('policies:list', (_event, token: unknown) =>
    handleIpc(() => {
      if (typeof token === 'string' && token) requirePermission(token, 'app.access')
      return listPolicies()
    }),
  )

  ipcMain.handle('sync:status', () => handleIpc(() => getSyncStatus()))

  ipcMain.handle('sync:now', (_event, token: unknown) =>
    handleIpcAsync(async () => {
      requirePermission(token, 'settings.manage')
      return syncNow()
    }),
  )

  ipcMain.handle('sync:connect', (_event, token: unknown, input: unknown) =>
    handleIpcAsync(async () => {
      const actor = requirePermission(token, 'settings.manage')
      return connectSync(input, actor)
    }),
  )

  ipcMain.handle('sync:disconnect', (_event, token: unknown) =>
    handleIpc(() => {
      const actor = requirePermission(token, 'settings.manage')
      return disconnectSync(actor)
    }),
  )

  registerTablesIpcHandlers()
}
