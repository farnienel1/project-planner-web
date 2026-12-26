/**
 * Rulebook 1.139.0 (§8, Android launch P234): what a timesheet save writes, for every app.
 *
 * Moved from web `lib/timesheets/timesheetStorage.ts` unchanged: `timesheetDocumentWriteFields` was
 * `draftToFirestoreMap`, `timesheetSavePlan` the body of `saveTimesheetDraft`, and the late-extra helpers keep their
 * names. An app reads the stored sheet, asks for the plan, and does the write with its own SDK (web keeps the reads, the
 * transaction and the Timestamps).
 *
 * Plain JSON in and out. Instants go in as a Date, epoch ms, ISO text or `{ seconds, nanoseconds }` and come out as epoch
 * ms, each named in `timestampFields`: the app writes those as its SDK Timestamp, never as a number. Nothing here reads
 * a clock: `nowMs` is given.
 */
import { changedFirestoreFields, sameFirestoreValue } from './changedFields'
import { dateFromDayKeyInZone } from '../orgTime/zoneTime'
import { normalizeDocumentId } from './scheduleSources'
import { recordDatesOffCalendar, STORED_DATE_UNREAD_MESSAGE } from './figureDates'
import { doneInstantMs, isJsonTimestamp, isSdkInstant } from './storedInstants'
import { TIMESHEET_REVIEWER_BOOKING_EDITS_FIELD, signedTimesheetBookingRecordsDiffer, type SignedTimesheetBooking } from './timesheetBookingChanges'
import { timesheetOwnerTouchedEntries } from './priceWorkJobNumber'
import { timesheetEntryEvidenceWriteFields, timesheetOwnerEntriesError } from './timesheetEntryEvidence'
import {
  TIMESHEET_ENTRY_REVIEWS_FIELD,
  parseTimesheetEntryDecision,
  timesheetChangedFields,
  timesheetEntryDeclinedWaiting,
  timesheetEntryEffectiveAmount,
  timesheetEntryReviewWriteFields,
  timesheetEntryReviewsAfterWrite,
  timesheetOwnerWriteFields,
  type TimesheetEntryDecision,
  type TimesheetEntryReview,
  type TimesheetEntryReviewInput,
} from './timesheetEntryReviews'
import { TIMESHEET_LATE_EXTRAS_FIELD, parseTimesheetLateExtras } from './timesheetLateExtras'
import {
  TIMESHEET_LINE_MANAGER_SIGNATURE_FIELDS,
  TIMESHEET_PERSON_SIGNATURE_FIELDS,
  timesheetKeepDeclinedEntries,
  timesheetLineManagerSigned,
  timesheetOwnerEntriesChanged,
  timesheetOwnerEntriesNext,
  timesheetSelfApproved,
  timesheetSignaturesFrozen,
} from './timesheetOwnerSign'
import { lateExtraRowKey, timesheetDecisionKey, timesheetEmptyFields, timesheetEntryRowsApplied, timesheetEntryRowsForSave, timesheetNotSavedAfter, timesheetRowsSaved, type TimesheetNotSaved } from './timesheetEntryRows'
import { timesheetSignedCopyStoredFields, type TimesheetSignedCopy } from './timesheetPayrollLines'
import { parseTimesheetStatusFields, timesheetPeriodWriteFields, timesheetTimestampMs } from './timesheetPeriod'
import { timesheetReviewerReviewRecord } from './timesheetReviewerUndo'
import {
  TIMESHEET_EXPORTED_EXTRAS_MESSAGE,
  TIMESHEET_REVISION_EXTRAS_MESSAGE,
  TIMESHEET_SIGNED_OFF_EXTRAS_MESSAGE,
  timesheetSheetIsRevision,
} from './timesheetSnapshot'
import { parseTimesheetEntries, timesheetEvidenceOwnerIds } from './workDocumentReaders'

type Row = Record<string, unknown>

/**
 * A timesheet as an app holds it while editing: web's `TimesheetDraft` field names. An entry may instead carry the
 * reader's `dateMs` / `startMs` / `endMs` (`parseTimesheetEntries`, `parseTimesheetLateExtras`), the signatures the
 * `…Ms` names of `parseTimesheetStatusFields`, and `weeklyReportOverride` the copy `timesheetSignedSnapshot` works with.
 */
export type TimesheetSheetInput = Row

// MARK: - Instants

/** An instant inside a plan while it is compared. Flattened to epoch ms, and its path named, before anything is returned. */
class Instant {
  readonly seconds: number
  readonly nanoseconds: number
  constructor(readonly ms: number) {
    this.seconds = Math.floor(ms / 1000)
    this.nanoseconds = (ms - this.seconds * 1000) * 1e6
  }
  toMillis(): number {
    return this.ms
  }
  isEqual(other: unknown): boolean {
    const row = other as { seconds?: unknown; nanoseconds?: unknown } | null
    return Boolean(row) && row!.seconds === this.seconds && row!.nanoseconds === this.nanoseconds
  }
}

/** `timesheetTimestampMs`, and to the millisecond for a Timestamp that came as JSON (that function reads whole seconds). */
function instantMs(value: unknown): number | null {
  if (!isJsonTimestamp(value)) return timesheetTimestampMs(value)
  const row = value as Record<string, number>
  return doneInstantMs((row.seconds ?? row._seconds) * 1000 + Math.floor((row.nanoseconds ?? row._nanoseconds) / 1_000_000))
}

function instant(...values: unknown[]): Instant | null {
  for (const value of values) {
    const ms = value instanceof Date ? value.getTime() : instantMs(value)
    if (ms != null && Number.isFinite(ms)) return new Instant(ms)
  }
  return null
}

function isRow(value: unknown): value is Row {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function rowsOf(value: unknown): Row[] {
  return Array.isArray(value) ? (value as Row[]) : []
}

/** No undefined keys, an undefined list item as null: what a Firestore write accepts. Instants are kept as they are. */
function clean(value: unknown): unknown {
  if (value === undefined || value === null || typeof value !== 'object' || isSdkInstant(value)) return value
  if (Array.isArray(value)) return value.map((entry) => (entry === undefined ? null : clean(entry)))
  const out: Row = {}
  for (const [key, entry] of Object.entries(value as Row)) if (entry !== undefined) out[key] = clean(entry)
  return out
}

/**
 * Epoch ms for every `Instant`, with its path in `paths` (the written key, then the way into its value). With `json`, a
 * kept row's own `{ seconds, nanoseconds }` is named too and left as it is: the app writes it as its Timestamp.
 */
function flatten(value: unknown, path: string, paths: string[], json: boolean): unknown {
  if (value instanceof Instant) {
    paths.push(path)
    return value.ms
  }
  if (json && isJsonTimestamp(value)) {
    paths.push(path)
    return value
  }
  if (Array.isArray(value)) return value.map((entry, index) => flatten(entry, `${path}.${index}`, paths, json))
  if (isRow(value) && !isSdkInstant(value)) {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, flatten(entry, path ? `${path}.${key}` : key, paths, json)]))
  }
  return value
}

/** A stored copy given as JSON: a value that is the same instant as the one being written becomes that instant. */
function alignInstants(next: unknown, stored: unknown): unknown {
  if (next instanceof Instant) return instantMs(stored) === next.ms ? next : stored
  if (Array.isArray(next) && Array.isArray(stored)) return stored.map((entry, index) => alignInstants(next[index], entry))
  if (isRow(next) && isRow(stored) && !isSdkInstant(next) && !isSdkInstant(stored)) {
    return Object.fromEntries(Object.entries(stored).map(([key, entry]) => [key, alignInstants(next[key], entry)]))
  }
  return stored
}

const DATE_FIELDS = ['date', 'startDate', 'endDate']
const SHEET_TIME_FIELDS = [
  'operativeSignedAt', 'operativeSignedBookingsAt', 'operativeSignedBookingsSignedAt', 'managerSignedAt', 'approvedAt', 'exportedAt', 'weekStart', 'weekEnd',
]

/** Epoch ms at `keys` as the `{ seconds, nanoseconds }` it stands for; everything else as given. */
function timesAsStored(row: Row, keys: ReadonlyArray<string>): Row {
  const out = { ...row }
  for (const key of keys) {
    const ms = typeof out[key] === 'number' ? timesheetTimestampMs(out[key]) : null
    if (ms != null) out[key] = { seconds: Math.floor(ms / 1000), nanoseconds: (((ms % 1000) + 1000) % 1000) * 1_000_000 }
  }
  return out
}

const datedRows = (value: unknown): unknown => (Array.isArray(value) ? value.map((row) => (isRow(row) ? timesAsStored(row, DATE_FIELDS) : row)) : value)

/** A stored sheet given as JSON whose times may be epoch ms: the same sheet with each as `{ seconds, nanoseconds }`. */
function storedWithTimes(stored: Row): Row {
  const out = timesAsStored(stored, SHEET_TIME_FIELDS)
  for (const key of ['priceWorkEntries', 'expenseEntries', TIMESHEET_LATE_EXTRAS_FIELD]) if (key in out) out[key] = datedRows(out[key])
  if (isRow(out.weeklyReportOverride)) {
    const copy = timesAsStored(out.weeklyReportOverride, ['approvedAt'])
    for (const key of ['lines', 'priceWork', 'expenses']) if (key in copy) copy[key] = datedRows(copy[key])
    out.weeklyReportOverride = copy
  }
  return out
}

