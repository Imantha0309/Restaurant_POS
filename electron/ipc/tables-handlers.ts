import { ipcMain } from 'electron'

import { handleIpc } from '../services/error-handling'
import { readTableCounts } from '../services/tables-shared'
import {
  assignReservation,
  cancelReservation,
  checkInReservation,
  completeReservation,
  createReservation,
  listReservations,
  seatReservation,
  updateReservation,
} from '../services/reservations-service'
import {
  addOrderLine,
  applyOrderCharges,
  advanceOrderStatus,
  cancelOrderLine,
  mergeTables,
  openTableOrder,
  printOrderBill,
  recordOrderPayment,
  removeOrderLine,
  reopenOrder,
  requestOrderBill,
  sendOrderToKitchen,
  sendPosOrderToKitchen,
  setOrderLineKitchenStatus,
  setOrderNote,
  settleOrder,
  splitBill,
  transferTable,
  unmergeTables,
  updateOrderLine,
} from '../services/table-orders-service'
import {
  archiveZone,
  assignTableWaiter,
  assignZoneWaiter,
  createTable,
  createZone,
  deleteTable,
  deleteZone,
  getTablesPreview,
  getTablesSnapshot,
  saveTableLayout,
  seatGuests,
  setTableGuests,
  setTableStatus,
  updateTable,
  updateZone,
} from '../services/tables-service'

