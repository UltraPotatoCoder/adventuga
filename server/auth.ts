import { createHash, randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from 'node:crypto'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import type { User } from '../shared/types.ts'
import type { Config } from './config.ts'
import { transaction, type Db } from './db.ts'

declare module 'fastify' {
  interface FastifyRequest {
    user: User | null
  }
}

const COOKIE = 'adventuga_session'
const SESSION_DAYS = 60
const SCRYPT: ScryptOptions = { N: 2 ** 16, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }

function derive(password: string, salt: Buffer, options: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password.normalize('NFKC'), salt, 32, options, (error, key) => (error ? reject(error) : resolve(key))),
  )
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  const key = await derive(password, salt, SCRYPT)
  return `scrypt$${SCRYPT.N}$${salt.toString('base64')}$${key.toString('base64')}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, n, salt, key] = stored.split('$')
  const actual = await derive(password, Buffer.from(salt!, 'base64'), { ...SCRYPT, N: Number(n) })
  return timingSafeEqual(actual, Buffer.from(key!, 'base64'))
}

// Checked when an email is unknown, so that a login takes equally long either way.
const decoyHash = hashPassword(randomBytes(16).toString('hex'))

const hashToken = (token: string) => createHash('sha256').update(token).digest()

const USER_COLUMNS = 'u.id, u.email, u.name, u.units'

export async function createResetToken(db: Db, email: string): Promise<string | null> {
  const token = randomBytes(32).toString('base64url')
  const { rowCount } = await db.query(
    `INSERT INTO password_resets (token_hash, user_id, expires_at)
     SELECT $1, id, now() + interval '24 hours' FROM users WHERE email = $2`,
    [hashToken(token), email.trim().toLowerCase()],
  )
  return rowCount ? token : null
}

export async function requireUser(request: FastifyRequest, reply: FastifyReply) {
  if (!request.user) return reply.code(401).send({ error: 'Please log in' })
}

export function registerAuth(app: FastifyInstance, db: Db, config: Config) {
  const cookieOptions = {
    path: '/',
    httpOnly: true,
    sameSite: 'lax' as const,
    // Browsers drop secure cookies on plain http, which is how the app is first tried at home.
    secure: config.publicUrl?.protocol === 'https:',
  }

  app.decorateRequest('user', null)
  app.addHook('onRequest', async (request) => {
    const token = request.cookies[COOKIE]
    if (!token) return
    const { rows } = await db.query<User>(
      `SELECT ${USER_COLUMNS} FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [hashToken(token)],
    )
    request.user = rows[0] ?? null
  })

  async function startSession(reply: FastifyReply, userId: string) {
    const token = randomBytes(32).toString('base64url')
    await db.query('DELETE FROM sessions WHERE expires_at < now()')
    await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + $3 * interval '1 day')`, [
      hashToken(token),
      userId,
      SESSION_DAYS,
    ])
    reply.setCookie(COOKIE, token, { ...cookieOptions, maxAge: SESSION_DAYS * 86400 })
  }

  const strict = { rateLimit: { max: 10, timeWindow: '5 minutes' } }
  const email = { type: 'string', maxLength: 254, pattern: '^\\s*[^\\s@]+@[^\\s@]+\\.[^\\s@]+\\s*$' }
  const name = { type: 'string', maxLength: 80, pattern: '\\S' }
  const newPassword = { type: 'string', minLength: 10, maxLength: 200 }

  app.post<{ Body: { email: string; password: string; name: string } }>(
    '/api/auth/register',
    {
      config: strict,
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password', 'name'],
          properties: { email, name, password: newPassword },
        },
      },
    },
    async (request, reply) => {
      if (!config.signupsOpen) return reply.code(403).send({ error: 'New accounts are switched off on this server' })
      const { rows } = await db.query<User>(
        `INSERT INTO users AS u (email, name, password_hash) VALUES ($1, $2, $3)
         ON CONFLICT (email) DO NOTHING RETURNING ${USER_COLUMNS}`,
        [request.body.email.trim().toLowerCase(), request.body.name.trim(), await hashPassword(request.body.password)],
      )
      const user = rows[0]
      if (!user) return reply.code(409).send({ error: 'There is already an account with this email' })
      await startSession(reply, user.id)
      return reply.code(201).send(user)
    },
  )

  app.post<{ Body: { email: string; password: string } }>(
    '/api/auth/login',
    {
      config: strict,
      schema: {
        body: {
          type: 'object',
          required: ['email', 'password'],
          properties: { email: { type: 'string', maxLength: 254 }, password: { type: 'string', maxLength: 200 } },
        },
      },
    },
    async (request, reply) => {
      const { rows } = await db.query<User & { password_hash: string }>(
        `SELECT ${USER_COLUMNS}, u.password_hash FROM users u WHERE u.email = $1`,
        [request.body.email.trim().toLowerCase()],
      )
      const row = rows[0]
      const valid = await verifyPassword(request.body.password, row?.password_hash ?? (await decoyHash))
      if (!row || !valid) return reply.code(401).send({ error: 'Wrong email or password' })
      await startSession(reply, row.id)
      const { password_hash: _, ...user } = row
      return user
    },
  )

  app.post<{ Body: { token: string; password: string } }>(
    '/api/auth/reset',
    {
      config: strict,
      schema: {
        body: {
          type: 'object',
          required: ['token', 'password'],
          properties: { token: { type: 'string', maxLength: 100 }, password: newPassword },
        },
      },
    },
    async (request, reply) => {
      const passwordHash = await hashPassword(request.body.password)
      const user = await transaction(db, async (client) => {
        const used = await client.query<{ user_id: string }>(
          'DELETE FROM password_resets WHERE token_hash = $1 AND expires_at > now() RETURNING user_id',
          [hashToken(request.body.token)],
        )
        const userId = used.rows[0]?.user_id
        if (!userId) return null
        // Whoever knew the old password is logged out, and other open links stop working.
        await client.query('DELETE FROM sessions WHERE user_id = $1', [userId])
        await client.query('DELETE FROM password_resets WHERE user_id = $1', [userId])
        const { rows } = await client.query<User>(
          `UPDATE users u SET password_hash = $2 WHERE id = $1 RETURNING ${USER_COLUMNS}`,
          [userId, passwordHash],
        )
        return rows[0] ?? null
      })
      if (!user) return reply.code(400).send({ error: 'This link has expired or was already used' })
      await startSession(reply, user.id)
      return user
    },
  )

  app.post('/api/auth/logout', async (request, reply) => {
    const token = request.cookies[COOKIE]
    if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)])
    reply.clearCookie(COOKIE, cookieOptions)
    return reply.code(204).send()
  })

  app.get('/api/me', async (request) => ({ user: request.user }))

  app.patch<{ Body: { units: string } }>(
    '/api/me',
    {
      preHandler: requireUser,
      schema: {
        body: { type: 'object', required: ['units'], properties: { units: { type: 'string', enum: ['km', 'mi'] } } },
      },
    },
    async (request) => {
      const { rows } = await db.query<User>(`UPDATE users u SET units = $2 WHERE id = $1 RETURNING ${USER_COLUMNS}`, [
        request.user!.id,
        request.body.units,
      ])
      return { user: rows[0] }
    },
  )
}