/**
 * A date the sheet lost is never written as null over a stored one: an entry whose `date` / `startDate` is missing or not
 * a date (or whose `endDate` is given but not a date) keeps the one stored for its id, else the one loaded. A price work
 * entry with `endDate` null has no end date, as before.
 */
function withKeptDates(sheet: TimesheetSheetInput, stored: Row | null | undefined, loaded: TimesheetSheetInput | null | undefined): TimesheetSheetInput {
  const lists = ['priceWorkEntries', 'expenseEntries', TIMESHEET_LATE_EXTRAS_FIELD]
  const out = { ...sheet }
  for (const list of lists) {
    if (!Array.isArray(sheet[list])) continue
    out[list] = rowsOf(sheet[list]).map((entry) => {
      if (!isRow(entry)) return entry
      const priceWork = list === 'priceWorkEntries' || entry.kind === 'priceWork'
      const lost = (priceWork ? ['startDate', 'endDate'] : ['date']).filter((key) => {
        const msKey = key.replace('Date', 'Ms').replace(/^date$/, 'dateMs')
        return !instant(entry[key], entry[msKey]) && (key !== 'endDate' || entry.endDate != null)
      })
      if (lost.length === 0) return entry
      const id = normalizeDocumentId(entry.id)
      const kept = { ...entry }
      for (const key of lost) {
        const msKey = key.replace('Date', 'Ms').replace(/^date$/, 'dateMs')
        const before = [stored, loaded]
          .map((source) => (id ? rowsOf(source?.[list]).find((row) => isRow(row) && row.kind === entry.kind && normalizeDocumentId(row.id) === id) : undefined))
          .map((row) => (row ? instant(row[key], row[msKey]) : null))
          .find((at) => at != null)
        if (before) kept[key] = new Date(before.ms)
      }
      return kept
    })
  }
  return out
}

/**
 * An entry stored without a date keeps none (owner 26 Dec, point 18). Every app shows such a row with the moment it was
 * read as its date; written back, that is a change to the entry, so a new amount the line manager had approved on it waited
 * for approval again. The date goes when the stored row (`held`, as the reader gives it) has none and nobody chose one: a
 * reviewer never does, and the owner's is still the one this page loaded.
 */
function withoutFilledDates(sheet: TimesheetSheetInput, held: Row, loaded: TimesheetSheetInput | null, reviewer: boolean): TimesheetSheetInput {
  const out = { ...sheet }
  for (const list of ['priceWorkEntries', 'expenseEntries', TIMESHEET_LATE_EXTRAS_FIELD]) {
    if (!Array.isArray(sheet[list])) continue
    const [stored, before] = [rowsById(rowsOf(held[list])), rowsById(rowsOf(loaded?.[list]))]
    out[list] = rowsOf(sheet[list]).map((entry) => {
      if (!isRow(entry)) return entry
      const id = normalizeDocumentId(entry.id)
      const now = stored.get(id)
      const late = list === TIMESHEET_LATE_EXTRAS_FIELD
      if (!now || (late && now.kind !== entry.kind)) return entry
      const [key, msKey] = list === 'priceWorkEntries' || (late && entry.kind === 'priceWork') ? ['startDate', 'startMs'] : ['date', 'dateMs']
      const [shown, was] = [entry, before.get(id)].map((row) => (row ? instant(row[key], row[msKey]) : null))
      if (instant(now[key], now[msKey]) || !shown || !(reviewer || was?.ms === shown.ms)) return entry
      return { ...entry, [key]: null, [msKey]: null }
    })
  }
  return out
}

// MARK: - Late extras the reader skipped

/**
 * The stored `lateExtras` rows the reader did not return (16 Nov scan), kept exactly as stored so the next save writes
 * them back. A row counts as read only when it passes the reader's own tests (`parseTimesheetLateExtras`): a kind and
 * an id, and — per id, without case, in stored order — the first row whose kind's entries hold a row of that id with a
 * title (`parseTimesheetEntries` keeps titled rows only), which is the row returned. Every other row (a blank title,
 * no id, no kind, a later copy of an id) is kept. `read` (the entries the reader returned) is a safety net: a row whose
 * id was not returned is never counted as read.
 */
export function unreadLateExtraRows(data: Record<string, unknown>, read: ReadonlyArray<{ id: string }>): Record<string, unknown>[] {
  const { rows, readIndexes } = lateExtraReadIndexes(data, read)
  return rows.flatMap((row, index) => (row && !readIndexes.has(index) ? [row] : []))
}

/**
 * Review of #347: the stored order of `lateExtras` — each stored row in place, as a read row (its id without case) or a
 * kept row (`lateExtraRowKey`). Not-a-record entries are left out (they were never kept).
 */
export function lateExtrasStoredLayout(
  data: Record<string, unknown>,
  read: ReadonlyArray<{ id: string }>
): Array<{ read: string } | { unread: string }> {
  const { rows, readIndexes } = lateExtraReadIndexes(data, read)
  return rows.flatMap((row, index) => {
    if (!row) return []
    return [readIndexes.has(index) ? { read: normalizeDocumentId(row.id) } : { unread: lateExtraRowKey(row) }]
  })
}

/**
 * Review of #347: the `lateExtras` list a save writes — read rows and kept rows each in their own stored slot
 * (`layout`), a row the person deleted left out, and new rows appended after. Without a layout: shown rows, then kept.
 */
export function lateExtrasForWrite(
  shown: ReadonlyArray<Record<string, unknown>>,
  unread: ReadonlyArray<Record<string, unknown>>,
  layout: ReadonlyArray<{ read: string } | { unread: string }> | null | undefined
): Record<string, unknown>[] {
  if (!layout || layout.length === 0) return [...shown, ...unread]
  const shownLeft = [...shown]
  const unreadLeft = [...unread]
  const out: Record<string, unknown>[] = []
  for (const slot of layout) {
    if ('read' in slot) {
      const at = shownLeft.findIndex((row) => normalizeDocumentId(row.id) === slot.read)
      if (at >= 0) out.push(...shownLeft.splice(at, 1))
    } else {
      const at = unreadLeft.findIndex((row) => lateExtraRowKey(row) === slot.unread)
      if (at >= 0) out.push(...unreadLeft.splice(at, 1))
    }
  }
  return [...out, ...shownLeft, ...unreadLeft]
}

function lateExtraReadIndexes(
  data: Record<string, unknown>,
  read: ReadonlyArray<{ id: string }>
): { rows: Array<Record<string, unknown> | null>; readIndexes: Set<number> } {
  const stored = data[TIMESHEET_LATE_EXTRAS_FIELD]
  if (!Array.isArray(stored)) return { rows: [], readIndexes: new Set() }
  const returned = new Set(read.map((entry) => normalizeDocumentId(entry.id)))
  const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
  const kindOf = (row: Record<string, unknown>) => (row.kind === 'priceWork' || row.kind === 'expense' ? row.kind : null)
  const rows = stored.map((raw) => (raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : null))
  const readIndexes = new Set<number>()
  const seen = new Set<string>()
  rows.forEach((row) => {
    if (!row) return
    const kind = kindOf(row)
    const id = str(row.id)
    if (!kind || !id) return
    const key = normalizeDocumentId(id)
    if (seen.has(key) || !returned.has(key)) return
    const index = rows.findIndex(
      (other) => other != null && kindOf(other) === kind && str(other.id) !== '' && normalizeDocumentId(other.id) === key && str(other.title) !== ''
    )
    if (index < 0) return
    readIndexes.add(index)
    seen.add(key)
  })
  return { rows, readIndexes }
}

/**
 * 16 Nov scan (review of #347): the kept rows after the person's late-extras change from `before` to `next` — a kept row
 * that shares an id (without case) with a late extra the person deleted in that change goes with it, so a hidden copy
 * never comes back as a visible late extra.
 */
export function lateExtrasUnreadAfter(
  unread: ReadonlyArray<Record<string, unknown>> | null | undefined,
  before: ReadonlyArray<{ id: string }> | null | undefined,
  next: ReadonlyArray<{ id: string }>
): Record<string, unknown>[] {
  const kept = new Set(next.map((entry) => normalizeDocumentId(entry.id)))
  const deleted = new Set((before ?? []).map((entry) => normalizeDocumentId(entry.id)).filter((key) => key && !kept.has(key)))
  // Second review of #347: only a kept row the reader could later show goes (kind exactly priceWork / expense, a string
  // id, a non-blank title); a row it can never show (blank title, no or padded kind, no string id) is kept as stored.
  const couldShow = (row: Record<string, unknown>) =>
    (row.kind === 'priceWork' || row.kind === 'expense') &&
    typeof row.id === 'string' &&
    row.id.trim() !== '' &&
    typeof row.title === 'string' &&
    row.title.trim() !== ''
  return (unread ?? []).filter((row) => !(couldShow(row) && deleted.has(normalizeDocumentId(row.id))))
}

// MARK: - The stored map

const PAYROLL_LINE_EDIT_NUMBER_FIELDS = [
  'revisedStandardHours',
  'revisedOvertimeHours',
  'revisedOvertimeClockHours',
  'revisedOvertimeMultiplier',
  'revisedStandardAmount',
  'revisedOvertimeAmount',
] as const

