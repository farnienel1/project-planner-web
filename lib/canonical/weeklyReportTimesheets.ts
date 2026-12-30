/**
 * Rulebook §7 (P542): which timesheet figures go into the Weekly report, moved unchanged from web
 * `lib/weekly-report/loadTimesheetFeed.ts`. An app reads the timesheets `weeklyReportTimesheetReads` names and passes
 * them, with the bookings it holds, to `weeklyReportTimesheetInputs`; the answer is `weeklyReportFigures`'
 * `timesheetWeeks` and `timesheetSheets`. Nothing is ever written: a signed sheet with no signed copy gets one in memory
 * for the report only (`syncWriteAllowed('weeklyReport')` is false). Plain JSON in and out: day keys in the
 * organisation zone, instants ISO-8601 UTC or epoch ms in, ISO-8601 UTC out.
 */

import { dateFromDayKeyInZone } from '../orgTime/zoneTime'
import { isPlainCalendarDay, zoneOrLondon } from './dayKeys'
import { invoicingPeriod } from './engine'
import { hasActiveLineManager, timesheetSelfSigned, type LeaveSelfBookUser } from './leaveRequests'
import { parsePaymentRunDateRanges, type OrgInvoicingSettings } from './organizationSettings'
import { documentDayKey, documentInstantMs, timesheetParticipant } from './peopleDocuments'
import { normalizeDocumentId } from './scheduleSources'
import { signedTimesheetLineBookingKey, timesheetLinesAsSigned, type SignedTimesheetSheet, type TimesheetReportChange } from './timesheetBookingChanges'
import { timesheetEntryFingerprintMap } from './timesheetEntryReviews'
import { timesheetLateExtraFingerprintMap, timesheetSnapshotMoneyRowsCurrent } from './timesheetLateExtras'
import { timesheetLoadedSheet, type LoadedSignedCopy, type TimesheetLoadedSheet } from './timesheetLoadedSheet'
import { personSignatureName } from './timesheetNotices'
import {
  signedTimesheetChangeForPeriod,
  timesheetPayrollLinesOrThrow,
  timesheetSignedSnapshot,
  type TimesheetPayrollLine,
  type TimesheetPayrollLinesInput,
  type TimesheetSignedCopy,
} from './timesheetPayrollLines'
import {
  isTimesheetFullySigned,
  parsePaymentRunHistory,
  parseTimesheetRevisionDocId,
  signedRunsHoldRun,
  timesheetListBucket,
  timesheetPaymentRunsInRange,
  timesheetPeriodKey,
  timesheetRequiresManagerCounterSign,
  type TimesheetStatusFields,
} from './timesheetPeriod'
import { timesheetLatestVersion, timesheetVersionsForPeriod } from './timesheetRevisions'
import type { WeeklyReportFeedWeek } from './weeklyReportData'
import { timesheetIsEmptyDraft } from './userTimesheetQueue'
import { weeklyReportFeedKeepsSignedWeek, weeklyReportFeedWeeks } from './weeklyReportFeed'
import type { WeeklyReportPaySheet } from './weeklyReportPay'
import {
  weeklyReportPersonName,
  weeklyReportPersonRole,
  weeklyReportPersonTrade,
  weeklyReportUserAndOperative,
  type WeeklyReportOperative,
  type WeeklyReportUser,
} from './weeklyReportPeople'

/** Newest pay runs read per person (latest version of each); older sheets are not looked at. */
export const WEEKLY_REPORT_TIMESHEET_LIMIT = 80

type DayRange = { startDayKey: string; endDayKey: string }
type PaymentRunSettings = Partial<Pick<OrgInvoicingSettings, 'paymentRunMode' | 'paymentRunDateRanges' | 'recurringRunStartDay' | 'recurringRunEndDay' | 'paymentRunHistory'>>

/** A `users/{uid}` document as `parseUserDocument` gives it, with who signs their own timesheet. */
export type WeeklyReportTimesheetUser = WeeklyReportUser &
  Omit<LeaveSelfBookUser, 'id' | 'email' | 'employmentType'> & {
    /**
     * `timesheetSelfSigned` when the app has already worked it out from its own person shape; missing = worked out here
     * from the user's flags (`organizationSuperAdmin` set by the app, `isOrganizationSuperAdmin`).
     */
    timesheetSelfSigned?: boolean | null
    /** 1.191.0: the person's own company is another one, as `TimesheetPayrollLinesInput` takes it (§8); missing = it is not. */
    otherCompanyPerson?: boolean | null
  }

