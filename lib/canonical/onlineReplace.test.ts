import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BOOKING_REPLACE_ALREADY_GONE_MESSAGE,
  BOOKING_REPLACE_CHANGED_MESSAGE,
  BOOKING_REPLACE_NOT_SAVED_MESSAGE,
  BOOKING_REPLACE_NOT_SHOWN_MESSAGE,
  BOOKING_REPLACE_REFUSED_MESSAGE,
  BOOKING_REPLAY_REFUSED_MESSAGE,
  bookingDeleteFingerprint,
  onlineReplaceDecision,
  type OnlineReplaceTarget,
} from './index'

// P712: may a Replace chosen online go on (web `bookingReplaceWrite.ts`, iOS `runReplaceTransaction`, Android).

const ZONE = 'Europe/London'
const live = { operativeId: 'OP-1', projectId: 'JOB-1', date: '2026-11-17T00:00:00Z', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '16:00', status: 'Confirmed' }
const changed = { ...live, workEndTime: '18:00' }
const shown = (collection: string) => bookingDeleteFingerprint({ ...live, collection }, ZONE)
const old = (extra: Partial<OnlineReplaceTarget> = {}): OnlineReplaceTarget => {
  const collection = extra.collection ?? 'bookings'
  return { collection, bookingId: 'OLD1', fingerprint: shown(collection), live, tombstoned: false, ...extra }
}
const fresh = { collection: 'bookings', bookingId: 'NEW1', exists: false, tombstoned: false }
const decide = (replaced: OnlineReplaceTarget[], extra: Partial<Parameters<typeof onlineReplaceDecision>[0]> = {}) =>
  onlineReplaceDecision({ booking: fresh, replaced, timeZone: ZONE, ...extra })

test('P712 onlineReplaceDecision: every replaced booking still as shown → apply, each deleted once', () => {
  const second = old({ collection: 'managerSiteBookings', bookingId: 'OLD2' })
  assert.deepEqual(decide([old(), second, old({ bookingId: 'old1' })]), {
    decision: 'apply',
    deletes: [{ collection: 'bookings', bookingId: 'OLD1' }, { collection: 'managerSiteBookings', bookingId: 'OLD2' }],
    message: null,
  })
})

test('P712: one replaced booking gone or changed refuses the whole Replace, the first in order giving the words', () => {
  const gone = { decision: 'refuseAlreadyGone', deletes: [], message: BOOKING_REPLACE_ALREADY_GONE_MESSAGE }
  const moved = { decision: 'refuseChanged', deletes: [], message: BOOKING_REPLACE_CHANGED_MESSAGE }
  assert.deepEqual(decide([old({ live: null })]), gone)
  assert.deepEqual(decide([old({ tombstoned: true })]), gone)
  assert.deepEqual(decide([old({ live: changed })]), moved)
  assert.deepEqual(decide([old({ live: undefined })]), moved, 'not read is never gone')
  const other = (extra: Partial<OnlineReplaceTarget>) => old({ bookingId: 'OLD2', ...extra })
  assert.deepEqual(decide([old(), other({ live: null })]), gone, 'offline this goes on; online the person decides again')
  assert.deepEqual(decide([old({ live: changed }), other({ live: null })]), moved)
  assert.deepEqual(decide([old({ live: null }), other({ live: changed })]), gone)
})

test('P712 the lost answer: a new booking already there (or already deleted again) is already saved, never refused or written twice', () => {
  const saved = { decision: 'alreadySaved', deletes: [], message: null }
  const after = [old({ live: null, tombstoned: true })]
  assert.deepEqual(decide(after, { booking: { ...fresh, exists: true } }), saved)
  assert.deepEqual(decide(after, { booking: { ...fresh, tombstoned: true } }), saved)
  assert.deepEqual(decide(after, { booking: { ...fresh, exists: true }, mayCreate: false }), saved)
})

