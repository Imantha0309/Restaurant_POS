const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const dbModule = require('../../dist-electron/database/index.js')
const { sqliteAdapter } = require('../../dist-electron/services/database-adapter.js')
const auth = require('../../dist-electron/services/auth-service.js')
const inventoryService = require('../../dist-electron/services/inventory-service.js')
const productsService = require('../../dist-electron/services/products-service.js')
const tableOrdersService = require('../../dist-electron/services/table-orders-service.js')
const deductionService = require('../../dist-electron/services/inventory-deduction-service.js')
const refunds = require('../../dist-electron/services/refund-service.js')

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

function stockItem(items, sku) {
  return items.find((item) => item.sku === sku)
}

function openAvailableOrder(token) {
  const table = sqliteAdapter.queryOne(
    `SELECT id FROM dining_tables WHERE status = 'available' ORDER BY id LIMIT 1`,
  )
  assert.ok(table, 'need an available table')
  return tableOrdersService.openTableOrder(token, {
    tableId: table.id,
    customerId: null,
    reservationId: null,
    guests: 2,
    note: '',
  })
}

function addProductLine(token, order, product, quantity) {
  return tableOrdersService.addOrderLine(token, order.id, {
    productId: product.uid,
    name: product.name,
    unitPrice: product.price,
    quantity,
    modifier: null,
  })
}

function getOrderById(token, orderId) {
  const snapshot = tableOrdersService.getTableOrdersSnapshot(token)
  return snapshot.orders.find((order) => order.id === orderId)
}

function findOrderByLineName(token, name) {
  const row = sqliteAdapter.queryOne(
    `SELECT order_id AS orderId FROM order_lines WHERE name = ? ORDER BY order_id LIMIT 1`,
    [name],
  )
  assert.ok(row, `no line named ${name}`)
  return row.orderId
}