/**
 * The pay runs that touch the range, oldest first. The first may start before the range, and the last may end after it.
 * 1.201.0: each payment run setting lists the runs of its own time (`paymentRunHistory`). `storedRuns`, the runs of one
 * person's stored sheets, gives that person's runs (`timesheetPaymentRunsInRange`).
 */
export function payRunsOverlapping(input: {
  range: DayRange
  invoicing: PaymentRunSettings
  timeZone: string
  storedRuns?: ReadonlyArray<DayRange> | null
}): DayRange[] {
  return timesheetPaymentRunsInRange({
    range: input.range,
    current: {
      paymentRunMode: input.invoicing.paymentRunMode ?? 'date_ranges',
      ranges: parsePaymentRunDateRanges({ paymentRunDateRanges: input.invoicing.paymentRunDateRanges }),
      recurringRunStartDay: input.invoicing.recurringRunStartDay,
      recurringRunEndDay: input.invoicing.recurringRunEndDay,
    },
    historicalWindows: parsePaymentRunHistory(input.invoicing.paymentRunHistory),
    storedRuns: input.storedRuns,
    timeZone: zoneOrLondon(input.timeZone),
  })
}

/**
 * Rulebook 1.204.0 §4.5: the payment run that holds a day, the one a timesheet of that day is on: the current run for
 * today. After a change of the payment runs it begins on the first day no ended run holds. `storedRuns`: the runs of one
 * person's stored sheets, for that person's run. A day on no run (date ranges with days between them) reads as
 * `invoicingPeriod` does.
 */
export function paymentRunHoldingDay(input: {
  dayKey: string
  invoicing: PaymentRunSettings
  timeZone: string
  storedRuns?: ReadonlyArray<DayRange> | null
}): DayRange {
  const { dayKey, invoicing, storedRuns } = input
  const timeZone = zoneOrLondon(input.timeZone)
  const run = payRunsOverlapping({ range: { startDayKey: dayKey, endDayKey: dayKey }, invoicing, timeZone, storedRuns }).at(-1)
  return run ?? invoicingPeriod({
    referenceIso: dateFromDayKeyInZone(dayKey, timeZone).toISOString(),
    timeZone,
    paymentRunMode: invoicing.paymentRunMode ?? 'date_ranges',
    ranges: parsePaymentRunDateRanges({ paymentRunDateRanges: invoicing.paymentRunDateRanges }),
    recurringRunStartDay: invoicing.recurringRunStartDay,
    recurringRunEndDay: invoicing.recurringRunEndDay,
  })
}

/** Rulebook 1.11.0: self-employed on a day of the run (`timesheetParticipant`). */
function takesPart(user: WeeklyReportTimesheetUser, run: DayRange, zone: string): boolean {
  return timesheetParticipant({ ...user, name: `${user.firstName ?? ''} ${user.surname ?? ''}`.trim() } as never, run, zone)
}

export type WeeklyReportTimesheetRead = {
  /** The person the sheets count for (`users/{uid}`). */
  personId: string
  /** The ids to read `settings` timesheets under, each with `userId ==` it exactly as stored. */
  userIds: string[]
  /** How many pay runs the report looks at for them, newest first (`weeklyReportTimesheetInputs` keeps that many). */
  limit: number
}

/** Whose timesheets the report reads: everyone with a timesheet for a pay run that touches the range, in `users` order. */
export function weeklyReportTimesheetReads(input: {
  users: ReadonlyArray<WeeklyReportTimesheetUser>
  range: DayRange
  invoicing: PaymentRunSettings
  timeZone: string
}): WeeklyReportTimesheetRead[] {
  const zone = zoneOrLondon(input.timeZone)
  const runs = payRunsOverlapping(input)
  return input.users
    .filter((user) => runs.some((run) => takesPart(user, run, zone)))
    .map((user) => ({ personId: user.id, userIds: [user.id], limit: WEEKLY_REPORT_TIMESHEET_LIMIT }))
}

export type WeeklyReportStoredSheet = { id: string; data: Record<string, unknown> }

