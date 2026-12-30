/**
 * Timesheet period identity, list status, and sign-off / export write shape.
 *
 * Both apps persist `organizations/{orgId}/settings/timesheet_{userId}_{unixStart}`.
 * Status is not a second enum in a screen: Awaiting / Signed off / Exported come
 * from `timesheetListBucket`. Submit deadline and reminder stay in
 * `timesheetSubmission.ts` — call those, do not rewrite them here.
 *
 * First divergence this locks: web used to treat any signed leftover inside the
 * current pay-run window as that period's sheet, and it wrote `managerSignedAt`
 * without the `approvedAt` alias iOS still reads. After a 1–7 → 1–15 change the
 * platforms then disagreed (signed on web, awaiting on iOS). Period identity is
 * start+end day keys; a historical window is never remapped through the live
 * org setting.
 */

import {
  CANONICAL_TIME_ZONE,
  invoicingPeriod,
  normalizePaymentRunRange,
  organizationIdsMatch,
  type PaymentRunMode,
  type PaymentRunRangeInput,
} from './engine'
import {
  addDaysInZone,
  dateFromDayKeyInZone,
  dayKeyInZone,
  unixStartOfDayInZone,
} from '../orgTime/zoneTime'
import { isPlainCalendarDay } from './dayKeys'
import { calendarInstantMs, doneInstantMs } from './storedInstants'

export const TIMESHEET_DOCUMENT_PREFIX = 'timesheet_'
export const TIMESHEET_SETTINGS_COLLECTION = 'organizations/{orgId}/settings'
export const TIMESHEET_EXPORT_STORAGE_FOLDER = 'timesheetExports'
export const TIMESHEET_SIGNED_AFTER_MS = Date.parse('2020-01-01T00:00:00.000Z')
export const TIMESHEET_INVOICE_EXPORT_LEFTOVER_MS = 60_000

export const TIMESHEET_LIST_BUCKETS = ['awaiting', 'signed', 'exported', 'unsigned'] as const
export type TimesheetListBucket = (typeof TIMESHEET_LIST_BUCKETS)[number]

export const TIMESHEET_DOCUMENT_FIELDS = [
  'userId',
  'weekStart',
  'weekStartKey',
  'weekEnd',
  'weekEndKey',
  'updatedAt',
  'managerNote',
  'operativeSignedAt',
  'operativeSignedByName',
  'operativeSignatureImageBase64',
  'managerSignedAt',
  'managerSignedByName',
  'managerSignedByUserId',
  'managerSignatureImageBase64',
  'approvedAt',
  'approvedByName',
  'exportedAt',
  'expenseEntries',
  'priceWorkEntries',
  'payrollLineReviews',
  'weeklyReportOverride',
] as const

export type TimesheetPeriodIdentity = {
  organizationId: string
  userId: string
  startDayKey: string
  endDayKey: string
}

export type TimesheetPaymentRunWindow = {
  paymentRunMode: PaymentRunMode
  ranges?: readonly PaymentRunRangeInput[] | null
  recurringRunStartDay?: string | null
  recurringRunEndDay?: string | null
}

export type TimesheetPaymentRunPeriod = {
  startDayKey: string
  endDayKey: string
  source: 'current' | 'historical' | 'observed'
}

export type PaymentRunHistoryWindow = TimesheetPaymentRunWindow & {
  recordedAtDayKey: string
}

export type TimesheetStatusFields = {
  operativeSignedAtMs: number | null
  operativeSignedByName: string
  operativeSignatureImageBase64: string
  managerSignedAtMs: number | null
  managerSignedByName: string
  managerSignedByUserId: string
  managerSignatureImageBase64: string
  exportedAtMs: number | null
}

function zoneOf(timeZone?: string | null): string {
  return String(timeZone || '').trim() || CANONICAL_TIME_ZONE
}

function trimmed(value: unknown): string {
  return String(value ?? '').trim()
}

function isDayKey(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
}

/**
 * Firestore Timestamp, Date, ISO string, or epoch seconds/ms → epoch ms. Rulebook 1.166.0 §8: a Timestamp given as JSON
 * (`{ seconds, nanoseconds }` / `{ _seconds, _nanoseconds }`, what the phones pass) keeps its milliseconds, as
 * `documentInstantMs` does; until then it was read as whole seconds, so two signatures in one second read as one. A time
 * past the calendar is its last instant (`doneInstantMs`): signed is signed, exported is exported.
 */
export function timesheetTimestampMs(value: unknown): number | null {
  return doneInstantMs(readTimesheetTimestampMs(value))
}

function readTimesheetTimestampMs(value: unknown): number | null {
  if (value == null || value === '') return null
  if (value instanceof Date) {
    const ms = value.getTime()
    return Number.isNaN(ms) ? null : ms
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e12 ? Math.round(value * 1000) : Math.round(value)
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value)
    return Number.isNaN(ms) ? null : ms
  }
  if (typeof value === 'object') {
    const row = value as { toDate?: () => Date; seconds?: unknown; _seconds?: unknown; nanoseconds?: unknown; _nanoseconds?: unknown }
    if (typeof row.toDate === 'function') {
      try {
        const date = row.toDate()
        if (date instanceof Date && !Number.isNaN(date.getTime())) return date.getTime()
      } catch {
        // Fall through to seconds.
      }
    }
    const seconds = Number(row.seconds ?? row._seconds)
    if (Number.isFinite(seconds)) {
      const nanoseconds = Number(row.nanoseconds ?? row._nanoseconds)
      return Math.round(seconds * 1000) + (Number.isFinite(nanoseconds) ? Math.floor(nanoseconds / 1e6) : 0)
    }
  }
  return null
}

