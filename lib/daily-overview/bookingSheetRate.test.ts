import test from 'node:test'
import assert from 'node:assert/strict'
import { bookingSheetRateFields } from './bookingSheetRate'

const rate = (opened: number | null, now: number | null, chosen: number | null, newDocument = false) =>
  bookingSheetRateFields({ opened, now, chosen, organizationMultiplier: 1.5, newDocument })

test('changing only the hours leaves a rate a colleague saved while the sheet was open', () => {
  assert.deepEqual(rate(null, 2, null), {})
  assert.deepEqual(rate(2, 1.75, 2), {})
  assert.deepEqual(rate(2, null, 2), {})
})

test('a rate chosen in the sheet is saved, and taken off again', () => {
  assert.deepEqual(rate(null, null, 2), { otMultiplierOverride: 2 })
  assert.deepEqual(rate(null, 1.75, 2), { otMultiplierOverride: 2 })
  assert.deepEqual(rate(2, 2, null), { otMultiplierOverride: null })
  assert.deepEqual(rate(2, 2, 1.5), { otMultiplierOverride: null }, "the company's own rate is not stored")
})

test('a move to the other list carries the rate stored now, or the one chosen here', () => {
  assert.deepEqual(rate(null, 2, null, true), { otMultiplierOverride: 2 })
  assert.deepEqual(rate(2, null, 2, true), {})
  assert.deepEqual(rate(null, 2, 3, true), { otMultiplierOverride: 3 })
  assert.deepEqual(rate(2, 2, null, true), {})
})
