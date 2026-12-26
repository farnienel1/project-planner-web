/**
 * Rulebook 1.118.0 §6 (P16): the one Daily Overview builder, `dailyOverviewDay`, for web, iOS and Android. Moved
 * unchanged from web `lib/daily-overview/buildDailyOverview.ts`: who is on which job, the hours of each row and of the
 * day, the overtime text, unbooked people, half-day leave cover rows, the office / working from home / site survey /
 * custom place groups and every count. Web `buildDailyOverview` is now a thin wrapper around it, so Daily Overview
 * and the Home team panels show exactly what they showed before (golden tests `dailyOverviewGolden.test.ts`).
 *
 * Plain JSON in and out: days are `YYYY-MM-DD` in the organisation's IANA zone (`timeZone`, never the device's),
 * instants are ISO-8601 UTC strings, documents are the rulebook readers' fields (`parseBookingDocument`,
 * `parseManagerSiteBookingDocument`, `parseSubcontractorBookingDocument`, `parseJobDocument`, `parseOperativeDocument`,
 * `parseUserDocument`, `parseHolidayDocuments`) with each stored instant as an ISO string. Rows refer to documents by
 * id; every text a screen shows (booked text, overtime text, hours pills, initials, "Unknown person") is made here.
 */

import { dateFromDayKeyInZone, dayKeyInZone } from '../orgTime/zoneTime'
import { bookedWithOvertimeText, overtimeTotalText } from './bookingHoursText'
import { bookingHoursLabel } from './bookingSlots'
import {
  bookingClockMinutes,
  bookingPayrollHours,
  bookingTimesParts,
  formatClockFromMinutes,
  formatOverviewHours,
} from './bookingTimes'
import { parseCompanyDetails } from './companyDetails'
import { isoWeekdayOfDayKey } from './dayKeys'
import { englishDayKeyText } from './englishText'
import { leaveHalfDayLabel, namedSlotKind, slotInterval } from './engine'
import {
  bookingRowUserResolver,
  findSubcontractorFirm,
  findUserByAnyId,
  formatSubcontractorBookingLabel,
  holidayRecordDayKeys,
  holidayRecordLabourInput,
  labourPersonFromUser,
  labourRosterOperative,
  leaveCoverageRowsForDays,
  orgDailyOverviewScope,
  overviewHolidayName,
  resolveSubcontractorBookingPeople,
  rosterDisplayName,
  type OverviewHolidayDates,
  type OverviewOperative,
  type OverviewUser,
  type SubcontractorFirmContacts,
} from './dailyOverviewPeople'
import { scheduleCellHours, scheduleCellKind, type ScheduleCellKind } from './jobScheduleLeave'
import { dailyOverviewLeaveRows } from './leaveCalendar'
import type { LeaveCoverageRow } from './leaveCoverage'
import { organizationTimeZone } from './organizationTimeZone'
import {
  DEFAULT_PAYROLL_POLICY,
  parseWarningDetection,
  resolveWarningDetectionRaw,
  weekdayPaidHours,
  type OrgPayrollTimePolicy,
  type WeekendCoverage,
} from './organizationSettings'
import {
  payrollDayWindows,
  payrollMultipliedHours,
  payrollOutsideMultiplier,
  unpaidBreakAppliesOnDay,
  type PayrollHoursResult,
} from './payrollHours'
import {
  bookingStandardDayOn,
  effectivePayrollTimePolicy,
  isStandardWorkingWeekday,
  parsePayrollTimePolicyState,
  payrollTimePolicyTimeline,
  type PayrollTimePolicyState,
} from './payrollPolicySchedule'
import { normalizeDocumentId } from './scheduleSources'
import { isDailyOverviewRowInScope, jobKind, type JobAccessViewer } from './staffAccess'
import { isAnonymisedDeletedProfile } from './userRosterSegment'
import { bookingOccupiesDay, formerIdAliases, unbookedLabourRowsOnDay } from './warningRows'

// MARK: - Settings (web lib/daily-overview/dailyOverviewToday.ts)

/** The organisation settings Daily Overview reads for the day shown. */
export type DailyOverviewSettings = {
  /** The working hours in effect on the day shown (`effectivePayrollTimePolicy`). */
  payrollPolicy: OrgPayrollTimePolicy
  includeWeekendsForUnbookedLabour: boolean
  excludedUserIdsFromUnbookedWarnings: string[]
  /** Rulebook 1.19.0 §5: the weekend "Hours to cover" toggles and windows (`warningDetection.weekendCoverage`). */
  weekendCoverage: WeekendCoverage | null
  /** Rulebook 1.23.0: the whole working-hours state (leave cover reads the day under it); null before it loads. */
  payrollPolicyState?: PayrollTimePolicyState | null
}

/** What Daily Overview showed before the organisation document arrived. */
export const DEFAULT_DAILY_OVERVIEW_SETTINGS: DailyOverviewSettings = {
  payrollPolicy: DEFAULT_PAYROLL_POLICY,
  includeWeekendsForUnbookedLabour: false,
  excludedUserIdsFromUnbookedWarnings: [],
  weekendCoverage: null,
}

function settingsRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

/**
 * The settings for `dayKey` from the organisation document, or null while the app does not hold this organisation's
 * document yet (the caller keeps what it had). `now` (ISO) is today's instant: the working-hours state is promoted to
 * today in the organisation's own zone (`payrollTimePolicyTimeline`), as the organisation reader does.
 */
export function dailyOverviewSettings(input: {
  organizationId: string | null | undefined
  liveOrganizationId: string
  data: Record<string, unknown> | null | undefined
  /** The day shown, in `timeZone`. */
  dayKey: string
  timeZone: string
  now: string
}): DailyOverviewSettings | null {
  if (!input.organizationId || input.liveOrganizationId !== input.organizationId || !input.data) return null
  const data = input.data
  const settings = settingsRecord(data.settings) ?? {}
  const warningDetection = parseWarningDetection(resolveWarningDetectionRaw(data.warningDetection, settings.warningDetection))
  const orgZone = organizationTimeZone(parseCompanyDetails(data).countryCode)
  const payrollTimePolicyState = payrollTimePolicyTimeline(
    parsePayrollTimePolicyState(data, orgZone),
    dayKeyInZone(new Date(input.now), orgZone),
    orgZone
  )
  return {
    // Rulebook 1.17.0 §4.3 / §6: the working hours in effect on the day shown (`effectivePayrollTimePolicy`), so a
    // past day keeps its old rules and a day after a scheduled change uses the new ones.
    payrollPolicy: effectivePayrollTimePolicy(data, input.dayKey, input.timeZone),
    includeWeekendsForUnbookedLabour: warningDetection.includeWeekendsForUnbookedLabour,
    excludedUserIdsFromUnbookedWarnings: warningDetection.excludedUserIdsFromUnbookedWarnings ?? [],
    weekendCoverage: warningDetection.weekendCoverage ?? null,
    payrollPolicyState: payrollTimePolicyState ?? null,
  }
}

// MARK: - Input

/** A job (`parseJobDocument`, projects then small works) with the collection it was read from. */
export type DailyOverviewJob = {
  id: string
  jobNumber: string
  siteName: string
  jobType?: string | null
  collection?: 'projects' | 'smallWorks' | null
}

/** A labour booking (`parseBookingDocument`); `date` is the stored instant as ISO-8601 UTC. */
export type DailyOverviewLabourBooking = {
  id: string
  operativeId: string
  projectId?: string | null
  date: string
  status?: string | null
  timeSlot?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  otMultiplierOverride?: number | null
}

