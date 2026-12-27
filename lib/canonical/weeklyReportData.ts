/**
 * Rulebook 1.143.0 §7 (P236): the Weekly report's figures for a date range — every row the screen, the PDF, the print
 * page and the Excel file show — moved unchanged from web `lib/weekly-report/weeklyReportData.ts`. Nothing here prices
 * anything itself: pay is `weeklyReportPayRows`, leave `weeklyReportLeaveRows`, PAYE overtime
 * `weeklyReportPayeOvertime`, clashes `operativeClashRows` / `managerClashRows`, unbooked labour `unbookedLabourRows`.
 *
 * Records are the rulebook readers' output (`parseBookingDocument`, `parseUserDocument`, …). An instant may be a Date,
 * epoch milliseconds or ISO-8601 text; days are `YYYY-MM-DD` keys in the organisation zone. The report is built from
 * these records and never written (§1, `syncWriteAllowed('weeklyReport')` is false).
 */

import { rosterAliasIdsFor } from './bookingPerson'
import { bookingJobLabel, ORPHAN_BOOKING_LABEL } from './bookings'
import { claimEvidenceCountText } from './claimEvidence'
import { managerClashRows, operativeClashRows, type ClashRowPlace } from './clashRows'
import { parseCompanyDetails } from './companyDetails'
import {
  formatSubcontractorBookingLabel,
  holidayRecordDayKeys,
  managerSiteBookingDisplayTitle,
  resolveSubcontractorBookingPeople,
  type OverviewHolidayDates,
} from './dailyOverviewPeople'
import { invoicingPeriod } from './engine'
import { englishDayKeyText } from './englishText'
import type { FormerPersonInput } from './formerPeople'
import { hasActiveLineManager } from './leaveRequests'
import { resolveOrganizationCurrency } from './money'
import {
  DEFAULT_PAYROLL_POLICY,
  parseInvoicing,
  parseOrganizationName,
  parsePaymentRunDateRanges,
  parseWarningDetection,
  resolveWarningDetectionRaw,
  weekdayPaidHours,
  type OrgInvoicingSettings,
  type OrgPayrollTimePolicy,
  type OrgWarningDetectionSettings,
} from './organizationSettings'
import { organizationTimeZone } from './organizationTimeZone'
import { OVERTIME_RATE_CHANGED_MARK, overtimePersonIds, weeklyReportPayeOvertime, type OvertimeBookingInput } from './payeOvertime'
import { payrollHoursResult, subcontractorDayValue } from './payrollHours'
import {
  parsePayrollTimePolicyState,
  payrollTimePolicyForDayFromState,
  payrollTimePolicyTimeline,
  type PayrollTimePolicyScheduledChange,
  type PayrollTimePolicyState,
} from './payrollPolicySchedule'
import { documentDayKey } from './peopleDocuments'
import { priceWorkJobNumberText } from './priceWorkJobNumber'
import {
  clashResolutionKey,
  isClashApproved,
  isClashGroupApproved,
  isWarningActive,
  normalizeDocumentId,
  workDocuments,
  type AcceptedClashRecord,
} from './scheduleSources'
import { jobsByIdAnyCase } from './staffAccess'
import { paymentRunPeriodText } from './timesheetExportDelivery'
import { operativesOnePerEmail, personRateHistoryIds, timesheetLinkedOperative } from './timesheetPayrollLines'
import { unbookedLabourInputFromRecords } from './unbookedLabourInput'
import { isAnonymisedDeletedProfile } from './userRosterSegment'
import { bookingOccupiesDay, unbookedLabourRows } from './warningRows'
import {
  WEEKLY_REPORT_WARNING_OPEN,
  weeklyReportClashDetail,
  weeklyReportLeaveRows,
  weeklyReportPayRows,
  weeklyReportPricedPeople,
  type WeeklyReportLeavePerson,
  type WeeklyReportPayBooking,
  type WeeklyReportPayPerson as CanonicalPayPerson,
  type WeeklyReportPayPersonRow,
  type WeeklyReportPaySheet,
} from './weeklyReportPay'
import {
  weeklyReportPersonName,
  weeklyReportPersonRole,
  weeklyReportPersonTrade,
  weeklyReportUserAndOperative,
  type WeeklyReportOperative,
  type WeeklyReportUser,
} from './weeklyReportPeople'
import { timesheetFeedMoneyLines } from './weeklyReportTimesheetFeed'
import { payRunsOverlapping } from './weeklyReportTimesheets'
import { dateFromDayKeyInZone, dayKeyInZone } from '../orgTime/zoneTime'

export type WeeklyReportWarningRow = {
  status: string
  priority: string
  type: string
  date: string
  description: string
  detail: string
  forPerson: string
}

/** A clash approved on Warnings (either platform) whose day is in the report period. */
export type WeeklyReportApprovedClashRow = {
  /** Organisation day key. */
  dayKey: string
  date: string
  priority: 'High' | 'Medium'
  type: 'Booking clash' | 'Manager overlap'
  person: string
  detail: string
  bookingAId: string
  bookingBId: string
  /** `warningResolutions` key (`clashResolutionKey`): `mgr-clash-…` for managers, the booking pair for operatives. */
  resolutionKey: string
  /** Operative clashes: every overlapping pair (`operativeClashGroups`); un-approving removes each. */
  pairs?: Array<{ bookingAId: string; bookingBId: string }>
}

/**
 * Approvals from `warningResolutions` and `acceptedBookingClashes`. `approvedKeys` is `approvedWarningKeys`
 * (approvals only): a dismissed clash is not an approved clash. `resolvedKeys` (`resolvedWarningKeys`) is kept
 * for callers that still pass only that.
 */
export type WeeklyReportWarningDecisions = {
  resolvedKeys: readonly string[]
  approvedKeys?: readonly string[]
  acceptedClashes: readonly AcceptedClashRecord[]
}

/**
 * Rulebook 1.51.0 §7 (Q4a): a person's paid hours and paid days on a job (`weeklyReportPayRows` `paidDays`, the same
 * pricing as the Pay Summary — paid hours ÷ the day-rate divisor, uncapped), so the Project Breakdown ties to it.
 */
export type WeeklyReportProjectRow = {
  person: string
  trade: string
  role: string
  hours: number
  days: number
}

export type WeeklyReportProjectGroup = {
  projectName: string
  jobNumber: string
  rows: WeeklyReportProjectRow[]
  projectTotal: number
  projectHours: number
}

export type WeeklyReportSubRow = {
  projectName: string
  jobNumber: string
  subContractor: string
  people: string
  type: string
  time: string
  days: number
}

