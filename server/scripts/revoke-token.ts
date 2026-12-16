import { createHash } from 'node:crypto'
import { createPool } from '../src/db.js'
import { ensureAuthTables } from '../src/auth.js'

async function main(): Promise<void> {
  const token = process.argv[2]?.trim()
  if (!token) {
    console.error('Usage: npm run branch:revoke-token -- <TOKEN>')
    process.exit(2)
  }

  const pool = createPool()
  try {
    const client = await pool.connect()
    try {
      await ensureAuthTables(client)
    } finally {
      client.release()
    }
    const tokenHash = createHash('sha256').update(token, 'utf8').digest('hex')
    const result = await pool.query(
      `UPDATE branch_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL`,
      [tokenHash],
    )
    console.log(JSON.stringify({ ok: true, revoked: result.rowCount ?? 0 }))
  } finally {
    await pool.end()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
