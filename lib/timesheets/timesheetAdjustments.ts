/**
 * iOS parity: Views/TimesheetManagerReviewSupport.swift TimesheetDraftAdjustments
 */
import type {
  TimesheetDraft,
  TimesheetExpenseEntry,
  TimesheetPriceWorkEntry,
} from '@/lib/timesheets/timesheetDraft'
import type { TimesheetPayrollLineItem } from '@/lib/timesheets/timesheetPayrollCollector'
import {
  payrollLineReview,
  timesheetEntryEffectiveAmount,
  timesheetEntryReviewWriteFields,
  timesheetEntryReviewsAfterWrite,
  timesheetEntryFingerprintMap,
  type PayrollLineLiveBooking,
  type PayrollLineReview,
} from '@/lib/canonical/timesheetEntryReviews'
import {
  timesheetDayAdjustmentRows,
  timesheetEntryAdjustmentRows,
  timesheetTotalsShown,
  type TimesheetDayAdjustmentLine,
  type TimesheetEntryAdjustmentRow,
  type TimesheetTotalsShown,
} from '@/lib/canonical/timesheetManagerChanges'
import { timesheetTotals, type TimesheetTotals, type TimesheetTotalsInput } from '@/lib/canonical/timesheetTotals'
import { timesheetLateExtraFingerprintMap } from '@/lib/canonical/timesheetLateExtras'
import { timesheetSheetReviewEntries, timesheetSheetStoredExported } from '@/lib/canonical/timesheetSavePlan'
import type { TimesheetEntryReviewInput } from '@/lib/canonical/timesheetEntryReviews'

/**
 * The line manager's review of a payroll line (canonical `payrollLineReview`): the line id as stored, then without
 * case, so a review iOS keyed by an upper-case id counts on screen exactly as it does on the invoice.
 */
export function draftPayrollLineReview(
  draft: TimesheetDraft,
  lineId: string | null | undefined,
  /** 1.46.0: the live line, so a review made against an older version of the booking reads as pending (stale). */
  live?: PayrollLineLiveBooking | null
): PayrollLineReview | null {
  return payrollLineReview(draft as unknown as Record<string, unknown>, lineId, live)
}

export function effectivePayrollAmount(
  line: TimesheetPayrollLineItem,
  draft: TimesheetDraft,
  managerHasSigned: boolean,
  applyLiveReview = false
): number {
  const applyDecisions = managerHasSigned || applyLiveReview
  if (!applyDecisions) return line.amount
  const review = draftPayrollLineReview(draft, line.id, line)
  if (!review) return line.amount
  return timesheetEntryEffectiveAmount(review.decision, review.revisedAmount, line.amount)
}

export function isPayrollLineRemoved(
  line: TimesheetPayrollLineItem,
  draft: TimesheetDraft,
  managerHasSigned: boolean,
  applyLiveReview = false
): boolean {
  const applyDecisions = managerHasSigned || applyLiveReview
  if (!applyDecisions) return false
  return draftPayrollLineReview(draft, line.id, line)?.decision === 'declined'
}

export function effectiveExpenseAmount(
  entry: TimesheetExpenseEntry,
  managerHasSigned: boolean,
  applyLiveReview = false
): number {
  if (!(managerHasSigned || applyLiveReview)) return entry.amount
  return timesheetEntryEffectiveAmount(entry.managerDecision, entry.managerRevisedAmount, entry.amount)
}

export function effectivePriceWorkAmount(
  entry: TimesheetPriceWorkEntry,
  managerHasSigned: boolean,
  applyLiveReview = false
): number {
  if (!(managerHasSigned || applyLiveReview)) return entry.amount
  return timesheetEntryEffectiveAmount(entry.managerDecision, entry.managerRevisedAmount, entry.amount)
}

export function extrasPendingReview(draft: TimesheetDraft): boolean {
  return (
    draft.expenseEntries.some((entry) => entry.managerDecision === 'pending') ||
    draft.priceWorkEntries.some((entry) => entry.managerDecision === 'pending') ||
    // Rulebook 1.54.0: a late extra waiting for the line manager's decision (an ignored one, id taken, never waits).
    (draft.lateExtras ?? []).some((entry) => entry.managerDecision === 'pending' && entry.lateState !== 'ignored')
  )
}

/**
 * The stored-sheet shape of a draft, as the rulebook reads it (`timesheetInvoiceRows`, `timesheetTotals`).
 * `reviewerPreview`: the line manager's screen before their save lands — the entry decisions on screen are laid over
 * the stored reviews exactly as their save will write them (`timesheetEntryReviewWriteFields`).
 */
/**
 * Rulebook 1.54.0 (third review of #337): the stored document's `exportedAt` is set (as the security rules test it) —
 * the sheet's late extras are frozen.
 */
export function draftStoredExported(draft: TimesheetDraft): boolean {
  return timesheetSheetStoredExported(draft)
}

/**
 * Rulebook 1.54.0: the entries a reviewer's save decides (`timesheetEntryReviewWriteFields` `entries`): the signed
 * entries, and the late extras marked `lateExtra` — never an ignored one (third review of #337: its id is a signed
 * entry's, so its decision would replace that entry's review). The rulebook refuses those too; this keeps the screen and
 * the save the same.
 */
