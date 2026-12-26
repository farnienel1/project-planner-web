/**
 * iOS parity: Models/TimesheetDraftModels.swift
 */
import type { PayeClaimEvidence, SignedTimesheetBooking, TimesheetEntryReview } from '@/lib/canonical'

export type TimesheetManagerDecision = 'pending' | 'approved' | 'declined' | 'edited'

export type TimesheetPayrollLineReview = {
  decision: TimesheetManagerDecision
  revisedAmount?: number | null
  /** Rulebook 1.46.0 Edit hours (`PayrollLineEditReviewFields`), on an `edited` review only. */
  revisedStandardHours?: number | null
  revisedOvertimeHours?: number | null
  revisedOvertimeClockHours?: number | null
  revisedOvertimeMultiplier?: number | null
  revisedStandardAmount?: number | null
  revisedOvertimeAmount?: number | null
  reviewedBookingFingerprint?: string | null
}

export type TimesheetExpenseEntry = {
  id: string
  title: string
  details: string
  jobNumber: string
  date: Date
  amount: number
  /** Older entries only: the receipt name both apps stored without uploading a file (read-only). */
  receiptName?: string | null
  /** Rulebook 1.45.0 §8: files, photos and frozen site audit copies (the PAYE claim evidence shape). */
  evidence?: PayeClaimEvidence[]
  /** Rulebook 1.45.0: the stored row's fingerprint (`parseTimesheetEntries`); never written back. */
  reviewFingerprint?: string
  managerDecision: TimesheetManagerDecision
  managerRevisedAmount?: number | null
}

export type TimesheetPriceWorkEntry = {
  id: string
  title: string
  details: string
  jobNumber: string
  agreedManagerName: string
  startDate: Date
  endDate?: Date | null
  amount: number
  /** Rulebook 1.45.0 §8: optional evidence (the PAYE claim evidence shape). */
  evidence?: PayeClaimEvidence[]
  /** Rulebook 1.45.0: the stored row's fingerprint (`parseTimesheetEntries`); never written back. */
  reviewFingerprint?: string
  managerDecision: TimesheetManagerDecision
  managerRevisedAmount?: number | null
}

/**
 * Rulebook 1.54.0 §8: a price work or expense entry added after the line manager signed (`lateExtras`). Its
 * `managerDecision` is the reviewer's decision from the review map only (`timesheetLateExtraDecision`); it is never
 * written to the entry. It pays only once approved.
 */
export type TimesheetLateExtra =
  | (TimesheetPriceWorkEntry & { kind: 'priceWork'; lateState?: TimesheetLateExtraState; lateReason?: TimesheetLateExtraReason })
  | (TimesheetExpenseEntry & { kind: 'expense'; lateState?: TimesheetLateExtraState; lateReason?: TimesheetLateExtraReason })

/**
 * Rulebook 1.54.0 (third review of #337): where a loaded late extra stands (`timesheetLateExtraDecision`) — `ignored`
 * (its id is a signed entry's or an earlier late extra's) is never paid and never offered for review. Read only.
 */
export type TimesheetLateExtraState = 'approved' | 'declined' | 'pending' | 'ignored'
export type TimesheetLateExtraReason = 'review' | 'no-review' | 'stale-review' | 'not-late-review' | 'id-taken' | 'id-unusable' | 'no-title' | 'no-kind' | 'no-id'

