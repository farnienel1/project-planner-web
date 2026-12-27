/**
 * Payrun Snapshot: each stored timesheet's booking changes (rulebook §7, 1.47.0 / 1.55.0; Android P84).
 *
 * `payrunSnapshotRows` shows a signed sheet as Not started / Submitted again, or "Revision due", when its bookings
 * changed since it was signed — but only when each sheet it is given carries `bookingsChange`. This module works that
 * out for the whole Snapshot, without letting one sheet stop the others:
 *   - whose sheet it is: the roster person its stored `userId` names, under every id they go by (`personIdSet`); an
 *     exact users id wins over an alias (`timesheetOwnerIdResolver`);
 *   - its pay run: `resolveTimesheetPeriod` against the live payment run (`payrunSnapshotSheetRun`);
 *   - its change: `signedTimesheetChangeForPeriod`, the rule User Timesheets reads, with no pay comparison (`payLoaded`
 *     false: the Snapshot loads no rate history to compare; a server pay-change marker still counts, 1.99.0);
 *   - what the reports read of it: `reportChangeFields`, the Weekly report's own (`weeklyReportTimesheets.ts`).
 *
 * Owner 7 Dec (crash on Snapshot): a sheet with no stored end was read as the run "start → Invalid Date", which threw
 * and replaced the whole Weekly report with an error. A sheet whose pay run cannot be read, or whose change throws,
 * keeps its stored state and its person is listed as unread, so the row can say so
 * (`PAYRUN_SNAPSHOT_SHEET_UNREAD_NOTE`).
 *
 * Moved from web app code unchanged (web `lib/weekly-report/payrunSnapshotChanges.ts`, `lib/timesheets/timesheetQueue.ts`
 * owner lookup). Plain data in and out; nothing is written.
 */

import { timesheetSelfSigned, type LeaveSelfBookUser } from './leaveRequests'
import { parseInvoicing } from './organizationSettings'
import type { PayrunSnapshotSheet } from './payrunSnapshot'
import { personIdSet, type PersonRosterRow } from './personIds'
import { normalizeDocumentId } from './scheduleSources'
import { timesheetLoadedSheet } from './timesheetLoadedSheet'
import {
  signedTimesheetChangeForPeriod,
  type SignedTimesheetChangeForPeriodInput,
  type TimesheetPayrollPerson,
} from './timesheetPayrollLines'
import { resolveTimesheetExportedAtMs, resolveTimesheetPeriod, timesheetPeriodFromInvoicing, TIMESHEET_SIGNED_AFTER_MS } from './timesheetPeriod'
import { timesheetExportedFieldSet } from './timesheetSnapshot'
import { reportChangeFields } from './weeklyReportTimesheets'

/** A sheet's change as the report rules read it (`reportChangeFields`). */
type ReportChange = ReturnType<typeof reportChangeFields>

/** Shown under a person's name when one of their sheets' booking changes could not be read. */
export const PAYRUN_SNAPSHOT_SHEET_UNREAD_NOTE =
  'One timesheet could not be checked for booking changes, so its stored sign-off is shown.'
/** Shown in place of the table when the rows themselves could not be worked out. */
export const PAYRUN_SNAPSHOT_ROWS_FAILED_MESSAGE =
  'The snapshot could not be worked out for this period. Nothing has been changed. Try another period, or reload the page.'
/** The error an app reports when a stored sheet has no readable pay run (fixed text: no personal data). */
export const PAYRUN_SNAPSHOT_NO_RUN_ERROR = 'Payrun Snapshot: a timesheet has no readable pay run'

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/

/** The day a "YYYY-MM-DD" key names, an overflowing one rolled on as every day helper reads it (2026-02-31 → 2026-03-03); '' when unreadable. */
function realDayKey(key: string): string {
  if (!DAY_KEY.test(key)) return ''
  const [year, month, day] = key.split('-').map(Number)
  const at = new Date(Date.UTC(year, month - 1, day))
  return Number.isNaN(at.getTime()) ? '' : at.toISOString().slice(0, 10)
}

function rosterIds(person: PersonRosterRow, roster: ReadonlyArray<PersonRosterRow>): string[] {
  const ids = personIdSet(person, roster)
  return ids.length > 0 ? ids : [person.id]
}

