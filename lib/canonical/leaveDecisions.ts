/**
 * Rulebook 1.131.0 §9 / §4.4 / §13 (Android P272, P274, P275, P281): the annual-leave row actions, the decision
 * actions and notices, refusing a cancellation, and the leave adjustment notices and form words, in one place so
 * web, iOS and Android show and write the same. Plain JSON in and out.
 */

import {
  ANNUAL_LEAVE_ADJUSTED_NOTICE_TYPE,
  ANNUAL_LEAVE_ADJUSTMENT_MAX_DAYS,
  annualLeaveAdjustedNoticeText,
} from './annualLeaveAdjustments'
import { notificationDocumentId } from './bookingLeaveNotices'
import { englishDayKeyText } from './englishText'
import { PENDING_SYNC_MESSAGE } from './writeRules'
import { companyActivityNoticeRows, type CompanyActivityNoticeRow } from './jobForm'
import {
  canDecideLeave,
  holidayCancellationRequested,
  leaveDecisionRequester,
  normalizeHolidayStatus,
  normalizeHolidayTimeSlot,
  type LeaveDecisionViewer,
  type LeaveRosterMember,
} from './leaveRequests'

export { holidayCancellationRequested }

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

type LeaveRecordLike = {
  userId?: string | null
  operativeId?: string | null
  status?: unknown
  cancellationRequestedAt?: unknown
  cancellationRequestedByUserId?: unknown
  /** 1.133.0: the record's last leave day ("YYYY-MM-DD", organisation zone), when the caller has it. */
  endDayKey?: string | null
}

// MARK: - P272 the person's own leave row

export type OwnLeaveRowAction = 'remove' | 'requestCancellation' | 'none'

/**
 * P272: what the person's own leave row offers (web My leave, iOS / Android My leave). 1.133.0 (P300, owner decision
 * 20 Dec, web's behaviour): a self-booker (`canSelfBookAnnualLeave`) removes their own upcoming leave that is not
 * rejected — a rejected record is history, and with `todayDayKey` a record whose `endDayKey` is before today is past
 * (before 1.133.0 every record of a self-booker offered remove). Anyone else may ask to cancel approved leave that
 * has no cancellation request yet (`holidayCancellationRequested`); otherwise nothing (a pending request is edited or
 * withdrawn through its own flow).
 */
export function ownLeaveRowAction(
  record: LeaveRecordLike | null | undefined,
  options: { selfBooks: boolean; todayDayKey?: string | null }
): OwnLeaveRowAction {
  if (!record) return 'none'
  const status = normalizeHolidayStatus(record.status)
  if (options?.selfBooks) {
    if (status === 'rejected') return 'none'
    const today = text(options.todayDayKey)
    const end = text(record.endDayKey)
    if (/^\d{4}-\d{2}-\d{2}$/.test(today) && /^\d{4}-\d{2}-\d{2}$/.test(end) && end < today) return 'none'
    return 'remove'
  }
  if (status === 'approved' && !holidayCancellationRequested(record)) return 'requestCancellation'
  return 'none'
}

/** 1.133.0 (P300): the words of removing your own leave, the same on every app (web's words). */
export const OWN_LEAVE_REMOVE_COPY = Object.freeze({
  confirmTitle: 'Remove this booking?',
  confirmLabel: 'Remove',
  keepLabel: 'Keep it',
  removed: 'Annual leave removed.',
})

export type OwnLeaveRemoveOutcome = 'removed' | 'pendingSync' | 'failed'

/**
 * 1.133.0 (P300): what the app says after a removal of your own leave. `removed` only once the server has confirmed
 * it (`OWN_LEAVE_REMOVE_COPY.removed`); queued offline on iOS / Android it is `pendingSync` (`PENDING_SYNC_MESSAGE`,
 * the row shows `OFFLINE_PENDING_SYNC_LABEL`), never "removed"; refused or failed, `failed` — nothing claims it went.
 */
export function ownLeaveRemoveOutcomeText(outcome: OwnLeaveRemoveOutcome): string {
  if (outcome === 'removed') return OWN_LEAVE_REMOVE_COPY.removed
  if (outcome === 'pendingSync') return PENDING_SYNC_MESSAGE
  return OWN_LEAVE_REMOVE_FAILED_MESSAGE
}

export const OWN_LEAVE_REMOVE_FAILED_MESSAGE = 'That annual leave could not be removed. Check the connection and try again.'

/** 1.133.0 (P159, owner decision 20 Dec): the label before a decision note, web's words, on every app. */
export const LEAVE_DECISION_NOTE_LABEL = 'Manager note'

