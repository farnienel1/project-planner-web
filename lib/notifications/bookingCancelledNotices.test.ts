import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { adoptCurrentOrganization } from '@/lib/canonical'
import { useOperativeStore } from '@/lib/stores/operativeStore'
import { useOrgUserStore } from '@/lib/stores/siteAuditStore'
import { bookingCancelledRows, cancelledBookingInput, notifyBookingCancelled } from './bookingCancelledNotices'
import type { Booking, Project, User } from '@/types'

const user = (id: string, firstName: string, surname: string, permissions: Record<string, boolean>): User =>
  ({ id, email: `${id}@x.test`, firstName, surname, isActive: true, passwordSet: true, isSuperAdmin: false, permissions }) as unknown as User
const users = [
  user('pat', 'Pat', 'Lee', { adminAccess: true }),
  user('mo', 'Mo', 'Khan', { manager: true }),
  user('ada', 'Ada', 'Boss', { adminAccess: true }),
  user('sam', 'Sam', 'Smith', { operativeMode: true }),
]
const booking = { id: 'B1', operativeId: 'OP1', projectId: 'J1', date: new Date('2026-12-22T00:00:00Z'), timeSlot: 'AM', status: 'Confirmed', bookedBy: 'Ada Boss', jobCollection: 'smallWorks' } as unknown as Booking
const input = {
  organizationId: 'ORG',
  removed: { collection: 'bookings' as const, booking },
  job: { id: 'J1', jobNumber: 'C123', siteName: 'Station Rd', managerIds: ['mo'], collection: 'smallWorks' } as unknown as Project,
  actor: users[0],
  users,
  operatives: [{ id: 'OP1', email: 'sam@x.test', firstName: 'Sam', lastName: 'Smith' }],
  managers: [],
  timeZone: 'Europe/London',
  now: new Date('2026-12-21T12:00:00Z'),
}

test('1.138.0 web: the booker (by name on an older booking) and the job manager get the row', () => {
  const rows = bookingCancelledRows(input)
  assert.deepEqual(rows.map((row) => [row.recipientUserId, row.catalogue, row.relatedId]), [['ada', 'smallWorks', 'J1'], ['mo', 'smallWorks', 'J1']])
  assert.equal(rows[0].message, "Pat Lee has cancelled Sam Smith's booking for C123 Station Rd on 22 Dec 2026.")
  assert.deepEqual(bookingCancelledRows({ ...input, now: new Date('2026-12-23T00:30:00Z') }), [])
})

test('1.138.0 web: an office booking has no job', () => {
  const removed = { collection: 'managerSiteBookings' as const, booking: { id: 'M1', userId: 'mo', date: new Date('2026-12-22T00:00:00Z'), timeSlot: 'AM', locationType: 'office', bookedByUserId: 'ada' } as never }
  assert.equal(cancelledBookingInput(removed, 'Europe/London').jobId, '')
  const rows = bookingCancelledRows({ ...input, removed, job: null })
  assert.deepEqual(rows.map((row) => row.recipientUserId), ['ada'])
  assert.match(rows[0].message, /Mo Khan's booking for Office on 22 Dec 2026/)
})

test('1.138.0 web: every users document is passed; the live account of a duplicated email gets the row', () => {
  const leftover = { ...user('mo-old', 'Mo', 'Khan', { adminAccess: true }), email: 'mo@x.test', passwordSet: false } as User
  const rows = bookingCancelledRows({ ...input, users: [leftover, ...users], job: { ...input.job, managerUserIds: ['mo'] } as unknown as Project })
  assert.deepEqual(rows.map((row) => row.recipientUserId), ['ada', 'mo'])
  const source = readFileSync(new URL('./bookingCancelledNotices.ts', import.meta.url), 'utf8')
  assert.match(source, /rosterDocumentsFor\(state, organizationId\)/)
  for (const load of ['loadUsers', 'loadOperatives', 'loadManagers']) assert.match(source, new RegExp(`${load}\\(organizationId\\)`))
  assert.match(source, /loads\.map\(settled\)/, 'a failed or slow load never stops the notice')
})

test('web: a company switched before the delete is confirmed starts no load and leaves the open company\'s lists alone', async () => {
  const office = { collection: 'managerSiteBookings' as const, booking: { id: 'M1', userId: 'mo', date: new Date(), timeSlot: 'AM', locationType: 'office', bookedByUserId: 'ada' } as never }
  const started: string[] = []
  const spy = (name: string) => async (organizationId: string) => void started.push(`${name}:${organizationId}`)
  const usersBefore = useOrgUserStore.getState()
  const rowsBefore = useOperativeStore.getState()
  try {
    useOrgUserStore.setState({ users, rosterLoadedOrgId: 'NEW', rosterDocuments: users, rosterDocumentsOrgId: 'NEW', loadUsers: spy('users') })
    useOperativeStore.setState({ operativesLoadedOrgId: 'NEW', managersLoadedOrgId: 'NEW', loadOperatives: spy('operatives'), loadManagers: spy('managers') })
    const held = [useOrgUserStore.getState(), useOperativeStore.getState()]
    adoptCurrentOrganization('NEW')
    await notifyBookingCancelled('OLD', office)
    assert.deepEqual(started, [])
    assert.equal(useOrgUserStore.getState(), held[0])
    assert.equal(useOperativeStore.getState(), held[1])
    // Still open: the lists the screen had not loaded are loaded.
    adoptCurrentOrganization('OLD')
    await notifyBookingCancelled('OLD', office)
    assert.deepEqual(started, ['users:OLD', 'operatives:OLD', 'managers:OLD'])
  } finally {
    adoptCurrentOrganization('')
    useOrgUserStore.setState(usersBefore, true)
    useOperativeStore.setState(rowsBefore, true)
  }
})

/** Which delete paths tell people, checked in the source (as `dailyOverviewMoveBatch.test.ts`). */
test('1.138.0 web: deletes notify only when this delete did it; moves, bulk removals and undo never do', () => {
  const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')
  for (const path of ['lib/stores/bookingStore.ts', 'lib/stores/managerScheduleStore.ts']) {
    const source = read(path)
    assert.match(source, /if \(result === 'deleted'\) notifyBookingCancelledSoon\(organizationId, removed\)/)
    assert.equal(source.match(/notifyBookingCancelledSoon\(/g)?.length, 2, `${path}: the definition and the delete only`)
  }
  assert.match(read('lib/timesheets/timesheetReviewBookingWrite.ts'), /if \(result === 'deleted'\) \{\s+void notifyBookingDocumentCancelled/)
  assert.match(read('lib/bookings/bookingReplaceWrite.ts'), /notifyBookingCancelled\(organizationId/)
  assert.equal(read('lib/overtime/overtimeData.ts').match(/void notifyBookingDocumentCancelled\(/g)?.length, 2)
  for (const path of ['lib/bookings/removeBookingsOnDelete.ts', 'components/dataHealth/BookingHealthScan.tsx', 'lib/timesheets/timesheetReviewerUndoWrite.ts']) {
    assert.doesNotMatch(read(path), /otifyBooking(Document)?Cancelled/)
  }
})
