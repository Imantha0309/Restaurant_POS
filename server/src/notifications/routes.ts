import type { FastifyInstance } from 'fastify'
import { requireAdmin } from '../admin-auth.js'
import { normalizePhone, maskPhone, maskEmail } from './config.js'
import type { NotificationService } from './service.js'

function bodyObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  return value as Record<string, unknown>
}

export function registerNotificationRoutes(app: FastifyInstance): void {
  app.register(async (protectedApp) => {
    protectedApp.addHook('preHandler', async (request, reply) => {
      const admin = await requireAdmin(app.db, request)
      if (!admin) {
        return reply.code(401).send({ ok: false, error: 'Unauthorized' })
      }
      request.admin = admin
    })

    const service = (): NotificationService => app.notifications

    protectedApp.get('/v1/admin/notifications/health', async (_request, reply) => {
      try {
        const health = await service().checkHealth(false)
        const latest = await app.db.query(
          `SELECT provider, status, session_state, latency_ms, error_message, checked_at
             FROM notification_health ORDER BY checked_at DESC LIMIT 10`,
        )
        return reply.send({ ok: true, health, latest: latest.rows })
      } catch (error) {
        return reply.code(500).send({ ok: false, error: error instanceof Error ? error.message : 'Health check failed' })
      }
    })

    protectedApp.post('/v1/admin/notifications/health/check', async (_request, reply) => {
      const health = await service().checkHealth(true)
      return reply.send({ ok: true, health })
    })

    protectedApp.get('/v1/admin/notifications/settings', async (_request, reply) => {
      const ownerWhatsApp = await service().ownerWhatsApp()
      const ownerEmail = await service().ownerEmail()
      return reply.send({
        ok: true,
        settings: {
          provider: service().config.provider,
          testMode: service().config.testMode,
          testWhatsAppNumber: maskPhone(service().config.testWhatsAppNumber),
          ownerWhatsApp: maskPhone(ownerWhatsApp),
          ownerEmail: ownerEmail ? maskEmail(ownerEmail) : '',
        },
      })
    })

    protectedApp.put('/v1/admin/notifications/settings', async (request, reply) => {
      try {
        const body = bodyObject(request.body)
        const currentWhatsApp = await service().ownerWhatsApp()
        const nextWhatsApp = body.ownerWhatsApp === undefined ? currentWhatsApp : normalizePhone(String(body.ownerWhatsApp))
        // Test guard runs before saving, so a production number cannot be configured in test mode.
        service().validateRecipient(nextWhatsApp)
        const ownerEmail = body.ownerEmail === undefined ? await service().ownerEmail() : String(body.ownerEmail).trim()
        if (ownerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ownerEmail)) {
          return reply.code(400).send({ ok: false, error: 'Owner email address is not valid.' })
        }
        await app.db.query(
          `INSERT INTO head_office_settings (key, value_json, updated_at) VALUES ('notify.ownerWhatsApp', to_jsonb($1::text), now())
           ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = now()`,
          [nextWhatsApp],
        )
        await app.db.query(
          `INSERT INTO head_office_settings (key, value_json, updated_at) VALUES ('notify.ownerEmail', to_jsonb($1::text), now())
           ON CONFLICT (key) DO UPDATE SET value_json = EXCLUDED.value_json, updated_at = now()`,
          [ownerEmail],
        )
        await app.db.query(
          `INSERT INTO admin_audit_logs (actor_user_id, actor_username, action, entity, after_json)
           VALUES ($1,$2,'notifications.settings_updated','head_office_settings',$3::jsonb)`,
          [request.admin?.userId ?? null, request.admin?.username ?? null, JSON.stringify({ ownerWhatsApp: maskPhone(nextWhatsApp), ownerEmail: ownerEmail ? maskEmail(ownerEmail) : '' })],
        )
        return reply.send({
          ok: true,
          settings: { ownerWhatsApp: maskPhone(nextWhatsApp), ownerEmail: ownerEmail ? maskEmail(ownerEmail) : '' },
        })
      } catch (error) {
        return reply.code(400).send({ ok: false, error: error instanceof Error ? error.message : 'Unable to save settings' })
      }
    })

    protectedApp.post('/v1/admin/notifications/test-send', async (request, reply) => {
      try {
        const body = bodyObject(request.body)
        const branchId = typeof body.branchId === 'string' ? body.branchId.trim() : ''
        const job = await service().createTestJob(branchId)
        const result = await service().processJob(job)
        return reply.send({ ok: result.status !== 'failed', jobId: job.id, result })
      } catch (error) {
        return reply.code(500).send({ ok: false, error: error instanceof Error ? error.message : 'Test send failed' })
      }
    })

    protectedApp.get('/v1/admin/notifications/deliveries', async (request, reply) => {
      const query = request.query as { jobId?: string }
      const jobId = Number(query.jobId)
      const result = await app.db.query(
        `SELECT id, job_id, channel, provider, recipient_masked, provider_message_id, status,
                error_code, error_message, attempt, created_at
           FROM notification_deliveries
          WHERE ($1::bigint IS NULL OR job_id = $1::bigint)
          ORDER BY created_at DESC LIMIT 100`,
        [Number.isFinite(jobId) && jobId > 0 ? jobId : null],
      )
      return reply.send({ ok: true, deliveries: result.rows })
    })

    protectedApp.get('/v1/admin/notifications/jobs', async (_request, reply) => {
      const result = await app.db.query(
        `SELECT id, report_type, branch_id, period_start, period_end, status, attempts,
                next_attempt_at, last_error, created_at, updated_at
           FROM notification_jobs ORDER BY created_at DESC LIMIT 100`,
      )
      return reply.send({ ok: true, jobs: result.rows })
    })
  })
}
