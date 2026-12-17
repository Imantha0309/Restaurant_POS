import { randomBytes } from 'node:crypto'
import { createPool } from '../src/db.js'
import { hashPassword } from '../src/admin-auth.js'

function usage(): never {
  console.error('Usage: npm run owner:create -- <username> <password> [Full Name]')
  process.exit(2)
}

async function main(): Promise<void> {
  const username = process.argv[2]?.trim()
  const password = process.argv[3]
  const fullName = process.argv.slice(4).join(' ').trim() || username
  if (!username || !password) usage()
  if (username.length < 3) {
    console.error('Username must be at least 3 characters.')
    process.exit(2)
  }
  if (password.length < 8) {
    console.error('Password must be at least 8 characters.')
    process.exit(2)
  }

  const pool = createPool()
  try {
    const existing = await pool.query('SELECT id FROM admin_users WHERE lower(username) = lower($1)', [username])
    if (existing.rows[0]) {
      console.error('An admin user with that username already exists.')
      process.exit(1)
    }
    const id = randomBytes(16).toString('hex')
    const { hash, salt } = hashPassword(password)
    await pool.query(
      `INSERT INTO admin_users (id, username, full_name, password_hash, password_salt, role)
       VALUES ($1, $2, $3, $4, $5, 'owner')`,
      [id, username, fullName, hash, salt],
    )
    console.log(JSON.stringify({ ok: true, user: { id, username, fullName, role: 'owner' } }, null, 2))
  } finally {
    await pool.end()
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Unable to create owner')
  process.exit(1)
})
