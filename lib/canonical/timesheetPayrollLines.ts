/**
 * Rulebook 1.136.0 §8 (P232, Android launch list item 9): a timesheet's labour lines, its "changed since signed" state
 * for one pay run, and its signed snapshot (`weeklyReportOverride`), in the rulebook so Android (and later iOS) call
 * them instead of keeping their own collector.
 *
 * A MOVE, not a rewrite: web's `lib/timesheets/timesheetPayrollCollector.ts` (`collectTimesheetPayroll`),
 * `lib/timesheets/timesheetBookingChanges.ts` (`periodBookingChanges`) and `lib/timesheets/weeklyReportOverride.ts`
 * (`applyWeeklyReportOverride`) moved here unchanged and became thin wrappers. `lib/timesheets/p232Golden.test.ts`
 * locks web's output from before the move.
 *
 * Plain data in and out: day keys `YYYY-MM-DD` in the organisation zone, instants as epoch ms, ISO-8601 strings or
 * Dates (read with `toMs`), the organisation's IANA zone. Lines carry `dateMs` (the booking's stored instant) and
 * `dayKey`, never a Date. Every figure is an existing rule: `payrollHoursResult` (`bookingPayrollHours`),
 * `payRateOnDay`, `payForHours`, `payrollMultipliedHours`, `payrollLineClockRanges`, `overlappingBookingIds`,
 * `overtimeBookingFingerprint`, `timesheetDaysForPerson`, `employmentTypeOnDay`, `bookingIdsForAccount`, `personIdSet`,
 * `signedTimesheetBookingChanges`, `timesheetChangesWithLateExtras`, `signedTimesheetChangesWithPayMarker`,
 * `payrollLineReview`, `payrollLineReviewSnapshotParts`, `timesheetLateExtrasSnapshotRows`, `timesheetSnapshotNeedsRebuild`.
 */

import { dayKeyInZone } from '../orgTime/zoneTime'
import { bookingIdsForAccount } from './bookingPerson'
import { bookingPayrollHours } from './bookingTimes'
import { managerSiteBookingDisplayTitle } from './dailyOverviewPeople'
import { isPlaceholderOperativeRow } from './operativeQualifications'
import { weekdayPaidHours, type OrgPayrollTimePolicy } from './organizationSettings'
import { overlayPayProfile, type PayProfileDocument } from './payProfile'
import { overtimeBookingFingerprint } from './payeOvertime'
import { livePayRate, orgDayHours, payForHours as payForHoursContract, payRateOnDay, type PayRateOnDay, type PayRateOnDayInput } from './payRate'
import { payrollLineClockRanges, payrollMultipliedHours } from './payrollHours'
import { payrollTimePolicyForDayFromState, type PayrollTimePolicyState } from './payrollPolicySchedule'
import { timesheetDaysForPerson } from './peopleDocuments'
import { personIdSet, type PersonIdsInput, type PersonRosterRow } from './personIds'
import { normalizeDocumentId } from './scheduleSources'
import { jobsByIdAnyCase } from './staffAccess'
import { signedTimesheetBookingChanges, signedTimesheetChangesWithPayMarker, type SignedTimesheetBookingDocument, type SignedTimesheetLine } from './timesheetBookingChanges'
import {
  payrollLineReview,
  payrollLineReviewKey,
  timesheetEntryDeclinedWaiting,
  timesheetEntryEffectiveAmount,
  timesheetEntryFingerprintMap,
  timesheetEntryReviewWriteFields,
  timesheetEntryReviewsAfterWrite,
  type PayrollLineReview,
  type TimesheetEntryDecision,
  type TimesheetEntryReview,
  type TimesheetEntryReviewInput,
} from './timesheetEntryReviews'
import {
  timesheetChangesWithLateExtras,
  timesheetLateExtraFingerprintMap,
  timesheetLateExtrasSnapshotRows,
  timesheetLateExtrasSummary,
} from './timesheetLateExtras'
import { payrollLineReviewSnapshotParts } from './timesheetLineEdit'
import { overlappingBookingIds } from './timesheetLines'
import { isTimesheetFullySigned, timesheetRequiresManagerCounterSign, timesheetTimestampMs } from './timesheetPeriod'
import { timesheetSnapshotNeedsRebuild } from './timesheetSnapshot'
import { employmentTypeOnDay } from './userProfile'
import { bookingOccupiesDay } from './warningRows'
import { calendarInstantMs } from './storedInstants'

/**
 * Overtime a booking needs before it gets its own overtime line (web and iOS collectors). Kept as it is in 1.46.0:
 * whether to keep, drop or apply it everywhere is an owner question (the weekly report has no cut-off).
 */
export const TIMESHEET_OVERTIME_LINE_MIN_HOURS = 0.05

/**
 * Rulebook 1.136.0: how many recent pay runs a list, count or hub entry checks for booking changes (the window the
 * Timesheets hub has used since 1.47.0; web `RECENT_PAY_RUN_COUNT`). Older runs read their late extras only.
 */
export const TIMESHEET_CHANGE_SCAN_RUNS = 6

export type TimesheetPayrollBasis = 'dayRate' | 'hourly'

/** An instant as epoch ms: a Date, epoch ms, an ISO string or a Timestamp-like (`toDate()` / `seconds`); else null. */
function toMs(value: unknown): number | null {
  return calendarInstantMs(readToMs(value))
}

function readToMs(value: unknown): number | null {
  if (value == null || value === '') return null
  if (value instanceof Date) {
    const ms = value.getTime()
    return Number.isNaN(ms) ? null : ms
  }
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string') {
    const ms = new Date(value).getTime()
    return Number.isNaN(ms) ? null : ms
  }
  if (typeof value === 'object') {
    const toDate = (value as { toDate?: unknown }).toDate
    if (typeof toDate === 'function') {
      const date = (toDate as () => unknown).call(value)
      return date instanceof Date && !Number.isNaN(date.getTime()) ? date.getTime() : null
    }
    const seconds = (value as { seconds?: unknown }).seconds
    if (typeof seconds === 'number' && Number.isFinite(seconds)) {
      const nanos = Number((value as { nanoseconds?: unknown }).nanoseconds) || 0
      return seconds * 1000 + Math.floor(nanos / 1e6)
    }
  }
  return null
}

// ─── Small text rules (moved from web `lib/timesheets/timesheetHours.ts`) ─────────────────────────────────────────────

/** A booking's line text when the pay rule gives no clock ranges: its times, else its slot without underscores. */
export function timesheetScheduleLabel(timeSlot: string, workStartTime?: string, workEndTime?: string, isBreakRemoved?: boolean): string {
  if (workStartTime && workEndTime) {
    return isBreakRemoved ? `${workStartTime}–${workEndTime} · no break` : `${workStartTime}–${workEndTime}`
  }
  const slot = String(timeSlot || '').replace(/_/g, ' ')
  return slot || 'Booking'
}

/** Hours as timesheet lines print them: two decimals, a whole number without them ("8", "7.25"). */
export function formatTimesheetHours(value: number): string {
  const rounded = Math.round(value * 100) / 100
  if (Math.abs(rounded - Math.round(rounded)) < 0.001) return String(Math.round(rounded))
  return rounded.toFixed(2)
}

// ─── Who the person is (moved from web `findOperativeForUser`, `personRateHistoryIds`) ───────────────────────────────

export type TimesheetPayrollOperative = {
  id: string
  email?: string | null
  firstName?: string | null
  lastName?: string | null
  isActive?: boolean | null
  qualifications?: ReadonlyArray<unknown> | null
  qualificationCertificateURLs?: Record<string, unknown> | null
  qualificationExpiryDates?: Record<string, unknown> | null
  updatedAt?: unknown
  payBasis?: string | null
  dayRate?: number | null
  hourlyRate?: number | null
  [key: string]: unknown
}

function emailKey(email: unknown): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : ''
}

function operativeProfileWeight(row: TimesheetPayrollOperative): number {
  const quals = row.qualifications?.length ?? 0
  const certs = Object.keys(row.qualificationCertificateURLs || {}).length
  const expiries = Object.keys(row.qualificationExpiryDates || {}).length
  return quals + certs + expiries
}

function preferredOperative(a: TimesheetPayrollOperative, b: TimesheetPayrollOperative): TimesheetPayrollOperative {
  if (a.isActive !== b.isActive) return a.isActive ? a : b
  const aWeight = operativeProfileWeight(a)
  const bWeight = operativeProfileWeight(b)
  if (aWeight !== bWeight) return aWeight > bWeight ? a : b
  const aTime = toMs(a.updatedAt) ?? 0
  const bTime = toMs(b.updatedAt) ?? 0
  return aTime >= bTime ? a : b
}

/**
 * One `operatives` row per email: the active row holding the most qualifications, then the newest. Placeholder rows and
 * rows with no email never count. Display only.
 */
export function operativesOnePerEmail<T extends TimesheetPayrollOperative>(operatives: ReadonlyArray<T>): T[] {
  const byEmail = new Map<string, T>()
  for (const row of operatives) {
    if (isPlaceholderOperativeRow(row as never)) continue
    const rowEmail = emailKey(row.email)
    if (!rowEmail) continue
    const held = byEmail.get(rowEmail)
    byEmail.set(rowEmail, held ? (preferredOperative(held, row) as T) : row)
  }
  return Array.from(byEmail.values())
}

