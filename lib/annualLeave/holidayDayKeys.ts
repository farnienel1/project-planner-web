/**
 * Day keys and warning input for a loaded `HolidayBooking` (rulebook §9).
 *
 * The holiday store reads every `holidayBookings` document through `parseHolidayDocument` and keeps its
 * organisation-zone day keys on the row. Warnings, Daily Overview, leave coverage, timesheets and My Schedule
 * use those keys through these helpers instead of recomputing them from `startDate` / `endDate`. A row built
 * in memory without keys, or read in a different zone, falls back to the same rulebook conversion
 * (`holidayDocumentDayKey`), so there is still one rule.
 */
import { holidayRecordDayKeys, holidayRecordLabourInput } from '@/lib/canonical'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import type { HolidayBooking } from '@/types'

type DayKeyed = Pick<HolidayBooking, 'startDate' | 'endDate' | 'startDayKey' | 'endDayKey' | 'dayKeyTimeZone'>

/** Rulebook 1.118.0 (P16): the rulebook's `holidayRecordDayKeys` in the open organisation's zone when none is given. */
export function holidayBookingDayKeys(booking: DayKeyed, timeZone?: string | null): { startDayKey: string; endDayKey: string } {
  return holidayRecordDayKeys(booking, organizationZoneOr(timeZone))
}

/** The `unbookedLabourRows` / leave coverage holiday input (`labourHolidayInput`) for a loaded booking. */
export function holidayBookingLabourInput(booking: HolidayBooking, timeZone?: string | null) {
  return holidayRecordLabourInput(booking, organizationZoneOr(timeZone))
}
