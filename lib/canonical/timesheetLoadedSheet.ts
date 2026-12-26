/**
 * Rulebook 1.55.0 / 1.47.0 §8, moved unchanged from web `lib/timesheets/timesheetStorage.ts` (P542): a stored timesheet
 * document (`settings/timesheet_*`) as every app holds it once read — the sign-off fields, the entries and late extras
 * (`parseTimesheetEntries`, `parseTimesheetLateExtras`), the reviews, the signed copy, what the person signed, the
 * reviewer's own booking edits and the server's pay-change marker. Plain JSON out: every instant is an ISO-8601 UTC
 * string, which every rule that takes a sheet reads. Nothing is decided here and nothing is ever written from it.
 */

import { zoneOrLondon } from './dayKeys'
import { documentInstantMs } from './peopleDocuments'
import { parseTimesheetEntryReviews } from './timesheetEntryReviews'
import { TIMESHEET_LATE_EXTRAS_FIELD, parseTimesheetLateExtras } from './timesheetLateExtras'
import { recordDatesOffCalendar } from './figureDates'
import { parseTimesheetRevisionDocId, parseTimesheetStatusFields, timesheetTimestampMs } from './timesheetPeriod'
import { timesheetExportedFieldSet } from './timesheetSnapshot'
import { lateExtrasStoredLayout, payrollLineEditFieldsOf, unreadLateExtraRows } from './timesheetSavePlan'
import { parseTimesheetEntries, type TimesheetExpenseEntryDocument, type TimesheetPriceWorkEntryDocument } from './workDocumentReaders'

type Row = Record<string, unknown>

export type LoadedSheetDecision = 'pending' | 'approved' | 'declined' | 'edited'

export type LoadedSheetExpense = Pick<
  TimesheetExpenseEntryDocument,
  'id' | 'title' | 'details' | 'jobNumber' | 'amount' | 'receiptName' | 'evidence' | 'reviewFingerprint' | 'managerRevisedAmount'
> & { date: string; managerDecision: LoadedSheetDecision }

export type LoadedSheetPriceWork = Pick<
  TimesheetPriceWorkEntryDocument,
  'id' | 'title' | 'details' | 'jobNumber' | 'agreedManagerName' | 'amount' | 'evidence' | 'reviewFingerprint' | 'managerRevisedAmount'
> & { startDate: string; endDate: string | null; managerDecision: LoadedSheetDecision }

type LateFields = { lateState: string; lateReason: string | null | undefined }
export type LoadedSheetLateExtra =
  | (LoadedSheetExpense & LateFields & { kind: 'expense' })
  | (LoadedSheetPriceWork & LateFields & { kind: 'priceWork' })

export type LoadedSignedLabourLine = {
  id: string
  date: string
  jobNumber: string
  projectName: string
  locationKind: string
  details: string
  paidHours: number
  days: number
  amount: number
  payBasis?: 'day' | 'hourly'
  isPayeDay: boolean
  isLeave: boolean
  isOvertime: boolean
  otMultiplier: number | null
  otBaseDayRate?: number
  otDayRateHours?: number
  decision: LoadedSheetDecision
  bookingId: string
  bookingFingerprint?: string
  bookingHadOvertimeLine?: boolean
  appliedReviewKey?: string
  reviewPartOf?: string
}

export type LoadedSignedMoneyLine = {
  id: string
  title: string
  details: string
  jobNumber: string
  date: string
  amount: number
  decision: LoadedSheetDecision
  lateExtra?: true
  entryFingerprint?: string
}

/** The signed copy (`weeklyReportOverride`) as read. */
export type LoadedSignedCopy = {
  approvedAt: string
  approvedByUserId: string
  approvedByName: string
  selfSigned: boolean
  lines: LoadedSignedLabourLine[]
  priceWork: LoadedSignedMoneyLine[]
  expenses: LoadedSignedMoneyLine[]
}

export type LoadedSignedBooking = {
  bookingId: string
  collection: string
  fingerprint: string
  personId: string
  place?: string
  amountPence?: number
}

