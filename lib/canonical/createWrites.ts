/**
 * Rulebook 1.123.0 §1 "Create documents" (Android P51): the whole Firestore document of a new labour booking,
 * subcontractor booking or leave request, ready to write, so no app builds it in its own code.
 *
 * One convention for every create builder here:
 * - `set` holds every stored field. A field named in `timestampFields` holds epoch milliseconds in `set`; the app
 *   writes it as its SDK's Timestamp of that instant (never the number: a number sorts below every Timestamp, so the
 *   document drops out of every `date >= …` listener).
 * - `serverTimeFields` are left out of `set`; the app sets each to its SDK's server timestamp.
 * - `withWriteMetadata`: the app adds `writeMetadataFields(uid, platform)` (§1 "Writes carry metadata").
 * - `documentId` is the document id to write at (the same as the `id` field inside the document).
 *
 * The older builders (`bookingWriteFields`, `subcontractorBookingCreateFields`, `holidayRequestWriteFields`) stay as
 * they were for the apps that already call them; these wrap them, so the stored fields are the same.
 */

import {
  bookingJobCollectionFields,
  bookingWriteFields,
  MANAGER_LOCATION_TYPES,
  normalizeManagerBookingTimeSlot,
  type CanonicalBookingInput,
} from './bookings'
import { overtimeMultiplierValid } from './payeOvertime'
import { notificationCreateFields, type NotificationCreateInput } from './recordsDocuments'
import { notificationCreatedAtIsServerTime } from './notificationPreferences'
import { holidayRequestWriteFields, type HolidayRequestWriteInput } from './leaveRequests'
import { subcontractorBookingCreateFields, type SubcontractorBookingCreateInput } from './workDocumentReaders'

/**
 * The form of a new document id the apps create (bookings, leave requests, manager schedule bookings): an upper-case
 * RFC 4122 UUID, as iOS `UUID().uuidString` and web `newUppercaseUuid` write it. Random, made by the app; never
 * derived. Existing ids in any other form are kept as stored (§1 "Document ids keep their stored case").
 */
export const NEW_DOCUMENT_ID_FORM = {
  kind: 'uuid',
  case: 'upper',
  pattern: '^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$',
  example: '3F2504E0-4F89-41D3-9A0C-0305E82C3301',
} as const

/** True when `id` has the new-document form (`NEW_DOCUMENT_ID_FORM`). */
export function isNewDocumentIdForm(id: unknown): boolean {
  return typeof id === 'string' && new RegExp(NEW_DOCUMENT_ID_FORM.pattern).test(id)
}

export type CreateDocument = {
  ok: true
  documentId: string
  set: Record<string, unknown>
  timestampFields: string[]
  serverTimeFields: string[]
  withWriteMetadata: boolean
}

export type CreateDocumentResult<E extends string = string> = CreateDocument | { ok: false; errors: E[] }

/**
 * A new labour booking (`organizations/{orgId}/bookings/{id}`), as iOS creates it: the `bookingWriteFields` shape,
 * `id` in the document, `date` and `createdAt` Timestamps, `updatedAt` the server time, write metadata.
 * `createdAtMs` (the create instant) is required: `missing_created_at` without it. `updatedAtMs` is not used (the
 * server time wins). Otherwise the errors of `bookingWriteFields`.
 */
export function bookingCreateDocument(
  input: Omit<CanonicalBookingInput, 'updatedAtMs'> & { updatedAtMs?: number | null }
): CreateDocumentResult {
  const written = bookingWriteFields({ ...input, updatedAtMs: input?.createdAtMs } as CanonicalBookingInput)
  const createdAtMissing = typeof input?.createdAtMs !== 'number' || !Number.isFinite(input.createdAtMs)
  if (!written.ok || createdAtMissing) {
    // `createdAt` is the create instant (the 1.43.0 rebuild and 1.47.0 "added after the signature" rules read it);
    // without it the older builder would store the booking's day, so the create is refused.
    return { ok: false, errors: [...(written.ok ? [] : written.errors), ...(createdAtMissing ? ['missing_created_at'] : [])] }
  }
  const set: Record<string, unknown> = { ...written.fields }
  delete set.updatedAt
  return {
    ok: true,
    documentId: String(set.id),
    set,
    timestampFields: ['date', 'createdAt'],
    serverTimeFields: ['updatedAt'],
    withWriteMetadata: true,
  }
}

/**
 * A new subcontractor booking (`organizations/{orgId}/subcontractorBookings/{id}`): the
 * `subcontractorBookingCreateFields` shape, `date` and `createdAt` Timestamps, `updatedAt` the server time, write
 * metadata (as web `createSubcontractorBooking` and iOS write it). `createdAtMs` is required (`missing_created_at`).
 */