/** Rulebook 1.46.0: the Edit hours fields of a review, only those stored (an older review gets none). */
export function payrollLineEditFieldsOf(row: unknown): Record<string, unknown> {
  const source = (row ?? {}) as Row
  const out: Row = {}
  for (const key of PAYROLL_LINE_EDIT_NUMBER_FIELDS) {
    const value = source[key]
    if (typeof value === 'number' && Number.isFinite(value)) out[key] = value
    else if (value === null && key === 'revisedOvertimeMultiplier' && typeof source.revisedStandardHours === 'number') out[key] = null
  }
  if (typeof source.reviewedBookingFingerprint === 'string') out.reviewedBookingFingerprint = source.reviewedBookingFingerprint
  return out
}

/** Rulebook 1.45.0 §8: written only when the entry has evidence, so an older entry's stored shape is unchanged. */
function evidenceFields(entry: Row): Row {
  return Array.isArray(entry.evidence) && entry.evidence.length > 0 ? { evidence: timesheetEntryEvidenceWriteFields(entry.evidence) } : {}
}

function lateExtraFields(entry: Row): Row {
  const common = { id: entry.id, title: entry.title, details: entry.details, jobNumber: entry.jobNumber }
  if (entry.kind === 'priceWork') {
    return {
      kind: 'priceWork',
      ...common,
      agreedManagerName: entry.agreedManagerName,
      startDate: instant(entry.startDate, entry.startMs),
      endDate: instant(entry.endDate, entry.endMs),
      amount: entry.amount,
      ...evidenceFields(entry),
    }
  }
  return { kind: 'expense', ...common, date: instant(entry.date, entry.dateMs), amount: entry.amount, ...evidenceFields(entry) }
}

/** The signed copy through `timesheetSignedCopyStoredFields`, its times as `Instant`s (that function only places them). */
function signedCopyFields(copy: Row): Row {
  const money = (rows: unknown) => rowsOf(rows).map((row) => ({ ...row, dateMs: instant(row.date, row.dateMs) }))
  return timesheetSignedCopyStoredFields({
    ...copy,
    approvedAtMs: instant(copy.approvedAt, copy.approvedAtMs),
    lines: money(copy.lines),
    priceWork: money(copy.priceWork),
    expenses: money(copy.expenses),
  } as unknown as TimesheetSignedCopy).override
}

/**
 * Rulebook 1.54.0: `lateExtras`, only when the sheet has the list. Rows the reader skipped go back exactly as stored, each
 * row in its own stored slot, so an unrelated save never drops or reorders one. `asWritten`: the rows are already in the
 * shape they are stored in.
 */
function sheetLateExtras(sheet: TimesheetSheetInput, asWritten = false): Row {
  const unread = rowsOf(sheet.lateExtrasUnread)
  if (!Array.isArray(sheet.lateExtras) && unread.length === 0) return {}
  const layout = sheet.lateExtrasLayout as Array<{ read: string } | { unread: string }> | null | undefined
  return { [TIMESHEET_LATE_EXTRAS_FIELD]: lateExtrasForWrite(asWritten ? rowsOf(sheet.lateExtras) : rowsOf(sheet.lateExtras).map(lateExtraFields), unread, layout) }
}

function sheetFields(sheet: TimesheetSheetInput): Row {
  const operativeSignedAt = instant(sheet.operativeSignedAt, sheet.operativeSignedAtMs)
  const managerSignedAt = instant(sheet.managerSignedAt, sheet.managerSignedAtMs)
  // A key the sheet does not have is not written, so a sheet signed before 1.47.0 keeps its stored shape.
  const optionalInstant = (key: string): Row => {
    if (sheet[key] === null) return { [key]: null }
    const at = instant(sheet[key])
    return at ? { [key]: at } : {}
  }
  const decision = (entry: Row) => ({ managerDecision: entry.managerDecision, managerRevisedAmount: entry.managerRevisedAmount ?? null })
  return {
    managerNote: sheet.managerNote,
    operativeSignedAt,
    operativeSignedByName: sheet.operativeSignedByName || '',
    operativeSignatureImageBase64: sheet.operativeSignatureImageBase64 || '',
    ...(Array.isArray(sheet.operativeSignedBookings)
      ? { operativeSignedBookings: rowsOf(sheet.operativeSignedBookings).map((row) => ({ ...row })) }
      : sheet.operativeSignedBookings === null
        ? { operativeSignedBookings: null }
        : {}),
    // Server time while pending (`serverTimestampFields`), never the device's clock.
    ...(sheet.operativeSignedBookingsAtPending ? {} : optionalInstant('operativeSignedBookingsAt')),
    ...optionalInstant('operativeSignedBookingsSignedAt'),
    managerSignedAt,
    managerSignedByName: sheet.managerSignedByName || '',
    managerSignedByUserId: sheet.managerSignedByUserId || '',
    managerSignatureImageBase64: sheet.managerSignatureImageBase64 || '',
    approvedAt: managerSignedAt,
    approvedByName: sheet.managerSignedByName || '',
    exportedAt: instant(sheet.exportedAt, sheet.exportedAtMs),
    expenseEntries: rowsOf(sheet.expenseEntries).map((entry) => ({
      id: entry.id,
      title: entry.title,
      details: entry.details,
      jobNumber: entry.jobNumber,
      date: instant(entry.date, entry.dateMs),
      amount: entry.amount,
      receiptName: entry.receiptName || '',
      ...evidenceFields(entry),
      ...decision(entry),
    })),
    priceWorkEntries: rowsOf(sheet.priceWorkEntries).map((entry) => ({
      id: entry.id,
      title: entry.title,
      details: entry.details,
      jobNumber: entry.jobNumber,
      agreedManagerName: entry.agreedManagerName,
      startDate: instant(entry.startDate, entry.startMs),
      endDate: instant(entry.endDate, entry.endMs),
      amount: entry.amount,
      ...evidenceFields(entry),
      ...decision(entry),
    })),
    ...sheetLateExtras(sheet),
    payrollLineReviews: Object.fromEntries(
      Object.entries((sheet.payrollLineReviews ?? {}) as Record<string, Row>).map(([key, review]) => [
        key,
        { decision: review.decision, revisedAmount: review.revisedAmount ?? null, ...payrollLineEditFieldsOf(review) },
      ])
    ),
    weeklyReportOverride: isRow(sheet.weeklyReportOverride) ? signedCopyFields(sheet.weeklyReportOverride) : null,
  }
}

function sheetServerFields(sheet: TimesheetSheetInput): string[] {
  return sheet.operativeSignedBookingsAtPending ? ['operativeSignedBookingsAt'] : []
}

/**
 * The stored map of a timesheet, exactly as web writes it. `timestampFields` are paths into `fields` holding epoch ms
 * (`operativeSignedAt`, `expenseEntries.0.date`, `weeklyReportOverride.lines.2.date`); `serverTimestampFields` are left
 * out of `fields` and written as the SDK's server time. The identity (`userId`, the period) is added by the plan.
 */
export function timesheetDocumentWriteFields(sheet: TimesheetSheetInput): {
  fields: Record<string, unknown>
  timestampFields: string[]
  serverTimestampFields: string[]
} {
  const timestampFields: string[] = []
  const fields = flatten(sheetFields(sheet), '', timestampFields, false) as Row
  return { fields, timestampFields, serverTimestampFields: sheetServerFields(sheet) }
}

// MARK: - Who may save what

/** Whether something is stored in the sheet's `exportedAt` (`timesheetExportedFieldSet`: the app's flag, or its export time). */
export function timesheetSheetStoredExported(sheet: TimesheetSheetInput): boolean {
  return sheet.exportedAtStored === true || Boolean(sheet.exportedAt ?? sheet.exportedAtMs)
}

/**
 * Rulebook 1.54.0: the entries a reviewer's save decides — the signed entries, and the late extras marked `lateExtra`,
 * never an ignored one (its id is a signed entry's, so its decision would replace that entry's review).
 */
export function timesheetSheetReviewEntries(sheet: TimesheetSheetInput): TimesheetEntryReviewInput[] {
  const ignored = (entry: Row) => (entry.lateState ?? (entry.lateDecision as Row | undefined)?.state) === 'ignored'
  return [
    ...rowsOf(sheet.priceWorkEntries),
    ...rowsOf(sheet.expenseEntries),
    ...rowsOf(sheet.lateExtras)
      .filter((entry) => !ignored(entry))
      .map((entry) => ({ ...entry, lateExtra: true })),
  ] as TimesheetEntryReviewInput[]
}

/**
 * Rulebook 1.54.0: the owner's late extras follow the entry rules (job number, evidence), checked by kind against the
 * sheet as this editor loaded it (none: every late extra counts as new). Only the person's own late extras, never the
 * rows kept as stored (`lateExtrasUnread`): those are written back untouched and are not the person's edit.
 */
export function timesheetOwnerLateExtrasError(input: {
  loaded: TimesheetSheetInput | null | undefined
  next: TimesheetSheetInput
  organizationId: string
  ownerUserIds: ReadonlyArray<string>
}): string | null {
  const byKind = (sheet: TimesheetSheetInput | null | undefined) => {
    const rows = rowsOf(sheet?.lateExtras).map(lateExtraFields)
    return { priceWorkEntries: rows.filter((row) => row.kind === 'priceWork'), expenseEntries: rows.filter((row) => row.kind === 'expense') }
  }
  return timesheetOwnerEntriesError({
    previous: byKind(input.loaded),
    next: byKind(input.next),
    organizationId: input.organizationId,
    ownerUserIds: [...input.ownerUserIds],
  })
}