async function main() {
  const root = path.join(os.tmpdir(), 'restaurant_pos_inventory_deduction_tests', String(Date.now()))
  fs.mkdirSync(root, { recursive: true })
  const dbPath = path.join(root, 'deduction.db')
  const db = dbModule.openDatabase(dbPath)
  dbModule.runMigrations(db)
  dbModule.runSeeds(db, { includeDemo: true })

  const _owner = auth.setupOwner({
    username: 'deduction_owner',
    fullName: 'Deduction Owner',
    password: 'DeductionOwnerPass123!',
  })
  const token = auth.login('deduction_owner', 'DeductionOwnerPass123!').token
  const actor = auth.validateSession(token)
  let manualRestoreOrderId = null
  let manualRestoreLineId = null

  await test('1. Create stock items and products with recipes', () => {
    const flour = inventoryService.createInventoryItem(
      { sku: 'FLOUR', name: 'Flour', category: 'Bakery', unit: 'kg', stockTracked: true, stockQty: 5, reorderLevel: 1 },
      actor,
    )
    const water = inventoryService.createInventoryItem(
      { sku: 'WATER', name: 'Water', category: 'Beverages', unit: 'L', stockTracked: true, stockQty: 10, reorderLevel: 1 },
      actor,
    )
    const p1 = productsService.createProduct(
      {
        name: 'P1',
        code: 'P1-001',
        price: 10,
        image: '',
        categoryKey: 'hot-dishes',
        recipe: [{ inventoryItemId: flour.id, quantity: 0.5 }],
      },
      actor,
    )
    const p2 = productsService.createProduct(
      {
        name: 'P2',
        code: 'P2-001',
        price: 10,
        image: '',
        categoryKey: 'hot-dishes',
        recipe: [
          { inventoryItemId: flour.id, quantity: 1 },
          { inventoryItemId: water.id, quantity: 0.25 },
        ],
      },
      actor,
    )
    assert.ok(flour.id)
    assert.ok(water.id)
    assert.equal(p1.recipe.length, 1)
    assert.equal(p2.recipe.length, 2)
  })

  await test('2. Multi-line/multi-ingredient deduction aggregates and records movements', () => {
    const order = openAvailableOrder(token)
    addProductLine(token, order, productsService.getProduct('P1-001'), 1)
    addProductLine(token, order, productsService.getProduct('P2-001'), 2)
    const updated = tableOrdersService.sendOrderToKitchen(token, order.id)
    assert.equal(updated.lines.every((line) => line.kitchenStatus === 'sent'), true)
    const items = inventoryService.listInventoryItems(actor)
    const movements = deductionService
      .listInventoryMovements(actor)
      .filter((movement) => movement.movementType === 'SALE_DEDUCTION')
    assert.equal(stockItem(items, 'FLOUR').stockQty, 2.5)
    assert.equal(stockItem(items, 'WATER').stockQty, 9.5)
    assert.equal(movements.length, 3)
    assert.equal(new Set(movements.map((m) => m.movementType)).size, 1)
    assert.ok(movements.every((m) => m.movementType === 'SALE_DEDUCTION'))
    assert.ok(movements.every((m) => m.sourceType === 'order_line'))
    assert.ok(movements.every((m) => typeof m.sourceId === 'string'))
  })

  await test('3. Duplicate send does not deduct again', () => {
    const order = openAvailableOrder(token)
    addProductLine(token, order, productsService.getProduct('P1-001'), 1)
    const updated = tableOrdersService.sendOrderToKitchen(token, order.id)
    assert.ok(updated)
    expectCode(() => tableOrdersService.sendOrderToKitchen(token, order.id), 'VALIDATION_ERROR')
  })

  await test('4. Insufficient stock blocks the whole send and rolls back', () => {
    const order = openAvailableOrder(token)
    addProductLine(token, order, productsService.getProduct('P1-001'), 20)
    expectCode(() => tableOrdersService.sendOrderToKitchen(token, order.id), 'INSUFFICIENT_STOCK')
    const updated = getOrderById(token, order.id)
    assert.equal(updated.lines.every((line) => line.kitchenStatus === 'new'), true)
    const items = inventoryService.listInventoryItems(actor)
    assert.equal(stockItem(items, 'FLOUR').stockQty, 2)
  })

  await test('5. Authorized shortage override creates a negative balance and audits it', () => {
    const order = openAvailableOrder(token)
    addProductLine(token, order, productsService.getProduct('P1-001'), 20)
    tableOrdersService.sendOrderToKitchen(token, order.id, {
      allowShortage: true,
      reason: 'manager override for test',
    })
    const items = inventoryService.listInventoryItems(actor)
    assert.equal(stockItem(items, 'FLOUR').stockQty, -8)
    const audit = sqliteAdapter.queryOne(
      "SELECT * FROM audit_logs WHERE action = 'inventory.stock_override'",
    )
    assert.ok(audit, 'override was audited')
    const orderWithLine = getOrderById(token, order.id)
    const line = orderWithLine.lines.find((line) => line.name === 'P1')
    assert.ok(line)
    inventoryService.manualRestoreStock({
      orderId: order.id,
      lineId: line.id,
      reason: 'restore override test',
    }, actor)
    const restoredItems = inventoryService.listInventoryItems(actor)
    assert.equal(stockItem(restoredItems, 'FLOUR').stockQty, 2)
  })

  await test('6. Cancelling a sent line before preparation restores its deduction', () => {
    const orderId = findOrderByLineName(token, 'P1')
    const order = getOrderById(token, orderId)
    const line = order.lines.find((line) => line.name === 'P1')
    assert.ok(line)
    tableOrdersService.cancelOrderLine(token, orderId, line.id, 'wrong dish')
    const items = inventoryService.listInventoryItems(actor)
    assert.equal(stockItem(items, 'FLOUR').stockQty, 2.5)
    const orderAfter = getOrderById(token, orderId)
    assert.equal(orderAfter.lines.find((l) => l.id === line.id).kitchenStatus, 'cancelled')
  })

  await test('7. Cancelling a prepared line does not restore its deduction', () => {
    const order = openAvailableOrder(token)
    addProductLine(token, order, productsService.getProduct('P1-001'), 1)
    addProductLine(token, order, productsService.getProduct('P1-001'), 1)
    tableOrdersService.sendOrderToKitchen(token, order.id)
    const updated = getOrderById(token, order.id)
    const line = updated.lines.find((line) => line.name === 'P1')
    assert.ok(line)
    tableOrdersService.setOrderLineKitchenStatus(token, order.id, line.id, 'preparing')
    tableOrdersService.cancelOrderLine(token, order.id, line.id, 'wrong dish')
    manualRestoreOrderId = order.id
    manualRestoreLineId = line.id
    const items = inventoryService.listInventoryItems(actor)
    assert.equal(stockItem(items, 'FLOUR').stockQty, 1.5)
  })

  await test('8. Manual restore works for an unreversed deduction and is refused twice', () => {
    assert.ok(manualRestoreOrderId, 'manual restore target was not set')
    assert.ok(manualRestoreLineId, 'manual restore line was not set')
    const result = inventoryService.manualRestoreStock({
      orderId: manualRestoreOrderId,
      lineId: manualRestoreLineId,
      reason: 'manual restore',
    }, actor)
    assert.equal(result.restored, 1)
    const items = inventoryService.listInventoryItems(actor)
    assert.equal(stockItem(items, 'FLOUR').stockQty, 2)
    expectCode(() => inventoryService.manualRestoreStock({ orderId: manualRestoreOrderId, lineId: manualRestoreLineId, reason: 'again' }, actor), 'VALIDATION_ERROR')
  })

  await test('9. Rollback leaves stock and line statuses untouched when one ingredient is short', () => {
    const order = openAvailableOrder(token)
    addProductLine(token, order, productsService.getProduct('P1-001'), 1)
    // P3 requires 20 L of water but only 10 L exists.
    const p3 = productsService.createProduct(
      {
        name: 'P3',
        code: 'P3-001',
        price: 10,
        image: '',
        categoryKey: 'hot-dishes',
        recipe: [{ inventoryItemId: stockItem(inventoryService.listInventoryItems(actor), 'WATER').id, quantity: 20 }],
      },
      actor,
    )
    addProductLine(token, order, p3, 1)
    expectCode(() => tableOrdersService.sendOrderToKitchen(token, order.id), 'INSUFFICIENT_STOCK')
    const updated = getOrderById(token, order.id)
    assert.equal(updated.lines.every((line) => line.kitchenStatus === 'new'), true)
    const items = inventoryService.listInventoryItems(actor)
    assert.equal(stockItem(items, 'FLOUR').stockQty, 2)
    assert.equal(stockItem(items, 'WATER').stockQty, 9.5)
  })

  await test('10. Two orders cannot oversell the same ingredient', () => {
    const orderA = openAvailableOrder(token)
    addProductLine(token, orderA, productsService.getProduct('P1-001'), 4) // needs 2 kg
    tableOrdersService.sendOrderToKitchen(token, orderA.id)
    const orderB = openAvailableOrder(token)
    addProductLine(token, orderB, productsService.getProduct('P1-001'), 4) // needs 2 kg
    expectCode(() => tableOrdersService.sendOrderToKitchen(token, orderB.id), 'INSUFFICIENT_STOCK')
    const items = inventoryService.listInventoryItems(actor)
    assert.equal(stockItem(items, 'FLOUR').stockQty, 0)
  })

  await test('11. Unit conversion g to kg is applied', () => {
    const grams = inventoryService.createInventoryItem(
      { sku: 'GRAMS', name: 'Grams', category: 'Bakery', unit: 'kg', stockTracked: true, stockQty: 10, reorderLevel: 1 },
      actor,
    )
    inventoryService.setUnitConversion(
      { inventoryItemId: grams.id, unit: 'g', factorNum: 1, factorDen: 1000 },
      actor,
    )
    const pconv = productsService.createProduct(
      {
        name: 'PConv',
        code: 'PConv-001',
        price: 10,
        image: '',
        categoryKey: 'hot-dishes',
        recipe: [{ inventoryItemId: grams.id, quantity: 500, unit: 'g' }],
      },
      actor,
    )
    const order = openAvailableOrder(token)
    addProductLine(token, order, pconv, 2) // 1 kg
    tableOrdersService.sendOrderToKitchen(token, order.id)
    const items = inventoryService.listInventoryItems(actor)
    assert.equal(stockItem(items, 'GRAMS').stockQty, 9)
  })

  await test('12. Refunding a completed order does not restore deducted stock', () => {
    // Refill flour so the new order can be sent.
    const flourBefore = stockItem(inventoryService.listInventoryItems(actor), 'FLOUR')
    inventoryService.adjustInventoryStock(
      flourBefore.id,
      { movementType: 'MANUAL_ADJUSTMENT', reason: 'Test refill', quantity: 5 },
      actor,
    )
    const order = openAvailableOrder(token)
    addProductLine(token, order, productsService.getProduct('P1-001'), 1)
    const orderWithLine = getOrderById(token, order.id)
    const line = orderWithLine.lines.find((l) => l.name === 'P1')
    assert.ok(line)
    tableOrdersService.sendOrderToKitchen(token, order.id)
    const itemsAfterSend = inventoryService.listInventoryItems(actor)
    const flourAfterSend = stockItem(itemsAfterSend, 'FLOUR').stockQty
    tableOrdersService.recordOrderPayment(token, order.id, { paymentMethod: 'card' })
    tableOrdersService.advanceOrderStatus(token, order.id, 'completed')
    refunds.createRefund(token, { orderId: order.id, reason: 'Full refund for deduction test' })
    const items = inventoryService.listInventoryItems(actor)
    assert.equal(stockItem(items, 'FLOUR').stockQty, flourAfterSend)
    const restorations = deductionService
      .listInventoryMovements(actor)
      .filter((movement) => movement.movementType === 'STOCK_RESTORATION' && movement.sourceLineId === line.id)
    assert.equal(restorations.length, 0)
  })

  dbModule.closeDatabase()

  console.log('Inventory deduction test results')
  console.log('-----------------------------')
  for (const item of results) {
    console.log(`${item.ok ? 'PASS' : 'FAIL'}  ${item.name}`)
    if (!item.ok) console.log(`       ${item.error}`)
  }
  const failed = results.filter((item) => !item.ok)
  const exitCode = failed.length ? 1 : 0
  console.log(`${results.length - failed.length}/${results.length} checks passed`)
  process.exitCode = exitCode
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
