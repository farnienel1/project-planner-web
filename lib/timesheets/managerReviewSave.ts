/** The reviewer's ⚙ on a price work, expense or late-extra amount: rulebook 1.140.0 `timesheetReviewAmountEdit`. */
import { timesheetReviewAmountEdit } from '@/lib/canonical'
import type { TimesheetDraft } from '@/lib/timesheets/timesheetDraft'

export type AmountEditTarget = { type: 'expense' | 'priceWork'; id: string; late?: boolean }

/** The draft with the new amount on that entry, or the refusal to show. */
export function draftAfterAmountEdit(
  draft: TimesheetDraft,
  target: AmountEditTarget,
  amount: number,
  reviewer: { userId: string; isReviewer: boolean }
): { draft: TimesheetDraft; refusal: string | null } {
  const edited = timesheetReviewAmountEdit({
    sheet: draft,
    list: target.late ? 'lateExtras' : target.type === 'expense' ? 'expenseEntries' : 'priceWorkEntries',
    entryId: target.id,
    newAmount: amount,
    writerUserId: reviewer.userId,
    writerIsReviewer: reviewer.isReviewer,
    reviewedAtMs: Date.now(),
  })
  return { draft: edited.sheet, refusal: edited.message }
}
