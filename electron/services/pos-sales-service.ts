import { createHash, randomUUID } from 'node:crypto'

import { recordAudit } from './audit-service'
import { appendShiftCashMovement, findOpenShiftForCashier } from './cash-service'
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

export interface PosSalePaymentRecord {
  id: number
  paymentMethod: string
  amount: number
  paymentReference: string | null
  createdAt: string
}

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
  payments: PosSalePaymentRecord[]
  lines: Array<{
    name: string
    unitPrice: number
    quantity: number
    modifiers: string[]
    lineTotal: number
  }>
}

interface ParsedSalePayment {
  paymentMethod: string
  amountCents: number
  paymentReference: string | null
}

interface ParsedSaleLine {
  productId: string | null
  name: string
  unitPrice: number
  quantity: number
  modifiers: string[]
  variantId: number | null
  optionChoiceIds: number[]
}

interface ParsedSaleRequest {
  orderType: string
  paymentMethod: string
  paymentReference: string | null
  terminalId: string | null
  note: string | null
  screenTotal: number
  tenderedAmount: number | null
  payments: ParsedSalePayment[] | null
  lines: ParsedSaleLine[]
}

interface ResolvedSaleLine {
  productId: string | null
  name: string
  unitPrice: number
  quantity: number
  modifiers: string[]
  lineTotal: number
  sortOrder: number
}

const IDEMPOTENCY_KEY_MAX_LENGTH = 200
const IDEMPOTENCY_CONFLICT_MESSAGE =
  'This sale was already submitted with different details. Please start a new sale.'

/** Current UTC in SQLite `datetime('now')` format: YYYY-MM-DD HH:MM:SS.
 *  Used so POS sales store the same timestamp format as table orders
 *  (SQLite's `datetime('now')`) rather than a JavaScript ISO string. */
function sqliteDateTimeNow(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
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

function assertSafeCents(rupees: number, label: string): number {
  const cents = toCents(rupees)
  if (!Number.isSafeInteger(cents)) {
    throw new AppError('VALIDATION_ERROR', `${label} is out of range.`)
  }
  return cents
}

function parseIdempotencyKey(value: unknown): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', 'Idempotency key must be text.')
  }
  const key = value.trim()
  const hasControlChar = Array.from(key).some((char) => {
    const code = char.charCodeAt(0)
    return code < 32 || code === 127
  })
  if (
    key.length === 0 ||
    key.length > IDEMPOTENCY_KEY_MAX_LENGTH ||
    hasControlChar
  ) {
    throw new AppError(
      'VALIDATION_ERROR',
      `Idempotency key must be 1-${IDEMPOTENCY_KEY_MAX_LENGTH} printable characters.`,
    )
  }
  return key
}

const PAYMENT_METHODS = ['cash', 'card', 'lanka-qr'] as const
const MAX_SPLIT_PAYMENTS = 10

function parsePayments(value: unknown): ParsedSalePayment[] | null {
  if (value === undefined || value === null) return null
  if (!Array.isArray(value) || value.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Split payments must be a non-empty list.')
  }
  if (value.length > MAX_SPLIT_PAYMENTS) {
    throw new AppError(
      'VALIDATION_ERROR',
      `A sale can have at most ${MAX_SPLIT_PAYMENTS} payment entries.`,
    )
  }
  return value.map((raw) => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new AppError('VALIDATION_ERROR', 'Invalid payment entry.')
    }
    const entry = raw as Record<string, unknown>
    const method = asString(entry.paymentMethod, 'Payment method')
    if (!(PAYMENT_METHODS as readonly string[]).includes(method)) {
      throw new AppError('VALIDATION_ERROR', 'Unsupported payment method.')
    }
    const amount = round2(asNumber(entry.amount, 'Payment amount'))
    if (amount <= 0) {
      throw new AppError('VALIDATION_ERROR', 'Each payment amount must be greater than zero.')
    }
    const amountCents = toCents(amount)
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
      throw new AppError('VALIDATION_ERROR', 'Payment amount is out of range.')
    }
    const paymentReference =
      typeof entry.paymentReference === 'string' && entry.paymentReference.trim()
        ? entry.paymentReference.trim()
        : null
    return { paymentMethod: method, amountCents, paymentReference }
  })
}

