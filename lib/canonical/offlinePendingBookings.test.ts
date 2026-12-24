/** Rulebook 1.170.0 §2 (P152, P689): bookings waiting on the phone count when it decides who is free. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { offlinePendingBookingOverlay } from '.'
import { PENDING_QUEUE, PENDING_STORED } from './offlinePendingBookings.samples'

const mine = { organizationId: 'ORG-A', userId: 'U-JO' }
const overlay = (queue: unknown, over: Record<string, unknown> = {}) =>
  offlinePendingBookingOverlay({ stored: PENDING_STORED, queue, collection: 'bookings', ...mine, ...over } as never) as Array<Record<string, unknown>>
const save = (bookingId: string, booking: Record<string, unknown>, over: Record<string, unknown> = {}) =>
  ({ operation: 'save', collection: 'bookings', bookingId, booking, ...mine, ...over })

test('somebody booked with no signal is booked on that phone', () => {
  const rows = overlay([save('NEW', { operativeId: 'SAM', day: '2026-12-28' })])
  assert.deepEqual(rows.map((row) => row.id), ['B1', 'b2', 'B3', 'NEW'])
  assert.equal(rows[3].operativeId, 'SAM')
})

test('an edit takes the place of the stored booking, the newest copy whole, under the id the server uses', () => {
  const rows = overlay([save('B2', { operativeId: 'SAM', note: 'first' }), save('B2', { operativeId: 'KIM' })])
  assert.deepEqual(rows.filter((row) => row.id === 'b2'), [{ id: 'b2', operativeId: 'KIM' }])
  assert.equal(rows.length, 3)
})

test('a delete and a Replace take bookings out, and a booking queued both ways is gone', () => {
  assert.deepEqual(overlay([{ operation: 'delete', collection: 'bookings', bookingId: 'b1', ...mine }]).map((row) => row.id), ['b2', 'B3'])
  const replace = {
    ...save('NEW', { operativeId: 'SAM' }), operation: 'replace',
    replaced: [{ collection: 'bookings', bookingId: 'B1' }, { collection: 'managerSiteBookings', bookingId: 'B3' }, { collection: 'bookings', bookingId: 'NEVER-SENT' }],
  }
  assert.deepEqual(overlay([save('NEVER-SENT', { operativeId: 'SAM' }), replace]).map((row) => row.id), ['b2', 'B3', 'NEW'])
  assert.deepEqual(
    overlay([replace], { stored: [{ id: 'M1' }, { id: 'B3' }], collection: 'managerSiteBookings' }).map((row) => row.id),
    ['M1']
  )
})

test('another company, another account and another collection never count; an item with no account does', () => {
  const booking = { operativeId: 'SAM' }
  const others = [
    save('X1', booking, { organizationId: 'ORG-B' }), save('X2', booking, { userId: 'U-AL' }), save('X3', booking, { collection: 'managerSiteBookings' }),
    { operation: 'delete', collection: 'bookings', bookingId: 'B1', organizationId: 'ORG-A', userId: 'U-AL' },
  ]
  assert.deepEqual(overlay(others), PENDING_STORED)
  assert.equal(overlay([save('OLD', booking, { userId: null })]).length, 4)
  assert.equal(overlay([save('X2', booking, { userId: 'U-AL' })], { userId: null }).length, 4)
  assert.deepEqual(overlay([save('X1', booking, { organizationId: '' })], { organizationId: '' }), PENDING_STORED)
})

test('nothing usable leaves the stored rows as they are, and neither list is changed', () => {
  const before = JSON.stringify([PENDING_STORED, PENDING_QUEUE])
  for (const queue of [null, undefined, [], [null], [save('', {})], [save('N', null as never)], [{ operation: 'leaveCreate', ...mine }]])
    assert.deepEqual(overlay(queue), PENDING_STORED)
  assert.deepEqual(overlay([save('N', { a: 1 })], { stored: null }), [{ a: 1, id: 'N' }])
  overlay(PENDING_QUEUE)
  assert.equal(JSON.stringify([PENDING_STORED, PENDING_QUEUE]), before)
})
