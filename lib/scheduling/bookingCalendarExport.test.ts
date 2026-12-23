/** P430: web's plumbing only — the stored rows as the rulebook takes them, and the compose links. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_PAYROLL_POLICY, scheduleCalendarEvents, scheduleCalendarPackedEvent } from '@/lib/canonical'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { Booking } from '@/types'
import {
  calendarLabourRows,
  calendarManagerRows,
  googleCalendarEventUrl,
  outlookWebEventUrl,
} from '@/lib/scheduling/bookingCalendarExport'

const LONDON = 'Europe/London'
const booking = {
  id: 'B1',
  date: new Date('2026-06-21T23:00:00.000Z'),
  timeSlot: 'CUSTOM_HOURS',
  workStartTime: '22:00',
  workEndTime: '06:00',
  status: 'Confirmed',
  projectId: 'J1',
  operativeId: 'o',
  notes: 'Gate code 1234',
} as unknown as Booking
const managerBooking = {
  id: 'M1',
  date: new Date('2026-06-22T23:00:00.000Z'),
  timeSlot: 'AM',
  locationType: 'office',
  userId: 'u',
} as unknown as ManagerSiteBooking

test('P430 web: links open at the company’s time whatever the browser’s zone, with no notes', () => {
  const before = process.env.TZ
  try {
    for (const zone of ['Europe/London', 'America/New_York', 'Asia/Tokyo']) {
      process.env.TZ = zone
      const { events } = scheduleCalendarEvents({
        labour: calendarLabourRows([booking]),
        managerSchedule: calendarManagerRows([managerBooking]),
        places: [{ id: 'J1', jobNumber: 'C1', siteName: 'Yard' }],
        policyState: DEFAULT_PAYROLL_POLICY,
        timeZone: LONDON,
        weekDayKey: '2026-06-22',
      })
      assert.deepEqual(events.map((event) => [event.id, event.dayKey]), [['B1', '2026-06-22'], ['M1', '2026-06-23']])
      const event = scheduleCalendarPackedEvent({ events: events.slice(0, 1) })!
      const google = new URL(googleCalendarEventUrl(event)).searchParams
      assert.equal(google.get('text'), 'C1 Yard – 22:00–06:00')
      assert.equal(google.get('dates'), '20260622T210000Z/20260623T050000Z')
      assert.equal(google.get('ctz'), LONDON)
      assert.equal(google.get('details'), null)
      const outlook = new URL(outlookWebEventUrl(event)).searchParams
      assert.deepEqual([outlook.get('startdt'), outlook.get('enddt')], ['2026-06-22T21:00:00.000Z', '2026-06-23T05:00:00.000Z'])
      assert.equal(outlook.get('body'), null)
    }
  } finally {
    if (before === undefined) delete process.env.TZ
    else process.env.TZ = before
  }
})
