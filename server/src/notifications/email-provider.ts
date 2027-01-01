import nodemailer, { type Transporter } from 'nodemailer'
import {
  errorMessage,
  ProviderError,
  type DocumentMessage,
  type HealthResult,
  type MessageProvider,
  type SendResult,
} from './providers.js'

export interface SmtpConfig {
  host: string
  port: number
  secure: boolean
  user: string
  password: string
  from: string
}

export interface EmailMessage extends DocumentMessage {
  subject: string
}

/** SMTP fallback. Provider-independent, so changing email vendors needs no job changes. */
export class EmailProvider implements MessageProvider {
  readonly name = 'email'
  private config: SmtpConfig
  private transporter: Transporter | null = null

  constructor(config: SmtpConfig) {
    this.config = config
  }

  isConfigured(): boolean {
    return Boolean(this.config.host && this.config.from)
  }

  private getTransporter(): Transporter {
    if (!this.transporter) {
      this.transporter = nodemailer.createTransport({
        host: this.config.host,
        port: this.config.port,
        secure: this.config.secure,
        ...(this.config.user
          ? { auth: { user: this.config.user, pass: this.config.password } }
          : {}),
      })
    }
    return this.transporter
  }

  async checkHealth(): Promise<HealthResult> {
    const started = Date.now()
    if (!this.isConfigured()) {
      return { ok: false, latencyMs: 0, error: 'SMTP is not configured.' }
    }
    try {
      await this.getTransporter().verify()
      return { ok: true, latencyMs: Date.now() - started }
    } catch (error) {
      return { ok: false, latencyMs: Date.now() - started, error: errorMessage(error) }
    }
  }

  async sendD(document: EmailMessage): Promise<SendResult> {
    if (!this.isConfigured()) {
      throw new ProviderError('EMAIL_NOT_CONFIGURED', 'SMTP is not configured.', { retryable: false })
    }
    try {
      const info = await this.getTransporter().sendMail({
        from: this.config.from,
        to: document.to,
        subject: document.subject,
        text: document.caption ?? 'LankaServe RMS report attached.',
        attachments: [
          { filename: document.filename, content: document.file, contentType: document.mimeType },
        ],
      })
      return { providerMessageId: info.messageId, status: 'accepted' }
    } catch (error) {
      const code = (error as { code?: string }).code ?? 'EMAIL_SEND_FAILED'
      const retryable = ['ECONNECTION', 'ETIMEDOUT', 'ESOCKET', 'EAI_AGAIN', '421', '450', '451', '452'].some((c) =>
        code.includes(c),
      )
      throw new ProviderError(code, errorMessage(error), { retryable })
    }
  }

  async sendDocument(input: DocumentMessage): Promise<SendResult> {
    return this.sendD({ ...input, subject: `LankaServe RMS report: ${input.filename}` })
  }
}
