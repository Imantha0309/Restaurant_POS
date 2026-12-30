import { useState } from 'react'

import type { CategoryKey, OrderTypeKey, PaymentMethodKey } from '../types'

interface PosUiInitialState {
  orderType?: OrderTypeKey
  paymentMethod?: PaymentMethodKey
}

export function usePosUi(initial?: PosUiInitialState) {
  const [orderType, setOrderType] = useState<OrderTypeKey>(initial?.orderType ?? 'dine-in')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState<CategoryKey>('all')
  const [activeChip, setActiveChip] = useState<string | null>(null)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodKey>(
    initial?.paymentMethod ?? 'cash',
  )
  const [showFilters, setShowFilters] = useState(true)
  const [voiceActive, setVoiceActive] = useState(false)

  return {
    orderType,
    setOrderType,
    search,
    setSearch,
    category,
    setCategory,
    activeChip,
    setActiveChip,
    paymentMethod,
    setPaymentMethod,
    showFilters,
    setShowFilters,
    voiceActive,
    setVoiceActive,
  }
}
