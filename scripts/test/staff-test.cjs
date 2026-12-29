const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const auth = require('../../dist-electron/services/auth-service.js')
const staff = require('../../dist-electron/services/staff-service.js')

const results = []

async function test(name, work) {
  try {
    await work()
    results.push({ name, ok: true })
  } catch (error) {
    results.push({
      name,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

function expectCode(work, code) {
  let thrown = null
  try {
    work()
  } catch (error) {
    thrown = error
  }
  assert.ok(thrown, `Expected an error with code ${code}`)
  assert.equal(thrown.code, code)
}

function auditCount(action) {
  return sqliteAdapter.queryOne(
    'SELECT COUNT(*) AS count FROM audit_logs WHERE action = ?',
    [action],
  ).count
}

function positionInput(overrides = {}) {
  return { name: 'Waiter', description: 'Serves guests', sortOrder: 1, ...overrides }
}

function staffInput(overrides = {}) {
  return {
    name: 'Alice Perera',
    email: 'alice@example.com',
    phone: '0771234567',
    positionId: null,
    branch: 'Main Branch',
    active: true,
    ...overrides,
  }
}

function availabilityInput(overrides = {}) {
  return { staffId: 1, dayOfWeek: 0, startTime: '09:00', endTime: '17:00', ...overrides }
}

async function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_staff_tests', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const db = dbModule.openDatabase(path.join(root, 'staff.db'))
  dbModule.runMigrations(db)
  dbModule.runSeeds(db, { includeDemo: true })

  auth.setupOwner({
    username: 'staff_owner',
    fullName: 'Staff Owner',
    password: 'StaffOwnerPass123!',
  })
  const actor = auth.validateSession(auth.login('staff_owner', 'StaffOwnerPass123!').token)

  await test('1. Seed grants staff permissions, enables the feature and starts empty', () => {
    const flag = sqliteAdapter.queryOne("SELECT enabled FROM feature_definitions WHERE key = 'staff'")
    assert.equal(flag?.enabled, 1)
    const grants = sqliteAdapter.query(
      `SELECT p.key
         FROM role_permissions rp
         JOIN roles r ON r.id = rp.role_id
         JOIN permissions p ON p.id = rp.permission_id
        WHERE r.key = 'owner' AND p.key IN ('staff.view', 'staff.manage')
        ORDER BY p.key`,
    )
    assert.deepEqual(grants.map((g) => g.key), ['staff.manage', 'staff.view'])
    assert.deepEqual(staff.listPositions(actor), [])
    assert.deepEqual(staff.listStaff(actor), [])
    assert.deepEqual(staff.listAvailability(actor), [])
  })

  await test('2. Creating a position persists a uid and an audit entry; duplicate names are rejected', () => {
    const before = auditCount('position.created')
    const created = staff.createPosition(positionInput(), actor)
    assert.equal(created.name, 'Waiter')
    assert.equal(created.description, 'Serves guests')
    assert.equal(created.sortOrder, 1)
    assert.ok(created.uid)
    const stored = sqliteAdapter.queryOne('SELECT * FROM positions WHERE id = ?', [created.id])
    assert.equal(stored.name, 'Waiter')
    assert.ok(stored.uid)
    assert.equal(auditCount('position.created'), before + 1)
    expectCode(() => staff.createPosition(positionInput({ name: 'waiter' }), actor), 'VALIDATION_ERROR')
    expectCode(() => staff.createPosition(positionInput({ name: '   ' }), actor), 'VALIDATION_ERROR')
    expectCode(() => staff.createPosition(positionInput({ name: 'Runner', sortOrder: -1 }), actor), 'VALIDATION_ERROR')
  })

  await test('3. Creating staff validates input, persisting uids and audit entries', () => {
    const position = staff.listPositions(actor)[0]
    const before = auditCount('staff.created')
    const created = staff.createStaff(staffInput({ positionId: position.id }), actor)
    assert.equal(created.name, 'Alice Perera')
    assert.equal(created.email, 'alice@example.com')
    assert.equal(created.phone, '0771234567')
    assert.equal(created.positionId, position.id)
    assert.equal(created.branch, 'Main Branch')
    assert.equal(created.active, true)
    assert.ok(created.uid)
    const stored = sqliteAdapter.queryOne('SELECT * FROM staff WHERE id = ?', [created.id])
    assert.equal(stored.name, 'Alice Perera')
    assert.equal(stored.active, 1)
    assert.ok(stored.uid)
    assert.equal(auditCount('staff.created'), before + 1)
    expectCode(() => staff.createStaff(staffInput({ name: '   ', email: 'blank@example.com' }), actor), 'VALIDATION_ERROR')
    expectCode(() => staff.createStaff(staffInput({ name: 'Bad Email', email: 'not-an-email' }), actor), 'VALIDATION_ERROR')
    expectCode(() => staff.createStaff(staffInput({ name: 'Dup Email', email: 'ALICE@example.com' }), actor), 'VALIDATION_ERROR')
    expectCode(() => staff.createStaff(staffInput({ name: 'Ghost', email: 'ghost@example.com', positionId: 9999 }), actor), 'NOT_FOUND')
  })

  await test('4. Branch names are validated against the branch directory and blank emails stay unique-safe', () => {
    expectCode(
      () => staff.createStaff(staffInput({ name: 'Kandy Staff', email: 'kandy@example.com', branch: 'Unknown Branch' }), actor),
      'VALIDATION_ERROR',
    )
    const noEmail = staff.createStaff(
      staffInput({ name: 'Nuwan Silva', email: null, phone: '', positionId: null, branch: '' }),
      actor,
    )
    assert.equal(noEmail.email, null)
    assert.equal(noEmail.branch, '')
    const secondNoEmail = staff.createStaff(
      staffInput({ name: 'Kamal Perera', email: null, phone: '', positionId: null, branch: 'Main Branch' }),
      actor,
    )
    assert.equal(secondNoEmail.email, null)
    assert.equal(secondNoEmail.branch, 'Main Branch')
  })

  await test('5. Updating staff and positions persists changes with audit entries', () => {
    const target = staff.listStaff(actor).find((row) => row.email === 'alice@example.com')
    assert.ok(target)
    const beforeStaff = auditCount('staff.updated')
    const updated = staff.updateStaff(
      target.id,
      staffInput({
        name: 'Alice J. Perera',
        email: 'alice.j@example.com',
        phone: '0719999999',
        positionId: null,
        branch: '',
        active: false,
      }),
      actor,
    )
    assert.equal(updated.name, 'Alice J. Perera')
    assert.equal(updated.email, 'alice.j@example.com')
    assert.equal(updated.phone, '0719999999')
    assert.equal(updated.positionId, null)
    assert.equal(updated.branch, '')
    assert.equal(updated.active, false)
    assert.equal(auditCount('staff.updated'), beforeStaff + 1)
    expectCode(() => staff.updateStaff(target.id, staffInput({ branch: 'Unknown' }), actor), 'VALIDATION_ERROR')
    expectCode(() => staff.updateStaff(target.id, staffInput({ positionId: 9999 }), actor), 'NOT_FOUND')
    expectCode(() => staff.updateStaff(9999, staffInput(), actor), 'NOT_FOUND')

    staff.createPosition(positionInput({ name: 'Cook', description: 'Prepares food', sortOrder: 2 }), actor)
    const waiter = staff.listPositions(actor).find((row) => row.name === 'Waiter')
    const beforePosition = auditCount('position.updated')
    const renamed = staff.updatePosition(
      waiter.id,
      positionInput({ name: 'Senior Waiter', description: 'Leads the floor', sortOrder: 5 }),
      actor,
    )
    assert.equal(renamed.name, 'Senior Waiter')
    assert.equal(renamed.description, 'Leads the floor')
    assert.equal(renamed.sortOrder, 5)
    assert.equal(auditCount('position.updated'), beforePosition + 1)
    expectCode(() => staff.updatePosition(waiter.id, positionInput({ name: 'cook' }), actor), 'VALIDATION_ERROR')
    expectCode(() => staff.updatePosition(9999, positionInput(), actor), 'NOT_FOUND')
  })

  await test('6. Availability shifts enforce times, days, unique staff/day and audit entries', () => {
    const alice = staff.listStaff(actor).find((row) => row.email === 'alice.j@example.com')
    assert.ok(alice)
    const beforeCreate = auditCount('availability.created')
    const first = staff.createAvailability(availabilityInput({ staffId: alice.id }), actor)
    assert.equal(first.staffId, alice.id)
    assert.equal(first.staffName, 'Alice J. Perera')
    assert.equal(first.dayOfWeek, 0)
    assert.equal(first.startTime, '09:00')
    assert.equal(first.endTime, '17:00')
    assert.ok(first.uid)
    assert.equal(auditCount('availability.created'), beforeCreate + 1)

    expectCode(() => staff.createAvailability(availabilityInput({ staffId: alice.id }), actor), 'VALIDATION_ERROR')
    expectCode(() => staff.createAvailability(availabilityInput({ staffId: alice.id, dayOfWeek: 7 }), actor), 'VALIDATION_ERROR')
    expectCode(
      () => staff.createAvailability(availabilityInput({ staffId: alice.id, dayOfWeek: 2, startTime: '18:00', endTime: '09:00' }), actor),
      'VALIDATION_ERROR',
    )
    expectCode(
      () => staff.createAvailability(availabilityInput({ staffId: alice.id, dayOfWeek: 2, startTime: '9:00', endTime: '17:00' }), actor),
      'VALIDATION_ERROR',
    )
    expectCode(() => staff.createAvailability(availabilityInput({ staffId: 9999, dayOfWeek: 2 }), actor), 'NOT_FOUND')

    const secondDay = staff.createAvailability(
      availabilityInput({ staffId: alice.id, dayOfWeek: 1, startTime: '10:00', endTime: '18:00' }),
      actor,
    )
    assert.equal(secondDay.dayOfWeek, 1)

    const beforeUpdate = auditCount('availability.updated')
    const moved = staff.updateAvailability(
      first.id,
      availabilityInput({ staffId: alice.id, dayOfWeek: 2, startTime: '08:00', endTime: '16:00' }),
      actor,
    )
    assert.equal(moved.dayOfWeek, 2)
    assert.equal(moved.startTime, '08:00')
    assert.equal(moved.endTime, '16:00')
    assert.equal(auditCount('availability.updated'), beforeUpdate + 1)
    expectCode(() => staff.updateAvailability(first.id, availabilityInput({ staffId: alice.id, dayOfWeek: 1 }), actor), 'VALIDATION_ERROR')
    expectCode(() => staff.updateAvailability(9999, availabilityInput({ staffId: alice.id }), actor), 'NOT_FOUND')

    const beforeDelete = auditCount('availability.deleted')
    assert.deepEqual(staff.removeAvailability(secondDay.id, actor), { deleted: true, id: secondDay.id })
    assert.equal(auditCount('availability.deleted'), beforeDelete + 1)
    expectCode(() => staff.removeAvailability(secondDay.id, actor), 'NOT_FOUND')
  })

  await test('7. Removing a position clears staff links and removing staff deletes shifts', () => {
    const cook = staff.listPositions(actor).find((row) => row.name === 'Cook')
    assert.ok(cook)
    const linked = staff.createStaff(
      staffInput({ name: 'Linked Cook', email: 'cook@example.com', positionId: cook.id }),
      actor,
    )
    const beforePosition = auditCount('position.deleted')
    assert.deepEqual(staff.removePosition(cook.id, actor), { deleted: true, id: cook.id })
    const refreshed = staff.listStaff(actor).find((row) => row.id === linked.id)
    assert.equal(refreshed.positionId, null)
    assert.equal(auditCount('position.deleted'), beforePosition + 1)
    expectCode(() => staff.removePosition(cook.id, actor), 'NOT_FOUND')

    const alice = staff.listStaff(actor).find((row) => row.email === 'alice.j@example.com')
    assert.ok(alice)
    staff.createAvailability(availabilityInput({ staffId: alice.id, dayOfWeek: 3 }), actor)
    const beforeStaff = auditCount('staff.deleted')
    assert.deepEqual(staff.removeStaff(alice.id, actor), { deleted: true, id: alice.id })
    const leftover = sqliteAdapter.queryOne(
      'SELECT COUNT(*) AS count FROM staff_availability WHERE staff_id = ?',
      [alice.id],
    ).count
    assert.equal(leftover, 0)
    assert.equal(staff.listAvailability(actor).some((row) => row.staffId === alice.id), false)
    assert.equal(auditCount('staff.deleted'), beforeStaff + 1)
    expectCode(() => staff.removeStaff(alice.id, actor), 'NOT_FOUND')
  })

  await test('8. A cashier is forbidden but previews need no session', () => {
    auth.createUser(
      {
        username: 'staff_cashier',
        fullName: 'Staff Cashier',
        password: 'CashierPass123!',
        roleKeys: ['cashier'],
      },
      actor,
    )
    const cashier = auth.validateSession(auth.login('staff_cashier', 'CashierPass123!').token)
    expectCode(() => staff.listStaff(cashier), 'FORBIDDEN')
    expectCode(() => staff.createPosition(positionInput({ name: 'Nope' }), cashier), 'FORBIDDEN')
    expectCode(() => staff.createStaff(staffInput({ name: 'Nope', email: 'nope@example.com' }), cashier), 'FORBIDDEN')
    expectCode(() => staff.createAvailability(availabilityInput({ staffId: 1 }), cashier), 'FORBIDDEN')
    assert.ok(staff.previewPositions().length >= 1)
    assert.ok(staff.previewStaff().length >= 1)
    assert.ok(Array.isArray(staff.previewAvailability()))
  })

  await test('9. A disabled staff feature blocks writes but allows reads', () => {
    sqliteAdapter.execute("UPDATE feature_definitions SET enabled = 0 WHERE key = 'staff'")
    try {
      expectCode(() => staff.createPosition(positionInput({ name: 'Blocked' }), actor), 'FEATURE_DISABLED')
      expectCode(() => staff.createStaff(staffInput({ name: 'Blocked', email: 'blocked@example.com' }), actor), 'FEATURE_DISABLED')
      expectCode(() => staff.createAvailability(availabilityInput({ staffId: 1 }), actor), 'FEATURE_DISABLED')
      assert.ok(staff.listPositions(actor).length >= 1)
      assert.ok(staff.listStaff(actor).length >= 1)
      assert.ok(Array.isArray(staff.listAvailability(actor)))
    } finally {
      sqliteAdapter.execute("UPDATE feature_definitions SET enabled = 1 WHERE key = 'staff'")
    }
  })

  dbModule.closeDatabase()

  console.log('\nStaff test results')
  console.log('------------------')
  for (const result of results) {
    console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name}`)
    if (!result.ok) console.log(`       ${result.error}`)
  }
  const failures = results.filter((result) => !result.ok).length
  console.log(`\n${results.length - failures}/${results.length} checks passed`)
  process.exitCode = failures === 0 ? 0 : 1
}

main()
