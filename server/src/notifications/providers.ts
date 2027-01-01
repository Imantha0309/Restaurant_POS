export interface DocumentMessage {
  to: string
  file: Buffer
  filename: string
  mimeType: string
  caption?: string
  idempotencyKey: string
}

export interface SendResult {
  providerMessageId: string
  status: 'accepted' | 'delivered'
}

export interface HealthResult {
  ok: boolean
  sessionState?: string
  latencyMs: number
  error?: string
}

export interface MessageProvider {
  readonly name: string
  isConfigured(): boolean
  checkHealth(): Promise<HealthResult>
  sendDocument(input: DocumentMessage): Promise<SendResult>
}

export class ProviderError extends Error {
  code: string
  retryable: boolean
  outcomeUnknown: boolean
  retryAfterMs?: number

  constructor(
    code: string,
    message: string,
    options: { retryable?: boolean; outcomeUnknown?: boolean; retryAfterMs?: number } = {},
  ) {
    super(message)
    this.name = 'ProviderError'
    this.code = code
    this.retryable = options.retryable ?? false
    this.outcomeUnknown = options.outcomeUnknown ?? false
    this.retryAfterMs = options.retryAfterMs
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}
