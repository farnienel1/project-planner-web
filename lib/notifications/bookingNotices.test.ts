import assert from 'node:assert/strict'
import test from 'node:test'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { Booking, User } from '@/types'
import { bookingCreatedRows, managerBookingForNotice } from './bookingNotices'

const person = (id: string) => ({ id, email: `${id}@site.test`, isActive: true, passwordSet: true, firstName: id, surname: 'Test' }) as unknown as User
const users = [person('U-SAM'), person('U-ANN')]
const booked = (id: string) =>
  ({ id, organizationId: 'O', projectId: 'JOB', operativeId: 'U-SAM', date: new Date('2026-12-28T00:00:00Z'), bookedBy: 'Ann Test' }) as Booking
const rows = (bookings: ReadonlyArray<Parameters<typeof bookingCreatedRows>[0][number]['booking']>) =>
  bookingCreatedRows(bookings.map((booking) => ({ booking, job: null, actor: users[1], users, operatives: [], timeZone: 'Europe/London' })))

test('a second booking of the same day and job has a notice of its own', () => {
  const [morning, afternoon, both] = [rows([booked('B-1')]), rows([booked('B-2')]), rows([booked('B-1'), booked('B-2')])]
  assert.deepEqual([morning.length, afternoon.length, both.length], [1, 1, 1])
  assert.equal(new Set([morning[0].id, afternoon[0].id, both[0].id]).size, 3)
  assert.equal(morning[0].message, both[0].message, 'one day is named once')
  assert.equal(rows([booked('B-1')])[0].id, morning[0].id, 'the same save again')
})

test("a manager's booking is told by its own id too", () => {
  const office = (id: string) =>
    managerBookingForNotice({ id, organizationId: 'O', userId: 'U-SAM', date: new Date('2026-12-28T00:00:00Z'), locationType: 'office' } as ManagerSiteBooking, users[1])
  assert.equal(office('M-1').id, 'M-1')
  assert.notEqual(rows([office('M-1')])[0].id, rows([office('M-2')])[0].id)
})
