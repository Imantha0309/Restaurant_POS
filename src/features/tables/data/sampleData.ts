import type { TablesSnapshot } from '../types'

const now = new Date()
const iso = (minsAgo: number) => new Date(now.getTime() - minsAgo * 60000).toISOString()
const todayAt = (h: number, m: number) => {
  const d = new Date(now); d.setHours(h, m, 0, 0); return d.toISOString()
}

export const SAMPLE_TABLES_SNAPSHOT: TablesSnapshot = {
  zones: [
    { id: 1, key: 'indoor', name: 'Indoor', description: 'Main hall', sortOrder: 1, isArchived: false },
    { id: 2, key: 'outdoor', name: 'Outdoor', description: 'Patio', sortOrder: 2, isArchived: false },
    { id: 3, key: 'vip', name: 'VIP', description: 'Private', sortOrder: 3, isArchived: false },
  ],
  tables: [
    { id: 1, number: 'T-01', shape: 'square', seats: 2, zoneId: 1, zoneName: 'Indoor', zoneKey: 'indoor', status: 'available', x: 40, y: 40, width: 84, height: 84, waiterUserId: 1, waiterName: 'Kasun', occupancyStartedAt: null, lastOrderAt: null, guests: 0, minCharge: 0, activeReservationId: null, notes: null },
    { id: 2, number: 'T-02', shape: 'square', seats: 4, zoneId: 1, zoneName: 'Indoor', zoneKey: 'indoor', status: 'occupied', x: 160, y: 40, width: 96, height: 96, waiterUserId: 1, waiterName: 'Kasun', occupancyStartedAt: iso(35), lastOrderAt: iso(20), guests: 3, minCharge: 0, activeReservationId: null, notes: null },
    { id: 3, number: 'T-03', shape: 'round', seats: 4, zoneId: 1, zoneName: 'Indoor', zoneKey: 'indoor', status: 'reserved', x: 300, y: 40, width: 96, height: 96, waiterUserId: 2, waiterName: 'Nimali', occupancyStartedAt: null, lastOrderAt: null, guests: 4, minCharge: 0, activeReservationId: 1, notes: null },
    { id: 4, number: 'T-04', shape: 'rectangle', seats: 6, zoneId: 2, zoneName: 'Outdoor', zoneKey: 'outdoor', status: 'cleaning', x: 40, y: 180, width: 140, height: 90, waiterUserId: null, waiterName: null, occupancyStartedAt: null, lastOrderAt: iso(90), guests: 0, minCharge: 0, activeReservationId: null, notes: 'Needs wipe down' },
    { id: 5, number: 'T-05', shape: 'square', seats: 2, zoneId: 2, zoneName: 'Outdoor', zoneKey: 'outdoor', status: 'available', x: 220, y: 180, width: 84, height: 84, waiterUserId: 2, waiterName: 'Nimali', occupancyStartedAt: null, lastOrderAt: null, guests: 0, minCharge: 0, activeReservationId: null, notes: null },
    { id: 6, number: 'T-06', shape: 'round', seats: 8, zoneId: 3, zoneName: 'VIP', zoneKey: 'vip', status: 'occupied', x: 60, y: 320, width: 120, height: 120, waiterUserId: 1, waiterName: 'Kasun', occupancyStartedAt: iso(10), lastOrderAt: iso(5), guests: 5, minCharge: 5000, activeReservationId: null, notes: 'Birthday' },
  ],
  customers: [
    { id: 1, name: 'Walk-in', phone: null, email: null, notes: null, orderCount: 12, lastOrderAt: iso(20) },
    { id: 2, name: 'Nadeesha Perera', phone: '0771234567', email: null, notes: null, orderCount: 3, lastOrderAt: iso(60) },
    { id: 3, name: 'Amal Silva', phone: '0719876543', email: null, notes: 'Prefers window', orderCount: 5, lastOrderAt: iso(300) },
  ],
  reservations: [
    { id: 1, customerId: 2, customerName: 'Nadeesha Perera', customerPhone: '0771234567', tableId: 3, tableName: 'T-03', reservationAt: todayAt(19, 0), guests: 4, status: 'upcoming', paymentStatus: 'pending', notes: 'Anniversary', checkedInAt: null, preferredZoneId: 1, preferredZoneName: 'Indoor', specialRequests: 'Window seat' },
    { id: 2, customerId: 3, customerName: 'Amal Silva', customerPhone: '0719876543', tableId: null, tableName: null, reservationAt: todayAt(20, 30), guests: 2, status: 'upcoming', paymentStatus: 'pending', notes: null, checkedInAt: null, preferredZoneId: 2, preferredZoneName: 'Outdoor', specialRequests: null },
  ],
  orders: [
    {
      id: 101, orderNo: 'BR1-TERM-01-000101', tableId: 2, tableName: 'T-02', customerId: 1, customerName: 'Walk-in',
      reservationId: null, orderType: 'dine_in', status: 'preparing', paymentStatus: 'unpaid', paymentMethod: null,
      cashierUserId: null, cashierName: 'Owner', discountAmount: 0, serviceCharge: 0, taxAmount: 0, note: 'Less spicy',
      isSplit: false, mergedIntoOrderId: null, createdAt: iso(35), billPrintedAt: null, completedAt: null,
      lines: [
        { id: 1001, orderId: 101, name: 'Chicken Kottu', unitPrice: 850, quantity: 2, modifier: 'Spicy', imageRef: null, sortOrder: 0 },
        { id: 1002, orderId: 101, name: 'Lime Juice', unitPrice: 250, quantity: 2, modifier: null, imageRef: null, sortOrder: 1 },
      ],
      payments: [],
    },
    {
      id: 102, orderNo: 'BR1-TERM-01-000102', tableId: 6, tableName: 'T-06', customerId: 2, customerName: 'Nadeesha Perera',
      reservationId: null, orderType: 'dine_in', status: 'new', paymentStatus: 'unpaid', paymentMethod: null,
      cashierUserId: null, cashierName: 'Owner', discountAmount: 0, serviceCharge: 0, taxAmount: 0, note: null,
      isSplit: false, mergedIntoOrderId: null, createdAt: iso(10), billPrintedAt: null, completedAt: null,
      lines: [
        { id: 1003, orderId: 102, name: 'Seafood Fried Rice', unitPrice: 1200, quantity: 2, modifier: null, imageRef: null, sortOrder: 0 },
        { id: 1004, orderId: 102, name: 'Chocolate Milkshake', unitPrice: 450, quantity: 2, modifier: null, imageRef: null, sortOrder: 1 },
      ],
      payments: [],
    },
  ],
  activities: [
    { id: 1, tableId: 2, tableName: 'T-02', orderId: 101, action: 'order_opened', fromStatus: 'available', toStatus: 'occupied', detail: { orderNo: 'BR1-TERM-01-000101' }, createdAt: iso(35) },
    { id: 2, tableId: 6, tableName: 'T-06', orderId: 102, action: 'order_opened', fromStatus: 'available', toStatus: 'occupied', detail: { orderNo: 'BR1-TERM-01-000102' }, createdAt: iso(10) },
  ],
  splits: [],
  merges: [],
  staff: [
    { id: 1, username: 'kasun', fullName: 'Kasun', roles: ['waiter'] },
    { id: 2, username: 'nimali', fullName: 'Nimali', roles: ['waiter'] },
  ],
  waiterSections: [
    { zoneId: 1, zoneName: 'Indoor', userId: 1, userName: 'Kasun' },
  ],
  summary: { total: 6, available: 2, occupied: 2, reserved: 1, cleaning: 1, free: 2, ordered: 2, billPrinted: 0, paid: 0, activeOrders: 2, upcomingReservations: 2 },
}