/**
 * Whose a stored timesheet is (§8, §11 person ids): the id of the candidate its `userId` names, under every id they go
 * by (`personIdSet` over `roster`), without case; null when it is none of them. An exact id wins over an alias, so two
 * users documents of one person keep their own sheets; of two candidates sharing an alias the first wins. `roster` is
 * every users document of the organisation; missing `candidates` = the roster. Returns a lookup (built once per roster).
 */
export function timesheetOwnerIdResolver(
  roster: ReadonlyArray<PersonRosterRow>,
  candidates: ReadonlyArray<PersonRosterRow> = roster
): (storedUserId: string | null | undefined) => string | null {
  const exact = new Map<string, string>()
  const alias = new Map<string, string>()
  for (const person of candidates) exact.set(normalizeDocumentId(person.id), person.id)
  for (const person of candidates) {
    for (const id of rosterIds(person, roster)) {
      const key = normalizeDocumentId(id)
      if (key && !exact.has(key) && !alias.has(key)) alias.set(key, person.id)
    }
  }
  return (storedUserId) => {
    const key = normalizeDocumentId(storedUserId ?? '')
    return key ? exact.get(key) ?? alias.get(key) ?? null : null
  }
}

/**
 * The pay run a stored sheet covers, as organisation-zone day keys: a stored start and end win; a start-only sheet whose
 * start is the live run's start is the live run; any other start-only sheet is that one day (`resolveTimesheetPeriod`
 * against `timesheetPeriodFromInvoicing` for `todayKey`). `invoicing` is the organisation's stored or parsed invoicing
 * settings (missing: `parseInvoicing` defaults). Null only when the sheet has no readable start, or an end before it.
 */
export function payrunSnapshotSheetRun(input: {
  sheet: { startDayKey: string; endDayKey?: string | null }
  invoicing?: unknown
  todayKey: string
  timeZone: string
}): { startDayKey: string; endDayKey: string } | null {
  const startKey = String(input.sheet.startDayKey ?? '').trim()
  if (!DAY_KEY.test(startKey)) return null
  const stored = input.invoicing
  const settings = parseInvoicing(stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, unknown>) : undefined)
  const live = timesheetPeriodFromInvoicing({
    paymentRunMode: settings.paymentRunMode,
    ranges: settings.paymentRunDateRanges,
    recurringRunStartDay: settings.recurringRunStartDay,
    recurringRunEndDay: settings.recurringRunEndDay,
    referenceDayKey: input.todayKey,
    timeZone: input.timeZone,
  })
  const resolved = resolveTimesheetPeriod({ storedStartDayKey: startKey, storedEndDayKey: input.sheet.endDayKey ?? null, currentPeriod: live })
  const startDayKey = realDayKey(resolved.startDayKey)
  const endDayKey = realDayKey(resolved.endDayKey)
  if (!startDayKey || !endDayKey || endDayKey < startDayKey) return null
  return { startDayKey, endDayKey }
}

/**
 * The reader behind `payrunSnapshotBookingChanges`, for an app that keeps its own memo of a sheet's change (web's
 * `periodBookingChanges`): `read` is given the owner's id, the sheet and its pay run. A sheet with no owner on the
 * roster, or with nothing stored to read, answers null and is not unread. A sheet that cannot be read is remembered in
 * `unreadPersonIds` (its stored `userId` and its owner's id, without case) instead of thrown.
 */
export function payrunSnapshotChangeReader<S extends { userId: string; startDayKey: string; endDayKey?: string | null }, R>(input: {
  roster: ReadonlyArray<PersonRosterRow>
  invoicing?: unknown
  todayKey: string
  timeZone: string
  read: (personId: string, sheet: S, run: { startDayKey: string; endDayKey: string }) => R | null
  /** Whether the sheet's stored data is there to read. Missing: always. */
  readable?: (sheet: S) => boolean
  onError?: (error: unknown, sheet: S) => void
}): { change: (sheet: S) => R | null; unreadPersonIds: Set<string> } {
  const ownerOf = timesheetOwnerIdResolver(input.roster)
  const unreadPersonIds = new Set<string>()
  const markUnread = (sheet: S, personId: string) => {
    unreadPersonIds.add(normalizeDocumentId(sheet.userId))
    unreadPersonIds.add(normalizeDocumentId(personId))
  }
  const change = (sheet: S): R | null => {
    const personId = ownerOf(sheet.userId)
    if (!personId || (input.readable && !input.readable(sheet))) return null
    const run = payrunSnapshotSheetRun({ sheet, invoicing: input.invoicing, todayKey: input.todayKey, timeZone: input.timeZone })
    if (!run) {
      markUnread(sheet, personId)
      input.onError?.(new RangeError(PAYRUN_SNAPSHOT_NO_RUN_ERROR), sheet)
      return null
    }
    try {
      return input.read(personId, sheet, run)
    } catch (error) {
      markUnread(sheet, personId)
      // A thrown null / undefined is still an error.
      input.onError?.(error ?? new Error('Snapshot booking change failed'), sheet)
      return null
    }
  }
  return { change, unreadPersonIds }
}