export type WeeklyReportLeaveRow = {
  person: string
  role: string
  days: number
  type: string
}

export type WeeklyReportManagerScheduleRow = {
  person: string
  role: string
  location: string
  time: string
  /** 1.51.0 (Q4a): paid hours and paid days (`weeklyReportPayRows` `paidDays`). */
  hours: number
  days: number
}


export type WeeklyReportMoneyRow = {
  person: string
  title: string
  jobNumber: string
  date: string
  details: string
  amount: number
}

export type WeeklyReportFigures = {
  organizationName: string
  /** The report's first and last day (organisation-zone day keys). */
  range: { startDayKey: string; endDayKey: string }
  /** "1 – 15 December 2026" (`paymentRunPeriodText`). */
  periodText: string
  /** The payment run holding the report's last day, or "—" while the organisation's settings are not loaded. */
  invoicingPeriodLabel: string
  /** Rulebook 1.53.0 (B9): the organisation zone, so "Generated" is written in it. */
  timeZone: string
  /** Organisation currency code for every money figure (`formatMoney`). */
  currencyCode: string
  warnings: WeeklyReportWarningRow[]
  /** Clashes approved on Warnings in this period (not repeated in `warnings`). */
  approvedClashes: WeeklyReportApprovedClashRow[]
  projectGroups: WeeklyReportProjectGroup[]
  allProjectWorkTotal: number
  subContractorRows: WeeklyReportSubRow[]
  subContractorTotal: number
  annualLeaveRows: WeeklyReportLeaveRow[]
  annualLeaveTotal: number
  managerScheduleRows: WeeklyReportManagerScheduleRow[]
  managerScheduleTotal: number
  priceWorkRows: WeeklyReportMoneyRow[]
  priceWorkTotal: number
  expenseRows: WeeklyReportMoneyRow[]
  expenseTotal: number
  /** One person's Pay Summary rows, total and check line (`weeklyReportPayRows`, pay already per `reportPayForViewer`). */
  paySummary: WeeklyReportPayPersonRow[]
  grandTotal: number
  allProjectHoursTotal?: number
  /** Rulebook 1.51.0 (Q4b): approved leave records that match no person (also listed in Data health). */
  unmatchedLeave?: Array<{ recordId: string; userId: string | null; operativeId: string | null }>
  /** Rulebook 1.32.0: people whose rate and pay were hidden for this viewer (`reportPayForViewer`); exports add the note. */
  payHiddenPeople?: number
  /** Whose details the server refused (`weeklyReportUnreadNotice`), under the Warnings Summary. Missing = nobody. */
  unreadNotice?: string
  /**
   * Rulebook 1.29.0 §7: PAYE people are not in the hours and pay rows; this section lists their overtime per job,
   * always live (`weeklyReportPayeOvertime`). Hours only.
   */
  payeOvertimeRows: WeeklyReportPayeOvertimeCells[]
  payeOvertimeTotal: number
  /**
   * Pay strip (review #342): the users documents whose pay (rate, employment type) this report reads — the people of its
   * bookings, approved timesheet weeks and timesheets in the range. The screen waits for exactly these people's pay.
   */
  pricedUserIds: string[]
  /**
   * 16 Nov scan (rulebook §8, `catalogueOperativePaySubjects`): the catalogue `operatives` rows (no app account) this
   * report prices — their pay is read from `payProfiles/{rowId}` while `privatePay` is on, so the screen waits for it too.
   */
  pricedCatalogueOperativeIds: string[]
}

/** 1.32.0: `hoursCell` is the multiplier figure ("2h at ×1.5 = 3h"), with the changed-rate mark on an edited row. */
export type WeeklyReportPayeOvertimeCells = { person: string; jobNumber: string; jobName: string; overtimeHours: number; label: string; hoursCell?: string; changedFromOrganization?: boolean }

type RecordInstant = Date | number | string

/** A labour booking (`parseBookingDocument`). */
export type WeeklyReportBooking = {
  id: string
  operativeId: string
  projectId?: string | null
  date: RecordInstant
  status?: string | null
  timeSlot?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  otMultiplierOverride?: number | null
}

/** A manager site booking (`parseManagerSiteBookingDocument`). */
export type WeeklyReportPlaceBooking = {
  id: string
  userId: string
  date: RecordInstant
  timeSlot?: string | null
  locationType?: string | null
  locationId?: string | null
  customLocationName?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  otMultiplierOverride?: number | null
}

/** A subcontractor booking (`parseSubcontractorBookingDocument`). */
export type WeeklyReportSubcontractorBooking = {
  id: string
  subcontractorId: string
  projectId: string
  date: RecordInstant
  timeSlot: string
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  status?: string | null
  bookedContactIds?: string[]
  bookedOperativeNames?: string[]
}

/** A job (`parseJobDocument`). */
export type WeeklyReportJob = { id: string; jobNumber: string; siteName: string; jobType?: string | null }

/** An annual leave record (`parseHolidayDocument`). */
export type WeeklyReportHoliday = OverviewHolidayDates & {
  id: string
  userId?: string | null
  operativeId?: string | null
  timeSlot?: unknown
  status?: unknown
}

/** One approved pay run in the feed (`weeklyReportFeedWeeks`): the signed copy's lines, and who they are. */
export type WeeklyReportFeedWeek = {
  userId: string
  personName: string
  role: string
  trade: string
  weekStart: unknown
  weekEnd: unknown
  override: { lines: unknown[]; priceWork: unknown[]; expenses: unknown[] }
  /** 1.45.0 §8: pieces of evidence per price work / expense entry id (`normalizeDocumentId`). */
  evidenceCounts?: Record<string, number>
}

/** The organisation's settings the report reads: `weeklyReportOrganization(document)`, or an app's own parsed copy. */
export type WeeklyReportOrganization = {
  countryCode?: string | null
  currency?: string | null
  currencyCode?: string | null
  payrollTimePolicy?: OrgPayrollTimePolicy
  payrollTimePolicyPrior?: OrgPayrollTimePolicy | null
  payrollTimePolicyEffectiveFrom?: string | null
  payrollTimePolicyScheduled?: PayrollTimePolicyScheduledChange | null
  payrollTimePolicyState?: PayrollTimePolicyState | null
  invoicing?: OrgInvoicingSettings
  warningDetection?: OrgWarningDetectionSettings
}

function settingsRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined
}

/**
 * The report's settings from the stored `organizations/{orgId}` document, as web's settings reader gives them. `nowMs`
 * is today: the working-hours state is brought up to today in the organisation's own zone (`payrollTimePolicyTimeline`).
 */
