/**
 * iOS parity source: Views/DailyOverviewView.swift grouping + unbooked labour
 * Spec: docs/ios-parity/sections/22-daily-overview.md
 *
 * Rulebook 1.118.0 §6 (P16): the Daily Overview builder is the rulebook's `dailyOverviewDay` (`lib/canonical/
 * dailyOverview.ts`), which web, iOS and Android all call. This file is a thin wrapper: it turns the web stores'
 * objects into the rulebook's plain JSON input (day keys, ISO-8601 instants, the organisation zone), calls
 * `dailyOverviewDay`, and turns the rows' document ids back into the web objects the screens show. Daily Overview and
 * the Home team panels keep calling `buildDailyOverview`; `dailyOverviewGolden.test.ts` proves nothing they show
 * changed.
 *
 * Hours (rulebook §6, 1.20.2) are the pay rule's for the viewed day: each row's `payrollHoursResult.totalPaidHours`
 * with `bookingHoursLabel`, and the day's total is the sum of `totalPaidHours`, split into standard hours and hours at
 * the multiplier.
 */

import {
  DEFAULT_PAYROLL_POLICY,
  UNKNOWN_BOOKED_PERSON,
  dailyOverviewDay,
  findWorkById,
  initialsFrom,
  normalizeWorkId,
  type DailyOverviewDayInput,
  type DailyOverviewLeaveRow,
  type DailyOverviewUnbookedRow,
  type JobAccessViewer,
  type PayrollTimePolicyState,
  type ScheduleCellKind,
  type WeekendCoverage,
} from '@/lib/canonical'
import { addLondonDays, dateFromDayKey, dayKey } from '@/lib/ios-parity/londonTime'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'
import {
  estimatedPaidHours,
  estimatedWorkedHours,
  formatClockFromMinutes,
  formatHoursLabel as overviewFormatHours,
  parseMinutes,
} from '@/lib/scheduling/paidHours'
import type { OrgPayrollTimePolicy } from '@/lib/settings/organizationSettings'
import type { Booking, HolidayBooking, Operative, Project, User } from '@/types'
import type { ManagerLocationType, ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { LeaveCoverageWarning } from '@/lib/warnings/leaveCoverageWarnings'

export type OverviewSubcontractorBooking = {
  id: string
  subcontractorId: string
  projectId: string
  date: Date
  timeSlot?: string
  workStartTime?: string
  workEndTime?: string
  status?: string
  bookedContactIds?: string[]
  bookedOperativeNames?: string[]
}

export type OverviewPersonRow = {
  id: string
  personKey: string
  name: string
  initials: string
  subtitle: string
  pillText: string
  hours: number
  bookedOperativeNames: string[]
  kind: 'operative' | 'manager' | 'subcontractor'
  bookingId?: string
  userId?: string
  operativeId?: string
  projectId?: string
  locationType?: ManagerLocationType
  customLocationName?: string
  timeSlotRaw?: string
  workStartTime?: string
  workEndTime?: string
  /** 1.39.0: clock hours at the multiplier in this row and their multiplier (`payrollMultipliedHours`), for the job line. */
  otClockHours?: number
  otMultipliers?: number[]
  /**
   * Display only (UI pack U1): the row's paid hours and the paid hours at a multiplier (`scheduleCellHours` of each
   * booking's `payrollHoursResult`, added up when one person has several bookings on the job) and the tile kind the
   * scheduling week shows for them (`scheduleCellKind`). Never changes a figure.
   */
  cellPaidHours: number
  cellOvertimeHours: number
  cell: ScheduleCellKind
  /** The stored slot every booking of this row shares, or null once two of them differ (for `scheduleCellKind`). */
  cellSlot: string | null
  /** Display only (UI pack U2): each booking's shift and clock range (`bookingTimesParts`), in `subtitle` order. */
  bookingParts: { shift: string; times: string | null }[]
  /** Rulebook 1.120.0 §6 (item 8): the row is in the overtime colour (its Type chip is "OT only"). */
  overtimeColour: boolean
}

/**
 * A manager site booking off a job (Office, Working from home, Site survey, a custom place) as a Daily Overview row:
 * the same display fields as a job's row (`bookingTimesParts`, `scheduleCellKind`, `bookingHoursLabel`) plus the
 * booking itself, which the row's Change button opens. Display only: never counted in a figure (owner report 17 Nov).
 */
export type OverviewPlaceRow = OverviewPersonRow & { booking: ManagerSiteBooking }

export { overviewFormatHours, parseMinutes, estimatedPaidHours, estimatedWorkedHours }

export type DailyOverviewModel = {
  day: Date
  dayLabel: string
  isToday: boolean
  isWeekday: boolean
  labourHours: number
  /** Of `labourHours`, the standard hours (`payrollHoursResult.standardHours`, the pay rule's, not clock hours). */
  standardWorkedHours: number
  /** Of `labourHours`, clock hours at the multiplier, before it (1.20.3: before any unpaid break taken off them). */
  overtimeWorkedHours: number
  /**
   * Rulebook 1.20.3: the unpaid break taken off hours at the multiplier as plain hours (`payrollMultipliedHours`), so
   * standard + overtime × multiplier − this = `labourHours`. 0 when none.
   */
  overtimeBreakHours: number
  /** Rulebook 1.121.3 §6: the three figures above as the screen prints them (`formatOverviewHours`, no unit). */
  labourHoursText: string
  standardWorkedHoursText: string
  overtimeWorkedHoursText: string
  /**
   * Rulebook 1.120.0 §6: `overtimeTotalText` for the day's hours at the multiplier ("4.5h OT × 1.5 = 6.75h"); null when
   * there are none or they are at several rates.
   */
  overtimeText: string | null
  /** That day's multiplier for the overtime hours (`payrollOutsideMultiplier`, or the booking's own). */
  overtimeMultiplier: number
  peopleCount: number
  jobsCount: number
  bookedPeopleCount: number
  unbookedCount: number
  unbookedNames: string[]
  /** The same people, name and missing hours apart (rulebook `DailyOverviewUnbookedRow`). */
  unbookedRows: DailyOverviewUnbookedRow[]
  /**
   * The day's "Half-day unbooked" rows (`leaveCoverageRows` kind `leave_cover`, rulebook §5 / §9), the same
   * rows Warnings lists for this day, in the viewer's Daily Overview scope (`dailyOverviewScopeFor`).
   */
  leaveCoverRows: LeaveCoverageWarning[]
  officeCount: number
  wfhCount: number
  onSiteCount: number
  officeBookings: ManagerSiteBooking[]
  wfhBookings: ManagerSiteBooking[]
  siteSurveyBookings: ManagerSiteBooking[]
  customGroups: { name: string; bookings: ManagerSiteBooking[] }[]
  /**
   * Display only (owner report 17 Nov): the "Other" card's rows under their place — Office, Working from home, then
   * each custom place by name — built like a job's rows. A booking whose person has no name is "Unknown person".
   */
  otherGroups: { kind: 'office' | 'working_from_home' | 'custom'; name: string; rows: OverviewPlaceRow[] }[]
  /** Display only: the "Site survey" card's rows, built like `otherGroups`. */
  siteSurveyRows: OverviewPlaceRow[]
  holidays: HolidayBooking[]
  /**
   * Rulebook 1.121.3 §6: the "Annual leave" card's rows ready to show (`dailyOverviewDay().leaveRows`), one per
   * `holidays` entry in the same order: name and slot ("Full day", "AM 07:30–11:45") under the day's working hours.
   */
  leaveRows: DailyOverviewLeaveRow[]
  projectCards: {
    project: Project
    bookings: Booking[]
    isSmallWorks: boolean
    people: OverviewPersonRow[]
    peopleCount: number
    bookedHours: number
    /** 1.39.0: "60.5h booked (incl. 12h OT × 1.5)" (`bookedWithOvertimeText`). */
    bookedText: string
    /** Clock hours at a multiplier on the job (the sum behind `bookedText`). */
    overtimeClockHours: number
    /** The one overtime rate on the job that day; null with several rates (or none). */
    overtimeMultiplier: number | null
  }[]
  empty: boolean
}

export { UNKNOWN_BOOKED_PERSON, initialsFrom, normalizeWorkId, findWorkById }

function placeholderProject(id: string): Project {
  return {
    id,
    jobNumber: id.slice(0, 8) || 'Job',
    siteName: 'Unknown job',
    addressLine1: '',
    townCity: '',
    postcode: '',
    client: { id: '', name: '', createdAt: new Date(), updatedAt: new Date() },
    startDate: new Date(),
    endDate: new Date(),
    jobType: 'CAT A',
    manager: { name: 'Custom', email: '' },
    isLive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  }
}

/** The fields of `row` named in `keys` that it holds, values unchanged (a field it does not hold stays missing). */
function pick(row: object, keys: readonly string[]): Record<string, unknown> {
  const source = row as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const key of keys) if (key in source) out[key] = source[key]
  return out
}

