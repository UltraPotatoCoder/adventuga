// Prints a link that lets someone choose a new password:
//   sudo docker compose exec app node server/reset-link.ts rider@example.com
import { createResetToken } from './auth.ts'
import { readConfig } from './config.ts'
import { connect } from './db.ts'

const email = process.argv[2]
if (!email) {
  console.error('Usage: node server/reset-link.ts <email>')
  process.exit(1)
}
const config = readConfig(process.env)
const db = connect(config.databaseUrl)
const token = await createResetToken(db, email)
await db.end()
if (!token) {
  console.error(`There is no account with the email ${email}`)
  process.exit(1)
}
const base = config.publicUrl ?? new URL('http://localhost:8080')
console.log(`Send this link to ${email}. It works once, for 24 hours:\n${new URL('/reset', base)}#${token}`)
