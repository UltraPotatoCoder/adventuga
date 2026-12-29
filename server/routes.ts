import type { FastifyInstance } from 'fastify'
import type { PoolClient } from 'pg'
import { buildPreview, computeStats } from '../shared/geo.ts'
import type { ImportResult, RouteDetail, RouteSummary } from '../shared/types.ts'
import { requireUser } from './auth.ts'
import { transaction, type Db } from './db.ts'
import { buildGpx, GpxError, parseGpx, type ParsedTrack } from './gpx.ts'

export const MAX_FILE_BYTES = 25 * 1024 * 1024
const MAX_FILES = 20
const MAX_ROUTES_PER_USER = 2000
/** Anyone can sign up, so one account must not be able to fill the disk. */
const MAX_POINTS_PER_USER = 5_000_000

const SUMMARY = `id, name, description, distance_m AS "distanceM", ascent_m AS "ascentM", descent_m AS "descentM",
  min_ele_m AS "minEleM", max_ele_m AS "maxEleM", point_count AS "pointCount", bbox, preview,
  jsonb_array_length(waypoints) AS "waypointCount", source_filename AS "sourceFilename", created_at AS "createdAt"`

async function insertRoute(client: PoolClient, userId: string, filename: string, track: ParsedTrack) {
  const stats = computeStats(track.segments)
  const { rows } = await client.query<RouteSummary>(
    `INSERT INTO routes (user_id, name, description, segments, preview, waypoints, distance_m, ascent_m, descent_m,
       min_ele_m, max_ele_m, point_count, bbox, source_filename, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, clock_timestamp()) RETURNING ${SUMMARY}`,
    [
      userId,
      track.name,
      track.description,
      JSON.stringify(track.segments),
      JSON.stringify(buildPreview(track.segments)),
      JSON.stringify(track.waypoints),
      stats.distanceM,
      stats.ascentM,
      stats.descentM,
      stats.minEleM,
      stats.maxEleM,
      stats.pointCount,
      JSON.stringify(stats.bbox),
      filename,
    ],
  )
  return rows[0]!
}

export function registerRoutes(app: FastifyInstance, db: Db) {
  app.register(async (scope) => {
    scope.addHook('preHandler', requireUser)

    const params = {
      type: 'object',
      properties: { id: { type: 'string', format: 'uuid' } },
    }
    const notFound = { error: 'This route does not exist' }

    scope.get('/api/routes', async (request) => {
      const { rows } = await db.query<RouteSummary>(
        `SELECT ${SUMMARY} FROM routes WHERE user_id = $1 ORDER BY created_at, id`,
        [request.user!.id],
      )
      return rows
    })

    scope.post(
      '/api/routes/import',
      { config: { rateLimit: { max: 60, timeWindow: '10 minutes' } } },
      async (request, reply) => {
        const result: ImportResult = { imported: [], failed: [] }
        const userId = request.user!.id
        for await (const part of request.files({ limits: { files: MAX_FILES, fileSize: MAX_FILE_BYTES }, throwFileSizeLimit: false })) {
          const filename = part.filename.replaceAll('\0', '').slice(0, 255)
          const data = await part.toBuffer()
          try {
            if (part.file.truncated) throw new GpxError(`This file is larger than ${MAX_FILE_BYTES / 1024 / 1024} MB`)
            const tracks = parseGpx(data.toString('utf8'), filename)
            const saved = await transaction(db, async (client) => {
              // Locking the user makes simultaneous imports count each other's routes.
              await client.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId])
              const { rows } = await client.query<{ routes: number; points: number }>(
                'SELECT count(*)::int AS routes, coalesce(sum(point_count), 0)::int AS points FROM routes WHERE user_id = $1',
                [userId],
              )
              if (rows[0]!.routes + tracks.length > MAX_ROUTES_PER_USER) {
                throw new GpxError(`An account can hold ${MAX_ROUTES_PER_USER} routes`)
              }
              const newPoints = tracks.reduce((sum, t) => sum + t.segments.reduce((n, s) => n + s.length, 0), 0)
              if (rows[0]!.points + newPoints > MAX_POINTS_PER_USER) {
                throw new GpxError(`An account can hold ${MAX_POINTS_PER_USER.toLocaleString('en')} track points`)
              }
              const summaries: RouteSummary[] = []
              for (const track of tracks) summaries.push(await insertRoute(client, userId, filename, track))
              return summaries
            })
            result.imported.push(...saved)
          } catch (error) {
            if (!(error instanceof GpxError)) throw error
            result.failed.push({ filename, reason: error.message })
          }
        }
        return reply.code(result.imported.length > 0 ? 201 : 422).send(result)
      },
    )

    scope.get<{ Params: { id: string } }>('/api/routes/:id', { schema: { params } }, async (request, reply) => {
      const { rows } = await db.query<RouteDetail>(
        `SELECT ${SUMMARY}, segments, waypoints FROM routes WHERE id = $1 AND user_id = $2`,
        [request.params.id, request.user!.id],
      )
      return rows[0] ?? reply.code(404).send(notFound)
    })

    scope.patch<{ Params: { id: string }; Body: { name?: string; description?: string } }>(
      '/api/routes/:id',
      {
        schema: {
          params,
          body: {
            type: 'object',
            properties: {
              name: { type: 'string', maxLength: 200, pattern: '\\S' },
              description: { type: 'string', maxLength: 5000 },
            },
          },
        },
      },
      async (request, reply) => {
        const { rows } = await db.query<RouteSummary>(
          `UPDATE routes SET name = coalesce($3, name), description = coalesce($4, description), updated_at = now()
           WHERE id = $1 AND user_id = $2 RETURNING ${SUMMARY}`,
          [request.params.id, request.user!.id, request.body.name?.trim() ?? null, request.body.description ?? null],
        )
        return rows[0] ?? reply.code(404).send(notFound)
      },
    )

    scope.delete<{ Params: { id: string } }>('/api/routes/:id', { schema: { params } }, async (request, reply) => {
      const { rowCount } = await db.query('DELETE FROM routes WHERE id = $1 AND user_id = $2', [
        request.params.id,
        request.user!.id,
      ])
      return rowCount ? reply.code(204).send() : reply.code(404).send(notFound)
    })

    scope.get<{ Params: { id: string } }>('/api/routes/:id/gpx', { schema: { params } }, async (request, reply) => {
      const { rows } = await db.query<ParsedTrack>(
        'SELECT name, description, segments, waypoints FROM routes WHERE id = $1 AND user_id = $2',
        [request.params.id, request.user!.id],
      )
      const route = rows[0]
      if (!route) return reply.code(404).send(notFound)
      const ascii = route.name.replace(/[^A-Za-z0-9 ._()-]+/g, '_').trim() || 'route'
      const utf8 = encodeURIComponent(route.name.toWellFormed().replace(/[\\/:*?"<>|]/g, '_')).replace(
        /['()*]/g,
        (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
      )
      return reply
        .type('application/gpx+xml; charset=utf-8')
        .header('content-disposition', `attachment; filename="${ascii}.gpx"; filename*=UTF-8''${utf8}.gpx`)
        .send(buildGpx([route]))
    })
  })
}