function parseSaleRequest(input: Record<string, unknown>): ParsedSaleRequest {
  const orderType = asString(input.orderType, 'Order type')
  const parsedPayments = parsePayments(input.payments)
  let paymentMethod: string
  if (parsedPayments === null) {
    paymentMethod = asString(input.paymentMethod, 'Payment method')
    if (!(PAYMENT_METHODS as readonly string[]).includes(paymentMethod)) {
      throw new AppError('VALIDATION_ERROR', 'Unsupported payment method.')
    }
  } else {
    const distinct = Array.from(new Set(parsedPayments.map((payment) => payment.paymentMethod)))
    paymentMethod = distinct.length === 1 ? distinct[0]! : 'split'
  }

  const rawReference =
    typeof input.paymentReference === 'string' && input.paymentReference.trim()
      ? input.paymentReference.trim()
      : null
  const paymentReference =
    rawReference ??
    (parsedPayments !== null && parsedPayments.length === 1
      ? parsedPayments[0]!.paymentReference
      : null)
  if (paymentMethod !== 'cash' && !paymentReference) {
    // allow empty for MVP, but better to capture; keep soft
  }

  const terminalId =
    typeof input.terminalId === 'string' && input.terminalId.trim()
      ? input.terminalId.trim()
      : null
  const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim() : null

  if (!Array.isArray(input.lines) || input.lines.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Sale must have at least one line.')
  }
  const lines: ParsedSaleLine[] = input.lines.map((raw) => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new AppError('VALIDATION_ERROR', 'Invalid sale line.')
    }
    const line = raw as Record<string, unknown>
    const name = asString(line.name, 'Line name')
    const unitPrice = round2(asNumber(line.unitPrice, 'Line unit price'))
    const quantity = Math.trunc(asNumber(line.quantity, 'Line quantity'))
    if (unitPrice < 0) {
      throw new AppError('VALIDATION_ERROR', 'Line unit price cannot be negative.')
    }
    if (quantity <= 0) {
      throw new AppError('VALIDATION_ERROR', 'Line quantity must be greater than zero.')
    }
    if (!Number.isSafeInteger(quantity) || !Number.isSafeInteger(toCents(unitPrice))) {
      throw new AppError('VALIDATION_ERROR', 'Line amount is out of range.')
    }
    const modifiers = Array.isArray(line.modifiers)
      ? line.modifiers.filter(
          (modifier): modifier is string =>
            typeof modifier === 'string' && modifier.trim().length > 0,
        )
      : []
    const productId =
      typeof line.productId === 'string' && line.productId.trim() ? line.productId.trim() : null
    const variantId =
      line.variantId === undefined || line.variantId === null
        ? null
        : Math.trunc(asNumber(line.variantId, 'Size'))
    const optionChoiceInputs = Array.isArray(line.optionChoiceIds) ? line.optionChoiceIds : []
    const optionChoiceIds = optionChoiceInputs.map((choiceId) =>
      Math.trunc(asNumber(choiceId, 'Option')),
    )
    return {
      productId,
      name,
      unitPrice,
      quantity,
      modifiers,
      variantId,
      optionChoiceIds,
    }
  })

  const screenTotal = round2(asNumber(input.total, 'Total'))
  const tenderedAmount =
    input.tenderedAmount === undefined || input.tenderedAmount === null
      ? null
      : round2(asNumber(input.tenderedAmount, 'Tendered amount'))

  return {
    orderType,
    paymentMethod,
    paymentReference,
    terminalId,
    note,
    screenTotal,
    tenderedAmount,
    payments: parsedPayments,
    lines,
  }
}