export function subcontractorBookingCreateDocument(input: SubcontractorBookingCreateInput): CreateDocumentResult {
  const written = subcontractorBookingCreateFields(input)
  const createdAtMissing = typeof input?.createdAtMs !== 'number' || !Number.isFinite(input.createdAtMs)
  if (!written.ok || createdAtMissing) {
    return { ok: false, errors: [...(written.ok ? [] : written.errors), ...(createdAtMissing ? ['missing_created_at'] : [])] }
  }
  const set: Record<string, unknown> = { ...written.fields }
  delete set.updatedAt
  return {
    ok: true,
    documentId: String(set.id),
    set,
    timestampFields: ['date', 'createdAt'],
    serverTimeFields: ['updatedAt'],
    withWriteMetadata: true,
  }
}

/**
 * A new leave request (`organizations/{orgId}/holidayBookings/{id}`, one per `holidayRequestRanges` range), as iOS
 * `holidayRequestCreate` writes it: `startDate` / `endDate` Timestamps of organisation-zone midnight,
 * `cancellationRequestedAt`, `cancellationRequestedByUserId` and `decisionNote` null, `approvedAt` the server time when
 * saved approved (else null), `createdAt` and `updatedAt` the server time, write metadata. Day keys are not stored
 * (readers derive them). Errors: `invalid` when `holidayRequestWriteFields` gives null.
 */
export function holidayRequestCreateDocument(input: HolidayRequestWriteInput): CreateDocumentResult<'invalid'> {
  const fields = holidayRequestWriteFields(input)
  if (!fields) return { ok: false, errors: ['invalid'] }
  const approved = fields.status === 'approved'
  const set: Record<string, unknown> = {
    id: fields.id,
    organizationId: fields.organizationId,
    userId: fields.userId,
    operativeId: fields.operativeId,
    startDate: fields.startDateMs,
    endDate: fields.endDateMs,
    status: fields.status,
    timeSlot: fields.timeSlot,
    approvedByUserId: fields.approvedByUserId,
    cancellationRequestedAt: null,
    cancellationRequestedByUserId: null,
    decisionNote: null,
  }
  if (!approved) set.approvedAt = null
  return {
    ok: true,
    documentId: fields.id,
    set,
    timestampFields: ['startDate', 'endDate'],
    serverTimeFields: approved ? ['createdAt', 'updatedAt', 'approvedAt'] : ['createdAt', 'updatedAt'],
    withWriteMetadata: true,
  }
}

export type ManagerSiteBookingCreateInput = {
  id?: unknown
  organizationId?: unknown
  userId?: unknown
  dateMs?: unknown
  createdAtMs?: unknown
  timeSlot?: unknown
  locationType?: unknown
  locationId?: unknown
  customLocationName?: unknown
  workStartTime?: unknown
  workEndTime?: unknown
  isBreakRemoved?: unknown
  bookingGroupId?: unknown
  otMultiplierOverride?: unknown
  /** The collection of the job booked onto (a project or small works booking); else from `locationType`. */
  jobCollection?: unknown
  /** 1.138.0: the signed-in account id of who books it; stored only when given. */
  bookedByUserId?: unknown
}

/**
 * Rulebook 1.124.0 §1 (Android P52): a new manager schedule booking (`organizations/{orgId}/managerSiteBookings/{id}`),
 * as iOS `saveManagerSiteBooking` writes it: `id`, `organizationId`, `userId`, `date` and `createdAt` Timestamps,
 * `timeSlot` (`FULL_DAY` | `AM` | `PM` | `CUSTOM_HOURS`), `locationType` (`MANAGER_LOCATION_TYPES`), `isBreakRemoved`,
 * and when given `locationId`, `customLocationName`, `workStartTime`, `workEndTime`, `bookingGroupId`,
 * `otMultiplierOverride` (1–3 in 0.25 steps), and `jobCollection` (`bookingJobCollectionFields`); `updatedAt` the server
 * time; write metadata; 1.138.0 `bookedByUserId` when given. No `bookedBy`, `status` or `createdBy` (none of the apps writes them on this collection). An
 * edit stays `managerSiteBookingUpdateWriteFields`. Errors: `missing_id`, `missing_organization`, `missing_user`,
 * `invalid_date`, `missing_created_at`, `invalid_time_slot`, `invalid_location_type`, `missing_location`,
 * `invalid_ot_multiplier`.
 */
