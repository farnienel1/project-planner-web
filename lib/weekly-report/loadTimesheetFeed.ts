/**
 * The Weekly report's timesheet figures on web. Which people's timesheets are read and what each sheet adds to the
 * report are the rulebook's (P542, §7: `weeklyReportTimesheetReads`, `weeklyReportTimesheetInputs`); whether the report
 * may be built at all when something could not be read is `reportReadsCheck`. This file reads the documents and passes
 * web's records on. Nothing is ever written.
 */
import type { Booking, Operative, Project, User } from '@/types'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { MyScheduleOptions, OrgInvoicingSettings, OrgPayrollTimePolicy } from '@/lib/settings/organizationSettings'
import { DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import { dayKey } from '@/lib/ios-parity/londonTime'
import {
  reportReadsCheck,
  weeklyReportPersonName,
  weeklyReportTimesheetInputs,
  weeklyReportTimesheetReads,
  weeklyReportUnreadNames,
  weeklyReportUnreadNotice,
  type FormerPersonInput,
  type MemberNames,
  type PayrollTimePolicyState,
  type WeeklyReportFeedWeek,
  type WeeklyReportPaySheet,
  type WeeklyReportStoredSheet,
  type WeeklyReportTimesheetInputsInput,
  type WeeklyReportTimesheetUser,
} from '@/lib/canonical'
import { userTimesheetSelfSigned } from '@/lib/timesheets/timesheetApprovalPolicy'
import { emptyDayRateHistory, type OperativeDayRateHistoryCollection } from '@/lib/timesheets/dayRateHistoryStorage'
import type { ApprovedTimesheetWeek } from '@/lib/weekly-report/timesheetFeed'
import type { WeeklyReportWarningDecisions } from '@/lib/weekly-report/weeklyReportData'
import type { WeeklyReportLists } from '@/lib/weekly-report/reportLists'
import type { ReportPeople } from '@/lib/weekly-report/reportPeople'
import { employmentTypeUnreadNames, readOrNull, readOrRefused, readTimesheetsOf } from '@/lib/weekly-report/reportReads'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

/** Rulebook 1.51.0: the approved-timesheet feed and the payment runs behind each self-employed person's check line. */
export type WeeklyReportTimesheetLoad = { weeks: ApprovedTimesheetWeek[]; sheets: WeeklyReportPaySheet[] }

export type WeeklyReportTimesheetLoadInput = {
  users: User[]
  operatives: Operative[]
  rangeStart: Date
  rangeEnd: Date
  invoicing: OrgInvoicingSettings
  bookings: Booking[]
  managerSiteBookings: ManagerSiteBooking[]
  projects: Project[]
  smallWorks: Project[]
  history?: OperativeDayRateHistoryCollection
  payrollPolicy?: OrgPayrollTimePolicy
  payrollPolicyPrior?: OrgPayrollTimePolicy | null
  payrollPolicyEffectiveFrom?: string | null
  /** Rulebook 1.19.0: the whole working-hours state; each day is priced under the rules in effect on it. */
  payrollPolicyState?: PayrollTimePolicyState | null
  scheduleOptions?: MyScheduleOptions
  timeZone?: string
  /**
   * The first organisation day from which the loaded labour and manager site bookings hold every booking
   * (`bookingsCoveredFromDayKey`). A sheet whose whole pay run is not held is never read as changed. Missing = never.
   */
  bookingsCoverFromDayKey?: string | null
}

function reportUsers(users: User[]): WeeklyReportTimesheetUser[] {
  // `detailsHere`: this company's pay on somebody whose own company is another one, as the timesheet pages tell it.
  return users.map(
    (user) => ({ ...user, timesheetSelfSigned: userTimesheetSelfSigned(user, users), ...(user.detailsHere ? { otherCompanyPerson: true } : {}) }) as unknown as WeeklyReportTimesheetUser
  )
}

function dated<R extends { date: string }>(row: R) {
  return { ...row, date: new Date(row.date) }
}

/** A rulebook week with web's Dates. */
function webWeek(week: WeeklyReportFeedWeek): ApprovedTimesheetWeek {
  const { override } = week as unknown as { override: { approvedAt: string } & Record<'lines' | 'priceWork' | 'expenses', Array<{ date: string }>> }
  return {
    ...week,
    weekStart: new Date(week.weekStart as string),
    weekEnd: new Date(week.weekEnd as string),
    override: {
      ...override,
      approvedAt: new Date(override.approvedAt),
      lines: override.lines.map(dated),
      priceWork: override.priceWork.map(dated),
      expenses: override.expenses.map(dated),
    },
  } as unknown as ApprovedTimesheetWeek
}

/** `weeklyReportTimesheetInputs` over web's records and the timesheet documents read for them. */
export function weeklyReportTimesheetLoad(
  input: WeeklyReportTimesheetLoadInput & { storedSheets: ReadonlyArray<WeeklyReportStoredSheet> }
): WeeklyReportTimesheetLoad {
  const timeZone = input.timeZone || organizationZoneOr()
  const history = input.history ?? emptyDayRateHistory()
  const { weeks, sheets } = weeklyReportTimesheetInputs({
    users: reportUsers(input.users),
    operatives: input.operatives,
    storedSheets: input.storedSheets,
    bookings: input.bookings,
    managerSiteBookings: input.managerSiteBookings,
    jobs: [...input.projects, ...input.smallWorks],
    payRateHistory: [...Object.values(history.byUserId).flat(), ...Object.values(history.byOperativeId).flat()],
    policyState: input.payrollPolicyState ?? {
      current: input.payrollPolicy || DEFAULT_PAYROLL_POLICY,
      prior: input.payrollPolicyPrior ?? null,
      effectiveFrom: input.payrollPolicyEffectiveFrom ?? null,
      scheduled: null,
    },
    invoicing: input.invoicing,
    range: { startDayKey: dayKey(input.rangeStart, timeZone), endDayKey: dayKey(input.rangeEnd, timeZone) },
    timeZone,
    bookingsCoverFromDayKey: input.bookingsCoverFromDayKey ?? null,
    nowMs: Date.now(),
  } as unknown as WeeklyReportTimesheetInputsInput)
  return { weeks: weeks.map(webWeek), sheets }
}

/** The reads behind Generate Report. Each rejects when it could not be made; an empty answer means there is nothing. */
export type WeeklyReportReaders = {
  /** The bookings, jobs, operatives, sub contractors and leave as they now stand, and which did not load (`readReportLists`). */
  lists: () => Promise<WeeklyReportLists>
  /** The roster with this company's pay, and who of the company could not be read (`readReportPeople`). */
  people: () => Promise<ReportPeople>
  /** Whether the bank holidays of the period are known. A country with no list has none. */
  bankHolidays: () => Promise<boolean>
  timesheets: (userId: string) => Promise<WeeklyReportStoredSheet[]>
  payRateHistory: () => Promise<OperativeDayRateHistoryCollection>
  clashApprovals: () => Promise<WeeklyReportWarningDecisions>
}

/** What `weeklyReportTimesheetLoad` needs besides the people and the pay rates, which stay live while the report is open. */
export type WeeklyReportTimesheetRead = Omit<Parameters<typeof weeklyReportTimesheetLoad>[0], 'users' | 'history'>

export type WeeklyReportInputs =
  | ({
      message: null
      /** The line about people the server refuses (`weeklyReportUnreadNotice`), or null. */
      unreadNotice: string | null
      history: OperativeDayRateHistoryCollection
      warningDecisions: WeeklyReportWarningDecisions
      /** The timesheets as read, so `weeks` and `sheets` can be priced again when a rate changes. */
      timesheets: WeeklyReportTimesheetRead
    } & WeeklyReportTimesheetLoad)
  | { message: string }

/**
 * Everything Generate Report reads, or why the report cannot be built (`reportReadsCheck`: the bookings, jobs, operatives,
 * sub contractors or annual leave, the bank holidays, anyone's record or timesheets, the pay-rate history or the approved
 * clashes could not be read; the page asks for no report before the company's settings are in). Never a report from part of the reads without saying so: somebody the server refuses is named in it.
 */
export async function loadWeeklyReportInputs(
  input: Omit<WeeklyReportTimesheetLoadInput, 'history' | 'users' | 'operatives' | 'bookings' | 'managerSiteBookings' | 'projects' | 'smallWorks' | 'bookingsCoverFromDayKey'> & {
    /** Who an unread person is: the company's own names, and the people it deleted. */
    memberNames?: MemberNames | null
    formerPeople?: ReadonlyArray<FormerPersonInput> | null
  },
  readers: WeeklyReportReaders
): Promise<WeeklyReportInputs> {
  const timeZone = input.timeZone || organizationZoneOr()
  const range = { startDayKey: dayKey(input.rangeStart, timeZone), endDayKey: dayKey(input.rangeEnd, timeZone) }
  const sheetsOf = async (people: Promise<ReportPeople>) => {
    const { users, unread: missing } = await people
    const usersById = new Map(users.map((user) => [user.id, user]))
    const reads = weeklyReportTimesheetReads({ users: reportUsers(users), range, invoicing: input.invoicing, timeZone })
    const [timesheets, unread] = await Promise.all([
      readTimesheetsOf(reads.map((read) => ({ name: weeklyReportPersonName(usersById.get(read.personId), null), userIds: read.userIds })), readers.timesheets),
      Promise.all(
        missing.map(async (person) => {
          const { value, refused } = await readOrRefused(() => readers.timesheets(person.id))
          return { ...person, timesheets: value, timesheetsRefused: refused }
        })
      ),
    ])
    return { users, timesheets, unread }
  }
  const [lists, { users, timesheets, unread }, bankHolidaysKnown, history, warningDecisions] = await Promise.all([
    readers.lists(),
    sheetsOf(readers.people()),
    readers.bankHolidays(),
    readOrNull(readers.payRateHistory),
    readOrNull(readers.clashApprovals),
  ])
  const { bookings, managerSiteBookings, projects, smallWorks, operatives, bookingsCoverFromDayKey } = lists
  const unreadPeople = {
    unread,
    users,
    operatives,
    formerPeople: input.formerPeople,
    memberNames: input.memberNames,
    bookings,
    managerSiteBookings,
    leave: lists.holidays,
    range,
    timeZone,
  }
  const check = reportReadsCheck({
    bookingsFailed: lists.bookingsFailed,
    operativesFailed: lists.operativesFailed,
    subcontractorsFailed: lists.subcontractorsFailed,
    leaveFailed: lists.leaveFailed,
    bankHolidaysFailed: !bankHolidaysKnown,
    payFailedNames: [...weeklyReportUnreadNames(unreadPeople), ...employmentTypeUnreadNames(users)],
    timesheetsFailedNames: timesheets.failedNames,
    payRateHistoryFailed: !history,
    clashApprovalsFailed: !warningDecisions,
  })
  if (check.message !== null || !history || !warningDecisions) return { message: check.message ?? '' }
  const read: WeeklyReportTimesheetRead = { ...input, operatives, bookings, managerSiteBookings, projects, smallWorks, bookingsCoverFromDayKey, storedSheets: timesheets.documents }
  return {
    message: null,
    unreadNotice: weeklyReportUnreadNotice(unreadPeople),
    history,
    warningDecisions,
    timesheets: read,
    ...weeklyReportTimesheetLoad({ ...read, users, history }),
  }
}
