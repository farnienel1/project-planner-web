/** My Schedule of an operative invited lately: nobody has saved a qualification for them, so they have no `operatives` row. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { bookingIdsForAccount } from '../canonical'

test('their bookings stand under their own id, with or without a row', () => {
  const ed = { id: 'ED-1', email: 'ed@x.test', formerIds: [], aliasIds: [] }
  assert.deepEqual(bookingIdsForAccount(ed, []).map((id) => id.toLowerCase()), ['ed-1'])
})

test('the page shows those days: it never asks for a row, and only waits while the list is on its way', () => {
  const page = readFileSync(new URL('../../app/dashboard/my-schedule/page.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(page, /not linked to an operative/)
  assert.match(page, /if \(withoutRow && !listAnswered\(operativesLoadedOrgId, organization\.id, rosterError\)\) return <LoadingSpinner \/>/)
  // Days booked under a row that could not be read are said to be missing.
  assert.match(page, /\|\| \(withoutRow && rosterError\)/)
})
