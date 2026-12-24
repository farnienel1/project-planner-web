import { format, isSameDay } from 'date-fns'
import type { HolidayBooking } from '@/types'
import { leaveDaysInRange } from '@/lib/canonical'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { holidayBookingDayKeys } from './holidayDayKeys'

export function formatDayCount(days: number): string {
  const rounded = Math.round(days * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

export function daysLabel(days: number): string {
  return `${formatDayCount(days)} ${days === 1 ? 'day' : 'days'}`
}

/** Allowance days in one record (`leaveDaysInRange`: a multi-day record skips weekends and the bank holidays given). */
export function bookingDayCount(
  booking: HolidayBooking,
  timeZone?: string,
  bankHolidayDayKeys: ReadonlyArray<string> = []
): number {
  const keys = holidayBookingDayKeys(booking, timeZone)
  return leaveDaysInRange({ ...booking, ...keys }, keys, organizationZoneOr(timeZone), bankHolidayDayKeys)
}

/** The calendar years these records touch: the bank holidays a day count needs (`useOrgBankHolidays` `years`). */
export function leaveBookingYears(bookings: ReadonlyArray<Pick<HolidayBooking, 'startDate' | 'endDate'>>): number[] {
  return [...new Set(bookings.flatMap((booking) => [booking.startDate.getFullYear(), booking.endDate.getFullYear()]))].filter(Number.isFinite)
}

export function formatLeaveDate(day: Date): string {
  return format(day, 'EEE d MMM')
}

/**
 * "Mon 8 Dec", or "Mon 8 Dec – Fri 12 Dec · 5 days". `bankHolidayDayKeys` are the region's bank holidays, which are not
 * leave days (rulebook 1.160.0, as the balance counts); null while they load, when no day count is shown.
 */
export function formatLeaveRange(booking: HolidayBooking, bankHolidayDayKeys: ReadonlyArray<string> | null): string {
  if (isSameDay(booking.startDate, booking.endDate)) return formatLeaveDate(booking.startDate)
  const span = `${formatLeaveDate(booking.startDate)} – ${formatLeaveDate(booking.endDate)}`
  return bankHolidayDayKeys ? `${span} · ${daysLabel(bookingDayCount(booking, undefined, bankHolidayDayKeys))}` : span
}