/** A stored instant as ISO-8601 UTC; '' when it is not a readable `Date` (such a booking is on no day). */
function instant(value: unknown): string {
  return value instanceof Date && !Number.isNaN(value.getTime()) ? value.toISOString() : ''
}

/** A leave date: a `Date` as ISO-8601 UTC, any other stored shape as it is (`holidayDocumentDayKey` reads it). */
function leaveInstant(value: unknown): unknown {
  return value instanceof Date ? instant(value) : value
}

/** A clock stored as an instant (a `Date` or a Firestore Timestamp), not text. */
function isInstantClock(value: unknown): boolean {
  return value instanceof Date || (typeof value === 'object' && value != null && 'toDate' in value)
}

/**
 * A booking's clocks as plain text for the rulebook: a clock stored as an instant becomes "HH:mm" in the open
 * organisation's zone, which is how the old builder read it (`parseMinutes`); any other value is passed unchanged.
 * Without this, JSON would turn the instant into an ISO string, which the rulebook reads as written (UTC).
 */
function plainClocks(row: Record<string, unknown>): Record<string, unknown> {
  for (const key of ['workStartTime', 'workEndTime'] as const) {
    if (!(key in row) || !isInstantClock(row[key])) continue
    const minutes = parseMinutes(row[key] as Date)
    row[key] = minutes == null ? undefined : formatClockFromMinutes(minutes)
  }
  return row
}

