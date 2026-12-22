import assert from 'node:assert/strict'
import test from 'node:test'
import * as R from './index'
import * as bundle from './bundleEntry'

const role = (over: Partial<R.StaffAccountRole> = {}): R.StaffAccountRole => ({
  isOperativeMode: false,
  isManager: false,
  isAdmin: false,
  isSuperAdmin: false,
  ...over,
} as R.StaffAccountRole)
const person = (id: string, name: string, over: Record<string, unknown> = {}) => {
  const [firstName, surname] = name.split(' ')
  return { id, email: `${id.toLowerCase()}@site.test`, firstName, surname, isActive: true, passwordSet: true, role: role({ isManager: true }), ...over }
}
const PAT = person('UID-PAT', 'Pat Lee')
const SAM = person('UID-SAM', 'Sam Smith', { role: role({ isOperativeMode: true }) })
const MO = person('UID-MO', 'Mo Khan')
const ADA = person('UID-ADA', 'Ada Boss', { role: role({ isAdmin: true }) })
const roster = [PAT, SAM, MO, ADA]
const operatives = [{ id: 'OP-SAM', email: 'UID-SAM@site.test', firstName: 'Sam', lastName: 'Smith' }]
const job = { id: 'job-1', jobNumber: 'C123', siteName: 'Station Rd', collection: 'projects', managerIds: ['UID-MO'] }
const booking = { id: 'b-1', collection: 'bookings', personId: 'OP-SAM', dayKey: '2026-12-22', status: 'Confirmed', bookedBy: 'Ada Boss' }
const base = { booking, job, actor: PAT, roster, operatives, managers: [], todayDayKey: '2026-12-22' }
const to = (input: Parameters<typeof R.bookingCancelledNotices>[0]) => R.bookingCancelledNotices(input).map((row) => row.recipientUserId)