type StoredRunSheet = {
  startDayKey: string
  /** '' when the sheet is stored without its last day. */
  endDayKey: string
  sheet: TimesheetLoadedSheet
  /** `timesheetIsEmptyDraft` */
  emptyDraft: boolean
}

/** The last day a sheet is stored with; '' when it has none. */
function storedLastDay(data: Record<string, unknown>, startDayKey: string, zone: string): string {
  const key = String(data.weekEndKey ?? '').trim()
  const day = isPlainCalendarDay(key) ? key : documentDayKey(data.weekEnd, zone) ?? ''
  return day >= startDayKey ? day : ''
}

/**
 * A person's stored sheets, newest run first. Of an original and its revisions only the latest version is kept
 * (`timesheetLatestVersion`), then the newest `limit` runs.
 */
function storedRunSheets(
  stored: ReadonlyArray<WeeklyReportStoredSheet>,
  read: WeeklyReportTimesheetRead,
  zone: string,
  nowMs: number
): StoredRunSheet[] {
  const rows = stored.flatMap((sheet) => {
    if (!sheet.id.startsWith('timesheet_') || !read.userIds.includes(sheet.data.userId as string)) return []
    const startMs = documentInstantMs(sheet.data.weekStart)
    return startMs == null ? [] : [{ documentId: sheet.id, data: sheet.data, startMs }]
  })
  rows.sort((a, b) => (a.documentId < b.documentId ? -1 : a.documentId > b.documentId ? 1 : 0))
  const latest = new Set(timesheetVersionsForPeriod(rows).map((chain) => timesheetLatestVersion(chain)?.documentId))
  return rows
    .filter((row) => latest.has(row.documentId) || !parseTimesheetRevisionDocId(row.documentId))
    .sort((a, b) => b.startMs - a.startMs)
    .slice(0, Math.max(1, read.limit))
    .map((row) => {
      const startDayKey = documentDayKey(row.data.weekStart, zone) ?? ''
      return {
        startDayKey,
        endDayKey: storedLastDay(row.data, startDayKey, zone),
        emptyDraft: timesheetIsEmptyDraft(row.documentId, row.data),
        sheet: timesheetLoadedSheet(row.data, { documentId: row.documentId, timeZone: zone, includeSignatures: false, nowMs }),
      }
    })
}

/**
 * The sheet of a run: the one stored with its first and last day, else one stored without its last day (an older save wrote
 * the first day as the last, too). Two of them: the one that starts earlier in the day, else the higher document id.
 */
function sheetOfRun(stored: ReadonlyArray<StoredRunSheet>, run: DayRange): StoredRunSheet | null {
  const sameStart = stored.filter((row) => row.startDayKey === run.startDayKey)
  return sameStart.filter((row) => row.endDayKey === run.endDayKey).at(-1) ?? sameStart.filter((row) => !(row.endDayKey > row.startDayKey)).at(-1) ?? null
}

function iso(ms: number): string {
  return new Date(ms).toISOString()
}

/** A live payroll line as `weeklyReportFigures` reads it. */
export type WeeklyReportPayrollLine = Omit<TimesheetPayrollLine, 'dateMs' | 'bookingCreatedAtMs' | 'bookingUpdatedAtMs' | 'locationType'> & {
  date: string
  bookingCreatedAt?: string
  bookingUpdatedAt?: string
}

function reportLine(line: TimesheetPayrollLine): WeeklyReportPayrollLine {
  const { dateMs, bookingCreatedAtMs, bookingUpdatedAtMs, locationType: _place, ...rest } = line
  void _place
  return {
    ...rest,
    date: iso(dateMs),
    ...(bookingCreatedAtMs != null ? { bookingCreatedAt: iso(bookingCreatedAtMs) } : {}),
    ...(bookingUpdatedAtMs != null ? { bookingUpdatedAt: iso(bookingUpdatedAtMs) } : {}),
  }
}

/** The signed copy built for the report when a fully signed sheet has none stored (older iOS sheets). */
function builtCopy(copy: TimesheetSignedCopy): LoadedSignedCopy {
  const dated = ({ dateMs, ...row }: { dateMs: number }) => ({ ...row, date: iso(dateMs) })
  const { approvedAtMs, lines, priceWork, expenses, ...rest } = copy
  return {
    ...rest,
    approvedAt: iso(approvedAtMs),
    lines: lines.map(dated),
    priceWork: priceWork.map(dated),
    expenses: expenses.map(dated),
  } as LoadedSignedCopy
}