/**
 * A sheet given as JSON without `lateExtrasUnread`: the stored rows no reader shows are worked out from the stored sheet
 * (`before`: the late extras it was loaded with, so a hidden copy of one deleted since goes with it), and any given are
 * read as the stored ones are. Only when the sheet has late extras: without the list nothing is written.
 */
function withHiddenLateExtras(sheet: TimesheetSheetInput, stored: Row, input: TimesheetSavePlanInput, before: ReadonlyArray<Row> | null): TimesheetSheetInput {
  if (sheet.lateExtrasUnread != null) {
    const layout = sheet.lateExtrasLayout as Array<{ read: string } | { unread: string }> | null | undefined
    const asStored = (row: Row) => timesAsStored(row, DATE_FIELDS)
    return {
      ...sheet,
      lateExtrasUnread: rowsOf(sheet.lateExtrasUnread).map(asStored),
      ...(Array.isArray(layout)
        ? { lateExtrasLayout: layout.map((slot) => ('unread' in slot ? { unread: lateExtraRowKey(asStored(JSON.parse(slot.unread) as Row)) } : slot)) }
        : {}),
    }
  }
  if (!Array.isArray(sheet.lateExtras)) return sheet
  const read = parseTimesheetLateExtras(input.documentId ?? '', stored, { timeZone: input.timeZone })
  const all = unreadLateExtraRows(stored, read)
  // A page that read nothing deleted nothing.
  const unread = input.loaded ? lateExtrasUnreadAfter(all, (before ?? read) as Array<{ id: string }>, sheet.lateExtras as Array<{ id: string }>) : all
  return unread.length > 0 ? { ...sheet, lateExtrasUnread: unread, lateExtrasLayout: lateExtrasStoredLayout(stored, read) } : sheet
}

export type TimesheetSaveRefusalInput = {
  /** The stored sheet as read, null when there is none (or it could not be read: every entry then counts as new). */
  stored?: Record<string, unknown> | null
  /** The sheet as this editor loaded it. Compared with it when given, else with `stored`. */
  loaded?: TimesheetSheetInput | null
  next: TimesheetSheetInput
  writerUserId: string
  writerIsReviewer: boolean
  organizationId: string
  /** The person whose sheet it is; the writer when missing. */
  userId?: string
  /** The document the sheet is saved on. */
  documentId?: string | null
  /** Every other id the person goes by (`personIdSet`): evidence uploaded under one of them is theirs. */
  ownerUserIds?: ReadonlyArray<string>
}

/**
 * Why the owner's save is refused, in words to show, or null. A new or edited price work entry needs a job number, a new
 * or edited expense its evidence, in the person's own folder (`timesheetOwnerEntriesError`); then the late extras the
 * same way. An entry they did not touch never blocks a save, and a reviewer's save is never asked.
 */
export function timesheetSaveRefusal(input: TimesheetSaveRefusalInput): string | null {
  if (input.writerIsReviewer) return null
  const next = withKeptDates(input.next, input.stored, input.loaded)
  const entriesOf = (row: Row) => ({ priceWorkEntries: rowsOf(row.priceWorkEntries), expenseEntries: rowsOf(row.expenseEntries) })
  const subject = input.userId || input.writerUserId
  const ownerUserIds = timesheetEvidenceOwnerIds(input.documentId ?? '', { userId: subject }, [input.writerUserId, ...(input.ownerUserIds ?? [])])
  return (
    timesheetOwnerEntriesError({
      previous: input.loaded ? entriesOf(sheetFields(input.loaded)) : input.stored ? entriesOf(input.stored) : null,
      next: entriesOf(sheetFields(next)),
      organizationId: input.organizationId,
      ownerUserIds,
    }) ??
    timesheetOwnerLateExtrasError({ loaded: input.loaded, next, organizationId: input.organizationId, ownerUserIds })
  )
}

// MARK: - The plan

/** Shown to a line manager whose sign-off is not saved: the person's signature it would stand beside is gone, or is another one. */
export const TIMESHEET_COUNTER_SIGN_CHANGED_MESSAGE =
  'This timesheet changed while you were reviewing it, so your signature was not saved. Reload it: you can sign it off once the person has signed it.'

type OwnerSignatureChange = {
  /** The sheet to write, its signatures off (or, when it is being signed, an earlier line manager's). */
  next: TimesheetSheetInput
  /** A self-signed person's stored sheet carries an earlier line manager's sign-off, which goes. */
  clearsManagerSignOff: boolean
  signatureRemoved: boolean
}

/**
 * Owner decision 23 Dec: what the owner's price work or expense change does to the signatures (`timesheetOwnerEntriesNext`,
 * judged on the STORED sheet too, so a signature made on another device goes as well). Null: nothing about them changes.
 *
 * A change the sheet cannot take is a refusal, in words to show, and never dropped while the rest is saved: an exported
 * sheet, a revision, or a line manager who counter-signs has signed the stored sheet — whatever this editor had loaded.
 *
 * Signing is not a change: a save that puts a new signature on the sheet keeps it. A self-signed person's new signature
 * ends an earlier line manager's sign-off in the same write (`timesheetSelfApproved`), together with any entry they
 * changed before it was sent. Anyone else's leaves the stored sign-off and signed copy for the line manager's next
 * signature to replace (1.47.0): no owner's save writes those fields.
 */
function ownerSignatureChange(input: {
  stored: Row
  loaded: TimesheetSheetInput | null
  next: TimesheetSheetInput
  selfSigned: boolean
  /** The entries of a stored sheet as an app's reader gives them: text dates read, a row without a title left out. */
  read: (sheet: Row) => Row
}): OwnerSignatureChange | { refusal: string } | null {
  const { stored, loaded, next, selfSigned, read } = input
  // An exported sheet other than the one this page has: said so, never sent for the security rules to refuse.
  if (!loaded && timesheetSignaturesFrozen(stored) && timesheetOwnerEntriesChanged(read(stored), read(sheetFields(next)))) return { refusal: TIMESHEET_EXPORTED_EXTRAS_MESSAGE }
  // With no loaded copy both sides go through the reader, so a row it reads differently or drops is not a change. Nor is
  // a stored entry this page does not have (1.171.0, P763): it was added after the page read the sheet, and it stays.
  const changed = loaded
    ? timesheetOwnerEntriesChanged(sheetFields(loaded), sheetFields(next))
    : timesheetOwnerEntriesChanged(read(stored), withRowsOnlyStored(read(stored), read(sheetFields(next))))
  const managerSigned = timesheetLineManagerSigned(stored)
  const signing = personSignedAtMs(next) != null && !sameSignature(personSignedAtMs(next), personSignedAtMs(loaded ?? stored))
  const signedOver: OwnerSignatureChange = { next: timesheetSelfApproved(next, { selfSigned }), clearsManagerSignOff: true, signatureRemoved: false }
  if (!changed) return signing && selfSigned && managerSigned && !timesheetSignaturesFrozen(stored) ? signedOver : null
  if (timesheetSignaturesFrozen(stored)) return { refusal: TIMESHEET_EXPORTED_EXTRAS_MESSAGE }
  if (timesheetSheetIsRevision(stored) || timesheetSheetIsRevision(next)) return { refusal: TIMESHEET_REVISION_EXTRAS_MESSAGE }
  if (managerSigned && !selfSigned) return { refusal: TIMESHEET_SIGNED_OFF_EXTRAS_MESSAGE }
  if (signing) return managerSigned ? signedOver : null
  // `before` holds no entries: that they changed is already known.
  const signatures = { operativeSignedAt: personSignedAtMs(stored) ?? personSignedAtMs(loaded ?? stored), managerSignedAt: managerSigned ? 1 : null }
  const { sheet, signatureRemoved } = timesheetOwnerEntriesNext({ before: signatures, sheet: next, selfSigned, entriesChanged: true })
  return signatureRemoved ? { next: sheet, clearsManagerSignOff: managerSigned, signatureRemoved } : null
}

/** One signature's time in two copies: a copy may have lost the part of a second (the security rules allow the same). */
const sameSignature = (a: number | null, b: number | null): boolean => a != null && b != null && Math.abs(a - b) < 1000

const personSignedAtMs = (sheet: Row | null | undefined): number | null =>
  sheet ? (instant(sheet.operativeSignedAt, sheet.operativeSignedAtMs)?.ms ?? null) : null

/**
 * A reviewer's NEW sign-off stands only beside the person's signature they were looking at: refused when the stored sheet
 * has none, or another one (the person changed or signed it again meanwhile). A save that puts no new sign-off on the
 * sheet is never refused, and a self-signed person needs nobody else's signature.
 */
function counterSignRefusal(stored: Row, loaded: TimesheetSheetInput | null, next: TimesheetSheetInput): string | null {
  // An older sheet holds the sign-off as `approvedAt` only, which the reader gives as `managerSignedAt`.
  const managerAt = (sheet: Row | null) => (sheet ? (instant(sheet.managerSignedAt, sheet.managerSignedAtMs, sheet.approvedAt)?.ms ?? null) : null)
  const signing = managerAt(next)
  if (signing == null || sameSignature(signing, managerAt(loaded)) || sameSignature(signing, managerAt(stored))) return null
  return sameSignature(personSignedAtMs(stored), personSignedAtMs(loaded ?? next)) ? null : TIMESHEET_COUNTER_SIGN_CHANGED_MESSAGE
}