/**
 * The `operatives` row shown as a person's own (display and the live-rate fallback): their id when they have no
 * email, else one row per email — the active row holding the most qualifications, then the newest. Placeholder rows
 * never count. Never used to decide which bookings or rate history are theirs (`bookingIdsForAccount`).
 */
export function timesheetLinkedOperative<T extends TimesheetPayrollOperative>(
  person: { id: string; email?: string | null },
  operatives: ReadonlyArray<T>
): T | undefined {
  const email = emailKey(person.email)
  if (!email) return operatives.find((row) => row.id.toLowerCase() === person.id.toLowerCase())
  return operativesOnePerEmail(operatives).find((row) => emailKey(row.email) === email)
}

export type PersonRateHistoryIds = {
  /** Every users id the person goes by (`personIdSet`): own id, former invite ids, same-email ids, roster rows. */
  userIds: string[]
  /** Every `operatives` row that is this person (`bookingIdsForAccount`: rows on their email, or with one of their ids). */
  operativeIds: string[]
}

function dedupeIds(ids: ReadonlyArray<string>): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of ids) {
    const id = raw.trim()
    const key = normalizeDocumentId(id)
    if (!key || seen.has(key)) continue
    seen.add(key)
    out.push(id)
  }
  return out
}

/**
 * Rulebook §8 / §10 (1.36.0, FU-5): the ids a person's pay-rate history rows may be filed under — `personIdSet` for the
 * users ids and `bookingIdsForAccount` for the `operatives` rows, so no app picks ONE catalogue row on the email. Ids
 * keep their stored case and are de-duplicated without case. `extraOperativeIds` (a booking's own row) are kept first.
 * Moved from web `lib/pay/personRateHistoryIds.ts` (1.136.0).
 */
export function personRateHistoryIds(
  person: (PersonIdsInput & { id: string }) | null | undefined,
  operatives: ReadonlyArray<{ id: string; email?: string | null }>,
  options: { roster?: ReadonlyArray<PersonRosterRow> | null; aliasUserIds?: ReadonlyArray<string>; extraOperativeIds?: ReadonlyArray<string | null | undefined> } = {}
): PersonRateHistoryIds {
  const userIds = person ? dedupeIds([...personIdSet(person, options.roster ?? []), ...(options.aliasUserIds ?? [])]) : []
  const rowKeys = new Set(operatives.map((row) => normalizeDocumentId(row.id)).filter(Boolean))
  const accountIds = person
    ? bookingIdsForAccount(
        { id: person.id, email: person.email ?? null, formerIds: [...(person.formerUserIds ?? []), ...userIds], aliasIds: [] },
        operatives.map((row) => ({ id: row.id, email: row.email ?? '' }))
      )
    : []
  const operativeIds = dedupeIds([
    ...(options.extraOperativeIds ?? []).map((id) => String(id || '')),
    ...accountIds.filter((id) => rowKeys.has(normalizeDocumentId(id))),
  ])
  return { userIds, operativeIds }
}

// ─── (a) The labour lines ───────────────────────────────────────────────────────────────────────────────────────────

export type TimesheetPayrollPerson = {
  id: string
  email?: string | null
  formerUserIds?: ReadonlyArray<string> | null
  employmentType?: string | null
  employmentTypeTransitionFrom?: string | null
  employmentTypeEffectiveAt?: unknown
  payBasis?: string | null
  dayRate?: number | null
  hourlyRate?: number | null
  [key: string]: unknown
}

export type TimesheetPayrollBooking = {
  id: string
  operativeId?: string | null
  projectId?: string | null
  /** The stored instant (epoch ms, ISO-8601, a Date or a Timestamp-like). */
  date: unknown
  timeSlot?: string | null
  status?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  otMultiplierOverride?: number | null
  createdAt?: unknown
  updatedAt?: unknown
  restoredFrom?: string | null
}

export type TimesheetPayrollManagerBooking = {
  id: string
  userId?: string | null
  date: unknown
  timeSlot?: string | null
  locationType?: string | null
  locationId?: string | null
  customLocationName?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
  otMultiplierOverride?: number | null
  createdAt?: unknown
  updatedAt?: unknown
  restoredFrom?: string | null
}

export type TimesheetPayrollJob = { id: string; jobNumber?: string | null; siteName?: string | null }

/** One pay-rate history row as stored (`operativeDayRateHistory`, `parsePayRateHistoryDocument`). */
export type TimesheetPayRateHistoryRow = {
  id?: string | null
  userId?: string | null
  operativeId?: string | null
  dayRate: number | null
  payBasis?: string | null
  effectiveAt: unknown
  createdAt?: unknown
}

export type TimesheetPayrollLinesInput = {
  /** The person as their users document holds them (pay fields included unless `payProfile` is given). */
  person: TimesheetPayrollPerson
  /** Rulebook 1.26.0: the person's private pay profile, laid over `person` (`overlayPayProfile`) when given. */
  payProfile?: PayProfileDocument | null
  /**
   * §8 (owner, 26 Dec): true when the person's own company is another one (`ownCompanyIsAnother`). `person` then holds
   * only the pay this company gives them (`organizationPayPerson`), and a line whose rate no pay change of this company
   * set says so (`payNotCompared`), so what was signed while the other company's rate was read stands.
   */
  otherCompanyPerson?: boolean | null
  /**
   * Every users id of the person's email (`userIdsSharingEmail`: same-email accounts, the person's own id included).
   * Missing: worked out from `roster`; with neither, none.
   */
  aliasUserIds?: ReadonlyArray<string> | null
  /** Users documents of the organisation (`id`, `email`), used only to find `aliasUserIds` when not given. */
  roster?: ReadonlyArray<{ id: string; email?: string | null }> | null
  bookings: ReadonlyArray<TimesheetPayrollBooking>
  managerSiteBookings: ReadonlyArray<TimesheetPayrollManagerBooking>
  operatives: ReadonlyArray<TimesheetPayrollOperative>
  /** Projects first, then small works (a job id in both: the project wins, as web's lookup). */
  jobs: ReadonlyArray<TimesheetPayrollJob>
  /** Every pay-rate history row loaded (anyone's); `payRateOnDay` keeps the person's own. */
  payRateHistory?: ReadonlyArray<TimesheetPayRateHistoryRow> | null
  /** The organisation's working-hours state: each day priced under the policy in effect on it. */
  policyState: PayrollTimePolicyState
  /** Kept for callers: since 1.54.0 schedule options never take a booking off a sheet (§4.8). Not read. */
  scheduleOptions?: unknown
  period: { startDayKey: string; endDayKey: string }
  timeZone: string
}

export type TimesheetPayrollLine = {
  id: string
  /** The booking's stored instant (epoch ms). Lines sort by it. */
  dateMs: number
  dayKey: string
  jobNumber: string
  projectName: string
  details: string
  paidHours: number
  payrollBasis: TimesheetPayrollBasis
  dayRate: number
  hourlyRate?: number | null
  /** What a day rate is divided by on this line (`payrollDayRateHours`). */
  standardDayHours: number
  otMultiplier?: number | null
  otClockHours?: number
  otBreakHours?: number
  otBaseRate?: number
  bookingPaidHours?: number
  bookingOvertimeHours?: number
  amount: number
  isPayeDay: boolean
  isOvertimeLine: boolean
  hasRate: boolean
  /** Only on a person of another company (`otherCompanyPerson`): they have no rate here on the day ("Rate not set"). */
  rateMissing?: true
  /** Only on a person of another company too: an amount signed above 0 is not compared with this one and stands (`timesheetLinesAsSigned`). */
  payNotCompared?: true
  /** `op-{bookingId}` (labour) or `mgr-{bookingId}` (manager site booking). */
  bookingId?: string
  bookingStartTime?: string
  bookingEndTime?: string
  bookingBreakRemoved?: boolean
  bookingOtMultiplierOverride?: number | null
  bookingFingerprint?: string
  bookingHasOvertimeLine?: boolean
  bookingCollection?: string
  /** A manager site booking at Office, Working from home, Site survey or a custom place (§8 1.54.0). */
  scheduleOptionPlace?: boolean
  bookingCreatedAtMs?: number
  bookingUpdatedAtMs?: number
  isOverlapping?: boolean
  /** A manager site booking's place kind (`locationType`); missing on labour lines. Read by the signed snapshot. */
  locationType?: string
}

export type TimesheetPayrollLines = {
  lines: TimesheetPayrollLine[]
  shiftCount: number
  totalHours: number
  overtimeHours: number
  baseAmount: number
  overtimeAmount: number
  /** true when the rules could not work the lines out (no lines then); the screen shows it, never zero pay. */
  calculationFailed: boolean
}

type ResolvedRate = { basis: TimesheetPayrollBasis; dayRate: number | null; hourlyRate: number | null }

function resolvedFromCanonical(rate: PayRateOnDay): ResolvedRate {
  if (rate.isPaye) return { basis: rate.payBasis === 'hourly' ? 'hourly' : 'dayRate', dayRate: null, hourlyRate: null }
  if (rate.payBasis === 'hourly') return { basis: 'hourly', dayRate: null, hourlyRate: rate.rate }
  return { basis: 'dayRate', dayRate: rate.rate, hourlyRate: null }
}

