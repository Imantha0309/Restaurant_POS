import { openWaChatId, phoneDigits } from './config.js'
import {
  errorMessage,
  ProviderError,
  type DocumentMessage,
  type HealthResult,
  type MessageProvider,
  type SendResult,
} from './providers.js'

export interface OpenWaProviderConfig {
  baseUrl: string
  apiKey: string
  sessionId: string
  timeoutMs: number
}

/**
 * OpenWA adapter. The API key is sent only in the X-API-Key header and never in URLs or logs.
 * Uses base64 document upload so OpenWA does not need to fetch the PDF from our server.
 */
export class OpenWaProvider implements MessageProvider {
  readonly name = 'openwa'
  private config: OpenWaProviderConfig

  constructor(config: OpenWaProviderConfig) {
    this.config = config
  }

  isConfigured(): boolean {
    return Boolean(this.config.baseUrl && this.config.apiKey && this.config.sessionId)
  }

  private async request(path: string, init: RequestInit = {}): Promise<{ status: number; body: Record<string, unknown> }> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'X-API-Key': this.config.apiKey,
      ...(init.headers as Record<string, string> | undefined),
    }
    let response: Response
    try {
      response = await fetch(`${this.config.baseUrl}${path}`, {
        ...init,
        headers,
        signal: AbortSignal.timeout(this.config.timeoutMs),
      })
    } catch (error) {
      throw new ProviderError('OPENWA_NETWORK_ERROR', `OpenWA request failed: ${errorMessage(error)}`, {
        retryable: true,
      })
    }
    let body: Record<string, unknown> = {}
    try {
      const text = await response.text()
      body = text ? (JSON.parse(text) as Record<string, unknown>) : {}
    } catch {
      body = {}
    }
    return { status: response.status, body }
  }

  private describe(body: Record<string, unknown>, status: number): string {
    const message = typeof body.message === 'string' ? body.message : typeof body.error === 'string' ? body.error : `HTTP ${status}`
    return message.slice(0, 300)
  }

  async checkHealth(): Promise<HealthResult> {
    const started = Date.now()
    if (!this.isConfigured()) {
      return { ok: false, latencyMs: 0, error: 'OpenWA is not configured (URL, API key, or session ID missing).' }
    }
    try {
      const health = await this.request('/api/health/ready')
      if (health.status >= 400) {
        return { ok: false, latencyMs: Date.now() - started, error: this.describe(health.body, health.status) }
      }
      const session = await this.request(`/api/sessions/${encodeURIComponent(this.config.sessionId)}`)
      const state = typeof session.body.status === 'string' ? session.body.status : undefined
      if (session.status >= 400 || state !== 'ready') {
        return {
          ok: false,
          sessionState: state,
          latencyMs: Date.now() - started,
          error: state ? `Session is ${state}, not ready` : this.describe(session.body, session.status),
        }
      }
      return { ok: true, sessionState: state, latencyMs: Date.now() - started }
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - started, error: errorMessage(error) }
    }
  }

  async sendDocument(input: DocumentMessage): Promise<SendResult> {
    if (!this.isConfigured()) {
      throw new ProviderError('OPENWA_NOT_CONFIGURED', 'OpenWA is not configured.', { retryable: false })
    }
    const payload = {
      chatId: openWaChatId(input.to),
      base64: input.file.toString('base64'),
      mimetype: input.mimeType,
      filename: input.filename,
      ...(input.caption ? { caption: input.caption.slice(0, 1024) } : {}),
    }
    const result = await this.request(
      `/api/sessions/${encodeURIComponent(this.config.sessionId)}/messages/send-document`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': input.idempotencyKey,
        },
        body: JSON.stringify(payload),
      },
    )
    if (result.status >= 200 && result.status < 300) {
      const messageId = result.body.messageId
      return {
        providerMessageId: typeof messageId === 'string' ? messageId : `openwa-${phoneDigits(input.to)}-${Date.now()}`,
        status: 'accepted',
      }
    }
    const code = typeof result.body.code === 'string' ? result.body.code : `OPENWA_HTTP_${result.status}`
    const message = this.describe(result.body, result.status)
    if (code === 'IDEMPOTENCY_OUTCOME_UNKNOWN' || result.status === 408) {
      throw new ProviderError(code, message, { retryable: false, outcomeUnknown: true })
    }
    if (result.status === 429) {
      const retryAfter = Number(result.body.retryAfterSeconds ?? 0)
      throw new ProviderError(code, message, {
        retryable: true,
        retryAfterMs: Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : undefined,
      })
    }
    if (result.status === 409 || result.status === 503 || result.status === 500 || result.status >= 500) {
      throw new ProviderError(code, message, { retryable: true })
    }
    throw new ProviderError(code, message, { retryable: false })
  }
}
