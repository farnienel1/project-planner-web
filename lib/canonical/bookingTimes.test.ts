/** The words for a stored shift, and that the phones can call them (point 160). */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as bundle from './bundleEntry.ts'

test('a stored shift in the website\'s words, for every app: text or null in, text out', () => {
  const said = ['FULL DAY', 'full_day', 'AM', 'PM', 'CUSTOM HOURS', 'EVENING', 'Night_shift', '', null].map((slot) => bundle.bookingShiftLabel(slot))
  assert.deepEqual(said, ['Full day', 'Full day', 'Morning (AM)', 'Afternoon (PM)', 'Custom hours', 'Evening', 'Night shift', 'Full day', 'Full day'])
})
