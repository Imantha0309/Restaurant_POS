const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const auth = require('../../dist-electron/services/auth-service.js')
const tablesService = require('../../dist-electron/services/tables-service.js')
const tableOrdersService = require('../../dist-electron/services/table-orders-service.js')

const results = []
async function test(name, work) {
  try { await work(); results.push({ name, ok: true }) }
  catch (error) { results.push({ name, ok: false, error: error instanceof Error ? error.message : String(error) }) }
}
function expectCode(work, code) {
  let thrown = null
  try { work() } catch (error) { thrown = error }
  assert.ok(thrown, `Expected ${code}`)
  assert.equal(thrown.code, code, `Expected ${code}, got ${thrown?.code}: ${thrown?.message}`)
}

async function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_tables_lines_tests', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const db = dbModule.openDatabase(path.join(root, 'tables.db'))
  dbModule.runMigrations(db)
  dbModule.runSeeds(db, { includeDemo: true })

  auth.setupOwner({ username: 'lines_owner', fullName: 'Lines Owner', password: 'LinesOwnerPass123!' })
  const token = auth.login('lines_owner', 'LinesOwnerPass123!').token
  const snapshot = tablesService.getTablesSnapshot(token)
  const table = snapshot.tables.find((t) => t.status === 'available')
  assert.ok(table, 'available table exists')

  let order = null

  await test('1. Open order then add a line', () => {
    order = tableOrdersService.openTableOrder(token, { tableId: table.id, customerId: null, reservationId: null, guests: 2, note: null })
    const before = order.lines.length
    order = tableOrdersService.addOrderLine(token, order.id, { name: 'Test Kottu', unitPrice: 850, quantity: 2, modifier: 'Spicy' })
    assert.equal(order.lines.length, before + 1)
    const added = order.lines.find((l) => l.name === 'Test Kottu')
    assert.ok(added)
    assert.equal(added.quantity, 2)
    assert.equal(added.unitPrice, 850)
    assert.equal(added.modifier, 'Spicy')
  })

  await test('2. Update line quantity and note', () => {
    const line = order.lines.find((l) => l.name === 'Test Kottu')
    order = tableOrdersService.updateOrderLine(token, order.id, line.id, { quantity: 3 })
    const updated = order.lines.find((l) => l.id === line.id)
    assert.equal(updated.quantity, 3)
    order = tableOrdersService.setOrderNote(token, order.id, 'No onions')
    assert.equal(order.note, 'No onions')
  })

  await test('3. Remove line but keep at least one', () => {
    const line = order.lines.find((l) => l.name === 'Test Kottu')
    const before = order.lines.length
    // if only one line exists, removing should fail
    if (before === 1) {
      expectCode(() => tableOrdersService.removeOrderLine(token, order.id, line.id), 'VALIDATION_ERROR')
    } else {
      order = tableOrdersService.removeOrderLine(token, order.id, line.id)
      assert.equal(order.lines.length, before - 1)
      assert.ok(!order.lines.some((l) => l.id === line.id))
      // cannot remove last remaining
      if (order.lines.length === 1) {
        expectCode(() => tableOrdersService.removeOrderLine(token, order.id, order.lines[0].id), 'VALIDATION_ERROR')
      }
    }
  })

  await test('4. Settle order releases table to cleaning', () => {
    // ensure order has at least one line
    if (order.lines.length === 0) {
      order = tableOrdersService.addOrderLine(token, order.id, { name: 'Water', unitPrice: 0, quantity: 1, modifier: null })
    }
    order = tableOrdersService.recordOrderPayment(token, order.id, { paymentMethod: 'card' })
    assert.equal(order.paymentStatus, 'paid')
    const settled = tableOrdersService.settleOrder(token, order.id)
    assert.equal(settled.status, 'completed')
    assert.equal(settled.paymentStatus, 'paid')
    const after = tablesService.getTablesSnapshot(token).tables.find((t) => t.id === table.id)
    assert.equal(after.status, 'cleaning')
  })

  await test('5. Cannot edit a completed order', () => {
    expectCode(() => tableOrdersService.addOrderLine(token, order.id, { name: 'Late', unitPrice: 100, quantity: 1, modifier: null }), 'VALIDATION_ERROR')
  })

  db.close()
  const failed = results.filter((r) => !r.ok)
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.ok ? '' : `: ${r.error}`}`)
  console.log(`${results.length - failed.length}/${results.length} table order line checks passed`)
  if (failed.length > 0) process.exit(1)
}

main().catch((e) => { console.error(e); process.exit(1) })
