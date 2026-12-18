/**
 * iOS parity: NotificationService.notifyHolidayRequestDecisionToUser
 *
 * One inbox row for the requester: `holidayDecisionRecipients(requester, decider, roster)` (nobody when the
 * requester decided it themself). Not receivesJobNotification.
 * Device push is functions/inbox-push on create of
 * organizations/{orgId}/notifications/{id}. Web does not send a browser/OS alert.
 */

import { saveInboxNotification } from '@/lib/firebase/notifyInbox'
import { syntheticUuidFromKey } from '@/lib/ios-parity/uuid'
import { currentOrganizationTimeZone } from '@/lib/stores/organizationDocumentStore'
import { holidayCancellationRequested, holidayDecisionNotice, holidayDecisionRecipients, lineManagerPeerRecipients, notificationDestination } from '@/lib/canonical'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import type { HolidayBooking, Operative, User } from '@/types'
import { normalizeDocumentId } from '@/lib/canonical'

export const HOLIDAY_REQUEST_APPROVED = 'holiday_request_approved'
export const HOLIDAY_REQUEST_DECLINED = 'holiday_request_declined'

function trimmed(value: string | null | undefined): string {
  return String(value ?? '').trim()
}

export function holidayDecisionActorName(user: Pick<User, 'firstName' | 'surname' | 'email'> | null | undefined): string {
  if (!user) return 'Manager'
  return `${user.firstName} ${user.surname}`.trim() || trimmed(user.email) || 'Manager'
}

/**
 * Holiday document userId first. operativeId is only the iOS fallback:
 * match an already-loaded operative, then an already-loaded operative-mode user
 * by email. Do not query the users collection.
 */
export function holidayDecisionRecipientUserId(
  booking: Pick<HolidayBooking, 'userId' | 'operativeId'>,
  users: ReadonlyArray<User> = [],
  operatives: ReadonlyArray<Operative> = []
): string | null {
  const fromBooking = trimmed(booking.userId)
  if (fromBooking) return fromBooking

  const operativeId = trimmed(booking.operativeId)
  if (!operativeId) return null
  const op = operatives.find((row) => normalizeDocumentId(row.id) === normalizeDocumentId(operativeId))
  if (!op) return null
  const email = op.email.toLowerCase()
  const account = users.find(
    (row) =>
      (row.permissions.operativeMode || row.role === 'operative') &&
      row.email.toLowerCase() === email
  )
  return account?.id ? trimmed(account.id) || null : null
}