function payFor(resolved: ResolvedRate, paidHours: number, standardDayHours: number, otMultiplier = 1): number {
  return payForHoursContract({
    payBasis: resolved.basis === 'hourly' ? 'hourly' : 'day',
    dayRate: resolved.dayRate,
    hourlyRate: resolved.hourlyRate,
    paidHours,
    standardDayHours,
    otMultiplier,
  })
}

function sameEmailIds(person: { id: string; email?: string | null }, roster: ReadonlyArray<{ id: string; email?: string | null }>): string[] {
  const email = emailKey(person.email)
  if (!email) return [person.id]
  const ids = roster.filter((row) => emailKey(row.email) === email).map((row) => row.id)
  return ids.length ? ids : [person.id]
}

/** The aliases a person's lines read (`aliasUserIds`, else from the roster). */
function aliasIdsOf(input: Pick<TimesheetPayrollLinesInput, 'person' | 'aliasUserIds' | 'roster'>): string[] {
  if (input.aliasUserIds) return [...input.aliasUserIds]
  if (input.roster) return sameEmailIds(input.person, input.roster)
  return []
}

/** Whether a pay change of this company (a rate history row, a cleared rate included) decides the rate on the day. */
function payRowCoversDay(input: PayRateOnDayInput): boolean {
  const live = livePayRate(input.user, input.operative)
  const user = { ...input.user, employmentType: 'self_employed', employmentTypeTransitionFrom: null, payBasis: live.payBasis ?? 'day', dayRate: 1, hourlyRate: 1 }
  return payRateOnDay({ ...input, user }).source !== 'profile'
}

function runPayrollLines(input: TimesheetPayrollLinesInput): Omit<TimesheetPayrollLines, 'calculationFailed'> {
  const zone = input.timeZone
  const person = input.payProfile ? (overlayPayProfile(input.person as Record<string, unknown>, input.payProfile) as TimesheetPayrollPerson) : input.person
  const aliasUserIds = aliasIdsOf(input)
  const operatives = input.operatives
  const personEmail = emailKey(person.email)
  const matched = operatives.filter((row) => emailKey(row.email) === personEmail)
  const linked = timesheetLinkedOperative(person, operatives)
  // Catalogue rows on this email, the account id, former invite ids and same-email aliases (web #189).
  const operativeIds = new Set(
    bookingIdsForAccount(
      { id: person.id, email: person.email ?? '', formerIds: [...(person.formerUserIds ?? [])], aliasIds: aliasUserIds },
      operatives.map((row) => ({ id: row.id, email: row.email ?? '' }))
    ).map((id) => id.toLowerCase())
  )
  if (linked) operativeIds.add(linked.id.toLowerCase())
  const rateHistoryOperativeIds = personRateHistoryIds(person as PersonIdsInput & { id: string }, operatives, { aliasUserIds }).operativeIds
  const history = [...(input.payRateHistory ?? [])]
  const countedDays = new Set(
    timesheetDaysForPerson(
      {
        employmentType: person.employmentType as never,
        employmentTypeTransitionFrom: person.employmentTypeTransitionFrom as never,
        employmentTypeEffectiveAt: person.employmentTypeEffectiveAt as never,
      },
      { startDayKey: input.period.startDayKey, endDayKey: input.period.endDayKey },
      zone
    )
  )
  // Backwards, so the first of two jobs with one id wins.
  const jobsById = jobsByIdAnyCase([...input.jobs].reverse().map((job) => [job.id, job]))
  const projectLabel = (projectId: string | null | undefined): { jobNumber: string; siteName: string } => {
    if (!projectId) return { jobNumber: '—', siteName: 'Unknown Project' }
    const match = jobsById.get(projectId)
    if (!match) return { jobNumber: '—', siteName: 'Unknown Project' }
    return { jobNumber: match.jobNumber || '—', siteName: match.siteName || 'Site' }
  }
  const managerLabels = (booking: TimesheetPayrollManagerBooking): { jobNumber: string; siteName: string } => {
    if (booking.locationType === 'project' || booking.locationType === 'small_work') return projectLabel(booking.locationId)
    const names = new Map<string, string>()
    for (const job of input.jobs) names.set(job.id, job.siteName as string)
    return { jobNumber: '—', siteName: managerSiteBookingDisplayTitle(booking, names) }
  }

  const lines: TimesheetPayrollLine[] = []
  let shiftCount = 0
  let totalHours = 0
  let overtimeHours = 0
  let baseAmount = 0
  let overtimeAmount = 0
  const paidBookings: Array<{ id: string; dayKey: string; timeSlot: string; workStartTime?: string; workEndTime?: string }> = []

  const pushBooking = (
    idPrefix: 'op' | 'mgr',
    bookingId: string,
    dateMs: number,
    timeSlot: string,
    workStartTime: string | undefined,
    workEndTime: string | undefined,
    isBreakRemoved: boolean | undefined,
    labels: { jobNumber: string; siteName: string },
    operative: TimesheetPayrollOperative | undefined,
    otMultiplierOverride: number | null | undefined,
    createdAtMs: number | null,
    updatedAtMs: number | null,
    extra: Partial<TimesheetPayrollLine>
  ) => {
    const date = new Date(dateMs)
    const lineDayKey = dayKeyInZone(date, zone)
    if (lineDayKey < input.period.startDayKey || lineDayKey > input.period.endDayKey) return
    if (!countedDays.has(lineDayKey)) return
    const policy: OrgPayrollTimePolicy = payrollTimePolicyForDayFromState(input.policyState, lineDayKey)
    // 1.20.0: a day rate divides by the weekday paid day in effect that day (`weekdayPaidHours`).
    const standardDayHours = orgDayHours(weekdayPaidHours(policy))
    const hours = bookingPayrollHours({ timeSlot, workStartTime, workEndTime, isBreakRemoved, otMultiplierOverride, policy, dayKey: lineDayKey, timeZone: zone })
    // 1.49.0 §8 (`payrollDayRateHours`): the standard part divides by its own day, the overtime part by the weekday day.
    const standardPartDayHours = orgDayHours(hours.standardPartDayHours ?? standardDayHours)
    const overtimePartDayHours = orgDayHours(hours.overtimePartDayHours ?? standardDayHours)
    const paidHours = hours.totalPaidHours
    const otHours = hours.outsideHours
    const normalHours = Math.max(0, hours.standardHours)
    const otMultiplier = hours.outsideMultiplier
    const rateOperative = operative || linked || matched[0]
    const rateInput: PayRateOnDayInput = {
      user: person as never,
      operative: (rateOperative ?? null) as never,
      // Rulebook 1.10.0 (H4): the whole history; `payRateOnDay` matches every id of the person (`personIdSet`).
      history: history as never,
      person: { id: person.id, email: person.email ?? null, formerUserIds: [...(person.formerUserIds ?? [])], sameEmailUserIds: aliasUserIds },
      userIds: [person.id, ...aliasUserIds].filter(Boolean),
      // 1.36.0 (FU-5): rate history filed under any of the person's `operatives` rows, not only one.
      operativeIds: [rateOperative?.id, ...rateHistoryOperativeIds].filter((id): id is string => Boolean(id)),
      dayKey: lineDayKey,
      timeZone: zone,
    }
    const rate = payRateOnDay(rateInput)
    const resolved = resolvedFromCanonical(rate)
    const hasRate = resolved.basis === 'dayRate' ? resolved.dayRate != null : resolved.hourlyRate != null
    const isPaye = employmentTypeOnDay(person as never, date, zone) === 'paye'
    const elsewhere =
      input.otherCompanyPerson === true
        ? { ...(hasRate || isPaye ? {} : { rateMissing: true as const }), ...(payRowCoversDay(rateInput) ? {} : { payNotCompared: true as const }) }
        : {}
    // 1.20.3: hours at the multiplier as clock hours, with any unpaid break as plain hours (display only).
    const multiplied = payrollMultipliedHours(hours)
    // 1.43.0 (`payrollLineClockRanges`): the standard-window times on the standard line, the overtime times on the
    // overtime line. A booking with no standard part keeps its own times; a named slot keeps its name.
    const clockRanges = workStartTime && workEndTime ? payrollLineClockRanges(hours) : null
    const standardDetails = clockRanges?.standardText
      ? isBreakRemoved
        ? `${clockRanges.standardText} · no break`
        : clockRanges.standardText
      : timesheetScheduleLabel(timeSlot, workStartTime, workEndTime, isBreakRemoved)
    const multipliedText = multiplied && multiplied.breakHours > 0 ? `OT ${multiplied.text}` : null
    const overtimeDetails = clockRanges?.overtimeText
      ? multipliedText
        ? `${clockRanges.overtimeText} · ${multipliedText}`
        : clockRanges.overtimeText
      : multipliedText ?? `OT ${formatTimesheetHours(multiplied ? multiplied.clockHours : otHours)}h`
    shiftCount += 1
    totalHours += paidHours
    overtimeHours += multiplied ? multiplied.clockHours : otHours
    const lineBookingId = `${idPrefix}-${bookingId}`
    const bookingFingerprint = overtimeBookingFingerprint({
      id: bookingId,
      personId: '',
      dayKey: lineDayKey,
      timeSlot,
      workStartTime,
      workEndTime,
      isBreakRemoved: isBreakRemoved === true,
      otMultiplierOverride: otMultiplierOverride ?? null,
    })
    paidBookings.push({ id: lineBookingId, dayKey: lineDayKey, timeSlot, workStartTime, workEndTime })
    const bookingTimes = workStartTime && workEndTime ? { bookingStartTime: workStartTime, bookingEndTime: workEndTime, bookingBreakRemoved: isBreakRemoved === true } : {}
    const override = otMultiplierOverride != null ? { bookingOtMultiplierOverride: otMultiplierOverride } : {}
    const writes = {
      ...(createdAtMs != null ? { bookingCreatedAtMs: createdAtMs } : {}),
      ...(updatedAtMs != null ? { bookingUpdatedAtMs: updatedAtMs } : {}),
    }
    const collection = idPrefix === 'mgr' ? 'managerSiteBookings' : 'bookings'
    const normalAmount = payFor(resolved, normalHours, standardPartDayHours)
    baseAmount += normalAmount
    lines.push({
      id: `${idPrefix}-${bookingId}-normal`,
      dateMs,
      jobNumber: labels.jobNumber,
      projectName: labels.siteName,
      details: standardDetails,
      paidHours: normalHours,
      payrollBasis: resolved.basis,
      dayRate: resolved.dayRate ?? 0,
      hourlyRate: resolved.hourlyRate,
      standardDayHours: standardPartDayHours,
      bookingPaidHours: paidHours,
      bookingOvertimeHours: multiplied ? multiplied.clockHours : otHours,
      amount: normalAmount,
      isPayeDay: isPaye,
      isOvertimeLine: false,
      hasRate,
      ...elsewhere,
      bookingId: lineBookingId,
      ...bookingTimes,
      ...override,
      bookingFingerprint,
      bookingCollection: collection,
      ...writes,
      dayKey: lineDayKey,
      ...extra,
    })
    if (otHours > TIMESHEET_OVERTIME_LINE_MIN_HOURS) {
      const otAmount = payFor(resolved, otHours, overtimePartDayHours, otMultiplier)
      overtimeAmount += otAmount
      const otRates =
        resolved.basis === 'hourly'
          ? { dayRate: 0, hourlyRate: (resolved.hourlyRate ?? 0) * otMultiplier }
          : { dayRate: (resolved.dayRate ?? 0) * otMultiplier, hourlyRate: resolved.hourlyRate }
      lines.push({
        id: `${idPrefix}-${bookingId}-ot`,
        dateMs,
        jobNumber: labels.jobNumber,
        projectName: `${labels.siteName} (Overtime)`,
        details: overtimeDetails,
        paidHours: otHours,
        ...(multiplied && multiplied.breakHours > 0 ? { otClockHours: multiplied.clockHours, otBreakHours: multiplied.breakHours } : {}),
        payrollBasis: resolved.basis,
        dayRate: otRates.dayRate,
        hourlyRate: otRates.hourlyRate,
        standardDayHours: overtimePartDayHours,
        otMultiplier,
        ...(resolved.basis !== 'hourly' && Number(resolved.dayRate) > 0 ? { otBaseRate: Number(resolved.dayRate) } : {}),
        amount: otAmount,
        isPayeDay: isPaye,
        isOvertimeLine: true,
        hasRate,
        ...elsewhere,
        bookingId: lineBookingId,
        ...bookingTimes,
        ...override,
        bookingFingerprint,
        bookingCollection: collection,
        ...writes,
        dayKey: lineDayKey,
        ...extra,
      })
    }
  }

  for (const booking of input.bookings) {
    if (!bookingOccupiesDay(booking.status as never)) continue
    if (!booking.operativeId || !operativeIds.has(booking.operativeId.toLowerCase())) continue
    const dateMs = toMs(booking.date)
    if (dateMs == null) continue
    const rowOperative = matched.find((row) => normalizeDocumentId(row.id) === normalizeDocumentId(booking.operativeId)) || linked
    pushBooking(
      'op',
      booking.id,
      dateMs,
      String(booking.timeSlot),
      booking.workStartTime ?? undefined,
      booking.workEndTime ?? undefined,
      booking.isBreakRemoved ?? undefined,
      projectLabel(booking.projectId),
      rowOperative,
      booking.otMultiplierOverride,
      toMs(booking.createdAt),
      toMs(booking.updatedAt),
      {}
    )
  }

  // Rulebook 1.53.0 (B11): ids compare without case (`normalizeDocumentId`), as for labour bookings above.
  const managerUserIds = new Set([person.id, ...aliasUserIds, ...(person.formerUserIds ?? [])].map((id) => normalizeDocumentId(id)).filter(Boolean))
  for (const booking of input.managerSiteBookings) {
    if (!managerUserIds.has(normalizeDocumentId(booking.userId))) continue
    const dateMs = toMs(booking.date)
    if (dateMs == null) continue
    // Rulebook 1.54.0: every manager site booking is paid — a switched-off schedule option never takes it off the sheet.
    const onJob = booking.locationType === 'project' || booking.locationType === 'small_work'
    pushBooking(
      'mgr',
      booking.id,
      dateMs,
      String(booking.timeSlot),
      booking.workStartTime ?? undefined,
      booking.workEndTime ?? undefined,
      booking.isBreakRemoved ?? undefined,
      managerLabels(booking),
      linked || matched[0],
      // Rulebook 1.29.0: a manager site booking's own overtime rate prices its overtime part too.
      booking.otMultiplierOverride,
      toMs(booking.createdAt),
      toMs(booking.updatedAt),
      {
        ...(booking.locationType ? { locationType: String(booking.locationType) } : {}),
        ...(onJob ? {} : { scheduleOptionPlace: true }),
      }
    )
  }

  // Every booking is paid; overlapping ones are only flagged (`overlappingBookingIds`), each named slot read under the
  // working hours in effect on its own day (1.23.0).
  const overlapping = new Set(overlappingBookingIds(paidBookings, input.policyState))
  for (const line of lines) line.isOverlapping = Boolean(line.bookingId && overlapping.has(line.bookingId))
  // 1.46.0: a standard-line Edit hours review that carries overtime is stale once the booking has its own overtime line.
  const withOvertime = new Set(lines.filter((line) => line.isOvertimeLine && line.bookingId).map((line) => line.bookingId))
  for (const line of lines) line.bookingHasOvertimeLine = Boolean(line.bookingId && withOvertime.has(line.bookingId))

  lines.sort((a, b) => {
    if (a.dateMs !== b.dateMs) return a.dateMs - b.dateMs
    if (a.isOvertimeLine !== b.isOvertimeLine) return a.isOvertimeLine ? 1 : -1
    return a.jobNumber.localeCompare(b.jobNumber)
  })
  return { lines, shiftCount, totalHours, overtimeHours, baseAmount, overtimeAmount }
}

