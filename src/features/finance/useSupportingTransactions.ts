import { useEffect, useMemo, useState } from 'react'

import { getElectronApi, unwrap } from '../../services/ipc'
import type { PosSaleRecord, RefundRecord } from '../../types/electron-api'
import type { TableOrderRecord } from '../tables/types'

export interface SupportingTransactions {
  loading: boolean
  posSales: PosSaleRecord[]
  tableOrders: TableOrderRecord[]
  refunds: RefundRecord[]
  posById: Map<number, PosSaleRecord>
  orderById: Map<number, TableOrderRecord>
  refundsBySale: Map<number, RefundRecord[]>
  refundsByOrder: Map<number, RefundRecord[]>
  refundsDenied: boolean
  posDenied: boolean
  tablesDenied: boolean
}

const EMPTY: SupportingTransactions = {
  loading: false,
  posSales: [],
  tableOrders: [],
  refunds: [],
  posById: new Map(),
  orderById: new Map(),
  refundsBySale: new Map(),
  refundsByOrder: new Map(),
  refundsDenied: true,
  posDenied: true,
  tablesDenied: true,
}

interface SupportFetchState {
  key: string
  data: SupportingTransactions
}

/**
 * Load supporting POS sales, table orders and refunds for payment breakdowns.
 * Each source is fetched only when the actor holds the permission it needs.
 */
export function useSupportingTransactions(
  token: string | null,
  permissions: string[],
  enabled: boolean,
): SupportingTransactions {
  const canPos = permissions.includes('pos.access')
  const canTables = permissions.includes('tables.view')
  const canRefunds = permissions.includes('refunds.issue')
  const [fetchState, setFetchState] = useState<SupportFetchState | null>(null)
  const requestKey =
    token && enabled
      ? `${token}|${canPos ? '1' : '0'}|${canTables ? '1' : '0'}|${canRefunds ? '1' : '0'}`
      : null

  useEffect(() => {
    if (!token || !enabled) return
    const key = `${token}|${canPos ? '1' : '0'}|${canTables ? '1' : '0'}|${canRefunds ? '1' : '0'}`
    let cancelled = false
    const api = getElectronApi()
    void (async () => {
      let posSales: PosSaleRecord[] = []
      let tableOrders: TableOrderRecord[] = []
      let refunds: RefundRecord[] = []
      let posDenied = !canPos
      let tablesDenied = !canTables
      let refundsDenied = !canRefunds

      if (canPos) {
        try {
          posSales = unwrap(await api.pos.listSales(token, 500))
        } catch {
          posDenied = true
        }
      }
      if (canTables) {
        try {
          const snapshot = unwrap(await api.tables.list(token))
          tableOrders = snapshot.orders
        } catch {
          tablesDenied = true
        }
      }
      if (canRefunds) {
        try {
          refunds = unwrap(await api.refunds.list(token))
        } catch {
          refundsDenied = true
        }
      }
      if (cancelled) return

      const posById = new Map(posSales.map((sale) => [sale.id, sale]))
      const orderById = new Map(tableOrders.map((order) => [order.id, order]))
      const refundsBySale = new Map<number, RefundRecord[]>()
      const refundsByOrder = new Map<number, RefundRecord[]>()
      for (const refund of refunds) {
        if (refund.saleId !== null) {
          refundsBySale.set(refund.saleId, [...(refundsBySale.get(refund.saleId) ?? []), refund])
        }
        if (refund.orderId !== null) {
          refundsByOrder.set(refund.orderId, [...(refundsByOrder.get(refund.orderId) ?? []), refund])
        }
      }
      setFetchState({
        key,
        data: {
          loading: false,
          posSales,
          tableOrders,
          refunds,
          posById,
          orderById,
          refundsBySale,
          refundsByOrder,
          refundsDenied,
          posDenied,
          tablesDenied,
        },
      })
    })()
    return () => {
      cancelled = true
    }
  }, [token, enabled, canPos, canTables, canRefunds])

  const current = requestKey !== null && fetchState?.key === requestKey ? fetchState.data : null

  return useMemo(() => {
    if (requestKey === null) return EMPTY
    if (!current) return { ...EMPTY, loading: true }
    return current
  }, [requestKey, current])
}
