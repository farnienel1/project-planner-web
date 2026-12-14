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

import { bookingWriteFields, type CanonicalBookingInput } from './bookings'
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