/** A row's stored clocks put back as the document holds them (an instant stays the instant the screens had). */
function storedClocks<T extends { workStartTime?: unknown; workEndTime?: unknown }>(row: T, source: object | undefined): T {
  const stored = source as { workStartTime?: unknown; workEndTime?: unknown } | undefined
  if (!stored) return row
  const out = { ...row }
  if (isInstantClock(stored.workStartTime)) out.workStartTime = stored.workStartTime
  if (isInstantClock(stored.workEndTime)) out.workEndTime = stored.workEndTime
  return out
}

const USER_FIELDS = [
  'id', 'email', 'firstName', 'surname', 'lastName', 'name', 'displayName', 'isActive', 'passwordSet', 'status', 'role',
  'isSuperAdmin', 'permissions', 'formerUserIds', 'sameEmailUserIds', 'ghost', 'mobileNumber', 'mobile', 'phone',
  'assignedManagerUserIds', 'assignedManagerUserId', 'hasNoLineManager',
] as const
const OPERATIVE_FIELDS = [
  'id', 'firstName', 'lastName', 'email', 'isActive', 'linkedUserId', 'qualifications', 'qualificationCertificateURLs',
  'qualificationExpiryDates',
] as const
const JOB_FIELDS = ['id', 'jobNumber', 'siteName', 'jobType', 'collection'] as const
const LABOUR_FIELDS = [
  'id', 'operativeId', 'projectId', 'status', 'timeSlot', 'workStartTime', 'workEndTime', 'isBreakRemoved', 'otMultiplierOverride',
] as const
const PLACE_FIELDS = [
  'id', 'userId', 'timeSlot', 'locationType', 'locationId', 'customLocationName', 'workStartTime', 'workEndTime',
  'isBreakRemoved', 'otMultiplierOverride',
] as const
const SUBCONTRACTOR_FIELDS = [
  'id', 'subcontractorId', 'projectId', 'status', 'timeSlot', 'workStartTime', 'workEndTime', 'isBreakRemoved',
  'bookedContactIds', 'bookedOperativeNames',
] as const
const HOLIDAY_FIELDS = ['id', 'userId', 'operativeId', 'status', 'timeSlot', 'startDayKey', 'endDayKey', 'dayKeyTimeZone'] as const