function entryFingerprints(sheet: TimesheetLoadedSheet): Record<string, string> {
  return {
    ...timesheetEntryFingerprintMap([...sheet.priceWorkEntries, ...sheet.expenseEntries]),
    ...timesheetLateExtraFingerprintMap(sheet.lateExtras ?? []),
  }
}

function sheetFields(sheet: TimesheetLoadedSheet): Record<string, unknown> {
  return {
    weeklyReportOverride: sheet.weeklyReportOverride,
    payrollLineReviews: sheet.payrollLineReviews,
    extraEntryReviews: sheet.extraEntryReviews ?? null,
    priceWorkEntries: sheet.priceWorkEntries,
    expenseEntries: sheet.expenseEntries,
    ...(sheet.lateExtras ? { lateExtras: sheet.lateExtras } : {}),
    managerSignedAt: sheet.managerSignedAt,
    // What an exported sheet and its revision pay is settled (`timesheetEntryDecision`).
    ...(sheet.exportedAt ? { exportedAt: sheet.exportedAt } : {}),
    ...(sheet.revision ? { revision: sheet.revision } : {}),
  }
}

function storedExported(sheet: TimesheetLoadedSheet): boolean {
  return sheet.exportedAtStored || Boolean(sheet.exportedAt)
}

/**
 * Rulebook 1.54.0: the sheet with its signed copy's late-extra rows reduced to those still approved at that amount
 * (`timesheetSnapshotMoneyRowsCurrent`); an exported sheet stays as signed.
 */
function withCurrentLateRows(sheet: TimesheetLoadedSheet, fingerprints: Record<string, string>): TimesheetLoadedSheet {
  const copy = sheet.weeklyReportOverride
  if (!copy) return sheet
  const fields = sheetFields(sheet)
  const options = { entryFingerprints: fingerprints, exportedAtStored: storedExported(sheet) }
  const priceWork = timesheetSnapshotMoneyRowsCurrent(fields, copy.priceWork, options)
  const expenses = timesheetSnapshotMoneyRowsCurrent(fields, copy.expenses, options)
  if (priceWork.length === copy.priceWork.length && expenses.length === copy.expenses.length) return sheet
  return { ...sheet, weeklyReportOverride: { ...copy, priceWork, expenses } }
}

function statusFields(sheet: TimesheetLoadedSheet): TimesheetStatusFields {
  const ms = (value: string | null) => (value ? new Date(value).getTime() : null)
  return {
    operativeSignedAtMs: ms(sheet.operativeSignedAt),
    operativeSignedByName: sheet.operativeSignedByName || '',
    operativeSignatureImageBase64: '',
    managerSignedAtMs: ms(sheet.managerSignedAt),
    managerSignedByName: sheet.managerSignedByName || '',
    managerSignedByUserId: sheet.managerSignedByUserId || '',
    managerSignatureImageBase64: '',
    exportedAtMs: ms(sheet.exportedAt),
  }
}

type SheetChange = TimesheetReportChange & { reopened: boolean; waitingFor: 'person' | 'lineManager' | null }

/**
 * The fields of a sheet's change the report rules read (`signedTimesheetChangeForReports`, `timesheetReportWaiting`).
 * 1.103.0: the booking-change ids and pay signals too, so a pay change alone waiting for the line manager keeps the
 * signed figures.
 */
export function reportChangeFields<T extends SheetChange>(change: T): SheetChange {
  return {
    reopened: change.reopened,
    waitingFor: change.waitingFor,
    changed: change.changed ?? null,
    exported: change.exported ?? null,
    snapshotGapOnly: change.snapshotGapOnly ?? null,
    lateExtrasWaiting: change.lateExtrasWaiting ?? null,
    bookingsChanged: change.bookingsChanged ?? null,
    changedBookingIds: change.changedBookingIds ?? null,
    addedBookingIds: change.addedBookingIds ?? null,
    removedBookingIds: change.removedBookingIds ?? null,
    snapshotGapBookingIds: change.snapshotGapBookingIds ?? null,
    payChangedBookingIds: change.payChangedBookingIds ?? null,
    payChangeMarked: change.payChangeMarked ?? null,
  }
}