/**
 * A parsed sheet (`parsePayrunSnapshotSheet`) with its booking change, as `payrunSnapshotRows` reads it. Every parsed
 * field travels: `documentId` and `signedOff` (1.55.0 versions) and `revisionDraft` (1.90.0: a draft revision is with
 * the reviewer, so its cell never says it waits for the person). Anything else an app keeps on the row is left out.
 */
export function payrunSnapshotSheetWithChange(
  sheet: PayrunSnapshotSheet,
  change?: ReportChange | null
): PayrunSnapshotSheet {
  const parsed: PayrunSnapshotSheet = {
    userId: sheet.userId,
    startDayKey: sheet.startDayKey,
    endDayKey: sheet.endDayKey,
    status: sheet.status,
    documentId: sheet.documentId ?? null,
    signedOff: sheet.signedOff ?? null,
    revisionDraft: sheet.revisionDraft ?? null,
    ...(sheet.emptyDraft ? { emptyDraft: true } : {}),
  }
  return change ? { ...parsed, bookingsChange: reportChangeFields(change) } : parsed
}

/** Whether a Snapshot row (`personId`) is the person of a sheet that could not be read (any id they go by). */
export function payrunSnapshotRowHasUnreadSheet(input: {
  personId: string
  roster: ReadonlyArray<PersonRosterRow>
  /** `payrunSnapshotBookingChanges(...).unreadPersonIds`. */
  unreadPersonIds: Iterable<string>
}): boolean {
  const unread = new Set(input.unreadPersonIds)
  if (unread.size === 0) return false
  const key = normalizeDocumentId(input.personId)
  if (unread.has(key)) return true
  const person = input.roster.find((row) => normalizeDocumentId(row.id) === key)
  if (!person) return false
  return rosterIds(person, input.roster).some((id) => unread.has(normalizeDocumentId(id)))
}

/** One stored sheet: `parsePayrunSnapshotSheet` plus what its change is read from. */
export type PayrunSnapshotChangeSheet = PayrunSnapshotSheet & {
  /**
   * The timesheet document exactly as stored, `invoiceGeneratedAt` and `approvedAt` included: it is read here
   * (`timesheetLoadedSheet`), so an app resolves nothing first. Missing: no change is read.
   */
  sheet?: SignedTimesheetChangeForPeriodInput['sheet']
  /** Only for a sheet the app has already read: whether the STORED `exportedAt` is set. Missing: read from `sheet`. */
  exportedAtStored?: boolean
  /**
   * Only for a sheet the app has already read (its entries come from `parseTimesheetEntries`): the readers'
   * fingerprints. Missing: `sheet` is the stored document and its entries are read here.
   */
  entryFingerprints?: Record<string, string> | null
}

/**
 * The sheet as the change rules read it, the same answer whether an app passes the stored document or its own reading.
 * A stored document is read with the one timesheet reader (`timesheetLoadedSheet`), as every app holds a sheet. A sheet
 * the app has already read is taken as it is; its `exportedAt` still counts only when it is an export
 * (`resolveTimesheetExportedAtMs`: one stamped within a minute of `invoiceGeneratedAt` was left by Generate invoice).
 */
function sheetForChange(
  row: PayrunSnapshotChangeSheet,
  timeZone: string,
  nowMs: number
): Pick<SignedTimesheetChangeForPeriodInput, 'sheet' | 'exportedAtStored' | 'entryFingerprints'> {
  const given = row.sheet
  if (!given) return { sheet: null }
  if (row.entryFingerprints) {
    return {
      sheet: { ...given, exportedAt: resolveTimesheetExportedAtMs(given) == null ? null : given.exportedAt },
      exportedAtStored: row.exportedAtStored ?? timesheetExportedFieldSet(given.exportedAt),
      entryFingerprints: row.entryFingerprints,
    }
  }
  // Without a real "now" a missing date would read as 1970, so the sheet is listed as unread instead.
  if (!(Number.isFinite(nowMs) && nowMs > TIMESHEET_SIGNED_AFTER_MS)) throw new RangeError('Payrun Snapshot: nowMs is not a real time')
  const sheet = timesheetLoadedSheet(given, { documentId: row.documentId, timeZone, includeSignatures: false, nowMs })
  return { sheet, exportedAtStored: row.exportedAtStored ?? (sheet.exportedAtStored || Boolean(sheet.exportedAt)) }
}

