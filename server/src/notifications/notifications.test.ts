import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import { assertRecipientAllowed, loadNotificationConfig, normalizePhone, openWaChatId, TestNumberGuardError, maskPhone } from './config.js'
import { OpenWaProvider } from './openwa-provider.js'
import { periodFor } from './periods.js'
import { ProviderError, type MessageProvider } from './providers.js'
import { buildReportPdf, reportFilename } from './report-pdf.js'
import { NotificationService, type JobRow } from './service.js'

test('Sri Lankan local test number normalizes to E.164 and chat id', () => {
  assert.equal(normalizePhone('0717141515'), '+94717141515')
  assert.equal(normalizePhone('+94 71 714 1515'), '+94717141515')
  assert.equal(normalizePhone('94717141515'), '+94717141515')
  assert.equal(openWaChatId('+94717141515'), '94717141515@c.us')
  assert.equal(maskPhone('+94717141515'), '+9471*****15')
})

test('test mode allows only the dedicated test number', () => {
  const config = loadNotificationConfig({ provider: 'openwa', testMode: true, testWhatsAppNumber: '+94717141515', ownerWhatsApp: '+94717141515' })
  assert.doesNotThrow(() => assertRecipientAllowed(config, normalizePhone('0717141515')))
  assert.throws(() => assertRecipientAllowed(config, '+94771234567'), TestNumberGuardError)
})

test('period calculations use Sri Lanka time and previous period', () => {
  const now = new Date('2026-01-01T02:00:00Z') // 07:30 Colombo on 1 Jan 2026
  const daily = periodFor('daily', now)
  assert.equal(daily.startDate, '2025-12-31')
  assert.equal(daily.from.toISOString(), '2025-12-30T18:30:00.000Z')
  assert.equal(daily.to.toISOString(), '2025-12-31T18:30:00.000Z')
  const monthly = periodFor('monthly', now)
  assert.equal(monthly.startDate, '2025-12-01')
  assert.equal(monthly.from.toISOString(), '2025-11-30T18:30:00.000Z')
  assert.equal(monthly.to.toISOString(), '2025-12-31T18:30:00.000Z')
  const yearly = periodFor('yearly', now)
  assert.equal(yearly.startDate, '2025-01-01')
  assert.equal(yearly.from.toISOString(), '2024-12-31T18:30:00.000Z')
  assert.equal(yearly.to.toISOString(), '2025-12-31T18:30:00.000Z')
})

test('PDF report is generated with a valid PDF header', async () => {
  const period = periodFor('daily', new Date('2026-01-01T02:00:00Z'))
  const data = {
    period,
    branchId: '',
    branchName: 'All branches',
    generatedAt: new Date('2026-01-01T02:00:00Z'),
    salesCount: 2,
    subtotalCents: 300000,
    serviceChargeCents: 30000,
    taxCents: 26400,
    discountCents: 0,
    totalCents: 356400,
    payments: [{ method: 'Cash', sales: 2, totalCents: 356400 }],
    topItems: [{ name: 'Kottu', quantity: 3, totalCents: 240000 }],
  }
  const pdf = await buildReportPdf(data)
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-')
  assert.equal(reportFilename(data).startsWith('lankaserve-daily-2025-12-31'), true)
})