export function managerSiteBookingCreateDocument(input: ManagerSiteBookingCreateInput): CreateDocumentResult {
  const str = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
  const errors: string[] = []
  const id = str(input?.id)
  const organizationId = str(input?.organizationId)
  const userId = str(input?.userId)
  const dateMs = Number(input?.dateMs)
  const createdAtMs = Number(input?.createdAtMs)
  const timeSlot = normalizeManagerBookingTimeSlot(input?.timeSlot)
  const locationType = str(input?.locationType)
  const locationId = str(input?.locationId)
  const customLocationName = str(input?.customLocationName)
  if (!id) errors.push('missing_id')
  if (!organizationId) errors.push('missing_organization')
  if (!userId) errors.push('missing_user')
  if (typeof input?.dateMs !== 'number' || !Number.isFinite(dateMs)) errors.push('invalid_date')
  if (typeof input?.createdAtMs !== 'number' || !Number.isFinite(createdAtMs)) errors.push('missing_created_at')
  if (!timeSlot) errors.push('invalid_time_slot')
  if (!(MANAGER_LOCATION_TYPES as readonly string[]).includes(locationType)) errors.push('invalid_location_type')
  else if ((locationType === 'project' || locationType === 'small_work') && !locationId) errors.push('missing_location')
  else if (locationType === 'custom' && !customLocationName) errors.push('missing_location')
  const rawOt = input?.otMultiplierOverride
  const ot = rawOt == null || rawOt === '' ? null : Number(rawOt)
  if (ot != null && !overtimeMultiplierValid(ot)) errors.push('invalid_ot_multiplier')
  if (errors.length) return { ok: false, errors }
  const set: Record<string, unknown> = {
    id,
    organizationId,
    userId,
    date: dateMs,
    createdAt: createdAtMs,
    timeSlot,
    locationType,
    isBreakRemoved: input.isBreakRemoved === true,
  }
  if (locationId) set.locationId = locationId
  if (customLocationName) set.customLocationName = customLocationName
  const start = str(input.workStartTime)
  const end = str(input.workEndTime)
  if (start) set.workStartTime = start
  if (end) set.workEndTime = end
  const group = str(input.bookingGroupId)
  if (group) set.bookingGroupId = group
  if (ot != null) set.otMultiplierOverride = ot
  const bookedByUserId = str(input.bookedByUserId)
  if (bookedByUserId) set.bookedByUserId = bookedByUserId
  Object.assign(set, bookingJobCollectionFields({ collection: 'managerSiteBookings', jobCollection: input.jobCollection, locationType }))
  return {
    ok: true,
    documentId: id,
    set,
    timestampFields: ['date', 'createdAt'],
    serverTimeFields: ['updatedAt'],
    withWriteMetadata: true,
  }
}

export type NotificationDocumentInput = Omit<NotificationCreateInput, 'createdAt' | 'serverTimestamp' | 'deepLinkWeekStart'> & {
  /** The row id (`notificationDocumentId` of the notice's key, or the id a notice function returned). */
  id: string
  /** Scheduled types only (`SCHEDULED_NOTIFICATION_TYPES`): the due instant, epoch ms. Others take the server time. */
  dueAtMs?: number | null
  /** Timesheet notices: the period start, epoch ms. */
  deepLinkWeekStartMs?: number | null
}

/**
 * Rulebook 1.125.0 §13 (Android P190): a new inbox row (`organizations/{orgId}/notifications/{id}`) in the
 * create-document form: the `notificationCreateFields` shape, `createdAt` the server time (a scheduled type's own due
 * instant as a Timestamp). Inbox rows carry no write metadata.
 *
 * `stored` is what the app found at that id: `exists` → refused (`already_stored`), so a row is never rewritten and its
 * read state never reset; `missing` → written; `unreadable` (no connection and nothing cached, or the read failed) →
 * written (owner decision 16 Dec: yes). When the row turns out to exist, the security rules refuse a second write of
 * another person's row, so nothing is reset; the app ignores that refusal.
 *
 * When it is written (§13): a booking notice as soon as Save is pressed, offline too (owner decision 16 Dec); a leave
 * request's once the server has confirmed the request.
 */
export function notificationCreateDocument(
  input: NotificationDocumentInput,
  stored: 'missing' | 'exists' | 'unreadable'
): CreateDocumentResult<'missing_id' | 'missing_type' | 'missing_user' | 'missing_organization' | 'already_stored'> {
  const errors: Array<'missing_id' | 'missing_type' | 'missing_user' | 'missing_organization' | 'already_stored'> = []
  const id = typeof input?.id === 'string' ? input.id.trim() : ''
  const blank = (value: unknown) => typeof value !== 'string' || !value.trim()
  if (!id) errors.push('missing_id')
  if (blank(input?.type)) errors.push('missing_type')
  if (blank(input?.userId)) errors.push('missing_user')
  if (blank(input?.organizationId)) errors.push('missing_organization')
  if (stored === 'exists') errors.push('already_stored')
  if (errors.length) return { ok: false, errors }
  const due = typeof input.dueAtMs === 'number' && Number.isFinite(input.dueAtMs) ? input.dueAtMs : null
  const week = typeof input.deepLinkWeekStartMs === 'number' && Number.isFinite(input.deepLinkWeekStartMs) ? input.deepLinkWeekStartMs : null
  const serverTime = notificationCreatedAtIsServerTime(input.type, due)
  const written = notificationCreateFields({ ...input, createdAt: due, deepLinkWeekStart: week })
  if (!written) return { ok: false, errors: ['missing_type'] }
  const set: Record<string, unknown> = { ...written.set }
  if (serverTime) delete set.createdAt
  return {
    ok: true,
    documentId: id,
    set,
    timestampFields: [...(serverTime ? [] : ['createdAt']), ...(week === null ? [] : ['deepLinkWeekStart'])],
    serverTimeFields: serverTime ? ['createdAt'] : [],
    withWriteMetadata: false,
  }
}
