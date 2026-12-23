import { useCallback, useEffect, useMemo, useState } from 'react'

import { getElectronApi, unwrap } from '../../../services/ipc'
import type { PosSaleRecord } from '../../../types/electron-api'
import type { OrderLine, OrderRecord, OrderStatus, OrderType, OrdersSummary } from '../types'

export type StatusFilter = 'All' | 'Active' | OrderStatus
export type TypeFilter = 'All' | OrderType

export const STATUS_FILTERS: StatusFilter[] = [
  'All',
  'Active',
  'New',
  'Preparing',
  'Ready',
  'Completed',
  'Cancelled',
  'Refunded',
]

export const TYPE_FILTERS: TypeFilter[] = [
  'All',
  'Dine-In',
  'Takeaway',
  'Delivery',
  'Express Bar',
]

const ORDER_TYPE_LABEL: Record<string, OrderType> = {
  'dine-in': 'Dine-In',
  dine_in: 'Dine-In',
  takeaway: 'Takeaway',
  delivery: 'Delivery',
  'express-bar': 'Express Bar',
  express_bar: 'Express Bar',
}

function tableStatus(status: string): OrderStatus {
  if (status === 'new') return 'New'
  if (status === 'preparing') return 'Preparing'
  if (status === 'ready') return 'Ready'
  if (status === 'cancelled') return 'Cancelled'
  if (status === 'refunded') return 'Refunded'
  return 'Completed'
}

function paymentLabel(method: string | null | undefined): OrderRecord['paymentMethod'] {
  if (method === 'card') return 'Card'
  if (method === 'lanka-qr') return 'LankaQR'
  return 'Cash'
}

interface SnapshotOrder {
  id: number
  orderNo: string
  tableName: string | null
  customerName: string | null
  orderType: string
  status: string
  paymentMethod: string | null
  cashierName: string | null
  createdAt: string
  note: string | null
  serviceCharge: number
  taxAmount: number
  discountAmount: number
  isKitchenTicket?: boolean
  lines: Array<{
    id: number
    name: string
    unitPrice: number
    quantity: number
    modifier: string | null
  }>
}

function matchesStatus(order: OrderRecord, filter: StatusFilter): boolean {
  if (filter === 'All') return true
  if (filter === 'Active') {
    return order.status === 'New' || order.status === 'Preparing' || order.status === 'Ready'
  }
  return order.status === filter
}

function fromTableOrder(order: SnapshotOrder): OrderRecord {
  const lines: OrderLine[] = order.lines.map((line) => ({
    id: String(line.id),
    name: line.name,
    image: '',
    unitPrice: line.unitPrice,
    quantity: line.quantity,
    modifier: line.modifier ?? undefined,
  }))
  const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0)
  return {
    id: order.orderNo,
    time: order.createdAt,
    customer: order.customerName ?? 'Walk-in',
    table: order.tableName ?? order.orderType.replace('_', ' '),
    orderType: ORDER_TYPE_LABEL[order.orderType] ?? 'Dine-In',
    cashier: order.cashierName ?? '—',
    paymentMethod: paymentLabel(order.paymentMethod),
    status: tableStatus(order.status),
    lines,
    totals: {
      subtotal,
      serviceCharge: order.serviceCharge,
      governmentTax: order.taxAmount,
      discount: order.discountAmount,
      payable: Math.max(
        0,
        subtotal + order.serviceCharge + order.taxAmount - order.discountAmount,
      ),
    },
    note: order.note ?? undefined,
    source: 'table',
    refId: order.id,
  }
}

function fromPosSale(sale: PosSaleRecord): OrderRecord {
  return {
    id: sale.receiptNo,
    time: sale.createdAt,
    customer: 'Walk-in',
    table: 'Counter',
    orderType: ORDER_TYPE_LABEL[sale.orderType] ?? 'Takeaway',
    cashier: sale.cashierName ?? '—',
    paymentMethod: paymentLabel(sale.paymentMethod),
    status: sale.paymentStatus === 'refunded' ? 'Refunded' : 'Completed',
    lines: sale.lines.map((line, index) => ({
      id: `${sale.id}-${index}`,
      name: line.name,
      image: '',
      unitPrice: line.unitPrice,
      quantity: line.quantity,
    })),
    totals: {
      subtotal: sale.subtotal,
      serviceCharge: sale.serviceCharge,
      governmentTax: sale.taxAmount,
      discount: sale.discountAmount,
      payable: sale.total,
    },
    source: 'pos',
    refId: sale.id,
  }
}

