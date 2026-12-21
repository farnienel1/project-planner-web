/**
 * Rulebook 1.135.0 §28 (P400, P401): the two checks a material Send runs before it emails anything.
 *
 * - P400 `materialOrderWholesalerCheck`: an order goes to one wholesaler; a quote may go to several.
 * - P401 `partitionMaterialsForResend`: lines already sent for quote or ordered are reviewed before they are sent
 *   again ("Review materials"), with the sheet's words as exports.
 *
 * Moved from web `lib/materials/sendListLogic.ts`; the iPhone's behaviour and words (Views/MaterialsSendListSheet.swift
 * `beginSend`, `ResendDialogState`, `MaterialsResendIncludeExcludeSheet`) are the rule. Status words are read with
 * `normalizeMaterialWorkflowStatus` (no second status list).
 */

import { normalizeDocumentId } from './scheduleSources'
import { normalizeMaterialWorkflowStatus } from './operationsDocuments'

export type MaterialSendRequestKind = 'quote' | 'order'

/** The alert's title when an order's ticked contacts belong to more than one wholesaler (iPhone words). */
export const MATERIAL_ORDER_ONE_WHOLESALER_TITLE = 'Multiple wholesalers'
/** The alert's message when an order's ticked contacts belong to more than one wholesaler (iPhone words). */
export const MATERIAL_ORDER_ONE_WHOLESALER_MESSAGE = 'Orders can only go to one wholesaler at a time.'

export type MaterialOrderWholesalerCheck = { ok: boolean; message: string | null }

/**
 * P400: an `order` is refused when the ticked contacts belong to more than one wholesaler (ids trimmed and compared
 * without case, blanks ignored). A quote is never refused, and a send with no wholesaler (one-off addresses only) is
 * fine. Any `requestType` other than `order` reads as a quote.
 */
export function materialOrderWholesalerCheck(input: {
  requestType: unknown
  wholesalerIds: ReadonlyArray<unknown>
}): MaterialOrderWholesalerCheck {
  if (input?.requestType !== 'order') return { ok: true, message: null }
  const distinct = new Set<string>()
  for (const raw of input?.wholesalerIds || []) {
    const id = normalizeDocumentId(raw)
    if (id) distinct.add(id)
  }
  if (distinct.size > 1) return { ok: false, message: MATERIAL_ORDER_ONE_WHOLESALER_MESSAGE }
  return { ok: true, message: null }
}

export type MaterialResendPartition = {
  /** Ids of lines whose status reads `sentForQuote`, in the order given. */
  alreadyQuoted: string[]
  /** Ids of lines whose status reads `ordered`, in the order given. */
  alreadyOrdered: string[]
  /** Ids of every other line (draft, missing or unknown status), in the order given. */
  fresh: string[]
  /** A quote: any line already quoted. An order: any line already quoted or ordered. */
  needsDialog: boolean
}

/**
 * P401: splits the selected lines by status (`normalizeMaterialWorkflowStatus`) for the resend review. The review
 * ("Review materials") is shown for a quote when any line was already sent for quote, and for an order when any line
 * was already sent for quote or ordered; otherwise every line is sent straight away. Lines with no id are left out.
 */
export function partitionMaterialsForResend(
  lines: ReadonlyArray<{ id?: unknown; status?: unknown }>,
  requestType: unknown
): MaterialResendPartition {
  const alreadyQuoted: string[] = []
  const alreadyOrdered: string[] = []
  const fresh: string[] = []
  for (const line of lines || []) {
    const id = line?.id == null ? '' : String(line.id)
    if (!id) continue
    const status = normalizeMaterialWorkflowStatus(line.status)
    if (status === 'sentForQuote') alreadyQuoted.push(id)
    else if (status === 'ordered') alreadyOrdered.push(id)
    else fresh.push(id)
  }
  const needsDialog =
    requestType === 'quote' ? alreadyQuoted.length > 0 : alreadyQuoted.length > 0 || alreadyOrdered.length > 0
  return { alreadyQuoted, alreadyOrdered, fresh, needsDialog }
}

/** P401: the review's heading line, from how many selected lines were already quoted and ordered (iPhone words). */
export function resendHeadline(quotedCount: number, orderedCount: number): string {
  const hasQuotes = Number(quotedCount) > 0
  const hasOrders = Number(orderedCount) > 0
  if (hasQuotes && hasOrders) return 'Some items have been quoted and some have been ordered'
  if (hasOrders) return 'Some items on this list have already been ordered'
  return 'Some items on this list have already been sent for quote'
}

/** P401: the line under the heading (iPhone words). Any `requestType` other than `quote` reads as an order. */
export function resendSubheadline(requestType: unknown): string {
  if (requestType === 'quote') return 'Choose which previously sent items to include in this quote request.'
  return 'Choose which previously sent items to include in this order.'
}

/** P401: the review sheet's fixed words (iPhone `MaterialsResendIncludeExcludeSheet`). */
export const MATERIAL_RESEND_REVIEW_COPY = Object.freeze({
  title: 'Review materials',
  alreadyQuotedTitle: 'Already sent for quote',
  alreadyOrderedTitle: 'Already ordered',
  newItemsTitle: 'New items',
  excludeHint: 'Tap the red × to exclude an item from this send.',
  cancelLabel: 'Cancel',
  continueLabel: 'Continue',
})
