/** Which rows the schedule and audit screens show comes from the shared rules both phones use (1.166.0, F17, F20, F22). */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import type { HolidayBooking, User } from '@/types'
import { bookingOccupiesDay, normalizeDocumentId } from '@/lib/canonical'
import { samePersonIds } from '@/lib/staff/userRosterUtils'
import { myScheduleLeaveRecords } from './myScheduleLeave'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..')
/** A source file with its white space folded, so a reformat does not matter. */
const read = (file: string) => readFileSync(path.join(ROOT, file), 'utf8').replace(/\s+/g, ' ')

test('F20: the job week grid and both My Schedules show a booking that occupies its day', () => {
  assert.deepEqual(
    ['Confirmed', 'Tentative', 'Completed', 'Cancelled'].filter((status) => bookingOccupiesDay(status)),
    ['Confirmed', 'Tentative', 'Completed']
  )
  const grid = read('components/projects/scheduling/ProjectScheduleWeekOverview.tsx')
  assert.match(grid, /bookings\.filter\(\(b\) => idsMatch\(b\.projectId, project\.id\) && bookingOccupiesDay\(b\.status\)\)/)
  assert.match(grid, /\.filter\(\(parsed\) => idsMatch\(parsed\.projectId, project\.id\) && bookingOccupiesDay\(parsed\.status\)\)/)
  const page = read('app/dashboard/my-schedule/page.tsx')
  assert.match(page, /bookings\.filter\(\(b\) => ids\.has\([^;]*\) && bookingOccupiesDay\(b\.status\)\)/)
  assert.match(page, /= myLabourBookings \.filter\(\(booking\) => bookingOccupiesDay\(booking\.status\)\) \.map\(assignedRow\)/)
  assert.doesNotMatch(page, /'Cancelled'|'Completed'|normalizeBookingStatus/)
})

test('F22: both My Schedules read leave kept under the person’s second record', () => {
  const me = { id: 'live-uid', email: 'sam@test.com' } as User
  const users = [me, { id: 'OLD-INVITE', email: 'Sam@test.com' } as User, { id: 'other', email: 'x@test.com' } as User]
  const leave = [{ id: 'a', userId: 'old-invite' }, { id: 'b', userId: 'kept-alias' }, { id: 'c', userId: 'other' }] as HolidayBooking[]
  const ids = [...samePersonIds(me.id, users, { 'kept-alias': 'live-uid' })]
  assert.deepEqual(myScheduleLeaveRecords(me, leave, [], ids).map((row) => row.id), ['a', 'b'])
  assert.deepEqual(myScheduleLeaveRecords(me, leave, []), [])
  for (const file of ['ScheduleScreen', 'MyScheduleSelfBookingScreen'])
    assert.match(read(`components/schedule/${file}.tsx`), /myScheduleLeaveRecords\(authUser, holidayBookings, rosterOperatives, \[ ?\.\.\.samePersonIds\(/, file)
})

test('F17: an audit saved under the job id in capitals belongs to the job', () => {
  const id = '5f1c0e0a-8b1d-4c52-9a39-0d6f3b2a7c11'
  assert.equal(normalizeDocumentId(id.toUpperCase()), normalizeDocumentId(id))
  for (const file of ['components/projects/features/ProjectDeadlinesSection.tsx', 'components/site-audit/SiteAuditScreen.tsx']) {
    const source = read(file)
    assert.doesNotMatch(source, /(audit|a)\.projectId ===|=== audit\.projectId/, file)
    assert.match(source, /normalizeDocumentId\((audit|a)\.projectId\)/, file)
  }
})