test('P712 already saved needs every replaced booking gone: a booking there beside a live one is refused, never told as saved', () => {
  const there = { booking: { ...fresh, exists: true } }
  const unusable = { decision: 'refuseUnusable', deletes: [], message: BOOKING_REPLACE_NOT_SAVED_MESSAGE }
  const gone = old({ live: null, tombstoned: true })
  assert.deepEqual(decide([old()], there), unusable, 'an edit sent without `edit`: both bookings would stay')
  assert.deepEqual(decide([old({ live: changed })], there), unusable)
  assert.deepEqual(decide([gone, old({ bookingId: 'OLD2' })], there), unusable, 'only part gone')
  assert.deepEqual(decide([gone, old({ bookingId: 'OLD2', live: undefined })], there), unusable, 'not read is never gone')
  assert.deepEqual(decide([old()], { booking: { ...fresh, tombstoned: true } }), unusable)
  assert.equal(decide([gone, old({ bookingId: 'OLD2', live: null })], there).decision, 'alreadySaved')
})

test('P712 fails closed: a new booking nobody read is refused, never saved', () => {
  for (const exists of [undefined, null]) {
    const booking = { ...fresh, exists }
    assert.deepEqual(decide([old()], { booking }), { decision: 'refuseUnusable', deletes: [], message: BOOKING_REPLACE_NOT_SAVED_MESSAGE })
    assert.equal(decide([old()], { booking: { ...booking, edit: {} } }).decision, 'refuseBookingGone', 'an edit too')
  }
  assert.equal(decide([old()], { booking: { collection: 'bookings', bookingId: 'NEW1', exists: false } }).decision, 'apply')
})

test('P712 an edit saved with Replace: the booking being there says nothing; the same commit says it was saved', () => {
  const edit = { sentBefore: true, savedBy: 'uid-1', savedAt: '1763366400.120000000' }
  const booking = { ...fresh, exists: true, edit }
  const mine = old({ live: null, tombstoned: true, deletedBy: 'uid-1', deletedAt: '1763366400.120000000' })
  const answer = (b: object, rows: OnlineReplaceTarget[]) => decide(rows, { booking: { ...booking, ...b } }).decision
  assert.equal(answer({}, [old()]), 'apply')
  assert.equal(answer({}, [mine, { ...mine, bookingId: 'OLD2' }]), 'alreadySaved')
  assert.equal(answer({ edit: { ...edit, sentBefore: false } }, [mine]), 'refuseAlreadyGone', 'never sent: removed by something else')
  assert.equal(answer({}, [{ ...mine, deletedBy: 'uid-2' }]), 'refuseAlreadyGone', 'somebody else edited it with the same Replace')
  assert.equal(answer({}, [{ ...mine, deletedAt: '1763366400.120000001' }]), 'refuseAlreadyGone', 'another commit')
  assert.equal(answer({}, [mine, old({ bookingId: 'OLD2' })]), 'refuseAlreadyGone', 'only part gone')
  assert.equal(answer({ edit: { sentBefore: true } }, [{ ...mine, deletedBy: '', deletedAt: '' }]), 'refuseAlreadyGone', 'blank never matches blank')
  assert.deepEqual(decide([mine], { booking: { ...booking, exists: false } }), { decision: 'refuseBookingGone', deletes: [], message: BOOKING_REPLAY_REFUSED_MESSAGE })
  assert.equal(answer({ tombstoned: true }, [old()]), 'refuseBookingGone')
  // An edit that changes no field leaves the booking's own time as it was: the tombstones alone say it.
  const nothing = { edit: { ...edit, savedAt: '1.0', changesNothing: true } }
  assert.equal(answer(nothing, [mine, { ...mine, bookingId: 'OLD2' }]), 'alreadySaved')
  assert.equal(answer({ edit: { ...edit, savedAt: '1.0' } }, [mine]), 'refuseAlreadyGone')
  assert.equal(answer(nothing, [{ ...mine, deletedBy: 'uid-2' }]), 'refuseAlreadyGone')
  assert.equal(answer(nothing, [mine, old({ bookingId: 'OLD2' })]), 'refuseAlreadyGone')
  assert.equal(answer({ edit: { ...nothing.edit, sentBefore: false } }, [mine]), 'refuseAlreadyGone')
})

