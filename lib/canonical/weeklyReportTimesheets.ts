/**
 * Rulebook §7 (P542): which timesheet figures go into the Weekly report, moved unchanged from web
 * `lib/weekly-report/loadTimesheetFeed.ts`. An app reads the timesheets `weeklyReportTimesheetReads` names and passes
 * them, with the bookings it holds, to `weeklyReportTimesheetInputs`; the answer is `weeklyReportFigures`'
 * `timesheetWeeks` and `timesheetSheets`. Nothing is ever written: a signed sheet with no signed copy gets one in memory
 * for the report only (`syncWriteAllowed('weeklyReport')` is false). Plain JSON in and out: day keys in the
 * organisation zone, instants ISO-8601 UTC or epoch ms in, ISO-8601 UTC out.
 */

import { addDaysInZone, dateFromDayKeyInZone, dayKeyInZone } from '../orgTime/zoneTime'
import { zoneOrLondon } from './dayKeys'
import { invoicingPeriod } from './engine'
import { timesheetSelfSigned, type LeaveSelfBookUser } from './leaveRequests'
import { parsePaymentRunDateRanges, type OrgInvoicingSettings } from './organizationSettings'
import { documentDayKey, documentInstantMs, timesheetParticipant } from './peopleDocuments'
import { normalizeDocumentId } from './scheduleSources'
import { timesheetLinesAsSigned, type SignedTimesheetSheet, type TimesheetReportChange } from './timesheetBookingChanges'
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
  parseTimesheetRevisionDocId,
  timesheetRequiresManagerCounterSign,
  type TimesheetStatusFields,
} from './timesheetPeriod'
import { timesheetLatestVersion, timesheetVersionsForPeriod } from './timesheetRevisions'
import type { WeeklyReportFeedWeek } from './weeklyReportData'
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
type PaymentRunSettings = Partial<Pick<OrgInvoicingSettings, 'paymentRunMode' | 'paymentRunDateRanges' | 'recurringRunStartDay' | 'recurringRunEndDay'>>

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
 * The pay runs that touch the range, oldest first (at most 80). The first is the run containing the range's first day,
 * so it may start before the range, and the last may end after it.
 */
export function payRunsOverlapping(input: { range: DayRange; invoicing: PaymentRunSettings; timeZone: string }): DayRange[] {
  const zone = zoneOrLondon(input.timeZone)
  const runs: DayRange[] = []
  let cursor = input.range.startDayKey
  for (let guard = 0; cursor <= input.range.endDayKey && guard < 80; guard += 1) {
    const { startDayKey, endDayKey } = invoicingPeriod({
      referenceIso: dateFromDayKeyInZone(cursor, zone).toISOString(),
      timeZone: zone,
      paymentRunMode: input.invoicing.paymentRunMode,
      ranges: parsePaymentRunDateRanges({ paymentRunDateRanges: input.invoicing.paymentRunDateRanges }),
      recurringRunStartDay: input.invoicing.recurringRunStartDay,
      recurringRunEndDay: input.invoicing.recurringRunEndDay,
    })
    if (!runs.some((run) => run.startDayKey === startDayKey)) runs.push({ startDayKey, endDayKey })
    const next = dayKeyInZone(addDaysInZone(dateFromDayKeyInZone(endDayKey, zone), 1, zone), zone)
    if (next <= cursor) break
    cursor = next
  }
  return runs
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

/**
 * A person's stored sheets by pay-run start day. Of an original and its revisions only the latest version is kept
 * (`timesheetLatestVersion`), then the newest `limit` runs. Two sheets on one start day: the one that starts earlier in
 * the day wins, else the higher document id.
 */
function sheetsByRunStart(
  stored: ReadonlyArray<WeeklyReportStoredSheet>,
  read: WeeklyReportTimesheetRead,
  zone: string,
  nowMs: number
): Map<string, TimesheetLoadedSheet> {
  const rows = stored.flatMap((sheet) => {
    if (!sheet.id.startsWith('timesheet_') || !read.userIds.includes(sheet.data.userId as string)) return []
    const startMs = documentInstantMs(sheet.data.weekStart)
    return startMs == null ? [] : [{ documentId: sheet.id, data: sheet.data, startMs }]
  })
  rows.sort((a, b) => (a.documentId < b.documentId ? -1 : a.documentId > b.documentId ? 1 : 0))
  const latest = new Set(timesheetVersionsForPeriod(rows).map((chain) => timesheetLatestVersion(chain)?.documentId))
  return new Map(
    rows
      .filter((row) => latest.has(row.documentId) || !parseTimesheetRevisionDocId(row.documentId))
      .sort((a, b) => b.startMs - a.startMs)
      .slice(0, Math.max(1, read.limit))
      .map((row) => [
        documentDayKey(row.data.weekStart, zone) ?? '',
        timesheetLoadedSheet(row.data, { documentId: row.documentId, timeZone: zone, includeSignatures: false, nowMs }),
      ])
  )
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

/**
 * The Weekly report's timesheet figures. `sheets` has one row per person and pay run (every run they have a timesheet
 * for, with or without a stored sheet): the sheet, its status, its change, the live payroll lines and the revision, for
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
  const runs = payRunsOverlapping(input)
  const usersById = new Map([...users].reverse().map((user) => [user.id, user]))
  const weeks: WeeklyReportFeedWeek[] = []
  const sheets: WeeklyReportPaySheet[] = []
  // Rulebook 1.45.0: evidence per price work / expense entry (by id), shared by every week so a merged week keeps it.
  const evidenceCounts: Record<string, number> = {}
  const emailKey = (user: WeeklyReportTimesheetUser) => String(user.email ?? '').trim().toLowerCase()

  for (const read of weeklyReportTimesheetReads(input)) {
    const user = usersById.get(read.personId)
    if (!user) continue
    const stored = sheetsByRunStart(input.storedSheets, read, zone, nowMs)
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

    for (const run of runs) {
      if (!takesPart(user, run, zone)) continue
      const sheet = stored.get(run.startDayKey) ?? null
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
      sheets.push({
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
      })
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
      weeks.push({
        userId: user.id,
        personName: weeklyReportPersonName(user, operative),
        role: weeklyReportPersonRole(user, operative),
        trade: weeklyReportPersonTrade(user, operative),
        weekStart: dateFromDayKeyInZone(run.startDayKey, zone).toISOString(),
        weekEnd: dateFromDayKeyInZone(run.endDayKey, zone).toISOString(),
        override: withCurrentLateRows(signed, fingerprints!).weeklyReportOverride!,
        evidenceCounts,
      })
    }
  }
  return { weeks: weeklyReportFeedWeeks({ weeks, users, timeZone: zone }), sheets }
}