export function draftReviewEntries(draft: TimesheetDraft): TimesheetEntryReviewInput[] {
  return timesheetSheetReviewEntries(draft)
}

export function timesheetSheetFields(draft: TimesheetDraft, options: { reviewerPreview?: boolean } = {}): Record<string, unknown> {
  let extraEntryReviews = draft.extraEntryReviews ?? null
  if (options.reviewerPreview) {
    const written = timesheetEntryReviewWriteFields({
      stored: extraEntryReviews,
      entries: draftReviewEntries(draft),
      reviewedByUserId: '',
      reviewedAtMs: 0,
      exported: draftStoredExported(draft),
      sheet: { priceWorkEntries: draft.priceWorkEntries, expenseEntries: draft.expenseEntries, lateExtras: draft.lateExtras ?? [] },
    })
    extraEntryReviews = timesheetEntryReviewsAfterWrite(extraEntryReviews, written)
  }
  return {
    weeklyReportOverride: draft.weeklyReportOverride ?? null,
    payrollLineReviews: draft.payrollLineReviews,
    extraEntryReviews,
    priceWorkEntries: draft.priceWorkEntries,
    expenseEntries: draft.expenseEntries,
    // Rulebook 1.54.0: late extras as the rulebook reads them (kind on each row; decisions only from the review map).
    ...(draft.lateExtras ? { lateExtras: draft.lateExtras } : {}),
    managerSignedAt: draft.managerSignedAt ?? null,
    exportedAt: draft.exportedAt ?? null,
    revision: draft.revision ?? 0,
  }
}

/**
 * Rulebook 1.45.0 / 1.54.0: the reader's fingerprints for every entry of the loaded draft — the signed entries and the
 * late extras — so the rulebook never fingerprints a display copy.
 */
export function draftEntryFingerprints(draft: TimesheetDraft): Record<string, string> {
  // Third review of #337: late extras under their own keys (`timesheetLateExtraFingerprintKey`), so a late extra whose id
  // differs from a signed entry's only by letter case never replaces that entry's fingerprint.
  return {
    ...timesheetEntryFingerprintMap([...draft.priceWorkEntries, ...draft.expenseEntries]),
    ...timesheetLateExtraFingerprintMap(draft.lateExtras ?? []),
  }
}

/**
 * Rulebook 1.22.0 (§8): the totals of one sheet — `timesheetTotals`, the sum of its invoice rows. `decided` is
 * whether review decisions apply on this screen (the line manager has signed, or the viewer is reviewing it); a
 * reviewer's screen also applies their labour reviews before they sign. List rows pass `decided: true` (the export
 * invoice). `timesheetDays` (`timesheetDayKeysForPeriod`) leaves out rows on PAYE days, as the invoice does.
 */
export function draftTimesheetTotals(input: DraftTotalsInput): TimesheetTotals {
  return timesheetTotals(draftTotalsInput(input))
}

/** `timesheetTotalsShown`: the person's own totals block — the same totals, with the rulebook's words beside them. */
export function draftTotalsShown(input: DraftTotalsInput & { managerHasSigned: boolean }): TimesheetTotalsShown {
  return timesheetTotalsShown({ ...draftTotalsInput(input), managerHasSigned: input.managerHasSigned })
}

type DraftTotalsInput = {
  lines: TimesheetPayrollLineItem[]
  draft: TimesheetDraft
  decided: boolean
  reviewing?: boolean
  timesheetDays?: ReadonlyArray<string> | null
  timeZone?: string
}

function draftTotalsInput(input: DraftTotalsInput): TimesheetTotalsInput<TimesheetPayrollLineItem> {
  return {
    sheet: timesheetSheetFields(input.draft, { reviewerPreview: input.reviewing === true }),
    payrollLines: input.lines,
    extrasMode: input.decided ? 'decided' : 'raw',
    applyLabourReviews: input.reviewing === true ? true : null,
    timesheetDays: input.timesheetDays ?? null,
    timeZone: input.timeZone ?? null,
    // Rulebook 1.45.0: the draft is the loaded copy; its entries carry the reader's fingerprints.
    entryFingerprints: draftEntryFingerprints(input.draft),
  }
}

/** The card "Line manager adjustments": the price work and expenses, then the days (`timesheetDayAdjustmentRows`). */
export function managerAdjustmentRows(
  draft: TimesheetDraft,
  currencyCode?: string,
  /** The sheet's payroll lines as they are now: a day not among them is not listed. */
  lines: ReadonlyArray<TimesheetDayAdjustmentLine> = [],
  timeZone: string | null = null
): TimesheetEntryAdjustmentRow[] {
  return [
    ...timesheetEntryAdjustmentRows({ expenseEntries: draft.expenseEntries, priceWorkEntries: draft.priceWorkEntries, currency: currencyCode }),
    ...timesheetDayAdjustmentRows({ sheet: { payrollLineReviews: draft.payrollLineReviews }, lines, timeZone, currency: currencyCode }),
  ]
}