export function registerTablesIpcHandlers(): void {
  ipcMain.handle('tables:list', (_event, token: unknown) =>
    handleIpc(() => getTablesSnapshot(token)),
  )
  ipcMain.handle('tables:preview', () => handleIpc(() => getTablesPreview()))
  // Counts only, no names or notes, so no session is needed (same as the preview).
  ipcMain.handle('tables:summary', () => handleIpc(() => readTableCounts()))

  ipcMain.handle('tables:create', (_event, token: unknown, input: unknown) =>
    handleIpc(() => createTable(token, input)),
  )
  ipcMain.handle('tables:update', (_event, token: unknown, input: unknown) =>
    handleIpc(() => updateTable(token, input)),
  )
  ipcMain.handle('tables:delete', (_event, token: unknown, tableId: unknown) =>
    handleIpc(() => deleteTable(token, tableId)),
  )
  ipcMain.handle('tables:setStatus', (_event, token: unknown, tableId: unknown, status: unknown) =>
    handleIpc(() => setTableStatus(token, tableId, status)),
  )
  ipcMain.handle('tables:saveLayout', (_event, token: unknown, positions: unknown) =>
    handleIpc(() => saveTableLayout(token, positions)),
  )

  ipcMain.handle('tables:createZone', (_event, token: unknown, input: unknown) =>
    handleIpc(() => createZone(token, input)),
  )
  ipcMain.handle('tables:updateZone', (_event, token: unknown, input: unknown) =>
    handleIpc(() => updateZone(token, input)),
  )
  ipcMain.handle('tables:deleteZone', (_event, token: unknown, zoneId: unknown) =>
    handleIpc(() => deleteZone(token, zoneId)),
  )
  ipcMain.handle('tables:archiveZone', (_event, token: unknown, zoneId: unknown, archived: unknown) =>
    handleIpc(() => archiveZone(token, zoneId, archived)),
  )
  ipcMain.handle('tables:assignWaiter', (
    _event,
    token: unknown,
    tableId: unknown,
    userId: unknown,
  ) => handleIpc(() => assignTableWaiter(token, tableId, userId)))
  ipcMain.handle('tables:assignZoneWaiter', (
    _event,
    token: unknown,
    zoneId: unknown,
    userId: unknown,
  ) => handleIpc(() => assignZoneWaiter(token, zoneId, userId)))
  ipcMain.handle('tables:setGuests', (_event, token: unknown, tableId: unknown, guests: unknown) =>
    handleIpc(() => setTableGuests(token, tableId, guests)),
  )
  ipcMain.handle('tables:seatGuests', (_event, token: unknown, tableId: unknown, guests: unknown) =>
    handleIpc(() => seatGuests(token, tableId, guests)),
  )

  ipcMain.handle('reservations:list', (_event, token: unknown) =>
    handleIpc(() => listReservations(token)),
  )
  ipcMain.handle('reservations:create', (_event, token: unknown, input: unknown) =>
    handleIpc(() => createReservation(token, input)),
  )
  ipcMain.handle('reservations:update', (_event, token: unknown, input: unknown) =>
    handleIpc(() => updateReservation(token, input)),
  )
  ipcMain.handle('reservations:assign', (
    _event,
    token: unknown,
    reservationId: unknown,
    tableId: unknown,
  ) => handleIpc(() => assignReservation(token, reservationId, tableId)))
  ipcMain.handle('reservations:checkIn', (_event, token: unknown, reservationId: unknown) =>
    handleIpc(() => checkInReservation(token, reservationId)),
  )
  ipcMain.handle('reservations:seat', (_event, token: unknown, reservationId: unknown) =>
    handleIpc(() => seatReservation(token, reservationId)),
  )
  ipcMain.handle('reservations:complete', (_event, token: unknown, reservationId: unknown) =>
    handleIpc(() => completeReservation(token, reservationId)),
  )
  ipcMain.handle('reservations:cancel', (_event, token: unknown, reservationId: unknown) =>
    handleIpc(() => cancelReservation(token, reservationId)),
  )

  ipcMain.handle('tableOrders:open', (_event, token: unknown, input: unknown) =>
    handleIpc(() => openTableOrder(token, input)),
  )
  ipcMain.handle('tableOrders:advance', (
    _event,
    token: unknown,
    orderId: unknown,
    status: unknown,
    reason: unknown,
  ) => handleIpc(() => advanceOrderStatus(token, orderId, status, reason)))
  ipcMain.handle('tableOrders:reopen', (_event, token: unknown, orderId: unknown) =>
    handleIpc(() => reopenOrder(token, orderId)),
  )
  ipcMain.handle('tableOrders:applyCharges', (_event, token: unknown, orderId: unknown) =>
    handleIpc(() => applyOrderCharges(token, orderId)),
  )
  ipcMain.handle(
    'tableOrders:addLine',
    (_event, token: unknown, orderId: unknown, line: unknown) =>
      handleIpc(() => addOrderLine(token, orderId, line)),
  )
  ipcMain.handle(
    'tableOrders:updateLine',
    (_event, token: unknown, orderId: unknown, lineId: unknown, patch: unknown) =>
      handleIpc(() => updateOrderLine(token, orderId, lineId, patch)),
  )
  ipcMain.handle(
    'tableOrders:removeLine',
    (_event, token: unknown, orderId: unknown, lineId: unknown) =>
      handleIpc(() => removeOrderLine(token, orderId, lineId)),
  )
  ipcMain.handle('tableOrders:sendToKitchen', (
    _event,
    token: unknown,
    orderId: unknown,
    stockOverride: unknown,
  ) => handleIpc(() => sendOrderToKitchen(token, orderId, stockOverride)))
  ipcMain.handle('tableOrders:sendFromPos', (_event, token: unknown, input: unknown) =>
    handleIpc(() => sendPosOrderToKitchen(token, input)),
  )
  ipcMain.handle(
    'tableOrders:setLineStatus',
    (_event, token: unknown, orderId: unknown, lineId: unknown, status: unknown) =>
      handleIpc(() => setOrderLineKitchenStatus(token, orderId, lineId, status)),
  )
  ipcMain.handle(
    'tableOrders:cancelLine',
    (_event, token: unknown, orderId: unknown, lineId: unknown, reason: unknown) =>
      handleIpc(() => cancelOrderLine(token, orderId, lineId, reason)),
  )
  ipcMain.handle(
    'tableOrders:setNote',
    (_event, token: unknown, orderId: unknown, note: unknown) =>
      handleIpc(() => setOrderNote(token, orderId, note)),
  )
  ipcMain.handle('tableOrders:settle', (_event, token: unknown, orderId: unknown) =>
    handleIpc(() => settleOrder(token, orderId)),
  )
  ipcMain.handle(
    'tableOrders:recordPayment',
    (_event, token: unknown, orderId: unknown, payment: unknown) =>
      handleIpc(() => recordOrderPayment(token, orderId, payment)),
  )
  ipcMain.handle('tables:transfer', (
    _event,
    token: unknown,
    sourceTableId: unknown,
    destinationTableId: unknown,
  ) => handleIpc(() => transferTable(token, sourceTableId, destinationTableId)))
  ipcMain.handle('tables:merge', (
    _event,
    token: unknown,
    primaryTableId: unknown,
    tableIds: unknown,
  ) => handleIpc(() => mergeTables(token, primaryTableId, tableIds)))
  ipcMain.handle('tables:splitBill', (
    _event,
    token: unknown,
    orderId: unknown,
    splits: unknown,
  ) => handleIpc(() => splitBill(token, orderId, splits)))
  ipcMain.handle('tableOrders:printBill', (_event, token: unknown, orderId: unknown) =>
    handleIpc(() => printOrderBill(token, orderId)),
  )
  ipcMain.handle('tableOrders:requestBill', (_event, token: unknown, orderId: unknown) =>
    handleIpc(() => requestOrderBill(token, orderId)),
  )
  ipcMain.handle('tables:unmerge', (_event, token: unknown, mergeId: unknown) =>
    handleIpc(() => unmergeTables(token, mergeId)),
  )
}
