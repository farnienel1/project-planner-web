/**
 * Rulebook 1.123.0 §13 (Android P55; owner decisions 14 Dec): the words and row id of the "You've Been Booked" and
 * annual leave request notices, so every app writes the same row. Recipients stay `bookingCreatedRecipients` and
 * `holidayRequestRecipients`; the document stays `notificationCreateFields`.
 *
 * - Dates are the organisation's days in the "11 Dec 2026" style (`englishDayKeyText` `dayShortMonthYear`), never the
 *   phone's own format or zone (owner decision 14 Dec; iOS used the phone's).
 * - One "You've Been Booked" notice per person per save, listing every day (owner decision 14 Dec; web wrote one per
 *   booked day before 1.123.0). The job reads "{job number} {site name}".
 * - The row id is `notificationDocumentId(key)`: the same UUID iOS `syntheticNotificationId` and web
 *   `syntheticUuidFromKey` derive (SHA-256 of the key, first 16 bytes, version 4 / variant bits, upper case).
 */

import { managerSiteBookingDisplayTitle } from './dailyOverviewPeople'
import { englishDayKeyText } from './englishText'
import { sha256Bytes, utf8Bytes } from './sha256'
import { operativeRowsForPerson } from './operativeQualifications'
import { bookingCreatedRecipients, leaveCancellationRequestKeyPart, notificationRecipientAccountId, type NotificationCatalogueRow } from './notificationRecipients'

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** The notice row id of a de-dupe key: the iOS / web synthetic UUID (upper case). */
export function notificationDocumentId(dedupeKey: string): string {
  const bytes = sha256Bytes(utf8Bytes(String(dedupeKey ?? ''))).slice(0, 16)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`.toUpperCase()
}

/** The stored `type` of a "You've Been Booked" row (1.125.0, Android P192). */
export const BOOKING_CREATED_NOTICE_TYPE = 'booking_created'
export const BOOKING_CREATED_NOTICE_TITLE = "You've Been Booked"
export const HOLIDAY_REQUEST_NOTICE_TITLE = 'Annual Leave Request'
export const HOLIDAY_CANCELLATION_NOTICE_TITLE = 'Annual Leave Cancellation'

export type NoticeText = { id: string; title: string; message: string; dayKey: string | null; relatedId: string | null }

/** "C123 Station Rd": the job number and site name, else "a job". */
export function bookingNoticeJobText(job: { jobNumber?: unknown; siteName?: unknown } | null | undefined): string {
  return [text(job?.jobNumber), text(job?.siteName)].filter(Boolean).join(' ') || 'a job'
}

/** Where a manager's booking is (`managerSiteBookings`): its stored `locationType` and `customLocationName`. */
export type BookingNoticePlace = { locationType?: string | null; customLocationName?: string | null }

/** The job of a booking, or the name of its place when it is not on a job ("Office", "Site survey"). */
export function bookingNoticePlaceText(
  job: { id?: unknown; jobNumber?: unknown; siteName?: unknown } | null | undefined,
  place: BookingNoticePlace | null | undefined
): string {
  const type = text(place?.locationType)
  if (text(job?.id) || !type || type === 'project' || type === 'small_work') return bookingNoticeJobText(job)
  return managerSiteBookingDisplayTitle({ locationType: type, customLocationName: text(place?.customLocationName) }, null)
}

/**
 * One "You've Been Booked" row for one recipient of one save. `dayKeys` are the organisation days booked for that
 * person (any order, repeats ignored). `bookedPersonId` is the id the bookings are filed under (part of the key, upper
 * case, as iOS writes its UUID).
 * `bookingIds`: the ids of this person's bookings in this save, in any order. They are part of the key, so a second
 * booking of the same day and job (the afternoon after the morning, or booked again after a cancel) is told too, and a
 * retry or a late offline send of the same bookings is not. Without them the key is as before.
 * `place`: where a manager is booked when it is not a job. Null when there is no recipient.
 */
export function bookingCreatedNotice(input: {
  recipientUserId: string
  bookedPersonId: string
  bookedBy: string
  job?: { id?: string | null; jobNumber?: string | null; siteName?: string | null } | null
  place?: BookingNoticePlace | null
  dayKeys: ReadonlyArray<string>
  bookingIds?: ReadonlyArray<string> | null
}): NoticeText | null {
  const recipient = text(input?.recipientUserId)
  if (!recipient) return null
  const days = [...new Set((input.dayKeys || []).map(text).filter((key) => /^\d{4}-\d{2}-\d{2}$/.test(key)))].sort()
  const dateText = days.map((key) => englishDayKeyText(key, 'dayShortMonthYear')).join(', ')
  const jobText = bookingNoticePlaceText(input.job, input.place)
  const by = text(input.bookedBy) || 'Your manager'
  const message = dateText ? `${by} booked you for ${jobText} on ${dateText}.` : `${by} booked you for ${jobText}.`
  const ids = [...new Set((input.bookingIds || []).map((id) => text(id).toUpperCase()).filter(Boolean))].sort()
  const save = ids.length > 0 ? `|${ids.join(',')}` : ''
  const key = `bookedUsers|${recipient}|${text(input.bookedPersonId).toUpperCase()}|${jobText.toLowerCase()}|${dateText.toLowerCase()}${save}`
  return {
    id: notificationDocumentId(key),
    title: BOOKING_CREATED_NOTICE_TITLE,
    message,
    dayKey: days[0] ?? null,
    relatedId: text(input.job?.id) || null,
  }
}

/**
 * One annual leave request (or cancellation request) row for one approver (`holidayRequestRecipients`):
 * "{name} requested annual leave 11 Dec 2026 – 12 Dec 2026. Tap to review.", or for one day "… annual leave for
 * 11 Dec 2026. …" (1.201.0; it said the day twice). The row carries no `dayKey` (as both apps write it); `relatedId` is the leave record id. Null when there is no approver or record id.
 */
export function holidayRequestNotice(input: {
  approverUserId: string
  holidayId: string
  requesterName?: string | null
  startDayKey: string
  endDayKey?: string | null
  cancellation?: boolean | null
  /** The cancellation request's own `cancellationRequestedAt` (epoch ms): each request is told. */
  cancellationRequestedAtMs?: number | null
}): NoticeText | null {
  const approver = text(input?.approverUserId)
  const holidayId = text(input?.holidayId)
  if (!approver || !holidayId) return null
  const start = englishDayKeyText(text(input.startDayKey), 'dayShortMonthYear')
  const end = englishDayKeyText(text(input.endDayKey) || text(input.startDayKey), 'dayShortMonthYear')
  const cancellation = input.cancellation === true
  const name = text(input.requesterName) || 'Someone'
  const what = cancellation ? 'annual leave cancellation' : 'annual leave'
  const prefix = cancellation ? 'holidayCancellation' : 'holidaySubmitted'
  const request = cancellation ? leaveCancellationRequestKeyPart(input.cancellationRequestedAtMs) : ''
  const days = start === end ? `for ${start}` : `${start} – ${end}`
  return {
    id: notificationDocumentId(`${prefix}|${holidayId.toUpperCase()}|${approver}${request}`),
    title: cancellation ? HOLIDAY_CANCELLATION_NOTICE_TITLE : HOLIDAY_REQUEST_NOTICE_TITLE,
    message: `${name} requested ${what} ${days}. Tap to review.`,
    dayKey: null,
    relatedId: holidayId,
  }
}

export type BookingCreatedNoticeRow = NoticeText & { recipientUserId: string }

/**
 * Rulebook 1.125.0 §13 (Android P191): every "You've Been Booked" row of ONE save — one per person, whichever ids their
 * bookings are filed under. Each booked id is resolved to its account (`bookingCreatedRecipients`: never the booker,
 * never a ghost or an unknown id); two ids of one person become one row listing all their days, once each, in date
 * order. The account id is the id in the row's key, so the row is the same whichever id came first. Before 1.125.0
 * iOS and Android wrote one row per booked id. Point 66 (26 Dec): a manager booked by somebody else is told too, on a
 * job or off one (`place`); `personId` is then the `userId` of their `managerSiteBookings` row.
 */
export function bookingCreatedNotices(input: {
  /** `bookingIds`: the ids of the bookings themselves (`bookingCreatedNotice`). */
  booked: ReadonlyArray<{ personId: string; dayKeys: ReadonlyArray<string>; bookingIds?: ReadonlyArray<string> | null }>
  booker: Parameters<typeof bookingCreatedRecipients>[1]
  roster: Parameters<typeof bookingCreatedRecipients>[2]
  operatives?: ReadonlyArray<NotificationCatalogueRow> | null
  bookedBy: string
  job?: { id?: string | null; jobNumber?: string | null; siteName?: string | null } | null
  place?: BookingNoticePlace | null
}): BookingCreatedNoticeRow[] {
  // With no roster nobody can be resolved to an account, and a row id is not an inbox.
  if (!Array.isArray(input?.roster) || input.roster.length === 0) return []
  const booked = (Array.isArray(input.booked) ? input.booked : []).filter((entry) => entry && text(entry.personId))
  const recipients = bookingCreatedRecipients(booked.map((entry) => entry.personId), input?.booker, input?.roster, input?.operatives)
  const madeFor = new Map(recipients.map((id) => [id, { dayKeys: [] as string[], bookingIds: [] as string[] }]))
  for (const entry of booked) {
    const account = notificationRecipientAccountId(entry.personId, input.roster, input.operatives)
    const made = account ? madeFor.get(account) : undefined
    made?.dayKeys.push(...(entry.dayKeys || []))
    made?.bookingIds.push(...(entry.bookingIds || []))
  }
  return recipients.flatMap((recipientUserId) => {
    const notice = bookingCreatedNotice({
      recipientUserId,
      bookedPersonId: recipientUserId,
      bookedBy: input.bookedBy,
      job: input.job,
      place: input.place,
      dayKeys: madeFor.get(recipientUserId)?.dayKeys || [],
      bookingIds: madeFor.get(recipientUserId)?.bookingIds,
    })
    return notice ? [{ ...notice, recipientUserId }] : []
  })
}

/**
 * Rulebook 1.125.0 §13 (Android P189 a; owner decision 16 Dec, "Operatives list name first"): the name in a leave
 * request notice — the person's Operatives row "First Last" (an active row first), else their account's name, else
 * their email, else "Someone". Pass it as `holidayRequestNotice` `requesterName`.
 */
export function leaveRequesterName(input: {
  user: { id: string; email?: string | null; firstName?: string | null; surname?: string | null } | null | undefined
  operatives?: ReadonlyArray<{
    id: string
    email?: string | null
    linkedUserId?: string | null
    firstName?: string | null
    lastName?: string | null
    isActive?: boolean | null
  }> | null
  roster?: Parameters<typeof operativeRowsForPerson>[0]['roster']
}): string {
  const user = input?.user
  if (user && text(user.id)) {
    const rows = operativeRowsForPerson({ person: { id: user.id, email: user.email }, operatives: input.operatives || [], roster: input.roster })
    const ordered = [...rows.filter((row) => row.isActive !== false), ...rows.filter((row) => row.isActive === false)]
    for (const row of ordered) {
      const name = [text(row.firstName), text(row.lastName)].filter(Boolean).join(' ')
      if (name) return name
    }
  }
  return [text(user?.firstName), text(user?.surname)].filter(Boolean).join(' ') || text(user?.email) || 'Someone'
}
