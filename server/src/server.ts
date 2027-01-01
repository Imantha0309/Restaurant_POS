import Fastify, { type FastifyInstance } from 'fastify'
import { createPool, type DbPool } from './db.js'
import { registerHealthRoutes } from './routes/health.js'
import { registerAdminRoutes } from './routes/admin.js'
import { registerSyncRoutes } from './routes/sync.js'
import { registerAdminStatic } from './static-admin.js'
import { NotificationService } from './notifications/service.js'
import { registerNotificationRoutes } from './notifications/routes.js'

export interface BuildServerOptions {
  pool?: DbPool
  logger?: boolean
}

export function buildServer(options: BuildServerOptions = {}): FastifyInstance {
  const app = Fastify({
    logger: options.logger ?? process.env.NODE_ENV !== 'test',
    bodyLimit: 5 * 1024 * 1024,
  })

  const pool = options.pool ?? createPool()
  const ownsPool = !options.pool

  app.decorate('db', pool)
  app.decorate('notifications', new NotificationService(pool))

  app.addHook('onClose', async () => {
    if (ownsPool) {
      await pool.end()
    }
  })

  registerHealthRoutes(app)
  registerAdminRoutes(app)
  registerSyncRoutes(app)
  registerNotificationRoutes(app)
  registerAdminStatic(app)

  return app
}

declare module 'fastify' {
  interface FastifyInstance {
    db: DbPool
    notifications: NotificationService
  }
}