function resolveSaleLines(lines: ParsedSaleLine[]): ResolvedSaleLine[] {
  return lines.map((line, index) => {
    let resolvedModifiers = line.modifiers
    if (line.productId) {
      const product = findProductForSale(line.productId)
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
      if (product.variants.length > 0 && line.variantId === null) {
        throw new AppError('VALIDATION_ERROR', `Choose a size for "${product.name}".`)
      }
      if (line.variantId !== null) {
        const variant = product.variants.find((item) => item.id === line.variantId)
        if (!variant) {
          throw new AppError('NOT_FOUND', `A size of "${product.name}" is no longer available.`)
        }
        expectedCents += variant.priceDeltaCents
        labels.push(variant.name)
      }

      if (new Set(line.optionChoiceIds).size !== line.optionChoiceIds.length) {
        throw new AppError('VALIDATION_ERROR', 'An option was chosen twice.')
      }
      const chosen = new Set(line.optionChoiceIds)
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
      for (const choiceId of line.optionChoiceIds) {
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
      if (toCents(line.unitPrice) !== expectedCents) {
        throw new AppError(
          'PRICE_CHANGED',
          `The price of "${product.name}" has changed. Please review the bill.`,
        )
      }
      if (labels.length > 0) resolvedModifiers = labels
    }
    const lineTotal = round2(line.unitPrice * line.quantity)
    assertSafeCents(lineTotal, 'Line total')
    return {
      productId: line.productId,
      name: line.name,
      unitPrice: line.unitPrice,
      quantity: line.quantity,
      modifiers: resolvedModifiers,
      lineTotal,
      sortOrder: index,
    }
  })
}

function requestFingerprint(
  actor: ActorContext,
  branchId: number | null,
  request: ParsedSaleRequest,
): string {
  const canonical = {
    actorUserId: actor.userId ?? null,
    branchId,
    orderType: request.orderType,
    paymentMethod: request.paymentMethod,
    paymentReference: request.paymentReference,
    terminalId: request.terminalId,
    note: request.note,
    screenTotal: request.screenTotal,
    tenderedAmount: request.tenderedAmount,
    payments: request.payments,
    lines: request.lines.map((line) => ({
      productId: line.productId,
      name: line.name,
      unitPrice: line.unitPrice,
      quantity: line.quantity,
      modifiers: line.modifiers,
      variantId: line.variantId,
      optionChoiceIds: line.optionChoiceIds,
    })),
  }
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}

function isIdempotencyKeyViolation(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  const candidate = error as { code?: unknown; message?: unknown }
  return (
    candidate.code === 'SQLITE_CONSTRAINT_UNIQUE' &&
    typeof candidate.message === 'string' &&
    candidate.message.includes('pos_sales.idempotency_key')
  )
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

function replaySale(
  row: PosSaleRow,
  fingerprint: string,
  actor: ActorContext,
): PosSaleRecord {
  assertBranchAccess(actor, row.branch_id)
  if (row.idempotency_request_hash !== fingerprint) {
    throw new AppError('IDEMPOTENCY_CONFLICT', IDEMPOTENCY_CONFLICT_MESSAGE)
  }
  return toPosSaleRecord(
    row,
    linesBySale([row.id]).get(row.id) ?? [],
    paymentsBySale([row.id]).get(row.id) ?? [],
  )
}

export function createPosSale(inputRaw: unknown, actor: ActorContext): PosSaleRecord {
  requireContextPermission(actor, 'pos.access')
  if (typeof inputRaw !== 'object' || inputRaw === null || Array.isArray(inputRaw)) {
    throw new AppError('VALIDATION_ERROR', 'Invalid sale payload.')
  }
  const input = inputRaw as Record<string, unknown>
  const requestedKey = parseIdempotencyKey(input.idempotencyKey)
  const request = parseSaleRequest(input)
  // Legacy callers that do not supply a key still get a persisted unique key,
  // but only the renderer can guarantee retries of the same attempt reuse it.
  const idempotencyKey = requestedKey ?? randomUUID()

  const createInsideTransaction = (): PosSaleRecord => {
    const branchId = resolveWriteBranchId(actor)
    const fingerprint = requestFingerprint(actor, branchId, request)

    // The check and the insert share one transaction. A replay returns the
    // original receipt and never consumes a number, barcode or audit entry.
    if (requestedKey !== null) {
      const existing = sqliteAdapter.queryOne<PosSaleRow>(
        'SELECT * FROM pos_sales WHERE idempotency_key = ?',
        [requestedKey],
      )
      if (existing) return replaySale(existing, fingerprint, actor)
    }

    const lines = resolveSaleLines(request.lines)

    // The backend decides the money. The screen's subtotal, tax and discount are
    // ignored; its total is only used to detect that the bill changed under it.
    const totals = computeBillingTotals(lines)
    if (!totalsMatch(request.screenTotal, totals)) {
      throw new AppError('VALIDATION_ERROR', 'The total has changed. Please review the bill.')
    }
    const { subtotal, serviceCharge, taxAmount, discountAmount, total } = totals
    if (total <= 0) throw new AppError('VALIDATION_ERROR', 'Total must be greater than zero.')
    assertSafeCents(total, 'Total')
    const totalCents = toCents(total)

    // Normalise tender: explicit split rows or one legacy single payment.
    const paymentRows: ParsedSalePayment[] =
      request.payments ?? [
        {
          paymentMethod: request.paymentMethod,
          amountCents: totalCents,
          paymentReference: request.paymentReference,
        },
      ]
    if (request.payments !== null) {
      const sumCents = paymentRows.reduce((sum, payment) => sum + payment.amountCents, 0)
      if (sumCents !== totalCents) {
        throw new AppError(
          'VALIDATION_ERROR',
          'Payment amounts must add up to the total payable.',
        )
      }
    }
    const cashCents = paymentRows
      .filter((payment) => payment.paymentMethod === 'cash')
      .reduce((sum, payment) => sum + payment.amountCents, 0)
    const hasCash = cashCents > 0

    // Cash requires an active shift on this branch; card / LankaQR may proceed
    // without one. An active shift is attached whenever it exists.
    const activeShift = findOpenShiftForCashier(actor.userId, branchId)
    if (hasCash && !activeShift) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Open a cashier shift before taking a cash payment.',
      )
    }
    const shiftId = activeShift?.id ?? null

    const tenderedAmount =
      request.tenderedAmount ?? (request.paymentMethod === 'cash' ? 0 : total)
    if (tenderedAmount < total) {
      throw new AppError(
        'VALIDATION_ERROR',
        request.paymentMethod === 'cash'
          ? 'Cash tendered is less than total payable.'
          : 'Tendered amount is less than total payable.',
      )
    }
    assertSafeCents(tenderedAmount, 'Tendered amount')
    const changeAmount =
      request.paymentMethod === 'cash' || hasCash
        ? round2(Math.max(0, tenderedAmount - total))
        : 0

    // Generate a unique barcode
    let barcode: string
    let attempts = 0
    const maxAttempts = 10
    do {
      barcode = makeBarcode()
      attempts++
      if (attempts >= maxAttempts) {
        barcode =
          'BILL-' +
          Date.now().toString(36).toUpperCase().slice(0, 8) +
          Math.random().toString(36).slice(2, 8).toUpperCase()
      }
    } while (!isBarcodeUnique(barcode) && attempts < maxAttempts)

    const userRow = sqliteAdapter.queryOne<{ full_name: string | null; username: string | null }>(
      'SELECT full_name, username FROM users WHERE id = ?',
      [actor.userId],
    )
    const cashierName = userRow?.full_name ?? userRow?.username ?? null

    const createdAt = sqliteDateTimeNow()
    const receiptNo = makeReceiptNo()
    const inserted = sqliteAdapter.execute(
      `INSERT INTO pos_sales
        (receipt_no, order_type, payment_method, payment_status, subtotal_cents,
         service_charge_cents, tax_amount_cents, discount_amount_cents, total_cents,
         tendered_amount_cents, change_amount_cents, payment_reference, terminal_id,
         cashier_user_id, cashier_name, note, barcode, branch_id, idempotency_key,
         idempotency_request_hash, created_at, shift_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        receiptNo,
        request.orderType,
        request.paymentMethod,
        'paid',
        toCents(subtotal),
        toCents(serviceCharge),
        toCents(taxAmount),
        toCents(discountAmount),
        toCents(total),
        toCents(tenderedAmount),
        toCents(changeAmount),
        request.paymentReference,
        request.terminalId,
        actor.userId ?? null,
        cashierName,
        request.note,
        barcode,
        branchId,
        idempotencyKey,
        fingerprint,
        createdAt,
        shiftId,
      ],
    )
    const saleId = Number(inserted.lastInsertRowid)
    sqliteAdapter.execute('INSERT INTO bill_barcodes (sale_id, barcode) VALUES (?, ?)', [
      saleId,
      barcode,
    ])
    for (const line of lines) {
      sqliteAdapter.execute(
        'INSERT INTO pos_sale_lines (sale_id, product_id, name, unit_price_cents, quantity, modifiers_json, line_total_cents, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [
          saleId,
          line.productId,
          line.name,
          toCents(line.unitPrice),
          line.quantity,
          JSON.stringify(line.modifiers),
          toCents(line.lineTotal),
          line.sortOrder,
        ],
      )
    }

    // Tender lines are stored per payment method. Backfilled legacy sales have
    // the same shape, so reporting always reads one payment table.
    for (const payment of paymentRows) {
      sqliteAdapter.execute(
        `INSERT INTO pos_sale_payments
          (sale_id, payment_method, amount_cents, payment_reference, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        [
          saleId,
          payment.paymentMethod,
          payment.amountCents,
          payment.paymentReference,
          createdAt,
        ],
      )
    }

    // Only the cash component of the tender enters the drawer. Recorded inside
    // the same transaction so a failed sale never creates a movement, and a
    // replayed (idempotent) sale returns early above and never doubles it.
    if (shiftId !== null && cashCents > 0) {
      appendShiftCashMovement({
        shiftId,
        movementType: 'sale_deposit',
        amountCents: cashCents,
        sourceType: 'pos_sale',
        sourceId: String(saleId),
        reason: `POS sale ${receiptNo}`,
        createdBy: actor.userId,
      })
    }

    // Inside the transaction: a sale is never saved without its audit entry.
    recordAudit({
      userId: actor.userId,
      action: 'pos.sale.completed',
      module: 'pos',
      recordRef: String(saleId),
      after: { receiptNo, total, paymentMethod: request.paymentMethod, barcode },
    })

    const insertedPayments = paymentsBySale([saleId]).get(saleId) ?? []
    return {
      id: saleId,
      receiptNo,
      barcode,
      orderType: request.orderType,
      paymentMethod: request.paymentMethod,
      paymentStatus: 'paid',
      subtotal,
      serviceCharge,
      taxAmount,
      discountAmount,
      total,
      tenderedAmount,
      changeAmount,
      paymentReference: request.paymentReference,
      terminalId: request.terminalId,
      cashierName,
      createdAt,
      payments: insertedPayments.map(toPaymentRecord),
      lines: lines.map((line) => ({
        name: line.name,
        unitPrice: line.unitPrice,
        quantity: line.quantity,
        modifiers: line.modifiers,
        lineTotal: line.lineTotal,
      })),
    }
  }

  try {
    return sqliteAdapter.transaction(createInsideTransaction)
  } catch (error) {
    // A second connection/process may insert the same key between our check
    // and insert. The database unique index rejects it; resolve the original.
    if (requestedKey !== null && isIdempotencyKeyViolation(error)) {
      return sqliteAdapter.transaction(() => {
        const existing = sqliteAdapter.queryOne<PosSaleRow>(
          'SELECT * FROM pos_sales WHERE idempotency_key = ?',
          [requestedKey],
        )
        if (!existing) throw error
        const branchId = resolveWriteBranchId(actor)
        const fingerprint = requestFingerprint(actor, branchId, request)
        return replaySale(existing, fingerprint, actor)
      })
    }
    throw error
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
  branch_id: number | null
  idempotency_key: string | null
  idempotency_request_hash: string | null
  created_at: string
}

interface PosSaleLineRow {
  sale_id: number
  name: string
  unit_price_cents: number
  quantity: number
  modifiers_json: string
  line_total_cents: number
}

interface PosSalePaymentRow {
  id: number
  sale_id: number
  payment_method: string
  amount_cents: number
  payment_reference: string | null
  created_at: string
}

function toPaymentRecord(row: PosSalePaymentRow): PosSalePaymentRecord {
  return {
    id: row.id,
    paymentMethod: row.payment_method,
    amount: toRupees(row.amount_cents),
    paymentReference: row.payment_reference,
    createdAt: row.created_at,
  }
}

function parseModifiers(value: string | null): string[] {
  if (!value) return []
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : []
  } catch {
    return []
  }
}

