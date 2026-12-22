const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

// Node 24 strips TypeScript types, so the renderer helper loads directly with
// no bundler or test framework. Its only import is a type-only one.
const utils = require('../../src/features/tables/utils.ts')

const results = []

function test(name, work) {
  try {
    work()
    results.push({ name, ok: true })
  } catch (error) {
    results.push({ name, ok: false, error: error instanceof Error ? error.message : String(error) })
  }
}

test('1. A bare database timestamp is read as UTC', () => {
  assert.equal(typeof utils.parseDbTime, 'function', 'parseDbTime must be exported')
  assert.equal(
    utils.parseDbTime('2026-01-31 10:20:30').toISOString(),
    '2026-01-31T10:20:30.000Z',
  )
})

test('2. Timestamps that already carry a zone are left alone', () => {
  assert.equal(
    utils.parseDbTime('2026-01-31T10:20:30Z').toISOString(),
    '2026-01-31T10:20:30.000Z',
  )
  assert.equal(
    utils.parseDbTime('2026-01-31T15:50:30+05:30').toISOString(),
    '2026-01-31T10:20:30.000Z',
  )
})

test('3. Times are shown in Sri Lanka time, not shifted by 5h30m', () => {
  // The expected string comes from the same clock, so this holds in any timezone.
  const expected = new Date('2026-01-31T10:20:30Z')
  assert.equal(
    utils.formatTime('2026-01-31 10:20:30'),
    expected.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }),
  )
  assert.equal(
    utils.formatDateTime('2026-01-31 10:20:30'),
    expected.toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }),
  )
})

test('4. Elapsed time counts from the saved UTC moment', () => {
  const ninetyMinutesAgo = new Date(Date.now() - 90 * 60 * 1000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ')
  assert.equal(utils.formatElapsed(ninetyMinutesAgo), '1h 30m')
  assert.equal(utils.formatElapsed(null), '—')
})

test('5. Unreadable values are shown unchanged', () => {
  assert.equal(utils.formatTime('not a date'), 'not a date')
  assert.equal(utils.formatDateTime(''), '')
})

test('6. Customer history uses the shared parser', () => {
  const source = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src/features/customers/CustomersPage.tsx'),
    'utf8',
  )
  assert.match(source, /import \{ parseDbTime \} from '\.\.\/tables\/utils'/)
  assert.match(source, /const date = parseDbTime\(value\)/)
})

const failures = results.filter((result) => !result.ok)
console.log('\nTime formatting test results')
console.log('---------------------------')
for (const result of results) {
  console.log(`${result.ok ? 'PASS' : 'FAIL'}  ${result.name}`)
  if (!result.ok) console.log(`       ${result.error}`)
}
console.log(`\n${results.length - failures.length}/${results.length} checks passed`)
process.exitCode = failures.length === 0 ? 0 : 1