function realSignatureMs(value: unknown): number | null {
  const ms = timesheetTimestampMs(value)
  if (ms == null || ms <= TIMESHEET_SIGNED_AFTER_MS) return null
  return ms
}

/**
 * Document id both apps load and save for a pay-run period.
 * `{unix}` is organisation-zone midnight of `startDayKey`, never the device zone
 * and never an ISO-week Monday unless that Monday is the period start.
 */
export function timesheetDocumentId(userId: string, startDayKey: string, timeZone?: string | null): string {
  const uid = trimmed(userId)
  if (!uid || !isDayKey(startDayKey)) return ''
  const stamp = unixStartOfDayInZone(dateFromDayKeyInZone(startDayKey, zoneOf(timeZone)), zoneOf(timeZone))
  return `${TIMESHEET_DOCUMENT_PREFIX}${uid}_${stamp}`
}

/**
 * Rulebook 1.31.0: the users id a timesheet document id names (`timesheet_{uid}_{unix}`, `timesheetDocumentId`), or
 * '' when the id is not a timesheet id. Used when a stored sheet has no `userId` field (older builds), so it is never
 * dropped from a list that matches sheets to people.
 */
export function timesheetDocumentSubjectId(documentId: unknown): string {
  const id = typeof documentId === 'string' ? documentId.trim() : ''
  if (!id.startsWith(TIMESHEET_DOCUMENT_PREFIX)) return ''
  // 1.55.0: a revision id (`…_rev{N}`, §8) names the same person as the original it corrects.
  const match = /^(.+)_(-?\d+)$/.exec(id.slice(TIMESHEET_DOCUMENT_PREFIX.length).replace(/_rev[1-9]\d?$/, ''))
  return match ? match[1] : ''
}

export function timesheetPeriodKey(period: Pick<TimesheetPeriodIdentity, 'startDayKey' | 'endDayKey'>): string {
  return `${period.startDayKey}|${period.endDayKey}`
}

export function timesheetPeriodFromInvoicing(
  input: TimesheetPaymentRunWindow & { referenceDayKey: string; timeZone?: string | null }
): { startDayKey: string; endDayKey: string } {
  const timeZone = zoneOf(input.timeZone)
  const reference = dateFromDayKeyInZone(input.referenceDayKey, timeZone)
  return invoicingPeriod({
    referenceIso: reference.toISOString(),
    timeZone,
    paymentRunMode: input.paymentRunMode,
    ranges: input.ranges,
    recurringRunStartDay: input.recurringRunStartDay,
    recurringRunEndDay: input.recurringRunEndDay,
  })
}

export function timesheetPeriodContainsDay(
  period: Pick<TimesheetPeriodIdentity, 'startDayKey' | 'endDayKey'>,
  dayKey: string
): boolean {
  if (!isDayKey(period.startDayKey) || !isDayKey(period.endDayKey) || !isDayKey(dayKey)) return false
  return dayKey >= period.startDayKey && dayKey <= period.endDayKey
}

/**
 * Stored start+end win. A leftover start-only row matches the live period only
 * when its start is that period's start — it is never remapped onto a wider
 * window after a 1–7 → 1–15 (or recurring ↔ date-range) change.
 */
export function resolveTimesheetPeriod(input: {
  storedStartDayKey: string
  storedEndDayKey?: string | null
  currentPeriod: { startDayKey: string; endDayKey: string }
}): { startDayKey: string; endDayKey: string } {
  const start = trimmed(input.storedStartDayKey)
  const end = trimmed(input.storedEndDayKey)
  if (isDayKey(start) && isDayKey(end)) return { startDayKey: start, endDayKey: end }
  if (isDayKey(start) && start === input.currentPeriod.startDayKey) return { ...input.currentPeriod }
  if (isDayKey(start)) return { startDayKey: start, endDayKey: start }
  return { ...input.currentPeriod }
}

export function timesheetPeriodMatches(
  stored: { startDayKey: string; endDayKey?: string | null },
  period: { startDayKey: string; endDayKey: string }
): boolean {
  const start = trimmed(stored.startDayKey)
  const end = trimmed(stored.endDayKey)
  if (start !== period.startDayKey) return false
  if (isDayKey(end)) return end === period.endDayKey
  return true
}

export function timesheetBelongsToOrganization(
  storedOrganizationId: string | null | undefined,
  organizationId: string
): boolean {
  return organizationIdsMatch(storedOrganizationId, organizationId)
}

export function isTimesheetOperativeSigned(fields: Pick<
  TimesheetStatusFields,
  'operativeSignedAtMs' | 'operativeSignedByName' | 'operativeSignatureImageBase64'
>): boolean {
  if (fields.operativeSignedAtMs == null || fields.operativeSignedAtMs <= TIMESHEET_SIGNED_AFTER_MS) return false
  return Boolean(trimmed(fields.operativeSignedByName) || trimmed(fields.operativeSignatureImageBase64))
}

export function timesheetRequiresManagerCounterSign(hasLineManager: boolean): boolean {
  return hasLineManager === true
}

export function isTimesheetManagerSigned(fields: Pick<TimesheetStatusFields, 'managerSignedAtMs'>): boolean {
  return fields.managerSignedAtMs != null && fields.managerSignedAtMs > TIMESHEET_SIGNED_AFTER_MS
}

export function isTimesheetFullySigned(fields: TimesheetStatusFields, hasLineManager: boolean): boolean {
  if (!isTimesheetOperativeSigned(fields)) return false
  if (timesheetRequiresManagerCounterSign(hasLineManager)) return isTimesheetManagerSigned(fields)
  return true
}

export function isTimesheetAwaitingSignOff(fields: TimesheetStatusFields, hasLineManager: boolean): boolean {
  return (
    timesheetRequiresManagerCounterSign(hasLineManager) &&
    isTimesheetOperativeSigned(fields) &&
    !isTimesheetManagerSigned(fields)
  )
}