/**
 * Rulebook 1.136.0 §8 (P232 a): a person's timesheet labour lines for one pay run — one standard line per booking on a
 * day they are self-employed (`timesheetDaysForPerson`), plus an overtime line when the booking has more than
 * `TIMESHEET_OVERTIME_LINE_MIN_HOURS` at the multiplier. Labour bookings are theirs under every id they go by
 * (`bookingIdsForAccount`), manager site bookings under their users, same-email and former ids, without case. Each day
 * is priced under the working hours in effect on it; the rate is `payRateOnDay`. Leave lines are `timesheetLeaveLines`
 * (not here). A throw inside the rules gives `calculationFailed` and no lines.
 */
export function timesheetPayrollLines(input: TimesheetPayrollLinesInput): TimesheetPayrollLines {
  try {
    return timesheetPayrollLinesOrThrow(input)
  } catch {
    return { lines: [], shiftCount: 0, totalHours: 0, overtimeHours: 0, baseAmount: 0, overtimeAmount: 0, calculationFailed: true }
  }
}

/** The message a failed line calculation is reported with (`TimesheetPayrollLinesError`). */
export const TIMESHEET_LINES_FAILED_MESSAGE = 'The timesheet lines could not be worked out.'

/** Thrown when the timesheet lines cannot be worked out; `cause` is the original error. */
export class TimesheetPayrollLinesError extends Error {
  constructor(cause: unknown) {
    super(TIMESHEET_LINES_FAILED_MESSAGE, { cause })
    this.name = 'TimesheetPayrollLinesError'
  }
}

/**
 * `timesheetPayrollLines` that throws instead of answering `calculationFailed` (a `TimesheetPayrollLinesError` whose
 * `cause` is the original error), so a caller that must not carry on with no lines keeps the real failure.
 */
export function timesheetPayrollLinesOrThrow(input: TimesheetPayrollLinesInput): TimesheetPayrollLines {
  try {
    return { ...runPayrollLines(input), calculationFailed: false }
  } catch (cause) {
    throw new TimesheetPayrollLinesError(cause)
  }
}

// ─── (b) The "changed since signed" state for one pay run ───────────────────────────────────────────────────────────