/** A manager site booking (`parseManagerSiteBookingDocument`); `date` as ISO-8601 UTC. */
export type DailyOverviewPlaceBooking = {
  id: string
  userId: string
  date: string
  timeSlot?: string | null
  locationType?: string | null
  locationId?: string | null
  customLocationName?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  otMultiplierOverride?: number | null
}

/** A subcontractor booking (`parseSubcontractorBookingDocument`); `date` as ISO-8601 UTC. */
export type DailyOverviewSubcontractorBooking = {
  id: string
  subcontractorId: string
  projectId?: string | null
  date: string
  status?: string | null
  timeSlot?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  bookedContactIds?: string[]
  bookedOperativeNames?: string[]
}

/**
 * A leave record (`parseHolidayDocuments`): its parsed day keys (and the zone they were read in), else its stored
 * dates as ISO-8601 UTC, read as days in the organisation zone.
 */
export type DailyOverviewHoliday = OverviewHolidayDates & {
  id: string
  userId?: string | null
  operativeId?: string | null
  status?: string | null
  timeSlot?: string | null
  startDate?: string | null
  endDate?: string | null
}

/**
 * Rulebook 1.121.0 §6: a booking row as the input takes it: `date` (ISO-8601 UTC, what web passes) or `dateMs` (epoch
 * milliseconds, what the readers `parseBookingDocument`, `parseManagerSiteBookingDocument` and
 * `parseSubcontractorBookingDocument` return). A non-blank `date` wins; `dateMs` is read only when `date` is missing or
 * blank. Either way the row takes part, and is echoed in `projectCards[].bookings`, with `date` and never `dateMs`, so
 * the output is the same whichever field the caller sent.
 */
export type DailyOverviewDatedRow<T extends { date: string }> = Omit<T, 'date'> & { date?: string | null; dateMs?: number | null }

function withStoredDate<T extends { date: string }>(row: DailyOverviewDatedRow<T>): T {
  const { dateMs, ...rest } = row
  if (dateMs === undefined && typeof row.date === 'string' && row.date.trim()) return row as unknown as T
  const stored = typeof row.date === 'string' ? row.date.trim() : ''
  const date = stored ? (row.date as string) : (typeof dateMs === 'number' && Number.isFinite(dateMs) ? new Date(dateMs).toISOString() : '')
  return { ...rest, date } as unknown as T
}

export type DailyOverviewDayInput = {
  /** The day shown, `YYYY-MM-DD` in `timeZone`. */
  dayKey: string
  /** Now, ISO-8601 UTC (`isToday`). */
  now: string
  /** The organisation's IANA zone (`organizationTimeZone`). */
  timeZone: string
  /** Projects then small works, in the order the app lists them. */
  jobs: ReadonlyArray<DailyOverviewJob>
  bookings: ReadonlyArray<DailyOverviewDatedRow<DailyOverviewLabourBooking>>
  managerSiteBookings: ReadonlyArray<DailyOverviewDatedRow<DailyOverviewPlaceBooking>>
  holidays: ReadonlyArray<DailyOverviewHoliday>
  users: ReadonlyArray<OverviewUser>
  /** The roster fold's same-email ids (`rosterPeople().userIdAliases`: duplicate id → kept id). */
  userIdAliases?: Readonly<Record<string, string>> | null
  operatives: ReadonlyArray<OverviewOperative>
  subcontractorBookings?: ReadonlyArray<DailyOverviewDatedRow<DailyOverviewSubcontractorBooking>> | null
  subcontractors?: ReadonlyArray<SubcontractorFirmContacts> | null
  settings: {
    /**
     * The working hours in effect on the day (`DailyOverviewSettings.payrollPolicy`). Missing: the policy in
     * `payrollPolicyState` on the day (`effectivePayrollTimePolicy`), else the default.
     */
    payrollPolicy?: OrgPayrollTimePolicy | null
    /** Rulebook 1.23.0: the working-hours state, so leave cover reads the day under the rules in effect on it. */
    payrollPolicyState?: PayrollTimePolicyState | null
    /** `warningDetection.includeWeekendsForUnbookedLabour` */
    includeWeekendsForUnbookedLabour?: boolean | null
    /** `warningDetection.excludedUserIdsFromUnbookedWarnings` */
    excludedUserIdsFromUnbookedWarnings?: ReadonlyArray<string> | null
    /** Rulebook 1.19.0 §5: `warningDetection.weekendCoverage` (missing → both days on, default windows). */
    weekendCoverage?: WeekendCoverage | null
    /** Rulebook 1.53.0 §6: the region's bank holidays (day keys); a bank holiday inside multi-day leave is not leave. */
    bankHolidayDayKeys?: ReadonlyArray<string> | null
  }
  /**
   * Rulebook 1.33.0 §6: the signed-in user. Admins see everyone and every subcontractor booking; a manager sees only
   * themselves and their reports (`dailyOverviewScopeFor`, `isDailyOverviewRowInScope`). Missing → everything.
   */
  viewer?: JobAccessViewer | null
  /** Rulebook 1.26.0: the `enforcedReads` switch for this organisation (`securitySwitchOn`); missing → off. */
  enforcedReads?: boolean | null
}

// MARK: - Output

export type DailyOverviewPlaceKind = 'project' | 'small_work' | 'office' | 'working_from_home' | 'site_survey' | 'custom'

export type DailyOverviewPersonRow = {
  id: string
  personKey: string
  name: string
  initials: string
  /**
   * 1.120.0 (owner decision 8 Dec, item 2): the row's times in the iPhone's words (`dailyOverviewRowSubtitle`) —
   * "Full standard day · 07:30–16:00", "07:30–12:00", "Custom 07:00–18:00", "06:00–18:00 · 8h + 3.5h × 1.5 = 5.25h".
   * Several bookings of one person on one job are joined with " · " (a second line that reads the same as the first is
   * not repeated).
   */
  subtitle: string
  pillText: string
  hours: number
  bookedOperativeNames: string[]
  kind: 'operative' | 'manager' | 'subcontractor'
  bookingId?: string
  userId?: string
  operativeId?: string
  projectId?: string
  locationType?: string
  customLocationName?: string
  timeSlotRaw?: string
  workStartTime?: string
  workEndTime?: string
  /** 1.39.0: clock hours at the multiplier in this row and their multiplier (`payrollMultipliedHours`). */
  otClockHours?: number
  otMultipliers?: number[]
  /** Display only: the row's paid hours and paid hours at a multiplier (`scheduleCellHours`), and its tile kind. */
  cellPaidHours: number
  cellOvertimeHours: number
  cell: ScheduleCellKind
  /** The stored slot every booking of this row shares, or null once two of them differ (for `scheduleCellKind`). */
  cellSlot: string | null
  /**
   * Display only: each booking's shift and clock range (`bookingTimesParts`, the wording before 1.120.0), one entry
   * per distinct booking line. Kept unchanged for older callers; screens show `subtitle`.
   */
  bookingParts: { shift: string; times: string | null }[]
  /**
   * 1.120.0 (owner decision 8 Dec, item 8): the row is shown in the overtime colour — the Type chip (`cell`) is
   * "OT only" (`cell.tone === 'otOnly'`), as web has shown it since 1.37.0. Every other row is in the normal colour;
   * the hours bar's overtime part is `cell.overtimeHours` on every row.
   */
  overtimeColour: boolean
}

