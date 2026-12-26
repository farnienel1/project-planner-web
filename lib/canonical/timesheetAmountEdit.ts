/**
 * A reviewer's ⚙ on a money amount (1.140.0, Android launch P233): the new amount for one price work entry, expense or
 * late extra on a sheet under review. Moved from web `lib/timesheets/managerReviewSave.ts` unchanged. A labour line's ⚙
 * is another rule: it changes the booking (`timesheetReviewBookingEditWrites`, 1.72.0).
 */
import { roundPennies } from './payRate'
import { typedMoney } from './typedMoney'
import {
  timesheetEntryFingerprintMap,
  timesheetEntryReviewFor,
  timesheetEntryReviewsAfterWrite,
  timesheetEntryReviewWriteFields,
  type TimesheetEntryDecision,
  type TimesheetEntryReview,
} from './timesheetEntryReviews'
import { timesheetLateExtraFingerprintMap, timesheetLateExtraReviewable, timesheetLateExtrasSummary } from './timesheetLateExtras'
import { timesheetLineReviewActionsAllowed, timesheetTimestampMs } from './timesheetPeriod'
import { timesheetSheetReviewEntries, timesheetSheetStoredExported, type TimesheetSheetInput } from './timesheetSavePlan'

/** The most a reviewer may enter. */
export const TIMESHEET_ENTRY_AMOUNT_MAX = 10_000_000
export const TIMESHEET_ENTRY_AMOUNT_MAX_MESSAGE = 'Enter an amount of 10,000,000 or less.'

export type TimesheetEntryAmountEdit = {
  managerDecision: TimesheetEntryDecision
  managerRevisedAmount: number | null
}

/**
 * The decision a new amount makes: back to the entry's own amount is approved (at that amount); anything else is edited,
 * the amount rounded to pennies, whatever was decided before. 1.145.0 (owner 23 Dec, "yes pay £25"): this holds for a
 * declined entry too — before, it became `approved` with the typed amount beside it, and an approved entry pays its OWN
 * amount (`timesheetEntryDecision` reads a revised amount only when `edited`), so £40.00 declined then changed to £25.00
 * paid £40.00. Both amounts are compared in whole pennies: one penny is a change (owner 26 Dec, point 6; before, £40.01 on
 * £40.00 was read as the same amount).
 */
export function timesheetEntryAmountEdit(input: {
  priorDecision: TimesheetEntryDecision | null | undefined
  /** The entry's own amount, as the person entered it. */
  originalAmount: number
  revisedAmount: number
}): TimesheetEntryAmountEdit {
  const revised = roundPennies(input.revisedAmount)
  return revised === roundPennies(input.originalAmount) ? { managerDecision: 'approved', managerRevisedAmount: null } : { managerDecision: 'edited', managerRevisedAmount: revised }
}

export type TimesheetAmountEditList = 'priceWorkEntries' | 'expenseEntries' | 'lateExtras'

export type TimesheetAmountEditRefusal = 'notReviewer' | 'exported' | 'notFound' | 'notReviewable' | 'badAmount'

export const TIMESHEET_AMOUNT_EDIT_REFUSAL_MESSAGES: Readonly<Record<TimesheetAmountEditRefusal, string>> = {
  notReviewer: "Only this person's line manager or an admin can change this amount.",
  exported: 'This timesheet has been exported, so its amounts cannot be changed. Create a revision to correct it.',
  notFound: 'This entry is no longer on the timesheet.',
  notReviewable: "This entry can't be reviewed.",
  badAmount: 'Enter an amount of 0 or more.',
}

/**
 * What was typed in the ⚙ box, read before `timesheetReviewAmountEdit`: 0 to `TIMESHEET_ENTRY_AMOUNT_MAX`, or the words to
 * show and nothing saved. An empty box says "Enter an amount of 0 or more."
 */
export function timesheetReviewAmountTyped(typed: string | number | null | undefined): { amount: number | null; error: string | null } {
  const { amount, error } = typedMoney(typed)
  if (amount == null) return { amount: null, error: error ?? TIMESHEET_AMOUNT_EDIT_REFUSAL_MESSAGES.badAmount }
  return amount > TIMESHEET_ENTRY_AMOUNT_MAX ? { amount: null, error: TIMESHEET_ENTRY_AMOUNT_MAX_MESSAGE } : { amount, error: null }
}

export type TimesheetReviewAmountEditInput<S extends TimesheetSheetInput = TimesheetSheetInput> = {
  /**
   * The sheet as the app holds it — the same one it gives `timesheetSavePlan` as `next`. Read, never the raw stored
   * document: each entry with its `reviewFingerprint`, each late extra also with its `lateState`.
   */
  sheet: S
  /** Which list the entry is in: a late extra may carry a signed entry's id. */
  list: TimesheetAmountEditList
  entryId: string
  newAmount: number
  writerUserId: string
  /** `timesheetWriterIsReviewer`: the person's line manager or an admin, never the person themselves. */
  writerIsReviewer: boolean
  reviewedAtMs: number
}