export type BuildDailyOverviewParams = {
  day: Date
  today?: Date
  projects: Project[]
  bookings: Booking[]
  managerBookings: ManagerSiteBooking[]
  holidays: HolidayBooking[]
  users: User[]
  userIdAliases?: Record<string, string>
  operatives: Operative[]
  subcontractorBookings?: OverviewSubcontractorBooking[]
  subcontractors?: { id: string; name: string; contacts?: { id: string; name: string }[] }[]
  payrollPolicy?: OrgPayrollTimePolicy
  /** `organizations/{orgId}.warningDetection.includeWeekendsForUnbookedLabour` */
  includeWeekendsForUnbookedLabour?: boolean
  /** `organizations/{orgId}.warningDetection.excludedUserIdsFromUnbookedWarnings` */
  excludedUserIdsFromUnbookedWarnings?: readonly string[] | null
  /** Rulebook 1.19.0 §5: `warningDetection.weekendCoverage` (missing → both days on, default windows). */
  weekendCoverage?: WeekendCoverage | null
  /** Rulebook 1.23.0: the working-hours state, so leave cover reads the day under the rules in effect on it. */
  payrollPolicyState?: PayrollTimePolicyState | null
  /** Organisation business zone (`organizationTimeZone`). Default: the open organisation's. */
  timeZone?: string
  /**
   * Rulebook 1.33.0 §6: the signed-in user. Admins see everyone and every subcontractor booking; a manager sees only
   * themselves and their reports (`dailyOverviewScopeFor`, `isDailyOverviewRowInScope`). Missing → everything.
   */
  viewer?: JobAccessViewer | null
  /** Rulebook 1.26.0: the `enforcedReads` switch for this organisation (`securitySwitchOn`); missing → off. */
  enforcedReads?: boolean
  /** Rulebook 1.53.0 §6: the region's bank holidays (day keys). Missing → none. */
  bankHolidayDayKeys?: readonly string[] | null
}

/**
 * The rulebook's plain `dailyOverviewDay` input for the web stores' objects: the day as a day key in the organisation
 * zone, each stored instant as ISO-8601 UTC, and each document's fields as the rulebook readers give them.
 */
export function dailyOverviewDayInputFrom(params: BuildDailyOverviewParams): DailyOverviewDayInput {
  const zone = organizationZoneOr(params.timeZone)
  const today = params.today || new Date()
  return {
    dayKey: dayKey(params.day, zone),
    now: today.toISOString(),
    timeZone: zone,
    jobs: params.projects.map((job) => pick(job, JOB_FIELDS)) as unknown as DailyOverviewDayInput['jobs'],
    bookings: params.bookings.map((b) => ({ ...plainClocks(pick(b, LABOUR_FIELDS)), date: instant(b.date) })) as unknown as DailyOverviewDayInput['bookings'],
    managerSiteBookings: params.managerBookings.map((b) => ({ ...plainClocks(pick(b, PLACE_FIELDS)), date: instant(b.date) })) as unknown as DailyOverviewDayInput['managerSiteBookings'],
    holidays: params.holidays.map((h) => ({
      ...pick(h, HOLIDAY_FIELDS),
      startDate: leaveInstant(h.startDate),
      endDate: leaveInstant(h.endDate),
    })) as unknown as DailyOverviewDayInput['holidays'],
    users: params.users.map((user) => pick(user, USER_FIELDS)) as unknown as DailyOverviewDayInput['users'],
    ...(params.userIdAliases !== undefined ? { userIdAliases: params.userIdAliases } : {}),
    operatives: params.operatives.map((row) => pick(row, OPERATIVE_FIELDS)) as unknown as DailyOverviewDayInput['operatives'],
    subcontractorBookings: (params.subcontractorBookings || []).map((b) => ({
      ...plainClocks(pick(b, SUBCONTRACTOR_FIELDS)),
      date: instant(b.date),
    })) as unknown as DailyOverviewDayInput['subcontractorBookings'],
    ...(params.subcontractors !== undefined ? { subcontractors: params.subcontractors } : {}),
    settings: {
      payrollPolicy: params.payrollPolicy ?? DEFAULT_PAYROLL_POLICY,
      payrollPolicyState: params.payrollPolicyState ?? null,
      includeWeekendsForUnbookedLabour: Boolean(params.includeWeekendsForUnbookedLabour),
      ...(params.excludedUserIdsFromUnbookedWarnings !== undefined
        ? { excludedUserIdsFromUnbookedWarnings: params.excludedUserIdsFromUnbookedWarnings }
        : {}),
      weekendCoverage: params.weekendCoverage ?? null,
      bankHolidayDayKeys: params.bankHolidayDayKeys ?? [],
    },
    viewer: params.viewer ?? null,
    enforcedReads: params.enforcedReads === true,
  }
}

/** The documents of `rows` by id; with the same id twice, the first (as the rulebook's `uniqueById`). */
function firstById<T extends { id: string }>(rows: readonly T[]): Map<string, T> {
  const map = new Map<string, T>()
  for (const row of rows) if (!map.has(row.id)) map.set(row.id, row)
  return map
}

/** The leave records named by `ids`, in order; a repeated id takes its next record (the rulebook keeps input order). */
function holidaysByIds(holidays: readonly HolidayBooking[], ids: readonly string[]): HolidayBooking[] {
  const queues = new Map<string, HolidayBooking[]>()
  for (const holiday of holidays) {
    const list = queues.get(holiday.id) || []
    list.push(holiday)
    queues.set(holiday.id, list)
  }
  return ids.map((id) => queues.get(id)!.shift()!)
}

