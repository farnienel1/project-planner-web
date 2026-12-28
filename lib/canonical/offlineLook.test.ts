/** Rulebook 1.203.3 §2 (P971): a booking made and then deleted without a signal does not come back. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { bookingDeleteFingerprint, offlineDeleteReplayDecision, offlineLookIsFinal, offlineReplaceReplayDecision, OFFLINE_DELETE_REPLAY_DECISIONS, OFFLINE_REPLACE_REPLAY_DECISIONS } from '.'

const zone = 'Europe/London'
const booking = { operativeId: 'SAM', projectId: 'P1', dayKey: '2026-12-29', timeSlot: 'FULL_DAY' }
const fingerprint = bookingDeleteFingerprint({ ...booking, collection: 'bookings' }, zone)
const waiting = { bookingId: 'B1', collection: 'bookings', fingerprint, createdOffline: false }

test('a delete looks again until the create Firestore still held has landed, then deletes it', () => {
  // The first look: Firestore has not sent the create yet.
  const early = offlineDeleteReplayDecision({ queued: waiting, live: null, timeZone: zone })
  assert.equal(early, 'alreadyGone')
  assert.equal(offlineLookIsFinal({ decision: early, missingWithoutTombstone: true, ownWritesLanded: false }), false)
  // The next look: it is there, and is deleted with its tombstone.
  const later = offlineDeleteReplayDecision({ queued: waiting, live: booking, timeZone: zone })
  assert.equal(later, 'apply')
  assert.equal(offlineLookIsFinal({ decision: later, missingWithoutTombstone: false, ownWritesLanded: true }), true)
})

test('the stored fingerprint is that of what Firestore was last given: the own edit on its way is no change by somebody else', () => {
  const edited = { ...booking, notes: 'gate 2' }
  const queued = { ...waiting, fingerprint: bookingDeleteFingerprint({ ...edited, collection: 'bookings' }, zone) }
  // The server still has the booking as it was before the phone's own edit.
  const early = offlineDeleteReplayDecision({ queued, live: booking, timeZone: zone })
  assert.equal(early, 'refuseChanged')
  assert.equal(offlineLookIsFinal({ decision: early, missingWithoutTombstone: false, ownWritesLanded: false }), false)
  assert.equal(offlineDeleteReplayDecision({ queued, live: edited, timeZone: zone }), 'apply')
  // No fingerprint at all refuses for good: a booking only Firestore holds needs the one it was given.
  assert.equal(offlineDeleteReplayDecision({ queued: { ...waiting, fingerprint: '' }, live: booking, timeZone: zone }), 'refuseChanged')
})

test('a create the server refused never lands: the delete ends quietly once the own writes have an answer', () => {
  const decision = offlineDeleteReplayDecision({ queued: waiting, live: null, timeZone: zone })
  assert.equal(offlineLookIsFinal({ decision, missingWithoutTombstone: true, ownWritesLanded: true }), true)
})

test('a create never given to Firestore: nothing is sent, at once', () => {
  const decision = offlineDeleteReplayDecision({ queued: { ...waiting, createdOffline: true }, live: null, timeZone: zone })
  assert.equal(decision, 'dropLocal')
  assert.equal(offlineLookIsFinal({ decision, missingWithoutTombstone: true, ownWritesLanded: false }), true)
})

test('a Replace of two bookings waits while one of them is still on its way', () => {
  const second = { ...waiting, bookingId: 'B2' }
  const replay = (live: typeof booking | null) =>
    offlineReplaceReplayDecision({
      queued: { booking: { bookingId: 'NEW', collection: 'bookings' }, replaced: [waiting, second] },
      newBooking: { exists: false },
      replaced: [{ bookingId: 'B1', collection: 'bookings', live: booking }, { bookingId: 'B2', collection: 'bookings', live }],
      timeZone: zone,
    })
  const early = replay(null)
  assert.equal(early.decision, 'apply')
  assert.deepEqual(early.deletes.map((row) => row.bookingId), ['B1'], 'B2 would stay on the schedule beside the new booking')
  assert.equal(offlineLookIsFinal({ decision: early.decision, missingWithoutTombstone: true, ownWritesLanded: false }), false)
  assert.deepEqual(replay(booking).deletes.map((row) => row.bookingId), ['B1', 'B2'])
})

test('once the own writes have landed every answer is final, and every answer has a rule of its own before that', () => {
  const all = [...new Set([...OFFLINE_DELETE_REPLAY_DECISIONS, ...OFFLINE_REPLACE_REPLAY_DECISIONS])]
  for (const decision of all) assert.equal(offlineLookIsFinal({ decision, missingWithoutTombstone: true, ownWritesLanded: true }), true, decision)
  const before = (missingWithoutTombstone: boolean) => all.filter((decision) => offlineLookIsFinal({ decision, missingWithoutTombstone, ownWritesLanded: false })).sort()
  assert.deepEqual(before(false), ['alreadyApplied', 'alreadyGone', 'apply', 'createOnly', 'dropLocal', 'refusePermission'])
  assert.deepEqual(before(true), ['alreadyApplied', 'dropLocal', 'refusePermission'])
  assert.equal(offlineLookIsFinal({ decision: 'later' as never, missingWithoutTombstone: false, ownWritesLanded: false }), false)
})