/**
 * Generate Invoice must not set `exportedAt`. Email and export does.
 * A leftover web build copied `invoiceGeneratedAt` onto `exportedAt` within a
 * minute — that is not an export.
 */
export function resolveTimesheetExportedAtMs(data: Record<string, unknown>): number | null {
  const exportedAt = realSignatureMs(data.exportedAt)
  if (exportedAt == null) return null
  const invoiceGeneratedAt = readTimesheetTimestampMs(data.invoiceGeneratedAt)
  if (
    invoiceGeneratedAt != null &&
    Math.abs((readTimesheetTimestampMs(data.exportedAt) ?? exportedAt) - invoiceGeneratedAt) <= TIMESHEET_INVOICE_EXPORT_LEFTOVER_MS
  ) {
    return null
  }
  return exportedAt
}

/**
 * Exported, so no signature on the sheet moves again: `resolveTimesheetExportedAtMs`, the test the security rules' freeze
 * uses (1.54.1). An `exportedAt` an older web build left within a minute of `invoiceGeneratedAt` is not an export: give the
 * stored sheet as it is, or the time already read that way (`exportedAt` / `exportedAtMs` null). `exportedAtStored` alone
 * says only that something is stored there, so it is not asked.
 */
export const timesheetSignaturesFrozen = (sheet: Record<string, unknown> | null | undefined): boolean =>
  sheet != null &&
  (resolveTimesheetExportedAtMs(sheet) != null ||
    resolveTimesheetExportedAtMs({ exportedAt: sheet.exportedAtMs, invoiceGeneratedAt: sheet.invoiceGeneratedAt }) != null)

/**
 * Rulebook 1.71.0 (owner decision 23 Nov, issue 22A): whether a reviewer is offered the line actions (✓ approve,
 * ✕ decline, ⚙ edit hours) on a timesheet — on its labour lines, price work, expenses and late extras. Never once
 * the sheet is exported (`resolveTimesheetExportedAtMs`, the test the security rules' lock-all uses, 1.54.1): an
 * exported sheet is frozen, so an action there could only be refused ("Missing or insufficient permissions").
 * Corrections go through a revision (1.55.0). The other conditions (the viewer reviews this person, the person's
 * signature) stay the app's.
 */
export function timesheetLineReviewActionsAllowed(sheet: Record<string, unknown> | null | undefined): boolean {
  if (!sheet) return true
  return resolveTimesheetExportedAtMs(sheet) == null
}

export function isTimesheetExported(fields: Pick<TimesheetStatusFields, 'exportedAtMs'>): boolean {
  return fields.exportedAtMs != null && fields.exportedAtMs > TIMESHEET_SIGNED_AFTER_MS
}

/**
 * Awaiting / Signed off / Exported. Rulebook 1.47.0 §8: pass the sheet's `signedTimesheetBookingChanges` as `change`
 * — a reopened sheet waiting for the person reads `unsigned` (back with them to sign again), one waiting for the line
 * manager `awaiting` (counter-sign again); an exported sheet stays `exported` whatever its bookings say. Without
 * `change` the result is exactly as before 1.47.0.
 */
export function timesheetListBucket(
  fields: TimesheetStatusFields,
  hasLineManager: boolean,
  change?: { reopened?: boolean | null; waitingFor?: 'person' | 'lineManager' | null } | null
): TimesheetListBucket {
  if (isTimesheetExported(fields)) return 'exported'
  if (change?.reopened === true && isTimesheetOperativeSigned(fields)) {
    return change.waitingFor === 'lineManager' && hasLineManager ? 'awaiting' : 'unsigned'
  }
  if (isTimesheetFullySigned(fields, hasLineManager)) return 'signed'
  if (isTimesheetAwaitingSignOff(fields, hasLineManager)) return 'awaiting'
  return 'unsigned'
}

export function parseTimesheetStatusFields(data: Record<string, unknown> | null | undefined): TimesheetStatusFields {
  const row = data && typeof data === 'object' ? data : {}
  const managerSignedAtMs = realSignatureMs(row.managerSignedAt) ?? realSignatureMs(row.approvedAt)
  return {
    operativeSignedAtMs: realSignatureMs(row.operativeSignedAt),
    operativeSignedByName: trimmed(row.operativeSignedByName),
    operativeSignatureImageBase64: trimmed(row.operativeSignatureImageBase64),
    managerSignedAtMs,
    managerSignedByName: trimmed(row.managerSignedByName) || trimmed(row.approvedByName),
    managerSignedByUserId: trimmed(row.managerSignedByUserId),
    managerSignatureImageBase64: trimmed(row.managerSignatureImageBase64),
    exportedAtMs: resolveTimesheetExportedAtMs(row),
  }
}

/**
 * Rulebook 1.139.0: how the status builders below are written. The `…Ms` keys are what the iPhone maps to its own
 * Timestamps; `set` is the same fields under the names the document stores, with epoch ms at `timestampFields` (write
 * each as the SDK Timestamp). `serverTimestampFields` are written as the SDK's server time and are never in `set`.
 */
export type TimesheetStoredWrite = {
  set: Record<string, unknown>
  timestampFields: string[]
  serverTimestampFields: string[]
}

function withStoredWrite(fields: Record<string, unknown>): Record<string, unknown> & TimesheetStoredWrite {
  const timestampFields: string[] = []
  const set: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(fields)) {
    const name = key.endsWith('AtMs') ? key.slice(0, -2) : key
    set[name] = value
    if (name !== key && value != null) timestampFields.push(name)
  }
  return { ...fields, set, timestampFields, serverTimestampFields: ['updatedAt'] }
}

