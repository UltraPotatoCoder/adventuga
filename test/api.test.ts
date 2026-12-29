import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import pg from 'pg'
import { buildApp } from '../server/app.ts'
import { readConfig } from '../server/config.ts'
import { createResetToken } from '../server/auth.ts'
import { connect, migrate, type Db } from '../server/db.ts'

// Needs a PostgreSQL server. Each run creates its own database there and removes it afterwards.
const adminUrl = process.env.TEST_DATABASE_URL
const skip = adminUrl ? false : 'TEST_DATABASE_URL is not set'
const name = `adventuga_test_${process.pid}`

let db: Db
let app: Awaited<ReturnType<typeof buildApp>>

async function admin(sql: string) {
  const client = new pg.Client(adminUrl)
  await client.connect()
  await client.query(sql)
  await client.end()
}

before(async () => {
  if (skip) return
  await admin(`CREATE DATABASE ${name}`)
  const url = new URL(adminUrl!)
  url.pathname = `/${name}`
  db = connect(url.href)
  await migrate(db)
  await migrate(db)
  app = await buildApp(db, readConfig({ DATABASE_URL: url.href }))
})
after(async () => {
  if (skip) return
  await app.close()
  await db.end()
  await admin(`DROP DATABASE ${name}`)
})

async function register(email: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email, name: 'Rider', password: 'correct horse' },
  })
  assert.equal(response.statusCode, 201, response.body)
  const cookie = response.cookies[0]!
  assert.equal(cookie.httpOnly, true)
  return { [cookie.name]: cookie.value }
}

function upload(files: Record<string, string>) {
  const boundary = 'XXBOUNDARYXX'
  const body = Object.entries(files)
    .map(([file, content]) => `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${file}"\r\nContent-Type: application/gpx+xml\r\n\r\n${content}\r\n`)
    .join('')
  return { payload: `${body}--${boundary}--\r\n`, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } }
}

const GPX = `<gpx><trk><name>Été "1"</name><trkseg><trkpt lat="1" lon="1"><ele>5</ele></trkpt><trkpt lat="1.1" lon="1"/></trkseg></trk></gpx>`

test('accounts', { skip }, async () => {
  const cookies = await register('A@Example.com ')
  const me = await app.inject({ url: '/api/me', cookies })
  assert.equal(me.json().user.email, 'a@example.com')

  const login = (password: string) =>
    app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'a@example.com', password } })
  assert.equal((await login('wrong')).statusCode, 401)
  assert.equal((await login('correct horse')).statusCode, 200)
  const again = await app.inject({
    method: 'POST',
    url: '/api/auth/register',
    payload: { email: 'a@example.com', name: 'x', password: 'correct horse' },
  })
  assert.equal(again.statusCode, 409)

  await app.inject({ method: 'POST', url: '/api/auth/logout', cookies })
  assert.equal((await app.inject({ url: '/api/me', cookies })).json().user, null)
})

test('routes can be imported, edited, exported and deleted, only by their owner', { skip }, async () => {
  const cookies = await register('owner@example.com')
  const stranger = await register('stranger@example.com')
  assert.equal((await app.inject({ url: '/api/routes' })).statusCode, 401)

  const imported = await app.inject({ method: 'POST', url: '/api/routes/import', cookies, ...upload({ 'a.gpx': GPX, 'b.gpx': 'nope' }) })
  assert.equal(imported.statusCode, 201, imported.body)
  assert.equal(imported.json().imported.length, 1)
  assert.equal(imported.json().failed[0].filename, 'b.gpx')
  const url = `/api/routes/${imported.json().imported[0].id}`

  assert.equal((await app.inject({ url, cookies })).json().segments[0].length, 2)
  for (const request of [{ url }, { url: `${url}/gpx` }, { url, method: 'DELETE' }, { url, method: 'PATCH', payload: { name: 'x' } }] as const) {
    assert.equal((await app.inject({ ...request, cookies: stranger })).statusCode, 404)
  }

  const renamed = await app.inject({ url, method: 'PATCH', cookies, payload: { name: 'Été "2"' } })
  assert.equal(renamed.json().name, 'Été "2"')
  const file = await app.inject({ url: `${url}/gpx`, cookies })
  assert.match(file.body, /<name>Été "2"<\/name>/)
  assert.match(String(file.headers['content-disposition']), /filename\*=UTF-8''%C3%89t%C3%A9%20_2_\.gpx/)

  assert.equal((await app.inject({ url, method: 'DELETE', cookies })).statusCode, 204)
  assert.deepEqual((await app.inject({ url: '/api/routes', cookies })).json(), [])
})

test('a reset link works once and logs every device out', { skip }, async () => {
  const cookies = await register('forgot@example.com')
  assert.equal(await createResetToken(db, 'nobody@example.com'), null)
  const token = (await createResetToken(db, ' Forgot@example.com'))!
  const reset = (value: string) =>
    app.inject({ method: 'POST', url: '/api/auth/reset', payload: { token: value, password: 'another password' } })

  assert.equal((await reset('wrong')).statusCode, 400)
  assert.equal((await reset(token)).statusCode, 200)
  assert.equal((await reset(token)).statusCode, 400)
  assert.equal((await app.inject({ url: '/api/me', cookies })).json().user, null)
  const login = (password: string) =>
    app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'forgot@example.com', password } })
  assert.equal((await login('correct horse')).statusCode, 401)
  assert.equal((await login('another password')).statusCode, 200)

  const expired = (await createResetToken(db, 'forgot@example.com'))!
  await db.query("UPDATE password_resets SET expires_at = now() - interval '1 second'")
  assert.equal((await reset(expired)).statusCode, 400)
})

test('repeated logins are slowed down', { skip }, async () => {
  let last = 0
  for (let i = 0; i < 12; i++) {
    last = (await app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'q@q.qq', password: 'x' } })).statusCode
  }
  assert.equal(last, 429)
})