export function weeklyReportOrganization(
  data: Record<string, unknown>,
  nowMs: number
): WeeklyReportOrganization & { name: string } {
  const settings = settingsRecord(data.settings) ?? {}
  const timeZone = organizationTimeZone(parseCompanyDetails(data).countryCode)
  const payroll = payrollTimePolicyTimeline(
    parsePayrollTimePolicyState(data, timeZone),
    dayKeyInZone(new Date(nowMs), timeZone),
    timeZone
  )
  return {
    name: parseOrganizationName(data),
    countryCode: data.countryCode as string | undefined,
    currency: (data.currencyCode as string | undefined) || (data.currency as string | undefined),
    currencyCode: (data.currencyCode as string | undefined) || (settings.currencyCode as string | undefined),
    payrollTimePolicy: payroll.current,
    payrollTimePolicyPrior: payroll.prior,
    payrollTimePolicyEffectiveFrom: payroll.effectiveFrom,
    payrollTimePolicyScheduled: payroll.scheduled,
    payrollTimePolicyState: payroll,
    warningDetection: parseWarningDetection(resolveWarningDetectionRaw(data.warningDetection, settings.warningDetection)),
    invoicing: parseInvoicing(data.invoicing as Record<string, unknown> | undefined),
  }
}

export type WeeklyReportInput = {
  organizationName: string
  /** The report's first and last day (organisation-zone day keys, inclusive). */
  startDayKey: string
  endDayKey: string
  bookings: ReadonlyArray<WeeklyReportBooking>
  managerSiteBookings: ReadonlyArray<WeeklyReportPlaceBooking>
  subcontractorBookings: ReadonlyArray<WeeklyReportSubcontractorBooking>
  subcontractors: ReadonlyArray<{ id: string; name: string; subcontractorType?: string | null; contacts?: unknown }>
  operatives: ReadonlyArray<WeeklyReportOperative>
  users: ReadonlyArray<WeeklyReportUser>
  projects: ReadonlyArray<WeeklyReportJob>
  smallWorks: ReadonlyArray<WeeklyReportJob>
  holidays: ReadonlyArray<WeeklyReportHoliday>
  organization: WeeklyReportOrganization | null
  /** The approved pay runs (`weeklyReportFeedWeeks`). */
  timesheetWeeks?: ReadonlyArray<WeeklyReportFeedWeek>
  /** Rulebook 1.51.0 (Q2): each self-employed person's payment runs in the range, for the check lines. */
  timesheetSheets?: ReadonlyArray<WeeklyReportPaySheet>
  /** Every `operativeDayRateHistory` row (`parsePayRateHistoryDocument`). */
  payRateHistory?: ReadonlyArray<unknown>
  /** The roster's same-email profile map: other users document id → the id it kept. */
  userIdAliases?: Readonly<Record<string, string>>
  /** Clash approvals and dismissals. Without them every clash in the period is listed as open. */
  warningDecisions?: WeeklyReportWarningDecisions | null
  /** Rulebook 1.32.0 / 1.51.0: the viewer; rates and pay are shown per `canViewPersonPay`. */
  viewer?: Record<string, unknown> | null
  /** Show every rate and pay figure whoever views (tests only). Without it and with no viewer, pay is hidden. */
  showAllPay?: boolean
  /** Rulebook 1.53.0 (B7): the region's bank holidays (day keys); a bank holiday inside a leave record is not leave. */
  bankHolidayDayKeys?: readonly string[]
  /** Rulebook 1.70.0 §7, §11: former-person records (`deletedPeople`); their leave reads "Former: Jane Smith". */
  formerPeople?: ReadonlyArray<FormerPersonInput>
  /** `weeklyReportUnreadNotice`: printed under the Warnings Summary. It changes no figure. */
  unreadNotice?: string | null
}

const PROJECT_LOCATION_KINDS = new Set(['project', 'small_work'])
const ADDITIONAL_LOCATION_KINDS = new Set(['office', 'working_from_home', 'site_survey', 'custom'])

/** A place that is a job (Project Breakdown). */
export function weeklyReportIsProjectPlace(kind: string): boolean {
  return PROJECT_LOCATION_KINDS.has(kind)
}

/** Office, working from home, site survey or a custom place (Manager / Admin Additional Schedule). */
export function weeklyReportIsAdditionalPlace(kind: string): boolean {
  return ADDITIONAL_LOCATION_KINDS.has(kind)
}

const emailOf = (value: string | null | undefined): string => String(value ?? '').trim().toLowerCase()

/** The people unbooked and clash rows are named from: one `operatives` row per email, active ones when there are any. */
function rosterOperativesFor(operatives: ReadonlyArray<WeeklyReportOperative>): WeeklyReportOperative[] {
  const real = (operativesOnePerEmail(operatives as never) as unknown as WeeklyReportOperative[]).filter(
    (row) => !isAnonymisedDeletedProfile({ email: row.email, firstName: row.firstName, surname: row.lastName } as never)
  )
  const active = real.filter((row) => row.isActive !== false)
  return active.length > 0 ? active : real
}

