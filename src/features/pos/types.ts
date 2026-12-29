export type OrderTypeKey = 'dine-in' | 'takeaway' | 'delivery' | 'express-bar'

export type PaymentMethodKey = 'cash' | 'lanka-qr' | 'card'

export type CategoryKey =
  | 'all'
  | 'hot-dishes'
  | 'cold-dishes'
  | 'soup'
  | 'grill'
  | 'appetizer'
  | 'dessert'
  | 'beverage'
  /* Legacy keys stay available so existing filters and quick items keep working. */
  | 'fried-rice-kottu'
  | 'rice-curry'
  | 'breads'
  | 'custom-item'

export interface ProductSize {
  id: number
  name: string
  priceDelta: number
}

export interface ProductOptionChoice {
  id: number
  name: string
  priceDelta: number
}

export interface ProductOptionGroup {
  id: number
  name: string
  minSelect: number
  maxSelect: number
  choices: ProductOptionChoice[]
}

export interface Product {
  id: string
  code: string
  name: string
  description: string
  price: number
  image: string
  badge?: string
  categories: CategoryKey[]
  tags: string[]
  modifiers: string[]
  sizes: ProductSize[]
  optionGroups: ProductOptionGroup[]
  isSoldOut?: boolean
}

export interface QuickServeItem {
  id: string
  name: string
  price: number
  image: string
  shortcut: string
}

export interface CategoryOption {
  key: CategoryKey
  label: string
}

export interface FilterChip {
  key: string
  label: string
  tag: string
}

export interface OrderLine {
  id: string
  productId: string
  name: string
  unitPrice: number
  quantity: number
  modifiers: string[]
  image: string
  variantId?: number
  optionChoiceIds?: number[]
}

export interface BillTotals {
  subtotal: number
  serviceCharge: number
  governmentTax: number
  loyaltyReward: number
  payable: number
}

export interface HeldOrder {
  id: string
  label: string
  orderType: OrderTypeKey
  paymentMethod: PaymentMethodKey
  lines: OrderLine[]
  createdAt: string
  createdBy?: string
}