/** Shared with iOS `TimesheetWeeklyReportLabourLine`. `bookingId` is "" when unknown. */
export type WeeklyReportLabourLine = {
  id: string
  date: Date
  jobNumber: string
  projectName: string
  locationKind: 'project' | 'small_work' | 'office' | 'working_from_home' | 'site_survey' | 'custom' | string
  details: string
  paidHours: number
  days: number
  amount: number
  /** Missing on older snapshots means day rate. */
  payBasis?: 'day' | 'hourly'
  /**
   * Rulebook 1.46.0: the signed line's own PAYE / leave flags (`isInvoiceLine` reads them; a signed row is never
   * filtered by the live lines). Written on every snapshot line; missing on older snapshots means false.
   */
  isPayeDay?: boolean
  isLeave?: boolean
  isOvertime: boolean
  /** Written on new overtime snapshots. Missing on older lines. */
  otMultiplier?: number | null
  /**
   * Rulebook 1.67.0 (review of #378, S1): on a day-rate overtime line, the person's own day rate (never multiplied) and
   * the line's day-rate divisor at signing, so the signed line can read in hours without working a rate out from its
   * amount (`signedDayRateOvertimeText`). Missing on lines signed before 1.67.0 (older wording).
   */
  otBaseDayRate?: number | null
  otDayRateHours?: number | null
  decision: TimesheetManagerDecision
  bookingId: string
  /**
   * Rulebook 1.46.0: the booking as it was when the line was signed (`overtimeBookingFingerprint`). A later Edit hours
   * review made against another version of the booking is never applied to the signed line.
   */
  bookingFingerprint?: string | null
  /** Rulebook 1.46.0: whether the booking had its own overtime line on the sheet when signed (a review's added part is not). */
  bookingHadOvertimeLine?: boolean
  /** Rulebook 1.46.0: `payrollLineReviewKey` of the review applied when the line was signed ('' when none). */
  appliedReviewKey?: string | null
  /**
   * Rulebook 1.46.0: on a `{booking}-ot` line an Edit hours review added for a standard line's overtime, that standard
   * line's id — the line follows that line's current review (recomputed together, 0 when it no longer pays overtime).
   */
  reviewPartOf?: string | null
}

/** Shared with iOS `TimesheetWeeklyReportMoneyLine`. */
export type WeeklyReportMoneyLine = {
  id: string
  title: string
  details: string
  jobNumber: string
  date: Date
  amount: number
  decision: TimesheetManagerDecision
  /** Rulebook 1.54.0: an approved late extra (`timesheetLateExtrasSnapshotRows`); missing on every other row. */
  lateExtra?: boolean
  /** Rulebook 1.54.0: the late extra's fingerprint when it was approved. */
  entryFingerprint?: string
}

/**
 * Written on `organizations/{orgId}/settings/timesheet_{userId}_{weekStartUnix}`
 * when the timesheet is fully approved. Cleared when signatures are cleared.
 */
export type WeeklyReportOverride = {
  approvedAt: Date
  approvedByUserId: string
  approvedByName: string
  selfSigned: boolean
  lines: WeeklyReportLabourLine[]
  priceWork: WeeklyReportMoneyLine[]
  expenses: WeeklyReportMoneyLine[]
}