export function weeklyReportFigures(input: WeeklyReportInput): WeeklyReportFigures {
  const { bookings, managerSiteBookings, subcontractorBookings, subcontractors, holidays, startDayKey, endDayKey } = input
  const users = input.users as WeeklyReportUser[]
  const operatives = input.operatives as WeeklyReportOperative[]
  const orgDetails = input.organization
  const timesheetWeeks = input.timesheetWeeks ?? []
  const timesheetSheets = (input.timesheetSheets ?? []) as WeeklyReportPaySheet[]
  const userIdAliases = input.userIdAliases ?? {}
  const warningDecisions = input.warningDecisions ?? null
  const bankHolidayDayKeys = input.bankHolidayDayKeys ?? []
  const payroll = orgDetails?.payrollTimePolicy
  const timeZone = organizationTimeZone(orgDetails?.countryCode)
  const dayOf = (date: RecordInstant): string => dayKeyInZone(date instanceof Date ? date : new Date(date), timeZone)
  const inRange = (key: string): boolean => key >= startDayKey && key <= endDayKey
  // Rulebook 1.53.0 (B9): every date on the report is written in the organisation zone, never the device's.
  const dayText = (key: string): string => englishDayKeyText(key, 'dayShortMonthYear')
  const mergedWorks = workDocuments(input.projects as WeeklyReportJob[], input.smallWorks as WeeklyReportJob[])
  const projectsById = jobsByIdAnyCase(mergedWorks.map((project) => [project.id, project]))

  const invoicing = orgDetails?.invoicing
  // The run holding the report's last day; 1.201.0: of the payment run setting in use then.
  const run = invoicing
    ? payRunsOverlapping({ range: { startDayKey: endDayKey, endDayKey }, invoicing, timeZone }).at(-1) ?? invoicingPeriod({
        referenceIso: dateFromDayKeyInZone(endDayKey, timeZone).toISOString(),
        timeZone,
        paymentRunMode: invoicing.paymentRunMode,
        ranges: parsePaymentRunDateRanges({ paymentRunDateRanges: invoicing.paymentRunDateRanges }),
        recurringRunStartDay: invoicing.recurringRunStartDay,
        recurringRunEndDay: invoicing.recurringRunEndDay,
      })
    : null
  const range = { start: startDayKey, end: endDayKey }
  // Rulebook §4.3 / §8 (1.19.0): the whole working-hours state; each day is priced under the rules in effect on it.
  const policyState: PayrollTimePolicyState = orgDetails?.payrollTimePolicyState ?? {
    current: payroll ?? DEFAULT_PAYROLL_POLICY,
    prior: orgDetails?.payrollTimePolicyPrior ?? null,
    effectiveFrom: orgDetails?.payrollTimePolicyEffectiveFrom ?? null,
    scheduled: orgDetails?.payrollTimePolicyScheduled ?? null,
  }
  const policyOn = (key: string): OrgPayrollTimePolicy => payrollTimePolicyForDayFromState(policyState, key)

  const periodOperativeBookings = bookings.filter((booking) => inRange(dayOf(booking.date)))
  // Rulebook 1.54.0 (owner decision 16 Nov): a switched-off schedule option never takes a booking off the report — it
  // only hides the option from pickers (§4.8), as on Daily Overview (1.53.0 A10) and the timesheets.
  const periodManagerBookings = managerSiteBookings.filter((booking) => inRange(dayOf(booking.date)))
  const periodSubBookings = subcontractorBookings.filter((booking) =>
    inRange(dayOf(booking.date))
  )

  const aliasIdsFor = (userId?: string): string[] => {
    if (!userId) return []
    const person = users.find((entry) => entry.id === userId)
    const email = emailOf(person?.email)
    const sameEmail = email ? users.filter((entry) => emailOf(entry.email) === email).map((entry) => entry.id) : []
    return Array.from(new Set([userId, ...sameEmail, ...rosterAliasIdsFor(userId, userIdAliases)]))
  }
  // The roster's kept id for a same-email profile (pay rows are per person, never per display name).
  const keptUserId = (id: string): string => {
    const lower = id.trim().toLowerCase()
    const hit = Object.entries(userIdAliases).find(([alias]) => alias.trim().toLowerCase() === lower)
    return hit ? hit[1] : id
  }

  // Rulebook 1.51.0 §7: the people of the report as `weeklyReportPayRows` reads them — every id each person goes by
  // (`overtimePersonIds`: own, former and same-email ids, `operatives` rows on their email) plus the roster fold's ids.
  const people: CanonicalPayPerson[] = []
  const linked = new Map<string, { user?: WeeklyReportUser; operative?: WeeklyReportOperative }>()
  const personByKey = new Map<string, CanonicalPayPerson>()
  const roster = users as unknown as Array<Record<string, unknown>>
  const linkedOperativeOf = (user: WeeklyReportUser): WeeklyReportOperative | undefined =>
    timesheetLinkedOperative(user as never, operatives as never) as unknown as WeeklyReportOperative | undefined
  for (const user of users) {
    if (keptUserId(user.id).trim().toLowerCase() !== user.id.trim().toLowerCase()) continue
    const operative = linkedOperativeOf(user)
    const aliases = aliasIdsFor(user.id)
    const person: CanonicalPayPerson = {
      id: user.id,
      name: weeklyReportPersonName(user, operative),
      role: weeklyReportPersonRole(user, operative),
      ids: Array.from(new Set([...overtimePersonIds({ person: user as never, roster: users as never, operatives: operatives as never }), ...aliases])),
      operativeIds: personRateHistoryIds(user as never, operatives as never, { aliasUserIds: aliases, extraOperativeIds: [operative?.id] }).operativeIds,
      user: user as never,
      operative: (operative ?? null) as never,
      ghost: (user as { ghost?: unknown }).ghost === true,
      hasLineManager: hasActiveLineManager(user as never, roster as never),
      paySubject: user as unknown as Record<string, unknown>,
    }
    people.push(person)
    personByKey.set(user.id, person)
    linked.set(user.id, { user, operative })
  }
  const personForBooking = (input: { userId?: string; operativeId?: string }): CanonicalPayPerson | null => {
    const { user, operative } = weeklyReportUserAndOperative(users, operatives, { ...input, aliases: userIdAliases })
    if (user) {
      const found = personByKey.get(keptUserId(user.id)) ?? personByKey.get(user.id)
      if (found) return found
    }
    if (!operative) return null
    // A catalogue `operatives` row with no account is its own person.
    let person = personByKey.get(`operative:${operative.id}`)
    if (!person) {
      person = {
        id: operative.id,
        name: weeklyReportPersonName(undefined, operative),
        role: weeklyReportPersonRole(undefined, operative),
        ids: [operative.id],
        operativeIds: [operative.id],
        user: null,
        operative,
        paySubject: { id: operative.id, email: operative.email ?? '', role: 'operative', operativeMode: true, catalogueOperative: true },
      }
      people.push(person)
      personByKey.set(`operative:${operative.id}`, person)
      linked.set(operative.id, { operative })
    }
    return person
  }
  // Each booking's person exactly as before (`findUserAndOperative`): its stored id joins that person's ids.
  const claim = (personId: string | undefined, person: CanonicalPayPerson | null) => {
    if (!personId || !person) return
    if (!(person.ids ?? []).some((id) => normalizeDocumentId(id) === normalizeDocumentId(personId))) {
      person.ids = [...(person.ids ?? []), personId]
    }
  }

  const payBookings: WeeklyReportPayBooking[] = []
  for (const booking of periodOperativeBookings) {
    claim(booking.operativeId, personForBooking({ operativeId: booking.operativeId }))
    const project = projectsById.get(booking.projectId ?? '')
    payBookings.push({
      id: booking.id,
      collection: 'bookings',
      personId: booking.operativeId,
      dayKey: dayOf(booking.date),
      timeSlot: String(booking.timeSlot),
      workStartTime: booking.workStartTime ?? null,
      workEndTime: booking.workEndTime ?? null,
      isBreakRemoved: booking.isBreakRemoved === true,
      otMultiplierOverride: booking.otMultiplierOverride ?? null,
      // Cancelled bookings are not work (`bookingOccupiesDay`, inside the rule).
      status: String(booking.status ?? ''),
      jobId: booking.projectId,
      jobNumber: project?.jobNumber ?? '',
      jobName: project?.siteName ?? '',
      locationKind: project?.jobType === 'Small Works' ? 'small_work' : 'project',
    })
  }
  for (const booking of periodManagerBookings) {
    const job = booking.locationType === 'project' || booking.locationType === 'small_work'
    // Rulebook 1.53.0 (B8): a job booking with no `locationId` (its job deleted) is still worked and paid, as on the
    // timesheet; it reads "Deleted job" (`ORPHAN_BOOKING_LABEL`).
    claim(booking.userId, personForBooking({ userId: booking.userId }))
    const project = job && booking.locationId ? projectsById.get(String(booking.locationId)) : undefined
    payBookings.push({
      id: booking.id,
      collection: 'managerSiteBookings',
      personId: booking.userId,
      dayKey: dayOf(booking.date),
      timeSlot: String(booking.timeSlot),
      workStartTime: booking.workStartTime ?? null,
      workEndTime: booking.workEndTime ?? null,
      isBreakRemoved: booking.isBreakRemoved === true,
      otMultiplierOverride: booking.otMultiplierOverride ?? null,
      jobId: job && booking.locationId ? String(booking.locationId) : null,
      jobNumber: project?.jobNumber ?? '',
      jobName: project?.siteName ?? (job ? ORPHAN_BOOKING_LABEL : ''),
      locationKind: booking.locationType,
    })
  }
  for (const week of timesheetWeeks) claim(week.userId, personForBooking({ userId: week.userId }))
  // Pay strip (review #342, #347): the people whose pay the Pay Summary reads — rulebook 1.106.0 `weeklyReportPricedPeople`,
  // matched exactly as `weeklyReportPayRows` matches them; catalogue operatives only as `catalogueOperativePaySubjects` reads them.
  const priced = weeklyReportPricedPeople({
    people,
    bookings: payBookings,
    timesheetWeeks: timesheetWeeks as never,
    sheets: timesheetSheets,
    operatives: operatives.map((row) => ({ id: row.id, email: row.email ?? '', linkedUserId: row.linkedUserId ?? '' })),
    users: users as never,
  })
  const pricedUserIds = new Set<string>(priced.userIds)
  const pricedCatalogueOperativeIds = new Set<string>(priced.catalogueOperativeIds)

  // Rulebook 1.51.0 §7 (Q1–Q3): the Pay Summary, check lines and every booking's paid hours and days.
  const currencyCode = resolveOrganizationCurrency(orgDetails as never)
  const pay = weeklyReportPayRows({
    people,
    bookings: payBookings,
    timesheetWeeks: timesheetWeeks as never,
    sheets: timesheetSheets,
    roster,
    organization: policyState,
    payRateHistory: (input.payRateHistory ?? []) as never,
    range,
    timeZone,
    viewer: input.viewer ?? null,
    showAllPay: input.showAllPay ?? false,
    currency: currencyCode,
  })
  const bookingById = new Map<string, WeeklyReportPlaceBooking>(periodManagerBookings.map((booking) => [booking.id, booking]))

  const projectGroupsMap = new Map<string, WeeklyReportProjectGroup>()
  const projectRowByPerson = new Map<string, WeeklyReportProjectGroup['rows'][number]>()
  const addProjectRow = (key: string, projectName: string, jobNumber: string, personId: string | null, bookingPersonId: string, hours: number, days: number) => {
    const owner = personId ? linked.get(personId) : undefined
    const fallback = owner ? undefined : weeklyReportUserAndOperative(users, operatives, { operativeId: bookingPersonId, userId: bookingPersonId, aliases: userIdAliases })
    const user = owner?.user ?? fallback?.user
    const operative = owner?.operative ?? fallback?.operative
    const person = personId ? personByKey.get(personId)?.name ?? personByKey.get(`operative:${personId}`)?.name ?? weeklyReportPersonName(user, operative) : weeklyReportPersonName(user, operative)
    const role = weeklyReportPersonRole(user, operative)
    const trade = weeklyReportPersonTrade(user, operative)
    const group =
      projectGroupsMap.get(key) ||
      ({ projectName, jobNumber, rows: [], projectTotal: 0, projectHours: 0 } satisfies WeeklyReportProjectGroup)
    // Rulebook 1.53.0 (B14): one row per person (their id), never per name and role — two people with the same name
    // are two rows, and one person under two ids (matched to the same person) is one.
    const personKey = personId ? `person:${normalizeDocumentId(personId)}` : `booking:${normalizeDocumentId(bookingPersonId)}`
    const rowKey = `${key}|${personKey}`
    const existing = projectRowByPerson.get(rowKey)
    if (existing) {
      existing.days += days
      existing.hours += hours
      if (existing.trade === 'General' && trade !== 'General') existing.trade = trade
    } else {
      const row = { person, trade, role, hours, days }
      projectRowByPerson.set(rowKey, row)
      group.rows.push(row)
    }
    group.projectTotal += days
    group.projectHours += hours
    projectGroupsMap.set(key, group)
  }

  const managerScheduleRows: WeeklyReportManagerScheduleRow[] = []
  let managerScheduleTotal = 0
  const projectNames = new Map(Array.from(projectsById.entries()).map(([id, p]) => [id, p.siteName || p.jobNumber]))
  for (const row of pay.paidDays) {
    if (weeklyReportIsProjectPlace(row.locationKind)) {
      if (row.source === 'live') {
        const project = row.jobId ? projectsById.get(row.jobId) : undefined
        // A booking whose job was deleted still counts, under "Deleted job" (rulebook).
        addProjectRow(
          project?.id ?? `deleted:${row.jobId}`,
          bookingJobLabel(project ? project.siteName || project.jobNumber : null),
          project?.jobNumber || '—',
          row.personId,
          row.bookingPersonId,
          row.hours,
          row.days
        )
      } else {
        const jobNumber = row.jobNumber || 'N/A'
        // 1.203.0: an overtime line's job is the job itself ("Leaky Tap (Overtime)" is Leaky Tap): one table for each project.
        const projectName = (row.isOvertime ? row.jobName.replace(/ \(Overtime\)$/, '') : row.jobName) || 'Unknown'
        const matched = mergedWorks.find((project) => project.jobNumber === row.jobNumber && (project.siteName || project.jobNumber) === projectName)
        addProjectRow(matched?.id || `timesheet|${projectName}|${jobNumber}`, matched?.siteName || projectName, matched?.jobNumber || jobNumber, row.personId, row.bookingPersonId, row.hours, row.days)
      }
      continue
    }
    if (!weeklyReportIsAdditionalPlace(row.locationKind)) continue
    const owner = row.personId ? personByKey.get(row.personId) ?? null : null
    const booking = bookingById.get(row.bookingId)
    const location =
      row.source === 'live' && booking
        ? managerSiteBookingDisplayTitle(booking as never, projectNames)
        : row.locationKind === 'custom'
          ? row.jobName.trim() && row.jobName.trim() !== '—' ? row.jobName.trim() : 'Custom'
          : row.locationKind === 'office'
            ? 'Office'
            : row.locationKind === 'working_from_home'
              ? 'Working from home'
              : 'Site survey'
    managerScheduleRows.push({
      person: owner?.name ?? 'Unknown',
      role: owner?.role ?? 'User',
      location,
      time: row.time,
      hours: Math.round(row.hours * 100) / 100,
      days: Math.round(row.days * 100) / 100,
    })
    managerScheduleTotal += row.days
  }
  managerScheduleRows.sort((a, b) => a.person.localeCompare(b.person) || a.location.localeCompare(b.location))
  managerScheduleTotal = Math.round(managerScheduleTotal * 100) / 100

  const feedRange = { start: dateFromDayKeyInZone(startDayKey, timeZone), end: dateFromDayKeyInZone(endDayKey, timeZone) }
  const moneyRows = (kind: 'priceWork' | 'expenses'): WeeklyReportMoneyRow[] =>
    timesheetFeedMoneyLines(timesheetWeeks as never, kind, feedRange, timeZone)
      // Rulebook 1.53.0 (B9): sorted by the real organisation day, the date written in the organisation zone.
      .map(({ weekIndex, line }) => {
        const week = timesheetWeeks[weekIndex]
        const key = documentDayKey(line.date, timeZone) ?? ''
        return {
          sortKey: key,
          person: week.personName,
          title: String(line.title),
          jobNumber: kind === 'priceWork' ? priceWorkJobNumberText(line.jobNumber) : String(line.jobNumber),
          date: dayText(key),
          // Rulebook 1.45.0: the entry's evidence count (`claimEvidenceCountText`) beside its description.
          details: [line.details, claimEvidenceCountText(week.evidenceCounts?.[normalizeDocumentId(line.id)])].filter(Boolean).join(' · '),
          amount: Number(line.amount),
        }
      })
      .sort((a, b) => a.person.localeCompare(b.person) || a.sortKey.localeCompare(b.sortKey))
      .map(({ sortKey: _sortKey, ...row }) => row)
  const priceWorkRows = moneyRows('priceWork')
  const priceWorkTotal = Math.round(priceWorkRows.reduce((sum, row) => sum + row.amount, 0) * 100) / 100
  const expenseRows = moneyRows('expenses')
  const expenseTotal = Math.round(expenseRows.reduce((sum, row) => sum + row.amount, 0) * 100) / 100

  const subContractorRows: WeeklyReportSubRow[] = periodSubBookings.map((booking) => {
    const project = projectsById.get(booking.projectId ?? '')
    const sub = subcontractors.find((entry) => entry.id === booking.subcontractorId)
    const people = resolveSubcontractorBookingPeople(booking, sub as never)
    // Rulebook 1.51.0 §7 (Q4c): custom hours are hours worked ÷ that day's paid day (`subcontractorDayValue`).
    const dayKey = dayOf(booking.date)
    const dayPolicy = policyOn(dayKey)
    const hours = payrollHoursResult({
      booking: {
        timeSlot: booking.timeSlot,
        workStartTime: booking.workStartTime,
        workEndTime: booking.workEndTime,
        isBreakRemoved: booking.isBreakRemoved === true,
      } as never,
      dayKey,
      policy: dayPolicy,
      timeZone,
    })
    const days = subcontractorDayValue(booking.timeSlot, { hours, standardDayHours: weekdayPaidHours(dayPolicy) })
    return {
      projectName: bookingJobLabel(project?.siteName || project?.jobNumber),
      jobNumber: project?.jobNumber || '—',
      subContractor: formatSubcontractorBookingLabel(sub?.name || 'Sub contractor', []),
      people: people.join(', ') || '—',
      type: sub?.subcontractorType || '—',
      time: booking.workStartTime && booking.workEndTime
        ? `${booking.workStartTime} – ${booking.workEndTime}`
        : booking.timeSlot,
      days,
    }
  })
  const subContractorTotal = Math.round(
    subContractorRows.reduce((sum, row) => sum + row.days, 0) * 100
  ) / 100

  // Rulebook 1.51.0 §7 (Q4b): leave matched to a person under every id and email (`weeklyReportLeaveRows`).
  const leave = weeklyReportLeaveRows({
    records: holidays.map((holiday) => {
      const keys = holidayRecordDayKeys(holiday, timeZone)
      return {
        id: holiday.id,
        userId: holiday.userId ?? null,
        operativeId: holiday.operativeId ?? null,
        startDayKey: keys.startDayKey,
        endDayKey: keys.endDayKey,
        timeSlot: holiday.timeSlot as string,
        status: holiday.status as string,
      }
    }),
    people: weeklyReportLeavePeople(users, operatives, userIdAliases),
    range,
    timeZone,
    nonWorkingDayKeys: bankHolidayDayKeys,
    formerPeople: input.formerPeople ?? [],
  })
  const annualLeaveRows: WeeklyReportLeaveRow[] = leave.rows.map((row) => ({ person: row.person, role: row.role, days: row.days, type: row.type }))
  const annualLeaveTotal = leave.total

  // Rulebook 1.51.0 §7 (Q4d): a clash row states facts only (`weeklyReportClashDetail`), never an app instruction.
  const clashDetail = (row: { dayKey: string; places: ClashRowPlace[] }) =>
    weeklyReportClashDetail({ dayText: dayText(row.dayKey), places: row.places.map((place) => ({ label: place.label, time: place.time })) })
  const warningDetection = orgDetails?.warningDetection
  const rosterOperatives = rosterOperativesFor(operatives)
  const warnings: WeeklyReportWarningRow[] = []
  const approvedClashes: WeeklyReportApprovedClashRow[] = []
  const decisions = warningDecisions
    ? {
        resolvedKeys: warningDecisions.resolvedKeys,
        // Only approvals count as approved (`approvedWarningKeys`); never fall back to dismissed keys.
        approvedKeys: warningDecisions.approvedKeys ?? [],
        acceptedClashes: warningDecisions.acceptedClashes,
      }
    : null
  type ClashFacts = {
    bookingAId: string
    bookingBId: string
    resolutionKey?: string
    pairs?: Array<{ bookingAId: string; bookingBId: string }>
  }
  const approvedRow = (clash: ClashFacts, dayKey: string, person: string, detail: string, kind: 'operative' | 'manager'): WeeklyReportApprovedClashRow => ({
    ...(clash.pairs ? { pairs: clash.pairs } : {}),
    dayKey,
    date: dayText(dayKey),
    priority: kind === 'operative' ? 'High' : 'Medium',
    type: kind === 'operative' ? 'Booking clash' : 'Manager overlap',
    person,
    detail,
    bookingAId: clash.bookingAId,
    bookingBId: clash.bookingBId,
    resolutionKey: clashResolutionKey(clash),
  })

  // §5: a dismissed clash (`resolvedWarningKeys`) is no longer open (`isWarningActive`), and it is not approved
  // either, so it is in neither list. A cluster stays open while any of its pairs is still active.
  const clashStillOpen = (clash: ClashFacts): boolean => {
    if (!decisions) return true
    const rows = clash.pairs && clash.pairs.length > 0 ? clash.pairs : [clash]
    return rows.some((row) =>
      isWarningActive(
        { resolutionKey: clashResolutionKey(row), bookingAId: row.bookingAId, bookingBId: row.bookingBId },
        decisions
      )
    )
  }

  // Each booking's named slot under the working hours in effect on its own day (1.23.0).
  const workingHours = orgDetails?.payrollTimePolicyState ?? payroll ?? DEFAULT_PAYROLL_POLICY
  if (warningDetection?.detectClashes) {
    for (const row of operativeClashRows({
      bookings,
      operatives: rosterOperatives,
      users,
      jobs: mergedWorks,
      day: workingHours,
      userIdAliases,
      timeZone,
    })) {
      if (!inRange(row.dayKey)) continue
      const clash: ClashFacts = {
        bookingAId: row.group.bookingAId,
        bookingBId: row.group.bookingBId,
        resolutionKey: row.group.resolutionKey,
        pairs: row.group.pairs.map((pair) => ({ bookingAId: pair.bookingAId, bookingBId: pair.bookingBId })),
      }
      // A cluster is approved only when every overlapping pair is (`isClashGroupApproved`).
      if (decisions && isClashGroupApproved(clash, decisions)) {
        approvedClashes.push(approvedRow(clash, row.dayKey, row.name, clashDetail(row), 'operative'))
        continue
      }
      if (!clashStillOpen(clash)) continue
      warnings.push({
        status: WEEKLY_REPORT_WARNING_OPEN,
        priority: 'High',
        type: 'Booking clash',
        date: dayText(row.dayKey),
        description: row.name,
        detail: clashDetail(row),
        forPerson: row.name,
      })
    }
    for (const row of managerClashRows({
      managerBookings: managerSiteBookings,
      bookings,
      operatives,
      users,
      jobs: mergedWorks,
      day: workingHours,
      userIdAliases,
      timeZone,
    })) {
      if (!inRange(row.dayKey)) continue
      const clash: ClashFacts = {
        bookingAId: row.group.bookingAId,
        bookingBId: row.group.bookingBId,
        resolutionKey: row.group.resolutionKey,
      }
      if (decisions && isClashApproved(clash, decisions)) {
        approvedClashes.push(approvedRow(clash, row.dayKey, row.name, clashDetail(row), 'manager'))
        continue
      }
      if (!clashStillOpen(clash)) continue
      warnings.push({
        status: WEEKLY_REPORT_WARNING_OPEN,
        priority: 'Medium',
        type: 'Manager overlap',
        date: dayText(row.dayKey),
        description: row.name,
        detail: clashDetail(row),
        forPerson: row.name,
      })
    }
  }

  if (warningDetection) {
    for (const row of unbookedLabourRows(
      unbookedLabourInputFromRecords({
        bookings,
        managerSiteBookings,
        operatives,
        users,
        holidays,
        warningDetection,
        payrollPolicy: payroll,
        payrollPolicyState: orgDetails?.payrollTimePolicyState ?? null,
        startDayKey,
        endDayKey,
        timeZone,
        // Rulebook 1.53.0 (B6): every id a person goes by, as on the Warnings page.
        userIdAliases,
        // Rulebook 1.120.0 §5 (owner decision 8 Dec, item 6): nobody is unbooked on a bank holiday, as on Warnings.
        bankHolidayDayKeys,
      })
    )) {
      // Rulebook 1.53.0 (B6): a dismissed or approved unbooked row is not open (`isWarningActive`), as on Warnings.
      if (decisions && !isWarningActive({ resolutionKey: row.id }, decisions)) continue
      warnings.push({
        status: WEEKLY_REPORT_WARNING_OPEN,
        priority: 'High',
        type: 'Unbooked labour',
        date: dayText(row.dayKey),
        description: row.operativeName,
        detail: row.message,
        forPerson: row.operativeName,
      })
    }
  }

  const round2 = (value: number) => Math.round(value * 100) / 100
  const projectGroups = Array.from(projectGroupsMap.values())
    .map((group) => ({
      ...group,
      rows: group.rows.map((row) => ({ ...row, hours: round2(row.hours), days: round2(row.days) })),
      projectTotal: round2(group.projectTotal),
      projectHours: round2(group.projectHours),
    }))
    .sort((a, b) => a.projectName.localeCompare(b.projectName))
  const allProjectWorkTotal = round2(projectGroups.reduce((sum, group) => sum + group.projectTotal, 0))
  const allProjectHoursTotal = round2(projectGroups.reduce((sum, group) => sum + group.projectHours, 0))

  // Rulebook 1.29.0 §7: the PAYE overtime section, live from the bookings (labour and job-linked manager site).
  const jobFor = (id: string | undefined) => (id ? projectsById.get(id) : undefined)
  const overtimeBookings: OvertimeBookingInput[] = [
    ...periodOperativeBookings.filter((booking) => bookingOccupiesDay(booking.status)).map((booking) => ({
      id: booking.id,
      collection: 'bookings',
      personId: booking.operativeId,
      dayKey: dayOf(booking.date),
      timeSlot: String(booking.timeSlot),
      workStartTime: booking.workStartTime ?? null,
      workEndTime: booking.workEndTime ?? null,
      isBreakRemoved: booking.isBreakRemoved === true,
      otMultiplierOverride: booking.otMultiplierOverride ?? null,
      status: String(booking.status),
      jobId: booking.projectId,
      jobNumber: jobFor(booking.projectId ?? undefined)?.jobNumber ?? '',
      jobName: jobFor(booking.projectId ?? undefined)?.siteName ?? '',
    })),
    ...periodManagerBookings
      .filter((booking) => (booking.locationType === 'project' || booking.locationType === 'small_work') && booking.locationId)
      .map((booking) => ({
        id: booking.id,
        collection: 'managerSiteBookings',
        personId: booking.userId,
        dayKey: dayOf(booking.date),
        timeSlot: String(booking.timeSlot),
        workStartTime: booking.workStartTime ?? null,
        workEndTime: booking.workEndTime ?? null,
        isBreakRemoved: booking.isBreakRemoved === true,
        otMultiplierOverride: booking.otMultiplierOverride ?? null,
        jobId: booking.locationId ?? null,
        jobNumber: jobFor(booking.locationId ?? undefined)?.jobNumber ?? '',
        jobName: jobFor(booking.locationId ?? undefined)?.siteName ?? '',
      })),
  ]
  const payePeople = users
    .filter((user) => !isAnonymisedDeletedProfile(user as never))
    .map((user) => {
      const operative = linkedOperativeOf(user)
      return {
        id: user.id,
        name: weeklyReportPersonName(user, operative),
        // 1.32.0: the one all-records-per-person rule (`overtimePersonIds`), plus the roster fold's aliases.
        ids: [...overtimePersonIds({ person: user as never, roster: users as never, operatives: operatives as never }), ...aliasIdsFor(user.id)],
        employmentType: user.employmentType ?? null,
        employmentTypeTransitionFrom: user.employmentTypeTransitionFrom ?? null,
        employmentTypeEffectiveAt: user.employmentTypeEffectiveAt ?? null,
      }
    })
  // Pay strip (review #342): the PAYE overtime section reads the employment type of every person with a booking in the
  // range (matched by their `ids`, without case, as `payeOvertimeLines` does), so their pay is waited for too.
  const overtimeBookingKeys = new Set(overtimeBookings.map((booking) => normalizeDocumentId(booking.personId)).filter(Boolean))
  for (const person of payePeople) {
    if (person.ids.some((id) => overtimeBookingKeys.has(normalizeDocumentId(id)))) pricedUserIds.add(person.id)
  }
  const payeOvertimeRows: WeeklyReportPayeOvertimeCells[] = weeklyReportPayeOvertime({
    people: payePeople as never,
    bookings: overtimeBookings,
    organization: policyState,
    timeZone,
    range,
  }).map((row) => ({
    person: row.name,
    jobNumber: row.jobNumber,
    jobName: row.jobName,
    overtimeHours: row.overtimeHours,
    label: row.label,
    hoursCell: row.changedFromOrganization ? `${row.multiplierText} (${OVERTIME_RATE_CHANGED_MARK}, ×${row.organizationMultiplier})` : row.multiplierText,
    changedFromOrganization: row.changedFromOrganization,
  }))
  const payeOvertimeTotal = Math.round(payeOvertimeRows.reduce((sum, row) => sum + row.overtimeHours, 0) * 100) / 100

  return {
    payeOvertimeRows,
    payeOvertimeTotal,
    pricedUserIds: [...pricedUserIds].sort(),
    pricedCatalogueOperativeIds: [...pricedCatalogueOperativeIds].sort(),
    organizationName: input.organizationName,
    range: { startDayKey, endDayKey },
    periodText: paymentRunPeriodText(startDayKey, endDayKey),
    invoicingPeriodLabel: run ? paymentRunPeriodText(run.startDayKey, run.endDayKey) : '—',
    timeZone,
    currencyCode,
    warnings,
    approvedClashes: approvedClashes.sort(
      (a, b) => a.dayKey.localeCompare(b.dayKey) || a.person.localeCompare(b.person)
    ),
    projectGroups,
    allProjectWorkTotal,
    subContractorRows,
    subContractorTotal,
    annualLeaveRows,
    annualLeaveTotal,
    managerScheduleRows,
    managerScheduleTotal,
    priceWorkRows,
    priceWorkTotal,
    expenseRows,
    expenseTotal,
    paySummary: pay.people,
    grandTotal: pay.grandTotal,
    payHiddenPeople: pay.hiddenPeople,
    allProjectHoursTotal,
    unmatchedLeave: leave.unmatched,
    ...(input.unreadNotice ? { unreadNotice: input.unreadNotice } : {}),
  }
}

