/**
 * Web glue for a person's own leave lists (rulebook 1.144.0 §9 `leaveRowsForPerson`): which bookings are upcoming (by
 * month), waiting for an answer, and declined. No rule lives here.
 */
import { leaveRowsForPerson } from '@/lib/canonical'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { dayKeyInZone } from '@/lib/orgTime/zoneTime'
import type { HolidayBooking } from '@/types'
import { holidayBookingDayKeys } from './holidayDayKeys'

export function ownLeaveLists(
  bookings: HolidayBooking[],
  timeZone?: string | null,
  now: Date = new Date(),
  /** The region's bank holidays: not leave days, as in the balance (rulebook 1.160.0). */
  bankHolidayDayKeys: ReadonlyArray<string> = []
) {
  const zone = organizationZoneOr(timeZone)
  const rows = leaveRowsForPerson({
    records: bookings.map((booking) => ({ ...booking, ...holidayBookingDayKeys(booking, zone), startMs: booking.startDate.getTime() })),
    todayDayKey: dayKeyInZone(now, zone),
    timeZone: zone,
    nonWorkingDayKeys: bankHolidayDayKeys,
  })
  const byId = new Map(bookings.map((booking) => [booking.id, booking]))
  const pick = (ids: string[]) => ids.flatMap((id) => byId.get(id) ?? [])
  return {
    months: rows.months.map((month) => ({ label: month.label, daysText: month.daysText, rows: pick(month.rowIds) })),
    awaiting: pick(rows.requests.map((row) => row.id)),
    declined: pick(rows.declined.map((row) => row.id)),
  }
}
