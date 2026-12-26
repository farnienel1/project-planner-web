/**
 * Two people on one booking or one leave record (rulebook §1 "Never re-save what you didn't change"): a form that stood
 * open while somebody else saved sends only what was changed in it. The leave store on the in-memory Firestore; the
 * booking sheet by its source, because it is drawn only in a browser.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { FakeTimestamp, loadWithFakeFirestore, resetFirestore, store, writes } from '../testing/firestoreFake.ts'

const { useHolidayStore: leave } = loadWithFakeFirestore<typeof import('./holidayStore.ts')>('../stores/holidayStore.ts')

const ORG = 'ORG-1'
const PATH = `organizations/${ORG}/holidayBookings/H1`
const day = new Date('2026-12-30T00:00:00Z')
const opened = { id: 'H1', organizationId: ORG, userId: 'U1', startDate: day, endDate: day, status: 'approved', timeSlot: 'AM', createdAt: day, updatedAt: day } as const
const written = () => {
  const { updatedAt: _at, updatedBy: _by, updatedFrom: _from, ...rest } = writes[0].data as Record<string, unknown>
  return rest
}
const start = (now: Record<string, unknown>) => {
  resetFirestore({ [PATH]: { ...opened, startDate: new FakeTimestamp(day.getTime()), endDate: new FakeTimestamp(day.getTime()) } })
  leave.setState({ bookings: [{ ...opened, ...now }] as never })
}

test('a day part changed on the page leaves a cancellation that was asked for meanwhile', async () => {
  const asked = new Date('2026-12-26T10:00:00Z')
  start({ cancellationRequestedAt: asked, cancellationRequestedByUserId: 'U1' })
  await leave.getState().saveBooking(ORG, { ...opened, timeSlot: 'FULL DAY', updatedAt: new Date() } as never, opened as never)
  assert.deepEqual(written(), { timeSlot: 'FULL DAY' })
  assert.equal(store.get(PATH)?.timeSlot, 'FULL DAY')
})

test('asking to cancel leaves the day part somebody changed meanwhile', async () => {
  start({ timeSlot: 'PM' })
  await leave.getState().requestCancellation(ORG, opened as never, 'U1')
  assert.deepEqual(Object.keys(written()).sort(), ['cancellationRequestedAt', 'cancellationRequestedByUserId'])
})

test('Edit booking sends the note and the overtime rate only when they were changed, against the booking as it was opened', () => {
  const sheet = readFileSync(new URL('../../components/schedule/BookingEditSheet.tsx', import.meta.url), 'utf8')
  assert.match(sheet, /const \[booking\] = useState\(liveBooking\)/)
  assert.equal(sheet.match(/liveBooking/g)?.length, 2)
  assert.match(sheet, /\.\.\.\(isNew \|\| notes !== \(booking\.notes \|\| ''\) \? \{ notes \} : \{\}\),/)
  assert.match(sheet, /\.\.\.\(overtimeRate !== storedRate \? \{ otMultiplierOverride: overtimeRate \} : \{\}\),/)
})