/** 1.133.0 (P159): "Manager note: Crew covered" for any status; '' when the note is blank. */
export function leaveDecisionNoteText(note: unknown): string {
  const value = text(note)
  return value ? `${LEAVE_DECISION_NOTE_LABEL}: ${value}` : ''
}

// MARK: - P274 decisions

export type LeaveDecisionAction = 'approve' | 'decline' | 'approveCancellation' | 'keepBooking'

/**
 * P274: the buttons a viewer gets on someone's leave record — only when `canDecideLeave` allows it (the requester is
 * `leaveDecisionRequester`): a pending request → approve and decline; approved leave with a cancellation request →
 * approve the cancellation (the record is removed) and keep the booking (the request is refused). Nothing otherwise.
 */
export function leaveDecisionActions(
  viewer: LeaveDecisionViewer | null | undefined,
  record: LeaveRecordLike | null | undefined,
  roster: ReadonlyArray<LeaveRosterMember> | null | undefined
): LeaveDecisionAction[] {
  if (!record) return []
  const status = normalizeHolidayStatus(record.status)
  const cancellation = status === 'approved' && holidayCancellationRequested(record)
  if (status !== 'pending' && !cancellation) return []
  const members = (roster || []).filter((member) => member && text(member.id))
  const requester = leaveDecisionRequester(record, members)
  if (!requester || !canDecideLeave(viewer, requester, members)) return []
  return cancellation ? ['approveCancellation', 'keepBooking'] : ['approve', 'decline']
}

export type HolidayDecisionNoticeKind = 'approved' | 'declined' | 'cancellationApproved' | 'cancellationDeclined'

export const HOLIDAY_DECISION_NOTICE_TITLES: Readonly<Record<HolidayDecisionNoticeKind, string>> = {
  approved: 'Annual Leave Approved',
  declined: 'Annual Leave Declined',
  cancellationApproved: 'Annual Leave Cancelled',
  cancellationDeclined: 'Leave Cancellation Declined',
}

/**
 * The leave dates as the decision notices print them: "8 Dec 2026 (FULL DAY)", or "8 Dec 2026 – 10 Dec 2026 (AM)"
 * for a range (organisation-zone day keys, `englishDayKeyText` 'dayShortMonthYear'; the slot as stored, upper case).
 */
export function holidayDecisionDateText(input: { startDayKey: unknown; endDayKey?: unknown; timeSlot?: unknown }): string {
  const start = englishDayKeyText(text(input?.startDayKey), 'dayShortMonthYear')
  if (!start) return ''
  const endKey = text(input?.endDayKey)
  const end = endKey && endKey !== text(input?.startDayKey) ? englishDayKeyText(endKey, 'dayShortMonthYear') : ''
  const slot = normalizeHolidayTimeSlot(input?.timeSlot)
  return `${end ? `${start} – ${end}` : start} (${slot})`
}

/**
 * P274: the inbox row a leave decision writes for the requester (the recipient is `holidayDecisionRecipients`; null
 * when there is none). Web's words and de-dupe key (`holidayDecision|{id}|{user}|{true|false}[|cancellation]`), so a
 * cancellation decision never reuses the original decision's row. Types `holiday_request_approved` /
 * `holiday_request_declined`; `relatedId` the leave record.
 */
export function holidayDecisionNotice(input: {
  kind: HolidayDecisionNoticeKind
  holidayId: string
  recipientUserId: string
  decidedByName?: unknown
  startDayKey: unknown
  endDayKey?: unknown
  timeSlot?: unknown
  reason?: unknown
}): { id: string; type: string; title: string; message: string; userId: string; relatedId: string } | null {
  const holidayId = text(input?.holidayId)
  const userId = text(input?.recipientUserId)
  const kind = input?.kind
  if (!holidayId || !userId || !Object.prototype.hasOwnProperty.call(HOLIDAY_DECISION_NOTICE_TITLES, kind)) return null
  const approved = kind === 'approved' || kind === 'cancellationApproved'
  const cancellation = kind === 'cancellationApproved' || kind === 'cancellationDeclined'
  const who = text(input.decidedByName) || 'Manager'
  const dates = holidayDecisionDateText(input)
  const when = dates ? ` for ${dates}` : ''
  let message: string
  if (kind === 'approved') message = `${who} approved your annual leave request${when}.`
  else if (kind === 'declined') {
    const note = text(input.reason)
    message = note ? `${who} declined your annual leave request${when}. ${note}` : `${who} declined your annual leave request${when}.`
  } else if (kind === 'cancellationApproved') message = `${who} accepted your request to cancel annual leave${when}.`
  else message = `${who} declined your request to cancel annual leave${when}. Your leave still stands.`
  const key = `holidayDecision|${holidayId}|${userId}|${approved}${cancellation ? '|cancellation' : ''}`
  return {
    id: notificationDocumentId(key),
    type: approved ? 'holiday_request_approved' : 'holiday_request_declined',
    title: HOLIDAY_DECISION_NOTICE_TITLES[kind],
    message,
    userId,
    relatedId: holidayId,
  }
}

