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

import { saveInboxNotification } from '@/lib/firebase/notifyInbox'
import { dayKeyInOrganizationZone, HOLIDAY_REQUEST_SUBMITTED_TYPE, holidayRequestNotice, holidayRequestRecipients } from '@/lib/canonical'
import { rulebookPerson, rulebookRoster } from '@/lib/staff/rulebookPeople'
import type { HolidayBooking, User } from '@/types'

// Rulebook 1.123.0 §13: the words, days ("11 Dec 2026", the organisation's days) and row id are
// `holidayRequestNotice` (shared with iOS and Android); this file only finds the recipients and writes the rows.

function dayKey(date: Date, timeZone: string): string {
  return dayKeyInOrganizationZone(date.toISOString(), timeZone)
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
  booking: Pick<HolidayBooking, 'id' | 'startDate' | 'endDate'>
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
