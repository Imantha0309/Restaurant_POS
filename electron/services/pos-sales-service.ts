import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { computeBillingTotals, totalsMatch } from './billing-service'
import { toCents, toRupees } from './money'
import { nextReceiptNo } from './numbering'
import { findProductForSale } from './products-service'
import {
  assertBranchAccess,
  branchFilterClause,
  requirePermission as requireContextPermission,
  resolveWriteBranchId,
  type ActorContext,
} from './rbac-service'

export interface PosSaleRecord {
  id: number
  receiptNo: string
  barcode: string
  orderType: string
  paymentMethod: string
  paymentStatus: string
  subtotal: number
  serviceCharge: number
  taxAmount: number
  discountAmount: number
  total: number
  tenderedAmount: number
  changeAmount: number
  paymentReference: string | null
  terminalId: string | null
  cashierName: string | null
  createdAt: string
  lines: Array<{
    name: string
    unitPrice: number
    quantity: number
    modifiers: string[]
    lineTotal: number
  }>
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

function asNumber(value: unknown, label: string): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a number.`)
  }
  return parsed
}

function asString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new AppError('VALIDATION_ERROR', `${label} is required.`)
  }
  return value.trim()
}

function makeReceiptNo(): string {
  return nextReceiptNo()
}

export function makeBarcode(): string {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  const timestamp = String(d.getTime()).slice(-6)
  const random = String(Math.floor(Math.random() * 9000) + 1000)
  return 'BILL-' + y + m + day + '-' + timestamp + random
}

function isBarcodeUnique(barcode: string): boolean {
  const existing = sqliteAdapter.queryOne('SELECT id FROM bill_barcodes WHERE barcode = ?', [barcode])
  const existingSale = sqliteAdapter.queryOne('SELECT id FROM pos_sales WHERE barcode = ?', [barcode])
  return !existing && !existingSale
}

export function createPosSale(inputRaw: unknown, actor: ActorContext): PosSaleRecord {
  requireContextPermission(actor, 'pos.access')
  if (typeof inputRaw !== 'object' || inputRaw === null || Array.isArray(inputRaw)) {
    throw new AppError('VALIDATION_ERROR', 'Invalid sale payload.')
  }
  const input = inputRaw as Record<string, unknown>

  const orderType = asString(input.orderType, 'Order type')
  const paymentMethod = asString(input.paymentMethod, 'Payment method')
  if (!['cash', 'lanka-qr', 'card'].includes(paymentMethod)) {
    throw new AppError('VALIDATION_ERROR', 'Unsupported payment method.')
  }

  const paymentReference = typeof input.paymentReference === 'string' && input.paymentReference.trim() ? input.paymentReference.trim() : null
  if (paymentMethod !== 'cash' && !paymentReference) {
    // allow empty for MVP, but better to capture; keep soft
  }

  const terminalId = typeof input.terminalId === 'string' && input.terminalId.trim() ? input.terminalId.trim() : null
  const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim() : null

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Sale must have at least one line.')
  }
  const lines = input.lines.map((raw, index) => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new AppError('VALIDATION_ERROR', 'Invalid sale line.')
    }
    const line = raw as Record<string, unknown>
    const name = asString(line.name, 'Line name')
    const unitPrice = round2(asNumber(line.unitPrice, 'Line unit price'))
    const quantity = Math.trunc(asNumber(line.quantity, 'Line quantity'))
    if (quantity <= 0) throw new AppError('VALIDATION_ERROR', 'Line quantity must be greater than zero.')
    const modifiers = Array.isArray(line.modifiers) ? line.modifiers.filter((m): m is string => typeof m === 'string' && m.trim().length > 0) : []
    const productId = typeof line.productId === 'string' && line.productId.trim() ? line.productId.trim() : null
    const variantId =
      line.variantId === undefined || line.variantId === null
        ? null
        : Math.trunc(asNumber(line.variantId, 'Size'))
    const optionChoiceInputs = Array.isArray(line.optionChoiceIds) ? line.optionChoiceIds : []
    const optionChoiceIds = optionChoiceInputs.map((choiceId) =>
      Math.trunc(asNumber(choiceId, 'Option')),
    )
    let resolvedModifiers = modifiers
    if (productId) {
      const product = findProductForSale(productId)
      if (!product) {
        throw new AppError('NOT_FOUND', 'A menu item in this sale no longer exists.')
      }
      if (product.isArchived || product.isSoldOut) {
        throw new AppError(
          'PRODUCT_UNAVAILABLE',
          `"${product.name}" is not available for sale right now.`,
        )
      }

      let expectedCents = product.priceCents
      const labels: string[] = []
      if (product.variants.length > 0 && variantId === null) {
        throw new AppError('VALIDATION_ERROR', `Choose a size for "${product.name}".`)
      }
      if (variantId !== null) {
        const variant = product.variants.find((item) => item.id === variantId)
        if (!variant) {
          throw new AppError('NOT_FOUND', `A size of "${product.name}" is no longer available.`)
        }
        expectedCents += variant.priceDeltaCents
        labels.push(variant.name)
      }

      if (new Set(optionChoiceIds).size !== optionChoiceIds.length) {
        throw new AppError('VALIDATION_ERROR', 'An option was chosen twice.')
      }
      const chosen = new Set(optionChoiceIds)
      for (const group of product.optionGroups) {
        const count = group.choices.filter((choice) => chosen.has(choice.id)).length
        if (count < group.minSelect || count > group.maxSelect) {
          const needed =
            group.minSelect === group.maxSelect
              ? String(group.minSelect)
              : `${group.minSelect}-${group.maxSelect}`
          throw new AppError(
            'VALIDATION_ERROR',
            `Choose ${needed} for "${group.name}" on "${product.name}".`,
          )
        }
      }
      for (const choiceId of optionChoiceIds) {
        const group = product.optionGroups.find((item) =>
          item.choices.some((choice) => choice.id === choiceId),
        )
        const choice = group?.choices.find((item) => item.id === choiceId)
        if (!choice) {
          throw new AppError('NOT_FOUND', `An option of "${product.name}" is no longer available.`)
        }
        expectedCents += choice.priceDeltaCents
        labels.push(choice.name)
      }
      if (expectedCents < 0) {
        throw new AppError('VALIDATION_ERROR', 'The selected options make the price invalid.')
      }
      if (toCents(unitPrice) !== expectedCents) {
        throw new AppError(
          'PRICE_CHANGED',
          `The price of "${product.name}" has changed. Please review the bill.`,
        )
      }
      if (labels.length > 0) resolvedModifiers = labels
    }
    return {
      productId,
      name,
      unitPrice,
      quantity,
      modifiers: resolvedModifiers,
      lineTotal: round2(unitPrice * quantity),
      sortOrder: index,
    }
  })

  // The backend decides the money. The screen's subtotal, tax and discount are
  // ignored; its total is only used to detect that the bill changed under it.
  const totals = computeBillingTotals(lines)
  const screenTotal = round2(asNumber(input.total, 'Total'))
  if (!totalsMatch(screenTotal, totals)) {
    throw new AppError('VALIDATION_ERROR', 'The total has changed. Please review the bill.')
  }
  const { subtotal, serviceCharge, taxAmount, discountAmount, total } = totals
  if (total <= 0) throw new AppError('VALIDATION_ERROR', 'Total must be greater than zero.')

  const tenderedAmount = round2(asNumber(input.tenderedAmount ?? (paymentMethod === 'cash' ? 0 : total), 'Tendered amount'))
  if (paymentMethod === 'cash' && tenderedAmount < total) {
    throw new AppError('VALIDATION_ERROR', 'Cash tendered is less than total payable.')
  }
  const changeAmount = paymentMethod === 'cash' ? round2(Math.max(0, tenderedAmount - total)) : 0

  // Generate a unique barcode
  let barcode: string
  let attempts = 0
  const maxAttempts = 10
  do {
    barcode = makeBarcode()
    attempts++
    if (attempts >= maxAttempts) {
      barcode = 'BILL-' + Date.now().toString(36).toUpperCase().slice(0, 8) + Math.random().toString(36).slice(2, 8).toUpperCase()
    }
  } while (!isBarcodeUnique(barcode) && attempts < maxAttempts)

  const userRow = sqliteAdapter.queryOne<{ full_name: string | null; username: string | null }>(
    'SELECT full_name, username FROM users WHERE id = ?',
    [actor.userId],
  )
  const cashierName = userRow?.full_name ?? userRow?.username ?? null

  const receiptNoForDisplay = { value: '' }
  const sale = sqliteAdapter.transaction(() => {
    const receiptNo = makeReceiptNo()
    receiptNoForDisplay.value = receiptNo
    const inserted = sqliteAdapter.execute(
      'INSERT INTO pos_sales (receipt_no, order_type, payment_method, payment_status, subtotal_cents, service_charge_cents, tax_amount_cents, discount_amount_cents, total_cents, tendered_amount_cents, change_amount_cents, payment_reference, terminal_id, cashier_user_id, cashier_name, note, barcode, branch_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [receiptNo, orderType, paymentMethod, 'paid', toCents(subtotal), toCents(serviceCharge), toCents(taxAmount), toCents(discountAmount), toCents(total), toCents(tenderedAmount), toCents(changeAmount), paymentReference, terminalId, actor.userId ?? null, cashierName, note, barcode, resolveWriteBranchId(actor)],
    )
    const saleId = Number(inserted.lastInsertRowid)
    sqliteAdapter.execute('INSERT INTO bill_barcodes (sale_id, barcode) VALUES (?, ?)', [saleId, barcode])
    for (const line of lines) {
      sqliteAdapter.execute('INSERT INTO pos_sale_lines (sale_id, product_id, name, unit_price_cents, quantity, modifiers_json, line_total_cents, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [saleId, line.productId, line.name, toCents(line.unitPrice), line.quantity, JSON.stringify(line.modifiers), toCents(line.lineTotal), line.sortOrder])
    }
    // Inside the transaction: a sale is never saved without its audit entry.
    recordAudit({
      userId: actor.userId,
      action: 'pos.sale.completed',
      module: 'pos',
      recordRef: String(saleId),
      after: { receiptNo, total, paymentMethod, barcode },
    })
    return saleId
  })
  const receiptNo = receiptNoForDisplay.value

  return {
    id: sale,
    receiptNo,
    barcode,
    orderType,
    paymentMethod,
    paymentStatus: 'paid',
    subtotal,
    serviceCharge,
    taxAmount,
    discountAmount,
    total,
    tenderedAmount,
    changeAmount,
    paymentReference,
    terminalId,
    cashierName,
    createdAt: new Date().toISOString(),
    lines: lines.map((l) => ({ name: l.name, unitPrice: l.unitPrice, quantity: l.quantity, modifiers: l.modifiers, lineTotal: l.lineTotal })),
  }
}

interface PosSaleRow {
  id: number
  receipt_no: string
  barcode: string | null
  order_type: string
  payment_method: string
  payment_status: string
  subtotal_cents: number
  service_charge_cents: number
  tax_amount_cents: number
  discount_amount_cents: number
  total_cents: number
  tendered_amount_cents: number
  change_amount_cents: number
  payment_reference: string | null
  terminal_id: string | null
  cashier_name: string | null
  created_at: string
}

interface PosSaleLineRow {
  sale_id: number
  name: string
  unit_price_cents: number
  quantity: number
  modifiers_json: string;
  line_total_cents: number
}

function parseModifiers(value: string | null): string[] {
  if (!value) return []
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : []
  } catch {
    return []
  }
}

function toPosSaleRecord(row: PosSaleRow, lines: PosSaleLineRow[]) {
  return {
    id: row.id,
    receiptNo: row.receipt_no,
    barcode: row.barcode ?? '',
    orderType: row.order_type,
    paymentMethod: row.payment_method,
    paymentStatus: row.payment_status,
    subtotal: toRupees(row.subtotal_cents),
    serviceCharge: toRupees(row.service_charge_cents),
    taxAmount: toRupees(row.tax_amount_cents),
    discountAmount: toRupees(row.discount_amount_cents),
    total: toRupees(row.total_cents),
    tenderedAmount: toRupees(row.tendered_amount_cents),
    changeAmount: toRupees(row.change_amount_cents),
    paymentReference: row.payment_reference,
    terminalId: row.terminal_id,
    cashierName: row.cashier_name,
    createdAt: row.created_at,
    lines: lines.map((line) => ({
      name: line.name,
      unitPrice: toRupees(line.unit_price_cents),
      quantity: line.quantity,
      modifiers: parseModifiers(line.modifiers_json),
      lineTotal: toRupees(line.line_total_cents),
    })),
  }
}

function linesBySale(saleIds: number[]): Map<number, PosSaleLineRow[]> {
  const bySale = new Map<number, PosSaleLineRow[]>()
  if (saleIds.length === 0) return bySale
  const rows = sqliteAdapter.query<PosSaleLineRow>(
    `SELECT sale_id, name, unit_price_cents, quantity, modifiers_json, line_total_cents
       FROM pos_sale_lines
      WHERE sale_id IN (SELECT value FROM json_each(?))
      ORDER BY sale_id ASC, sort_order ASC`,
    [JSON.stringify(saleIds)],
  )
  for (const row of rows) {
    const list = bySale.get(row.sale_id) ?? []
    list.push(row)
    bySale.set(row.sale_id, list)
  }
  return bySale
}

/** Recent counter sales for the Orders screen (receipt data included). */
export function listPosSales(actor: ActorContext, limitInput?: unknown) {
  requireContextPermission(actor, 'pos.access')
  const limit =
    typeof limitInput === 'number' && Number.isInteger(limitInput) && limitInput > 0
      ? Math.min(limitInput, 500)
      : 100
  const filter = branchFilterClause('branch_id', actor)
  const sales = sqliteAdapter.query<PosSaleRow>(
    `SELECT * FROM pos_sales ${filter.clause ? `WHERE ${filter.clause}` : ''} ORDER BY id DESC LIMIT ?`,
    [...filter.params, limit],
  )
  const bySale = linesBySale(sales.map((sale) => sale.id))
  return sales.map((sale) => toPosSaleRecord(sale, bySale.get(sale.id) ?? []))
}

export function getPosSale(idInput: unknown, actor: ActorContext) {
  requireContextPermission(actor, 'pos.access')
  const id = typeof idInput === 'number' ? idInput : Number(idInput)
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid sale id is required.')
  }
  const sale = sqliteAdapter.queryOne<PosSaleRow & { branch_id: number | null }>(
    'SELECT * FROM pos_sales WHERE id = ?',
    [id],
  )
  if (!sale) throw new AppError('NOT_FOUND', 'POS sale not found.')
  assertBranchAccess(actor, sale.branch_id)
  return toPosSaleRecord(sale, linesBySale([id]).get(id) ?? [])
}