test('1.138.0 booking cancelled: the booker and the job managers, in the owner\'s words', () => {
  const rows = R.bookingCancelledNotices(base)
  assert.deepEqual(rows.map((row) => row.recipientUserId), ['UID-ADA', 'UID-MO'])
  assert.deepEqual(rows[0], {
    recipientUserId: 'UID-ADA',
    id: R.notificationDocumentId('bookingCancelled|B-1|UID-ADA'),
    type: 'booking_cancelled',
    title: 'Booking cancelled',
    message: "Pat Lee has cancelled Sam Smith's booking for C123 Station Rd on 22 Dec 2026.",
    dayKey: '2026-12-22',
    relatedId: 'job-1',
    catalogue: 'projects',
  })
  // A person cancelling their own booking, filed under any of their ids.
  const own = R.bookingCancelledNotices({ ...base, booking: { ...booking, personId: 'uid-pat' } })
  assert.equal(own[0].message, 'Pat Lee has cancelled their booking for C123 Station Rd on 22 Dec 2026.')
  assert.equal(R.bookingCancelledNotices({ ...base, actor: SAM })[0].message, 'Sam Smith has cancelled their booking for C123 Station Rd on 22 Dec 2026.')
  // The Operatives list name wins; nobody known reads "a booking".
  assert.match(R.bookingCancelledNotices({ ...base, operatives: [{ ...operatives[0], firstName: 'Sammy' }] })[0].message, /Sammy Smith's booking/)
  assert.match(R.bookingCancelledNotices({ ...base, booking: { ...booking, personId: 'GONE' } })[0].message, /has cancelled a booking for/)
})

test('1.138.0 booking cancelled: one row each, never the person who deleted it', () => {
  assert.deepEqual(to({ ...base, booking: { ...booking, bookedByUserId: 'UID-MO' } }), ['UID-MO'])
  assert.deepEqual(to({ ...base, actor: MO }), ['UID-ADA'])
  // The actor under a former id, and under another users document on their email.
  assert.deepEqual(to({ ...base, actor: { ...MO, formerUserIds: ['OLD-MO'] }, job: { ...job, managerIds: ['old-mo'] }, roster: [PAT, SAM, { ...MO, formerUserIds: ['OLD-MO'] }, ADA] }), ['UID-ADA'])
  const twin = person('UID-MO-2', 'Mo Khan', { email: MO.email, passwordSet: false })
  assert.deepEqual(to({ ...base, actor: MO, job: { ...job, managerIds: ['UID-MO-2'] }, roster: [...roster, twin] }), ['UID-ADA'])
  // Two manager ids of one person, a user: prefix and a managers row: one row.
  assert.deepEqual(
    to({ ...base, job: { ...job, managerIds: ['user:UID-MO', 'uid-mo', 'MGR-ROW', R.stableManagerId('MGR-2')] }, managers: [{ id: 'MGR-ROW', email: MO.email }, { id: 'MGR-2', email: MO.email }] }),
    ['UID-ADA', 'UID-MO']
  )
  assert.deepEqual(to({ ...base, alreadyNotifiedUserIds: ['uid-ada'] }), ['UID-MO'])
})

test('1.138.0 booking cancelled: who booked it', () => {
  const none = { ...job, managerIds: [] }
  assert.deepEqual(to({ ...base, job: none, booking: { ...booking, bookedByUserId: 'UID-MO' } }), ['UID-MO'], 'the stored account wins over the name')
  assert.deepEqual(to({ ...base, job: none, booking: { ...booking, bookedBy: 'uid-ada' } }), ['UID-ADA'], 'an older booking storing an id')
  assert.deepEqual(to({ ...base, job: none, booking: { ...booking, bookedBy: 'UID-ADA@site.test' } }), ['UID-ADA'], 'an email')
  assert.deepEqual(to({ ...base, job: none, booking: { ...booking, bookedBy: ' ada   BOSS ' } }), ['UID-ADA'], 'a name')
  assert.deepEqual(to({ ...base, job: none, roster: [...roster, person('UID-ADA-9', 'Ada Boss')] }), [], 'two people with that name: nobody')
  assert.deepEqual(to({ ...base, job: none, roster: [...roster, person('UID-ADA-2', 'Ada Boss', { email: ADA.email, passwordSet: false })] }), ['UID-ADA'], 'two documents of one person')
  assert.deepEqual(to({ ...base, job: none, booking: { ...booking, bookedBy: 'Unknown User' } }), [])
  // An inactive person with the name makes it ambiguous; a ghost never books, so it does not.
  assert.deepEqual(to({ ...base, job: none, roster: [...roster, person('UID-ADA-9', 'Ada Boss', { isActive: false })] }), [])
  assert.deepEqual(to({ ...base, job: none, roster: [...roster, person('GHOST', 'Ada Boss', { email: '', ghost: true, passwordSet: false })] }), ['UID-ADA'])
  // No fallback to the name when the stored account has left.
  assert.deepEqual(to({ ...base, job: none, booking: { ...booking, bookedByUserId: 'GONE' } }), [])
})

test('1.138.0 booking cancelled: never an inactive person, a ghost, or a former manager; no admin fallback', () => {
  assert.deepEqual(to({ ...base, roster: [PAT, SAM, { ...MO, isActive: false }, { ...ADA, isActive: false }] }), [])
  assert.deepEqual(to({ ...base, roster: [PAT, SAM, { ...MO, ghost: true }, ADA] }), ['UID-ADA'])
  assert.deepEqual(to({ ...base, roster: [PAT, SAM, { ...MO, role: role({ isOperativeMode: true }) }, ADA] }), ['UID-ADA'])
  assert.deepEqual(to({ ...base, job: { ...job, managerIds: [] }, booking: { ...booking, bookedBy: '' } }), [])
  assert.deepEqual(to({ ...base, roster: [] }), [])
})

test('1.138.0 booking cancelled: a leftover document on the same email never takes the notice', () => {
  const live = person('UID-MO', 'Mo Khan')
  for (const passwordSet of [false, true]) {
    // The leftover admin copy comes first in the roster, never signed up, then signed up as well.
    const leftover = person('UID-MO-OLD', 'Mo Khan', { email: live.email, passwordSet, role: role({ isAdmin: true }) })
    const docs = [leftover, PAT, SAM, live, ADA]
    const none = { ...job, managerIds: [] }
    assert.deepEqual(to({ ...base, roster: docs, job: none, booking: { ...booking, bookedByUserId: 'uid-mo' } }), ['UID-MO'], 'booker')
    assert.deepEqual(to({ ...base, roster: docs, job: none, booking: { ...booking, bookedBy: 'UID-MO' } }), ['UID-MO'], 'an id in bookedBy')
    // Both stored on the job, and he booked it: one row, on the account that signed in.
    const managed = { ...job, managerIds: ['UID-MO-OLD'], managerUserIds: ['UID-MO'] }
    assert.deepEqual(to({ ...base, roster: docs, job: managed, booking: { ...booking, bookedBy: '' } }), ['UID-MO'], 'manager')
    assert.deepEqual(to({ ...base, roster: docs, job: managed, booking: { ...booking, bookedByUserId: 'UID-MO' } }), ['UID-MO'])
    // Never him when he deleted it, or was already told, under either document.
    assert.deepEqual(to({ ...base, roster: docs, job: managed, actor: live }), ['UID-ADA'])
    assert.deepEqual(to({ ...base, roster: docs, job: managed, alreadyNotifiedUserIds: ['UID-MO-OLD'] }), ['UID-ADA'])
  }
  // An inactive exact match gives way to the person's live account.
  const gone = person('UID-MO-OLD', 'Mo Khan', { email: live.email, isActive: false })
  assert.deepEqual(to({ ...base, roster: [gone, PAT, live], job: null, booking: { ...booking, bookedByUserId: 'UID-MO-OLD' } }), ['UID-MO'])
})

test('1.138.0 booking cancelled: off a job, past days, statuses and retries', () => {
  const office = { id: 'm-1', collection: 'managerSiteBookings', personId: 'UID-SAM', dayKey: '2026-12-23', locationType: 'working_from_home', bookedByUserId: 'UID-ADA' }
  const row = R.bookingCancelledNotices({ ...base, job: null, booking: office })[0]
  assert.equal(row.message, "Pat Lee has cancelled Sam Smith's booking for Working from home on 23 Dec 2026.")
  assert.equal(row.relatedId, null)
  assert.equal(row.catalogue, null)
  assert.match(R.bookingCancelledNotices({ ...base, job: null, booking: { ...office, locationType: 'custom', customLocationName: 'Depot' } })[0].message, /for Depot on/)
  assert.deepEqual(to({ ...base, todayDayKey: '2026-12-23' }), [], 'a past day: tidying history')
  assert.deepEqual(to({ ...base, booking: { ...booking, status: 'Cancelled' } }), [])
  assert.deepEqual(to({ ...base, booking: { ...booking, dayKey: '' } }), [])
  assert.deepEqual(
    R.bookingCancelledNotices(base).map((r) => r.id),
    R.bookingCancelledNotices({ ...base, booking: { ...booking, id: 'B-1' } }).map((r) => r.id)
  )
  assert.equal(typeof bundle.bookingCancelledNotices, 'function')
  assert.equal(typeof bundle.bookingCancelledRecipients, 'function')
})

test('1.138.0 booking cancelled: the toggle is on by default, staff only, and stops the push only', () => {
  const saved = R.parseUserNotificationPreferences({ bookedOntoJob: false })
  assert.equal(saved.bookingCancelled, true, 'saved preferences without the key read as on')
  assert.equal(R.devicePushAllowed(saved, 'booking_cancelled'), true)
  const off = R.parseUserNotificationPreferences({ bookingCancelled: false })
  assert.equal(R.devicePushAllowed(off, 'booking_cancelled'), false)
  assert.equal(R.notificationShowsInInbox(off, 'booking_cancelled'), true)
  assert.ok(R.visibleNotificationPreferenceKeys({ role: role({ isManager: true }) }).includes('bookingCancelled'))
  assert.ok(!R.visibleNotificationPreferenceKeys({ role: role({ isOperativeMode: true }) }).includes('bookingCancelled'))
  assert.deepEqual(R.notificationPreferenceCopy('bookingCancelled'), { label: 'Booking cancelled', description: 'When a booking you made, or one on a job you manage, is cancelled.' })
  assert.equal(R.notificationDeliversDevicePush('booking_cancelled'), true)
  assert.equal(R.notificationRelatedIdFor('booking_cancelled', 'job-1'), 'job-1')
  assert.ok(R.notificationCatalogRow('booking_cancelled'))
  const day = { relatedId: 'job-1', dayKey: '2026-12-22', catalogue: 'projects' as const, role: 'manager' as const }
  assert.deepEqual(R.notificationDestination({ type: 'booking_cancelled', ...day }), R.notificationDestination({ type: 'booking_created', ...day }))
})

test('1.138.0 bookedByUserId: read and written only when given, never rewritten on an edit', () => {
  const input = { id: 'B', operativeId: 'O', projectId: 'P', dateMs: 1765670400000, timeSlot: 'AM', status: 'Confirmed', bookedBy: 'Ada Boss', createdAtMs: 1, updatedAtMs: 1 }
  const plain = R.bookingWriteFields(input)
  assert.ok(plain.ok && !('bookedByUserId' in plain.fields))
  const written = R.bookingWriteFields({ ...input, bookedByUserId: ' UID-ADA ' })
  assert.ok(written.ok && written.fields.bookedByUserId === 'UID-ADA')
  const read = R.parseBookingDocument('B', { ...(written.ok ? written.fields : {}) })
  assert.ok(read.ok && read.booking.bookedByUserId === 'UID-ADA')
  const site = { id: 'M', organizationId: 'ORG', userId: 'U', dateMs: 1765670400000, createdAtMs: 1, timeSlot: 'AM', locationType: 'office' }
  const siteDoc = R.managerSiteBookingCreateDocument({ ...site, bookedByUserId: 'UID-ADA' })
  assert.ok(siteDoc.ok && siteDoc.set.bookedByUserId === 'UID-ADA')
  const without = R.managerSiteBookingCreateDocument(site)
  assert.ok(without.ok && !('bookedByUserId' in without.set))
  const siteRead = R.parseManagerSiteBookingDocument('M', { ...(siteDoc.ok ? siteDoc.set : {}) })
  assert.ok(siteRead.ok && siteRead.booking.bookedByUserId === 'UID-ADA')
  const stored = { ...(written.ok ? written.fields : {}) }
  const edit = R.bookingUpdateWriteFields(stored, { ...stored, notes: 'x', bookedByUserId: 'UID-PAT' })
  assert.ok(!('bookedByUserId' in edit.set) && !edit.remove.includes('bookedByUserId'))
  const siteStored = { ...(siteDoc.ok ? siteDoc.set : {}) }
  const siteEdit = R.managerSiteBookingUpdateWriteFields(siteStored, { ...siteStored, timeSlot: 'PM', bookedByUserId: 'UID-PAT' })
  assert.ok(!('bookedByUserId' in siteEdit.set) && !siteEdit.remove.includes('bookedByUserId'))
})
