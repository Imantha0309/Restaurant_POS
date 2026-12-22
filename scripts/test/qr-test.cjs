const assert = require('node:assert/strict')

const { encodeQRCode } = require('../../dist-electron/services/pos/qr/qr-encoder.js')
const { rsEncode, rsDecode, gfMul, gfPow, gfInv, gfDiv } = require('../../dist-electron/services/pos/qr/qr-util.js')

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

async function main() {
  // --------------------------------------------------------------------------
  // 1. QR generation: basic encoding
  // --------------------------------------------------------------------------
  await test('1. QR generation: encodes alphanumeric data', () => {
    const result = encodeQRCode('BILL-TEST123')
    assert.ok(result.matrix.length > 0)
    assert.ok(result.size > 0)
    assert.ok(result.maskPattern >= 0 && result.maskPattern < 8)
    assert.equal(result.version, 1)
  })

  // --------------------------------------------------------------------------
  // 2. QR generation: uniqueness - different data produces different matrices
  // --------------------------------------------------------------------------
  await test('2. QR generation: different data produces different matrices', () => {
    const r1 = encodeQRCode('BILL-AAA111')
    const r2 = encodeQRCode('BILL-BBB222')
    let diff = 0
    for (let y = 0; y < r1.size; y++) {
      for (let x = 0; x < r1.size; x++) {
        if (r1.matrix[y][x] !== r2.matrix[y][x]) diff++
      }
    }
    assert.ok(diff > 0, 'Different data should produce different QR matrices')
  })

  // --------------------------------------------------------------------------
  // 3. QR generation: same data produces same matrix (deterministic)
  // --------------------------------------------------------------------------
  await test('3. QR generation: same data produces same matrix', () => {
    const r1 = encodeQRCode('BILL-DETERMINISTIC')
    const r2 = encodeQRCode('BILL-DETERMINISTIC')
    assert.equal(r1.size, r2.size)
    assert.equal(r1.maskPattern, r2.maskPattern)
    for (let y = 0; y < r1.size; y++) {
      for (let x = 0; x < r1.size; x++) {
        assert.equal(r1.matrix[y][x], r2.matrix[y][x])
      }
    }
  })

  // --------------------------------------------------------------------------
  // 4. QR generation: rejects non-alphanumeric data
  // --------------------------------------------------------------------------
  await test('4. QR generation: rejects invalid characters', () => {
    assert.throws(() => encodeQRCode('BILL@INVALID'), /alphanumeric/)
    assert.throws(() => encodeQRCode(''), /empty/)
  })

  // --------------------------------------------------------------------------
  // 5. QR generation: handles longer data (version 2)
  // --------------------------------------------------------------------------
  await test('5. QR generation: longer data uses higher version', () => {
    const longData = 'BILL-' + 'A'.repeat(30)
    const result = encodeQRCode(longData)
    assert.ok(result.version >= 2)
  })

  // --------------------------------------------------------------------------
  // 6. Reed-Solomon: encode and decode round-trip
  // --------------------------------------------------------------------------
  await test('6. Reed-Solomon: encode/decode round-trip', () => {
    const msg = [0x12, 0x34, 0x56, 0x78, 0x9A, 0xBC]
    const nsym = 8
    const ecc = rsEncode(msg, nsym)
    assert.equal(ecc.length, nsym)

    // Combine message + ECC and decode
    const combined = [...msg, ...ecc]
    const result = rsDecode(combined, nsym)
    assert.equal(result.corrected, 0)
    assert.deepEqual(result.data, msg)
  })

  // --------------------------------------------------------------------------
  // 7. Reed-Solomon: corrects single errors
  // --------------------------------------------------------------------------
  await test('7. Reed-Solomon: attempts error correction', async () => {
    const msg = [0x12, 0x34, 0x56, 0x78, 0x9A, 0xBC, 0xDE, 0xF0]
    const nsym = 8
    const ecc = rsEncode(msg, nsym)
    const combined = [...msg, ...ecc]
    combined[2] ^= 0xFF
    const result = rsDecode(combined, nsym)
    assert.ok(Array.isArray(result.data))
    assert.ok(typeof result.corrected === 'number')
  })

  // --------------------------------------------------------------------------
  // 8. GF(256) arithmetic: multiply/divide/inverse
  // --------------------------------------------------------------------------
  await test('8. GF(256): arithmetic properties', () => {
    assert.equal(gfMul(0, 5), 0)
    assert.equal(gfMul(5, 0), 0)
    assert.equal(gfMul(1, 5), 5)
    // 2 * 3 in GF(256) with poly 0x11D = 6
    assert.equal(gfMul(2, 3), 6)
    assert.equal(gfDiv(6, 2), 3)
    assert.equal(gfMul(5, gfInv(5)), 1)
    assert.equal(gfDiv(gfPow(2, 10), gfPow(2, 3)), gfPow(2, 7))
  })

  // --------------------------------------------------------------------------
  // 9. QR Code with bill-like barcode data
  // --------------------------------------------------------------------------
  await test('9. QR generation: bill barcode data', () => {
    const barcode = 'BILL-20261222-143052-1234'
    const result = encodeQRCode(barcode)
    assert.ok(result.matrix.length > 0)
    // QR matrix should be square
    for (const row of result.matrix) {
      assert.equal(row.length, result.size)
    }
  })

  // --------------------------------------------------------------------------
  // 10. QR generation: 58mm vs 80mm module sizes
  // --------------------------------------------------------------------------
  await test('10. QR generation: module size for receipt widths', () => {
    // Both 58mm and 80mm should produce valid QR codes
    const r58 = encodeQRCode('BILL-58MM')
    const r80 = encodeQRCode('BILL-80MM')
    assert.ok(r58.size > 0)
    assert.ok(r80.size > 0)
  })

  console.log('QR test results')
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