test('P712 permission: refused after gone and changed, as the security rules refuse; each app keeps its own words for the new booking', () => {
  const refused = { decision: 'refusePermission', deletes: [], message: BOOKING_REPLACE_REFUSED_MESSAGE }
  assert.deepEqual(decide([old({ mayDelete: false })]), refused)
  assert.deepEqual(decide([old()], { mayCreate: false }), refused, 'web')
  const words = 'You can only change bookings on jobs you manage.'
  assert.deepEqual(decide([old()], { mayCreate: false, createRefusedMessage: words }), { ...refused, message: words }, 'iOS')
  assert.equal(decide([old({ mayDelete: false }), old({ bookingId: 'OLD2', live: null })]).decision, 'refuseAlreadyGone')
  assert.equal(decide([old({ mayDelete: null })], { mayCreate: null }).decision, 'apply', 'unknown: the rules decide')
})

test('P712: nothing the person was not shown, and nothing unusable', () => {
  assert.deepEqual(decide([old({ fingerprint: ' ' })]), { decision: 'refuseNotShown', deletes: [], message: BOOKING_REPLACE_NOT_SHOWN_MESSAGE })
  const unusable = { decision: 'refuseUnusable', deletes: [], message: BOOKING_REPLACE_NOT_SAVED_MESSAGE }
  assert.deepEqual(decide([]), unusable)
  assert.deepEqual(decide([old({ bookingId: 'new1' })]), unusable, 'never itself')
  assert.deepEqual(decide([old({ bookingId: 'a/b' })]), unusable)
  assert.deepEqual(decide([old({ collection: 'subcontractorBookings' })]), unusable)
  assert.deepEqual(decide([old()], { booking: { ...fresh, bookingId: '' } }), unusable)
  assert.deepEqual(decide([old()], { booking: null }), unusable)
})

/** What web and iOS each decided in their own code before P712 (web `bookingReplaceWrite.ts` at 1.167.0). */
function before(edit: boolean, exists: boolean, rows: OnlineReplaceTarget[]): string | null {
  if (edit && !exists) return BOOKING_REPLAY_REFUSED_MESSAGE
  for (const row of rows) {
    if (row.live === null || row.tombstoned) return BOOKING_REPLACE_ALREADY_GONE_MESSAGE
    const now = bookingDeleteFingerprint({ ...row.live, collection: row.collection }, ZONE)
    if (!now || now !== row.fingerprint) return BOOKING_REPLACE_CHANGED_MESSAGE
  }
  return null
}

test('P712 old against new: the same answer and words for every mix of up to three replaced bookings', () => {
  const states: Array<Partial<OnlineReplaceTarget>> = [
    {},
    { live: null },
    { live: null, tombstoned: true },
    { tombstoned: true },
    { live: changed },
    { live: { ...live, notes: 'x' } },
    { live: {} },
    { collection: 'managerSiteBookings' },
    { collection: 'managerSiteBookings', live: null },
    { collection: 'managerSiteBookings', live: changed },
  ]
  let compared = 0
  const compare = (rows: OnlineReplaceTarget[]) => {
    for (const edit of [false, true]) {
      for (const exists of edit ? [true, false] : [false]) {
        const now = decide(rows, { booking: { ...fresh, exists, edit: edit ? { sentBefore: false, savedBy: 'uid-1', savedAt: '1.0' } : null } })
        assert.equal(now.message, before(edit, exists, rows), JSON.stringify(rows))
        assert.equal(now.decision === 'apply', now.message === null)
        assert.equal(now.deletes.length, now.message === null ? rows.length : 0)
        compared += 1
      }
    }
  }
  const row = (index: number, position: number) => old({ ...states[index], bookingId: `OLD${position}` })
  states.forEach((_, a) => {
    compare([row(a, 1)])
    states.forEach((__, b) => {
      compare([row(a, 1), row(b, 2)])
      states.forEach((___, c) => compare([row(a, 1), row(b, 2), row(c, 3)]))
    })
  })
  assert.equal(compared, 3330)
})