export type WeeklyReportTimesheetInputsInput = {
  users: ReadonlyArray<WeeklyReportTimesheetUser>
  operatives: ReadonlyArray<WeeklyReportOperative & TimesheetPayrollLinesInput['operatives'][number]>
  /** The timesheet documents read for `weeklyReportTimesheetReads`, whole and in any order. */
  storedSheets: ReadonlyArray<WeeklyReportStoredSheet>
  /** Every labour and manager site booking the app holds (anyone's). */
  bookings: TimesheetPayrollLinesInput['bookings']
  managerSiteBookings: TimesheetPayrollLinesInput['managerSiteBookings']
  /** Projects and small works. */
  jobs: TimesheetPayrollLinesInput['jobs']
  /** Every `operativeDayRateHistory` row (`parsePayRateHistoryDocument`). */
  payRateHistory: TimesheetPayrollLinesInput['payRateHistory']
  policyState: TimesheetPayrollLinesInput['policyState']
  invoicing: PaymentRunSettings
  /** Not read: switched-off schedule places are paid and reported (rulebook 1.54.0 §4.8). */
  scheduleOptions?: unknown
  range: DayRange
  timeZone: string
  /**
   * The first organisation day from which `bookings` and `managerSiteBookings` hold every booking ('' = from the start;
   * null = not known). A sheet whose pay run starts before it is never read as having changed bookings.
   */
  bookingsCoverFromDayKey: string | null
  /** Now, epoch ms: what a missing date on a stored sheet reads as. */
  nowMs: number
}

type RunFigures = { person: string; run: DayRange; row: WeeklyReportPaySheet; week: WeeklyReportFeedWeek | null }

/** The part of a booking a line stands for, its normal hours or its overtime (decided apart), and the part it does not. */
function partsOf(line: unknown, key: string): { part: string; otherPart: string } {
  const row = line as { isOvertime?: unknown; isOvertimeLine?: unknown }
  const [normal, overtime] = [`${key}|normal`, `${key}|overtime`]
  return row.isOvertime === true || row.isOvertimeLine === true ? { part: overtime, otherPart: normal } : { part: normal, otherPart: overtime }
}
const declined = (row: unknown) => (row as { decision?: unknown }).decision === 'declined'

/**
 * What a run with a stored sheet counts: its signed copy, else its live lines. What was declined on it is not counted,
 * so another sheet that holds it still can.
 */
function countedOnRun({ run, row, week }: RunFigures, zone: string) {
  const copy = (week?.override ?? row.sheet?.weeklyReportOverride) as LoadedSignedCopy | null | undefined
  const labour = copy
    ? copy.lines.map((line) => ({ line, key: signedTimesheetLineBookingKey(line as never), dayKey: documentDayKey(line.date, zone) ?? '' }))
    : (row.payrollLines ?? []).map((line) => ({ line, key: signedTimesheetLineBookingKey(line as never), dayKey: String(line.dayKey ?? '') }))
  const [refused, counted] = [labour.filter(({ line }) => declined(line)), labour.filter(({ line }) => !declined(line))]
  const daysWithoutBooking = (rows: typeof labour) => new Set(rows.filter((line) => !line.key).map((line) => line.dayKey))
  const partsIn = (rows: typeof labour) => new Set(rows.filter((line) => line.key).map((line) => partsOf(line.line, line.key).part))
  return {
    run,
    signed: week !== null,
    bookings: new Set(counted.map((line) => line.key).filter(Boolean)),
    days: new Set(counted.map((line) => line.dayKey)),
    daysWithoutBooking: daysWithoutBooking(counted),
    parts: partsIn(counted),
    allParts: partsIn(labour),
    declinedParts: partsIn(refused),
    declinedDays: daysWithoutBooking(refused),
    entries: new Set([...(copy?.priceWork ?? []), ...(copy?.expenses ?? [])].filter((entry) => !declined(entry)).map((entry) => normalizeDocumentId(entry.id)).filter(Boolean)),
  }
}