export type TimesheetLoadedSheet = {
  managerNote: string
  operativeSignedAt: string | null
  operativeSignedByName: string | null
  operativeSignatureImageBase64: string | null
  operativeSignedBookings: LoadedSignedBooking[] | null
  operativeSignedBookingsAt: string | null
  operativeSignedBookingsSignedAt: string | null
  reviewerBookingEdits?: Row
  payChangeMarker?: Row
  managerSignedAt: string | null
  managerSignedByName: string | null
  managerSignedByUserId: string | null
  managerSignatureImageBase64: string | null
  exportedAt: string | null
  /** The sheet's days, or one of its price work, expenses or late extras, are on no calendar: no figure from it (`recordDatesOffCalendar`). */
  datesUnread?: true
  /** Something is stored in `exportedAt` (`timesheetExportedFieldSet`), whatever `exportedAt` above resolved to. */
  exportedAtStored: boolean
  expenseEntries: LoadedSheetExpense[]
  priceWorkEntries: LoadedSheetPriceWork[]
  lateExtras?: LoadedSheetLateExtra[]
  lateExtrasUnread?: Row[]
  lateExtrasLayout?: ReturnType<typeof lateExtrasStoredLayout>
  payrollLineReviews: Record<string, { decision: LoadedSheetDecision; revisedAmount: number | null } & Row>
  weeklyReportOverride: LoadedSignedCopy | null
  extraEntryReviews: ReturnType<typeof parseTimesheetEntryReviews>
  /** REV N from the document id (0 for the original); left out when no document id was given. */
  revision?: number
  revisionDraft?: true
}

function iso(ms: number | null | undefined): string | null {
  if (ms == null) return null
  const date = new Date(ms)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function rowOf(value: unknown): Row {
  return (value || {}) as Row
}

function isMap(value: unknown): value is Row {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function numberOf(value: unknown): number {
  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) ? number : 0
}

function decisionOf(value: unknown): LoadedSheetDecision {
  return value === 'pending' || value === 'approved' || value === 'declined' || value === 'edited' ? value : 'approved'
}

function signedMoneyLine(row: Row, now: string): LoadedSignedMoneyLine | null {
  const id = textOf(row.id)
  if (!id) return null
  return {
    id,
    title: textOf(row.title),
    details: textOf(row.details),
    jobNumber: textOf(row.jobNumber),
    date: iso(documentInstantMs(row.date)) ?? now,
    amount: numberOf(row.amount),
    decision: decisionOf(row.decision),
    // Rulebook 1.54.0: an approved late extra's row (and its fingerprint when approved).
    ...(row.lateExtra === true ? { lateExtra: true as const } : {}),
    ...(textOf(row.entryFingerprint) ? { entryFingerprint: textOf(row.entryFingerprint) } : {}),
  }
}

function signedLabourLine(row: Row, now: string): LoadedSignedLabourLine | null {
  const id = textOf(row.id)
  if (!id) return null
  return {
    id,
    date: iso(documentInstantMs(row.date)) ?? now,
    jobNumber: textOf(row.jobNumber),
    projectName: textOf(row.projectName),
    locationKind: textOf(row.locationKind) || 'project',
    details: textOf(row.details),
    paidHours: numberOf(row.paidHours),
    days: numberOf(row.days),
    amount: numberOf(row.amount),
    ...(row.payBasis === 'hourly' || row.payBasis === 'day' ? { payBasis: row.payBasis } : {}),
    isPayeDay: row.isPayeDay === true,
    isLeave: row.isLeave === true,
    isOvertime: row.isOvertime === true,
    otMultiplier: typeof row.otMultiplier === 'number' ? row.otMultiplier : null,
    ...(typeof row.otBaseDayRate === 'number' && row.otBaseDayRate > 0 ? { otBaseDayRate: row.otBaseDayRate } : {}),
    ...(typeof row.otDayRateHours === 'number' && row.otDayRateHours > 0 ? { otDayRateHours: row.otDayRateHours } : {}),
    decision: decisionOf(row.decision),
    bookingId: textOf(row.bookingId).trim(),
    // 1.46.0: the booking as signed, so a later Edit hours review of another version never re-prices the line.
    ...(textOf(row.bookingFingerprint) ? { bookingFingerprint: textOf(row.bookingFingerprint) } : {}),
    ...(typeof row.bookingHadOvertimeLine === 'boolean' ? { bookingHadOvertimeLine: row.bookingHadOvertimeLine } : {}),
    ...(typeof row.appliedReviewKey === 'string' ? { appliedReviewKey: row.appliedReviewKey } : {}),
    ...(textOf(row.reviewPartOf) ? { reviewPartOf: textOf(row.reviewPartOf) } : {}),
  }
}

/** The stored `weeklyReportOverride` as read; rows with no id are left out. A missing date reads as `nowMs`. */
export function timesheetLoadedSignedCopy(raw: unknown, nowMs: number): LoadedSignedCopy | null {
  if (!raw || typeof raw !== 'object') return null
  const map = raw as Row
  const now = new Date(nowMs).toISOString()
  const read = <T>(value: unknown, line: (row: Row, now: string) => T | null): T[] =>
    Array.isArray(value) ? value.map((row) => line(rowOf(row), now)).filter((row): row is NonNullable<typeof row> => row !== null) : []
  return {
    approvedAt: iso(documentInstantMs(map.approvedAt)) ?? now,
    approvedByUserId: textOf(map.approvedByUserId),
    approvedByName: textOf(map.approvedByName),
    selfSigned: map.selfSigned === true,
    lines: read(map.lines, signedLabourLine),
    priceWork: read(map.priceWork, signedMoneyLine),
    expenses: read(map.expenses, signedMoneyLine),
  }
}

/** Rulebook 1.47.0 §8: `operativeSignedBookings` as stored (null when missing or not a list; rows with no booking dropped). */
function signedBookingsOf(raw: unknown): LoadedSignedBooking[] | null {
  if (!Array.isArray(raw)) return null
  return raw
    .filter((row): row is Row => Boolean(row) && typeof row === 'object')
    .map((row) => ({
      bookingId: textOf(row.bookingId),
      collection: typeof row.collection === 'string' ? row.collection : 'bookings',
      fingerprint: textOf(row.fingerprint),
      personId: textOf(row.personId),
      // Where the booking was when signed (missing on records written before it).
      ...(typeof row.place === 'string' ? { place: row.place } : {}),
      // Rulebook 1.97.0: what the booking paid when signed (missing on records written before it).
      ...(typeof row.amountPence === 'number' && Number.isFinite(row.amountPence) ? { amountPence: row.amountPence } : {}),
    }))
    .filter((row) => row.bookingId !== '')
}

/** `reviewerBookingEdits` with its signature instant as epoch ms (the rules compare numbers). */
function reviewerBookingEditsOf(raw: Row): Row {
  const out: Row = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!value || typeof value !== 'object') continue
    const row = { ...(value as Row) }
    if (row.forSignedAtMs != null && typeof row.forSignedAtMs !== 'number') row.forSignedAtMs = documentInstantMs(row.forSignedAtMs)
    delete row.editedAt
    out[key] = row
  }
  return out
}