export function useOrdersState(token: string | null, focusOrderId?: string | null) {
  const [orders, setOrders] = useState<OrderRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('All')
  const [selection, setSelection] = useState<{ sourceFocus: string | null; id: string | null }>(() => ({
    sourceFocus: focusOrderId ?? null,
    id: focusOrderId ?? null,
  }))

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const api = getElectronApi()
        const [tablesResult, salesResult] = await Promise.all([
          api.tables.list(token ?? ''),
          api.pos.listSales(token ?? '', 100),
        ])
        const snapshot = unwrap(tablesResult) as unknown as { orders: SnapshotOrder[] }
        const sales = unwrap(salesResult)
        if (!active) return
        const combined = [
          ...sales.map(fromPosSale),
          ...(snapshot.orders ?? []).filter((order) => !order.isKitchenTicket).map(fromTableOrder),
        ].sort((a, b) => b.time.localeCompare(a.time))
        setOrders(combined)
        setError(null)
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load orders.')
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [token, reloadKey])

  const currentFocus = focusOrderId ?? null
  const selectedId =
    selection.sourceFocus === currentFocus ? selection.id : currentFocus

  const setSelectedId = useCallback(
    (id: string | null) => {
      setSelection({ sourceFocus: focusOrderId ?? null, id })
    },
    [focusOrderId],
  )

  const filteredOrders = useMemo(() => {
    const query = search.trim().toLowerCase()
    return orders.filter((order) => {
      const searchableText = [
        order.id,
        order.customer,
        order.table,
        order.orderType,
        order.cashier,
        order.paymentMethod,
        order.status,
        ...order.lines.map((line) => line.name),
      ]
        .join(' ')
        .toLowerCase()

      return (
        matchesStatus(order, statusFilter) &&
        (typeFilter === 'All' || order.orderType === typeFilter) &&
        (!query || searchableText.includes(query))
      )
    })
  }, [orders, search, statusFilter, typeFilter])

  const selectedOrder =
    orders.find((order) => order.id === selectedId) ?? filteredOrders[0] ?? orders[0] ?? null

  const summary = useMemo<OrdersSummary>(
    () => ({
      active: orders.filter(
        (order) =>
          order.status === 'New' || order.status === 'Preparing' || order.status === 'Ready',
      ).length,
      ready: orders.filter((order) => order.status === 'Ready').length,
      completed: orders.filter((order) => order.status === 'Completed').length,
      collected: orders
        .filter((order) => order.status === 'Completed')
        .reduce((total, order) => total + order.totals.payable, 0),
    }),
    [orders],
  )

  const cancelOrder = useCallback(
    async (order: OrderRecord, reason: string) => {
      if (order.source !== 'table') {
        throw new Error('A completed sale is refunded, not cancelled.')
      }
      unwrap(await getElectronApi().tables.orders.advance(token ?? '', order.refId, 'cancelled', reason))
      setReloadKey((key) => key + 1)
    },
    [token],
  )

  const refundOrder = useCallback(
    async (order: OrderRecord, reason: string) => {
      unwrap(
        await getElectronApi().refunds.create(
          token ?? '',
          order.source === 'pos'
            ? { saleId: order.refId, reason }
            : { orderId: order.refId, reason },
        ),
      )
      setReloadKey((key) => key + 1)
    },
    [token],
  )

  const reprint = useCallback(
    async (order: OrderRecord) => {
      if (order.source !== 'pos') throw new Error('Only counter receipts can be reprinted here.')
      return unwrap(await getElectronApi().pos.getSale(token ?? '', order.refId))
    },
    [token],
  )

  const clearFilters = useCallback(() => {
    setSearch('')
    setStatusFilter('All')
    setTypeFilter('All')
  }, [])

  return {
    orders,
    filteredOrders,
    selectedOrder,
    summary,
    search,
    setSearch,
    statusFilter,
    setStatusFilter,
    typeFilter,
    setTypeFilter,
    selectedId,
    setSelectedId,
    clearFilters,
    cancelOrder,
    refundOrder,
    reprint,
    loading,
    error,
  }
}