function toPosSaleRecord(
  row: PosSaleRow,
  lines: PosSaleLineRow[],
  paymentRows: PosSalePaymentRow[],
): PosSaleRecord {
  const payments =
    paymentRows.length > 0
      ? paymentRows
      : row.total_cents > 0
        ? [
            {
              id: 0,
              sale_id: row.id,
              payment_method: row.payment_method,
              amount_cents: row.total_cents,
              payment_reference: row.payment_reference,
              created_at: row.created_at,
            },
          ]
        : []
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
    payments: payments.map(toPaymentRecord),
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

function paymentsBySale(saleIds: number[]): Map<number, PosSalePaymentRow[]> {
  const bySale = new Map<number, PosSalePaymentRow[]>()
  if (saleIds.length === 0) return bySale
  const rows = sqliteAdapter.query<PosSalePaymentRow>(
    `SELECT id, sale_id, payment_method, amount_cents, payment_reference, created_at
       FROM pos_sale_payments
      WHERE sale_id IN (SELECT value FROM json_each(?))
      ORDER BY sale_id ASC, id ASC`,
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
  const ids = sales.map((sale) => sale.id)
  const bySale = linesBySale(ids)
  const payments = paymentsBySale(ids)
  return sales.map((sale) =>
    toPosSaleRecord(sale, bySale.get(sale.id) ?? [], payments.get(sale.id) ?? []),
  )
}

export function getPosSale(idInput: unknown, actor: ActorContext) {
  requireContextPermission(actor, 'pos.access')
  const id = typeof idInput === 'number' ? idInput : Number(idInput)
  if (!Number.isInteger(id) || id <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid sale id is required.')
  }
  const sale = sqliteAdapter.queryOne<PosSaleRow>(
    'SELECT * FROM pos_sales WHERE id = ?',
    [id],
  )
  if (!sale) throw new AppError('NOT_FOUND', 'POS sale not found.')
  assertBranchAccess(actor, sale.branch_id)
  return toPosSaleRecord(
    sale,
    linesBySale([id]).get(id) ?? [],
    paymentsBySale([id]).get(id) ?? [],
  )
}
