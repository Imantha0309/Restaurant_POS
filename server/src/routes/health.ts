import type { FastifyInstance } from 'fastify'

export function registerHealthRoutes(app: FastifyInstance): void {
  app.get('/health', async (_request, reply) => {
    try {
      await app.db.query('SELECT 1 AS ok')
      return reply.code(200).send({ ok: true })
    } catch (error) {
      app.log.error({ err: error }, 'health check failed')
      return reply.code(503).send({ ok: false })
    }
  })
}