export type TimesheetReviewAmountEdit<S extends TimesheetSheetInput = TimesheetSheetInput> = {
  refusal: TimesheetAmountEditRefusal | null
  /** The refusal in words to show. */
  message: string | null
  /** The entry's new decision; null when refused. */
  entry: TimesheetEntryAmountEdit | null
  /** The sheet with it, to save with `timesheetSavePlan` (`next`); the sheet as given when refused. */
  sheet: S
  /**
   * The review write (`extraEntryReviews.{entryId}`), the same fields `timesheetSavePlan` puts in its update. Never
   * written on their own: the save sends the sheet and its reviews together.
   */
  reviewWrite: Record<string, Record<string, unknown>>
  /** The sheet's reviews after it. */
  entryReviews: Record<string, TimesheetEntryReview> | null
  /** What follows the save. The person never signs again for this, and gets no notice until the sheet is signed off. */
  follows: {
    /** The line manager has signed, so the signed copy is worked out again before the save (`timesheetSignedSnapshot`). */
    reapplySignedCopy: boolean
    /** A signed entry now pays another amount than its signed copy: the line manager signs the sheet off again. */
    signOffAgain: boolean
  }
}

/** The whole ⚙: whether this writer may change that entry, the sheet and review it gives, and what follows. */
export function timesheetReviewAmountEdit<S extends TimesheetSheetInput>(input: TimesheetReviewAmountEditInput<S>): TimesheetReviewAmountEdit<S> {
  const { sheet, list } = input
  const reviews = (sheet.extraEntryReviews ?? null) as Record<string, TimesheetEntryReview> | null
  const refused = (refusal: TimesheetAmountEditRefusal): TimesheetReviewAmountEdit<S> => ({
    refusal,
    message: TIMESHEET_AMOUNT_EDIT_REFUSAL_MESSAGES[refusal],
    entry: null,
    sheet,
    reviewWrite: {},
    entryReviews: reviews,
    follows: { reapplySignedCopy: false, signOffAgain: false },
  })
  if (!input.writerIsReviewer) return refused('notReviewer')
  const late = list === 'lateExtras'
  const storedExported = timesheetSheetStoredExported(sheet)
  if (!timesheetLineReviewActionsAllowed({ exportedAt: sheet.exportedAt ?? sheet.exportedAtMs ?? null }) || (late && storedExported)) return refused('exported')
  const amount = input.newAmount
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 || amount > TIMESHEET_ENTRY_AMOUNT_MAX) return refused('badAmount')

  type Entry = Record<string, unknown>
  const rows = (Array.isArray(sheet[list]) ? sheet[list] : []) as Entry[]
  const found = rows.find((row) => row.id === input.entryId)
  if (!found) return refused('notFound')
  if (late) {
    const state = found.lateState ?? (found.lateDecision as Entry | undefined)?.state ?? 'pending'
    if (!timesheetLateExtraReviewable({ state: state as never }, { exported: storedExported })) return refused('notReviewable')
  }

  const edit = (row: Entry) =>
    timesheetEntryAmountEdit({
      priorDecision: row.managerDecision as TimesheetEntryDecision | undefined,
      originalAmount: Number(row.amount),
      revisedAmount: amount,
    })
  const next = { ...sheet, [list]: rows.map((row) => (row.id === input.entryId ? { ...row, ...edit(row) } : row)) } as S
  const reviewWrite = timesheetEntryReviewWriteFields({
    stored: reviews,
    entries: timesheetSheetReviewEntries(next),
    reviewedByUserId: input.writerUserId,
    reviewedAtMs: input.reviewedAtMs,
    exported: storedExported,
    sheet: { priceWorkEntries: next.priceWorkEntries, expenseEntries: next.expenseEntries, lateExtras: next.lateExtras ?? [] },
  })
  const entryReviews = timesheetEntryReviewsAfterWrite(reviews, reviewWrite)
  const decided = edit(found)
  // A late extra pays only on its own review. When the writer leaves it out (no fingerprint, or its id is a signed
  // entry's) nothing would be saved, so it is refused rather than reported as changed.
  if (late) {
    const saved = timesheetEntryReviewFor(entryReviews, input.entryId)
    if (saved?.lateExtra !== true || saved.decision !== decided.managerDecision || !found.reviewFingerprint || saved.reviewedFingerprint !== found.reviewFingerprint) return refused('notReviewable')
  }
  const managerSignedAt = timesheetTimestampMs(next.managerSignedAt ?? next.managerSignedAtMs)
  const rowsOf = (value: unknown) => (Array.isArray(value) ? value : []) as Array<{ id?: unknown; reviewFingerprint?: unknown }>
  const summary = timesheetLateExtrasSummary(
    { ...next, extraEntryReviews: entryReviews, managerSignedAt },
    {
      exportedAtStored: storedExported,
      entryFingerprints: {
        ...timesheetEntryFingerprintMap([...rowsOf(next.priceWorkEntries), ...rowsOf(next.expenseEntries)]),
        ...timesheetLateExtraFingerprintMap(rowsOf(next.lateExtras)),
      },
    }
  )
  return {
    refusal: null,
    message: null,
    entry: decided,
    sheet: next,
    reviewWrite,
    entryReviews,
    follows: { reapplySignedCopy: managerSignedAt != null, signOffAgain: summary.signedEntriesChanged },
  }
}
