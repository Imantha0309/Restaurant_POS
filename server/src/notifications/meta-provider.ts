import { phoneDigits } from './config.js'
import {
  errorMessage,
  ProviderError,
  type DocumentMessage,
  type HealthResult,
  type MessageProvider,
  type SendResult,
} from './providers.js'

export interface MetaProviderConfig {
  accessToken: string
  phoneNumberId: string
  templateName: string
  templateLanguage: string
  timeoutMs: number
}

/**
 * Meta WhatsApp Cloud API adapter. Kept behind the same MessageProvider interface as OpenWA.
 * Outside the 24-hour customer service window Meta requires an approved template.
 * Set META_TEMPLATE_NAME to send the PDF as a document-header template.
 */
export class MetaCloudProvider implements MessageProvider {
  readonly name = 'meta'
  private config: MetaProviderConfig

  constructor(config: MetaProviderConfig) {
    this.config = config
  }

  isConfigured(): boolean {
    return Boolean(this.config.accessToken && this.config.phoneNumberId)
  }

  private base(path: string): string {
    return `https://graph.facebook.com/v21.0/${this.config.phoneNumberId}${path}`
  }

  private async call(path: string, init: RequestInit = {}): Promise<{ status: number; body: Record<string, unknown> }> {
    let response: Response
    try {
      response = await fetch(this.base(path), {
        ...init,
        headers: {
          Authorization: `Bearer ${this.config.accessToken}`,
          ...(init.headers as Record<string, string> | undefined),
        },
        signal: AbortSignal.timeout(this.config.timeoutMs),
      })
    } catch (error) {
      throw new ProviderError('META_NETWORK_ERROR', `Meta request failed: ${errorMessage(error)}`, { retryable: true })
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

  async checkHealth(): Promise<HealthResult> {
    const started = Date.now()
    if (!this.isConfigured()) {
      return { ok: false, latencyMs: 0, error: 'Meta Cloud API is not configured.' }
    }
    try {
      const result = await this.call('?fields=id,display_phone_number,verified_name')
      if (result.status >= 200 && result.status < 300) {
        return { ok: true, latencyMs: Date.now() - started }
      }
      const message = typeof result.body.error === 'object' ? JSON.stringify(result.body.error).slice(0, 200) : `HTTP ${result.status}`
      return { ok: false, latencyMs: Date.now() - started, error: message }
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - started, error: errorMessage(error) }
    }
  }

  async sendDocument(input: DocumentMessage): Promise<SendResult> {
    if (!this.isConfigured()) {
      throw new ProviderError('META_NOT_CONFIGURED', 'Meta Cloud API is not configured.')
    }
    const form = new FormData()
    form.append('messaging_product', 'whatsapp')
    form.append('type', input.mimeType)
    form.append('file', new Blob([new Uint8Array(input.file)], { type: input.mimeType }), input.filename)
    const upload = await this.call('/media', { method: 'POST', body: form })
    if (upload.status < 200 || upload.status >= 300) {
      const code = `META_UPLOAD_${upload.status}`
      const message = JSON.stringify(upload.body).slice(0, 300)
      throw new ProviderError(code, message, { retryable: upload.status === 429 || upload.status >= 500 })
    }
    const mediaId = String(upload.body.id ?? '')
    if (!mediaId) throw new ProviderError('META_MEDIA_ID_MISSING', 'Meta did not return a media ID.')

    const payload = this.config.templateName
      ? {
          messaging_product: 'whatsapp',
          to: phoneDigits(input.to),
          type: 'template',
          template: {
            name: this.config.templateName,
            language: { code: this.config.templateLanguage },
            components: [
              {
                type: 'header',
                parameters: [{ type: 'document', document: { id: mediaId, filename: input.filename } }],
              },
            ],
          },
        }
      : {
          messaging_product: 'whatsapp',
          to: phoneDigits(input.to),
          type: 'document',
          document: {
            id: mediaId,
            filename: input.filename,
            ...(input.caption ? { caption: input.caption.slice(0, 1024) } : {}),
          },
        }
    const result = await this.call('/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (result.status >= 200 && result.status < 300) {
      const messages = Array.isArray(result.body.messages) ? result.body.messages : []
      const first = messages[0] as { id?: unknown } | undefined
      return { providerMessageId: typeof first?.id === 'string' ? first.id : `meta-${Date.now()}`, status: 'accepted' }
    }
    const message = JSON.stringify(result.body).slice(0, 300)
    const code = `META_HTTP_${result.status}`
    if (result.status === 429 || result.status >= 500) {
      throw new ProviderError(code, message, { retryable: true })
    }
    throw new ProviderError(code, message, { retryable: false })
  }
}
