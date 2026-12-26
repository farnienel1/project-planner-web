/**
 * A line manager's changes on the person's own timesheet (rulebook §8, Android launch P494): one rule for a line's
 * amount, one for the totals under the lines, and their words. Moved from web (`showsTimesheetAdjustment`, the totals
 * block of `TimesheetPeriodPage`); when the note shows is the iPhone's rule (owner decision 23 Dec).
 */
import { zoneOrLondon } from './dayKeys'
import { englishInstantDayText } from './englishText'
import { formatMoney } from './money'
import { documentInstantMs } from './peopleDocuments'
import { normalizeDocumentId } from './scheduleSources'
import { payrollLineReview, timesheetEntryEffectiveAmount, type PayrollLineLiveBooking, type TimesheetEntryDecision } from './timesheetEntryReviews'
import { timesheetLineDisplay } from './timesheetLineDisplay'
import { parseTimesheetStatusFields } from './timesheetPeriod'
import { timesheetSheetIsRevision } from './timesheetSnapshot'
import { timesheetTotals, type TimesheetTotals, type TimesheetTotalsInput, type TimesheetTotalsLine } from './timesheetTotals'

/** The totals row for price work and expenses, before and after the line manager signed. */
export const TIMESHEET_EXTRAS_TOTAL_LABEL = 'Extras (price work & expenses)'
export const TIMESHEET_APPROVED_EXTRAS_TOTAL_LABEL = 'Approved extras'
/** Under the total when the line manager's changes moved it. */
export const TIMESHEET_ADJUSTED_TOTAL_NOTE = 'Includes line manager adjustments'
export const TIMESHEET_PRICE_WORK_LIST_TITLE = 'Price Work'
export const TIMESHEET_PRICE_WORK_REVIEWED_LIST_TITLE = 'Price work (after review)'
export const TIMESHEET_EXPENSES_LIST_TITLE = 'Expenses'
export const TIMESHEET_EXPENSES_REVIEWED_LIST_TITLE = 'Expenses (after review)'

/** Two totals this close are the same money. */
const HALF_A_PENNY = 0.005

export type TimesheetDecisionsApply = {
  /** On the lines: their amounts, their status words, and the invoice's rows for them (`timesheetLineAmountShown`). */
  onLines: boolean
  /** In the total and the invoice (`timesheetTotals` `extrasMode: 'decided'`): on a revision always. */
  inTotals: boolean
}

/**
 * 1.171.0 (Android launch P764; moved from web and iPhone, unchanged): whether the line manager's decisions count on the
 * person's own timesheet. They do as soon as they are made, before anybody signs too, as in the copy a signature makes
 * (1.167.0). An exported sheet keeps the figures it was exported with: the decided ones when a line manager had signed it or
 * it holds a signed copy, the submitted ones when neither. A revision's entries carry the decisions they were copied with,
 * so its total is always the decided one. For whoever reviews the sheet (`viewerIsReviewer`) the total always is.
 */
export function timesheetDecisionsApply(
  sheet: Record<string, unknown> | null | undefined,
  viewer?: { viewerIsReviewer?: boolean | null } | null
): TimesheetDecisionsApply {
  const { managerSignedAtMs, exportedAtMs } = parseTimesheetStatusFields(sheet)
  const copy = sheet?.weeklyReportOverride
  const onLines = managerSignedAtMs != null || exportedAtMs == null || (Boolean(copy) && typeof copy === 'object')
  return { onLines, inTotals: onLines || timesheetSheetIsRevision(sheet) || viewer?.viewerIsReviewer === true }
}

/** The headings over the person's price work and expenses. */
export function timesheetEntryListTitles(managerHasSigned: boolean): { priceWork: string; expenses: string } {
  return managerHasSigned
    ? { priceWork: TIMESHEET_PRICE_WORK_REVIEWED_LIST_TITLE, expenses: TIMESHEET_EXPENSES_REVIEWED_LIST_TITLE }
    : { priceWork: TIMESHEET_PRICE_WORK_LIST_TITLE, expenses: TIMESHEET_EXPENSES_LIST_TITLE }
}

/**
 * One line's amount: a declined line shows 0 and an edited one its new amount, each with the old amount (`was`) struck
 * through beside it; a declined one the person changed since shows 0 the same way (1.167.0,
 * `timesheetEntryDeclinedWaiting`). Everything else, and an edit back to the same amount, shows the line's own amount alone.
 * `decisionsApply`: `timesheetDecisionsApply(sheet).onLines`, or this is the line manager's own review.
 */