function payrollLineReviewsOf(raw: unknown): TimesheetLoadedSheet['payrollLineReviews'] {
  if (!raw || typeof raw !== 'object') return {}
  const out: TimesheetLoadedSheet['payrollLineReviews'] = {}
  for (const [key, value] of Object.entries(raw as Row)) {
    const row = rowOf(value)
    out[key] = {
      decision: decisionOf(row.decision),
      revisedAmount: typeof row.revisedAmount === 'number' ? row.revisedAmount : null,
      // 1.46.0: Edit hours keeps its hours, parts and booking fingerprint (`PayrollLineEditReviewFields`).
      ...payrollLineEditFieldsOf(row),
    }
  }
  return out
}

function expenseOf(entry: TimesheetExpenseEntryDocument, now: string): LoadedSheetExpense {
  return {
    id: entry.id,
    title: entry.title,
    details: entry.details,
    jobNumber: entry.jobNumber,
    date: iso(entry.dateMs) ?? now,
    amount: entry.amount,
    receiptName: entry.receiptName,
    evidence: entry.evidence,
    reviewFingerprint: entry.reviewFingerprint,
    managerDecision: entry.managerDecision,
    managerRevisedAmount: entry.managerRevisedAmount,
  }
}

function priceWorkOf(entry: TimesheetPriceWorkEntryDocument, now: string): LoadedSheetPriceWork {
  return {
    id: entry.id,
    title: entry.title,
    details: entry.details,
    jobNumber: entry.jobNumber,
    agreedManagerName: entry.agreedManagerName,
    startDate: iso(entry.startMs) ?? now,
    endDate: iso(entry.endMs),
    amount: entry.amount,
    evidence: entry.evidence,
    reviewFingerprint: entry.reviewFingerprint,
    managerDecision: entry.managerDecision,
    managerRevisedAmount: entry.managerRevisedAmount,
  }
}

export type TimesheetLoadedSheetOptions = {
  /** The stored document id: entries stored without an id get theirs from it, and REV N is read from it. */
  documentId?: string | null
  timeZone?: string | null
  /** Rulebook 1.45.0: every id the sheet's person goes by (`personIdSet`), for evidence uploaded under another of them. */
  ownerUserIds?: ReadonlyArray<string> | null
  /** False leaves the signature images out (lists, reports). */
  includeSignatures?: boolean
  /** The moment of reading: what a missing date reads as. */
  nowMs: number
}