/** The stored labour and manager site bookings in the rulebook's document shape (`signedTimesheetBookingChanges`). */
export function timesheetBookingDocuments(
  bookings: ReadonlyArray<TimesheetPayrollBooking>,
  managerSiteBookings: ReadonlyArray<TimesheetPayrollManagerBooking>,
  timeZone: string
): SignedTimesheetBookingDocument[] {
  const dayOf = (value: unknown) => {
    const ms = toMs(value)
    return dayKeyInZone(ms == null ? new Date(NaN) : new Date(ms), timeZone)
  }
  return [
    ...bookings.map((booking) => ({
      bookingId: booking.id,
      collection: 'bookings',
      dayKey: dayOf(booking.date),
      timeSlot: booking.timeSlot,
      workStartTime: booking.workStartTime,
      workEndTime: booking.workEndTime,
      isBreakRemoved: booking.isBreakRemoved === true,
      otMultiplierOverride: booking.otMultiplierOverride ?? null,
      status: booking.status,
      personId: booking.operativeId,
      projectId: booking.projectId,
      ...(booking.restoredFrom ? { restoredFrom: booking.restoredFrom } : {}),
    })),
    ...managerSiteBookings.map((booking) => ({
      bookingId: booking.id,
      collection: 'managerSiteBookings',
      dayKey: dayOf(booking.date),
      timeSlot: booking.timeSlot,
      workStartTime: booking.workStartTime,
      workEndTime: booking.workEndTime,
      isBreakRemoved: booking.isBreakRemoved === true,
      otMultiplierOverride: booking.otMultiplierOverride ?? null,
      personId: booking.userId,
      locationType: booking.locationType,
      locationId: booking.locationId ?? '',
      customLocationName: booking.customLocationName ?? '',
      ...(booking.restoredFrom ? { restoredFrom: booking.restoredFrom } : {}),
    })),
  ] as SignedTimesheetBookingDocument[]
}

/** Lines in the shape `signedTimesheetBookingChanges` / `signedTimesheetBookingRecord` read. */
export function timesheetSignedLiveLines(lines: ReadonlyArray<TimesheetPayrollLine>): SignedTimesheetLine[] {
  return lines.map((line) => ({
    id: line.id,
    bookingCollection: line.bookingCollection ?? null,
    bookingFingerprint: line.bookingFingerprint ?? null,
    isPayeDay: line.isPayeDay === true,
    bookingCreatedAt: line.bookingCreatedAtMs != null ? new Date(line.bookingCreatedAtMs) : null,
    bookingUpdatedAt: line.bookingUpdatedAtMs != null ? new Date(line.bookingUpdatedAtMs) : null,
    scheduleOptionPlace: line.scheduleOptionPlace === true,
    // Rulebook 1.97.0: what the line pays now (a pay change before the counter-signature sends it back).
    amount: line.amount,
    ...(line.payNotCompared ? { payNotCompared: true } : {}),
  }))
}

const LATE_VIEW_FIELDS = ['weeklyReportOverride', 'payrollLineReviews', 'extraEntryReviews', 'priceWorkEntries', 'expenseEntries', 'managerSignedAt', 'exportedAt', 'revision'] as const

/** The sheet as the late-extras rules read it (`timesheetSheetFields`). */
function lateView(sheet: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const key of LATE_VIEW_FIELDS) out[key] = sheet[key] ?? null
  if (sheet.lateExtras) out.lateExtras = sheet.lateExtras
  return out
}

/** The sheet as the 1.47.0 rule reads it: its signed snapshot reduced to `approvedAt` and `lines`. */
function signedView(sheet: Record<string, unknown>): Record<string, unknown> {
  const override = sheet.weeklyReportOverride && typeof sheet.weeklyReportOverride === 'object' ? (sheet.weeklyReportOverride as Record<string, unknown>) : null
  return {
    operativeSignedAt: sheet.operativeSignedAt ?? null,
    operativeSignedBookings: sheet.operativeSignedBookings ?? null,
    operativeSignedBookingsAt: sheet.operativeSignedBookingsAt ?? null,
    operativeSignedBookingsSignedAt: sheet.operativeSignedBookingsSignedAt ?? null,
    managerSignedAt: sheet.managerSignedAt ?? null,
    reviewerBookingEdits: sheet.reviewerBookingEdits ?? null,
    exportedAt: sheet.exportedAt ?? null,
    revision: sheet.revision ?? null,
    revisionDraft: sheet.revisionDraft === true,
    payrollLineReviews: sheet.payrollLineReviews ?? null,
    payChangeMarker: sheet.payChangeMarker ?? null,
    weeklyReportOverride: override ? { approvedAt: override.approvedAt, lines: override.lines } : null,
  }
}

/** The reader's fingerprints of every entry (`reviewFingerprint` from `parseTimesheetEntries`), late extras on their own keys. */
function entryFingerprintsOf(sheet: Record<string, unknown>): Record<string, string> {
  const rows = (value: unknown) => (Array.isArray(value) ? (value as Array<{ id?: unknown; reviewFingerprint?: unknown }>) : [])
  return {
    ...timesheetEntryFingerprintMap([...rows(sheet.priceWorkEntries), ...rows(sheet.expenseEntries)]),
    ...timesheetLateExtraFingerprintMap(rows(sheet.lateExtras)),
  }
}

export type SignedTimesheetChangeForPeriodInput = TimesheetPayrollLinesInput & {
  /**
   * The sheet: its stored signature fields, `operativeSignedBookings`, `weeklyReportOverride`, `payrollLineReviews`,
   * `extraEntryReviews`, the entries as `parseTimesheetEntries` reads them (with `reviewFingerprint`), `lateExtras`,
   * `reviewerBookingEdits`, `payChangeMarker`, `exportedAt`, `revision`, `revisionDraft`.
   */
  sheet: Record<string, unknown> | null | undefined
  /** The period's bookings arrived from the server and the loaded window holds the whole pay run. */
  liveLoaded: boolean
  /** The pay inputs (pay profile, rate history, working hours) loaded, so a pay change is compared. */
  payLoaded?: boolean
  /** `timesheetSelfSigned(person, roster)`. */
  selfSigned: boolean
  /** The stored `exportedAt` is set (`timesheetExportedFieldSet`). Missing: `exportedAt`. */
  exportedAtStored?: boolean
  /** Reader fingerprints of the entries; missing = each entry's own `reviewFingerprint`. */
  entryFingerprints?: Record<string, string> | null
}

/**
 * Rulebook 1.136.0 §8 (P232 b): one answer for a signed sheet in one pay run, as web's lists fold it —
 * `signedTimesheetBookingChanges` (1.47.0, with the pay-change marker, 1.99.0) folded with the late extras
 * (`timesheetChangesWithLateExtras`, 1.54.0). Null for a sheet nobody has signed. Before the bookings load only the late
 * extras and the server's pay-change marker count (`signedTimesheetChangesWithPayMarker`). When the bookings have
 * loaded but the lines cannot be worked out it throws (`TimesheetPayrollLinesError`), as web did before 1.136.0: no
 * lines must never read as "every signed booking was removed".
 */
export function signedTimesheetChangeForPeriod(input: SignedTimesheetChangeForPeriodInput) {
  const sheet = input.sheet
  if (!sheet || (!sheet.operativeSignedAt && !sheet.weeklyReportOverride && !sheet.managerSignedAt)) return null
  const late = timesheetLateExtrasSummary(lateView(sheet), {
    entryFingerprints: input.entryFingerprints ?? entryFingerprintsOf(sheet),
    exportedAtStored: input.exportedAtStored ?? Boolean(sheet.exportedAt),
  })
  const signed = signedView(sheet)
  if (!input.liveLoaded) {
    return signedTimesheetChangesWithPayMarker(timesheetChangesWithLateExtras(null, late), signed, { selfSigned: input.selfSigned })
  }
  const lines = timesheetPayrollLinesOrThrow(input)
  const aliasUserIds = aliasIdsOf(input)
  const personIds = bookingIdsForAccount(
    { id: input.person.id, email: input.person.email ?? '', formerIds: [...(input.person.formerUserIds ?? [])], aliasIds: aliasUserIds },
    input.operatives.map((row) => ({ id: row.id, email: row.email ?? null }))
  )
  const bookingChange = signedTimesheetBookingChanges({
    sheet: signed as never,
    liveLines: timesheetSignedLiveLines(lines.lines),
    liveBookings: timesheetBookingDocuments(input.bookings, input.managerSiteBookings, input.timeZone),
    personIds,
    liveLoaded: input.liveLoaded,
    selfSigned: input.selfSigned,
    payLoaded: input.payLoaded === true,
  })
  return timesheetChangesWithLateExtras(bookingChange, late)
}

// ─── (c) The signed snapshot ────────────────────────────────────────────────────────────────────────────────────────

export type TimesheetSnapshotDecision = 'pending' | 'approved' | 'declined' | 'edited'

/** A signed labour line as the apps hold it (dates as epoch ms). */
export type TimesheetSnapshotLabourLine = {
  id: string
  dateMs: number
  jobNumber: string
  projectName: string
  locationKind: string
  details: string
  paidHours: number
  days: number
  amount: number
  payBasis?: 'day' | 'hourly'
  isPayeDay?: boolean
  isLeave?: boolean
  isOvertime: boolean
  otMultiplier?: number | null
  otBaseDayRate?: number | null
  otDayRateHours?: number | null
  decision: TimesheetSnapshotDecision
  bookingId: string
  bookingFingerprint?: string | null
  bookingHadOvertimeLine?: boolean
  appliedReviewKey?: string | null
  reviewPartOf?: string
}