function abbreviatedLeaveDay(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

function zoneDayKey(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
}

/**
 * iOS `AnnualLeaveNoticeText.decisionDateText` — abbreviated start/end plus timeSlot raw value, in the
 * organisation business time zone (RULEBOOK §1; defaults to the open organisation's zone).
 */
export function annualLeaveDecisionDateText(
  booking: Pick<HolidayBooking, 'startDate' | 'endDate' | 'timeSlot'>,
  timeZone: string = currentOrganizationTimeZone()
): string {
  const start = abbreviatedLeaveDay(booking.startDate, timeZone)
  const end = abbreviatedLeaveDay(booking.endDate, timeZone)
  const slot = booking.timeSlot
  if (zoneDayKey(booking.startDate, timeZone) === zoneDayKey(booking.endDate, timeZone)) {
    return `${start} (${slot})`
  }
  return `${start} – ${end} (${slot})`
}

export function holidayRequestDecisionMessage(input: {
  approved: boolean
  decidedByName: string
  dateText: string
  reason?: string | null
}): string {
  const who = trimmed(input.decidedByName) || 'Manager'
  const when = input.dateText ? ` for ${input.dateText}` : ''
  if (input.approved) return `${who} approved your annual leave request${when}.`
  const note = trimmed(input.reason)
  if (!note) return `${who} declined your annual leave request${when}.`
  return `${who} declined your annual leave request${when}. ${note}`
}

export function holidayDecisionDedupeKey(bookingId: string, userId: string, approved: boolean, cancellation = false): string {
  const base = `holidayDecision|${bookingId}|${userId}|${approved}`
  // A decision on a cancellation request is its own notice (the original approval row keeps its id and read state).
  return cancellation ? `${base}|cancellation` : base
}

/** The requester hears that their request to cancel approved leave was accepted (removed) or refused (it stands). */
export function holidayCancellationDecisionMessage(input: { accepted: boolean; decidedByName: string; dateText: string }): string {
  const who = trimmed(input.decidedByName) || 'Manager'
  const when = input.dateText ? ` for ${input.dateText}` : ''
  return input.accepted
    ? `${who} accepted your request to cancel annual leave${when}.`
    : `${who} declined your request to cancel annual leave${when}. Your leave still stands.`
}

export type HolidayRequestDecisionWrite = {
  organizationId: string
  type: typeof HOLIDAY_REQUEST_APPROVED | typeof HOLIDAY_REQUEST_DECLINED
  title: string
  message: string
  userId: string
  relatedId: string
  requiresPermission: null
  destination: ReturnType<typeof notificationDestination>
}

export function buildHolidayRequestDecisionNotification(input: {
  organizationId: string
  booking: HolidayBooking
  approved: boolean
  decidedByName: string
  /** The signed-in decider (the actor): never notified about their own decision under any of their ids. */
  decidedByUserId?: string | null
  reason?: string | null
  users?: ReadonlyArray<User>
  operatives?: ReadonlyArray<Operative>
  /** 1.9.0 (§9, M6): this decides a request to cancel approved leave (accepted = `approved`). */
  cancellation?: boolean
}): HolidayRequestDecisionWrite | null {
  const organizationId = trimmed(input.organizationId)
  const requesterId = holidayDecisionRecipientUserId(input.booking, input.users, input.operatives)
  if (!organizationId || !requesterId) return null
  const users = input.users ?? []
  const requesterUser = users.find((row) => row.id === requesterId)
  const deciderId = trimmed(input.decidedByUserId)
  const deciderUser = deciderId ? users.find((row) => row.id === deciderId) : undefined
  const [userId] = holidayDecisionRecipients(
    requesterUser ? rulebookPerson(requesterUser, users) : requesterId,
    deciderUser ? rulebookPerson(deciderUser, users) : deciderId || null,
    rulebookRoster(users)
  )
  if (!userId) return null

  const approved = input.approved === true
  const type = approved ? HOLIDAY_REQUEST_APPROVED : HOLIDAY_REQUEST_DECLINED
  const note = trimmed(input.reason) || trimmed(input.booking.decisionNote)
  // Rulebook 1.131.0 `holidayDecisionNotice`: the title and message every app writes (organisation-zone dates).
  const timeZone = currentOrganizationTimeZone()
  const notice = holidayDecisionNotice({
    kind: input.cancellation ? (approved ? 'cancellationApproved' : 'cancellationDeclined') : approved ? 'approved' : 'declined',
    holidayId: input.booking.id,
    recipientUserId: userId,
    decidedByName: input.decidedByName,
    startDayKey: zoneDayKey(input.booking.startDate, timeZone),
    endDayKey: zoneDayKey(input.booking.endDate, timeZone),
    timeSlot: input.booking.timeSlot,
    reason: note,
  })
  if (!notice) return null

  return {
    organizationId,
    type,
    title: notice.title,
    message: notice.message,
    userId,
    relatedId: input.booking.id,
    requiresPermission: null,
    destination: notificationDestination({
      type,
      relatedId: input.booking.id,
      role: 'operative',
    }),
  }
}

export const LINE_MANAGER_PEER_UPDATE_TYPE = 'line_manager_peer_update'

export type LeaveDecisionPeerWrite = {
  dedupeKey: string
  organizationId: string
  type: typeof LINE_MANAGER_PEER_UPDATE_TYPE
  title: string
  message: string
  userId: string
  relatedId: string
}

/**
 * `line_manager_peer_update` (inbox only, no push) after a leave decision: one row per
 * `lineManagerPeerRecipients(requester, decider, roster)` — the requester's other active line managers, never the
 * decider or the requester. Same copy and key as iOS: "{decider} {approved|declined} {name}'s annual leave request.
 * {dates}" ("annual leave cancellation" for a cancellation request), key `lmPeer|{decider}|{dates}|{peer}|{verb}`.
 */
export function buildLeaveDecisionPeerNotifications(input: {
  organizationId: string
  booking: HolidayBooking
  approved: boolean
  decidedByName: string
  decidedByUserId?: string | null
  users?: ReadonlyArray<User>
  operatives?: ReadonlyArray<Operative>
}): LeaveDecisionPeerWrite[] {
  const organizationId = trimmed(input.organizationId)
  const requesterId = holidayDecisionRecipientUserId(input.booking, input.users, input.operatives)
  const users = input.users ?? []
  const requesterUser = requesterId ? users.find((row) => row.id === requesterId) : undefined
  if (!organizationId || !requesterUser) return []
  const deciderId = trimmed(input.decidedByUserId)
  const deciderUser = deciderId ? users.find((row) => row.id === deciderId) : undefined
  const peers = lineManagerPeerRecipients(
    rulebookPerson(requesterUser, users),
    deciderUser ? rulebookPerson(deciderUser, users) : deciderId || null,
    rulebookRoster(users)
  )
  if (peers.length === 0) return []
  const actorName = trimmed(input.decidedByName) || 'Manager'
  const verb = input.approved === true ? 'approved' : 'declined'
  const name = `${requesterUser.firstName ?? ''} ${requesterUser.surname ?? ''}`.trim() || trimmed(requesterUser.email)
  const subject = holidayCancellationRequested(input.booking) ? 'annual leave cancellation' : 'annual leave request'
  const dates = annualLeaveDecisionDateText(input.booking)
  return peers.map((peerId) => ({
    dedupeKey: `lmPeer|${actorName}|${dates}|${peerId}|${verb}`,
    organizationId,
    type: LINE_MANAGER_PEER_UPDATE_TYPE,
    title: 'Line manager update',
    message: `${actorName} ${verb} ${name}'s ${subject}. ${dates}`,
    userId: peerId,
    relatedId: input.booking.id,
  }))
}

export async function notifyHolidayRequestDecisionToUser(input: {
  organizationId: string
  booking: HolidayBooking
  approved: boolean
  decidedByName: string
  /** The signed-in decider (the actor). */
  decidedByUserId?: string | null
  reason?: string | null
  users?: ReadonlyArray<User>
  operatives?: ReadonlyArray<Operative>
  cancellation?: boolean
}): Promise<void> {
  // The requester's other line managers hear about the decision (inbox only), like a timesheet sign-off.
  for (const peer of buildLeaveDecisionPeerNotifications(input)) {
    try {
      await saveInboxNotification({
        id: await syntheticUuidFromKey(peer.dedupeKey),
        organizationId: peer.organizationId,
        type: peer.type,
        title: peer.title,
        message: peer.message,
        userId: peer.userId,
        relatedId: peer.relatedId,
      })
    } catch {
      // Best effort; keep going.
    }
  }
  const payload = buildHolidayRequestDecisionNotification(input)
  if (!payload) return
  try {
    const id = await syntheticUuidFromKey(
      holidayDecisionDedupeKey(payload.relatedId, payload.userId, input.approved === true, input.cancellation === true)
    )
    await saveInboxNotification({
      id,
      organizationId: payload.organizationId,
      type: payload.type,
      title: payload.title,
      message: payload.message,
      userId: payload.userId,
      relatedId: payload.relatedId,
      requiresPermission: payload.requiresPermission,
    })
  } catch {
    // Booking status is already saved. A missed inbox row must not undo that.
  }
}

export const HOLIDAY_BOOKED_FOR_YOU = 'holiday_booked_for_you'
export const HOLIDAY_CANCELLED_BY_MANAGER = 'holiday_cancelled_by_manager'

/**
 * Rulebook §13 (1.10.0 types; web writes them from 1.40.0, owner decision 11 Nov): a manager or admin books approved
 * leave for someone (`holiday_booked_for_you`) or removes someone's leave (`holiday_cancelled_by_manager`). One row to
 * `holidayDecisionRecipients(person, actor, roster)` — the person, never the actor (nobody when they did it themselves,
 * and never a ghost). The same copy and de-dupe keys as iOS `NotificationService`.
 */
export function buildLeaveChangedForPersonNotification(input: {
  organizationId: string
  booking: HolidayBooking
  kind: 'booked' | 'removed'
  actorName: string
  actorUserId?: string | null
  users?: ReadonlyArray<User>
  operatives?: ReadonlyArray<Operative>
}): { dedupeKey: string; organizationId: string; type: string; title: string; message: string; userId: string; relatedId: string } | null {
  const organizationId = trimmed(input.organizationId)
  const personId = holidayDecisionRecipientUserId(input.booking, input.users, input.operatives)
  if (!organizationId || !personId) return null
  const users = input.users ?? []
  const personUser = users.find((row) => row.id === personId)
  const actorId = trimmed(input.actorUserId)
  const actorUser = actorId ? users.find((row) => row.id === actorId) : undefined
  const [userId] = holidayDecisionRecipients(
    personUser ? rulebookPerson(personUser, users) : personId,
    actorUser ? rulebookPerson(actorUser, users) : actorId || null,
    rulebookRoster(users)
  )
  if (!userId) return null
  const who = trimmed(input.actorName) || 'Manager'
  const dateText = annualLeaveDecisionDateText(input.booking)
  if (input.kind === 'booked') {
    return {
      dedupeKey: `annualLeaveBooked|${input.booking.id}|${userId}`,
      organizationId,
      type: HOLIDAY_BOOKED_FOR_YOU,
      title: 'Annual Leave Booking Confirmation',
      message: `${who} booked your annual leave for ${dateText}. Tap to view your annual leave.`,
      userId,
      relatedId: input.booking.id,
    }
  }
  return {
    dedupeKey: `annualLeaveCancelled|${input.booking.id}|${userId}`,
    organizationId,
    type: HOLIDAY_CANCELLED_BY_MANAGER,
    title: 'Annual Leave Cancelled',
    message: `${who} has cancelled your annual leave request for ${dateText}.`,
    userId,
    relatedId: input.booking.id,
  }
}

export async function notifyLeaveChangedForPerson(input: Parameters<typeof buildLeaveChangedForPersonNotification>[0]): Promise<void> {
  const payload = buildLeaveChangedForPersonNotification(input)
  if (!payload) return
  try {
    await saveInboxNotification({
      id: await syntheticUuidFromKey(payload.dedupeKey),
      organizationId: payload.organizationId,
      type: payload.type,
      title: payload.title,
      message: payload.message,
      userId: payload.userId,
      relatedId: payload.relatedId,
    })
  } catch {
    // The leave change is saved; a missed inbox row must not undo it.
  }
}