test('OpenWA provider sends document with header auth and idempotency key', async () => {
  const received: Array<{ url: string; headers: http.IncomingHttpHeaders; body: string }> = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      received.push({ url: req.url ?? '', headers: req.headers, body })
      res.setHeader('content-type', 'application/json')
      if (req.url === '/api/health/ready') return res.end(JSON.stringify({ status: 'ok' }))
      if (req.method === 'GET' && req.url === '/api/sessions/test-session') return res.end(JSON.stringify({ status: 'ready' }))
      if (req.method === 'POST' && req.url === '/api/sessions/test-session/messages/send-document') {
        res.statusCode = 201
        return res.end(JSON.stringify({ messageId: 'msg-1', timestamp: 1700000000 }))
      }
      res.statusCode = 404
      res.end(JSON.stringify({ message: 'not found' }))
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port
  try {
    const provider = new OpenWaProvider({ baseUrl: `http://127.0.0.1:${port}`, apiKey: 'test-key', sessionId: 'test-session', timeoutMs: 3000 })
    const health = await provider.checkHealth()
    assert.equal(health.ok, true)
    const pdf = Buffer.from('%PDF-1.4 test')
    const result = await provider.sendDocument({ to: '+94717141515', file: pdf, filename: 'report.pdf', mimeType: 'application/pdf', caption: 'Daily', idempotencyKey: 'job-1' })
    assert.equal(result.providerMessageId, 'msg-1')
    const send = received.find((r) => r.url.endsWith('/send-document'))
    assert.ok(send)
    assert.equal(send.headers['x-api-key'], 'test-key')
    assert.equal(send.headers['idempotency-key'], 'job-1')
    assert.ok(!send.url.includes('test-key'))
    const parsed = JSON.parse(send.body) as Record<string, string>
    assert.equal(parsed.chatId, '94717141515@c.us')
    assert.equal(parsed.mimetype, 'application/pdf')
    assert.equal(parsed.filename, 'report.pdf')
    assert.equal(parsed.base64, pdf.toString('base64'))
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

test('OpenWA error mapping: 429 retryable, 400 not retryable, unknown outcome', async () => {
  let status = 429
  let code = 'RATE_LIMITED'
  const server = http.createServer((_req, res) => {
    res.statusCode = status
    res.setHeader('content-type', 'application/json')
    res.end(JSON.stringify({ code, message: 'failed', retryAfterSeconds: 2 }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as { port: number }).port
  try {
    const provider = new OpenWaProvider({ baseUrl: `http://127.0.0.1:${port}`, apiKey: 'k', sessionId: 's', timeoutMs: 3000 })
    const input = { to: '+94717141515', file: Buffer.from('x'), filename: 'r.pdf', mimeType: 'application/pdf', idempotencyKey: 'j' }
    await assert.rejects(provider.sendDocument(input), (error: unknown) => error instanceof ProviderError && error.retryable && !error.outcomeUnknown)
    status = 400
    code = 'BAD_REQUEST'
    await assert.rejects(provider.sendDocument(input), (error: unknown) => error instanceof ProviderError && !error.retryable)
    status = 409
    code = 'IDEMPOTENCY_OUTCOME_UNKNOWN'
    await assert.rejects(provider.sendDocument(input), (error: unknown) => error instanceof ProviderError && error.outcomeUnknown)
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})

function fakePool() {
  const deliveries: string[] = []
  const updates: string[] = []
  const pool = {
    query: async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM head_office_settings')) {
        return { rows: [{ value_json: params[0] === 'notify.ownerEmail' ? 'owner@example.com' : '+94717141515' }] }
      }
      if (sql.includes('SELECT COUNT(*)::int AS sales_count')) {
        return { rows: [{ sales_count: 1, subtotal_cents: '100', service_charge_cents: '10', tax_cents: '8', discount_cents: '0', total_cents: '118' }] }
      }
      if (sql.includes('AS payment_method')) return { rows: [{ payment_method: 'Cash', sales: 1, total_cents: '118' }] }
      if (sql.includes('FROM pos_sale_lines')) return { rows: [{ name: 'Kottu', quantity: '1', total_cents: '100' }] }
      if (sql.includes('SELECT name, code FROM branches')) return { rows: [{ name: 'Main', code: 'BR1' }] }
      if (sql.startsWith('INSERT INTO notification_deliveries')) deliveries.push(sql)
      if (sql.includes('UPDATE notification_jobs')) updates.push(sql)
      return { rows: [], rowCount: 1 }
    },
  }
  return { pool, deliveries, updates }
}

const testJob: JobRow = {
  id: 1,
  report_type: 'daily',
  branch_id: 'br1',
  period_start: new Date('2025-12-30T18:30:00Z'),
  period_end: new Date('2025-12-31T18:30:00Z'),
  status: 'processing',
  attempts: 0,
  next_attempt_at: new Date('2026-01-01T00:00:00Z'),
  last_error: null,
}

test('service retries retryable WhatsApp errors without email fallback', async () => {
  const fake = fakePool()
  const whatsapp: MessageProvider = {
    name: 'openwa',
    isConfigured: () => true,
    checkHealth: async () => ({ ok: true, latencyMs: 1 }),
    sendDocument: async () => { throw new ProviderError('OPENWA_HTTP_429', 'rate limited', { retryable: true }) },
  }
  const emailCalls: number[] = []
  const email = {
    name: 'email',
    isConfigured: () => true,
    checkHealth: async () => ({ ok: true, latencyMs: 1 }),
    sendDocument: async () => { emailCalls.push(1); return { providerMessageId: 'e1', status: 'accepted' as const } },
  }
  const config = loadNotificationConfig({ provider: 'openwa', testMode: true, testWhatsAppNumber: '+94717141515', ownerWhatsApp: '+94717141515', ownerEmail: 'owner@example.com', maxAttempts: 3 })
  const service = new NotificationService(fake.pool as never, config, { whatsapp, email: email as never })
  const result = await service.processJob(testJob)
  assert.equal(result.status, 'pending')
  assert.equal(emailCalls.length, 0)
  assert.equal(fake.updates.some((u) => u.includes("status='pending'")), true)
})

test('service falls back to email after non-retryable WhatsApp failure', async () => {
  const fake = fakePool()
  const whatsapp: MessageProvider = {
    name: 'openwa',
    isConfigured: () => true,
    checkHealth: async () => ({ ok: true, latencyMs: 1 }),
    sendDocument: async () => { throw new ProviderError('OPENWA_HTTP_400', 'bad chat id') },
  }
  let emailMessage: { to: string; filename: string; file: Buffer } | null = null
  const email = {
    name: 'email',
    isConfigured: () => true,
    checkHealth: async () => ({ ok: true, latencyMs: 1 }),
    sendDocument: async (input: { to: string; filename: string; file: Buffer }) => {
      emailMessage = input
      return { providerMessageId: 'e1', status: 'accepted' as const }
    },
  }
  const config = loadNotificationConfig({ provider: 'openwa', testMode: true, testWhatsAppNumber: '+94717141515', ownerWhatsApp: '+94717141515', ownerEmail: 'owner@example.com', maxAttempts: 3 })
  const service = new NotificationService(fake.pool as never, config, { whatsapp, email: email as never })
  const result = await service.processJob(testJob)
  assert.equal(result.status, 'done')
  assert.ok(emailMessage)
  assert.equal((emailMessage as { to: string }).to, 'owner@example.com')
  assert.equal((emailMessage as { file: Buffer }).file.subarray(0, 5).toString(), '%PDF-')
  assert.ok(fake.deliveries.some((d) => d.includes('notification_deliveries')))
  assert.ok(fake.updates.some((u) => u.includes("status='done'")))
})