export type PayrunSnapshotBookingChangesInput = Pick<
  SignedTimesheetChangeForPeriodInput,
  'bookings' | 'managerSiteBookings' | 'operatives' | 'jobs' | 'payRateHistory' | 'policyState' | 'timeZone'
> & {
  sheets: ReadonlyArray<PayrunSnapshotChangeSheet>
  /**
   * Every users document of the organisation, each with their own pay laid over (`overlayPayProfile`) while private pay
   * is on, and with `organizationSuperAdmin` (`isOrganizationSuperAdmin` for this organisation): `timesheetSelfSigned`
   * reads it, and without it a creator with no stored flag reads as waiting for a line manager.
   */
  roster: ReadonlyArray<PersonRosterRow & TimesheetPayrollPerson & LeaveSelfBookUser>
  /** The organisation's stored or parsed invoicing settings (its payment runs). */
  invoicing?: unknown
  /** Today in the organisation zone (`YYYY-MM-DD`): the live payment run. */
  todayKey: string
  /** Now, epoch ms: what a missing date on a stored sheet reads as (`timesheetLoadedSheet`). */
  nowMs: number
  /**
   * How far back the loaded labour and manager site bookings go: `'all'`, or the first organisation day they hold. A
   * pay run that starts before it, or null (not loaded), reads only late extras and the server's pay-change marker.
   */
  bookingsLoadedFrom: 'all' | string | null
}

export type PayrunSnapshotBookingChanges = {
  /** The sheets for `payrunSnapshotRows`, in the order given, each signed one with its `bookingsChange`. */
  sheets: PayrunSnapshotSheet[]
  /** Ids (lower case) of people one of whose sheets could not be read; `payrunSnapshotRowHasUnreadSheet` reads it. */
  unreadPersonIds: string[]
  /** One row per sheet that could not be read, for the app's error report. */
  unread: Array<{ documentId: string; message: string }>
}

/**
 * Every stored sheet's booking changes in one call (P84): the sheets `payrunSnapshotRows` takes, each signed one with
 * `bookingsChange`, and who could not be read. A stored sheet that cannot be read is listed in `unread`, never thrown.
 */
export function payrunSnapshotBookingChanges(input: PayrunSnapshotBookingChangesInput): PayrunSnapshotBookingChanges {
  const people = new Map(input.roster.map((person) => [person.id, person]))
  const emails = input.roster.map((row) => ({ id: row.id, email: row.email ?? null }))
  const unread: PayrunSnapshotBookingChanges['unread'] = []
  const reader = payrunSnapshotChangeReader<PayrunSnapshotChangeSheet, ReportChange>({
    roster: input.roster,
    invoicing: input.invoicing,
    todayKey: input.todayKey,
    timeZone: input.timeZone,
    readable: (sheet) => Boolean(sheet.sheet),
    onError: (error, sheet) => unread.push({ documentId: sheet.documentId ?? '', message: error instanceof Error ? error.message : String(error) }),
    read: (personId, sheet, run) => {
      const person = people.get(personId)!
      const from = input.bookingsLoadedFrom
      return signedTimesheetChangeForPeriod({
        person,
        roster: emails,
        bookings: input.bookings,
        managerSiteBookings: input.managerSiteBookings,
        operatives: input.operatives,
        jobs: input.jobs,
        payRateHistory: input.payRateHistory ?? null,
        policyState: input.policyState,
        period: run,
        timeZone: input.timeZone,
        ...sheetForChange(sheet, input.timeZone, input.nowMs),
        liveLoaded: from === 'all' || Boolean(from && from <= run.startDayKey),
        payLoaded: false,
        selfSigned: timesheetSelfSigned(person, input.roster),
      }) as ReportChange | null
    },
  })
  const sheets = input.sheets.map((row) => payrunSnapshotSheetWithChange(row, reader.change(row)))
  return { sheets, unreadPersonIds: [...reader.unreadPersonIds], unread }
}