/** Whether `next` carries a signature of the person's that neither other copy has. */
function isNewPersonSignature(next: TimesheetSheetInput, loaded: TimesheetSheetInput | null, stored: Row | null): boolean {
  const signing = personSignedAtMs(next)
  return signing != null && !sameSignature(signing, personSignedAtMs(loaded)) && !sameSignature(signing, personSignedAtMs(stored))
}

/** Shown to a person whose signature is not saved: what it would sign for is not what was on their screen. */
export const TIMESHEET_SIGN_CHANGED_MESSAGE = 'This timesheet changed after you opened it. Check the new figures, then sign.'

/** Shown to a reviewer whose save would pay from figures that are no longer the sheet's (`reviewerCopyRefusal`). */
export const TIMESHEET_REVIEW_CHANGED_MESSAGE = 'This timesheet changed after you opened it, so nothing was saved. Check the new figures, then do it again.'

/** Rows by id without case, the first one of an id. */
const rowsById = (rows: ReadonlyArray<Row>): Map<string, Row> => {
  const out = new Map<string, Row>()
  for (const row of rows) {
    const id = normalizeDocumentId(row?.id)
    if (id && !out.has(id)) out.set(id, row)
  }
  return out
}

/** `rows` with each row of `stored` whose id is not among them: a save from a page that read nothing deletes nothing. */
const withRowsOnlyStored = (stored: Row, next: Row): Row => ({
  ...next,
  ...Object.fromEntries(
    (['priceWorkEntries', 'expenseEntries'] as const).map((key) => {
      const own = rowsById(rowsOf(next[key]))
      return [key, [...rowsOf(next[key]), ...rowsOf(stored[key]).filter((row) => !own.has(normalizeDocumentId(row.id)))]]
    })
  ),
})

/**
 * 1.171.0 (P763): `payload`, and `base` with it, with each list as this page changed it and everything another device
 * changed in it since still there (`timesheetEntryRowsForSave`). `now`: the stored sheet's entries as read, in the shape of
 * `payload`; a row kept from there is written exactly as it is stored. A list this page did not change is the same in both,
 * so it is not written. The late extras no reader shows are not compared: they go back as `lateExtrasUnread` says. True
 * when another device's change was kept in one of them.
 */
function keepOthersEntries(input: { stored: Row; now: Row; nowLate: Row[]; loaded: TimesheetSheetInput | null; next: TimesheetSheetInput; base: Row | null; payload: Row }): boolean {
  const { stored, now, nowLate, loaded, base, payload } = input
  // A page that read nothing cannot give the late extras no reader shows: they are worked out from the stored sheet.
  const unread = loaded || rowsOf(input.next.lateExtrasUnread).length > 0 ? [] : unreadLateExtraRows(stored, nowLate as Array<{ id: string }>)
  const next = unread.length > 0 ? { ...input.next, lateExtrasUnread: unread, lateExtrasLayout: lateExtrasStoredLayout(stored, nowLate as Array<{ id: string }>) } : input.next
  let others = false
  const kept = (raw: Row[], read: Row[], before: Row[] | null, after: Row[]): Row[] => {
    const rows = read.map((row, index) => {
      // Its files as stored: the reader leaves out one under an id of the person's that this page did not give.
      const { evidence: _read, ...fields } = row
      const { evidence, id } = raw[index]
      return { ...fields, ...(Array.isArray(evidence) && evidence.length > 0 ? { evidence } : {}), idStored: typeof id === 'string' && id.trim() !== '' }
    })
    const sources = timesheetEntryRowsForSave({ stored: rows, loaded: before, next: after })
    // A file this reader does not show (or this page had and it does not) is no change of another device's.
    const shown = timesheetEntryRowsForSave({ stored: rows.map((row, index) => ({ ...row, evidence: read[index].evidence })), loaded: before, next: after })
    others ||= [sources, shown].every((plan) => plan.length !== after.length || plan.some((source) => source.next == null || source.stored != null))
    // Nor does it make a decision wait: the reviewer saw all the page can show.
    const waiting = new Set(shown.filter((source) => source.waits).map((source) => source.next))
    const settled = sources.map((source) => (source.waits && !waiting.has(source.next) ? { ...source, waits: false } : source))
    return timesheetEntryRowsApplied(settled, { next: after, stored: rows, storedRows: raw })
  }
  for (const key of ['priceWorkEntries', 'expenseEntries'] as const) {
    if (!Array.isArray(payload[key])) continue
    // The reader skips only an entry without a title, so these are the rows of `now`, one for one.
    const raw = rowsOf(stored[key]).filter((row) => isRow(row) && typeof row.title === 'string' && row.title.trim() !== '')
    const read = rowsOf(now[key])
    if (raw.length !== read.length) continue
    const untouched = base != null && sameFirestoreValue(base[key], payload[key])
    payload[key] = kept(raw, read, base ? rowsOf(base[key]) : null, rowsOf(payload[key]))
    if (base && untouched) base[key] = payload[key]
  }
  const late = TIMESHEET_LATE_EXTRAS_FIELD
  if (!Array.isArray(payload[late])) return others
  const { rows, readIndexes } = lateExtraReadIndexes(stored, nowLate as Array<{ id: string }>)
  const rawById = rowsById(rows.filter((row, index): row is Row => row != null && readIndexes.has(index)))
  const raw = nowLate.map((row) => rawById.get(normalizeDocumentId(row.id)))
  if (raw.some((row) => !row)) return others
  const shown = (sheet: TimesheetSheetInput) => rowsOf(sheet[late]).map((row) => clean(lateExtraFields(row)) as Row)
  const untouched = base != null && sameFirestoreValue(base[late], payload[late])
  const rowsNow = kept(raw as Row[], shown({ [late]: nowLate }), loaded ? shown(loaded) : null, shown(next))
  if (!untouched) payload[late] = clean(sheetLateExtras({ ...next, [late]: rowsNow }, true)[late])
  return others
}

/**
 * The entries and late extras (kind and id) whose decision another device changed since this reviewer read the sheet, and
 * this reviewer did not: their review is left as it is stored. A sheet with no reviews yet gets one for every entry, so the
 * second of two reviewers approved again what the first had just declined (1.171.0).
 */
function decidedElsewhere(loaded: TimesheetSheetInput, next: TimesheetSheetInput, now: Row): Set<string> {
  const out = new Set<string>()
  for (const key of ['priceWorkEntries', 'expenseEntries', TIMESHEET_LATE_EXTRAS_FIELD]) {
    const [before, stored] = [rowsById(rowsOf(loaded[key])), rowsById(rowsOf(now[key]))]
    for (const row of rowsOf(next[key])) {
      const id = normalizeDocumentId(row.id)
      const [was, is] = [before.get(id), stored.get(id)]
      if (was && is && timesheetDecisionKey(was) === timesheetDecisionKey(row) && timesheetDecisionKey(is) !== timesheetDecisionKey(was)) out.add(`${key === TIMESHEET_LATE_EXTRAS_FIELD}|${id}`)
    }
  }
  return out
}

/** What a labour line's review changes: nothing (approved, or none), a decline, or an edit's own figures. */
function lineReviewEffect(review: unknown): string {
  const row = isRow(review) ? review : {}
  if (row.decision === 'declined') return 'declined'
  if (row.decision !== 'edited') return ''
  const { reviewedBookingFingerprint: _made, ...figures } = payrollLineEditFieldsOf(row)
  return JSON.stringify([row.revisedAmount ?? null, figures])
}

/**
 * P601 (1.167.0, owner 24 Dec): a person signs the figures they saw. Their NEW signature, self-signed or not, is refused
 * when the stored sheet holds something they sign for that this page has not shown: a price work entry, an expense or a
 * late extra that was added, removed or changed, what a decision makes one of them pay, or a labour line's review.
 * Each item counts only when the stored one is neither the one this page loaded (`loaded`; null: nothing was stored, so
 * everything on it is new) nor the one being signed (`next`). So their own save just before Sign, one that waited
 * offline, and a signature sent again after its answer was lost (the stored sheet already carries it) all go through.
 * `updatedAt`, notices, a note and other signatures are not figures and are not compared.
 *
 * The plan cannot see bookings: the app gives `bookingsShown`, the record of the lines on the page when the person opened
 * it to sign, and `next.operativeSignedBookings` is the one of the lines as they are when they press Sign.
 */
function ownerSignRefusal(input: {
  stored: Row | null
  loaded: TimesheetSheetInput | null
  next: TimesheetSheetInput
  bookingsShown: ReadonlyArray<SignedTimesheetBooking> | null | undefined
  /** The entries of a sheet as the reader gives them. */
  read: (sheet: Row) => Row
  readLateExtras: (sheet: Row) => ReadonlyArray<Row>
}): string | null {
  const { stored, loaded, next } = input
  if (!isNewPersonSignature(next, loaded, stored)) return null
  if (signedTimesheetBookingRecordsDiffer(input.bookingsShown, next.operativeSignedBookings as unknown[] | null | undefined)) return TIMESHEET_SIGN_CHANGED_MESSAGE
  return stored && holdsUnseenFigures({ ...input, stored }) ? TIMESHEET_SIGN_CHANGED_MESSAGE : null
}

