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
import { isGhostUser } from './userRosterSegment'
import { isPlaceholderOperativeRosterRow } from './rosterPlaceholders'
import { PENDING_SYNC_MESSAGE } from './writeRules'
import {
  leaveCancellationRequestKeyPart,
  lineManagerPeerNoticeKey,
  lineManagerPeerRecipients,
  NOTICE_PERSON_UNKNOWN_NAME,
  noticePersonName,
  type NotificationPerson,
} from './notificationRecipients'
import { companyActivityNoticeRows, type CompanyActivityNoticeRow } from './jobForm'
import {
  canDecideLeave,
  decidesAnyLeave,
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

/**
 * §9 (owner, 26 Dec): whether the person may change their own record between full day and half day
 * (`holidaySlotChangeWriteFields`), as the security rules allow it. A request that still waits is theirs to change;
 * approved leave only for somebody who may book their own leave in the open company (`canSelfBookAnnualLeave`).
 * Approved leave stored under an older id of theirs (an invitation) is somebody else's to the server: only an admin of
 * the open company outside operative mode changes it. `viewer` is the signed-in person; without it the record counts as
 * stored under their own id.
 */
export function ownLeaveSlotChangeAllowed(
  record: LeaveRecordLike | null | undefined,
  options: { selfBooks: boolean; viewer?: LeaveDecisionViewer | null }
): boolean {
  if (!record) return false
  const status = normalizeHolidayStatus(record.status)
  if (status === 'pending') return true
  if (status !== 'approved') return false
  const me = text(options?.viewer?.id)
  if (!me || text(record.userId) === me || text(record.operativeId) === me) return options?.selfBooks === true
  return decidesAnyLeave(options?.viewer)
}

/** §9 (owner, 26 Dec): stands beside every field where somebody writes a note on annual leave (request, book, edit, refuse). */
export const LEAVE_NOTE_HINT = "Please don't write medical details here."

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
  const waiting = leaveDecisionsWaiting(record)
  if (!record || waiting.length === 0) return []
  const members = (roster || []).filter((member) => member && text(member.id))
  const requester = leaveDecisionRequester(record, members)
  return requester && canDecideLeave(viewer, requester, members) ? waiting : []
}

/** What a record is waiting for, whoever looks at it: a pending request, or approved leave with a cancellation asked. */
function leaveDecisionsWaiting(record: LeaveRecordLike | null | undefined): LeaveDecisionAction[] {
  if (!record) return []
  const status = normalizeHolidayStatus(record.status)
  if (status === 'pending') return ['approve', 'decline']
  return status === 'approved' && holidayCancellationRequested(record) ? ['approveCancellation', 'keepBooking'] : []
}

/**
 *  - `open`: the stored record still waits for this decision: write it.
 *  - `made`: the server already has this decision by this person (their own save, whose answer was lost): it is saved,
 *    and nothing is written again.
 *  - `closed`: it was decided, changed (also: other days than this person's screen showed) or withdrawn by somebody else. Nothing is written, the first decision stands, and
 *    the person is told `LEAVE_DECISION_CLOSED_MESSAGE`.
 */
export type LeaveDecisionState = 'open' | 'made' | 'closed'

/** The days a leave record is for, as `parseHolidayDocument` gives them. */
type LeaveDays = { startDayKey?: string | null; endDayKey?: string | null; timeSlot?: unknown }

/**
 * Two managers decide the same request at the same moment (owner's list, point 34): the first decision stands. An app
 * reads the record from the server in the transaction that writes the decision, and asks this with what it read
 * (`stored`: null when the record is gone). `sentBefore`: this same press has already sent its write once and the
 * transaction runs again, which is how a removed record or a kept booking is known to be this person's own. `seen`: the
 * days on this person's screen: other days are never decided on without being shown first. Left out: not compared.
 */
export function leaveDecisionState(input: {
  action: LeaveDecisionAction
  approverUid: string
  stored: (LeaveRecordLike & LeaveDays & { approvedByUserId?: unknown }) | null | undefined
  sentBefore?: boolean | null
  seen?: LeaveDays | null
}): LeaveDecisionState {
  const { action, stored } = input ?? {}
  if (leaveDecisionsWaiting(stored).includes(action)) {
    const other = (['startDayKey', 'endDayKey', 'timeSlot'] as const).some((field) => {
      const [was, is] = [text(input.seen?.[field]), text(stored?.[field])]
      return was !== '' && is !== '' && was.toUpperCase() !== is.toUpperCase()
    })
    return other ? 'closed' : 'open'
  }
  const status = stored ? normalizeHolidayStatus(stored.status) : null
  if (action === 'approveCancellation') return !stored && input?.sentBefore ? 'made' : 'closed'
  if (action === 'keepBooking') return status === 'approved' && input?.sentBefore ? 'made' : 'closed'
  const me = text(input?.approverUid)
  const mine = Boolean(me) && text(stored?.approvedByUserId) === me && !holidayCancellationRequested(stored)
  return mine && status === (action === 'approve' ? 'approved' : 'rejected') ? 'made' : 'closed'
}

