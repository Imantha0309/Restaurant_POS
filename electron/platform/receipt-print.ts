import type {
  KotPrintRequest,
  KotPrintResult,
  ReceiptPrintRequest,
  ReceiptPrintResult,
  ReceiptPrinter,
} from './contracts'

export interface NormalizedReceiptPrintRequest extends ReceiptPrintRequest {
  widthMm: number
}

export interface NormalizedKotPrintRequest extends KotPrintRequest {
  widthMm: number
}

/** Validate printer input with the same defaults used by the IPC handler. */
export function normalizeReceiptPrintInput(input: unknown): NormalizedReceiptPrintRequest {
  const payload = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  const paperWidth = payload.paperWidth === '58' ? '58' : '80'
  const widthMm = paperWidth === '58' ? 58 : 80
  const requested =
    typeof payload.heightMm === 'number' && Number.isFinite(payload.heightMm) ? payload.heightMm : 200
  const heightMm = Math.round(Math.min(1000, Math.max(40, requested)))
  return { paperWidth, widthMm, heightMm }
}

export function normalizeKotPrintInput(input: unknown): NormalizedKotPrintRequest {
  const payload = (typeof input === 'object' && input !== null ? input : {}) as Record<string, unknown>
  const paperWidth = payload.paperWidth === '58' ? '58' : '80'
  const widthMm = paperWidth === '58' ? 58 : 80
  const requested =
    typeof payload.heightMm === 'number' && Number.isFinite(payload.heightMm) ? payload.heightMm : 200
  const heightMm = Math.round(Math.min(1000, Math.max(40, requested)))
  const content = typeof payload.content === 'string' ? payload.content : ''
  return { paperWidth, widthMm, heightMm, content }
}

export function unavailableReceiptPrinter(reason: string): ReceiptPrinter {
  return {
    async printReceipt(input: unknown): Promise<ReceiptPrintResult> {
      const request = normalizeReceiptPrintInput(input)
      return {
        printed: false,
        reason,
        paperWidth: request.paperWidth,
        heightMm: request.heightMm,
      }
    },
    async printKot(input: unknown): Promise<KotPrintResult> {
      const request = normalizeKotPrintInput(input)
      return {
        printed: false,
        reason,
        paperWidth: request.paperWidth,
        heightMm: request.heightMm,
        kotNo: null,
        isReprint: false,
      }
    },
  }
}
