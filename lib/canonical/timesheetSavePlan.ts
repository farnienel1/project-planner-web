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
import { changedFirestoreFields } from './changedFields'
import { dateFromDayKeyInZone } from '../orgTime/zoneTime'
import { normalizeDocumentId } from './scheduleSources'
import { isJsonTimestamp, isSdkInstant } from './storedInstants'
import { TIMESHEET_REVIEWER_BOOKING_EDITS_FIELD } from './timesheetBookingChanges'
import { timesheetEntryEvidenceWriteFields, timesheetOwnerEntriesError } from './timesheetEntryEvidence'
import {
  TIMESHEET_ENTRY_REVIEWS_FIELD,
  timesheetChangedFields,
  timesheetEntryReviewWriteFields,
  timesheetEntryReviewsAfterWrite,
  timesheetOwnerWriteFields,
  type TimesheetEntryReview,
  type TimesheetEntryReviewInput,
} from './timesheetEntryReviews'
import { TIMESHEET_LATE_EXTRAS_FIELD, parseTimesheetLateExtras } from './timesheetLateExtras'
import { timesheetSignedCopyStoredFields, type TimesheetSignedCopy } from './timesheetPayrollLines'
import { parseTimesheetStatusFields, timesheetPeriodWriteFields, timesheetTimestampMs } from './timesheetPeriod'
import { timesheetReviewerReviewRecord } from './timesheetReviewerUndo'
import { timesheetEvidenceOwnerIds } from './workDocumentReaders'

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
  return (row.seconds ?? row._seconds) * 1000 + Math.floor((row.nanoseconds ?? row._nanoseconds) / 1_000_000)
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
 * A kept late-extra row's identity for `lateExtrasLayout` (its stored content; identical rows are interchangeable).
 * 1.146.0: the fields' order never counts — a phone's maps keep none, so the same row read twice can list its fields
 * in two orders. Still the row as JSON.
 */
export function lateExtraRowKey(row: Record<string, unknown>): string {
  return JSON.stringify(row, (_key, value: unknown) =>
    isRow(value) ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]])) : value
  )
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
  const unread = rowsOf(sheet.lateExtrasUnread)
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
    // Rulebook 1.54.0: only when the sheet has the list. Rows the reader skipped go back exactly as stored, each row in
    // its own stored slot, so an unrelated save never drops or reorders one.
    ...(Array.isArray(sheet.lateExtras) || unread.length > 0
      ? {
          [TIMESHEET_LATE_EXTRAS_FIELD]: lateExtrasForWrite(
            rowsOf(sheet.lateExtras).map(lateExtraFields),
            unread,
            sheet.lateExtrasLayout as Array<{ read: string } | { unread: string }> | null | undefined
          ),
        }
      : {}),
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

/** Whether the stored sheet is exported as the security rules test it (`timesheetExportedFieldSet`), or by its export time. */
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
  const unread = lateExtrasUnreadAfter(unreadLateExtraRows(stored, read), (before ?? read) as Array<{ id: string }>, sheet.lateExtras as Array<{ id: string }>)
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

export type TimesheetSavePlanInput = TimesheetSaveRefusalInput & {
  /** Read fresh, just before the write. Null: no stored sheet. */
  stored: Record<string, unknown> | null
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
  /** The stored entry reviews after this save, for the editor's own copy. */
  entryReviews: Record<string, TimesheetEntryReview> | null
}

/**
 * What saving `next` writes. §8 in one place:
 *
 * - **Owner:** `timesheetOwnerWriteFields` decides the keys — never a review map, the manager's signature or the export
 *   stamp, the signed copy only when self-signed, and once the STORED sheet is signed by the line manager no price work or
 *   expenses either (late extras only; the security rules stop those at export).
 * - **Reviewer:** the whole sheet, and the decisions that changed (`timesheetEntryReviewWriteFields`) in the same write;
 *   while making changes, also the review each one replaced (`timesheetReviewerReviewRecord`).
 * - **A stored sheet** gets only what this editor changed since it loaded it (`timesheetChangedFields`), so another
 *   device's save stays. Its `userId` is never rewritten, and the period keys are added only when missing.
 */
