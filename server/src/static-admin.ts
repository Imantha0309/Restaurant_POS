import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { FastifyInstance } from 'fastify'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

function findAdminDist(): string | null {
  const candidates = [
    process.env.ADMIN_DIST,
    path.resolve(__dirname, '../../admin/dist'),
    path.resolve(__dirname, '../../../admin/dist'),
    path.resolve(process.cwd(), '../admin/dist'),
    path.resolve(process.cwd(), 'admin/dist'),
  ].filter((value): value is string => Boolean(value))
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'index.html'))) return candidate
  }
  return null
}

export function registerAdminStatic(app: FastifyInstance): void {
  const sendFile = (reply: import('fastify').FastifyReply, dist: string, requested: string) => {
    const normalized = requested.replace(/^\/+/, '')
    const target = path.resolve(dist, normalized)
    if (!target.startsWith(path.resolve(dist))) {
      return reply.code(400).send({ ok: false, error: 'Invalid path' })
    }
    if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
      return reply.code(404).send({ ok: false, error: 'Not found' })
    }
    reply.type(MIME[path.extname(target).toLowerCase()] ?? 'application/octet-stream')
    return reply.send(fs.readFileSync(target))
  }

  const serveApp = (request: import('fastify').FastifyRequest, reply: import('fastify').FastifyReply) => {
    const dist = findAdminDist()
    if (!dist) {
      return reply.code(404).send({
        ok: false,
        error: 'Admin web app is not built. Run npm run admin:build.',
      })
    }
    const url = new URL(request.url, 'http://localhost')
    const relative = url.pathname.replace(/^\/admin\/?/, '')
    if (relative && relative !== 'index.html') {
      const asset = path.resolve(dist, relative)
      if (asset.startsWith(path.resolve(dist)) && fs.existsSync(asset) && fs.statSync(asset).isFile()) {
        return sendFile(reply, dist, relative)
      }
    }
    // SPA routes fall back to index.html.
    reply.type('text/html; charset=utf-8')
    return reply.send(fs.readFileSync(path.join(dist, 'index.html')))
  }

  app.get('/admin', serveApp)
  app.get('/admin/*', serveApp)
  app.get('/', async (_request, reply) => {
    const dist = findAdminDist()
    if (!dist) return reply.redirect('/admin')
    return serveApp(_request, reply)
  })
}