export type DailyOverviewJobCard = {
  /** The card's job key (`normalizeWorkId` of the job the bookings name). */
  key: string
  /** The id of the job document shown, or null when no loaded job matches (an "Unknown job" card). */
  jobId: string | null
  jobNumber: string
  siteName: string
  /** Rulebook 1.11.0 / 1.21.0 (`jobKind`): the collection decides small works, never the `jobType` text. */
  isSmallWorks: boolean
  /** The day's labour bookings on the job, by id. */
  bookingIds: string[]
  people: DailyOverviewPersonRow[]
  peopleCount: number
  bookedHours: number
  /** 1.39.0: "60.5h booked (incl. 12h OT × 1.5)" (`bookedWithOvertimeText`). */
  bookedText: string
  /** Clock hours at a multiplier on the job (the sum behind `bookedText`). */
  overtimeClockHours: number
  /** The one overtime rate on the job that day; null with several rates (or none). */
  overtimeMultiplier: number | null
}

/** 1.121.3: one row of Daily Overview's "Annual leave" card. `id` is the leave record's id. */
export type DailyOverviewLeaveRow = { id: string; personName: string; slotLabel: string }

/** One person with hours missing on the day. `missingHoursText` is "8h", "3.5h" (`formatOverviewHours`). */
export type DailyOverviewUnbookedRow = {
  /** The person's users document id, else their `operatives` row id, as stored. */
  personId: string
  personKey: string
  name: string
  missingHours: number
  missingHoursText: string
  /** The words for their booking that day: "Not fully booked" when they have any booking on it, else "Nothing booked". */
  bookingText: 'Nothing booked' | 'Not fully booked'
}

export type DailyOverviewDay = {
  dayKey: string
  dayLabel: string
  isToday: boolean
  isWeekday: boolean
  labourHours: number
  standardWorkedHours: number
  /**
   * 1.121.3: `labourHours` / `standardWorkedHours` / `overtimeWorkedHours` as Daily Overview prints them
   * (`formatOverviewHours`: "8", "7.5", "7.27"), with no unit; the screen adds "h booked", "h OT".
   */
  labourHoursText: string
  standardWorkedHoursText: string
  overtimeWorkedHoursText: string
  overtimeWorkedHours: number
  overtimeBreakHours: number
  /**
   * 1.120.0 (owner decision 8 Dec, item 3): `overtimeTotalText` for the day's hours at the multiplier
   * ("4.5h OT × 1.5 = 6.75h", "6.5h OT × 2 − 0.5h break = 12.5h"); null when there are none or they are at several rates
   * (the screen then shows the clock hours, "12h OT").
   */
  overtimeText: string | null
  overtimeMultiplier: number
  peopleCount: number
  jobsCount: number
  bookedPeopleCount: number
  unbookedCount: number
  unbookedNames: string[]
  /** The same people in the same order, the name and the missing hours apart. */
  unbookedRows: DailyOverviewUnbookedRow[]
  /** The day's "Half-day unbooked" rows (`leaveCoverageRows` kind `leave_cover`), in the viewer's scope. */
  leaveCoverRows: LeaveCoverageRow[]
  officeCount: number
  wfhCount: number
  onSiteCount: number
  officeBookingIds: string[]
  wfhBookingIds: string[]
  siteSurveyBookingIds: string[]
  customGroups: { name: string; bookingIds: string[] }[]
  /** The "Other" card's rows under their place — Office, Working from home, then each custom place by name. */
  otherGroups: { kind: 'office' | 'working_from_home' | 'custom'; name: string; rows: DailyOverviewPersonRow[] }[]
  /** The "Site survey" card's rows. */
  siteSurveyRows: DailyOverviewPersonRow[]
  /** The leave records shown on the day, by id, in input order. */
  holidayIds: string[]
  /**
   * 1.121.3: the "Annual leave" card's rows, ready to show, in `holidayIds` order: the person's name
   * (`overviewHolidayName`: the account, else the operatives row, else "Team member") and the slot
   * (`leaveHalfDayLabel` under the working hours in effect on the day: "Full day", "AM 07:30–11:45").
   */
  leaveRows: DailyOverviewLeaveRow[]
  jobCards: DailyOverviewJobCard[]
  empty: boolean
}

// MARK: - Helpers (moved from web buildDailyOverview.ts)

/** Shown when a booking's person id matches no user or operative. The booking still appears. */
export const UNKNOWN_BOOKED_PERSON = 'Unknown person'

export function initialsFrom(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

export function normalizeWorkId(id: string | undefined | null): string {
  const raw = String(id || '').trim().toUpperCase()
  if (!raw) return ''
  const compact = raw.replace(/-/g, '')
  if (/^[0-9A-F]{32}$/.test(compact)) return compact
  return raw
}

export function findWorkById<T extends { id: string; jobNumber?: string | null }>(projects: readonly T[], id: string | undefined | null): T | undefined {
  const key = normalizeWorkId(id)
  if (!key) return undefined
  return projects.find((p) => normalizeWorkId(p.id) === key) || projects.find((p) => normalizeWorkId(p.jobNumber) === key)
}

function canonicalWorkKey(id: string | undefined | null, projects: readonly DailyOverviewJob[]): string {
  const found = findWorkById(projects, id)
  return found ? normalizeWorkId(found.id) : normalizeWorkId(id)
}

/** A stored slot compared without case, spaces or underscores (display grouping only). */
function slotKey(slot: string | null | undefined): string {
  return String(slot ?? '').toUpperCase().replace(/[\s_]+/g, '')
}

function slotSortKey(slot?: string | null): number {
  const s = String(slot || '').toUpperCase().replace(/_/g, ' ')
  if (s === 'AM' || s.includes('MORNING')) return 0
  if (s === 'FULL DAY' || s === 'FULLDAY') return 1
  if (s === 'PM' || s.includes('AFTERNOON')) return 2
  return 3
}

function uniqueById<T extends { id: string }>(rows: readonly T[]): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const row of rows) {
    if (seen.has(row.id)) continue
    seen.add(row.id)
    out.push(row)
  }
  return out
}

/** The organisation-zone day of a stored instant (ISO-8601), or '' when there is none. */
function instantDayKey(iso: string | null | undefined, timeZone: string): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? '' : dayKeyInZone(new Date(ms), timeZone)
}

type Clocked = { timeSlot?: string | null; workStartTime?: string | null; workEndTime?: string | null }

/** UI pack U1 / U2 display fields of one booking row: `scheduleCellHours` → `scheduleCellKind`, `bookingTimesParts`. */
function cellFields(
  priced: Parameters<typeof scheduleCellHours>[0],
  booking: Clocked,
  timeZone: string
): Pick<DailyOverviewPersonRow, 'cellPaidHours' | 'cellOvertimeHours' | 'cell' | 'cellSlot' | 'bookingParts' | 'overtimeColour'> {
  const hours = scheduleCellHours(priced)
  const cell = scheduleCellKind({ ...hours, timeSlot: booking.timeSlot ?? null })
  return {
    cellPaidHours: hours.paidHours,
    cellOvertimeHours: hours.overtimeHours,
    cell,
    cellSlot: booking.timeSlot ?? '',
    bookingParts: [bookingTimesParts(booking, timeZone)],
    overtimeColour: overtimeColourOf(cell),
  }
}

/** The lines of `bookingParts` as one text, as `bookingTimesText` joined with " · " (the row subtitle before 1.120.0). */
function bookingPartsText(parts: DailyOverviewPersonRow['bookingParts']): string {
  return parts.map((part) => (part.times ? `${part.shift} ${part.times}` : part.shift)).join(' · ')
}

