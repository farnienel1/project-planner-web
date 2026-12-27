import test from 'node:test'
import assert from 'node:assert/strict'
import { overtimeMultiplierMoveFields } from '../canonical/index.ts'
import { rateOnScreen } from './bookingSheetRate.ts'

/** What is saved when the booking opened with `opened`, somebody else then stored `now`, and `chosen` was picked here. */
function saved(input: { opened: number | null; now: number | null; chosen?: number | null; company?: number; move?: boolean }) {
  const picked = 'chosen' in input
  const shown = rateOnScreen({ shown: picked ? (input.chosen as number | null) : input.opened, picked, now: input.now })
  return overtimeMultiplierMoveFields({ stored: input.now, chosen: shown, organizationMultiplier: input.company ?? 1.5, newDocument: input.move === true })
}

test('changing only the hours leaves a rate a colleague saved while the sheet was open', () => {
  assert.deepEqual(saved({ opened: null, now: 2 }), {})
  assert.deepEqual(saved({ opened: 2, now: 1.75 }), {})
  assert.deepEqual(saved({ opened: 2, now: null }), {})
  assert.deepEqual(saved({ opened: 2, now: 1.75, company: 2 }), {}, 'also when the rate it opened with is the company\'s by now')
})

test('a rate chosen in the sheet is saved, and taken off again', () => {
  assert.deepEqual(saved({ opened: null, now: null, chosen: 2 }), { otMultiplierOverride: 2 })
  assert.deepEqual(saved({ opened: null, now: 1.75, chosen: 2 }), { otMultiplierOverride: 2 })
  assert.deepEqual(saved({ opened: 2, now: 2, chosen: null }), { otMultiplierOverride: null })
  assert.deepEqual(saved({ opened: 2, now: 2, chosen: 1.5 }), { otMultiplierOverride: null }, "the company's own rate is not stored")
})

test('a rate picked here stays when its save was refused and the stored one is back', () => {
  const during = rateOnScreen({ shown: 2, picked: true, now: 2 })
  assert.equal(rateOnScreen({ shown: during, picked: true, now: null }), 2)
})

test('a move to the other list carries the rate stored now, or the one chosen here', () => {
  assert.deepEqual(saved({ opened: null, now: 2, move: true }), { otMultiplierOverride: 2 })
  assert.deepEqual(saved({ opened: 2, now: null, move: true }), {})
  assert.deepEqual(saved({ opened: null, now: 2, chosen: 3, move: true }), { otMultiplierOverride: 3 })
  assert.deepEqual(saved({ opened: 2, now: 2, chosen: null, move: true }), {})
})