/**
 * Fields both apps persist when someone signs. Manager sign dual-writes
 * `approvedAt` / `approvedByName` so a reader that still decodes the alias
 * agrees with `managerSignedAt`.
 */
export function timesheetSignOffWriteFields(input: {
  role: 'operative' | 'manager'
  signedAtMs: number
  signedByName: string
  signedByUserId?: string
  signatureImageBase64?: string
}): Record<string, unknown> & TimesheetStoredWrite {
  const signedAtMs = Number(input.signedAtMs)
  const name = trimmed(input.signedByName)
  const signature = trimmed(input.signatureImageBase64)
  if (input.role === 'operative') {
    return withStoredWrite({
      operativeSignedAtMs: signedAtMs,
      operativeSignedByName: name,
      operativeSignatureImageBase64: signature,
    })
  }
  return withStoredWrite({
    managerSignedAtMs: signedAtMs,
    managerSignedByName: name,
    managerSignedByUserId: trimmed(input.signedByUserId),
    managerSignatureImageBase64: signature,
    approvedAtMs: signedAtMs,
    approvedByName: name,
  })
}

export function timesheetExportWriteFields(exportedAtMs: number): Record<string, unknown> & TimesheetStoredWrite {
  return withStoredWrite({ exportedAtMs: Number(exportedAtMs) })
}

export function timesheetPeriodWriteFields(input: {
  userId: string
  startDayKey: string
  endDayKey: string
}): Record<string, unknown> {
  return {
    userId: trimmed(input.userId),
    weekStartKey: trimmed(input.startDayKey),
    weekEndKey: trimmed(input.endDayKey),
  }
}

/**
 * Rulebook 1.166.0 §16: a person's name as it goes into a file name. `/ \ : ? % * | < > "` each become "-" (the email
 * function refuses a file name with `/`, `\` or `"`, and a `/` in a Storage path is another folder). Everything else,
 * spaces too, stays as it is.
 */