export type TimesheetSnapshotMoneyLine = {
  id: string
  title: string
  details: string
  jobNumber: string
  dateMs: number
  amount: number
  decision: TimesheetSnapshotDecision
  lateExtra?: boolean
  entryFingerprint?: string
}

/** The signed copy as the apps hold it in memory (every key the stored map has, dates as epoch ms). */
export type TimesheetSignedCopy = {
  approvedAtMs: number
  approvedByUserId: string
  approvedByName: string
  selfSigned: boolean
  lines: TimesheetSnapshotLabourLine[]
  priceWork: TimesheetSnapshotMoneyLine[]
  expenses: TimesheetSnapshotMoneyLine[]
}

export type TimesheetSignedSnapshotInput = {
  /**
   * The sheet: signature fields (`operativeSignedAt`, `operativeSignedByName`, `operativeSignatureImageBase64`,
   * `managerSignedAt`, `managerSignedByName`, `managerSignedByUserId`, `managerSignatureImageBase64`), `exportedAt`,
   * `payrollLineReviews`, `extraEntryReviews`, `priceWorkEntries` / `expenseEntries` as `parseTimesheetEntries` reads
   * them (each with `managerDecision`, `managerRevisedAmount`, `reviewFingerprint`), `lateExtras`, and the stored
   * `weeklyReportOverride` in the signed-copy shape (`TimesheetSignedCopy`; dates may be Dates or ms).
   */
  sheet: Record<string, unknown>
  /** The live labour lines (`timesheetPayrollLines(...).lines`). */
  lines: ReadonlyArray<TimesheetPayrollLine>
  /** The line reviews to apply; missing = `sheet.payrollLineReviews`. */
  reviews?: Record<string, unknown> | null
  /** Who signs now (the viewer): their id and name. */
  approver: { userId?: string | null; name?: string | null } | null
  /** The person the sheet belongs to: their id and name (first name and surname, else email, else id). */
  person: { id: string; name: string }
  /** Now (epoch ms): the approval instant when no signature names one. */
  approvedAtMs: number
  /** `timesheetSelfSigned(person, roster)`: their own signature completes the sheet. */
  selfSigned: boolean
  policyState: PayrollTimePolicyState
  timeZone: string
  /** The stored `exportedAt` is set (`timesheetExportedFieldSet`). Missing: `exportedAt`. */
  exportedAtStored?: boolean
  /** 1.47.0: re-signed after a booking change — build afresh from the live lines (never on an exported sheet). */
  rebuildSnapshot?: boolean
  /** 1.76.0: the line manager is signing — take the signed price work and expense rows afresh. */
  refreshSignedMoney?: boolean
}

export type TimesheetSignedSnapshot = {
  /** The stored `weeklyReportOverride` map; every date as epoch ms at a path listed in `timestampFields`. */
  override: Record<string, unknown>
  /** Dotted paths in `override` that hold epoch ms the app writes as its SDK Timestamp ("approvedAt", "lines.0.date"). */
  timestampFields: string[]
  /** The same copy as the apps hold it in memory. */
  signedCopy: TimesheetSignedCopy
  /** Nothing changed (an exported sheet with late extras is frozen): the stored copy stands. */
  unchanged: boolean
}

/** A money row's decision in the signed copy: a declined entry the person changed since is signed as declined (1.167.0). */
function agreedEntryDecision(entry: EntryRow): TimesheetSnapshotDecision {
  return timesheetEntryDeclinedWaiting(entry) ? 'declined' : agreedDecision(entry.managerDecision)
}

function agreedDecision(decision: unknown): TimesheetSnapshotDecision {
  if (!decision || decision === 'pending') return 'approved'
  return decision as TimesheetSnapshotDecision
}

function bookingIdFromLineId(lineId: string): string | null {
  const match = lineId.match(/^(?:op|mgr)-(.+)-(?:normal|ot)$/)
  return match?.[1] ?? null
}

function locationKindForLine(line: TimesheetPayrollLine): string {
  if (line.id.startsWith('op-')) return 'project'
  if (line.locationType) return line.locationType
  const lower = line.projectName.toLowerCase()
  if (lower.includes('office')) return 'office'
  if (lower.includes('working from home')) return 'working_from_home'
  if (lower.includes('site survey')) return 'site_survey'
  if (line.jobNumber === '—') return 'custom'
  return 'project'
}

function snapshotLabourLine(line: TimesheetPayrollLine, decision: TimesheetSnapshotDecision, amount: number, days: number): TimesheetSnapshotLabourLine {
  return {
    id: line.id,
    dateMs: line.dateMs,
    jobNumber: line.jobNumber,
    projectName: line.projectName,
    locationKind: locationKindForLine(line),
    details: line.details,
    paidHours: line.paidHours,
    days,
    amount,
    payBasis: line.payrollBasis === 'hourly' ? 'hourly' : 'day',
    // 1.46.0: the signed row's own PAYE / leave flags (a signed row is decided only from its stored data).
    isPayeDay: line.isPayeDay === true,
    isLeave: false,
    isOvertime: line.isOvertimeLine,
    otMultiplier: line.isOvertimeLine ? line.otMultiplier ?? null : null,
    // 1.67.0: the real day rate and divisor at signing, for the hours wording (never worked out from the amount).
    ...(line.isOvertimeLine && line.payrollBasis !== 'hourly' && Number(line.otBaseRate) > 0 && Number(line.standardDayHours) >= 1
      ? { otBaseDayRate: Number(line.otBaseRate), otDayRateHours: Number(line.standardDayHours) }
      : {}),
    decision,
    bookingId: bookingIdFromLineId(line.id) || '',
    ...(line.bookingFingerprint ? { bookingFingerprint: line.bookingFingerprint } : {}),
  }
}

type EntryRow = Record<string, unknown> & { id?: unknown; amount?: unknown; managerDecision?: unknown; managerRevisedAmount?: unknown }

function rowsOf(value: unknown): EntryRow[] {
  return Array.isArray(value) ? (value as EntryRow[]) : []
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/** The sheet with the reviewer's on-screen entry decisions laid over the stored reviews (web `timesheetSheetFields` reviewerPreview). */
function reviewerPreviewFields(sheet: Record<string, unknown>, exported: boolean): Record<string, unknown> {
  const stored = (sheet.extraEntryReviews ?? null) as Record<string, TimesheetEntryReview> | null
  const late = rowsOf(sheet.lateExtras)
  const entries = [
    ...rowsOf(sheet.priceWorkEntries),
    ...rowsOf(sheet.expenseEntries),
    ...late.filter((entry) => entry.lateState !== 'ignored').map((entry) => ({ ...entry, lateExtra: true })),
  ] as unknown as TimesheetEntryReviewInput[]
  const written = timesheetEntryReviewWriteFields({
    stored,
    entries,
    reviewedByUserId: '',
    reviewedAtMs: 0,
    exported,
    sheet: { priceWorkEntries: sheet.priceWorkEntries, expenseEntries: sheet.expenseEntries, lateExtras: late } as never,
  })
  return {
    ...lateView(sheet),
    extraEntryReviews: timesheetEntryReviewsAfterWrite(stored, written),
  }
}

function moneyRows(sheet: Record<string, unknown>, exported: boolean, fallbackMs: number): { priceWork: TimesheetSnapshotMoneyLine[]; expenses: TimesheetSnapshotMoneyLine[] } {
  const amountOf = (entry: EntryRow) =>
    timesheetEntryEffectiveAmount(entry.managerDecision as TimesheetEntryDecision, entry.managerRevisedAmount as number | null | undefined, Number(entry.amount))
  const priceWork = rowsOf(sheet.priceWorkEntries).map((entry) => ({
    id: entry.id as string,
    title: entry.title as string,
    details: entry.details as string,
    jobNumber: entry.jobNumber as string,
    dateMs: toMs(entry.startDate) as number,
    amount: amountOf(entry),
    decision: agreedEntryDecision(entry),
  }))
  const expenses = rowsOf(sheet.expenseEntries).map((entry) => ({
    id: entry.id as string,
    title: entry.title as string,
    details: entry.details as string,
    jobNumber: entry.jobNumber as string,
    dateMs: toMs(entry.date) as number,
    amount: amountOf(entry),
    decision: agreedEntryDecision(entry),
  }))
  // Rulebook 1.54.0 §8: the late extras a reviewer approved join the money rows, marked `lateExtra`.
  const late = timesheetLateExtrasSnapshotRows(reviewerPreviewFields(sheet, exported), { entryFingerprints: entryFingerprintsOf(sheet) })
  const lateRow = (row: (typeof late.priceWork)[number]): TimesheetSnapshotMoneyLine => ({
    id: row.id,
    title: row.title,
    details: row.details,
    jobNumber: row.jobNumber,
    dateMs: toMs(row.date) ?? fallbackMs,
    amount: row.amount,
    decision: row.decision,
    lateExtra: true,
    entryFingerprint: row.entryFingerprint,
  })
  return { priceWork: [...priceWork, ...late.priceWork.map(lateRow)], expenses: [...expenses, ...late.expenses.map(lateRow)] }
}

function signedMoneyRows(stored: TimesheetSnapshotMoneyLine[] | undefined, fresh: TimesheetSnapshotMoneyLine[], refresh: boolean, takesApprovals: boolean): TimesheetSnapshotMoneyLine[] {
  if (refresh || !Array.isArray(stored)) return fresh
  // 1.167.0: a row signed as declined that a reviewer has approved since takes the decision. Only on a self-signed
  // sheet, where no line manager signs again to take it.
  const paidNow = (row: TimesheetSnapshotMoneyLine) =>
    takesApprovals && row.decision === 'declined'
      ? fresh.find((now) => now.lateExtra !== true && now.decision !== 'declined' && normalizeDocumentId(now.id) === normalizeDocumentId(row.id))
      : undefined
  return [...stored.filter((row) => row.lateExtra !== true).map((row) => paidNow(row) ?? row), ...fresh.filter((row) => row.lateExtra === true)]
}

function copyFrom(value: unknown): TimesheetSignedCopy | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  const dated = <T extends Record<string, unknown>>(row: T, key: string) => {
    const { [key]: held, ...rest } = row as Record<string, unknown>
    return { ...rest, dateMs: (row as Record<string, unknown>).dateMs ?? toMs(held) } as unknown
  }
  return {
    approvedAtMs: (raw.approvedAtMs as number) ?? (toMs(raw.approvedAt) as number),
    approvedByUserId: text(raw.approvedByUserId),
    approvedByName: text(raw.approvedByName),
    selfSigned: raw.selfSigned === true,
    lines: rowsOf(raw.lines).map((row) => dated(row, 'date') as TimesheetSnapshotLabourLine),
    priceWork: rowsOf(raw.priceWork).map((row) => dated(row, 'date') as TimesheetSnapshotMoneyLine),
    expenses: rowsOf(raw.expenses).map((row) => dated(row, 'date') as TimesheetSnapshotMoneyLine),
  }
}