/**
 * Rulebook 1.201.0 §7: two sheets of one person may hold the same days (a run of an earlier payment run setting beside a
 * later one). What stands on both counts on one of them: the sheet whose signed figures the report shows, else the run
 * that begins first. A booking is known by its id, a line that names no booking by its day, price work and expenses by
 * the entry's id. What one sheet declined, or overtime it has not got, counts on the other where that one approved it; on
 * a sheet that is not signed off yet it does not, as the report shows the signed sheet for that day. Runs that share no
 * day are returned as they are.
 */
function countedOnce(figures: ReadonlyArray<RunFigures>, zone: string): RunFigures[] {
  const out = [...figures]
  const order = figures
    .flatMap((entry, at) => (entry.row.sheet ? [at] : []))
    .sort((a, b) => Number(!figures[a].week) - Number(!figures[b].week) || (figures[a].run.startDayKey < figures[b].run.startDayKey ? -1 : figures[a].run.startDayKey > figures[b].run.startDayKey ? 1 : a - b))
  const sharingDays = ({ person, run }: RunFigures, among: number[]) => among
    .map((index) => out[index])
    .filter((other) => other.person === person && timesheetPeriodKey(other.run) !== timesheetPeriodKey(run) && other.run.startDayKey <= run.endDayKey && other.run.endDayKey >= run.startDayKey)
    .map((other) => countedOnRun(other, zone))
  order.forEach((at, place) => {
    const { person, run, row, week } = figures[at]
    const others = sharingDays(figures[at], order.slice(0, place))
    if (others.length === 0) return
    const own = countedOnRun(figures[at], zone)
    const labourLeft = (line: unknown, dayKey: string) => {
      const key = signedTimesheetLineBookingKey(line as never)
      const { part, otherPart } = partsOf(line, key)
      return !others.some((other) => {
        if (dayKey < other.run.startDayKey || dayKey > other.run.endDayKey) return false
        if (!key) return other.days.has(dayKey)
        // Declined there, or a part that sheet has not got (overtime approved after it was signed).
        const extra = other.declinedParts.has(part) || (other.bookings.has(key) && !other.parts.has(part) && own.allParts.has(otherPart))
        if (extra) return other.signed && !week
        return other.bookings.has(key) || other.daysWithoutBooking.has(dayKey) || (other.signed && !week && other.declinedDays.has(dayKey))
      })
    }
    const entryLeft = (entry: { id: string }) => !others.some((other) => other.entries.has(normalizeDocumentId(entry.id)))
    const left = (copy: LoadedSignedCopy): LoadedSignedCopy => ({
      ...copy,
      lines: copy.lines.filter((line) => labourLeft(line, documentDayKey(line.date, zone) ?? '')),
      priceWork: copy.priceWork.filter(entryLeft),
      expenses: copy.expenses.filter(entryLeft),
    })
    const signedCopy = row.sheet?.weeklyReportOverride as LoadedSignedCopy | null | undefined
    out[at] = {
      person,
      run,
      row: {
        ...row,
        sheet: signedCopy ? { ...row.sheet, weeklyReportOverride: left(signedCopy) } : row.sheet,
        payrollLines: (row.payrollLines ?? []).filter((line) => labourLeft(line, String(line.dayKey ?? ''))),
      },
      week: week && { ...week, override: left(week.override as LoadedSignedCopy) },
    }
  })
  // A week's declined row goes where another sheet counts it: weeks with one first day are made one afterwards, and
  // the declined row would stand for both.
  return out.map((entry) => {
    const copy = entry.week?.override as LoadedSignedCopy | undefined
    if (!copy || ![...copy.lines, ...copy.priceWork, ...copy.expenses].some(declined)) return entry
    const others = sharingDays(entry, order)
    if (others.length === 0) return entry
    const lineStays = (line: LoadedSignedCopy['lines'][number]) => {
      const key = signedTimesheetLineBookingKey(line as never)
      return !declined(line) || !others.some((other) => (key ? other.bookings.has(key) : other.days.has(documentDayKey(line.date, zone) ?? '')))
    }
    const entryStays = (row: LoadedSignedCopy['expenses'][number]) => !declined(row) || !others.some((other) => other.entries.has(normalizeDocumentId(row.id)))
    return { ...entry, week: { ...entry.week!, override: { ...copy, lines: copy.lines.filter(lineStays), priceWork: copy.priceWork.filter(entryStays), expenses: copy.expenses.filter(entryStays) } } }
  })
}

