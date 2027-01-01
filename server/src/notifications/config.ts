import { createHash } from 'node:crypto'

/** Sri Lanka is UTC+05:30 all year. */
export const COLOMBO_OFFSET_MINUTES = 330

export interface NotificationConfig {
  provider: 'openwa' | 'meta' | 'disabled'
  testMode: boolean
  testWhatsAppNumber: string
  ownerWhatsApp: string
  ownerEmail: string
  openwa: {
    baseUrl: string
    apiKey: string
    sessionId: string
    timeoutMs: number
  }
  meta: {
    accessToken: string
    phoneNumberId: string
    templateName: string
    templateLanguage: string
    timeoutMs: number
  }
  smtp: {
    host: string
    port: number
    secure: boolean
    user: string
    password: string
    from: string
  }
  workerIntervalMs: number
  healthIntervalMs: number
  maxAttempts: number
  schedulerEnabled: boolean
}

/** Normalize a Sri Lankan local number (07XXXXXXXX) or international number to E.164 (+94...). */
export function normalizePhone(input: string): string {
  const raw = input.trim().replace(/[\s\-()]/g, '').replace(/^00/, '+')
  let digits = raw.startsWith('+') ? raw.slice(1) : raw
  if (!/^\d+$/.test(digits)) throw new Error('Phone number must contain digits only.')
  if (digits.length === 10 && digits.startsWith('0')) {
    digits = `94${digits.slice(1)}`
  } else if (digits.length === 11 && digits.startsWith('94')) {
    // already international
  } else if (digits.length === 12 && digits.startsWith('094')) {
    digits = digits.slice(1)
  }
  if (digits.length < 10 || digits.length > 15) {
    throw new Error('Phone number must be in international format, for example +94717141515.')
  }
  return `+${digits}`
}

export function phoneDigits(e164: string): string {
  return e164.replace(/^\+/, '')
}

/** WhatsApp chat ID for OpenWA: digits@c.us (no plus, no spaces). */
export function openWaChatId(e164: string): string {
  return `${phoneDigits(e164)}@c.us`
}

export function maskPhone(e164: string): string {
  const digits = phoneDigits(e164)
  if (digits.length <= 6) return `+${digits.slice(0, 2)}***`
  return `+${digits.slice(0, 4)}*****${digits.slice(-2)}`
}

export function maskEmail(email: string): string {
  const [name, domain] = email.split('@')
  if (!domain) return '***'
  return `${name.slice(0, 1)}***@${domain}`
}

export function hashRecipient(value: string): string {
  return createHash('sha256').update(value.trim().toLowerCase(), 'utf8').digest('hex')
}

function env(name: string, fallback = ''): string {
  return process.env[name]?.trim() ?? fallback
}

export function loadNotificationConfig(overrides: Partial<NotificationConfig> = {}): NotificationConfig {
  const providerRaw = (overrides.provider ?? env('NOTIFY_PROVIDER', 'disabled')).toLowerCase()
  const provider = providerRaw === 'openwa' || providerRaw === 'meta' ? providerRaw : 'disabled'
  const testMode = overrides.testMode ?? env('NOTIFY_TEST_MODE', 'true').toLowerCase() !== 'false'
  const testWhatsAppNumber = normalizePhone(
    overrides.testWhatsAppNumber ?? env('NOTIFY_TEST_WHATSAPP_NUMBER', '+94717141515'),
  )
  const ownerRaw = overrides.ownerWhatsApp ?? env('NOTIFY_OWNER_WHATSAPP', testWhatsAppNumber)
  const ownerWhatsApp = normalizePhone(ownerRaw || testWhatsAppNumber)
  const ownerEmail = (overrides.ownerEmail ?? env('NOTIFY_OWNER_EMAIL', '')).trim()

  return {
    provider,
    testMode,
    testWhatsAppNumber,
    ownerWhatsApp,
    ownerEmail,
    openwa: overrides.openwa ?? {
      baseUrl: env('OPENWA_BASE_URL', 'http://openwa:2785').replace(/\/$/, ''),
      apiKey: env('OPENWA_API_KEY'),
      sessionId: env('OPENWA_SESSION_ID'),
      timeoutMs: Number(env('OPENWA_TIMEOUT_MS', '30000')),
    },
    meta: overrides.meta ?? {
      accessToken: env('META_ACCESS_TOKEN'),
      phoneNumberId: env('META_PHONE_NUMBER_ID'),
      templateName: env('META_TEMPLATE_NAME'),
      templateLanguage: env('META_TEMPLATE_LANGUAGE', 'en_US'),
      timeoutMs: Number(env('META_TIMEOUT_MS', '30000')),
    },
    smtp: overrides.smtp ?? {
      host: env('SMTP_HOST'),
      port: Number(env('SMTP_PORT', '587')),
      secure: env('SMTP_SECURE', 'false').toLowerCase() === 'true',
      user: env('SMTP_USER'),
      password: env('SMTP_PASSWORD'),
      from: env('NOTIFY_EMAIL_FROM', env('SMTP_USER')),
    },
    workerIntervalMs: overrides.workerIntervalMs ?? Number(env('NOTIFY_WORKER_INTERVAL_MS', '60000')),
    healthIntervalMs: overrides.healthIntervalMs ?? Number(env('NOTIFY_HEALTH_INTERVAL_MS', '300000')),
    maxAttempts: overrides.maxAttempts ?? Number(env('NOTIFY_MAX_ATTEMPTS', '3')),
    schedulerEnabled: overrides.schedulerEnabled ?? env('NOTIFY_SCHEDULER_ENABLED', 'true').toLowerCase() !== 'false',
  }
}

export class TestNumberGuardError extends Error {
  code = 'TEST_NUMBER_ONLY'
}

/**
 * In test mode, only the single configured dedicated test number may receive messages.
 * The production restaurant number must not be connected in this phase.
 */
export function assertRecipientAllowed(config: NotificationConfig, e164: string): void {
  if (!config.testMode) return
  if (e164 !== config.testWhatsAppNumber) {
    throw new TestNumberGuardError(
      `Test mode is on. Only the test WhatsApp number ${maskPhone(config.testWhatsAppNumber)} is allowed.`,
    )
  }
}