export function timesheetLineAmountShown(input: {
  amount: number
  /** What the decision pays (`timesheetEntryEffectiveAmount`). */
  paidAmount: number
  decision: string | null | undefined
  decisionsApply: boolean
}): { amount: number; was: number | null } {
  const { amount, paidAmount, decision } = input
  const changed = decision === 'declined' || (amount !== paidAmount && (decision === 'edited' || (decision === 'pending' && paidAmount === 0)))
  return input.decisionsApply && changed ? { amount: paidAmount, was: amount } : { amount, was: null }
}

type Row = Record<string, unknown>
const rowsOf = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((row): row is Row => Boolean(row) && typeof row === 'object') : [])
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

/**
 * How far the line manager's edits and declines moved the total: each changed row's own amount against what it pays.
 * From the signed copy when there is one (its rows say `edited` / `declined`), else from the live decisions. A late
 * extra is an addition, not a change; the overtime part an Edit hours review added (`reviewPartOf`) had no amount of
 * its own. Null when a changed row's own amount is no longer on the sheet: it was changed, by how much is unknown.
 */
function movedBy<L extends TimesheetTotalsLine>(input: TimesheetTotalsInput<L>): number | null {
  const sheet = (input.sheet && typeof input.sheet === 'object' ? input.sheet : {}) as Row
  const copy = sheet.weeklyReportOverride as Row | null | undefined
  const byId = (rows: ReadonlyArray<unknown>) => new Map((rows as Row[]).map((row) => [normalizeDocumentId(row.id), num(row.amount)]))
  const lines = (input.payrollLines ?? []) as ReadonlyArray<L>
  const lists = [
    ['priceWork', 'priceWorkEntries', 'priceWork'],
    ['expenses', 'expenseEntries', 'expense'],
  ] as const
  let moved = 0
  if (copy && typeof copy === 'object') {
    const parts: Array<[Row[], Map<string, number>]> = [
      [rowsOf(copy.lines).filter((row) => row.isPayeDay !== true && row.isLeave !== true), byId(lines)],
      ...lists.map(([key, entries]): [Row[], Map<string, number>] => [rowsOf(copy[key]).filter((row) => row.lateExtra !== true), byId(rowsOf(sheet[entries]))]),
    ]
    for (const [rows, own] of parts) {
      for (const row of rows) {
        if (row.decision !== 'edited' && row.decision !== 'declined') continue
        const original = row.reviewPartOf ? 0 : own.get(normalizeDocumentId(row.id))
        if (original == null) return null
        moved += original - (row.decision === 'declined' ? 0 : num(row.amount))
      }
    }
    return moved
  }
  const own = timesheetTotals({ ...input, extrasMode: 'raw', asSubmitted: true })
  const decided = timesheetTotals({ ...input, extrasMode: 'decided', applyLabourReviews: true })
  return own.total - decided.total
}

export type TimesheetTotalsShown = {
  totals: TimesheetTotals
  /** The price work and expenses row: its words, its amount, and the amount entered when the line manager changed it. */
  extrasLabel: string
  extras: number
  extrasWas: number | null
  /** Whether the row shows (1.188.0): when anything was submitted, also after all of it was declined ("£24.00" struck, "£0.00"). */
  extrasShown: boolean
  /** `TIMESHEET_ADJUSTED_TOTAL_NOTE` when the total differs from what was submitted, else null. */
  note: string | null
}

/** The person's totals block: `timesheetTotals` for these inputs, with the words and the struck amount beside them. */
export function timesheetTotalsShown<L extends TimesheetTotalsLine>(input: TimesheetTotalsInput<L> & { managerHasSigned: boolean }): TimesheetTotalsShown {
  const { managerHasSigned, ...totalsInput } = input
  const totals = timesheetTotals(totalsInput)
  const moved = managerHasSigned ? movedBy(totalsInput) : 0
  return {
    totals,
    extrasLabel: managerHasSigned ? TIMESHEET_APPROVED_EXTRAS_TOTAL_LABEL : TIMESHEET_EXTRAS_TOTAL_LABEL,
    extras: totals.extras,
    extrasWas: managerHasSigned && Math.abs(totals.extras - totals.submittedExtras) >= HALF_A_PENNY ? totals.submittedExtras : null,
    extrasShown: totals.extras > 0 || totals.submittedExtras > 0,
    note: managerHasSigned && moved != null && Math.abs(moved) >= HALF_A_PENNY ? TIMESHEET_ADJUSTED_TOTAL_NOTE : null,
  }
}

