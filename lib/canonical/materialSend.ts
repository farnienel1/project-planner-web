/**
 * Rulebook 1.147.0 §28 (Android P79, P402–P405): the parts of the material send sheet every app shares — a one-off
 * recipient, the quantity fields of a sent line, the send record and status write with their instants named, what to
 * do when a send fails, and its words. Moved from web `lib/materials/sendListLogic.ts`, `MaterialsSendListSheet.tsx`
 * and `lib/email/resendClient.ts`; the quick retries are the iPhone's (`MaterialRequestSendRetry`). Who may send is
 * `materialOrderAccess.ts`; one wholesaler per order and the resend review are `materialSendReview.ts`.
 */
import { materialSendRecordCreateFields, materialSendStatusWriteFields } from './operationsDocuments'
import { documentInstantMs } from './peopleDocuments'
import { materialQuantityWriteFields } from './materialQuantity'
import { MATERIAL_ORDER_TYPED_RECIPIENTS_MAX, MATERIAL_ORDER_TYPED_RECIPIENTS_MESSAGE, materialRecipientEmailKey } from './materialOrderAccess'

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

// MARK: - A one-off recipient (P402, P403)

/** Shown under the row when an email is typed without a name. */
export const MATERIAL_ONE_OFF_NEEDS_NAME_MESSAGE = 'Add a name to include this email.'

/**
 * A typed recipient not saved on a wholesaler, trimmed; null until there is a name and an email with an "@". The full
 * address check, and at most three of them, is `materialOrderRecipientCheck` when it is sent.
 */
export function materialOneOffRecipient(name: unknown, email: unknown): { name: string; email: string } | null {
  const recipient = { name: text(name), email: text(email) }
  return recipient.name && recipient.email.includes('@') ? recipient : null
}

/** True when an email is typed but no name: it is not sent, and the row shows `MATERIAL_ONE_OFF_NEEDS_NAME_MESSAGE`. */
export function materialOneOffNeedsName(name: unknown, email: unknown): boolean {
  return text(email).includes('@') && !text(name)
}

/** True when `email` is already one of the added rows (`materialRecipientEmailKey`: spaces and letter case ignored). */
export function materialRecipientAdded(rows: ReadonlyArray<{ email?: unknown } | null>, email: unknown): boolean {
  const key = materialRecipientEmailKey(email)
  return key !== '' && (rows || []).some((row) => materialRecipientEmailKey(row?.email) === key)
}

/**
 * 1.160.0 (owner answer, 23 Dec): the one-off rows once `recipient` (from `materialOneOffRecipient`, with whatever else
 * an app's row holds) is added. An email already on the list is replaced by the new row, name, phone and all, so a
 * wrong name can be corrected; the new row goes last. A fourth address is refused with `message`, the rows unchanged:
 * the app shows it and neither adds nor sends — a typed address is never left out of a send without saying so.
 * A filled-in row not added yet (`recipient`) counts the same way for the send; null leaves the rows as they are.
 * Only typed addresses take one of the three places, as `materialOrderRecipientCheck` counts them: with `known`, a
 * saved wholesaler contact's address and the sender's own never do.
 */
export function materialOneOffRecipientsWith<T extends { email?: unknown }>(
  rows: ReadonlyArray<T>,
  recipient: T | null | undefined,
  known?: { savedContactEmails?: ReadonlyArray<unknown> | null; senderEmail?: unknown } | null
): { rows: T[]; message: string | null } {
  if (!recipient) return { rows: [...rows], message: null }
  const free = new Set([...(known?.savedContactEmails ?? []), known?.senderEmail].map(materialRecipientEmailKey).filter(Boolean))
  const takesPlace = (row: T) => !free.has(materialRecipientEmailKey(row.email))
  const others = rows.filter((row) => !materialRecipientAdded([row], recipient.email))
  if (takesPlace(recipient) && others.filter(takesPlace).length >= MATERIAL_ORDER_TYPED_RECIPIENTS_MAX) return { rows: [...rows], message: MATERIAL_ORDER_TYPED_RECIPIENTS_MESSAGE }
  return { rows: [...others, recipient], message: null }
}

// MARK: - The quantity of a sent line (P79 c)

export type MaterialSendQuantityLine = {
  quantity: number
  unit?: unknown
  orderUnit?: unknown
  contentAmount?: unknown
  contentMeasure?: unknown
  quantityText?: unknown
}

/**
 * The quantity fields one line carries in the email request, the WhatsApp message and the send record: the quantity,
 * the order unit and what is in one as the line has them, plus the unit and `lengthDisplay` ("50 m", "150 mm") an
 * older app or email function reads (`materialQuantityWriteFields`). No length → no `lengthDisplay`.
 */
export function materialSendLineQuantityFields<T extends MaterialSendQuantityLine>(line: T) {
  const older = materialQuantityWriteFields(line)
  const length = typeof older.length === 'string' ? older.length : ''
  const lengthUnit = typeof older.lengthUnit === 'string' ? older.lengthUnit.toLowerCase() : 'm'
  return {
    quantity: line.quantity,
    unit: String(older.unit ?? line.unit),
    lengthDisplay: length ? `${length} ${lengthUnit}` : undefined,
    orderUnit: line.orderUnit as T['orderUnit'],
    contentAmount: line.contentAmount as T['contentAmount'],
    contentMeasure: line.contentMeasure as T['contentMeasure'],
    quantityText: line.quantityText as T['quantityText'],
  }
}

// MARK: - What a send writes (P404)

