const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const staff = require('../../dist-electron/services/staff-service.js')
const features = require('../../dist-electron/services/feature-service.js')

const results = []

async function test(name, work) {
  try {
    await work()
    results.push({ name, ok: true })
  } catch (error) {
    results.push({
      name,
      ok: false,
      error: error instanceof Error ? error.stack || error.message : String(error),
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
  assert.equal(thrown.code, code, thrown.message)
}

function openFresh() {
  const dir = path.join(os.tmpdir(), 'restaurant_pos_branch_tests', String(Date.now()))
  fs.mkdirSync(dir, { recursive: true })
  const db = dbModule.openDatabase(path.join(dir, 'branch.db'))
  dbModule.runMigrations(db)
  return db
}

function createActor(userId = 1) {
  return {
    userId,
    permissions: ['staff.manage', 'staff.view', 'features.manage'],
    roles: ['owner'],
  }
}

function createOwnerUser() {
  sqliteAdapter.execute(
    `INSERT INTO users (uid, username, full_name, password_hash, password_salt, is_active, origin, origin_branch_uid, role_keys_json, created_at, updated_at)
     VALUES ('uid-owner', 'owner', 'Owner', 'hash', 'salt', 1, 'branch', 'branch-1', '["owner"]', datetime('now'), datetime('now'))`,
  )
}

function createPosition(name = 'Waiter') {
  const result = sqliteAdapter.execute(
    "INSERT INTO positions (uid, name, description, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))",
    [require('node:crypto').randomBytes(16).toString('hex'), name, 'A position', 0],
  )
  return Number(result.lastInsertRowid)
}

async function main() {
  // Enable the staff feature so createStaff works
  openFresh()
  createOwnerUser()

  // Enable the staff feature so createStaff works
  const actor = createActor()
  sqliteAdapter.execute(
    "INSERT OR IGNORE INTO feature_definitions (key, name, classification, enabled, dependencies_json) VALUES ('staff', 'Staff Management', 'OPTIONAL', 1, '[]')",
  )
  features.setFeatureEnabled('staff', true, actor)

  // --------------------------------------------------------------------------
  // 1. ensureBranches creates the three standard branches
  // --------------------------------------------------------------------------
  await test('1. ensureBranches creates Main Branch, Colombo Fort Branch, Kandy Branch', () => {
    const branches = staff.ensureBranches()
    assert.equal(branches.length, 3)
    const names = branches.map((b) => b.name).sort()
    assert.deepEqual(names, ['Colombo Fort Branch', 'Kandy Branch', 'Main Branch'])
    const codes = branches.map((b) => b.code).sort()
    assert.deepEqual(codes, ['BR1', 'BR2', 'BR3'])
  })

  // --------------------------------------------------------------------------
  // 2. ensureBranches is idempotent (no duplicates)
  // --------------------------------------------------------------------------
  await test('2. ensureBranches is idempotent', () => {
    const first = staff.ensureBranches()
    const second = staff.ensureBranches()
    assert.equal(first.length, 3)
    assert.equal(second.length, 3)
    const count = sqliteAdapter.queryOne('SELECT COUNT(*) AS count FROM branches').count
    assert.equal(count, 3, 'No duplicate branches created')
  })

  // --------------------------------------------------------------------------
  // 3. listBranches returns all registered branches
  // --------------------------------------------------------------------------
  await test('3. listBranches returns all branches', () => {
    staff.ensureBranches()
    const branches = staff.listBranches()
    assert.equal(branches.length, 3)
    for (const b of branches) {
      assert.ok(b.id, 'Branch has id')
      assert.ok(b.uid, 'Branch has uid')
      assert.ok(b.name, 'Branch has name')
      assert.ok(b.code, 'Branch has code')
    }
  })

  // --------------------------------------------------------------------------
  // 4. Create staff with branch_id
  // --------------------------------------------------------------------------
  await test('4. Create staff with branch_id', () => {
    const actor = createActor()
    const positionId = createPosition('Waiter')
    const branches = staff.listBranches()
    const mainBranch = branches.find((b) => b.name === 'Main Branch')
    assert.ok(mainBranch, 'Main Branch exists')

    const result = staff.createStaff(
      {
        name: 'Alice Perera',
        email: 'alice@example.com',
        phone: '0771111111',
        positionId,
        branch: 'Main Branch',
        branchId: mainBranch.id,
        active: true,
      },
      actor,
    )
    assert.equal(result.name, 'Alice Perera')
    assert.equal(result.branch, 'Main Branch')
    assert.equal(result.branchId, mainBranch.id)
    assert.ok(result.uid, 'Staff has uid')
    assert.ok(result.active, 'Staff is active')

    // Verify in database
    const row = sqliteAdapter.queryOne('SELECT * FROM staff WHERE id = ?', [result.id])
    assert.equal(row.branch_id, mainBranch.id)
    assert.equal(row.branch, 'Main Branch')
  })

  // --------------------------------------------------------------------------
  // 5. Create staff without branch (nullable)
  // --------------------------------------------------------------------------
  await test('5. Create staff without branch_id', () => {
    const actor = createActor()
    const positionId = createPosition('Cashier')

    const result = staff.createStaff(
      {
        name: 'Bob Smith',
        email: 'bob@example.com',
        phone: '0772222222',
        positionId,
        branch: 'Main Branch',
        branchId: null,
        active: true,
      },
      actor,
    )
    assert.equal(result.branchId, null)
    assert.equal(result.branch, 'Main Branch')

    const row = sqliteAdapter.queryOne('SELECT branch_id FROM staff WHERE id = ?', [result.id])
    assert.equal(row.branch_id, null)
  })

  // --------------------------------------------------------------------------
  // 6. validateBranch rejects unknown branch
  // --------------------------------------------------------------------------
  await test('6. validateBranch rejects unknown branch', () => {
    const actor = createActor()
    const positionId = createPosition('Cook')

    expectCode(
      () =>
        staff.createStaff(
          {
            name: 'Unknown Branch Staff',
            email: 'unknown@example.com',
            phone: '0773333333',
            positionId,
            branch: 'NonExistent Branch',
            branchId: null,
            active: true,
          },
          actor,
        ),
      'VALIDATION_ERROR',
    )
  })

  // --------------------------------------------------------------------------
  // 7. listStaff returns branchId
  // --------------------------------------------------------------------------
  await test('7. listStaff returns branchId', () => {
    const actor = createActor()
    const branches = staff.listBranches()
    const mainBranch = branches.find((b) => b.name === 'Main Branch')

    staff.createStaff(
      {
        name: 'Test Staff',
        email: 'test@example.com',
        phone: '0774444444',
        positionId: createPosition('Server'),
        branch: 'Main Branch',
        branchId: mainBranch.id,
        active: true,
      },
      actor,
    )

    const allStaff = staff.listStaff(actor)
    const created = allStaff.find((s) => s.email === 'test@example.com')
    assert.ok(created, 'Staff was created')
    assert.equal(created.branchId, mainBranch.id)
  })

  // --------------------------------------------------------------------------
  // 8. Update staff branch_id
  // --------------------------------------------------------------------------
  await test('8. Update staff branch_id', () => {
    const actor = createActor()
    const branches = staff.listBranches()
    const kandyBranch = branches.find((b) => b.name === 'Kandy Branch')
    assert.ok(kandyBranch, 'Kandy Branch exists')

    const result = staff.createStaff(
      {
        name: 'Update Test',
        email: 'updatetest@example.com',
        phone: '0775555555',
        positionId: createPosition('Supervisor'),
        branch: 'Main Branch',
        branchId: branches.find((b) => b.name === 'Main Branch').id,
        active: true,
      },
      actor,
    )

    const updated = staff.updateStaff(
      result.id,
      {
        name: 'Update Test',
        email: 'updatetest@example.com',
        phone: '0775555555',
        positionId: createPosition('Manager'),
        branch: 'Kandy Branch',
        branchId: kandyBranch.id,
        active: true,
      },
      actor,
    )
    assert.equal(updated.branchId, kandyBranch.id)
    assert.equal(updated.branch, 'Kandy Branch')

    const row = sqliteAdapter.queryOne('SELECT branch_id FROM staff WHERE id = ?', [result.id])
    assert.equal(row.branch_id, kandyBranch.id)
  })

  console.log('Branch dropdown test results')
  console.log('----------------------')
  for (const item of results) {
    console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}`)
    if (!item.ok) console.log(`       ${item.error}`)
  }
  const failed = results.filter((item) => !item.ok)
  process.exitCode = failed.length === 0 ? 0 : 1
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
