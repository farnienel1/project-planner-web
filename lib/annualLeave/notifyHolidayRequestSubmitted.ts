/**
 * iOS parity: NotificationService.notifyHolidayRequestSubmitted / notifyHolidayRequestSubmittedByUser
 *
 * One inbox row per `holidayRequestRecipients(requester, roster)` (`leaveApproverIds` without the requester under
 * any of their ids; nobody when the leave self-books) when someone asks for leave. Same document as iOS:
 * type `holiday_request_submitted`, title "Annual Leave Request", message
 * "{name} requested annual leave {start} – {end}. Tap to review.", userId = approver,
 * relatedId = the holiday booking id, requiresPermission null, id =
 * syntheticNotificationId("holidaySubmitted|{bookingId}|{approverId}").
 * Device push is functions/inbox-push. Web does not send a browser/OS alert.
 */

import { liveResultStillCurrent } from '@/lib/firebase/liveResult'
import { saveInboxNotification } from '@/lib/firebase/notifyInbox'
import { dayKeyInOrganizationZone, HOLIDAY_REQUEST_SUBMITTED_TYPE, holidayRequestNotice, holidayRequestRecipients, leaveRequesterName } from '@/lib/canonical'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import type { HolidayBooking, User } from '@/types'

// Rulebook 1.123.0 §13: the words, days ("11 Dec 2026", the organisation's days) and row id are
// `holidayRequestNotice` (shared with iOS and Android); this file only finds the recipients and writes the rows.

function dayKey(date: Date, timeZone: string): string {
  return dayKeyInOrganizationZone(date.toISOString(), timeZone)
}

/**
 * Rulebook 1.125.0 §13 (owner decision 16 Dec): the name in the notice is the person's Operatives list name, else their
 * account's (`leaveRequesterName`). When the Operatives list cannot be loaded the account's name is used; the request
 * itself is already saved and never waits on this.
 */
export async function leaveNoticeRequesterName(organizationId: string, user: User, users: ReadonlyArray<User>): Promise<string> {
  const roster = users.map((row) => ({ id: row.id, email: row.email, formerUserIds: row.formerUserIds }))
  try {
    const { useOperativeStore } = await import('@/lib/stores/operativeStore')
    // Only while this company is still open: loading another company's list would take over the open company's listener.
    if (useOperativeStore.getState().operatives.length === 0 && liveResultStillCurrent(organizationId)) {
      const load = useOperativeStore.getState().loadOperatives(organizationId).catch(() => undefined)
      await Promise.race([load, new Promise((resolve) => setTimeout(resolve, 5000))])
    }
    const operatives = useOperativeStore.getState().operatives.filter((row) => !row.organizationId || row.organizationId === organizationId)
    return leaveRequesterName({ user, operatives, roster })
  } catch {
    // The notice must go out whatever happens to the name.
    return leaveRequesterName({ user, roster })
  }
}

export type HolidayRequestSubmittedWrite = {
  id: string
  organizationId: string
  type: typeof HOLIDAY_REQUEST_SUBMITTED_TYPE
  title: string
  message: string
  userId: string
  relatedId: string
  requiresPermission: null
}

export async function buildHolidayRequestSubmittedNotifications(input: {
  organizationId: string
  /** For a cancellation, the leave as saved with this request's `cancellationRequestedAt`: each request is told. */
  booking: Pick<HolidayBooking, 'id' | 'startDate' | 'endDate' | 'cancellationRequestedAt'>
  requester: User
  requesterName: string
  /** The organisation roster (`users` on `organizationId`): full people, with aliases and line managers. */
  users: ReadonlyArray<User>
  timeZone: string
  /** `cancellation`: the requester asks to cancel approved leave (`holidayStore.requestCancellation`). */
  kind?: 'request' | 'cancellation'
}): Promise<HolidayRequestSubmittedWrite[]> {
  const organizationId = input.organizationId.trim()
  if (!organizationId || !input.booking.id) return []
  const approvers = holidayRequestRecipients(rulebookPerson(input.requester, input.users), rulebookRoster(input.users))
  const cancellation = input.kind === 'cancellation'
  const rows: HolidayRequestSubmittedWrite[] = []
  for (const approverId of approvers) {
    const notice = holidayRequestNotice({
      approverUserId: approverId,
      holidayId: input.booking.id,
      requesterName: input.requesterName,
      startDayKey: dayKey(input.booking.startDate, input.timeZone),
      endDayKey: dayKey(input.booking.endDate, input.timeZone),
      cancellation,
      cancellationRequestedAtMs: input.booking.cancellationRequestedAt?.getTime() ?? null,
    })
    if (!notice) continue
    rows.push({
      id: notice.id,
      organizationId,
      type: HOLIDAY_REQUEST_SUBMITTED_TYPE,
      title: notice.title,
      message: notice.message,
      userId: approverId,
      relatedId: input.booking.id,
      requiresPermission: null,
    })
  }
  return rows
}

/** Best effort: the request is already saved, a missed inbox row must not undo it. */
export async function notifyHolidayRequestSubmitted(input: Parameters<typeof buildHolidayRequestSubmittedNotifications>[0]): Promise<void> {
  try {
    const rows = await buildHolidayRequestSubmittedNotifications(input)
    for (const row of rows) {
      try {
        await saveInboxNotification(row)
      } catch {
        // Keep notifying the other approvers.
      }
    }
  } catch {
    // ignore
  }
}