export function timesheetSavePlan(given: TimesheetSavePlanInput): TimesheetSavePlan {
  const json = given.storedInstants !== 'sdk'
  const stored = json && given.stored ? storedWithTimes(given.stored) : given.stored
  const readable = (sheet: TimesheetSheetInput, before: ReadonlyArray<Row> | null) =>
    withKeptDates(json && stored ? withHiddenLateExtras(sheet, stored, given, before) : sheet, stored, given.loaded)
  const before = Array.isArray(given.loaded?.lateExtras) ? rowsOf(given.loaded.lateExtras) : null
  const next = readable(given.next, before)
  const loaded = given.loaded ? readable(given.loaded, before) : given.loaded
  const input = { ...given, stored, loaded, next }
  const reviewer = input.writerIsReviewer
  const userId = input.userId || input.writerUserId
  const priorReviews = (next.extraEntryReviews ?? null) as Record<string, TimesheetEntryReview> | null
  const nothing = { update: {}, deleteKeys: [], serverTimestampFields: [], timestampFields: [], withWriteMetadata: false }

  const refusal = input.refusalChecked ? null : timesheetSaveRefusal(input)
  if (refusal) return { ...nothing, action: 'refused', refusal, entryReviews: priorReviews }

  const periodFields = timesheetPeriodWriteFields({ userId, startDayKey: input.period.startDayKey, endDayKey: input.period.endDayKey })
  const dayInstant = (ms: number | null | undefined, dayKey: string) => new Instant(ms ?? dateFromDayKeyInZone(dayKey, input.timeZone).getTime())
  const payloadOf = (sheet: TimesheetSheetInput, managerSigned: boolean): Row => {
    const fields = sheetFields(sheet)
    return clean({
      ...(reviewer
        ? fields
        : timesheetOwnerWriteFields(fields, { subjectHasLineManager: input.subjectHasLineManager !== false, managerSigned })),
      ...periodFields,
      userId: typeof stored?.userId === 'string' && stored.userId.trim() ? stored.userId : userId,
      weekStart: dayInstant(input.period.startMs, input.period.startDayKey),
      weekEnd: dayInstant(input.period.endMs, input.period.endDayKey),
    }) as Row
  }

  const reviewFields: Row = reviewer
    ? timesheetEntryReviewWriteFields({
        stored: priorReviews,
        entries: timesheetSheetReviewEntries(next),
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
      entryReviews,
    }
  }

  if (!stored) {
    // One nested map: a merge write never reads a dotted key as a path.
    const nested = reviewIds.length > 0 ? { [TIMESHEET_ENTRY_REVIEWS_FIELD]: Object.fromEntries(reviewIds.map((id) => [id, reviewFields[prefix + id]])) } : {}
    return planned('create', { ...payloadOf(next, Boolean(next.managerSignedAt ?? next.managerSignedAtMs)), ...nested })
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
      entryId,
      before: row(storedReviews[entryId]),
      editedBy: input.writerUserId,
      makingChanges: input.makingChanges === true,
      after: row(reviewFields[prefix + entryId]),
    })
    if (record) undoRecords[`${TIMESHEET_REVIEWER_BOOKING_EDITS_FIELD}.${record.key}`] = record.value
  }

  let set: Row
  let remove: string[] = []
  if (loaded) {
    const write = timesheetChangedFields(payloadOf(loaded, managerSigned), payload)
    set = write.set
    remove = write.remove
    for (const key of Object.keys(periodFields)) if (payload[key] !== undefined && stored[key] === undefined) set[key] = payload[key]
  } else {
    set = changedFirestoreFields(payload, json ? (alignInstants(payload, stored) as Row) : stored)
  }
  if (Object.keys(set).length === 0 && remove.length === 0 && !hasReviews) return { ...nothing, action: 'none', refusal: null, entryReviews }
  return planned('update', { ...set, ...reviewFields, ...undoRecords }, remove)
}
