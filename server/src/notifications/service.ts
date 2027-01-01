import type { DbPool } from '../db.js'
import {
  assertRecipientAllowed,
  hashRecipient,
  loadNotificationConfig,
  maskEmail,
  maskPhone,
  normalizePhone,
  type NotificationConfig,
} from './config.js'
import { EmailProvider } from './email-provider.js'
import { MetaCloudProvider } from './meta-provider.js'
import { OpenWaProvider } from './openwa-provider.js'
import { currentColomboDate, periodFor, type ReportPeriod, type ReportType } from './periods.js'
import { errorMessage, ProviderError, type MessageProvider } from './providers.js'
import { buildReportData } from './report-builder.js'
import { buildReportPdf, reportFilename } from './report-pdf.js'

export interface JobRow {
  id: number
  report_type: ReportType | 'test'
  branch_id: string
  period_start: Date
  period_end: Date
  status: 'pending' | 'processing' | 'done' | 'failed'
  attempts: number
  next_attempt_at: Date
  last_error: string | null
}

export interface DeliveryRow {
  id: number
  job_id: number
  channel: 'whatsapp' | 'email'
  provider: string
  recipient_masked: string
  status: string
  error_code: string | null
  error_message: string | null
  provider_message_id: string | null
  attempt: number
  created_at: Date
}

export class NotificationService {
  readonly config: NotificationConfig
  private pool: DbPool
  private whatsapp: MessageProvider
  private email: EmailProvider
  private timer: NodeJS.Timeout | null = null
  private healthTimer: NodeJS.Timeout | null = null
  private running = false

  constructor(pool: DbPool, config = loadNotificationConfig(), providers?: { whatsapp?: MessageProvider; email?: EmailProvider }) {
    this.pool = pool
    this.config = config
    this.whatsapp =
      providers?.whatsapp ??
      (config.provider === 'meta'
        ? new MetaCloudProvider(config.meta)
        : config.provider === 'openwa'
          ? new OpenWaProvider(config.openwa)
          : new DisabledProvider())
    this.email = providers?.email ?? new EmailProvider(config.smtp)
  }

  private async setting(key: string, fallback: unknown): Promise<unknown> {
    const result = await this.pool.query<{ value_json: unknown }>(
      'SELECT value_json FROM head_office_settings WHERE key = $1 LIMIT 1',
      [key],
    )
    return result.rows[0] ? result.rows[0].value_json : fallback
  }

  async ownerWhatsApp(): Promise<string> {
    const value = await this.setting('notify.ownerWhatsApp', this.config.ownerWhatsApp)
    try {
      return normalizePhone(typeof value === 'string' && value ? value : this.config.ownerWhatsApp)
    } catch {
      return this.config.ownerWhatsApp
    }
  }

  async ownerEmail(): Promise<string> {
    const value = await this.setting('notify.ownerEmail', this.config.ownerEmail)
    return typeof value === 'string' ? value.trim() : this.config.ownerEmail
  }

  /** Checks the recipient against test mode before any provider call. */
  validateRecipient(phone: string): string {
    const normalized = normalizePhone(phone)
    assertRecipientAllowed(this.config, normalized)
    return normalized
  }