/**
 * The Weekly report's timesheet figures. `sheets` has one row per person and pay run (every run they have a timesheet
 * for, with or without a stored sheet; 1.201.0: the runs of their stored sheets are read as stored, `payRunsOverlapping`,
 * and what two sheets of the same days both hold counts once): the sheet, its status, its change, the live payroll lines and the revision, for
 * the check line. `weeks` holds the runs whose signed figures stand in the report — fully signed
 * (`isTimesheetFullySigned`) and still so for the report (`weeklyReportFeedKeepsSignedWeek`) — one week per person
 * (`weeklyReportFeedWeeks`). A run left out of `weeks` is reported from its live bookings. Throws
 * (`TimesheetPayrollLinesError`) when a person's lines cannot be worked out: the report never prints a wrong figure.
 */
export function weeklyReportTimesheetInputs(input: WeeklyReportTimesheetInputsInput): {
  weeks: WeeklyReportFeedWeek[]
  sheets: WeeklyReportPaySheet[]
} {
  const zone = zoneOrLondon(input.timeZone)
  const { users, operatives, nowMs } = input
  const settingsRuns = payRunsOverlapping(input)
  const settingsRunKeys = new Set(settingsRuns.map(timesheetPeriodKey))
  // The days of the range and of the runs that touch it.
  const days = [input.range.startDayKey, input.range.endDayKey, ...settingsRuns.flatMap((run) => [run.startDayKey, run.endDayKey])].sort()
  const usersById = new Map([...users].reverse().map((user) => [user.id, user]))
  const figures: RunFigures[] = []
  // Rulebook 1.45.0: evidence per price work / expense entry (by id), shared by every week so a merged week keeps it.
  const evidenceCounts: Record<string, number> = {}
  const emailKey = (user: WeeklyReportTimesheetUser) => String(user.email ?? '').trim().toLowerCase()
  const personOf = (user: WeeklyReportTimesheetUser) => emailKey(user) || user.id
  const people = weeklyReportTimesheetReads(input).flatMap((read) => {
    const user = usersById.get(read.personId)
    return user ? [{ user, person: personOf(user), stored: storedRunSheets(input.storedSheets, read, zone, nowMs) }] : []
  })
  const runsByPerson = new Map<string, DayRange[]>()
  const runsOf = (person: string): DayRange[] => {
    const known = runsByPerson.get(person)
    if (known) return known
    const theirs = people.filter((row) => row.person === person)
    const storedRuns = theirs
      .flatMap((row) => row.stored)
      .filter((sheet) => sheet.endDayKey && sheet.endDayKey >= days[0] && sheet.startDayKey <= days[days.length - 1])
    // Sheets of the settings' own runs change nothing.
    const all = storedRuns.every((run) => settingsRunKeys.has(timesheetPeriodKey(run))) ? settingsRuns : payRunsOverlapping({ ...input, storedRuns })
    // A run somebody only opened, whose days are all signed on other sheets, is not waited for (1.201.0).
    const lineManager = theirs.some(({ user }) => hasActiveLineManager(user as LeaveSelfBookUser, input.users as never))
    const signedRuns = theirs
      .flatMap((row) => row.stored)
      .filter((sheet) => sheet.endDayKey && ['signed', 'exported'].includes(timesheetListBucket(statusFields(sheet.sheet), lineManager)))
    const runs = all.filter((run) => {
      const sheets = theirs.flatMap(({ stored }) => sheetOfRun(stored, run) ?? [])
      return sheets.length === 0 || !sheets.every((sheet) => sheet.emptyDraft) || !signedRunsHoldRun(run, signedRuns, zone)
    })
    runsByPerson.set(person, runs)
    return runs
  }

  for (const { user, person, stored } of people) {
    const { operative } = weeklyReportUserAndOperative(users, operatives, { userId: user.id })
    const selfSigned = typeof user.timesheetSelfSigned === 'boolean' ? user.timesheetSelfSigned : timesheetSelfSigned(user as LeaveSelfBookUser)
    const linesInput: Omit<TimesheetPayrollLinesInput, 'period'> = {
      person: user as unknown as TimesheetPayrollLinesInput['person'],
      ...(user.otherCompanyPerson === true ? { otherCompanyPerson: true } : {}),
      bookings: input.bookings,
      managerSiteBookings: input.managerSiteBookings,
      operatives,
      jobs: input.jobs,
      payRateHistory: input.payRateHistory,
      policyState: input.policyState,
      timeZone: zone,
    }
    const aliasUserIds = users.filter((row) => emailKey(row) === emailKey(user)).map((row) => row.id)

    for (const run of runsOf(person)) {
      if (!takesPart(user, run, zone)) continue
      const sheet = sheetOfRun(stored, run)?.sheet ?? null
      const fingerprints = sheet ? entryFingerprints(sheet) : null
      const change = sheet
        ? (signedTimesheetChangeForPeriod({
            ...linesInput,
            roster: users as never,
            period: run,
            sheet: sheet as unknown as Record<string, unknown>,
            liveLoaded: input.bookingsCoverFromDayKey != null && input.bookingsCoverFromDayKey <= run.startDayKey,
            selfSigned,
            entryFingerprints: fingerprints,
            exportedAtStored: storedExported(sheet),
          }) as SheetChange | null)
        : null
      // 1.191.0: what somebody of another company signed stands, as on the timesheet page; anybody else's lines as they are.
      const live = timesheetPayrollLinesOrThrow({ ...linesInput, aliasUserIds, period: run }).lines
      const lines = timesheetLinesAsSigned({
        lines: live,
        sheet: sheet as unknown as SignedTimesheetSheet | null,
        change,
      })
      const row = {
        personId: user.id,
        ...run,
        sheet: sheet ? sheetFields(withCurrentLateRows(sheet, fingerprints!)) : null,
        status: sheet ? statusFields(sheet) : null,
        change: change ? reportChangeFields(change) : null,
        // 1.192.0: a line priced as signed says so, and the report's own pay reads it (`weeklyReportPayRows`).
        payrollLines: lines.map((line, at) => ({ ...reportLine(line), ...(line === live[at] ? {} : { pricedAsSigned: true }) })) as unknown as WeeklyReportPaySheet['payrollLines'],
        entryFingerprints: fingerprints,
        // Rulebook 1.55.0: the check line reads "· REV N", "Revision due" or "REV N waiting for signature".
        revision: sheet?.revision ?? 0,
      }
      const figure: RunFigures = { person, run, row, week: null }
      figures.push(figure)
      if (!sheet || !isTimesheetFullySigned(statusFields(sheet), timesheetRequiresManagerCounterSign(!selfSigned))) continue
      if (!weeklyReportFeedKeepsSignedWeek({ revision: sheet.revision ?? 0, exported: Boolean(sheet.exportedAt), change })) continue
      let signed = sheet
      if (!signed.weeklyReportOverride) {
        const snapshot = timesheetSignedSnapshot({
          sheet: sheet as unknown as Record<string, unknown>,
          lines,
          approver: null,
          person: { id: user.id, name: personSignatureName(user) || user.id },
          approvedAtMs: nowMs,
          selfSigned,
          policyState: input.policyState,
          timeZone: zone,
          exportedAtStored: storedExported(sheet),
        })
        if (!snapshot || snapshot.unchanged) continue
        signed = { ...sheet, weeklyReportOverride: builtCopy(snapshot.signedCopy) }
      }
      for (const entry of [...signed.priceWorkEntries, ...signed.expenseEntries]) {
        const count = entry.evidence?.length ?? 0
        if (count > 0) evidenceCounts[normalizeDocumentId(entry.id)] = count
      }
      figure.week = {
        userId: user.id,
        personName: weeklyReportPersonName(user, operative),
        role: weeklyReportPersonRole(user, operative),
        trade: weeklyReportPersonTrade(user, operative),
        weekStart: dateFromDayKeyInZone(run.startDayKey, zone).toISOString(),
        weekEnd: dateFromDayKeyInZone(run.endDayKey, zone).toISOString(),
        override: withCurrentLateRows(signed, fingerprints!).weeklyReportOverride!,
        evidenceCounts,
      }
    }
  }
  const counted = countedOnce(figures, zone)
  const weeks = counted.flatMap((entry) => (entry.week ? [entry.week] : []))
  return { weeks: weeklyReportFeedWeeks({ weeks, users, timeZone: zone }), sheets: counted.map((entry) => entry.row) }
}
