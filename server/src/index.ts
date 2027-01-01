import { buildServer } from './server.js'

const port = Number(process.env.PORT ?? 3000)
const host = process.env.HOST ?? '0.0.0.0'

async function main(): Promise<void> {
  const app = buildServer()
  try {
    await app.listen({ port, host })
    if (process.env.NOTIFY_WORKER_ENABLED !== 'false') {
      app.notifications.start()
    }
    app.addHook('onClose', async () => {
      app.notifications.stop()
    })
  } catch (error) {
    app.log.error(error)
    process.exit(1)
  }
}

void main()