/** 1.120.0 §6 (item 8): a row is in the overtime colour exactly when its Type chip is "OT only". */
function overtimeColourOf(cell: ScheduleCellKind): boolean {
  return cell.tone === 'otOnly'
}

/**
 * Rulebook 1.120.0 §6 (owner decision 8 Dec, item 2): one booking's line on a Daily Overview row, in the iPhone's words
 * (iOS `ProjectBookingCard.timesOnlySubtitle` over `Booking.scheduleCoverageSubtitle`, read on the booking's own day
 * under the working hours in effect on it). In order:
 *  1. Custom hours with both clocks: "Custom 07:00–18:00".
 *  2. A booking whose interval (`slotInterval`) covers the day's whole paid window (`payrollDayWindows`, not an
 *     every-hour weekend day), with no clock time past it (hours at the multiplier ≤ 0.05h): "Full standard day ·
 *     07:30–16:00" — the day's window, which then is the booking's own start–end.
 *  3. Both clocks, with hours at the multiplier (> 0.05 clock hours): "06:00–18:00 · 8h + 3.5h × 1.5 = 5.25h" (the
 *     standard part, then `multipliedHoursText`); only overtime: "17:00–19:00 · 2h × 1.5 = 3h".
 *  4. Both clocks, no overtime: "08:00–12:00", plus " · break removed" when the break was removed on a day that takes
 *     an unpaid break (`unpaidBreakAppliesOnDay`).
 *  5. No clocks: Full day "Full standard day · {the day's window}" (the weekday standard day on an every-hour day);
 *     AM / PM the half's clock range ("07:30–12:00", "12:30–16:00"); Evening "Evening"; Overtime "Overtime"; Custom
 *     hours with no clocks occupy the whole day (`slotInterval`), so step 2 gives "Full standard day · …", else
 *     "Custom"; a blank slot reads as Full day (as `parseBookingDocument`); any other word as stored without
 *     underscores (iOS does not load such a booking, so there is no iPhone wording to follow).
 */
export function dailyOverviewRowSubtitle(input: {
  booking: Clocked & { isBreakRemoved?: boolean | null }
  priced: PayrollHoursResult
  policy: OrgPayrollTimePolicy
  dayKey: string
  timeZone: string
}): string {
  const { booking, priced, policy, dayKey, timeZone } = input
  const rawStart = String(booking.workStartTime ?? '').trim()
  const rawEnd = String(booking.workEndTime ?? '').trim()
  const hasClock = rawStart !== '' && rawEnd !== ''
  const clockText = (raw: string): string => {
    const minutes = bookingClockMinutes(raw, timeZone)
    return minutes == null ? raw : formatClockFromMinutes(minutes)
  }
  const range = hasClock ? `${clockText(rawStart)}–${clockText(rawEnd)}` : ''
  const rawSlot = String(booking.timeSlot ?? '').trim()
  const kind = rawSlot ? namedSlotKind(rawSlot) : 'FULL_DAY'
  if (kind === 'CUSTOM' && hasClock) return `Custom ${range}`
  const windows = payrollDayWindows(policy, dayKey, timeZone)
  const day = bookingStandardDayOn(policy, dayKey)
  const windowText = windows.paidWindow
    ? `${formatClockFromMinutes(windows.paidWindow.start)}–${formatClockFromMinutes(windows.paidWindow.end)}`
    : `${policy.standardDayStart}–${policy.standardDayEnd}`
  const overtimeClock = priced.segments
    .filter((segment) => segment.kind === 'outsideWindow' || segment.kind === 'allHoursMultiplier')
    .reduce((sum, segment) => sum + segment.baseHours, 0)
  if (windows.paidWindow && windows.allHoursMultiplier == null && kind !== 'UNKNOWN') {
    const interval = slotInterval(
      { timeSlot: kind === 'FULL_DAY' ? 'FULL DAY' : rawSlot, workStartTime: hasClock ? rawStart : null, workEndTime: hasClock ? rawEnd : null },
      day
    )
    const covers = interval != null && interval.start <= windows.paidWindow.start && interval.end >= windows.paidWindow.end
    if (covers && !(hasClock && overtimeClock > 0.05)) return `Full standard day · ${windowText}`
  }
  if (hasClock) {
    const multiplied = payrollMultipliedHours(priced)
    if (multiplied && multiplied.clockHours > 0.05) {
      const standard = Math.max(0, priced.totalPaidHours - multiplied.paidHours)
      const text = standard > 0.005 ? `${formatOverviewHours(standard)}h + ${multiplied.text}` : multiplied.text
      return `${range} · ${text}`
    }
    return booking.isBreakRemoved === true && unpaidBreakAppliesOnDay(policy, dayKey, timeZone) ? `${range} · break removed` : range
  }
  switch (kind) {
    case 'FULL_DAY':
      return `Full standard day · ${windowText}`
    case 'AM':
    case 'PM': {
      const half = slotInterval({ timeSlot: kind }, day)
      return half ? `${formatClockFromMinutes(half.start)}–${formatClockFromMinutes(half.end)}` : kind
    }
    case 'EVENING':
      return 'Evening'
    case 'OVERTIME':
      return 'Overtime'
    case 'CUSTOM':
      return 'Custom'
    default:
      return rawSlot.replace(/_/g, ' ').trim()
  }
}

function operativeDisplayName(
  op: OverviewOperative | undefined,
  operativeId: string,
  users: readonly OverviewUser[],
  aliases?: Record<string, string>
): string {
  const fromCatalogue = op ? rosterDisplayName({ firstName: op.firstName, surname: op.lastName, email: op.email }) : ''
  if (fromCatalogue) return fromCatalogue
  return rosterDisplayName(findUserByAnyId(users, operativeId, aliases))
}

// MARK: - The builder

/**
 * One day of Daily Overview for the viewer (rulebook §6). Hours (1.20.2) are the pay rule's for the day: each row's
 * `payrollHoursResult.totalPaidHours` with `bookingHoursLabel`, and the day's total is the sum, split into standard
 * hours and hours at the multiplier (1.20.3: clock hours, with the unpaid break taken off them as plain hours).
 */
