import { createUser, setPin, setupOwner } from './auth-service'
import { sqliteAdapter } from './database-adapter'
import { getPermissionsForUser, getRolesForUser, type ActorContext } from './rbac-service'

/**
 * Dev-demo accounts. Only ever seeded into the separate demo database
 * (`--demo`, unpackaged) or by the explicit demo:accounts script - never into
 * a production install.
 */
export const DEMO_PASSWORD = 'DemoPass123!'

export const DEMO_ACCOUNTS = [
  { username: 'owner', fullName: 'Demo Owner', roles: ['owner'], pin: '1000' },
  { username: 'manager', fullName: 'Demo Branch Manager', roles: ['branch_manager'], pin: '2000' },
  { username: 'cashier', fullName: 'Demo Cashier', roles: ['cashier'], pin: '3000' },
  { username: 'waiter', fullName: 'Demo Waiter', roles: ['waiter'], pin: '4000' },
  { username: 'kitchen', fullName: 'Demo Kitchen Staff', roles: ['kitchen_staff'], pin: '5000' },
]

export interface DemoAccountResult {
  username: string
  pin: string
  created: boolean
}

function ownerActor(): ActorContext {
  const row = sqliteAdapter.queryOne<{ id: number }>(
    `SELECT u.id FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN roles r ON r.id = ur.role_id
      WHERE r.key = 'owner'
      ORDER BY u.id
      LIMIT 1`,
  )
  if (!row) throw new Error('No owner account exists, so demo accounts cannot be created.')
  return {
    userId: row.id,
    roles: getRolesForUser(row.id),
    permissions: getPermissionsForUser(row.id),
  }
}

/** Idempotent: creates missing demo accounts and sets a PIN where there is none. */
export function seedDemoAccounts(options: { force?: boolean } = {}): DemoAccountResult[] {
  if (!options.force) {
    const hasRecords =
      sqliteAdapter.queryOne<{ count: number }>('SELECT COUNT(*) AS count FROM customers')!.count > 0 ||
      sqliteAdapter.queryOne<{ count: number }>('SELECT COUNT(*) AS count FROM table_orders')!.count > 0 ||
      sqliteAdapter.queryOne<{ count: number }>('SELECT COUNT(*) AS count FROM pos_sales')!.count > 0
    if (hasRecords) {
      throw new Error(
        'Refusing to add demo accounts to a database with real records. Pass --force to override.',
      )
    }
  }
  const userCount = sqliteAdapter.queryOne<{ count: number }>(
    'SELECT COUNT(*) AS count FROM users',
  )!.count
  if (userCount === 0) {
    setupOwner({ username: 'owner', fullName: 'Demo Owner', password: DEMO_PASSWORD })
  }
  const actor = ownerActor()

  return DEMO_ACCOUNTS.map((account) => {
    let user = sqliteAdapter.queryOne<{ id: number; username: string; pin_hash: string | null }>(
      'SELECT id, username, pin_hash FROM users WHERE username = ?',
      [account.username],
    )
    // A real owner may already exist under another username. User rules forbid
    // creating a second owner, so add the PIN to that owner instead.
    if (!user && account.roles.includes('owner')) {
      user = sqliteAdapter.queryOne<{ id: number; username: string; pin_hash: string | null }>(
        `SELECT u.id, u.username, u.pin_hash FROM users u
           JOIN user_roles ur ON ur.user_id = u.id
           JOIN roles r ON r.id = ur.role_id
          WHERE r.key = 'owner'
          ORDER BY u.id
          LIMIT 1`,
      )
    }
    const created = !user
    if (!user) {
      const newUser = createUser(
        {
          username: account.username,
          fullName: account.fullName,
          password: DEMO_PASSWORD,
          roleKeys: account.roles,
        },
        actor,
      )
      user = { id: newUser.id, username: newUser.username, pin_hash: null }
    }
    if (!user.pin_hash) {
      setPin(user.id, account.pin, actor)
      // Demo accounts skip the first-login PIN change.
      sqliteAdapter.execute(
        "UPDATE users SET must_change_pin = 0, updated_at = datetime('now') WHERE id = ?",
        [user.id],
      )
    }
    return { username: user.username, pin: account.pin, created }
  })
}