export type MaterialSendRecordCreateDocument = {
  documentId: string
  /** Every field (`materialSendRecordCreateFields`); an instant is epoch milliseconds. */
  set: Record<string, unknown>
  /** The instants in `set` the app writes as its SDK Timestamp: `sentAt`, and `materialsDate` / `deliveryRequiredAt` when stored. */
  timestampFields: string[]
}

/**
 * The new `materialSendRecords/{id}` document, written whole once. Instants go in as epoch milliseconds (an ISO string
 * is read too). Null without an id, a job or `sentAt`: the reader drops such a record.
 */
export function materialSendRecordCreateDocument(
  input: Parameters<typeof materialSendRecordCreateFields>[0]
): MaterialSendRecordCreateDocument | null {
  const sentAt = documentInstantMs(input?.sentAt)
  if (!text(input?.id) || !text(input?.projectId) || sentAt == null) return null
  const set = materialSendRecordCreateFields({
    ...input,
    sentAt,
    materialsDate: documentInstantMs(input.materialsDate),
    deliveryRequiredAt: documentInstantMs(input.deliveryRequiredAt),
  })
  return {
    documentId: set.id as string,
    set,
    timestampFields: ['sentAt', 'materialsDate', 'deliveryRequiredAt'].filter((field) => field in set),
  }
}

export type MaterialSendStatusUpdate = {
  set: ReturnType<typeof materialSendStatusWriteFields> & { lastSentAt: number }
  timestampFields: ['lastSentAt']
  /** Set to the SDK's server time. */
  serverTimeFields: ['updatedAt']
}

/**
 * The partial update of one material line after a send (`materialSendStatusWriteFields` with the instant it was sent).
 * Staff who did not add the line may change only these fields (security rules). Null when `sentAtMs` is no instant.
 */
export function materialSendStatusUpdate(currentStatus: unknown, requestType: unknown, sentAtMs: unknown): MaterialSendStatusUpdate | null {
  const lastSentAt = documentInstantMs(sentAtMs)
  if (lastSentAt == null) return null
  return {
    set: { ...materialSendStatusWriteFields(currentStatus, requestType), lastSentAt },
    timestampFields: ['lastSentAt'],
    serverTimeFields: ['updatedAt'],
  }
}

// MARK: - When a send fails (P405)

/** A send the email service did not confirm, from an app that makes a new request id for each press (web). */
export const MATERIAL_SEND_UNCONFIRMED_MESSAGE = 'The email may not have been sent. Check your sent items before sending again.'

/**
 * The same, from an app that keeps the request id of an unconfirmed send for the next press of the same email: the
 * email function never sends one request id twice. Never shown by an app that does not keep it.
 */
export const MATERIAL_SEND_UNCONFIRMED_SAFE_MESSAGE =
  'The email service did not confirm this send, so it may already have been sent — check your sent items. Pressing Send again is safe: the same email is never sent twice.'

export const MATERIAL_SEND_NOT_ALLOWED_MESSAGE =
  'Could not send this list. Check you are signed in to this organisation and try again.'

/** What the sheet shows for an error: a permission refusal in plain words, any other message as it is. */
export function materialSendFailureMessage(message: unknown): string {
  const shown = typeof message === 'string' ? message : ''
  return /insufficient permissions|permission-denied/i.test(shown) ? MATERIAL_SEND_NOT_ALLOWED_MESSAGE : shown
}

/** Quick retries of one press: two after a dropped connection, one after a send not confirmed; the last wait repeats. */
export const MATERIAL_SEND_RETRY_POLICY = { maxQuickRetries: 2, maxUnconfirmedRetries: 1, delaysSeconds: [0.5, 1.5] } as const

/**
 * How a send failed, as the app read it: `connection` (no answer: dropped, not connected, host not found),
 * `unconfirmed` (timed out, or the function answered `unconfirmed: true`: it may have gone), `stillSending` (the
 * function answered `inProgress: true`), `refused` (any other answer, with its reason).
 */
export type MaterialSendFailure = 'connection' | 'unconfirmed' | 'stillSending' | 'refused'

export type MaterialSendRetryStep =
  | { action: 'retry'; afterSeconds: number }
  /** `offline`: the online-only message (a send is never queued). Any other: that failure's own words. */
  | { action: 'stop'; reason: 'offline' | MaterialSendFailure }

/**
 * What to do after a failed send. A connection failure or an unconfirmed send is tried again at once with the same
 * request id, within `MATERIAL_SEND_RETRY_POLICY`; without a request id nothing is retried, because the function could
 * not tell a retry from a new send. A refusal, and a send still going, stop at once. An unknown failure is a refusal.
 */
export function materialSendRetryStep(input: {
  failure: MaterialSendFailure
  isOnline: boolean
  /** Quick retries already made for this press. */
  retriesSoFar: number
  hasRequestId: boolean
}): MaterialSendRetryStep {
  const failure = input?.failure
  if (failure === 'stillSending') return { action: 'stop', reason: 'stillSending' }
  if (failure !== 'connection' && failure !== 'unconfirmed') return { action: 'stop', reason: 'refused' }
  const { delaysSeconds, maxQuickRetries, maxUnconfirmedRetries } = MATERIAL_SEND_RETRY_POLICY
  const made = Math.max(0, Math.floor(Number(input.retriesSoFar) || 0))
  const limit = failure === 'unconfirmed' ? maxUnconfirmedRetries : maxQuickRetries
  if (input.isOnline === true && input.hasRequestId === true && made < limit) {
    return { action: 'retry', afterSeconds: delaysSeconds[Math.min(made, delaysSeconds.length - 1)] }
  }
  return { action: 'stop', reason: failure === 'unconfirmed' ? 'unconfirmed' : 'offline' }
}