export function dailyOverviewDay(input: DailyOverviewDayInput): DailyOverviewDay {
  // 1.121.0: reader rows carry `dateMs`; from here on every row has `date` (see `DailyOverviewDatedRow`).
  const labourBookings = input.bookings.map((row) => withStoredDate<DailyOverviewLabourBooking>(row))
  const placeBookings = input.managerSiteBookings.map((row) => withStoredDate<DailyOverviewPlaceBooking>(row))
  const subcontractorBookings = (input.subcontractorBookings || []).map((row) => withStoredDate<DailyOverviewSubcontractorBooking>(row))
  const zone = input.timeZone
  const dayKey = input.dayKey
  const jobs = input.jobs
  const users = input.users
  const operatives = input.operatives
  const settings = input.settings ?? {}
  const payroll: OrgPayrollTimePolicy =
    settings.payrollPolicy ??
    (settings.payrollPolicyState ? effectivePayrollTimePolicy(settings.payrollPolicyState, dayKey, zone) : DEFAULT_PAYROLL_POLICY)
  const bankHolidayDayKeys = settings.bankHolidayDayKeys ?? []
  const includeWeekends = Boolean(settings.includeWeekendsForUnbookedLabour)
  const iso = isoWeekdayOfDayKey(dayKey, zone)
  const bookingDay = new Map<string, string>()
  const dayOf = (instant: string): string => {
    let key = bookingDay.get(instant)
    if (key === undefined) {
      key = instantDayKey(instant, zone)
      bookingDay.set(instant, key)
    }
    return key
  }
  const onDay = (date: string): boolean => Boolean(date) && dayOf(date) === dayKey

  // Rulebook 1.33.0 §6 (owner decision 5 Nov, Q-D1): admins see everyone; a manager only themselves and their reports
  // (`dailyOverviewScopeFor`, no job part). Every row, count and hour below is taken from the rows in scope.
  const scope = input.viewer
    ? orgDailyOverviewScope({
        viewer: input.viewer,
        users,
        userIdAliases: input.userIdAliases,
        operatives,
        enforcedReads: input.enforcedReads === true,
      })
    : null
  const scopeEmailById = new Map<string, string>()
  for (const operative of operatives) scopeEmailById.set(normalizeDocumentId(operative.id), operative.email ?? '')
  for (const user of users) {
    for (const id of [user.id, ...(user.formerUserIds ?? [])]) {
      if (!scopeEmailById.get(normalizeDocumentId(id))) scopeEmailById.set(normalizeDocumentId(id), user.email ?? '')
    }
  }
  const personInScope = (...ids: Array<string | null | undefined>): boolean =>
    isDailyOverviewRowInScope(scope, {
      personIds: ids,
      email: ids.map((id) => scopeEmailById.get(normalizeDocumentId(id ?? '')) || '').find(Boolean) || null,
    })
  const dayBookings = uniqueById(labourBookings).filter(
    (b) => onDay(b.date) && bookingOccupiesDay(b.status) && personInScope(b.operativeId)
  )
  const dayManager = uniqueById(placeBookings).filter((b) => onDay(b.date) && personInScope(b.userId))
  const daySubs = subcontractorBookings.filter((b) => {
    if (!onDay(b.date)) return false
    // Subcontractor bookings: admins only (`isDailyOverviewRowInScope` with `subcontractor`).
    if (!isDailyOverviewRowInScope(scope, { subcontractor: true })) return false
    const status = String(b.status || '').toLowerCase()
    return status !== 'cancelled' && status !== 'canceled'
  })
  const officeBookings = dayManager.filter((b) => b.locationType === 'office')
  const wfhBookings = dayManager.filter((b) => b.locationType === 'working_from_home')
  const siteSurveyBookings = dayManager.filter((b) => b.locationType === 'site_survey')
  const customMap = new Map<string, DailyOverviewPlaceBooking[]>()
  for (const b of dayManager.filter((row) => row.locationType === 'custom')) {
    const name = b.customLocationName?.trim() || 'Custom'
    const list = customMap.get(name) || []
    list.push(b)
    customMap.set(name, list)
  }
  const customGroups = [...customMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, bookings]) => ({ name, bookings }))

  // Rulebook 1.31.0 (audit finding 4): the fold's same-email ids count for the person kept.
  const labourPeople = users.map((user) => labourPersonFromUser(user, input.userIdAliases))
  // A booking saved under an invite placeholder id still names the person after sign-up.
  const userIdAliases: Record<string, string> = { ...formerIdAliases(labourPeople), ...(input.userIdAliases || {}) }
  const operativeById = new Map(operatives.map((operative) => [operative.id, operative]))
  // Guardrail 1: who each labour booking's account is (`resolveBookingPerson`), with the people input built once.
  const bookingRowUser = bookingRowUserResolver({ operatives, users, userIdAliases })
  const userById = new Map(users.map((user) => [user.id, user]))
  for (const [aliasId, keptId] of Object.entries(userIdAliases)) {
    const kept = userById.get(keptId)
    if (kept && !userById.has(aliasId)) userById.set(aliasId, kept)
  }
  // Rulebook §1 / 1.120.0 (item 7): who a booking's person is never depends on the letter case of the stored id — a
  // booking under "U-OP2" and one under the alias "u-pat-old" are the same person. Keyed by `normalizeDocumentId`,
  // the first document (and the kept person of an alias) wins, as `findUserByAnyId` reads them.
  const userByKey = new Map<string, OverviewUser>()
  for (const user of users) {
    const key = normalizeDocumentId(user.id)
    if (key && !userByKey.has(key)) userByKey.set(key, user)
  }
  for (const [aliasId, keptId] of Object.entries(userIdAliases)) {
    const key = normalizeDocumentId(aliasId)
    const kept = userByKey.get(normalizeDocumentId(keptId))
    if (key && kept && !userByKey.has(key)) userByKey.set(key, kept)
  }
  const operativeByKey = new Map<string, OverviewOperative>()
  for (const operative of operatives) {
    const key = normalizeDocumentId(operative.id)
    if (key && !operativeByKey.has(key)) operativeByKey.set(key, operative)
  }
  const personIdentity = (email: string | null | undefined, fallback: string): string => {
    const key = (email || '').trim().toLowerCase()
    return key ? `email:${key}` : fallback
  }
  const operativeIdentity = (operativeId: string): string =>
    personIdentity(
      operativeByKey.get(normalizeDocumentId(operativeId))?.email || userByKey.get(normalizeDocumentId(operativeId))?.email,
      `op:${normalizeWorkId(operativeId)}`
    )
  const managerIdentity = (userId: string): string =>
    personIdentity(userByKey.get(normalizeDocumentId(userId))?.email, `mgr:${normalizeWorkId(userId)}`)

  // Rulebook 1.53.0 §6: the leave days of each record on this organisation day (`dailyOverviewLeaveRows`), never the
  // whole start–end range.
  const holidayRows = input.holidays.map((holiday) => ({
    holiday,
    ...holidayRecordDayKeys(holiday, zone),
    status: holiday.status,
    timeSlot: holiday.timeSlot,
  }))
  const holidays = dailyOverviewLeaveRows(holidayRows, dayKey, zone, bankHolidayDayKeys)
    .map((row) => row.holiday)
    .filter((h) => personInScope(h.userId, h.operativeId))

  const bookingsByProject = new Map<string, DailyOverviewLabourBooking[]>()
  for (const b of dayBookings) {
    if (!b.projectId) continue
    const key = canonicalWorkKey(b.projectId, jobs)
    if (!key) continue
    const list = bookingsByProject.get(key) || []
    list.push(b)
    bookingsByProject.set(key, list)
  }
  const projectIds = new Set(bookingsByProject.keys())
  for (const b of dayManager) {
    if ((b.locationType === 'project' || b.locationType === 'small_work') && b.locationId) {
      const key = canonicalWorkKey(b.locationId, jobs)
      if (key) projectIds.add(key)
    }
  }
  for (const b of daySubs) {
    if (b.projectId) {
      const key = canonicalWorkKey(b.projectId, jobs)
      if (key) projectIds.add(key)
    }
  }

  // The pay rule's hours for one booking on the day (`bookingPayrollHours`, rulebook 1.20.2).
  const priceOf = (b: Clocked & { isBreakRemoved?: boolean | null; otMultiplierOverride?: number | null }) =>
    bookingPayrollHours({
      timeSlot: b.timeSlot ?? undefined,
      workStartTime: b.workStartTime ?? undefined,
      workEndTime: b.workEndTime ?? undefined,
      isBreakRemoved: b.isBreakRemoved ?? undefined,
      otMultiplierOverride: b.otMultiplierOverride,
      policy: payroll,
      dayKey,
      timeZone: zone,
    })

  // 1.120.0 (item 2): the row's line in the iPhone's words (`dailyOverviewRowSubtitle`).
  const subtitleOf = (b: Clocked & { isBreakRemoved?: boolean | null }, priced: PayrollHoursResult): string =>
    dailyOverviewRowSubtitle({ booking: b, priced, policy: payroll, dayKey, timeZone: zone })

  const mergePersonRows = (rows: DailyOverviewPersonRow[]): DailyOverviewPersonRow[] => {
    const byPerson = new Map<string, DailyOverviewPersonRow>()
    for (const row of rows) {
      const existing = byPerson.get(row.personKey)
      if (!existing) {
        byPerson.set(row.personKey, { ...row, bookedOperativeNames: [...row.bookedOperativeNames], bookingParts: [...row.bookingParts] })
        continue
      }
      existing.hours += row.hours
      existing.otClockHours = (existing.otClockHours ?? 0) + (row.otClockHours ?? 0)
      existing.otMultipliers = [...(existing.otMultipliers ?? []), ...(row.otMultipliers ?? [])]
      // Rulebook 1.37.0 (`scheduleCellHours`): several bookings add up before `scheduleCellKind`; the stored slot is
      // passed only while every booking of the row has the same one (AM + AM stays a half day), else the hours decide.
      existing.cellPaidHours += row.cellPaidHours
      existing.cellOvertimeHours += row.cellOvertimeHours
      if (existing.cellSlot !== null && slotKey(existing.cellSlot) !== slotKey(row.cellSlot)) existing.cellSlot = null
      existing.cell = scheduleCellKind({
        paidHours: existing.cellPaidHours,
        overtimeHours: existing.cellOvertimeHours,
        timeSlot: existing.cellSlot,
      })
      existing.overtimeColour = overtimeColourOf(existing.cell)
      // A booking line that reads the same as what is already shown is not repeated. `bookingParts` keeps comparing the
      // wording before 1.120.0 (its own lines joined, which is what `subtitle` was), so it is exactly as it was.
      if (bookingPartsText(existing.bookingParts) !== bookingPartsText(row.bookingParts)) {
        existing.bookingParts = [...existing.bookingParts, ...row.bookingParts]
      }
      existing.pillText = `${formatOverviewHours(existing.hours)}h`
      if (existing.subtitle !== row.subtitle) {
        existing.subtitle = `${existing.subtitle} · ${row.subtitle}`
      }
      if (existing.name !== row.name && row.bookedOperativeNames.length > existing.bookedOperativeNames.length) {
        existing.name = row.name
      }
      for (const name of row.bookedOperativeNames) {
        if (!existing.bookedOperativeNames.includes(name)) existing.bookedOperativeNames.push(name)
      }
    }
    return [...byPerson.values()]
  }

  const personRowsForProject = (projectKey: string): DailyOverviewPersonRow[] => {
    const rows: DailyOverviewPersonRow[] = []
    const opBookings = (bookingsByProject.get(projectKey) || []).slice().sort((a, b) => {
      const slot = slotSortKey(a.timeSlot) - slotSortKey(b.timeSlot)
      if (slot !== 0) return slot
      const nameA = operativeDisplayName(
        operatives.find((o) => normalizeDocumentId(o.id) === normalizeDocumentId(a.operativeId)),
        a.operativeId,
        users,
        userIdAliases
      )
      const nameB = operativeDisplayName(
        operatives.find((o) => normalizeDocumentId(o.id) === normalizeDocumentId(b.operativeId)),
        b.operativeId,
        users,
        userIdAliases
      )
      return nameA.localeCompare(nameB)
    })
    for (const b of opBookings) {
      const op = operativeById.get(b.operativeId)
      // A booking is never hidden because its person cannot be named.
      const name = operativeDisplayName(op, b.operativeId, users, userIdAliases) || UNKNOWN_BOOKED_PERSON
      // Rulebook 1.20.2 (`bookingHoursLabel`): the pay rule's hours for the day, e.g. "13h (6.5h × 2)", never clock hours.
      const priced = priceOf(b)
      const shown = bookingHoursLabel(priced)
      const ot = payrollMultipliedHours(priced)
      const hours = shown.hours
      // Guardrail 1: the account is resolved by the rulebook (`resolveBookingPerson`): the row's `linkedUserId`,
      // then a users document under the stored id, then a non-blank email. A row with a blank email and no link
      // names no account (never the first users document with an empty email).
      const linkedUserId = bookingRowUser(b.operativeId)
      rows.push({
        id: `op-${b.id}`,
        personKey: operativeIdentity(b.operativeId),
        name,
        initials: initialsFrom(name),
        subtitle: subtitleOf(b, priced),
        pillText: `${shown.hours}h`, // 1.39.0 (owner answer 11 Nov): the hours pill only; the sum is in Edit booking.
        hours,
        otClockHours: ot?.clockHours ?? 0,
        otMultipliers: ot ? [ot.multiplier] : [],
        ...cellFields(priced, b, zone),
        bookedOperativeNames: [],
        kind: 'operative',
        bookingId: b.id,
        operativeId: b.operativeId,
        userId: linkedUserId,
        projectId: b.projectId as string,
        // As stored (no Full day default): the booking sheet reads a missing slot word with times as Custom.
        timeSlotRaw: b.timeSlot ? String(b.timeSlot) : undefined,
        workStartTime: b.workStartTime as string | undefined,
        workEndTime: b.workEndTime as string | undefined,
      })
    }
    const mgrs = dayManager
      .filter(
        (b) => canonicalWorkKey(b.locationId, jobs) === projectKey && (b.locationType === 'project' || b.locationType === 'small_work')
      )
      .sort((a, b) => slotSortKey(a.timeSlot) - slotSortKey(b.timeSlot))
    for (const b of mgrs) {
      const user = userById.get(b.userId) || findUserByAnyId(users, b.userId, userIdAliases)
      const name = rosterDisplayName(user) || UNKNOWN_BOOKED_PERSON
      const priced = priceOf(b)
      const shown = bookingHoursLabel(priced)
      const ot = payrollMultipliedHours(priced)
      const hours = shown.hours
      rows.push({
        id: `mgr-${b.id}`,
        personKey: managerIdentity(b.userId),
        name,
        initials: initialsFrom(name),
        subtitle: subtitleOf(b, priced),
        pillText: `${shown.hours}h`,
        hours,
        otClockHours: ot?.clockHours ?? 0,
        otMultipliers: ot ? [ot.multiplier] : [],
        ...cellFields(priced, b, zone),
        bookedOperativeNames: [],
        kind: 'manager',
        bookingId: b.id,
        userId: b.userId,
        projectId: b.locationId as string,
        locationType: b.locationType as string,
        customLocationName: b.customLocationName as string | undefined,
        timeSlotRaw: b.timeSlot as string,
        workStartTime: b.workStartTime as string | undefined,
        workEndTime: b.workEndTime as string | undefined,
      })
    }
    const subs = daySubs.filter((b) => canonicalWorkKey(b.projectId, jobs) === projectKey)
    for (const b of subs) {
      const firm = findSubcontractorFirm(input.subcontractors as SubcontractorFirmContacts[] | undefined, b.subcontractorId)
      const people = resolveSubcontractorBookingPeople(b, firm)
      const name = formatSubcontractorBookingLabel(firm?.name || 'Subcontractor', people)
      const priced = priceOf(b)
      const shown = bookingHoursLabel(priced)
      const ot = payrollMultipliedHours(priced)
      const hours = shown.hours
      rows.push({
        id: `sub-${b.id}`,
        personKey: `sub:${normalizeWorkId(b.subcontractorId)}`,
        name,
        initials: initialsFrom(firm?.name || name),
        subtitle: subtitleOf(b, priced),
        pillText: `${shown.hours}h`,
        hours,
        otClockHours: ot?.clockHours ?? 0,
        otMultipliers: ot ? [ot.multiplier] : [],
        ...cellFields(priced, b, zone),
        bookedOperativeNames: people,
        kind: 'subcontractor',
      })
    }
    return mergePersonRows(rows)
  }

  const jobCards = [...projectIds]
    .map((id): DailyOverviewJobCard => {
      const found = findWorkById(jobs, id)
      const bookings = bookingsByProject.get(id) || []
      const people = personRowsForProject(id)
      const bookedHours = people.reduce((sum, row) => sum + row.hours, 0)
      // Rulebook 1.39.0 (owner answer 11 Nov): the overtime is part of the booked hours — "60.5h booked (incl. 12h OT ×
      // 1.5)"; with different multipliers on one job the rate is left out rather than one of them shown.
      const otClock = people.reduce((sum, row) => sum + (row.otClockHours ?? 0), 0)
      const otRates = new Set(people.flatMap((row) => row.otMultipliers ?? []))
      const overtimeMultiplier = otRates.size === 1 ? [...otRates][0] : null
      const bookedText = bookedWithOvertimeText({ bookedHours, clockHours: otClock, multiplier: overtimeMultiplier })
      // A booking whose job is not loaded still shows, on an "Unknown job" card (the key's first 8 characters).
      const jobNumber = found ? found.jobNumber : id.slice(0, 8) || 'Job'
      const siteName = found ? found.siteName : 'Unknown job'
      const jobType = found ? found.jobType : 'CAT A'
      const collection = found ? found.collection : undefined
      return {
        key: id,
        jobId: found ? found.id : null,
        jobNumber,
        siteName,
        // Rulebook 1.11.0 / 1.21.0 (`jobKind`): the collection decides small works, never the `jobType` text.
        isSmallWorks: jobKind({ jobType }, collection ?? null) === 'smallWorks',
        bookingIds: bookings.map((b) => b.id),
        people,
        peopleCount: people.length,
        bookedHours,
        bookedText,
        overtimeClockHours: otClock,
        overtimeMultiplier: otClock > 0 ? overtimeMultiplier : null,
      }
    })
    .sort((a, b) => a.siteName.localeCompare(b.siteName) || a.jobNumber.localeCompare(b.jobNumber))

  const onSiteKeys = new Set<string>()
  for (const b of dayBookings) onSiteKeys.add(operativeIdentity(b.operativeId))
  for (const b of dayManager) {
    if (b.locationType === 'project' || b.locationType === 'small_work') onSiteKeys.add(managerIdentity(b.userId))
  }
  for (const b of daySubs) onSiteKeys.add(`sub:${b.subcontractorId || b.id}`)

  const bookedKeys = new Set(onSiteKeys)
  for (const b of dayManager) bookedKeys.add(managerIdentity(b.userId))

  const unbookedLabour = unbookedLabourRowsOnDayFor({
    scope,
    zone,
    dayKey,
    includeWeekends,
    excludedUserIds: settings.excludedUserIdsFromUnbookedWarnings,
    weekendCoverage: settings.weekendCoverage ?? null,
    payroll,
    labourPeople,
    operatives,
    dayBookings,
    dayManager,
    holidays,
    bankHolidayDayKeys,
  })
  // The same people twice, in the same order: `unbookedRows` for a table that shows the hours in their own column,
  // `unbookedNames` the one-line text older callers show.
  const unbookedRows: DailyOverviewUnbookedRow[] = unbookedLabour.map((row) => ({
    personId: row.userId || row.operativeId,
    personKey: row.personKey,
    name: row.operativeName,
    missingHours: row.missingHours,
    missingHoursText: `${formatOverviewHours(row.missingHours)}h`,
    bookingText:
      bookedKeys.has(operativeIdentity(row.operativeId)) || bookedKeys.has(managerIdentity(row.userId || row.operativeId))
        ? 'Not fully booked'
        : 'Nothing booked',
  }))
  const unbookedNames = unbookedRows.map((row) => `${row.name} (missing ${row.missingHoursText})`)
  // Owner report (17 Nov 2026): Daily Overview also lists the day's "Half-day unbooked" rows — the Warnings rule
  // (`leaveCoverageRows`) for this one day, under the working hours in effect on it, in this viewer's scope.
  const leaveCoverRows = leaveCoverageRowsForDays({
    bookings: uniqueById(labourBookings).map((b) => ({ ...b, dayKey: dayOf(b.date) })),
    managerSiteBookings: uniqueById(placeBookings).map((b) => ({ ...b, dayKey: dayOf(b.date) })),
    operatives,
    users,
    projects: jobs,
    leave: input.holidays.map((holiday) => holidayRecordLabourInput(holiday, zone)),
    includeWeekends,
    excludedUserIds: settings.excludedUserIdsFromUnbookedWarnings,
    payrollPolicy: payroll,
    payrollPolicyState: settings.payrollPolicyState ?? null,
    startDayKey: dayKey,
    endDayKey: dayKey,
    timeZone: zone,
    userIdAliases: input.userIdAliases ?? null,
    // 1.120.0 (owner decision 8 Dec, item 6): nobody counts as unbooked on a bank holiday, half days included.
    bankHolidayDayKeys,
  }).filter(
    (row) =>
      row.kind === 'leave_cover' &&
      // Never a current row for an anonymised deleted profile (`isAnonymisedDeletedProfile`, as Warnings).
      !isAnonymisedDeletedProfile({ name: row.personName }) &&
      personInScope(row.userId, row.operativeId, row.personKey)
  )

  const labourResults = [
    ...dayBookings,
    ...dayManager.filter((b) => b.locationType === 'project' || b.locationType === 'small_work'),
    ...daySubs,
  ].map((b) => priceOf(b))
  // Rulebook 1.20.2: the day's hours are the pay rule's (`totalPaidHours`): standard hours, plus hours at the
  // multiplier shown beside it — the same figures as each row.
  const labourHours = labourResults.reduce((sum, r) => sum + r.totalPaidHours, 0)
  let standardWorkedHours = 0
  let overtimeWorkedHours = 0
  let overtimeBreakHours = 0
  for (const r of labourResults) {
    standardWorkedHours += r.standardHours
    // 1.20.3: clock hours at the multiplier and the break off them as plain hours — never the back-calculated base.
    const multiplied = payrollMultipliedHours(r)
    overtimeWorkedHours += multiplied ? multiplied.clockHours : r.outsideHours
    overtimeBreakHours += multiplied ? multiplied.breakHours : 0
  }
  const overtimeMultiplier =
    labourResults.filter((r) => r.outsideHours > 0).reduce((max, r) => Math.max(max, r.outsideMultiplier), 0) ||
    payrollOutsideMultiplier({}, iso, payroll)
  const multipliers = new Set(labourResults.filter((r) => r.outsideHours > 0).map((r) => r.outsideMultiplier))
  // 1.120.0 (owner decision 8 Dec, item 3): the iPhone's words, "4.5h OT × 1.5 = 6.75h" (`overtimeTotalText`).
  const overtimeText =
    overtimeWorkedHours > 0 && multipliers.size <= 1
      ? overtimeTotalText({ clockHours: overtimeWorkedHours, multiplier: overtimeMultiplier, breakHours: overtimeBreakHours }) || null
      : null

  // Owner report (17 Nov 2026): the Other and Site survey rows read like a job's rows — shift and times
  // (`bookingTimesParts`), the tile kind (`scheduleCellHours` → `scheduleCellKind`) and the pay rule's hours
  // (`bookingHoursLabel`) — never the stored slot word ("CUSTOM_HOURS"). Display only: no figure above reads them.
  // A booking whose person has no name shows as "Unknown person" — never hidden (owner answer 17 Nov).
  const placeRows = (list: DailyOverviewPlaceBooking[]): DailyOverviewPersonRow[] =>
    list.map((b) => {
      const user = userById.get(b.userId) || findUserByAnyId(users, b.userId, userIdAliases)
      const name = rosterDisplayName(user) || UNKNOWN_BOOKED_PERSON
      const priced = priceOf(b)
      const shown = bookingHoursLabel(priced)
      const ot = payrollMultipliedHours(priced)
      return {
        id: `mgr-${b.id}`,
        personKey: managerIdentity(b.userId),
        name,
        initials: initialsFrom(name),
        subtitle: subtitleOf(b, priced),
        pillText: `${shown.hours}h`,
        hours: shown.hours,
        otClockHours: ot?.clockHours ?? 0,
        otMultipliers: ot ? [ot.multiplier] : [],
        ...cellFields(priced, b, zone),
        bookedOperativeNames: [],
        kind: 'manager' as const,
        bookingId: b.id,
        userId: b.userId,
        locationType: b.locationType as string,
        customLocationName: b.customLocationName as string | undefined,
        timeSlotRaw: b.timeSlot as string,
        workStartTime: b.workStartTime as string | undefined,
        workEndTime: b.workEndTime as string | undefined,
      }
    })
  const otherGroups = [
    { kind: 'office' as const, name: 'Office', rows: placeRows(officeBookings) },
    { kind: 'working_from_home' as const, name: 'Working from home', rows: placeRows(wfhBookings) },
    ...customGroups.map((group) => ({ kind: 'custom' as const, name: group.name, rows: placeRows(group.bookings) })),
  ].filter((group) => group.rows.length > 0)
  const siteSurveyRows = placeRows(siteSurveyBookings)

  const hasOther = officeBookings.length > 0 || wfhBookings.length > 0 || customGroups.length > 0
  const empty = jobCards.length === 0 && holidays.length === 0 && !hasOther && siteSurveyBookings.length === 0

  // Rulebook 1.121.0 §1: fixed English words from the day key, never the engine's `Intl` text.
  const dayLabel = englishDayKeyText(dayKey, 'weekdayDayMonthYear')

  return {
    dayKey,
    dayLabel,
    isToday: instantDayKey(input.now, zone) === dayKey,
    // Rulebook §1 `WORKING_WEEK`: Monday–Friday in the organisation zone.
    isWeekday: isStandardWorkingWeekday(iso),
    labourHours,
    standardWorkedHours,
    labourHoursText: formatOverviewHours(labourHours),
    standardWorkedHoursText: formatOverviewHours(standardWorkedHours),
    overtimeWorkedHoursText: formatOverviewHours(overtimeWorkedHours),
    overtimeWorkedHours,
    overtimeBreakHours,
    overtimeText,
    overtimeMultiplier,
    peopleCount: Math.max(onSiteKeys.size, bookedKeys.size),
    jobsCount: jobCards.length,
    bookedPeopleCount: bookedKeys.size,
    unbookedCount: unbookedNames.length,
    unbookedNames,
    unbookedRows,
    leaveCoverRows,
    officeCount: new Set(officeBookings.map((b) => managerIdentity(b.userId))).size,
    wfhCount: new Set(wfhBookings.map((b) => managerIdentity(b.userId))).size,
    onSiteCount: onSiteKeys.size,
    officeBookingIds: officeBookings.map((b) => b.id),
    wfhBookingIds: wfhBookings.map((b) => b.id),
    siteSurveyBookingIds: siteSurveyBookings.map((b) => b.id),
    customGroups: customGroups.map((group) => ({ name: group.name, bookingIds: group.bookings.map((b) => b.id) })),
    otherGroups,
    siteSurveyRows,
    holidayIds: holidays.map((holiday) => holiday.id),
    // 1.121.3: the names read the input roster and its same-email ids as the web card did (not the former-id map
    // above), and the slot the day's working hours (`payroll`), as the iPhone's leave row.
    leaveRows: holidays.map((holiday) => ({
      id: holiday.id,
      personName: overviewHolidayName(holiday, users, operatives, input.userIdAliases ?? undefined),
      slotLabel: leaveHalfDayLabel(holiday.timeSlot, payroll),
    })),
    jobCards,
    empty,
  }
}