/**
 * Rulebook 1.51.0 (Q4b): the people annual leave is matched to — each kept users document with every id it goes by
 * (`overtimePersonIds`, the roster fold's ids) and its email, and each `operatives` row with no account.
 */
export function weeklyReportLeavePeople(
  users: ReadonlyArray<WeeklyReportUser>,
  operatives: ReadonlyArray<WeeklyReportOperative>,
  userIdAliases: Readonly<Record<string, string>> = {}
): WeeklyReportLeavePerson[] {
  const out: WeeklyReportLeavePerson[] = []
  const claimed = new Set<string>()
  const aliasesOf = (id: string) => rosterAliasIdsFor(id, userIdAliases)
  // Review of #329: only the kept users document of each person (`userIdAliases`), so a row is named from the live
  // record, never a same-email duplicate; the duplicate's ids are in the kept person's ids.
  const kept = (id: string) => {
    const lower = id.trim().toLowerCase()
    const hit = Object.entries(userIdAliases).find(([alias]) => alias.trim().toLowerCase() === lower)
    return !hit || hit[1].trim().toLowerCase() === lower
  }
  for (const user of users) {
    if (!kept(user.id)) continue
    const operative = timesheetLinkedOperative(user as never, operatives as never) as unknown as WeeklyReportOperative | undefined
    const ids = Array.from(new Set([...overtimePersonIds({ person: user as never, roster: users as never, operatives: operatives as never }), ...aliasesOf(user.id)]))
    ids.forEach((id) => claimed.add(normalizeDocumentId(id)))
    out.push({ id: user.id, name: weeklyReportPersonName(user, operative), role: weeklyReportPersonRole(user, operative), ids, email: user.email || null })
  }
  for (const operative of operatives) {
    if (claimed.has(normalizeDocumentId(operative.id))) continue
    out.push({ id: operative.id, name: weeklyReportPersonName(undefined, operative), role: weeklyReportPersonRole(undefined, operative), ids: [operative.id], email: operative.email || null })
  }
  return out
}