/**
 * 1.171.0: the signed copy is what a signed-off sheet pays, and a reviewer's page makes it from the figures it shows. So
 * a reviewer's save is refused when it puts a signed copy on the sheet (a sign-off, or a late extra approved after it) and
 * the stored sheet holds figures this page has not shown; and when the stored copy pays something else than the one this
 * page loaded and the save makes a copy or decides something. Otherwise a late extra or a labour line approved, declined or
 * deleted on two devices is left out of, or kept in, what is paid. The iPhone gives no loaded sheet with a line manager's
 * sign-off (a refresh may have replaced it), so there the copy is not compared: signing off again after a change is allowed.
 */
function reviewerCopyRefusal(input: { stored: Row; loaded: TimesheetSheetInput | null; next: TimesheetSheetInput; read: (sheet: Row) => Row; readLateExtras: (sheet: Row) => ReadonlyArray<Row> }): string | null {
  const copy = (sheet: Row | null) => (sheet && isRow(sheet.weeklyReportOverride) ? clean(signedCopyFields(sheet.weeklyReportOverride)) : null)
  const [had, made, held] = [copy(input.loaded), copy(input.next), copy(input.stored)]
  const makes = made != null && !sameFirestoreValue(had, made) && !sameFirestoreValue(held, made)
  const signedOff = (sheet: TimesheetSheetInput | null) => (sheet ? (instant(sheet.managerSignedAt, sheet.managerSignedAtMs)?.ms ?? null) : null)
  const signs = signedOff(input.next) !== signedOff(input.loaded)
  const pays = signedCopyPays(input.stored)
  const replaced = (input.loaded != null || !signs) && ![input.loaded, input.next].some((sheet) => signedCopyPays(sheet) === pays)
  // Decided while another device's copy pays: the decision would not be in it.
  const missedBy = held != null && replaced && decidesHere(input.loaded, input.next)
  if (!missedBy && !(makes && (replaced || holdsUnseenFigures(input)))) return null
  return signs ? TIMESHEET_SIGN_CHANGED_MESSAGE : TIMESHEET_REVIEW_CHANGED_MESSAGE
}

/** What a sheet's signed copy pays, row by row, the same whichever app wrote it; '' without one. */
function signedCopyPays(sheet: Row | null): string {
  const copy = sheet?.weeklyReportOverride
  if (!isRow(copy)) return ''
  const figure = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0).toFixed(2)
  return JSON.stringify(
    ['lines', 'priceWork', 'expenses'].map((key) =>
      [...rowsById(rowsOf(copy[key]))].map(([id, row]) => [id, figure(row.amount), figure(row.paidHours), figure(row.days), parseTimesheetEntryDecision(row.decision)].join('|')).sort()
    )
  )
}

/** What each labour line's review changes (`lineReviewEffect`), by line id without case. */
const lineReviewEffects = (sheet: Row | null): Map<string, string> =>
  new Map(Object.entries(isRow(sheet?.payrollLineReviews) ? sheet!.payrollLineReviews : {}).map(([id, review]) => [normalizeDocumentId(id), lineReviewEffect(review)]))

/** Whether this page changed the decision on an entry, a late extra or a labour line. */
function decidesHere(loaded: TimesheetSheetInput | null, next: TimesheetSheetInput): boolean {
  const [was, is] = [lineReviewEffects(loaded), lineReviewEffects(next)]
  if ([...new Set([...was.keys(), ...is.keys()])].some((id) => (was.get(id) ?? '') !== (is.get(id) ?? ''))) return true
  return ['priceWorkEntries', 'expenseEntries', TIMESHEET_LATE_EXTRAS_FIELD].some((key) => {
    const before = rowsById(rowsOf(loaded?.[key]))
    return [...rowsById(rowsOf(next[key]))].some(([id, row]) => before.has(id) && timesheetDecisionKey(before.get(id)!) !== timesheetDecisionKey(row))
  })
}

/**
 * Whether the stored sheet holds an entry, a late extra, a decision or a labour line's review that is neither as this page
 * loaded it nor as this save has it (`ownerSignRefusal`).
 */
function holdsUnseenFigures(input: { stored: Row; loaded: TimesheetSheetInput | null; next: TimesheetSheetInput; read: (sheet: Row) => Row; readLateExtras: (sheet: Row) => ReadonlyArray<Row> }): boolean {
  const { stored, loaded, next, read, readLateExtras } = input
  type Item = { fields: Row; pays: string }
  type KindOf = (row: Row) => 'priceWork' | 'expense'
  const sameFields = (now: Item, other: Item, kindOf: KindOf): boolean => {
    const kind = kindOf(now.fields)
    // An app shows a row stored without a date with one filled in: that is not a change.
    const undated = Object.fromEntries((kind === 'priceWork' ? ['startDate', 'endDate'] : ['date']).filter((key) => !instant(now.fields[key])).map((key) => [key, null]))
    return kindOf(other.fields) === kind && timesheetOwnerTouchedEntries([now.fields], [{ ...other.fields, id: now.fields.id, ...undated }], kind).length === 0
  }
  /** Whether an item stored now is neither as loaded nor as signed. `rows`: the stored rows it comes from. */
  const unseen = (read: Map<string, Item>, was: Map<string, Item>, signed: Map<string, Item>, rows: unknown, kindOf: KindOf): boolean => {
    const storedIds = rowsById(rowsOf(rows))
    const now = new Map<string, Item>()
    for (const [id, item] of read) {
      // A row stored without an id has one made up for it, so it is found by what it says.
      const shownAs = storedIds.has(id) || was.has(id) || signed.has(id) ? id : [...was, ...signed].find(([other, held]) => !storedIds.has(other) && !now.has(other) && sameFields(item, held, kindOf))?.[0]
      now.set(shownAs ?? id, item)
    }
    const same = (a: Item | undefined, b: Item | undefined): boolean => (a && b ? a.pays === b.pays && sameFields(a, b, kindOf) : a === b)
    return [...new Set([...now.keys(), ...was.keys()])].some((id) => !same(now.get(id), was.get(id)) && !same(now.get(id), signed.get(id)))
  }

  const entries = (sheet: Row | null, key: string, fields: Row): Map<string, Item> => {
    const held = rowsById(rowsOf(sheet?.[key]))
    return new Map(
      [...rowsById(rowsOf(fields[key]))].map(([id, row]) => {
        const { managerDecision, managerRevisedAmount, amount } = { ...row, ...held.get(id) } as { managerDecision: TimesheetEntryDecision; managerRevisedAmount?: number; amount: number }
        return [id, { fields: row, pays: timesheetEntryEffectiveAmount(managerDecision, managerRevisedAmount, Number(amount) || 0).toFixed(2) }]
      })
    )
  }
  const nowRead = read(stored)
  const wasRead: Row = loaded ? read(sheetFields(loaded)) : {}
  const signedRead = read(sheetFields(next))
  for (const [key, kind] of [['priceWorkEntries', 'priceWork'], ['expenseEntries', 'expense']] as const) {
    if (unseen(entries(nowRead, key, nowRead), entries(loaded, key, wasRead), entries(next, key, signedRead), stored[key], () => kind)) return true
  }

  const late = (rows: ReadonlyArray<Row>): Map<string, Item> =>
    new Map(
      [...rowsById(rows)].map(([id, row]) => {
        const decision = row.managerDecision as TimesheetEntryDecision
        const paid = decision === 'approved' || decision === 'edited' ? timesheetEntryEffectiveAmount(decision, row.managerRevisedAmount as number, Number(row.amount) || 0) : 0
        return [id, { fields: lateExtraFields(row), pays: decision === 'declined' ? 'declined' : paid.toFixed(2) }]
      })
    )
  if (unseen(late(readLateExtras(stored)), late(rowsOf(loaded?.lateExtras)), late(rowsOf(next.lateExtras)), stored[TIMESHEET_LATE_EXTRAS_FIELD], (row) => (row.kind === 'priceWork' ? 'priceWork' : 'expense'))) {
    return true
  }

  // An app that does not hold them cannot have shown them or not.
  if (isRow(next.payrollLineReviews) || isRow(loaded?.payrollLineReviews)) {
    const [now, was, signed] = [lineReviewEffects(stored), lineReviewEffects(loaded), lineReviewEffects(next)]
    for (const id of new Set([...now.keys(), ...was.keys()])) {
      const effect = now.get(id) ?? ''
      if (effect !== (was.get(id) ?? '') && effect !== (signed.get(id) ?? '')) return true
    }
  }
  return false
}

/**
 * T10 (1.167.0, owner 24 Dec): the decisions inside the entries of an owner's save. `now`: the stored sheet's entries as
 * read. With no price work or expense of theirs changed they go back as they were loaded (`was`), so the lists are not written.
 * With one changed, both lists are written whole: an entry the stored sheet has declined stays at 0 and, when it changed,
 * waits for a review (`timesheetKeepDeclinedEntries`), whatever the app sent; and one this editor still holds as declined
 * takes the decision made since.
 */