/** The signatures of a sheet an app holds, for `isTimesheetFullySigned`. */
export function statusFieldsOf(sheet: Record<string, unknown>) {
  return {
    operativeSignedAtMs: timesheetTimestampMs(sheet.operativeSignedAt),
    operativeSignedByName: text(sheet.operativeSignedByName),
    operativeSignatureImageBase64: text(sheet.operativeSignatureImageBase64),
    managerSignedAtMs: timesheetTimestampMs(sheet.managerSignedAt),
    managerSignedByName: text(sheet.managerSignedByName),
    managerSignedByUserId: text(sheet.managerSignedByUserId),
    managerSignatureImageBase64: text(sheet.managerSignatureImageBase64),
    exportedAtMs: timesheetTimestampMs(sheet.exportedAt),
  }
}

function makeCopy(input: TimesheetSignedSnapshotInput, sheet: Record<string, unknown>, lines: ReadonlyArray<TimesheetPayrollLine>, exported: boolean): TimesheetSignedCopy {
  const out: TimesheetSnapshotLabourLine[] = []
  // 1.46.0 (review): never two snapshot lines with one id.
  const liveIds = new Set(lines.map((line) => line.id.toLowerCase()))
  const pushedIds = new Set<string>()
  const pushLine = (row: TimesheetSnapshotLabourLine) => {
    const key = row.id.toLowerCase()
    if (pushedIds.has(key)) return
    pushedIds.add(key)
    out.push(row)
  }
  for (const line of lines) {
    const review = payrollLineReview(sheet, line.id, line)
    const signedState = { bookingHadOvertimeLine: line.bookingHasOvertimeLine === true, appliedReviewKey: payrollLineReviewKey(review) }
    if (review?.decision === 'declined') {
      pushLine({ ...snapshotLabourLine(line, 'declined', 0, 0), ...signedState })
      continue
    }
    const amount = review ? timesheetEntryEffectiveAmount(review.decision, review.revisedAmount, line.amount) : line.amount
    // 1.19.0: day units against the standard day in effect on the line's own day.
    const linePolicy = payrollTimePolicyForDayFromState(input.policyState, line.dayKey)
    const parts = payrollLineReviewSnapshotParts(line, review)
    if (parts) {
      const standard = orgDayHours(weekdayPaidHours(linePolicy))
      const standardPart = !line.isOvertimeLine && Number(line.standardDayHours) >= 1 ? orgDayHours(line.standardDayHours) : standard
      for (const part of parts) {
        if (part.id !== line.id && liveIds.has(part.id.toLowerCase())) continue
        pushLine({
          ...snapshotLabourLine(line, 'edited', part.amount, part.paidHours / (part.isOvertime ? standard : standardPart)),
          ...signedState,
          ...(part.id !== line.id ? { reviewPartOf: line.id } : {}),
          id: part.id,
          paidHours: part.paidHours,
          isOvertime: part.isOvertime,
          otMultiplier: part.isOvertime ? part.otMultiplier : null,
          ...(part.isOvertime && !line.isOvertimeLine ? { projectName: `${line.projectName} (Overtime)` } : {}),
        })
      }
      continue
    }
    const standardPaidHours = Number(line.standardDayHours) >= 1 ? line.standardDayHours : weekdayPaidHours(linePolicy)
    const baseDays = Math.max(0, line.paidHours) / orgDayHours(standardPaidHours)
    const days = line.amount <= 0.0001 ? baseDays : baseDays * (amount / line.amount)
    pushLine({ ...snapshotLabourLine(line, agreedDecision(review?.decision), amount, days), ...signedState })
  }
  const money = moneyRows(sheet, exported, input.approvedAtMs)
  return {
    approvedAtMs: toMs(sheet.managerSignedAt) ?? toMs(sheet.operativeSignedAt) ?? input.approvedAtMs,
    approvedByUserId: text(sheet.managerSignedByUserId) || input.approver?.userId || input.person.id,
    approvedByName: text(sheet.managerSignedByName) || text(sheet.operativeSignedByName) || input.approver?.name || input.person.name,
    selfSigned: input.selfSigned,
    lines: out,
    priceWork: money.priceWork,
    expenses: money.expenses,
  }
}

function reapplyCopy(existing: TimesheetSignedCopy, input: TimesheetSignedSnapshotInput, sheet: Record<string, unknown>, exported: boolean): TimesheetSignedCopy {
  const money = moneyRows(sheet, exported, input.approvedAtMs)
  const existingIds = new Set(existing.lines.map((line) => line.id.toLowerCase()))
  // 1.46.0: a signed line is never re-priced by a review that is stale against the sheet AS SIGNED.
  const reviewFor = (line: TimesheetSnapshotLabourLine): PayrollLineReview | null | 'unchanged' => {
    const review = payrollLineReview(sheet, line.id, {
      bookingFingerprint: line.bookingFingerprint ?? '',
      isOvertimeLine: line.isOvertime,
      bookingHasOvertimeLine: line.bookingHadOvertimeLine === true,
    })
    if (review && line.appliedReviewKey != null && payrollLineReviewKey(review) === line.appliedReviewKey) return 'unchanged'
    return review
  }
  const partsFrom = new Map<string, TimesheetSnapshotLabourLine[]>()
  const partById = new Map<string, { row: TimesheetSnapshotLabourLine; own: boolean }>()
  for (const line of existing.lines) {
    const review = reviewFor(line)
    if (!review || review === 'unchanged' || review.decision === 'declined') continue
    const parts = payrollLineReviewSnapshotParts({ id: line.id, isOvertimeLine: line.isOvertime }, review)
    if (!parts) continue
    const standardDay = line.days > 0.0001 && line.paidHours > 0 ? line.paidHours / line.days : null
    const appliedReviewKey = payrollLineReviewKey(review)
    const rows = parts.map((part) => ({
      ...line,
      id: part.id,
      paidHours: part.paidHours,
      days: standardDay ? part.paidHours / standardDay : line.days,
      amount: part.amount,
      isOvertime: part.isOvertime,
      otMultiplier: part.isOvertime ? part.otMultiplier : null,
      decision: 'edited' as const,
      appliedReviewKey,
      ...(part.id.toLowerCase() !== line.id.toLowerCase()
        ? { reviewPartOf: line.id, ...(part.isOvertime && !line.isOvertime ? { projectName: `${line.projectName} (Overtime)` } : {}) }
        : {}),
    }))
    partsFrom.set(line.id.toLowerCase(), rows)
    for (const row of rows) {
      const key = row.id.toLowerCase()
      const own = key === line.id.toLowerCase()
      const held = partById.get(key)
      if (held && (held.own || !own)) continue
      partById.set(key, { row, own })
    }
  }
  const byId = new Map(existing.lines.map((line) => [line.id.toLowerCase(), line]))
  const flagged = (row: TimesheetSnapshotLabourLine): TimesheetSnapshotLabourLine => ({ ...row, isPayeDay: row.isPayeDay === true, isLeave: row.isLeave === true })
  const lines = existing.lines.flatMap((line): TimesheetSnapshotLabourLine[] => {
    if (line.reviewPartOf) {
      const source = byId.get(line.reviewPartOf.toLowerCase())
      const sourceReview = source ? reviewFor(source) : null
      if (!source || !sourceReview || sourceReview === 'unchanged') return [line]
      const key = payrollLineReviewKey(sourceReview)
      if (sourceReview.decision === 'declined') return [{ ...line, amount: 0, days: 0, decision: 'declined', appliedReviewKey: key }]
      const recomputed = (partsFrom.get(source.id.toLowerCase()) ?? []).find((row) => row.id.toLowerCase() === line.id.toLowerCase())
      if (recomputed) {
        return [
          {
            ...line,
            paidHours: recomputed.paidHours,
            days: recomputed.days,
            amount: recomputed.amount,
            isOvertime: recomputed.isOvertime,
            otMultiplier: recomputed.otMultiplier,
            decision: 'edited',
            appliedReviewKey: recomputed.appliedReviewKey,
          },
        ]
      }
      if (sourceReview.decision === 'edited' && sourceReview.revisedStandardHours != null) {
        return [{ ...line, amount: 0, paidHours: 0, days: 0, decision: 'edited', appliedReviewKey: key }]
      }
      return [line]
    }
    const review = reviewFor(line)
    if (review === 'unchanged') return [line]
    const decision = review?.decision ?? line.decision
    if (decision === 'declined') return [{ ...line, amount: 0, days: 0, decision: 'declined', appliedReviewKey: payrollLineReviewKey(review) }]
    const added = (partsFrom.get(line.id.toLowerCase()) ?? []).filter((row) => !existingIds.has(row.id.toLowerCase()))
    const part = partById.get(line.id.toLowerCase())
    if (part) return [{ ...part.row, bookingFingerprint: line.bookingFingerprint, bookingHadOvertimeLine: line.bookingHadOvertimeLine }, ...added]
    if (decision === 'edited' && review && typeof review.revisedAmount === 'number') {
      const revised = review.revisedAmount
      const days = line.amount > 0.0001 ? line.days * (revised / line.amount) : line.days
      return [{ ...line, days, amount: revised, decision: 'edited', appliedReviewKey: payrollLineReviewKey(review) }]
    }
    return [{ ...line, decision: agreedDecision(decision) }, ...added]
  })
  return {
    approvedAtMs: toMs(sheet.managerSignedAt) ?? toMs(sheet.operativeSignedAt) ?? existing.approvedAtMs,
    approvedByUserId: text(sheet.managerSignedByUserId) || input.approver?.userId || existing.approvedByUserId,
    approvedByName: text(sheet.managerSignedByName) || text(sheet.operativeSignedByName) || input.approver?.name || existing.approvedByName,
    selfSigned: input.selfSigned,
    lines: lines.map(flagged),
    priceWork: signedMoneyRows(existing.priceWork, money.priceWork, input.refreshSignedMoney === true, input.selfSigned && !exported),
    expenses: signedMoneyRows(existing.expenses, money.expenses, input.refreshSignedMoney === true, input.selfSigned && !exported),
  }
}

