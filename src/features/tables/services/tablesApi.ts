import { getElectronApi, unwrap } from '../../../services/ipc'
import type {
  BillSplitRecord,
  DiningTableRecord,
  ReservationFormInput,
  ReservationRecord,
  SplitBillInput,
  TableFormInput,
  TableOrderRecord,
  TablesSnapshot,
  UnmergeResult,
  ZoneFormInput,
  ZoneRecord,
} from '../types'

const api = () => getElectronApi().tables

export async function loadTables(token: string | null): Promise<TablesSnapshot> {
  const result = token ? await api().list(token) : await api().preview()
  return unwrap(result)
}

export async function createTable(token: string, input: TableFormInput): Promise<DiningTableRecord> {
  return unwrap(await api().create(token, input))
}

export async function updateTable(token: string, input: TableFormInput): Promise<DiningTableRecord> {
  return unwrap(await api().update(token, { ...input, id: input.id }))
}

export async function deleteTable(token: string, tableId: number): Promise<{ deleted: boolean }> {
  return unwrap(await api().delete(token, tableId))
}

export async function setTableStatus(
  token: string,
  tableId: number,
  status: string,
): Promise<DiningTableRecord> {
  return unwrap(await api().setStatus(token, tableId, status))
}

export async function saveTableLayout(
  token: string,
  positions: Array<{ id: number; x: number; y: number; width: number; height: number }>,
): Promise<DiningTableRecord[]> {
  return unwrap(await api().saveLayout(token, positions))
}

export async function createZone(token: string, input: ZoneFormInput): Promise<ZoneRecord> {
  return unwrap(await api().createZone(token, input))
}

export async function updateZone(token: string, input: ZoneFormInput): Promise<ZoneRecord> {
  return unwrap(await api().updateZone(token, input))
}

export async function deleteZone(token: string, zoneId: number): Promise<{ deleted: boolean }> {
  return unwrap(await api().deleteZone(token, zoneId))
}

export async function archiveZone(token: string, zoneId: number, archived: boolean): Promise<ZoneRecord> {
  return unwrap(await api().archiveZone(token, zoneId, archived))
}

export async function assignTableWaiter(
  token: string,
  tableId: number,
  userId: number | null,
): Promise<DiningTableRecord> {
  return unwrap(await api().assignWaiter(token, tableId, userId))
}

export async function assignZoneWaiter(
  token: string,
  zoneId: number,
  userId: number | null,
): Promise<{ zoneId: number; userId: number | null; tablesUpdated: number }> {
  return unwrap(await api().assignZoneWaiter(token, zoneId, userId))
}

export async function setTableGuests(
  token: string,
  tableId: number,
  guests: number,
): Promise<DiningTableRecord> {
  return unwrap(await api().setGuests(token, tableId, guests))
}

export async function seatGuests(
  token: string,
  tableId: number,
  guests: number,
): Promise<DiningTableRecord> {
  return unwrap(await api().seatGuests(token, tableId, guests))
}

export async function createReservation(
  token: string,
  input: ReservationFormInput,
): Promise<ReservationRecord> {
  return unwrap(await api().reservations.create(token, input))
}

export async function updateReservation(
  token: string,
  input: ReservationFormInput & { id: number },
): Promise<ReservationRecord> {
  return unwrap(await api().reservations.update(token, input))
}

export async function assignReservation(
  token: string,
  reservationId: number,
  tableId: number,
): Promise<ReservationRecord> {
  return unwrap(await api().reservations.assign(token, reservationId, tableId))
}

export async function checkInReservation(
  token: string,
  reservationId: number,
): Promise<ReservationRecord> {
  return unwrap(await api().reservations.checkIn(token, reservationId))
}

export async function seatReservation(
  token: string,
  reservationId: number,
): Promise<ReservationRecord> {
  return unwrap(await api().reservations.seat(token, reservationId))
}

export async function completeReservation(
  token: string,
  reservationId: number,
): Promise<ReservationRecord> {
  return unwrap(await api().reservations.complete(token, reservationId))
}

export async function cancelReservation(
  token: string,
  reservationId: number,
): Promise<ReservationRecord> {
  return unwrap(await api().reservations.cancel(token, reservationId))
}

export async function openTableOrder(
  token: string,
  input: {
    tableId: number
    customerId: number | null
    reservationId: number | null
    guests?: number
    note: string
  },
): Promise<TableOrderRecord> {
  return unwrap(await api().orders.open(token, input))
}

export async function advanceOrder(
  token: string,
  orderId: number,
  status: string,
): Promise<TableOrderRecord> {
  return unwrap(await api().orders.advance(token, orderId, status))
}

export async function reopenOrder(token: string, orderId: number): Promise<TableOrderRecord> {
  return unwrap(await api().orders.reopen(token, orderId))
}

export async function transferTable(
  token: string,
  sourceTableId: number,
  destinationTableId: number,
): Promise<TableOrderRecord> {
  return unwrap(await api().transfer(token, sourceTableId, destinationTableId))
}

export async function mergeTables(
  token: string,
  primaryTableId: number,
  tableIds: number[],
): Promise<TableOrderRecord> {
  return unwrap(await api().merge(token, primaryTableId, tableIds))
}

export async function splitBill(
  token: string,
  orderId: number,
  splits: SplitBillInput,
): Promise<BillSplitRecord[]> {
  return unwrap(await api().splitBill(token, orderId, splits))
}

export async function printOrderBill(
  token: string,
  orderId: number,
): Promise<TableOrderRecord> {
  return unwrap(await api().printBill(token, orderId))
}

export async function sendOrderToKds(
  token: string,
  orderId: number,
): Promise<{ ticketId: number; orderNumber: string }> {
  return unwrap(await api().orders.sendToKds(token, orderId))
}

export async function sendOrderToKitchen(
  token: string,
  orderId: number,
): Promise<TableOrderRecord> {
  return unwrap(await api().orders.sendToKitchen(token, orderId))
}

export async function setOrderLineKitchenStatus(
  token: string,
  orderId: number,
  lineId: number,
  status: 'preparing' | 'ready' | 'served',
): Promise<TableOrderRecord> {
  return unwrap(await api().orders.setLineStatus(token, orderId, lineId, status))
}

export async function addOrderLine(
  token: string,
  orderId: number,
  line: {
    name: string
    unitPrice: number
    quantity: number
    modifier: string | null
    station?: string
    productId?: string | null
  },
): Promise<TableOrderRecord> {
  return unwrap(await api().orders.addLine(token, orderId, line))
}

export async function updateOrderLine(
  token: string,
  orderId: number,
  lineId: number,
  patch: { quantity?: number; modifier?: string | null; name?: string },
): Promise<TableOrderRecord> {
  return unwrap(await api().orders.updateLine(token, orderId, lineId, patch))
}

export async function removeOrderLine(
  token: string,
  orderId: number,
  lineId: number,
): Promise<TableOrderRecord> {
  return unwrap(await api().orders.removeLine(token, orderId, lineId))
}

export async function setOrderNote(
  token: string,
  orderId: number,
  note: string | null,
): Promise<TableOrderRecord> {
  return unwrap(await api().orders.setNote(token, orderId, note))
}

export async function settleOrder(token: string, orderId: number): Promise<TableOrderRecord> {
  return unwrap(await api().orders.settle(token, orderId))
}

export async function requestOrderBill(token: string, orderId: number): Promise<TableOrderRecord> {
  return unwrap(await api().orders.requestBill(token, orderId))
}

export async function unmergeTables(
  token: string,
  mergeId: number,
): Promise<UnmergeResult> {
  return unwrap(await api().unmerge(token, mergeId))
}
