import { createHash, randomBytes } from 'node:crypto'
import { createPool } from '../src/db.js'
import { ensureAuthTables } from '../src/auth.js'

function usage(): never {
  console.error('Usage: npm run branch:create -- <BRANCH_CODE> <BRANCH_NAME>')
  process.exit(2)
}

async function main(): Promise<void> {
  const code = process.argv[2]?.trim()
  const name = process.argv.slice(3).join(' ').trim() || code
  if (!code) usage()

  const pool = createPool()
  try {
    const client = await pool.connect()
    try {
      await ensureAuthTables(client)
    } finally {
      client.release()
    }

    const branchId = randomBytes(8).toString('hex')
    const connectCode = randomBytes(18).toString('base64url')
    const codeHash = createHash('sha256').update(connectCode, 'utf8').digest('hex')
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()

    await pool.query(
      `INSERT INTO branches (id, code, name) VALUES ($1, $2, $3)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name`,
      [branchId, code, name],
    )
    const branch = await pool.query<{ id: string }>('SELECT id FROM branches WHERE code = $1', [code])
    const actualBranchId = branch.rows[0]?.id ?? branchId

    await pool.query(
      `INSERT INTO branch_codes (code_hash, branch_id, expires_at) VALUES ($1, $2, $3)`,
      [codeHash, actualBranchId, expiresAt],
    )

    // Print the one-time code once. Only the hash is stored.
    console.log(JSON.stringify({
      ok: true,
      branch: { id: actualBranchId, code, name },
      connectCode,
      expiresAt,
      note: 'One-time code. Store it safely; it cannot be recovered after this output.',
    }, null, 2))
  } finally {
    await pool.end()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