function withStoredDecisions(next: TimesheetSheetInput, now: Row, was: TimesheetSheetInput | null): TimesheetSheetInput {
  const out: TimesheetSheetInput = { ...next }
  const unchanged = was != null && !timesheetOwnerEntriesChanged(sheetFields(was), sheetFields(next))
  for (const [key, kind] of [['priceWorkEntries', 'priceWork'], ['expenseEntries', 'expense']] as const) {
    if (!Array.isArray(next[key])) continue
    const from = rowsById(rowsOf((unchanged ? was : now)[key]))
    const fieldsOf = rowsById(rowsOf(sheetFields(next)[key]))
    out[key] = rowsOf(next[key]).map((row) => {
      const id = normalizeDocumentId(row?.id)
      const source = from.get(id)
      if (!source) return row
      const decided = (as: Row) => ({ ...row, managerDecision: as.managerDecision, managerRevisedAmount: as.managerRevisedAmount ?? null })
      if (unchanged) return decided(source)
      const kept = timesheetKeepDeclinedEntries({ [key]: [source] }, { [key]: [{ ...fieldsOf.get(id), managerDecision: null }] } as Row)
      const decision = rowsOf(kept[key])[0]
      if (decision.managerDecision != null) return decided(decision)
      if (row.managerDecision !== 'declined' && !timesheetEntryDeclinedWaiting(row)) return row
      return timesheetOwnerTouchedEntries([source], [fieldsOf.get(id)], kind).length > 0 ? decided({ managerDecision: 'approved' }) : decided(source)
    })
  }
  return out
}

export type TimesheetSavePlanInput = TimesheetSaveRefusalInput & {
  /** Read fresh, just before the write. Null: no stored sheet. */
  stored: Record<string, unknown> | null
  /** The sheet as this page read or last saved it. Null: nothing was stored then (never "not known"). */
  loaded: TimesheetSheetInput | null
  /** Rulebook §8 `timesheetSelfSigned`: false only for a self-signed person. Anything else counts as having one. */
  subjectHasLineManager?: boolean
  timeZone: string
  /** The pay run, as organisation days. `startMs` / `endMs` when the app already holds the instants it stores. */
  period: { startDayKey: string; endDayKey: string; startMs?: number | null; endMs?: number | null }
  /** The moment of the save (epoch ms): `reviewedAtMs` on the reviews a reviewer changes. */
  nowMs: number
  /** Rulebook 1.90.0: the reviewer has Make changes open on screen for this sheet. */
  makingChanges?: boolean
  /**
   * 1.167.0 (P601): `signedTimesheetBookingRecord` of the live lines as they were when the person opened the sheet to sign
   * it, for a save that carries their new signature. A booking that is another one by the time they press Sign refuses it
   * (`TIMESHEET_SIGN_CHANGED_MESSAGE`). Missing: bookings are not compared.
   */
  bookingsShown?: ReadonlyArray<SignedTimesheetBooking> | null
  /** 1.190.0: what the page still says was not saved (`notSaved` of the plans before, less what the person closed). */
  notSavedShown?: ReadonlyArray<TimesheetNotSaved> | null
  /** The app already asked `timesheetSaveRefusal` with what it held before this read. */
  refusalChecked?: boolean
  /**
   * How the stored sheet's instants arrive: `json` (the default: `{ seconds, nanoseconds }` or epoch ms, compared to the
   * millisecond; text is text) or `sdk`
   * (Firestore Timestamps, compared exactly; plain `{ seconds, nanoseconds }` maps stay maps).
   */
  storedInstants?: 'json' | 'sdk'
}

export type TimesheetSavePlan = {
  /** `create`: a merge write of the whole map (nothing stored). `update`: a partial update. `none`: write nothing. */
  action: 'create' | 'update' | 'none' | 'refused'
  /** The fields to write. In an `update` a key may be a dotted path (`extraEntryReviews.{entryId}`). */
  update: Record<string, unknown>
  /** Fields to delete (`update` only). */
  deleteKeys: string[]
  /** Written as the SDK's server time; never in `update`. */
  serverTimestampFields: string[]
  /**
   * Where `update` holds an instant: the written key, then the way into its value (`expenseEntries.0.date`). Each is epoch
   * ms, or in a row kept as stored the `{ seconds, nanoseconds }` it came with; write either as the SDK Timestamp.
   */
  timestampFields: string[]
  /** The app adds `writeMetadataFields(writerUserId, platform)`. */
  withWriteMetadata: boolean
  /** Why nothing is saved, in words to show. */
  refusal: string | null
  /**
   * This save takes a signature off the stored sheet because price work or an expense changed. Say it when the editor's own
   * copy showed none: the person signed on another device.
   */
  signatureRemoved: boolean
  /** The stored entry reviews after this save, for the editor's own copy. */
  entryReviews: Record<string, TimesheetEntryReview> | null
  /**
   * 1.171.0: true when the stored sheet holds something this page has not shown: an entry another device added, changed or
   * deleted since, or anything at all when the page read the sheet before it was stored. After the write, read it again.
   */
  changedElsewhere?: boolean
  /**
   * 1.190.0 (point 41): the photos, lines and decisions of this page that this save could not keep, and those of
   * `notSavedShown` that it did not save either; only when there are any. After the write, show it in place of what is
   * shown now (`timesheetNotSavedMessage`), until the person closes it.
   */
  notSaved?: TimesheetNotSaved[]
}

/**
 * What saving `next` writes. §8 in one place:
 *
 * - **Owner:** `timesheetOwnerWriteFields` decides the keys — never a review map, the manager's signature or the export
 *   stamp, the signed copy only when self-signed, and once the STORED sheet is signed by the line manager no price work or
 *   expenses either (late extras only; the security rules stop those at export). A price work or expense change on a
 *   signed sheet takes the signature off in the same write (`ownerSignatureChange`), whatever the app did to `next`; for
 *   a self-signed person an earlier line manager's sign-off and the signed copy too. Their new signature is refused when
 *   what it signs for changed after they opened the sheet (`ownerSignRefusal`, 1.167.0): load it again and show the new
 *   figures. A declined entry they change stays at 0 until it is reviewed again (`withStoredDecisions`, 1.167.0).
 * - **Reviewer:** the whole sheet, and the decisions that changed (`timesheetEntryReviewWriteFields`) in the same write;
 *   while making changes, also the review each one replaced (`timesheetReviewerReviewRecord`). One that puts a signed copy
 *   on the sheet is refused when the sheet holds figures this page has not shown (`reviewerCopyRefusal`, 1.171.0).
 * - **A stored sheet** gets only what this editor changed since it loaded it (`timesheetChangedFields`), so another
 *   device's save stays: inside a list too, entry by entry (`timesheetEntryRowsForSave`, 1.171.0). With `loaded` null the
 *   page read the sheet before anything was stored, so everything stored is another device's: a field the page left empty
 *   (`timesheetEmptyFields`) is never written over it. Its `userId` is never rewritten, and the period keys are added only
 *   when missing.
 */