export function fileNameSafeText(value: unknown): string {
  return String(value ?? '').replace(/[/\\:?%*|<>"]/g, '-')
}

/**
 * Rulebook 1.201.0 §16: a file name of at most `max` characters that keeps its ending (".pdf"), without which nothing
 * opens the file. A cut never leaves half of a two-part character (an emoji) behind; a name that fits stays as it is.
 */
export function fileNameWithin(name: string, max: number): string {
  if (name.length <= max) return name
  const dot = name.lastIndexOf('.')
  const ending = dot > 0 && name.length - dot <= 10 ? name.slice(dot) : ''
  const base = name.slice(0, Math.max(0, Math.min(dot > 0 && ending ? dot : name.length, max - ending.length)))
  return `${base.replace(/[\ud800-\udbff]$/, '').trimEnd()}${ending}`
}

/**
 * The Storage object of one exported timesheet PDF: `organizations/{orgId}/timesheetExports/{uid}_{stamp}_{file}`.
 *
 * Rulebook 1.54.1 (§8, §24): the export is an invoice (rates and pay), so the Storage rules let only admins of the
 * organisation and the staff member who exported it read it; the exporter is named by their Auth uid at the front of
 * the object name (`uploaderUid`). Without a usable uid (blank, or one with `/` or `_`) the name is the pre-1.54.1
 * `{stamp}_{file}`, which only admins read. Two dots in a row become one and an empty name "timesheet.pdf" (1.201.0): the
 * apps refuse to open a path with "..".
 */
export function timesheetExportStoragePath(
  organizationId: string,
  fileName: string,
  stampSeconds: number,
  uploaderUid?: string | null
): string {
  const org = trimmed(organizationId)
  const safe = fileNameSafeText(trimmed(fileName) || 'timesheet.pdf').replace(/\s+/g, '_').replace(/\.{2,}/g, '.')
  const stamp = Math.max(0, Math.floor(Number(stampSeconds) || 0))
  const uid = trimmed(uploaderUid ?? '')
  const prefix = uid && !/[/_\s]/.test(uid) ? `${uid}_` : ''
  return `organizations/${org}/${TIMESHEET_EXPORT_STORAGE_FOLDER}/${prefix}${stamp}_${safe}`
}

export function timesheetStatusWriteFields(fields: TimesheetStatusFields): Record<string, unknown> & TimesheetStoredWrite {
  const managerMs = fields.managerSignedAtMs
  return withStoredWrite({
    operativeSignedAtMs: fields.operativeSignedAtMs,
    operativeSignedByName: trimmed(fields.operativeSignedByName),
    operativeSignatureImageBase64: trimmed(fields.operativeSignatureImageBase64),
    managerSignedAtMs: managerMs,
    managerSignedByName: trimmed(fields.managerSignedByName),
    managerSignedByUserId: trimmed(fields.managerSignedByUserId),
    managerSignatureImageBase64: trimmed(fields.managerSignatureImageBase64),
    approvedAtMs: managerMs,
    approvedByName: trimmed(fields.managerSignedByName),
    exportedAtMs: fields.exportedAtMs,
  })
}

/**
 * Rulebook 1.55.0 §8: a stored version is signed off — the line manager counter-signed (`managerSignedAt` /
 * `approvedAt`), or a self-signed person signed with the signed snapshot written. The weekly report and Payrun Snapshot
 * read it through `timesheetRevisionReportState`.
 */
export function timesheetVersionSignedOff(data: Record<string, unknown> | null | undefined): boolean {
  const row = data && typeof data === 'object' ? data : {}
  const snapshot = row.weeklyReportOverride != null && typeof row.weeklyReportOverride === 'object'
  return realSignatureMs(row.managerSignedAt) != null || realSignatureMs(row.approvedAt) != null || (realSignatureMs(row.operativeSignedAt) != null && snapshot)
}

/** A version reference read from a document id: the original's id and the revision number (0 = the original). */
export type TimesheetVersionRef = { documentId: string; baseDocumentId: string; revision: number }

/**
 * Rulebook 1.55.0 §8: `timesheet_{uid}_{stamp}` → revision 0; `timesheet_{uid}_{stamp}_rev3` → revision 3 of
 * `timesheet_{uid}_{stamp}`. Null when the id is not a timesheet id, or ends in a revision suffix that is not 1–99
 * written without a leading zero (`_rev0`, `_rev01`, `_rev100`) — such an id is neither an original nor a revision.
 */
export function parseTimesheetRevisionDocId(documentId: unknown): TimesheetVersionRef | null {
  const id = trimmed(documentId)
  if (!id.startsWith(TIMESHEET_DOCUMENT_PREFIX)) return null
  const suffix = /^(.+)_rev(\d+)$/.exec(id)
  if (!suffix) return { documentId: id, baseDocumentId: id, revision: 0 }
  if (!/^[1-9]\d?$/.test(suffix[2]) || !suffix[1].startsWith(TIMESHEET_DOCUMENT_PREFIX)) return null
  return { documentId: id, baseDocumentId: suffix[1], revision: Number(suffix[2]) }
}

export type TimesheetPeriodCandidateRow = {
  startDayKey: string
  endDayKey?: string | null
  hasActivity?: boolean
  /** 1.55.0: the stored document id, so revisions (`…_rev{N}`, §8) of one sheet are read as one row. */
  documentId?: string | null
}

/**
 * 1.55.0 §8: of the rows that are versions of one sheet (an original and its `…_rev{N}` revisions), only the latest
 * version stays a candidate — lists, the period page, the weekly report and the Payrun Snapshot all read it (owner
 * decision 16 Nov, J4: whether it counts as approved is `timesheetRevisionReportState`). Rows without a document id, and
 * sheets without revisions, are untouched.
 */
function versionCandidateIndexes(rows: readonly TimesheetPeriodCandidateRow[]): Set<number> {
  const keep = new Set<number>()
  const chains = new Map<string, Array<{ index: number; revision: number }>>()
  rows.forEach((row, index) => {
    const ref = parseTimesheetRevisionDocId(row.documentId)
    if (!ref) {
      keep.add(index)
      return
    }
    const chain = chains.get(ref.baseDocumentId) ?? []
    chain.push({ index, revision: ref.revision })
    chains.set(ref.baseDocumentId, chain)
  })
  for (const chain of chains.values()) {
    chain.sort((a, b) => a.revision - b.revision)
    keep.add(chain[chain.length - 1].index)
  }
  return keep
}

/**
 * Which stored row is this pay-run period. Exact start+end wins. A start-only
 * leftover matches only the period that still starts on that day. A sheet whose
 * stored end disagrees (historical 1–7 vs live 1–15) is never promoted.
 * 1.55.0: rows that are versions of one sheet count as one row — the latest version.
 */
export function pickTimesheetRowForPeriod(
  rows: readonly TimesheetPeriodCandidateRow[],
  period: { startDayKey: string; endDayKey: string }
): number {
  if (rows.length === 0) return -1
  const candidates = versionCandidateIndexes(rows)
  const exact: number[] = []
  const startOnly: number[] = []
  for (let index = 0; index < rows.length; index += 1) {
    if (!candidates.has(index)) continue
    const row = rows[index]
    if (trimmed(row.startDayKey) !== period.startDayKey) continue
    const end = trimmed(row.endDayKey)
    if (isDayKey(end)) {
      if (end === period.endDayKey) exact.push(index)
      continue
    }
    startOnly.push(index)
  }
  const withActivity = (indexes: number[]) => indexes.find((index) => rows[index]?.hasActivity === true)
  return withActivity(exact) ?? exact[0] ?? withActivity(startOnly) ?? startOnly[0] ?? -1
}

function paymentRunWindowFingerprint(window: TimesheetPaymentRunWindow): string {
  if (String(window.paymentRunMode || '') === 'recurring_timeframe') {
    return `recurring:${trimmed(window.recurringRunStartDay).toLowerCase() || 'monday'}:${trimmed(window.recurringRunEndDay).toLowerCase() || 'sunday'}`
  }
  const ranges = (window.ranges ?? [])
    .map((row) => normalizePaymentRunRange(row))
    .filter((row): row is { startDay: number; endDay: number } => row != null)
    .map((row) => `${row.startDay}-${row.endDay}`)
  return `dates:${ranges.join('|')}`
}

export function paymentRunHistoryAfterChange(input: {
  previous: TimesheetPaymentRunWindow
  next: TimesheetPaymentRunWindow
  existingHistory?: readonly PaymentRunHistoryWindow[] | null
  recordedAtDayKey: string
}): PaymentRunHistoryWindow[] {
  const existing = [...(input.existingHistory ?? [])]
  if (paymentRunWindowFingerprint(input.previous) === paymentRunWindowFingerprint(input.next)) {
    return existing
  }
  const snapshot: PaymentRunHistoryWindow = {
    paymentRunMode: input.previous.paymentRunMode === 'recurring_timeframe' ? 'recurring_timeframe' : 'date_ranges',
    ranges: (input.previous.ranges ?? [])
      .map((row) => normalizePaymentRunRange(row))
      .filter((row): row is { startDay: number; endDay: number } => row != null),
    recurringRunStartDay: trimmed(input.previous.recurringRunStartDay) || 'monday',
    recurringRunEndDay: trimmed(input.previous.recurringRunEndDay) || 'sunday',
    recordedAtDayKey: trimmed(input.recordedAtDayKey),
  }
  // 1.201.0: a setting that was used twice is kept twice, each with the day it ended. Back and forth on one day adds nothing.
  const fingerprint = paymentRunWindowFingerprint(snapshot)
  const known = existing.some((row) => row.recordedAtDayKey === snapshot.recordedAtDayKey && paymentRunWindowFingerprint(row) === fingerprint)
  return (known ? existing : [snapshot, ...existing]).slice(0, 24)
}

/**
 * 1.200.0: how many days before the start of a payment run lies a day of the run before it: a whole week for a weekly
 * run (one of fewer than seven days leaves the day before on no run), one day for date ranges.
 */
export function paymentRunStepBackDays(paymentRunMode: string | null | undefined): number {
  return paymentRunMode === 'recurring_timeframe' ? 7 : 1
}

export function timesheetPaymentRunPeriodsFromWindow(input: TimesheetPaymentRunWindow & {
  referenceDayKey: string
  lookbackCount?: number
  includeCurrent?: boolean
  timeZone?: string | null
}): Array<{ startDayKey: string; endDayKey: string }> {
  const timeZone = zoneOf(input.timeZone)
  const lookback = Math.max(0, Math.min(Number(input.lookbackCount) || 0, 240))
  const current = timesheetPeriodFromInvoicing(input)
  const periods: Array<{ startDayKey: string; endDayKey: string }> = input.includeCurrent === false ? [] : [current]
  let cursor = current.startDayKey
  const back = paymentRunStepBackDays(input.paymentRunMode)
  const runBefore = (days: number) =>
    invoicingPeriod({
      referenceIso: addDaysInZone(dateFromDayKeyInZone(cursor, timeZone), -days, timeZone).toISOString(),
      timeZone,
      paymentRunMode: input.paymentRunMode,
      ranges: input.ranges,
      recurringRunStartDay: input.recurringRunStartDay,
      recurringRunEndDay: input.recurringRunEndDay,
    })
  for (let step = 0; step < lookback; step += 1) {
    let previous = runBefore(back)
    // 1.201.0: a day between two date ranges reads as the later range, so go back to a day of the run before it.
    for (let days = back + 1; previous.startDayKey >= cursor && days <= 31; days += 1) previous = runBefore(days)
    if (previous.startDayKey >= cursor) break
    periods.push(previous)
    cursor = previous.startDayKey
  }
  return periods
}

/**
 * Payment runs a timesheet picker may show: live settings, snapshots kept when
 * the window/mode changed, and start+end pairs already stored on timesheet docs.
 * A 1–7 historical run stays selectable after payroll becomes 1–15 or 1–5.
 *
 * 1.201.0: every setting lists the runs of its own time only. An earlier setting: its runs that had ended before the day
 * it was changed (`recordedAtDayKey`). The setting after it: from the first run that holds a day no ended run held. So no
 * day is left out, and old runs do not go on beside the new ones. A setting that was changed again on the same day never
 * counted. A run somebody has a stored sheet for always stays. Give one person's stored sheets as `observedPeriods`;
 * stored runs of several people all stay.
 *
 * 1.204.0: a day stands on one run only, so nobody signs it, or is paid for it, twice. In this order: stored runs, whole;
 * the ended runs of the earlier settings, oldest setting first; the present setting; runs that had ended before their own
 * setting began (one that was only tried); a snapshot without a day (older data). A run is left with the days no run
 * before it holds: its last days after a change, or two runs around a stored one.
 */
export function selectableTimesheetPaymentRunPeriods(input: {
  current: TimesheetPaymentRunWindow
  historicalWindows?: readonly PaymentRunHistoryWindow[] | null
  observedPeriods?: ReadonlyArray<{ startDayKey: string; endDayKey: string }> | null
  referenceDayKey: string
  lookbackCount?: number
  timeZone?: string | null
}): TimesheetPaymentRunPeriod[] {
  return paymentRunsListed(input).listed
}

/** `startOnly`: the stored runs of one day that are sheets without a last day, not runs of one day (`paymentRunsListed`). */
function paymentRunsListed(input: Parameters<typeof selectableTimesheetPaymentRunPeriods>[0]): {
  listed: TimesheetPaymentRunPeriod[]
  startOnly: Set<string>
} {
  const lookbackCount = input.lookbackCount ?? 120
  const timeZone = zoneOf(input.timeZone)
  const today = input.referenceDayKey
  // Asked for days in the past (a report), the runs soon after them count too: a day is on the run it is on today.
  const settledOn = dayKeyAfter(today, SETTLED_AFTER_DAYS, timeZone)
  const generated = (window: TimesheetPaymentRunWindow, until: string) => {
    const runs = timesheetPaymentRunPeriodsFromWindow({ ...window, referenceDayKey: until < today ? until : today, lookbackCount, timeZone })
    if (until <= today) return runs
    const known = new Set(runs.map(timesheetPeriodKey))
    const later = window.paymentRunMode === 'recurring_timeframe' ? Math.ceil(SETTLED_AFTER_DAYS / 7) : 4 * (window.ranges?.length || 2)
    return [...timesheetPaymentRunPeriodsFromWindow({ ...window, referenceDayKey: until, lookbackCount: later, timeZone })
      .filter((run) => run.startDayKey > today && !known.has(timesheetPeriodKey(run))), ...runs]
  }
  // Oldest change first (the history is stored newest first, also within one day). `coveredTo`: the last day of the last
  // run that had ended under the settings before. `beganOn`: the day the run's own setting began ('' when not known).
  let coveredTo = ''
  let beganOn = ''
  const ended: TimesheetPaymentRunPeriod[] = []
  const leftOver: TimesheetPaymentRunPeriod[] = []
  const undated: TimesheetPaymentRunPeriod[] = []
  /** The last days of a setting changed again on the same day: its runs do not count, but a sheet may have been begun. */
  const triedLastDays: string[] = []
  const windows = [...(input.historicalWindows ?? [])]
    .reverse()
    .sort((left, right) => changeDayOf(left).localeCompare(changeDayOf(right)))
  for (const window of windows) {
    const changedOn = changeDayOf(window)
    const runs = generated(window, !changedOn ? today : changedOn < settledOn ? changedOn : settledOn).map((run) => ({ ...run, source: 'historical' as const }))
    if (changedOn && changedOn === beganOn) {
      triedLastDays.push(...runs.map((run) => run.endDayKey))
      continue
    }
    if (!changedOn) undated.push(...runs)
    const own = changedOn ? runs.filter((run) => run.endDayKey < changedOn && run.endDayKey > coveredTo) : []
    for (const run of own) {
      ;(beganOn && run.endDayKey < beganOn ? leftOver : ended).push(run)
      if (run.endDayKey > coveredTo) coveredTo = run.endDayKey
    }
    beganOn = changedOn
  }
  const present = generated(input.current, settledOn)
    .filter((run) => run.endDayKey > coveredTo)
    .map((run) => ({ ...run, source: 'current' as const }))
  const upcoming = new Set(timesheetPaymentRunPeriodsFromWindow({ ...input.current, referenceDayKey: today, lookbackCount: 0, timeZone }).map(timesheetPeriodKey))
  // 1.204.0: one run for each day, in this order. `leftOver`: runs that had ended before their own setting began, for the
  // days no other run holds.
  const inOrder = [
    ...ended,
    ...present.filter((run) => !beganOn || run.endDayKey >= beganOn),
    ...leftOver,
    ...present.filter((run) => beganOn && run.endDayKey < beganOn),
    ...undated,
  ].filter((run) => isDayKey(run.startDayKey) && isDayKey(run.endDayKey))

  const stored = new Map<string, TimesheetPaymentRunPeriod>()
  for (const { startDayKey, endDayKey } of input.observedPeriods ?? []) {
    if (isDayKey(startDayKey) && isDayKey(endDayKey)) stored.set(`${startDayKey}|${endDayKey}`, { startDayKey, endDayKey, source: 'observed' })
  }
  // A stored run of one day is the last day of a run that began on days another run had, or a sheet stored without its last
  // day (`resolveTimesheetPeriod`), which no run gives way to.
  const lastDays = new Set([...inOrder.map((run) => run.endDayKey), ...triedLastDays])
  const startOnly = new Set([...stored.values()].filter((run) => run.endDayKey <= run.startDayKey && !lastDays.has(run.endDayKey)).map(timesheetPeriodKey))
  const held: Array<{ startDayKey: string; endDayKey: string }> = [...stored.values()].filter((run) => !startOnly.has(timesheetPeriodKey(run)))
  const result = new Map<string, TimesheetPaymentRunPeriod>(stored)
  for (const run of inOrder) {
    const key = timesheetPeriodKey(run)
    if (stored.has(key)) result.set(key, run)
    for (const days of stored.has(key) ? [] : stretchesOnNoRun(run, held, timeZone)) {
      held.push(days)
      // Not listed before its first day, save the coming run when today is on none.
      if (days.startDayKey > today && !upcoming.has(timesheetPeriodKey(days))) continue
      result.set(timesheetPeriodKey(days), { ...days, source: run.source })
    }
  }
  const listed = [...result.values()].sort((left, right) => {
    if (left.startDayKey !== right.startDayKey) return right.startDayKey.localeCompare(left.startDayKey)
    return right.endDayKey.localeCompare(left.endDayKey)
  })
  return { listed, startOnly }
}

/** 1.201.0 §7: whether every day of a run stands on other runs, given the runs of the person's signed sheets. */
export function signedRunsHoldRun(
  run: { startDayKey: string; endDayKey: string },
  signedRuns: ReadonlyArray<{ startDayKey: string; endDayKey: string }>,
  timeZone: string
): boolean {
  return !firstDayOnNoRun(run, signedRuns.filter((other) => timesheetPeriodKey(other) !== timesheetPeriodKey(run)), timeZone)
}

/**
 * 1.201.0: the payment runs of one person that touch a range of days, oldest first: the runs of
 * `selectableTimesheetPaymentRunPeriods`, for the Weekly report and the Payrun Snapshot. `storedRuns`: the runs of the
 * person's stored sheets (a sheet stored without its last day is left out). A run nobody stored a sheet for is left out
 * where the stored runs hold all its days.
 */
export function timesheetPaymentRunsInRange(input: {
  range: { startDayKey: string; endDayKey: string }
  current: TimesheetPaymentRunWindow
  historicalWindows?: readonly PaymentRunHistoryWindow[] | null
  storedRuns?: ReadonlyArray<{ startDayKey: string; endDayKey: string }> | null
  timeZone?: string | null
}): Array<{ startDayKey: string; endDayKey: string }> {
  const { startDayKey, endDayKey } = input.range
  if (!isDayKey(startDayKey) || !isDayKey(endDayKey) || endDayKey < startDayKey) return []
  const stored = (input.storedRuns ?? []).filter((run) => isDayKey(run.startDayKey) && isDayKey(run.endDayKey) && run.endDayKey >= run.startDayKey)
  const storedKeys = new Set(stored.map(timesheetPeriodKey))
  const weeks = Math.ceil((Date.parse(endDayKey) - Date.parse(startDayKey)) / (7 * 86_400_000))
  const { listed, startOnly } = paymentRunsListed({
    current: input.current,
    historicalWindows: input.historicalWindows,
    observedPeriods: stored,
    referenceDayKey: endDayKey,
    lookbackCount: weeks + 3,
    timeZone: input.timeZone,
  })
  return listed
    // A sheet without its last day is the sheet of the run that begins on its day; with no such run its one day stands.
    .filter((run) => !startOnly.has(timesheetPeriodKey(run)) || !listed.some((other) => other.startDayKey === run.startDayKey && other.endDayKey > run.endDayKey))
    .filter((run) => run.endDayKey >= startDayKey && run.startDayKey <= endDayKey)
    .filter((run) => storedKeys.has(timesheetPeriodKey(run)) || firstDayOnNoRun(run, stored, zoneOf(input.timeZone)) !== '')
    .map((run) => ({ startDayKey: run.startDayKey, endDayKey: run.endDayKey }))
    .reverse()
}

function dayKeyAfter(dayKey: string, days: number, timeZone: string): string {
  return dayKeyInZone(addDaysInZone(dateFromDayKeyInZone(dayKey, timeZone), days, timeZone), timeZone)
}

/** The first day of `run` that none of `runs` holds; '' when they hold every day of it. */
function firstDayOnNoRun(
  run: { startDayKey: string; endDayKey: string },
  runs: ReadonlyArray<{ startDayKey: string; endDayKey: string }>,
  timeZone: string
): string {
  let day = run.startDayKey
  while (day <= run.endDayKey) {
    let heldTo = ''
    for (const row of runs) if (row.startDayKey <= day && row.endDayKey >= day && row.endDayKey > heldTo) heldTo = row.endDayKey
    if (!heldTo) return day
    day = dayKeyAfter(heldTo, 1, timeZone)
  }
  return ''
}

/** 1.204.0: how far after the days asked for the ended runs of earlier settings are looked at. */
const SETTLED_AFTER_DAYS = 98

/** The stretches of days of `run` that none of `runs` holds, oldest first: `run` itself when they share no day. */
function stretchesOnNoRun(
  run: { startDayKey: string; endDayKey: string },
  runs: ReadonlyArray<{ startDayKey: string; endDayKey: string }>,
  timeZone: string
): Array<{ startDayKey: string; endDayKey: string }> {
  const near = runs.filter((row) => row.startDayKey <= run.endDayKey && row.endDayKey >= run.startDayKey)
  if (near.length === 0) return [{ startDayKey: run.startDayKey, endDayKey: run.endDayKey }]
  const out: Array<{ startDayKey: string; endDayKey: string }> = []
  let startDayKey = firstDayOnNoRun(run, near, timeZone)
  while (startDayKey) {
    const from = startDayKey
    const nextRun = near.map((row) => row.startDayKey).filter((day) => day > from).sort()[0]
    if (!nextRun) return [...out, { startDayKey: from, endDayKey: run.endDayKey }]
    out.push({ startDayKey: from, endDayKey: dayKeyAfter(nextRun, -1, timeZone) })
    startDayKey = firstDayOnNoRun({ startDayKey: nextRun, endDayKey: run.endDayKey }, near, timeZone)
  }
  return out
}

/** The day an earlier setting was changed; '' when it was not kept. */
function changeDayOf(window: PaymentRunHistoryWindow): string {
  const dayKey = trimmed(window.recordedAtDayKey)
  return isDayKey(dayKey) ? dayKey : ''
}

export function parsePaymentRunHistory(raw: unknown): PaymentRunHistoryWindow[] {
  if (!Array.isArray(raw)) return []
  const rows: PaymentRunHistoryWindow[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const data = entry as Record<string, unknown>
    const mode = String(data.paymentRunMode || '') === 'recurring_timeframe' ? 'recurring_timeframe' : 'date_ranges'
    const rangeRows = Array.isArray(data.paymentRunDateRanges)
      ? data.paymentRunDateRanges
      : Array.isArray(data.ranges)
        ? data.ranges
        : []
    const ranges = rangeRows
      .map((row) => normalizePaymentRunRange((row || {}) as PaymentRunRangeInput))
      .filter((row): row is { startDay: number; endDay: number } => row != null)
    const recordedAtDayKey = trimmed(data.recordedAtDayKey)
    rows.push({
      paymentRunMode: mode,
      ranges,
      recurringRunStartDay: trimmed(data.recurringRunStartDay) || 'monday',
      recurringRunEndDay: trimmed(data.recurringRunEndDay) || 'sunday',
      recordedAtDayKey: isDayKey(recordedAtDayKey) ? recordedAtDayKey : '',
    })
  }
  return rows
}

export function paymentRunHistoryToFirestore(history: readonly PaymentRunHistoryWindow[]): Record<string, unknown>[] {
  return history.map((window) => ({
    paymentRunMode: window.paymentRunMode,
    paymentRunDateRanges: (window.ranges ?? []).map((range) => {
      const normalized = normalizePaymentRunRange(range) ?? { startDay: 0, endDay: 0 }
      return {
        startDay: normalized.startDay,
        endDay: normalized.endDay,
        startDate: normalized.startDay,
        endDate: normalized.endDay,
      }
    }),
    recurringRunStartDay: window.recurringRunStartDay || 'monday',
    recurringRunEndDay: window.recurringRunEndDay || 'sunday',
    recordedAtDayKey: window.recordedAtDayKey,
  }))
}

/** Calendar day of a stored `weekStart` in the organisation zone; a plain "2026-10-12" is that day (1.166.0). */
export function timesheetStoredStartDayKey(weekStart: unknown, timeZone?: string | null): string {
  if (typeof weekStart === 'string' && isPlainCalendarDay(weekStart.trim())) return weekStart.trim()
  const ms = calendarInstantMs(readTimesheetTimestampMs(weekStart))
  if (ms == null) return ''
  return dayKeyInZone(new Date(ms), zoneOf(timeZone))
}