/** The card on the person's signed-off sheet that lists what the line manager changed (1.178.0, Android P759). */
export const TIMESHEET_ADJUSTMENTS_HEADING = 'Line manager adjustments'

/** The sentence under it. `managerName`: the name the line manager signed with (`managerSignedByName`). */
export function timesheetAdjustmentsSummary(managerName: string | null | undefined): string {
  return `${managerName || 'Line manager'} reviewed your timesheet. Struck-through amounts are what you submitted; coloured amounts are what will be paid.`
}

type AdjustedEntry = { title: string; amount: number; managerDecision?: TimesheetEntryDecision | null; managerRevisedAmount?: number | null }

export type TimesheetEntryAdjustmentRow = {
  /** "Expense: Parking", "Price work: Extra first fix". */
  title: string
  decision: 'declined' | 'edited'
  /** "£80.00 → £60.00" for an edited one, else null. */
  detail: string | null
}

/**
 * 1.178.0 (Android P759; moved from web and iPhone): the card's rows for price work and expenses, the expenses first. Only
 * the declined and the edited ones; one that waits for a review is not listed. The days follow them:
 * `timesheetDayAdjustmentRows`.
 */
export function timesheetEntryAdjustmentRows(input: {
  expenseEntries?: ReadonlyArray<AdjustedEntry> | null
  priceWorkEntries?: ReadonlyArray<AdjustedEntry> | null
  currency?: unknown
}): TimesheetEntryAdjustmentRow[] {
  const money = (amount: number) => formatMoney(amount, input.currency)
  const rows = (kind: string, entries: ReadonlyArray<AdjustedEntry> | null | undefined) =>
    (entries || []).flatMap(({ title, amount, managerDecision, managerRevisedAmount }): TimesheetEntryAdjustmentRow[] => {
      if (managerDecision !== 'declined' && managerDecision !== 'edited') return []
      const detail = managerDecision === 'edited' ? `${money(amount)} → ${money(managerRevisedAmount ?? amount)}` : null
      return [{ title: `${kind}: ${title}`, decision: managerDecision, detail }]
    })
  return [...rows('Expense', input.expenseEntries), ...rows('Price work', input.priceWorkEntries)]
}

/** A payroll line of the sheet as it is now: its day, its job, what it pays unreviewed, and what a review is checked against. */
export type TimesheetDayAdjustmentLine = PayrollLineLiveBooking & {
  id: string
  /** The day: an instant, or its epoch milliseconds. */
  date?: unknown
  amount?: number | null
  jobNumber?: string | null
  projectName?: string | null
}

/**
 * Owner 26 Dec, point 20 (the iPhone's card): its rows for days, after the entries, in the lines' order. Only a day still
 * on the timesheet, whose decision still counts (`payrollLineReview`: not one made before the booking changed):
 * "Day adjusted · Mon 23 Nov · J-1042 · Station Road" with "£255.00 → £200.00", or "Day removed · …" without an amount.
 */
export function timesheetDayAdjustmentRows(input: {
  /** The sheet, for its `payrollLineReviews`. */
  sheet: Record<string, unknown> | null | undefined
  lines: ReadonlyArray<TimesheetDayAdjustmentLine> | null | undefined
  timeZone?: string | null
  currency?: unknown
}): TimesheetEntryAdjustmentRow[] {
  const money = (amount: number) => formatMoney(amount, input.currency)
  return (input.lines ?? []).flatMap((line): TimesheetEntryAdjustmentRow[] => {
    const review = payrollLineReview(input.sheet, line.id, line)
    if (review?.decision !== 'declined' && review?.decision !== 'edited') return []
    const at = documentInstantMs(line.date)
    const day = at == null ? '' : englishInstantDayText(new Date(at), zoneOrLondon(input.timeZone), 'shortWeekdayDayShortMonth')
    const words = [review.decision === 'declined' ? 'Day removed' : 'Day adjusted', day, timesheetLineDisplay(line).title]
    const paid = timesheetEntryEffectiveAmount(review.decision, review.revisedAmount, num(line.amount))
    const detail = review.decision === 'edited' ? `${money(num(line.amount))} → ${money(paid)}` : null
    return [{ title: words.filter(Boolean).join(' · '), decision: review.decision, detail }]
  })
}