export type TimesheetDraft = {
  expenseEntries: TimesheetExpenseEntry[]
  priceWorkEntries: TimesheetPriceWorkEntry[]
  /**
   * Rulebook 1.54.0 §8: price work and expenses the person added after the line manager signed (until exported). The
   * signed entries above never change after that. Missing when the stored sheet has none.
   */
  lateExtras?: TimesheetLateExtra[]
  /**
   * Stored `lateExtras` rows the rulebook reader does not return (a row with a blank title, no id, no kind, or a second
   * row of an id), exactly as stored. Never shown, edited or paid; written back unchanged on every save so a row the
   * reader skips is never silently lost (16 Nov scan). Missing when every stored row was read.
   */
  lateExtrasUnread?: Record<string, unknown>[]
  /** Read only: a stored day of the sheet is on no calendar, so nothing is worked out from it (`recordDatesOffCalendar`). */
  datesUnread?: true
  /**
   * Review of #347: the stored order of `lateExtras` when some rows were kept unread — each slot either a read row (its
   * id without case) or a kept row (`lateExtraRowKey`). A save writes the rows back in this order, so an unrelated save
   * never moves a row (the reader takes a late extra's decision from the first stored row of an id). Missing when every
   * stored row was read.
   */
  lateExtrasLayout?: Array<{ read: string } | { unread: string }>
  payrollLineReviews: Record<string, TimesheetPayrollLineReview>
  managerNote: string
  operativeSignedAt?: Date | null
  operativeSignedByName?: string | null
  operativeSignatureImageBase64?: string | null
  /**
   * Rulebook 1.47.0 §8: the bookings the person signed (`signedTimesheetBookingRecord`), written with every operative
   * signature. Missing on sheets signed before 1.47.0 (then the signed snapshot, if any, is what they signed).
   */
  operativeSignedBookings?: SignedTimesheetBooking[] | null
  /**
   * Rulebook 1.47.0: when `operativeSignedBookings` was written — server time (written with `serverTimestamp()`;
   * null while the write is pending or on a sheet signed before 1.47.0).
   */
  operativeSignedBookingsAt?: Date | null
  /** The `operativeSignedAt` the record belongs to (same value; ties the record to its signature). */
  operativeSignedBookingsSignedAt?: Date | null
  /**
   * Rulebook 1.74.0 §8: the reviewer's own booking edits from this sheet's review (`reviewerBookingEdits` as stored; the
   * rulebook reads it). Read only here — written by the review's booking batch, never by a draft save.
   */
  reviewerBookingEdits?: Record<string, unknown> | null
  /**
   * Rulebook 1.99.0 §8: the server's pay-change marker (`payChangeMarker`, written by Cloud Functions only when a rate or
   * working-hours change alters a signed sheet's pay). Read only here — never written by a draft save.
   */
  payChangeMarker?: Record<string, unknown> | null
  /** Local only: write `operativeSignedBookingsAt` as the server time on the next save. Never stored. */
  operativeSignedBookingsAtPending?: boolean
  /**
   * Rulebook 1.54.0 (review of #337): something is stored in `exportedAt` (`timesheetExportedFieldSet`), whatever
   * `exportedAt` above resolved to. Read only, never written.
   */
  exportedAtStored?: boolean
  managerSignedAt?: Date | null
  managerSignedByName?: string | null
  managerSignedByUserId?: string | null
  managerSignatureImageBase64?: string | null
  exportedAt?: Date | null
  weeklyReportOverride?: WeeklyReportOverride | null
  /**
   * Stored `extraEntryReviews` (line manager / admin decisions on price work and expenses), or
   * null on a legacy sheet that has none yet. Entry `managerDecision` values are already resolved
   * from it by `timesheetEntryDecision`; this copy only lets a reviewer save write what changed.
   */
  extraEntryReviews?: Record<string, TimesheetEntryReview> | null
  /**
   * Rulebook 1.55.0 §8: the version this draft was read from — 0 for the original, N for REV N (from the document id,
   * `parseTimesheetRevisionDocId`). Read only, never written.
   */
  revision?: number
  /**
   * Rulebook 1.90.0 §8: `true` while a reviewer's revision is a draft (stored `revisionDraft`). Read only — never
   * written by a draft save (Send removes it with `timesheetRevisionDraftSendWriteFields`).
   */
  revisionDraft?: boolean
}

export function emptyTimesheetDraft(): TimesheetDraft {
  return {
    expenseEntries: [],
    priceWorkEntries: [],
    payrollLineReviews: {},
    managerNote: '',
  }
}

export function decisionLabel(decision: TimesheetManagerDecision): string {
  switch (decision) {
    case 'pending':
      return 'Awaiting review'
    case 'approved':
      return 'Approved'
    case 'declined':
      return 'Declined'
    case 'edited':
      return 'Edited'
    default:
      return 'Awaiting review'
  }
}

/** iOS TimesheetManagerDecision.tint */
export function decisionTint(decision: TimesheetManagerDecision): string {
  switch (decision) {
    case 'pending':
      return '#FF9500'
    case 'approved':
      return '#34C759'
    case 'declined':
      return '#FF3B30'
    case 'edited':
      return '#007AFF'
    default:
      return '#FF9500'
  }
}

export function reviewSelection(decision: TimesheetManagerDecision): TimesheetManagerDecision {
  return decision === 'pending' ? 'approved' : decision
}

const REVIEWER_RECORD_PREFIX = 'reviewerBookingEdits.'

/**
 * The records a reviewer's save wrote for Cancel changes (`timesheetSavePlan`, `reviewerBookingEdits.{key}`), or null when
 * it wrote none. The page's own copy takes them at once, so Cancel changes is offered without reading the sheet again.
 */
export function reviewerRecordsInUpdate(update: Record<string, unknown>): Record<string, unknown> | null {
  const records = Object.entries(update).flatMap(([key, value]) => (key.startsWith(REVIEWER_RECORD_PREFIX) ? [[key.slice(REVIEWER_RECORD_PREFIX.length), value]] : []))
  return records.length > 0 ? Object.fromEntries(records) : null
}

/** The draft with those records beside the ones it has. */
export function draftWithReviewerRecords(draft: TimesheetDraft, records: Record<string, unknown>): TimesheetDraft {
  return { ...draft, reviewerBookingEdits: { ...(draft.reviewerBookingEdits ?? {}), ...records } }
}
