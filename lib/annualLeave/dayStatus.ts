import { leaveDayKind, normalizeHolidayStatus } from '@/lib/canonical'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { calendarDayKey } from '@/lib/orgTime/organizationWeek'
import { holidayBookingDayKeys } from '@/lib/annualLeave/holidayDayKeys'
// One document can cover several days (one per request). Its slot applies to every day in it.
import type { HolidayBooking } from '@/types'
import { bookingMatchesPerson, type AnnualLeavePerson } from './annualLeavePerson'

export type AnnualLeaveDayKind =
  | 'none'
  | 'approvedFull'
  | 'approvedHalf'
  | 'pendingFull'
  | 'pendingHalf'

function calendarRecords(bookings: HolidayBooking[], zone: string) {
  return bookings.map((booking) => ({
    id: booking.id,
    ...holidayBookingDayKeys(booking, zone),
    timeSlot: booking.timeSlot,
    status: booking.status,
  }))
}

/**
 * Rulebook 1.23.0 §9 `leaveDayKind`: the record's leave days (`leaveRecordDayKeys`) on the organisation day; full day
 * beats half day and, at the same length, pending beats approved — never the list order. `day` is a calendar cell
 * (midnight on the computer), so it is its own calendar date, never that instant read in the company's zone.
 */
export function getDayKindForBookings(
  day: Date,
  bookings: HolidayBooking[],
  /** Rulebook 1.53.0 (B7): the region's bank holidays — a bank holiday inside a multi-day record is not leave. */
  nonWorkingDayKeys: ReadonlyArray<string> = []
): AnnualLeaveDayKind {
  return getDayKindForBookingsOnDayKey(calendarDayKey(day), bookings, nonWorkingDayKeys)
}

/**
 * The same as `getDayKindForBookings` for a day already given as an organisation day key (a calendar cell's
 * `calendarDayKey`), so a browser in another zone never shifts the day.
 */
export function getDayKindForBookingsOnDayKey(
  dayKey: string,
  bookings: HolidayBooking[],
  nonWorkingDayKeys: ReadonlyArray<string> = []
): AnnualLeaveDayKind {
  const zone = organizationZoneOr()
  return leaveDayKind(calendarRecords(bookings, zone), dayKey, zone, nonWorkingDayKeys).kind
}

export function getDayKindForPerson(
  day: Date,
  allBookings: HolidayBooking[],
  person: AnnualLeavePerson,
  nonWorkingDayKeys: ReadonlyArray<string> = []
): AnnualLeaveDayKind {
  const personBookings = allBookings.filter((b) => bookingMatchesPerson(b, person))
  return getDayKindForBookings(day, personBookings, nonWorkingDayKeys)
}

/** The record behind a calendar cell; `day` is read as in `getDayKindForBookings`. */
export function getBookingForDay(
  day: Date,
  bookings: HolidayBooking[],
  kind: 'approved' | 'pending',
  nonWorkingDayKeys: ReadonlyArray<string> = []
): HolidayBooking | null {
  const zone = organizationZoneOr()
  const ofKind = bookings.filter((booking) => normalizeHolidayStatus(booking.status) === kind)
  const { recordId } = leaveDayKind(calendarRecords(ofKind, zone), calendarDayKey(day), zone, nonWorkingDayKeys)
  return recordId ? ofKind.find((booking) => booking.id === recordId) ?? null : null
}

export function isDayLocked(kind: AnnualLeaveDayKind): boolean {
  return kind === 'approvedFull' || kind === 'pendingFull'
}
