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

import { englishDayKeyText } from './englishText'
import { sha256Bytes, utf8Bytes } from './sha256'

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

export const BOOKING_CREATED_NOTICE_TITLE = "You've Been Booked"
export const HOLIDAY_REQUEST_NOTICE_TITLE = 'Annual Leave Request'
export const HOLIDAY_CANCELLATION_NOTICE_TITLE = 'Annual Leave Cancellation'

export type NoticeText = { id: string; title: string; message: string; dayKey: string | null; relatedId: string | null }

/** "C123 Station Rd": the job number and site name, else "a job". */
export function bookingNoticeJobText(job: { jobNumber?: unknown; siteName?: unknown } | null | undefined): string {
  return [text(job?.jobNumber), text(job?.siteName)].filter(Boolean).join(' ') || 'a job'
}

/**
 * One "You've Been Booked" row for one recipient of one save. `dayKeys` are the organisation days booked for that
 * person (any order, repeats ignored). `bookedPersonId` is the id the bookings are filed under (part of the key, upper
 * case, as iOS writes its UUID).
 * Null when there is no recipient.
 */
export function bookingCreatedNotice(input: {
  recipientUserId: string
  bookedPersonId: string
  bookedBy: string
  job?: { id?: string | null; jobNumber?: string | null; siteName?: string | null } | null
  dayKeys: ReadonlyArray<string>
}): NoticeText | null {
  const recipient = text(input?.recipientUserId)
  if (!recipient) return null
  const days = [...new Set((input.dayKeys || []).map(text).filter((key) => /^\d{4}-\d{2}-\d{2}$/.test(key)))].sort()
  const dateText = days.map((key) => englishDayKeyText(key, 'dayShortMonthYear')).join(', ')
  const jobText = bookingNoticeJobText(input.job)
  const by = text(input.bookedBy) || 'Your manager'
  const message = dateText ? `${by} booked you for ${jobText} on ${dateText}.` : `${by} booked you for ${jobText}.`
  const key = `bookedUsers|${recipient}|${text(input.bookedPersonId).toUpperCase()}|${jobText.toLowerCase()}|${dateText.toLowerCase()}`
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
 * "{name} requested annual leave 11 Dec 2026 – 12 Dec 2026. Tap to review." The row carries no `dayKey` (as both apps
 * write it); `relatedId` is the leave record id. Null when there is no approver or record id.
 */
export function holidayRequestNotice(input: {
  approverUserId: string
  holidayId: string
  requesterName?: string | null
  startDayKey: string
  endDayKey?: string | null
  cancellation?: boolean | null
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
  return {
    id: notificationDocumentId(`${prefix}|${holidayId.toUpperCase()}|${approver}`),
    title: cancellation ? HOLIDAY_CANCELLATION_NOTICE_TITLE : HOLIDAY_REQUEST_NOTICE_TITLE,
    message: `${name} requested ${what} ${start} – ${end}. Tap to review.`,
    dayKey: null,
    relatedId: holidayId,
  }
}