export function timesheetSavePlan(given: TimesheetSavePlanInput): TimesheetSavePlan {
  const json = given.storedInstants !== 'sdk'
  const stored = json && given.stored ? storedWithTimes(given.stored) : given.stored
  const reviewer = given.writerIsReviewer
  const selfSigned = given.subjectHasLineManager === false
  const read = (sheet: Row): Row =>
    sheetFields(
      parseTimesheetEntries(given.documentId ?? '', { userId: given.userId || given.writerUserId, ...sheet }, {
        timeZone: given.timeZone,
        organizationId: given.organizationId,
        ownerUserIds: [given.writerUserId, ...(given.ownerUserIds ?? [])],
      }) as unknown as Row
    )
  const readLateExtras = (sheet: Row) =>
    parseTimesheetLateExtras(
      given.documentId ?? '',
      { userId: given.userId || given.writerUserId, ...sheet },
      { timeZone: given.timeZone, organizationId: given.organizationId, ownerUserIds: [given.writerUserId, ...(given.ownerUserIds ?? [])] }
    ) as unknown as Row[]
  const held: Row | null = stored ? { ...read(stored), [TIMESHEET_LATE_EXTRAS_FIELD]: readLateExtras(stored) } : null
  const readable = (sheet: TimesheetSheetInput, before: ReadonlyArray<Row> | null) => {
    const dated = withKeptDates(json && stored ? withHiddenLateExtras(sheet, stored, given, before) : sheet, stored, given.loaded)
    return held ? withoutFilledDates(dated, held, given.loaded, reviewer) : dated
  }
  const before = Array.isArray(given.loaded?.lateExtras) ? rowsOf(given.loaded.lateExtras) : null
  const edited = readable(given.next, before)
  const loaded = given.loaded ? readable(given.loaded, before) : given.loaded
  const signatures = !reviewer && stored ? ownerSignatureChange({ stored, loaded, next: edited, selfSigned, read }) : null
  const closed =
    signatures && 'refusal' in signatures
      ? signatures.refusal
      : reviewer
        ? stored
          ? ((selfSigned ? null : counterSignRefusal(stored, loaded, edited)) ?? reviewerCopyRefusal({ stored, loaded, next: edited, read, readLateExtras }))
          : null
        : ownerSignRefusal({ stored, loaded, next: edited, bookingsShown: given.bookingsShown, read, readLateExtras })
  const taken = signatures && 'next' in signatures ? signatures : null
  const signedNext = taken?.next ?? edited
  const next = reviewer || !stored ? signedNext : withStoredDecisions(signedNext, read(stored), loaded)
  const input = { ...given, stored, loaded, next }
  const userId = input.userId || input.writerUserId
  const priorReviews = (next.extraEntryReviews ?? null) as Record<string, TimesheetEntryReview> | null
  const nothing = { update: {}, deleteKeys: [], serverTimestampFields: [], timestampFields: [], withWriteMetadata: false, signatureRemoved: false }

  // A day on no calendar cannot be written back as it is, and the sheet has no figures to sign: nothing is saved over it.
  if (recordDatesOffCalendar('settings', given.stored)) return { ...nothing, action: 'refused', refusal: STORED_DATE_UNREAD_MESSAGE, entryReviews: priorReviews }
  const refusal = input.refusalChecked ? null : timesheetSaveRefusal(input)
  if (refusal) return { ...nothing, action: 'refused', refusal, entryReviews: priorReviews }
  if (closed) return { ...nothing, action: 'refused', refusal: closed, entryReviews: priorReviews }

  const periodFields = timesheetPeriodWriteFields({ userId, startDayKey: input.period.startDayKey, endDayKey: input.period.endDayKey })
  const dayInstant = (ms: number | null | undefined, dayKey: string) => new Instant(ms ?? dateFromDayKeyInZone(dayKey, input.timeZone).getTime())
  const payloadOf = (sheet: TimesheetSheetInput, managerSigned: boolean): Row => {
    const fields = sheetFields(sheet)
    return clean({
      ...(reviewer
        ? fields
        : timesheetOwnerWriteFields(fields, {
            subjectHasLineManager: input.subjectHasLineManager !== false,
            managerSigned,
            clearsManagerSignOff: taken?.clearsManagerSignOff === true,
          })),
      ...periodFields,
      userId: typeof stored?.userId === 'string' && stored.userId.trim() ? stored.userId : userId,
      weekStart: dayInstant(input.period.startMs, input.period.startDayKey),
      weekEnd: dayInstant(input.period.endMs, input.period.endDayKey),
    }) as Row
  }

  const others = reviewer && stored && loaded ? decidedElsewhere(loaded, next, { ...read(stored), [TIMESHEET_LATE_EXTRAS_FIELD]: readLateExtras(stored) }) : new Set<string>()
  const reviewFields: Row = reviewer
    ? timesheetEntryReviewWriteFields({
        stored: priorReviews,
        entries: timesheetSheetReviewEntries(next).filter((entry) => !others.has(`${entry.lateExtra === true}|${normalizeDocumentId(entry.id)}`)),
        reviewedByUserId: input.writerUserId,
        reviewedAtMs: input.nowMs,
        exported: timesheetSheetStoredExported(next),
        sheet: { priceWorkEntries: next.priceWorkEntries, expenseEntries: next.expenseEntries, lateExtras: next.lateExtras ?? [] },
      })
    : {}
  const prefix = `${TIMESHEET_ENTRY_REVIEWS_FIELD}.`
  const reviewIds = Object.keys(reviewFields).filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length))
  const hasReviews = Object.keys(reviewFields).length > 0
  const entryReviews = hasReviews ? timesheetEntryReviewsAfterWrite(priorReviews, reviewFields as Record<string, Row>) : priorReviews

  const planned = (action: 'create' | 'update', written: Row, deleteKeys: string[] = []): TimesheetSavePlan => {
    const timestampFields: string[] = []
    const update = Object.fromEntries(Object.entries(written).map(([key, value]) => [key, flatten(value, key, timestampFields, json)]))
    return {
      action,
      update,
      deleteKeys,
      timestampFields,
      serverTimestampFields: ['updatedAt', ...sheetServerFields(next)],
      withWriteMetadata: true,
      refusal: null,
      signatureRemoved: taken?.signatureRemoved === true,
      entryReviews,
    }
  }

  const saying = (saves: Parameters<typeof timesheetNotSavedAfter>[1]) => {
    const notSaved = timesheetNotSavedAfter(given.notSavedShown, saves)
    return notSaved.length > 0 ? { notSaved } : {}
  }

  if (!stored) {
    // One nested map: a merge write never reads a dotted key as a path.
    const nested = reviewIds.length > 0 ? { [TIMESHEET_ENTRY_REVIEWS_FIELD]: Object.fromEntries(reviewIds.map((id) => [id, reviewFields[prefix + id]])) } : {}
    return { ...planned('create', { ...payloadOf(next, Boolean(next.managerSignedAt ?? next.managerSignedAtMs)), ...nested }), ...saying([]) }
  }

  // Whether the line manager has signed comes from the stored sheet, never from the editor's copy.
  const managerSigned = Boolean(parseTimesheetStatusFields(stored).managerSignedAtMs)
  const payload = payloadOf(next, managerSigned)
  const undoRecords: Row = {}
  const signedSheet = json ? Object.fromEntries(Object.entries(stored).map(([key, value]) => [key, isJsonTimestamp(value) ? instantMs(value) : value])) : stored
  const storedReviews = (stored[TIMESHEET_ENTRY_REVIEWS_FIELD] ?? {}) as Row
  for (const entryId of reviewIds) {
    const row = (value: unknown) => (value && typeof value === 'object' ? (value as Row) : null)
    const record = timesheetReviewerReviewRecord({
      sheet: signedSheet,
      sheetDocId: input.documentId,
      entryId,
      before: row(storedReviews[entryId]),
      editedBy: input.writerUserId,
      makingChanges: input.makingChanges === true,
      after: row(reviewFields[prefix + entryId]),
    })
    if (record) undoRecords[`${TIMESHEET_REVIEWER_BOOKING_EDITS_FIELD}.${record.key}`] = record.value
  }

  const base = loaded ? payloadOf(loaded, managerSigned) : null
  // What this page changed, before what another device stored is laid in.
  const [mine, was] = [payload, base].map((sheet) => ({ ...sheet }))
  const changedElsewhere = keepOthersEntries({ stored, now: read(stored), nowLate: readLateExtras(stored), loaded, next, base, payload }) || others.size > 0 || !loaded

  const saves = (['priceWorkEntries', 'expenseEntries', TIMESHEET_LATE_EXTRAS_FIELD] as const).flatMap((key) => {
    if (!loaded || !Array.isArray(mine[key])) return []
    const lists = { loaded: rowsOf(was[key]), next: rowsOf(mine[key]), after: rowsOf(payload[key]) }
    const kindOf = (row: Row) => (key === 'priceWorkEntries' || row.kind === 'priceWork' ? 'priceWork' : 'expense')
    return (['priceWork', 'expense'] as const).map((kind) => {
      const only = (rows: Row[]) => rows.filter((row) => kindOf(row) === kind)
      return timesheetRowsSaved({ kind, loaded: only(lists.loaded), next: only(lists.next), after: only(lists.after), decisions: reviewer })
    })
  })

  const said = saying(saves)

  let set: Row
  let remove: string[] = []
  if (base) {
    // The signatures being taken off are the stored ones, whatever this editor had loaded.
    if (taken) {
      for (const key of [...TIMESHEET_PERSON_SIGNATURE_FIELDS, ...TIMESHEET_LINE_MANAGER_SIGNATURE_FIELDS, 'weeklyReportOverride']) if (stored[key] != null) base[key] = stored[key]
    }
    const write = timesheetChangedFields(base, payload)
    set = write.set
    remove = write.remove
    for (const key of Object.keys(periodFields)) if (payload[key] !== undefined && stored[key] === undefined) set[key] = payload[key]
  } else {
    // 1.171.0 (P763): this page read the sheet before anything was stored, so what it left empty is not a change. Only a
    // signature this save takes off is written empty.
    const cleared: ReadonlyArray<string> = taken ? [...TIMESHEET_PERSON_SIGNATURE_FIELDS, ...TIMESHEET_LINE_MANAGER_SIGNATURE_FIELDS, 'weeklyReportOverride'] : []
    const filled = { ...payload }
    for (const key of timesheetEmptyFields(payload)) if (!cleared.includes(key)) delete filled[key]
    set = changedFirestoreFields(filled, json ? (alignInstants(filled, stored) as Row) : stored)
  }
  if (!reviewer && !timesheetSheetIsRevision(stored) && isNewPersonSignature(next, loaded, stored)) {
    // T10: an entry their signature puts at 0 says so itself. A revision copies the entries and not the signed copy, so
    // nothing else would tell it from one the exported sheet had paid. Also with a line manager: they may have none by the
    // time it is exported, and then nobody signs after them.
    for (const key of ['priceWorkEntries', 'expenseEntries'] as const) {
      const held = rowsById(rowsOf(stored[key]))
      const unsaid = rowsOf(next[key]).some((row) => timesheetEntryDeclinedWaiting(row) && !timesheetEntryDeclinedWaiting(held.get(normalizeDocumentId(row.id))))
      if (unsaid && payload[key] !== undefined) set[key] = payload[key]
    }
  }
  if (Object.keys(set).length === 0 && remove.length === 0 && !hasReviews) return { ...nothing, action: 'none', refusal: null, entryReviews, ...said }
  return { ...planned('update', { ...set, ...reviewFields, ...undoRecords }, remove), ...(changedElsewhere ? { changedElsewhere } : {}), ...said }
}