  private async logDelivery(input: {
    jobId: number
    channel: 'whatsapp' | 'email'
    provider: string
    recipient: string
    status: 'accepted' | 'delivered' | 'read' | 'failed'
    errorCode?: string
    errorMessage?: string
    providerMessageId?: string
    idempotencyKey?: string
    attempt: number
    mask: (value: string) => string
  }): Promise<void> {
    await this.pool.query(
      `INSERT INTO notification_deliveries
         (job_id, channel, provider, recipient_masked, recipient_hash, idempotency_key,
          provider_message_id, status, error_code, error_message, attempt)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        input.jobId,
        input.channel,
        input.provider,
        input.mask(input.recipient),
        hashRecipient(input.recipient),
        input.idempotencyKey ?? null,
        input.providerMessageId ?? null,
        input.status,
        input.errorCode ?? null,
        input.errorMessage ? input.errorMessage.slice(0, 500) : null,
        input.attempt,
      ],
    )
  }

  async enqueueScheduledJobs(now = new Date()): Promise<number> {
    if (!this.config.schedulerEnabled) return 0
    const local = currentColomboDate(now)
    const branchesResult = await this.pool.query<{ id: string }>('SELECT id FROM branches WHERE is_active = TRUE ORDER BY id')
    const branches = branchesResult.rows.length > 0 ? branchesResult.rows.map((r) => r.id) : ['']
    const plan: Array<{ type: ReportType; due: boolean }> = [
      { type: 'daily', due: local.hour >= Number(await this.setting('notify.dailyHour', 7)) && (await this.setting('notify.dailyEnabled', true)) === true },
      {
        type: 'monthly',
        due:
          local.day >= Number(await this.setting('notify.monthlyDay', 1)) &&
          local.hour >= Number(await this.setting('notify.monthlyHour', 7)) &&
          (await this.setting('notify.monthlyEnabled', true)) === true,
      },
      {
        type: 'yearly',
        due: local.hour >= Number(await this.setting('notify.yearlyHour', 7)) && (await this.setting('notify.yearlyEnabled', true)) === true,
      },
    ]
    let created = 0
    for (const item of plan) {
      if (!item.due) continue
      const period = periodFor(item.type, now)
      for (const branchId of branches) {
        const result = await this.pool.query(
          `INSERT INTO notification_jobs (report_type, branch_id, period_start, period_end)
           VALUES ($1,$2,$3,$4)
           ON CONFLICT (report_type, branch_id, period_start, period_end) WHERE report_type <> 'test' DO NOTHING
           RETURNING id`,
          [item.type, branchId, period.from.toISOString(), period.to.toISOString()],
        )
        created += result.rowCount ?? 0
      }
    }
    return created
  }

  async createTestJob(branchId = '', now = new Date()): Promise<JobRow> {
    const period = periodFor('daily', now)
    const result = await this.pool.query<JobRow>(
      `INSERT INTO notification_jobs (report_type, branch_id, period_start, period_end)
       VALUES ('test', $1, $2, $3)
       RETURNING *`,
      [branchId, period.from.toISOString(), period.to.toISOString()],
    )
    return result.rows[0]
  }

  private async claimNextJob(): Promise<JobRow | null> {
    const result = await this.pool.query<JobRow>(
      `WITH next AS (
         SELECT id FROM notification_jobs
          WHERE status = 'pending' AND next_attempt_at <= now()
          ORDER BY next_attempt_at ASC, id ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED
       )
       UPDATE notification_jobs j
          SET status = 'processing', updated_at = now()
         FROM next WHERE j.id = next.id
       RETURNING j.*`,
    )
    return result.rows[0] ?? null
  }

  private periodFromJob(job: JobRow): ReportPeriod {
    if (job.report_type !== 'test') {
      return periodFor(job.report_type, new Date(job.period_end.getTime() + 60_000))
    }
    const date = new Date(job.period_start.getTime() + 330 * 60_000).toISOString().slice(0, 10)
    return {
      type: 'daily',
      from: job.period_start,
      to: job.period_end,
      startDate: date,
      label: `Test report — ${date}`,
      filenamePart: `test-${date}`,
    }
  }

  async processJob(job: JobRow): Promise<{ status: string; error?: string }> {
    const attempt = Number(job.attempts) + 1
    const period = this.periodFromJob(job)
    const ownerPhone = await this.ownerWhatsApp()
    const ownerEmail = await this.ownerEmail()
    const idempotencyKey = `lankaserve-report-${job.id}`

    const fail = async (message: string) => {
      await this.pool.query(
        `UPDATE notification_jobs SET status='failed', last_error=$2, updated_at=now() WHERE id=$1`,
        [job.id, message.slice(0, 500)],
      )
      return { status: 'failed', error: message }
    }

    try {
      this.validateRecipient(ownerPhone)
    } catch (error) {
      return fail(errorMessage(error))
    }

    const data = await buildReportData(this.pool, period, job.branch_id)
    const pdf = await buildReportPdf(data)
    const filename = reportFilename(data)
    const caption = `${period.label}\n${data.branchName}\nTotal: Rs. ${(data.totalCents / 100).toLocaleString('en-LK', { minimumFractionDigits: 2 })}`

    let whatsappError: ProviderError | null = null
    if (!this.whatsapp.isConfigured()) {
      whatsappError = new ProviderError('NOTIFY_PROVIDER_DISABLED', 'WhatsApp provider is not configured.')
      await this.logDelivery({
        jobId: job.id, channel: 'whatsapp', provider: this.whatsapp.name, recipient: ownerPhone,
        status: 'failed', errorCode: whatsappError.code, errorMessage: whatsappError.message,
        idempotencyKey, attempt, mask: maskPhone,
      })
    } else {
      const health = await this.whatsapp.checkHealth()
      if (!health.ok) {
        whatsappError = new ProviderError('PROVIDER_UNHEALTHY', health.error ?? 'WhatsApp provider is not healthy.', { retryable: true })
        await this.logDelivery({
          jobId: job.id, channel: 'whatsapp', provider: this.whatsapp.name, recipient: ownerPhone,
          status: 'failed', errorCode: whatsappError.code, errorMessage: whatsappError.message,
          idempotencyKey, attempt, mask: maskPhone,
        })
      } else {
        try {
          const sent = await this.whatsapp.sendDocument({ to: ownerPhone, file: pdf, filename, mimeType: 'application/pdf', caption, idempotencyKey })
          await this.logDelivery({
            jobId: job.id, channel: 'whatsapp', provider: this.whatsapp.name, recipient: ownerPhone,
            status: sent.status, providerMessageId: sent.providerMessageId, idempotencyKey, attempt, mask: maskPhone,
          })
          await this.pool.query(
            `UPDATE notification_jobs SET status='done', attempts=$2, last_error=NULL, updated_at=now() WHERE id=$1`,
            [job.id, attempt],
          )
          return { status: 'done' }
        } catch (error) {
          whatsappError = error instanceof ProviderError
            ? error
            : new ProviderError('WHATSAPP_SEND_FAILED', errorMessage(error), { retryable: true })
          await this.logDelivery({
            jobId: job.id, channel: 'whatsapp', provider: this.whatsapp.name, recipient: ownerPhone,
            status: 'failed', errorCode: whatsappError.code, errorMessage: whatsappError.message,
            idempotencyKey, attempt, mask: maskPhone,
          })
        }
      }
    }

    const shouldRetry =
      whatsappError.retryable && !whatsappError.outcomeUnknown && attempt < this.config.maxAttempts
    if (shouldRetry) {
      const delayMs = whatsappError.retryAfterMs ?? Math.min(15 * 60_000, 60_000 * 3 ** (attempt - 1))
      await this.pool.query(
        `UPDATE notification_jobs
            SET status='pending', attempts=$2, last_error=$3,
                next_attempt_at = now() + ($4::int * interval '1 millisecond'), updated_at=now()
          WHERE id=$1`,
        [job.id, attempt, whatsappError.message.slice(0, 500), Math.round(delayMs)],
      )
      return { status: 'pending', error: whatsappError.message }
    }

    // WhatsApp failed permanently, hit max attempts, or has an uncertain outcome. Fall back to email.
    const fallbackReason = whatsappError.message
    if (!ownerEmail || !this.email.isConfigured()) {
      return fail(`${fallbackReason}; email fallback is not configured`)
    }
    try {
      this.validateEmail(ownerEmail)
      const sent = await this.email.sendDocument({
        to: ownerEmail,
        file: pdf,
        filename,
        mimeType: 'application/pdf',
        caption: `${caption}\nWhatsApp delivery failed: ${fallbackReason}`,
        idempotencyKey: `${idempotencyKey}-email`,
      })
      await this.logDelivery({
        jobId: job.id, channel: 'email', provider: this.email.name, recipient: ownerEmail,
        status: sent.status, providerMessageId: sent.providerMessageId, idempotencyKey: `${idempotencyKey}-email`,
        attempt: 1, mask: maskEmail,
      })
      await this.pool.query(
        `UPDATE notification_jobs SET status='done', attempts=$2, last_error=$3, updated_at=now() WHERE id=$1`,
        [job.id, attempt, `WhatsApp failed; sent by email: ${fallbackReason}`.slice(0, 500)],
      )
      return { status: 'done' }
    } catch (error) {
      const message = errorMessage(error)
      await this.logDelivery({
        jobId: job.id, channel: 'email', provider: this.email.name, recipient: ownerEmail,
        status: 'failed', errorCode: error instanceof ProviderError ? error.code : 'EMAIL_FAILED',
        errorMessage: message, idempotencyKey: `${idempotencyKey}-email`, attempt: 1, mask: maskEmail,
      })
      return fail(`WhatsApp: ${fallbackReason}; email: ${message}`)
    }
  }

  private validateEmail(email: string): void {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Owner email address is not valid.')
  }

  async runDueJobs(limit = 10): Promise<number> {
    let processed = 0
    while (processed < limit) {
      const job = await this.claimNextJob()
      if (!job) break
      try {
        await this.processJob(job)
      } catch (error) {
        await this.pool.query(
          `UPDATE notification_jobs SET status='failed', last_error=$2, updated_at=now() WHERE id=$1`,
          [job.id, errorMessage(error).slice(0, 500)],
        )
      }
      processed += 1
    }
    return processed
  }

  async checkHealth(log = true): Promise<Record<string, unknown>> {
    const whatsapp = await this.whatsapp.checkHealth()
    const email = await this.email.checkHealth()
    if (log) {
      for (const [provider, health] of [[this.whatsapp.name, whatsapp], ['email', email]] as const) {
        await this.pool.query(
          `INSERT INTO notification_health (provider, status, session_state, latency_ms, error_message)
           VALUES ($1,$2,$3,$4,$5)`,
          [provider, health.ok ? 'ok' : 'error', health.sessionState ?? null, health.latencyMs, health.error ?? null],
        )
      }
    }
    return {
      testMode: this.config.testMode,
      testWhatsAppNumber: maskPhone(this.config.testWhatsAppNumber),
      provider: this.config.provider,
      whatsapp,
      email: { ...email, configured: this.email.isConfigured() },
    }
  }

  async tick(now = new Date()): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      await this.enqueueScheduledJobs(now)
      await this.runDueJobs()
    } finally {
      this.running = false
    }
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.tick().catch(() => undefined), this.config.workerIntervalMs)
    this.timer.unref()
    this.healthTimer = setInterval(() => void this.checkHealth().catch(() => undefined), this.config.healthIntervalMs)
    this.healthTimer.unref()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    if (this.healthTimer) clearInterval(this.healthTimer)
    this.timer = null
    this.healthTimer = null
  }
}

class DisabledProvider implements MessageProvider {
  readonly name = 'disabled'
  isConfigured(): boolean {
    return false
  }
  async checkHealth() {
    return { ok: false, latencyMs: 0, error: 'No WhatsApp provider is configured.' }
  }
  async sendDocument(): Promise<never> {
    throw new ProviderError('NOTIFY_PROVIDER_DISABLED', 'No WhatsApp provider is configured.')
  }
}