/**
 * Rulebook 1.118.0 §6: Daily Overview for one day — the rulebook's `dailyOverviewDay` over the web stores' objects,
 * with every row's document ids turned back into the objects the screens open.
 */
export function buildDailyOverview(params: BuildDailyOverviewParams): DailyOverviewModel {
  const zone = organizationZoneOr(params.timeZone)
  const day = dailyOverviewDay(dailyOverviewDayInputFrom(params))
  const bookingById = firstById(params.bookings)
  const placeById = firstById(params.managerBookings)
  const places = (ids: readonly string[]): ManagerSiteBooking[] => ids.map((id) => placeById.get(id)!)
  const subById = firstById(params.subcontractorBookings || [])
  const placeRow = (row: (typeof day.siteSurveyRows)[number]): OverviewPlaceRow =>
    ({ ...storedClocks(row, placeById.get(row.bookingId as string)), booking: placeById.get(row.bookingId as string)! }) as OverviewPlaceRow
  const personRow = (row: (typeof day.jobCards)[number]['people'][number]): OverviewPersonRow => {
    const id = row.bookingId as string
    const source = row.kind === 'operative' ? bookingById.get(id) : row.kind === 'manager' ? placeById.get(id) : subById.get(id)
    return storedClocks(row, source) as OverviewPersonRow
  }
  return {
    day: params.day,
    dayLabel: day.dayLabel,
    isToday: day.isToday,
    isWeekday: day.isWeekday,
    labourHours: day.labourHours,
    standardWorkedHours: day.standardWorkedHours,
    overtimeWorkedHours: day.overtimeWorkedHours,
    overtimeBreakHours: day.overtimeBreakHours,
    labourHoursText: day.labourHoursText,
    standardWorkedHoursText: day.standardWorkedHoursText,
    overtimeWorkedHoursText: day.overtimeWorkedHoursText,
    overtimeText: day.overtimeText,
    overtimeMultiplier: day.overtimeMultiplier,
    peopleCount: day.peopleCount,
    jobsCount: day.jobsCount,
    bookedPeopleCount: day.bookedPeopleCount,
    unbookedCount: day.unbookedCount,
    unbookedNames: day.unbookedNames,
    unbookedRows: day.unbookedRows,
    leaveCoverRows: day.leaveCoverRows.map((row) => ({ ...row, date: dateFromDayKey(row.dayKey, zone) })),
    officeCount: day.officeCount,
    wfhCount: day.wfhCount,
    onSiteCount: day.onSiteCount,
    officeBookings: places(day.officeBookingIds),
    wfhBookings: places(day.wfhBookingIds),
    siteSurveyBookings: places(day.siteSurveyBookingIds),
    customGroups: day.customGroups.map((group) => ({ name: group.name, bookings: places(group.bookingIds) })),
    otherGroups: day.otherGroups.map((group) => ({ kind: group.kind, name: group.name, rows: group.rows.map(placeRow) })),
    siteSurveyRows: day.siteSurveyRows.map(placeRow),
    holidays: holidaysByIds(params.holidays, day.holidayIds),
    leaveRows: day.leaveRows,
    projectCards: day.jobCards.map((card) => ({
      project: card.jobId != null ? params.projects.find((project) => project.id === card.jobId)! : placeholderProject(card.key),
      bookings: card.bookingIds.map((id) => bookingById.get(id)!),
      isSmallWorks: card.isSmallWorks,
      people: card.people.map(personRow),
      peopleCount: card.peopleCount,
      bookedHours: card.bookedHours,
      bookedText: card.bookedText,
      overtimeClockHours: card.overtimeClockHours,
      overtimeMultiplier: card.overtimeMultiplier,
    })),
    empty: day.empty,
  }
}

export function shiftOverviewDay(day: Date, delta: number): Date {
  return addLondonDays(day, delta)
}

/**
 * Unbooked names are "nobody in either booking list". Publishing that list
 * before a still-empty read finishes marks people who are already booked.
 */
export function dailyOverviewMayPublish(input: {
  bookingsLoading: boolean
  bookingCount: number
  managerLoading: boolean
  managerBookingCount: number
}): boolean {
  const operativeStillEmpty = input.bookingsLoading && input.bookingCount === 0
  const managerStillEmpty = input.managerLoading && input.managerBookingCount === 0
  return !operativeStillEmpty && !managerStillEmpty
}