/** `unbookedLabourRowsOnDay` for the day's bookings and leave, as Warnings and Book labour read them (rulebook §5). */
function unbookedLabourRowsOnDayFor(input: {
  scope: ReturnType<typeof orgDailyOverviewScope> | null
  zone: string
  dayKey: string
  includeWeekends: boolean
  excludedUserIds: ReadonlyArray<string> | null | undefined
  weekendCoverage: WeekendCoverage | null
  payroll: OrgPayrollTimePolicy
  labourPeople: ReturnType<typeof labourPersonFromUser>[]
  operatives: ReadonlyArray<OverviewOperative>
  dayBookings: ReadonlyArray<DailyOverviewLabourBooking>
  dayManager: ReadonlyArray<DailyOverviewPlaceBooking>
  holidays: ReadonlyArray<DailyOverviewHoliday>
  bankHolidayDayKeys: ReadonlyArray<string>
}) {
  const { payroll, dayKey, zone } = input
  return unbookedLabourRowsOnDay({
    scope: input.scope,
    timeZone: zone,
    dayKey,
    includeWeekends: input.includeWeekends,
    excludedUserIds: input.excludedUserIds,
    // 1.120.0 (owner decision 8 Dec, item 6): a bank holiday is not an unbooked day.
    bankHolidayDayKeys: input.bankHolidayDayKeys,
    // 1.19.0: the weekend requirement is that day's "Hours to cover" window, read under the day's policy.
    weekendCoverage: input.weekendCoverage,
    payrollPolicy: payroll,
    standardPaidHours: weekdayPaidHours(payroll),
    standardDayStart: payroll.standardDayStart,
    standardDayEnd: payroll.standardDayEnd,
    breakWindowStart: payroll.breakWindowStart,
    breakWindowEnd: payroll.breakWindowEnd,
    people: input.labourPeople,
    operatives: input.operatives.map(labourRosterOperative),
    bookings: [
      ...input.dayBookings.map((booking) => ({
        personId: booking.operativeId,
        dayKey,
        kind: 'operative' as const,
        timeSlot: booking.timeSlot as string,
        workStart: booking.workStartTime as string | undefined,
        workEnd: booking.workEndTime as string | undefined,
      })),
      ...input.dayManager.map((booking) => ({
        personId: booking.userId,
        dayKey,
        kind: 'manager' as const,
        timeSlot: booking.timeSlot as string,
        workStart: booking.workStartTime as string | undefined,
        workEnd: booking.workEndTime as string | undefined,
      })),
    ],
    // Parsed day keys (rulebook §9); `holidays` is already the approved leave of the day.
    holidays: input.holidays.map((holiday) => ({ ...holidayRecordLabourInput(holiday, zone), approved: true })),
  })
}

/**
 * Whether Daily Overview and Home may name who is unbooked and count them (Android P817 b; the website's own rule, moved
 * here). Unbooked is "in neither booking list", so a list that is still loading and still empty would name everybody. On
 * Daily Overview the bookings that have come show meanwhile; Home's team cards wait for every list.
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
