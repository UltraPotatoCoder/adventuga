import { buildApp } from './app.ts'
import { readConfig } from './config.ts'
import { connect, migrate } from './db.ts'

const config = readConfig(process.env)
const db = connect(config.databaseUrl)
await migrate(db)
const app = await buildApp(db, config, { logger: true })

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close()
    await db.end()
    process.exit(0)
  })
}

await app.listen({ port: config.port, host: '0.0.0.0' })
