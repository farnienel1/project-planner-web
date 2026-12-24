/**
 * The Weekly report's figures for web. Rulebook 1.143.0 §7 (P236): the figures are `weeklyReportFigures`
 * (`lib/canonical/weeklyReportData.ts`); this file only passes web's stores to it as day keys and adds the logo, the
 * period's dates and the time it was generated.
 */
import type { Booking, HolidayBooking, Operative, Project, Subcontractor, User } from '@/types'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { OrganizationDetails } from '@/lib/settings/organizationSettings'
import {
  organizationTimeZone,
  weeklyReportFigures,
  weeklyReportLeavePeople as canonicalLeavePeople,
  type FormerPersonInput,
  type WeeklyReportFigures,
  type WeeklyReportLeavePerson,
  type WeeklyReportPayPersonRow,
  type WeeklyReportPaySheet,
  type WeeklyReportWarningDecisions,
} from '@/lib/canonical'
import { dayKeyInZone } from '@/lib/orgTime/zoneTime'
import { emptyDayRateHistory, type OperativeDayRateHistoryCollection } from '@/lib/timesheets/dayRateHistoryStorage'
import type { ApprovedTimesheetWeek } from '@/lib/weekly-report/timesheetFeed'
import type { ReportPeriod } from '@/lib/weekly-report/invoicingPeriodUtils'

export type {
  WeeklyReportApprovedClashRow,
  WeeklyReportLeaveRow,
  WeeklyReportManagerScheduleRow,
  WeeklyReportMoneyRow,
  WeeklyReportPayeOvertimeCells as WeeklyReportPayeOvertimeRow,
  WeeklyReportProjectGroup,
  WeeklyReportProjectRow,
  WeeklyReportSubRow,
  WeeklyReportWarningDecisions,
  WeeklyReportWarningRow,
} from '@/lib/canonical'

export type WeeklyReportPayPerson = WeeklyReportPayPersonRow

export type WeeklyReportData = Omit<WeeklyReportFigures, 'range' | 'periodText' | 'timeZone'> & {
  companyLogoURL?: string
  reportPeriod: ReportPeriod
  generatedAt: Date
  /** Rulebook 1.53.0 (B9): the organisation zone, so "Generated" is written in it. */
  timeZone?: string
}

export type SubcontractorBookingRow = {
  id: string
  subcontractorId: string
  projectId: string
  date: Date
  timeSlot: string
  workStartTime?: string
  workEndTime?: string
  isBreakRemoved?: boolean
  status?: string
  bookedContactIds?: string[]
  bookedOperativeNames?: string[]
}

export function buildWeeklyReportData({
  organizationName,
  companyLogoURL,
  period,
  bookings,
  managerSiteBookings,
  subcontractorBookings,
  subcontractors,
  operatives,
  users,
  projects,
  smallWorks,
  holidays,
  orgDetails,
  timesheetWeeks = [],
  history = emptyDayRateHistory(),
  userIdAliases = {},
  warningDecisions = null,
  timesheetSheets = [],
  viewer = null,
  showAllPay = false,
  bankHolidayDayKeys = [],
  formerPeople = [],
  unreadNotice = null,
}: {
  organizationName: string
  companyLogoURL?: string
  period: ReportPeriod
  bookings: Booking[]
  managerSiteBookings: ManagerSiteBooking[]
  subcontractorBookings: SubcontractorBookingRow[]
  subcontractors: Subcontractor[]
  operatives: Operative[]
  users: User[]
  projects: Project[]
  smallWorks: Project[]
  holidays: HolidayBooking[]
  orgDetails: OrganizationDetails | null
  timesheetWeeks?: ApprovedTimesheetWeek[]
  history?: OperativeDayRateHistoryCollection
  /** The roster's same-email profile map (`useOrgUserStore().userIdAliases`), the one Daily Overview uses. */
  userIdAliases?: Readonly<Record<string, string>>
  /** Clash approvals. Without them every clash in the period is listed as open. */
  warningDecisions?: WeeklyReportWarningDecisions | null
  /** Rulebook 1.51.0 (Q2): each self-employed person's payment runs in the range (`weeklyReportTimesheetInputs`). */
  timesheetSheets?: WeeklyReportPaySheet[]
  /**
   * Rulebook 1.32.0 / 1.51.0: the viewer; rates and pay are shown per `canViewPersonPay` (`reportPayForViewer`, applied
   * inside `weeklyReportPayRows`). Null shows every figure (tests).
   */
  viewer?: Record<string, unknown> | null
  /** Show every rate and pay figure whoever views (tests only). Without it and with no viewer, pay is hidden. */
  showAllPay?: boolean
  /** Rulebook 1.53.0 (B7): the region's bank holidays (day keys); a bank holiday inside a leave record is not leave. */
  bankHolidayDayKeys?: readonly string[]
  /** Rulebook 1.70.0 §7, §11: former-person records (`deletedPeople`); their leave reads "Former: Jane Smith". */
  formerPeople?: ReadonlyArray<FormerPersonInput>
  /** `weeklyReportUnreadNotice`: whose details the server refused, printed under the Warnings Summary. */
  unreadNotice?: string | null
}): WeeklyReportData {
  const zone = organizationTimeZone(orgDetails?.countryCode)
  const { range: _range, periodText: _periodText, ...figures } = weeklyReportFigures({
    organizationName,
    startDayKey: dayKeyInZone(period.start, zone),
    endDayKey: dayKeyInZone(period.end, zone),
    bookings,
    managerSiteBookings,
    subcontractorBookings,
    subcontractors,
    operatives,
    users,
    projects,
    smallWorks,
    holidays,
    organization: orgDetails,
    timesheetWeeks,
    timesheetSheets,
    payRateHistory: [...Object.values(history.byUserId).flat(), ...Object.values(history.byOperativeId).flat()],
    userIdAliases,
    warningDecisions,
    viewer,
    showAllPay,
    bankHolidayDayKeys,
    formerPeople,
    unreadNotice,
  })
  return { ...figures, companyLogoURL, reportPeriod: period, generatedAt: new Date() }
}

/** Rulebook 1.51.0 (Q4b): `weeklyReportLeavePeople` — who a leave record may belong to. */
export function weeklyReportLeavePeople(
  users: User[],
  operatives: Operative[],
  userIdAliases: Readonly<Record<string, string>> = {}
): WeeklyReportLeavePerson[] {
  return canonicalLeavePeople(users, operatives, userIdAliases)
}
