/**
 * One Daily Overview set-up for every screen that shows a day of it (owner decision 5, 5 Nov 2026): Daily Overview
 * itself and the Home team panels (admins). Both call these functions with the same stores, so the two cannot drift.
 *
 * Moved out of `components/daily-overview/DailyOverviewScreen.tsx` unchanged: the settings come from the one live
 * `organizations/{orgId}` listener (rulebook 1.10.0), the working hours are those in effect on the day shown
 * (`effectivePayrollTimePolicy`, rulebook 1.17.0 / 1.19.0), and the model is `buildDailyOverview`. No figure changes:
 * `dailyOverviewToday.test.ts` compares the output with the wiring Daily Overview had before.
 */

import {
  DEFAULT_DAILY_OVERVIEW_SETTINGS,
  dailyOverviewSettings as rulebookDailyOverviewSettings,
  overviewHolidayName,
  overviewPersonName,
  type DailyOverviewSettings,
  type JobAccessViewer,
} from '@/lib/canonical'
import { dayKey } from '@/lib/ios-parity/londonTime'
import { policyForBookingDate } from '@/lib/scheduling/bookingSlotRules'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { Booking, HolidayBooking, Operative, Project, User } from '@/types'
import type { OverviewSubcontractorBooking, buildDailyOverview } from './buildDailyOverview'

// Rulebook 1.118.0 (P16): the settings reader and the two name lookups are the rulebook's (`lib/canonical/
// dailyOverview.ts`, `dailyOverviewPeople.ts`), so iOS and Android read the same settings and names.
export { DEFAULT_DAILY_OVERVIEW_SETTINGS, overviewHolidayName, overviewPersonName }
export type { DailyOverviewSettings }

/**
 * The settings for `day` from the live organisation document, or null while the listener does not hold this
 * organisation's document yet (the caller keeps what it had). The rulebook's `dailyOverviewSettings` with the day as
 * its organisation-zone day key and now as the working-hours state's today.
 */
export function dailyOverviewSettings(input: {
  organizationId: string | null | undefined
  liveOrganizationId: string
  data: Record<string, unknown> | null | undefined
  day: Date
  timeZone: string
}): DailyOverviewSettings | null {
  if (!input.organizationId || input.liveOrganizationId !== input.organizationId || !input.data) return null
  return rulebookDailyOverviewSettings({
    organizationId: input.organizationId,
    liveOrganizationId: input.liveOrganizationId,
    data: input.data,
    dayKey: dayKey(input.day, input.timeZone),
    timeZone: input.timeZone,
    now: new Date().toISOString(),
  })
}

/**
 * The `buildDailyOverview` input, exactly as Daily Overview passed it. Store glue only (P16): it reads the open
 * organisation's live working-hours state (`policyForBookingDate`), which the rulebook cannot reach; the rule itself —
 * the working hours in effect on the day — is the rulebook's `effectivePayrollTimePolicy`, and `dailyOverviewDay` applies
 * the same rule to `payrollPolicyState` when an app passes no day policy.
 */
export function dailyOverviewInput(input: {
  viewer: JobAccessViewer | null
  enforcedReads: boolean
  day: Date
  today: Date
  projects: Project[]
  smallWorks: Project[]
  bookings: Booking[]
  managerSiteBookings: ManagerSiteBooking[]
  holidays: HolidayBooking[]
  users: User[]
  userIdAliases?: Record<string, string>
  operatives: Operative[]
  subcontractorBookings: OverviewSubcontractorBooking[]
  subcontractors: { id: string; name: string; contacts?: { id: string; name: string }[] }[]
  settings: DailyOverviewSettings
  timeZone: string
  /** Rulebook 1.53.0 §6: the region's bank holidays (day keys), so leave on a bank holiday is not listed. */
  bankHolidayDayKeys?: readonly string[] | null
}): Parameters<typeof buildDailyOverview>[0] {
  return {
    // Rulebook 1.10.0 §17: restricted managers see only their jobs and people (`warningScopeFor`).
    viewer: input.viewer,
    enforcedReads: input.enforcedReads,
    day: input.day,
    today: input.today,
    projects: [...input.projects, ...input.smallWorks],
    bookings: input.bookings,
    managerBookings: input.managerSiteBookings,
    holidays: input.holidays,
    users: input.users,
    userIdAliases: input.userIdAliases,
    operatives: input.operatives,
    subcontractorBookings: input.subcontractorBookings,
    subcontractors: input.subcontractors,
    // Rulebook 1.19.0 / 1.20.2: the working hours in effect on the day shown (history first), so the rows and the
    // day's hours are the pay rule's for that day.
    payrollPolicy: policyForBookingDate(input.day, input.settings.payrollPolicy) ?? input.settings.payrollPolicy,
    includeWeekendsForUnbookedLabour: input.settings.includeWeekendsForUnbookedLabour,
    excludedUserIdsFromUnbookedWarnings: input.settings.excludedUserIdsFromUnbookedWarnings,
    weekendCoverage: input.settings.weekendCoverage,
    payrollPolicyState: input.settings.payrollPolicyState ?? null,
    timeZone: input.timeZone,
    bankHolidayDayKeys: input.bankHolidayDayKeys ?? [],
  }
}