/**
 * The stored `weeklyReportOverride` map of a signed copy, exactly as web writes it (`weeklyReportOverrideToFirestore`):
 * dates as epoch ms at the paths in `timestampFields` (the app writes each as its SDK Timestamp).
 */
export function timesheetSignedCopyStoredFields(copy: TimesheetSignedCopy): { override: Record<string, unknown>; timestampFields: string[] } {
  const timestampFields = ['approvedAt']
  const money = (field: 'priceWork' | 'expenses') =>
    copy[field].map((line, index) => {
      timestampFields.push(`${field}.${index}.date`)
      return {
        id: line.id,
        title: line.title,
        details: line.details,
        jobNumber: line.jobNumber,
        date: line.dateMs,
        amount: line.amount,
        decision: line.decision,
        ...(line.lateExtra === true ? { lateExtra: true } : {}),
        ...(line.entryFingerprint ? { entryFingerprint: line.entryFingerprint } : {}),
      }
    })
  const lines = copy.lines.map((line, index) => {
    timestampFields.push(`lines.${index}.date`)
    return {
      id: line.id,
      date: line.dateMs,
      jobNumber: line.jobNumber,
      projectName: line.projectName,
      locationKind: line.locationKind,
      details: line.details,
      paidHours: line.paidHours,
      days: line.days,
      amount: line.amount,
      ...(line.payBasis === 'hourly' || line.payBasis === 'day' ? { payBasis: line.payBasis } : {}),
      isPayeDay: line.isPayeDay === true,
      isLeave: line.isLeave === true,
      isOvertime: line.isOvertime,
      ...(line.isOvertime && line.otMultiplier != null ? { otMultiplier: line.otMultiplier } : {}),
      ...(line.isOvertime && line.otBaseDayRate != null ? { otBaseDayRate: line.otBaseDayRate } : {}),
      ...(line.isOvertime && line.otDayRateHours != null ? { otDayRateHours: line.otDayRateHours } : {}),
      decision: line.decision,
      bookingId: line.bookingId || '',
      ...(line.bookingFingerprint ? { bookingFingerprint: line.bookingFingerprint } : {}),
      ...(line.bookingHadOvertimeLine != null ? { bookingHadOvertimeLine: line.bookingHadOvertimeLine } : {}),
      ...(line.appliedReviewKey != null ? { appliedReviewKey: line.appliedReviewKey } : {}),
      ...(line.reviewPartOf ? { reviewPartOf: line.reviewPartOf } : {}),
    }
  })
  return {
    override: {
      approvedAt: copy.approvedAtMs,
      approvedByUserId: copy.approvedByUserId,
      approvedByName: copy.approvedByName,
      selfSigned: copy.selfSigned,
      lines,
      priceWork: money('priceWork'),
      expenses: money('expenses'),
    },
    timestampFields,
  }
}

/**
 * Rulebook 1.136.0 §8 (P232 c): the signed snapshot (`weeklyReportOverride`) of a fully approved sheet. **Null means the
 * sheet is not fully approved, and the save clears the stored copy** (write `weeklyReportOverride: null`; never leave the
 * old one). `unchanged` means the stored copy stays as it is. `timesheetSnapshotStep` says which options and whether any
 * lines are needed. The first approval snapshots the live labour lines with
 * the line reviews applied (`payrollLineReview`, Edit hours parts `payrollLineReviewSnapshotParts`) and the decided
 * price work, expenses and approved late extras. Later saves keep the signed lines and re-apply reviews against the
 * sheet AS SIGNED (1.46.0); the signed money rows stay unless the line manager is signing (1.76.0). A sheet re-signed
 * after a booking change is built afresh (1.47.0); a snapshot frozen with no labour lines is repaired
 * (`timesheetSnapshotNeedsRebuild`, 1.43.0); an exported sheet with late extras is frozen (1.54.0).
 */
export function timesheetSignedSnapshot(input: TimesheetSignedSnapshotInput): TimesheetSignedSnapshot | null {
  const sheet: Record<string, unknown> = input.reviews ? { ...input.sheet, payrollLineReviews: input.reviews } : input.sheet
  if (!isTimesheetFullySigned(statusFieldsOf(sheet), timesheetRequiresManagerCounterSign(!input.selfSigned))) return null
  const exported = input.exportedAtStored === true || Boolean(sheet.exportedAt)
  const existing = copyFrom(sheet.weeklyReportOverride)
  const done = (copy: TimesheetSignedCopy, unchanged = false): TimesheetSignedSnapshot => ({ ...timesheetSignedCopyStoredFields(copy), signedCopy: copy, unchanged })
  if (existing && exported && rowsOf(sheet.lateExtras).length > 0) return done(existing, true)
  if (existing && input.rebuildSnapshot === true && !sheet.exportedAt) return done(makeCopy(input, sheet, input.lines, exported))
  if (existing) {
    if (existing.lines.length === 0 && !sheet.exportedAt) {
      const live = input.lines.map((line) => ({
        isPayeDay: line.isPayeDay,
        bookingCreatedAt: line.bookingCreatedAtMs != null ? new Date(line.bookingCreatedAtMs) : null,
        bookingUpdatedAt: line.bookingUpdatedAtMs != null ? new Date(line.bookingUpdatedAtMs) : null,
        scheduleOptionPlace: line.scheduleOptionPlace === true,
      }))
      if (timesheetSnapshotNeedsRebuild(sheet as never, live)) {
        // 1.54.0: Office / WFH / Site survey / custom bookings never enter a repaired signed snapshot.
        const fresh = makeCopy(input, sheet, input.lines.filter((line) => line.scheduleOptionPlace !== true), exported)
        return done({
          ...fresh,
          approvedAtMs: existing.approvedAtMs,
          approvedByUserId: existing.approvedByUserId,
          approvedByName: existing.approvedByName,
          selfSigned: existing.selfSigned,
          // 1.76.0: the repair rebuilds the labour only — the signed price work and expense rows stay as signed.
          priceWork: signedMoneyRows(existing.priceWork, fresh.priceWork, input.refreshSignedMoney === true, input.selfSigned && !exported),
          expenses: signedMoneyRows(existing.expenses, fresh.expenses, input.refreshSignedMoney === true, input.selfSigned && !exported),
        })
      }
    }
    return done(reapplyCopy(existing, input, sheet, exported))
  }
  return done(makeCopy(input, sheet, input.lines, exported))
}