/** 1.190.0 (owner's list, point 34): what the second manager is told. */
export const LEAVE_DECISION_CLOSED_MESSAGE =
  'This request was already decided or changed by somebody else. Your decision was not saved. Look at it again.'

/** Who a notice names: a name, or the person themself (named with `noticePersonName`: name, else email). */
type NoticeActor = Parameters<typeof noticePersonName>[0]

/**
 * P500: the name a leave notice starts with. The passed name, else the person's, else the notice's own word.
 * `noticePersonName`'s "Someone" counts as no name, so an app that passes its answer still gets "Your manager" /
 * "Manager" (owner decision 21 Dec, P410).
 */
function noticeActorName(name: unknown, person: NoticeActor, blankWord: string): string {
  const known = (value: string) => (value && value !== NOTICE_PERSON_UNKNOWN_NAME ? value : '')
  return known(text(name)) || known(noticePersonName(person)) || blankWord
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
 * when there is none). Web's words and de-dupe key (`holidayDecision|{id}|{user}|{true|false}[|cancellation[|req{s}]]`),
 * so a cancellation decision never reuses the original decision's row, nor the answer to an earlier request's. Types `holiday_request_approved` /
 * `holiday_request_declined`; `relatedId` the leave record.
 */
export function holidayDecisionNotice(input: {
  kind: HolidayDecisionNoticeKind
  holidayId: string
  recipientUserId: string
  decidedByName?: unknown
  /** The decider's own record, instead of a name (P500); a blank one reads "Manager". */
  decidedBy?: NoticeActor
  startDayKey: unknown
  endDayKey?: unknown
  timeSlot?: unknown
  reason?: unknown
  /** A cancellation decision: the record's `cancellationRequestedAt` (epoch ms) as decided on, so each answer is told. */
  cancellationRequestedAtMs?: number | null
}): { id: string; type: string; title: string; message: string; userId: string; relatedId: string } | null {
  const holidayId = text(input?.holidayId)
  const userId = text(input?.recipientUserId)
  const kind = input?.kind
  if (!holidayId || !userId || !Object.prototype.hasOwnProperty.call(HOLIDAY_DECISION_NOTICE_TITLES, kind)) return null
  const approved = kind === 'approved' || kind === 'cancellationApproved'
  const cancellation = kind === 'cancellationApproved' || kind === 'cancellationDeclined'
  const who = noticeActorName(input.decidedByName, input.decidedBy, 'Manager')
  const dates = holidayDecisionDateText(input)
  const when = dates ? ` for ${dates}` : ''
  let message: string
  if (kind === 'approved') message = `${who} approved your annual leave request${when}.`
  else if (kind === 'declined') {
    const note = text(input.reason)
    message = note ? `${who} declined your annual leave request${when}. ${note}` : `${who} declined your annual leave request${when}.`
  } else if (kind === 'cancellationApproved') message = `${who} accepted your request to cancel annual leave${when}.`
  else message = `${who} declined your request to cancel annual leave${when}. Your leave still stands.`
  const key = `holidayDecision|${holidayId}|${userId}|${approved}${cancellation ? `|cancellation${leaveCancellationRequestKeyPart(input.cancellationRequestedAtMs)}` : ''}`
  return {
    id: notificationDocumentId(key),
    type: approved ? 'holiday_request_approved' : 'holiday_request_declined',
    title: HOLIDAY_DECISION_NOTICE_TITLES[kind],
    message,
    userId,
    relatedId: holidayId,
  }
}

export const LINE_MANAGER_PEER_NOTICE_TYPE = 'line_manager_peer_update'
export const LINE_MANAGER_PEER_NOTICE_TITLE = 'Line manager update'

/**
 * P664: the inbox rows (no push) a leave decision writes for the person's other line managers, one per
 * `lineManagerPeerRecipients(subject, decider, roster)`, ready to save: never the decider, never the person. The words
 * web and the iPhone have always written: "{decider} {approved|declined} {name}'s annual leave request. {dates}"
 * ("annual leave cancellation" for a request to cancel), no decline reason. The dates (`holidayDecisionDateText`, the
 * organisation's days), the decider's name and (1.178.0) the holiday and the decision are part of the id
 * (`lineManagerPeerNoticeKey`), so an app never words them itself. `kind` is the one `holidayDecisionNotice` gets; a cancellation is one when the record as decided on asks for it
 * (`holidayCancellationRequested`). None without a holiday id, a day or a person.
 */
