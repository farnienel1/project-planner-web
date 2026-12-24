import { format } from 'date-fns'
import type { HolidayBooking } from '@/types'
import { leaveDaysInRange } from '@/lib/canonical'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import { calendarDateOfKey } from '@/lib/orgTime/organizationWeek'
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
export function leaveBookingYears(bookings: ReadonlyArray<Parameters<typeof holidayBookingDayKeys>[0]>): number[] {
  const years = bookings.flatMap((booking) => {
    const { startDayKey, endDayKey } = holidayBookingDayKeys(booking)
    return [startDayKey, endDayKey].filter(Boolean).map((key) => Number(key.slice(0, 4)))
  })
  return [...new Set(years)].filter(Number.isFinite)
}

/** A calendar date (a tapped cell) as "Mon 8 Dec". A stored leave day is `formatLeaveDayKey` of its day key. */
export function formatLeaveDate(day: Date): string {
  return format(day, 'EEE d MMM')
}

/** The same for a stored leave day, given as its company day key (`holidayBookingDayKeys`). */
export function formatLeaveDayKey(dayKey: string): string {
  return formatLeaveDate(calendarDateOfKey(dayKey))
}

/**
 * "Mon 8 Dec", or "Mon 8 Dec – Fri 12 Dec · 5 days". `bankHolidayDayKeys` are the region's bank holidays, which are not
 * leave days (rulebook 1.160.0, as the balance counts); null while they load, when no day count is shown. The days are
 * the company's, so a computer in another zone names the same ones.
 */
export function formatLeaveRange(booking: HolidayBooking, bankHolidayDayKeys: ReadonlyArray<string> | null): string {
  const { startDayKey, endDayKey } = holidayBookingDayKeys(booking)
  if (startDayKey === endDayKey) return formatLeaveDayKey(startDayKey)
  const span = `${formatLeaveDayKey(startDayKey)} – ${formatLeaveDayKey(endDayKey)}`
  return bankHolidayDayKeys ? `${span} · ${daysLabel(bookingDayCount(booking, undefined, bankHolidayDayKeys))}` : span
}