// MARK: - P275 refusing a cancellation

/** Fields a decision stamps with the server time (the app adds its SDK server timestamp for each). */
export const HOLIDAY_DECISION_SERVER_TIME_FIELDS = ['approvedAt'] as const

/**
 * P275: "Keep booking" — the cancellation request is refused, the leave stands. A partial update that clears both
 * request fields (null, as the iPhone writes) plus write metadata; status, decider and note are not touched.
 */
export function holidayCancellationRefusalWriteFields(): {
  set: { cancellationRequestedAt: null; cancellationRequestedByUserId: null }
  withWriteMetadata: true
} {
  return { set: { cancellationRequestedAt: null, cancellationRequestedByUserId: null }, withWriteMetadata: true }
}

// MARK: - P281 adjustments

export const ANNUAL_LEAVE_ADJUSTMENT_STEP_DAYS = 0.5
export const ANNUAL_LEAVE_ADJUSTMENT_MIN_DAYS = 0.5

export const ANNUAL_LEAVE_ADJUSTMENT_COPY = {
  heading: 'Adjust leave for this year',
  addDays: 'Add days',
  takeOffDays: 'Take off days',
  reasonLabel: 'Reason (required)',
  save: 'Save adjustment',
  saving: 'Saving…',
  failed: 'That adjustment could not be saved.',
  successTitle: 'Success',
} as const

export function annualLeaveAdjustmentTitle(personName: unknown): string {
  const name = text(personName)
  return name ? `Adjust ${name}'s leave` : ANNUAL_LEAVE_ADJUSTMENT_COPY.heading
}

export function annualLeaveAdjustmentSuccessMessage(personName: unknown): string {
  return `Annual leave adjusted for ${text(personName) || 'this person'}.`
}

/** A finite number, or a non-blank numeric string; null for anything else (null, '', true…). */
function finiteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  return null
}

function dayCount(n: number): string {
  const abs = Math.abs(n)
  const unit = abs === 1 ? 'day' : 'days'
  return `${n < 0 ? '−' : ''}${abs} ${unit}`
}

/**
 * P281: the line under the form — what remaining becomes after the adjustment ("Remaining becomes 23.5 days.",
 * "Remaining becomes −1 day — below zero."; half days, §4.4 allows below zero). Null when either figure is not a number.
 */
export function annualLeaveAdjustmentPreview(input: { remaining: unknown; days: unknown }): {
  after: number
  belowZero: boolean
  text: string
} | null {
  const remaining = finiteNumber(input?.remaining)
  const days = finiteNumber(input?.days)
  if (remaining == null || days == null) return null
  const after = Math.round((remaining + days) * 2) / 2
  const belowZero = after < 0
  return { after, belowZero, text: `Remaining becomes ${dayCount(after)}${belowZero ? ' — below zero' : ''}.` }
}

/**
 * P281: the company-activity rows an adjustment writes (`annualLeaveAdjustedRecipients`: every admin, never the
 * actor), with fixed ids (`annualLeaveAdjusted|{adjustmentId}|{recipient}`) so a retry never writes two, `relatedId`
 * the person (opens their annual leave page) and the reason as the inbox-only `detail`.
 */
export function annualLeaveAdjustedNotices(input: {
  adjustmentId: string
  personId: string
  days: unknown
  reason: unknown
  personName: unknown
  actorName: unknown
  organizationId: string
  actorUserId: string
  actorEmail?: string | null
  roster: Parameters<typeof companyActivityNoticeRows>[0]['roster']
}): Array<CompanyActivityNoticeRow & { detail: string | null }> {
  const adjustmentId = text(input?.adjustmentId)
  const personId = text(input?.personId)
  const days = Number(input?.days)
  if (!adjustmentId || !personId || !Number.isFinite(days) || days === 0 || Math.abs(days) > ANNUAL_LEAVE_ADJUSTMENT_MAX_DAYS) return []
  const words = annualLeaveAdjustedNoticeText(input)
  return companyActivityNoticeRows({
    type: ANNUAL_LEAVE_ADJUSTED_NOTICE_TYPE,
    title: words.title,
    message: words.message,
    key: `annualLeaveAdjusted|${adjustmentId}`,
    relatedId: personId,
    organizationId: input.organizationId,
    actorUserId: input.actorUserId,
    actorEmail: input.actorEmail ?? null,
    roster: input.roster,
  }).map((row) => ({ ...row, detail: words.detail }))
}