export function leaveDecisionPeerNotices(input: {
  kind: HolidayDecisionNoticeKind
  holidayId: string
  /** Whose leave it is, and their `personSignatureName` (first name and surname, else the email; blank reads "Someone"). */
  subject: NotificationPerson
  subjectName: unknown
  decider: NotificationPerson
  /** The decider's `personSignatureName`; blank reads "Manager". Part of the id. */
  decidedByName?: unknown
  startDayKey: unknown
  endDayKey?: unknown
  timeSlot?: unknown
  /** As `holidayDecisionNotice`. */
  cancellationRequestedAtMs?: number | null
  roster: Parameters<typeof lineManagerPeerRecipients>[2]
}): Array<{ id: string; type: string; title: string; message: string; userId: string; relatedId: string }> {
  const holidayId = text(input?.holidayId)
  const kind = input?.kind
  const dates = holidayDecisionDateText(input)
  if (!holidayId || !dates || !input.subject || !Object.prototype.hasOwnProperty.call(HOLIDAY_DECISION_NOTICE_TITLES, kind)) return []
  const actorName = text(input.decidedByName) || 'Manager'
  const verb = kind === 'approved' || kind === 'cancellationApproved' ? 'approved' : 'declined'
  const asked = kind === 'approved' || kind === 'declined' ? 'annual leave request' : 'annual leave cancellation'
  const name = text(input.subjectName) || NOTICE_PERSON_UNKNOWN_NAME
  const cancellationRequestedAtMs = asked === 'annual leave cancellation' ? input.cancellationRequestedAtMs : null
  return lineManagerPeerRecipients(input.subject, input.decider, input.roster).map((peerId) => ({
    id: notificationDocumentId(lineManagerPeerNoticeKey({ actorName, actionSummary: dates, peerId, actionVerb: verb, leave: { kind, holidayId, cancellationRequestedAtMs } }) ?? ''),
    type: LINE_MANAGER_PEER_NOTICE_TYPE,
    title: LINE_MANAGER_PEER_NOTICE_TITLE,
    message: `${actorName} ${verb} ${name}'s ${asked}. ${dates}`,
    userId: peerId,
    relatedId: holidayId,
  }))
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

// MARK: - 1.137.0 (Android P410, P411) leave booked, changed or removed by a manager or admin

export type LeaveChangedForPersonNotice = { id: string; type: string; title: string; message: string; userId: string; relatedId: string }

export const HOLIDAY_BOOKED_FOR_YOU_NOTICE_TITLE = 'Annual Leave Booking Confirmation'
export const HOLIDAY_CANCELLED_BY_MANAGER_NOTICE_TITLE = 'Annual Leave Cancelled'

type LeaveChangedNoticeInput = {
  holidayId: string
  /** `holidayDecisionRecipients(person, actor, roster)[0]`; blank → null (nobody, e.g. the person did it themself). */
  recipientUserId: string
  startDayKey: unknown
  endDayKey?: unknown
  timeSlot?: unknown
  /** The person whose leave it is: a ghost operative (`isGhostUser`) is never told (`ghostLeaveBooking.notify`). */
  person?: { ghost?: unknown } | null
}

function leaveChangedNotice(
  input: LeaveChangedNoticeInput,
  shape: { prefix: string; type: string; title: string; message: (who: string, when: string) => string; change?: string[] | null },
  who: string
): LeaveChangedForPersonNotice | null {
  const holidayId = text(input?.holidayId)
  const userId = text(input?.recipientUserId)
  if (!holidayId || !userId || isGhostUser(input?.person)) return null
  const dates = holidayDecisionDateText(input)
  return {
    // The iPhone's key: the leave record's id upper case (its `uuidString`), as `holidayRequestNotice` (1.123.0).
    id: notificationDocumentId([shape.prefix, holidayId.toUpperCase(), userId, ...(shape.change ?? [])].join('|')),
    type: shape.type,
    title: shape.title,
    // The iPhone always writes "for " before the dates, and the leave id upper case as the row's relatedId.
    message: shape.message(who, ` for ${dates}`),
    userId,
    relatedId: holidayId.toUpperCase(),
  }
}

/**
 * P410 (a): the inbox row when a manager or admin books approved leave for someone, or changes its slot
 * (`holiday_booked_for_you`), in the iPhone's words: "Pat Lee booked your annual leave for 8 Dec 2026 (FULL DAY). Tap to
 * view your annual leave." Pass `bookedByName`, or the person as `bookedBy` (P500). Dates are `holidayDecisionDateText` (organisation days, "8 Dec 2026 – 10 Dec 2026 (AM)"). A
 * blank name reads "Your manager". De-dupe key `annualLeaveBooked|{LEAVE ID}|{recipient}`. Null for a ghost.
 * 1.198.0: `changedAtMs`, the moment the leave was changed (epoch ms, the `updatedAt` of that save), for a change of
 * leave that stands already: its row has an id of its own (`…|{first day}|{last day}|{SLOT}|{ms}`), because the row of
 * the booking itself is there and a row is created once. Leave it out when the leave is booked.
 */
export function holidayBookedForYouNotice(
  input: LeaveChangedNoticeInput & { bookedByName?: unknown; bookedBy?: NoticeActor; changedAtMs?: unknown }
): LeaveChangedForPersonNotice | null {
  const changedAt = Number(input?.changedAtMs)
  const change =
    input?.changedAtMs != null && Number.isFinite(changedAt)
      ? [text(input.startDayKey), text(input.endDayKey) || text(input.startDayKey), text(input.timeSlot).toUpperCase(), String(Math.round(changedAt))]
      : null
  return leaveChangedNotice(
    input,
    {
      prefix: 'annualLeaveBooked',
      type: 'holiday_booked_for_you',
      title: HOLIDAY_BOOKED_FOR_YOU_NOTICE_TITLE,
      message: (who, when) => `${who} booked your annual leave${when}. Tap to view your annual leave.`,
      change,
    },
    noticeActorName(input?.bookedByName, input?.bookedBy, 'Your manager')
  )
}

/**
 * P410 (a): the inbox row when a manager or admin removes someone's approved leave (`holiday_cancelled_by_manager`),
 * the iPhone's words: "Pat Lee has cancelled your annual leave request for 8 Dec 2026 (FULL DAY)." Pass
 * `managerName`, or the person as `manager` (P500). A blank name reads "Manager". De-dupe key `annualLeaveCancelled|{LEAVE ID}|{recipient}`. Null for a ghost.
 */
export function holidayCancelledByManagerNotice(input: LeaveChangedNoticeInput & { managerName?: unknown; manager?: NoticeActor }): LeaveChangedForPersonNotice | null {
  return leaveChangedNotice(
    input,
    {
      prefix: 'annualLeaveCancelled',
      type: 'holiday_cancelled_by_manager',
      title: HOLIDAY_CANCELLED_BY_MANAGER_NOTICE_TITLE,
      message: (who, when) => `${who} has cancelled your annual leave request${when}.`,
    },
    noticeActorName(input?.managerName, input?.manager, 'Manager')
  )
}

/**
 * P410 (b): the `operatives` row that belongs to an account, so leave booked for someone carries the same `operativeId`
 * on every app (the iPhone's `AnnualLeavePersonBuilder.candidateRows`): the first row (in the order given) whose email
 * is the account's (trimmed, without case); for an account with no email (a ghost, or a converted ghost) the first row
 * whose id is the account's id (without case). Placeholder rows (`isPlaceholderOperativeRosterRow`) are skipped. The row id as stored, or
 * null.
 */
export function leaveOperativeRowIdForAccount(input: {
  account?: { id?: string | null; email?: string | null } | null
  operatives?: ReadonlyArray<{ id: string; email?: string | null; name?: string | null; firstName?: string | null; lastName?: string | null } | null> | null
}): string | null {
  const rows = (Array.isArray(input?.operatives) ? input.operatives : []).filter(
    (row): row is { id: string; email?: string | null } => Boolean(row && text(row.id)) && !isPlaceholderOperativeRosterRow(row)
  )
  const email = text(input?.account?.email).toLowerCase()
  if (email) {
    const row = rows.find((candidate) => text(candidate.email).toLowerCase() === email)
    return row ? text(row.id) : null
  }
  const id = text(input?.account?.id).toLowerCase()
  if (!id) return null
  const row = rows.find((candidate) => text(candidate.id).toLowerCase() === id)
  return row ? text(row.id) : null
}

/**
 * P411: the words of removing someone else's approved leave (a manager or admin, `canDecideLeave`), the iPhone's
 * (`OperativeAnnualLeaveCalendarView`, `AnnualLeaveRemoveBookingConfirm`). Online only (`annual_leave.remove_for_other`).
 */
export const OTHER_LEAVE_REMOVE_COPY = Object.freeze({
  buttonLabel: 'Remove this annual leave day',
  confirmTitle: 'Remove annual leave?',
  confirmMessage: "Are you sure you want to remove this user's annual leave booking? It has already been approved and booked in.",
  confirmLabel: 'Remove',
  keepLabel: 'Keep it',
  removed: 'Annual leave deleted.',
  successTitle: 'Success',
})