/** Reads one stored timesheet document. */
export function timesheetLoadedSheet(data: Row, options: TimesheetLoadedSheetOptions): TimesheetLoadedSheet {
  const documentId = String(options.documentId ?? '').trim()
  const signatures = options.includeSignatures !== false
  const now = new Date(options.nowMs).toISOString()
  const readerOptions = { timeZone: zoneOrLondon(options.timeZone), ownerUserIds: options.ownerUserIds ?? [] }
  const status = parseTimesheetStatusFields(data)
  const entries = parseTimesheetEntries(documentId, data, readerOptions)

  const lateFields = (): Pick<TimesheetLoadedSheet, 'lateExtras' | 'lateExtrasUnread' | 'lateExtrasLayout'> => {
    if (!Array.isArray(data[TIMESHEET_LATE_EXTRAS_FIELD])) return {}
    const lateExtras = parseTimesheetLateExtras(documentId, data, readerOptions).map((entry): LoadedSheetLateExtra => {
      // An ignored late extra (its id is a signed entry's) is shown, never offered for review or paid.
      const late = { lateState: entry.lateDecision.state, lateReason: entry.lateDecision.reason }
      return entry.kind === 'priceWork'
        ? { ...priceWorkOf(entry, now), ...late, kind: 'priceWork' }
        : { ...expenseOf(entry, now), ...late, kind: 'expense' }
    })
    const lateExtrasUnread = unreadLateExtraRows(data, lateExtras)
    return lateExtrasUnread.length > 0
      ? { lateExtras, lateExtrasUnread, lateExtrasLayout: lateExtrasStoredLayout(data, lateExtras) }
      : { lateExtras }
  }

  return {
    ...(recordDatesOffCalendar('settings', data) ? { datesUnread: true as const } : {}),
    managerNote: textOf(data.managerNote),
    operativeSignedAt: iso(status.operativeSignedAtMs || null),
    operativeSignedByName: status.operativeSignedByName || null,
    operativeSignatureImageBase64: signatures ? status.operativeSignatureImageBase64 || null : null,
    // Rulebook 1.47.0 §8: what the person signed (missing before 1.47.0).
    operativeSignedBookings: signedBookingsOf(data.operativeSignedBookings),
    operativeSignedBookingsAt: iso(timesheetTimestampMs(data.operativeSignedBookingsAt)),
    operativeSignedBookingsSignedAt: iso(timesheetTimestampMs(data.operativeSignedBookingsSignedAt)),
    // Rulebook 1.74.0: the reviewer's own booking edits (read only; never written by a draft save).
    ...(isMap(data.reviewerBookingEdits) ? { reviewerBookingEdits: reviewerBookingEditsOf(data.reviewerBookingEdits) } : {}),
    // Rulebook 1.99.0: the server's pay-change marker (read only; never written by a draft save).
    ...(isMap(data.payChangeMarker) ? { payChangeMarker: { ...data.payChangeMarker } } : {}),
    managerSignedAt: iso(status.managerSignedAtMs || null),
    managerSignedByName: status.managerSignedByName || null,
    managerSignedByUserId: status.managerSignedByUserId || null,
    managerSignatureImageBase64: signatures ? status.managerSignatureImageBase64 || null : null,
    exportedAt: iso(status.exportedAtMs || null),
    exportedAtStored: timesheetExportedFieldSet(data.exportedAt),
    expenseEntries: entries.expenseEntries.map((entry) => expenseOf(entry, now)),
    priceWorkEntries: entries.priceWorkEntries.map((entry) => priceWorkOf(entry, now)),
    ...lateFields(),
    payrollLineReviews: payrollLineReviewsOf(data.payrollLineReviews),
    weeklyReportOverride: timesheetLoadedSignedCopy(data.weeklyReportOverride, options.nowMs),
    extraEntryReviews: parseTimesheetEntryReviews(data),
    // Rulebook 1.55.0: REV N read from the document id (0 for the original); never written.
    ...(options.documentId ? { revision: parseTimesheetRevisionDocId(options.documentId)?.revision ?? 0 } : {}),
    // Rulebook 1.90.0: a reviewer's draft revision (read only).
    ...(data.revisionDraft === true ? { revisionDraft: true as const } : {}),
  }
}
