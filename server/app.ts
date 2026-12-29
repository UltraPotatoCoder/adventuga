import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import compress from '@fastify/compress'
import cookie from '@fastify/cookie'
import helmet from '@fastify/helmet'
import multipart from '@fastify/multipart'
import rateLimit from '@fastify/rate-limit'
import serveStatic from '@fastify/static'
import Fastify, { type FastifyError } from 'fastify'
import type { AppConfig } from '../shared/types.ts'
import { registerAuth } from './auth.ts'
import type { Config } from './config.ts'
import type { Db } from './db.ts'
import { registerRoutes } from './routes.ts'

const WEB_DIST = fileURLToPath(new URL('../web/dist', import.meta.url))

export async function buildApp(db: Db, config: Config, options: { logger?: boolean } = {}) {
  const app = Fastify({ logger: options.logger ?? false, trustProxy: config.trustProxy })
  const https = config.publicUrl?.protocol === 'https:'
  const mapOrigins = [...new Set([config.mapStyleUrl, config.terrainTilesUrl].map((url) => new URL(url).origin))]

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        connectSrc: ["'self'", ...mapOrigins],
        imgSrc: ["'self'", 'data:', 'blob:', ...mapOrigins],
        styleSrc: ["'self'", "'unsafe-inline'"],
        workerSrc: ["'self'", 'blob:'],
        // Before HTTPS is set up, upgrading requests would break the app on a home network.
        upgradeInsecureRequests: https ? [] : null,
      },
    },
    hsts: https,
  })
  await app.register(compress)
  await app.register(cookie)
  await app.register(multipart)
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute' })

  app.setErrorHandler((error: FastifyError, request, reply) => {
    const status = error.statusCode ?? 500
    if (status >= 500) {
      request.log.error(error)
      return reply.code(500).send({ error: 'Something went wrong on the server' })
    }
    if (status === 429) return reply.code(429).send({ error: 'Too many attempts. Please wait a few minutes.' })
    return reply.code(status).send({ error: error.validation ? 'Some of the details are not valid' : error.message })
  })

  app.get('/api/health', async () => {
    await db.query('SELECT 1')
    return { ok: true }
  })
  app.get('/api/config', async (): Promise<AppConfig> => ({
    mapStyleUrl: config.mapStyleUrl,
    terrainTilesUrl: config.terrainTilesUrl,
    signupsOpen: config.signupsOpen,
  }))

  registerAuth(app, db, config)
  registerRoutes(app, db)

  const hasWeb = existsSync(WEB_DIST)
  if (hasWeb) {
    await app.register(serveStatic, {
      root: WEB_DIST,
      setHeaders(response, path) {
        // Files in assets have a hash in their name, so a new version always has a new address.
        const immutable = path.includes('/assets/')
        response.setHeader('cache-control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache')
      },
    })
  }
  app.setNotFoundHandler((request, reply) => {
    const isPage = request.method === 'GET' && !request.url.startsWith('/api/') && !request.url.startsWith('/assets/')
    if (hasWeb && isPage) return reply.sendFile('index.html')
    return reply.code(404).send({ error: 'Not found' })
  })
  return app
}
