export type OrderStatus =
  | 'New'
  | 'Preparing'
  | 'Ready'
  | 'Completed'
  | 'Cancelled'
  | 'Refunded'

export type OrderType = 'Dine-In' | 'Takeaway' | 'Delivery' | 'Express Bar'

export type PaymentMethod = 'Cash' | 'LankaQR' | 'Card'

export interface OrderLine {
  id: string
  name: string
  image: string
  unitPrice: number
  quantity: number
  modifier?: string
}

export interface OrderTotals {
  subtotal: number
  serviceCharge: number
  governmentTax: number
  discount: number
  payable: number
}

export interface OrderRecord {
  id: string
  time: string
  customer: string
  table: string
  orderType: OrderType
  cashier: string
  paymentMethod: PaymentMethod
  status: OrderStatus
  lines: OrderLine[]
  totals: OrderTotals
  note?: string
  /** Where the order lives: a table order in SQLite or a completed POS sale. */
  source: 'table' | 'pos'
  refId: number
}

export interface OrdersSummary {
  active: number
  ready: number
  completed: number
  collected: number
}
