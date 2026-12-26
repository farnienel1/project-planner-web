/**
 * Rulebook 1.47.0 §8 (owner decision 15 Nov, answer 4.2 = (a)): a signed timesheet reopens when its bookings change.
 *
 * A self-employed person signs their timesheet, then (unless self-signed) their line manager counter-signs it and the
 * signed snapshot (`weeklyReportOverride`) is built. When one of its bookings changes afterwards and the sheet is NOT
 * exported, the sheet goes back for signing: the person reviews the live bookings and signs again, then the line
 * manager counter-signs again. An exported sheet stays exactly as it was (accounts have it); its reviewer only sees a
 * warning.
 *
 * What counts as a booking change (and nothing else does):
 *  - CHANGED: a signed booking's day, slot, start, finish, overtime rate or break toggle (`overtimeBookingFingerprint`
 *    without its status part — Tentative ↔ Confirmed is not pay), read from the live line or, when the booking is no
 *    longer on the sheet, from the booking document itself;
 *  - REMOVED: a signed booking whose document is gone (deleted, or tombstoned), whose status is Cancelled, or which now
 *    names another person than the one recorded at signing;
 *  - ADDED: a booking on the sheet now that was not signed, created or last written after the signature.
 * A booking that only drops out of (or into) the collector's lines because of a filter — schedule options switched off
 * or on, the person's email or `operatives` rows changing who the collector matches, a PAYE day, a load window — is
 * never a change: removals are judged from the booking documents, additions from their write times.
 *
 * The state is DERIVED, never written by the person who edits the booking (a job manager or admin may not write the
 * person's sign-off fields, §16):
 *  - what the person signed: `operativeSignedBookings` (1.47.0 owner field, written with the operative signature by
 *    `signedTimesheetBookingRecord`, with `operativeSignedBookingsAt`), else the signed snapshot's lines;
 *  - what the line manager counter-signed: the signed snapshot's lines (`weeklyReportOverride.lines`).
 * Fingerprints are compared with `overtimeFingerprintsMatch` semantics (slot spellings read canonically), never `===`.
 *
 * Guardrail 3 (never hide old data, no silent loss of signatures): a sheet signed before 1.46.0 has no booking
 * fingerprints, so only a deleted, cancelled or newly added booking can reopen it, never hours. Signed lines that name
 * no booking, a person signature with neither a record nor a snapshot, bookings that have not loaded, a booking whose
 * write times are unknown, and a record written before the latest signature (an older app re-signed without one) never
 * read as changed. Nothing is written by this rule.
 */

import { overtimeFingerprintKey } from './bookingFingerprint'
import { overtimeBookingFingerprint } from './payeOvertime'
import { payForHours } from './payRate'
import { documentInstantMs } from './peopleDocuments'
import { normalizeDocumentId } from './scheduleSources'
import { timesheetPayChangeMarker } from './timesheetPayChangeMarker'
import { resolveTimesheetExportedAtMs, timesheetTimestampMs, TIMESHEET_SIGNED_AFTER_MS } from './timesheetPeriod'
import { timesheetSnapshotNeedsRebuild } from './timesheetSnapshot'
import { timesheetRevisionIsDraft } from './timesheetRevisionDraft'
import { TIMESHEET_REVIEW_BOOKING_FIELDS } from './timesheetReviewBookingWrites'
import { bookingOccupiesDay } from './warningRows'

/** The popup on My Timesheets (owner's words, 15 Nov). */
export const SIGNED_TIMESHEET_CHANGED_MESSAGE =
  "One or more bookings have changed since you signed your timesheet. Please review and sign again, or speak to your line manager if something isn't correct."
/** Accessible label of the yellow warning triangle (My Timesheets hub entry and each changed row). */
export const SIGNED_TIMESHEET_CHANGED_LABEL = 'Bookings changed since you signed'
/** The status chip of a changed, unexported sheet on My Timesheets. */
export const SIGNED_TIMESHEET_CHANGED_STATUS = 'Bookings changed — sign again'
/** The line manager's review while the person has not signed again. */
export const SIGNED_TIMESHEET_CHANGED_REVIEWER_MESSAGE =
  'Bookings have changed since this timesheet was signed. It is back with the person to review and sign again; you can counter-sign once they have.'
/** The line manager's review once the person has signed the changed bookings again. */
export const SIGNED_TIMESHEET_CHANGED_COUNTERSIGN_MESSAGE =
  'Bookings changed after you counter-signed and the person has signed the new figures. Counter-sign again to approve them.'
/** An exported sheet whose bookings changed afterwards: frozen, warning only. */
export const SIGNED_TIMESHEET_EXPORTED_CHANGED_MESSAGE =
  'Bookings have changed since this timesheet was exported. The exported timesheet stays as it was — correct anything on the next timesheet.'
/** Why Export left a sheet out. */
/**
 * Rulebook 1.97.0 (owner decision 29 Nov, (b)): the person's popup when only their pay changed after they signed (a rate
 * or working-hours change landing on days of the pay run) — no booking changed.
 */
export const SIGNED_TIMESHEET_PAY_CHANGED_MESSAGE =
  'Your pay for one or more days changed after you signed (a rate or working-hours change). Please review and sign again.'
/** Rulebook 1.97.0: the line manager's note while the person signs again after a pay change. */
export const SIGNED_TIMESHEET_PAY_CHANGED_REVIEWER_MESSAGE =
  'Pay for one or more days changed after this timesheet was signed (a rate or working-hours change). It is back with the person to review and sign again; you can counter-sign once they have.'
/**
 * Rulebook 1.98.0 (owner decision 1 Dec, item 1): the reviewer's note when pay changed after the sheet was signed off
 * (counter-signed, not exported) — it waits for the line manager to sign it off again; the person does not sign again.
 */
export const SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE =
  'Pay for one or more days changed after this timesheet was signed off (a rate or working-hours change). Sign it off again — the signed copy is rebuilt from the live figures.'
/** Rulebook 1.98.0: the counter-signature notice after a pay change (`timesheetSignedNoticeText` `payChanged`). */
export const TIMESHEET_SIGNED_PAY_CHANGED_NOTICE_MESSAGE = 'Your pay changed and your timesheet was signed off again. Open it to check the figures.'
/**
 * Rulebook 1.98.0 (owner decision 1 Dec, item 5): the field a booking re-created by Cancel changes / Cancel revision
 * stores — the id of the removed booking it puts back. A signed booking that is gone and whose stand-in still matches
 * it (fingerprint, job / place, the person) is read as that booking, so cancelling a draft revision leaves no
 * "Revision due" behind.
 */
export const BOOKING_RESTORED_FROM_FIELD = 'restoredFrom'
export const SIGNED_TIMESHEET_EXPORT_SKIPPED_MESSAGE = 'Not exported — bookings changed since it was signed; it is back with the person to sign again.'

/** A record written within this long after the signature belongs to it (the two are written in one save). */
const RECORD_SIGNATURE_TOLERANCE_MS = 5 * 60 * 1000
/** `operativeSignedBookingsSignedAt` equal to `operativeSignedAt` (same value, written together) within this. */
const RECORD_SIGNED_AT_MATCH_MS = 1000
/**
 * Second review #325 item 3: a booking not on the record counts as added when it was written after the signature
 * less this window — conservative, so a fast signer's clock (device time) or a change the person's screen had not
 * received yet is never missed.
 */
export const SIGNED_TIMESHEET_ADDITION_WINDOW_MS = 10 * 60 * 1000

/** One booking as the person signed it (`operativeSignedBookings[]`). */
export type SignedTimesheetBooking = {
  bookingId: string
  /** `bookings` or `managerSiteBookings`. */
  collection: string
  /** `overtimeBookingFingerprint` of the booking when signed ('' when unknown). */
  fingerprint: string
  /** The booking's person id as stored when signed (labour `operativeId`, manager site `userId`); '' when unknown. */
  personId: string
  /**
   * Second review #325 item 4: where the booking was when signed — `signedTimesheetBookingPlace` (job, or Office /
   * Working from home / Site survey / custom place). '' when unknown. A change reopens the sheet.
   */
  place?: string
  /**
   * Rulebook 1.97.0: what the booking paid when signed — the sum of its live line amounts, in pennies (labour only; leave
   * and PAYE lines are never on the record). Missing on records written before 1.97.0 (never reopens for pay).
   */
  amountPence?: number
}

/** A live payroll line or a signed snapshot line — only the fields this rule reads. */
export type SignedTimesheetLine = {
  id?: unknown
  bookingId?: unknown
  bookingCollection?: unknown
  bookingFingerprint?: unknown
  isPayeDay?: unknown
  isLeave?: unknown
  /** Snapshot lines: an Edit hours part of another line (same booking). */
  reviewPartOf?: unknown
  bookingCreatedAt?: unknown
  bookingUpdatedAt?: unknown
  /** 1.54.0: an Office / WFH / Site survey / custom-place manager site booking (never repairs a signed snapshot). */
  scheduleOptionPlace?: unknown
  /** Rulebook 1.97.0: the line's live amount (money); summed per booking into `amountPence`. */
  amount?: unknown
  /**
   * A live line only (`timesheetPayrollLines` with `otherCompanyPerson`): the person's own company is another one and no
   * pay change of this company covers the day. The booking's pay is then not compared with an amount above 0 that was
   * signed, which may hold the other company's rate: a signed sheet keeps its figures (`timesheetLinesAsSigned`).
   * Signed at 0 (no rate here then) it is compared, so a rate this company sets sends the sheet back, as for anybody.
   */
  payNotCompared?: unknown
}

/**
 * A stored booking document (labour `bookings` or `managerSiteBookings`), any person — the source of truth for whether a
 * signed booking that is no longer on the sheet was deleted, cancelled, changed or given to someone else.
 */
export type SignedTimesheetBookingDocument = {
  bookingId: string
  collection: string
  /** Organisation-zone day of the booking. */
  dayKey: string
  timeSlot?: unknown
  workStartTime?: unknown
  workEndTime?: unknown
  isBreakRemoved?: unknown
  otMultiplierOverride?: unknown
  status?: unknown
  /** The booking's person id as stored (labour `operativeId`, manager site `userId`). */
  personId?: unknown
  /** Labour: the job (`projectId`). Manager site: `locationType`, `locationId`, `customLocationName`. */
  projectId?: unknown
  locationType?: unknown
  locationId?: unknown
  customLocationName?: unknown
  /** Rulebook 1.98.0: the removed booking this one re-creates (`BOOKING_RESTORED_FROM_FIELD`), as stored. */
  restoredFrom?: unknown
}

/**
 * Second review #325 item 4: where a booking is — a labour booking's job (`job|{projectId}`), a manager site booking's
 * place (`{locationType}|{locationId}|{customLocationName}`), ids and names without case; '' when unknown. The job's
 * collection (`jobCollection`) is left out: older bookings gain it from a backfill, which must not reopen sheets.
 */
export function signedTimesheetBookingPlace(doc: SignedTimesheetBookingDocument | null | undefined): string {
  if (!doc) return ''
  const collection = text(doc.collection) || 'bookings'
  if (collection === 'bookings') {
    const job = normalizeDocumentId(text(doc.projectId))
    return job ? `job|${job}` : ''
  }
  const kind = text(doc.locationType).toLowerCase()
  if (!kind) return ''
  return `${kind}|${normalizeDocumentId(text(doc.locationId))}|${text(doc.customLocationName).toLowerCase()}`
}

export type SignedTimesheetSheet = {
  operativeSignedAt?: unknown
  operativeSignedAtMs?: unknown
  operativeSignedBookings?: unknown
  /**
   * When `operativeSignedBookings` was written — server time (second review #325 item 3); missing while the write is
   * pending (then the comparison is conservative).
   */
  operativeSignedBookingsAt?: unknown
  /** The `operativeSignedAt` the record belongs to (the same value, written together; ties the record to its signature). */
  operativeSignedBookingsSignedAt?: unknown
  managerSignedAt?: unknown
  managerSignedAtMs?: unknown
  approvedAt?: unknown
  exportedAt?: unknown
  exportedAtMs?: unknown
  invoiceGeneratedAt?: unknown
  weeklyReportOverride?: { lines?: ReadonlyArray<SignedTimesheetLine> | null; approvedAt?: unknown } | null
  /**
   * Rulebook 1.74.0 §8: the reviewer's own booking edits made from this sheet's review, keyed by
   * `timesheetReviewerBookingEditKey` (`TIMESHEET_REVIEWER_BOOKING_EDITS_FIELD`). Written by the line manager or an
   * admin only (in the same batch as the booking write), never by the person.
   */
  reviewerBookingEdits?: unknown
  /** Rulebook 1.90.0: a revision's number and the original it corrects (a draft records the reviewer's edits). */
  revision?: unknown
  revisionOf?: unknown
  /** Rulebook 1.90.0: `true` while a reviewer's revision is a draft (`timesheetRevisionIsDraft`). */
  revisionDraft?: unknown
  /** Rulebook 1.98.0: the line reviews (`payrollLineReviews`, by line id); a reviewed booking's pay is never compared. */
  payrollLineReviews?: unknown
  /** Rulebook 1.99.0: the server's pay-change marker (`TIMESHEET_PAY_CHANGE_MARKER_FIELD`, read only). */
  payChangeMarker?: unknown
}

export type SignedTimesheetWaitingFor = 'person' | 'lineManager'

export type SignedTimesheetBookingChanges = {
  /** The bookings differ from what was last signed (any stage, exported included). */
  changed: boolean
  /** The sheet is exported (frozen): `changed` is a warning only. */
  exported: boolean
  /** Changed and not exported: the sheet is back for signing. */
  reopened: boolean
  /** Who must act on a reopened sheet; null when not reopened. */
  waitingFor: SignedTimesheetWaitingFor | null
  /** How the comparison was made for the reference that changed: fingerprints (1.46.0+), booking ids only, or none. */
  basis: 'fingerprint' | 'bookingIds' | 'none'
  changedBookingIds: string[]
  addedBookingIds: string[]
  removedBookingIds: string[]
  /** The person's popup (`SIGNED_TIMESHEET_CHANGED_MESSAGE`) when they must sign again, else null. */
  message: string | null
  /** The reviewer's note (counter-sign blocked, counter-sign again, or the exported warning), else null. */
  reviewerMessage: string | null
  /**
   * 1.57.0: bookings the person signed (current record) that are still live but missing from the signed copy — the
   * signed copy was never counter-signed for them. Kept apart from `addedBookingIds`.
   */
  snapshotGapBookingIds: string[]
  /** 1.57.0: the only change is that gap (no booking changed, was removed or added since signing). */
  snapshotGapOnly: boolean
  /**
   * Rulebook 1.97.0 (owner decision 29 Nov, (b)): bookings on the person's current record whose pay changed since they
   * signed (a rate or working-hours change; the booking itself unchanged), while the sheet is not yet counter-signed for
   * that signature. They send the sheet back to the person. Kept apart from `changedBookingIds`.
   */
  payChangedBookingIds: string[]
  /**
   * Rulebook 1.99.0 (owner decisions 1 Dec, A and B): the sheet carries a current server pay-change marker
   * (`timesheetPayChangeMarker`) — a rate or working-hours change altered pay on the days in `payChangeMarkerDayKeys`.
   * Missing when there is none.
   */
  payChangeMarked?: boolean
  payChangeMarkerDayKeys?: string[]
  /**
   * Rulebook 1.102.0 (owner 2 Dec, item 5; review of #486): the sheet carries a current server pay-change marker, but with
   * pay loaded every booking on its days pays exactly what was signed again (the change was undone). The marker is never
   * settled by the opened sheet — it reads as the lists read it until the next signature replaces it (waiting for the
   * person before the counter-signature, the line manager after); this flag only changes the card's wording.
   */
  payChangeMarkerChangedBack?: boolean
}

/**
 * Rulebook 1.57.0 (review of #363, owner to confirm): how reports treat a sheet whose ONLY change is a snapshot gap.
 * - `'signed'` (J1, built): the sheet is flagged (counter-sign again / "Revision due"), but the weekly report feed, its
 *   check line and the Payrun Snapshot keep the signed figures until the revision is signed.
 * - `'live'` (J2): reports use the live bookings, as for any other booking change (J4, 1.55.0).
 * Switching is this one line. A real booking change always follows J4.
 */
export const SNAPSHOT_GAP_REPORTS: 'signed' | 'live' = 'signed'

/**
 * Rulebook 1.57.0 (J3, off): when set (epoch ms), the snapshot gap is read only on sheets the person signed at or after
 * it, so older signed sheets are never flagged by it. Null = every sheet with a current record. One line to switch.
 */
export const SNAPSHOT_GAP_FROM_MS: number | null = null

/**
 * Rulebook 1.102.0 (owner 2 Dec, item 4): a sheet's change is pay only — a pay change (`payChangedBookingIds`, or the
 * server's `payChangeMarked`) with no booking changed, added, removed or missing from the signed copy. The one test the
 * next-step line and (1.103.0) the report rule read.
 */
export function timesheetChangeIsPayOnly(
  change:
    | {
        changedBookingIds?: ReadonlyArray<string> | null
        addedBookingIds?: ReadonlyArray<string> | null
        removedBookingIds?: ReadonlyArray<string> | null
        snapshotGapBookingIds?: ReadonlyArray<string> | null
        payChangedBookingIds?: ReadonlyArray<string> | null
        payChangeMarked?: boolean | null
      }
    | null
    | undefined
): boolean {
  if (!change) return false
  if ((change.payChangedBookingIds?.length ?? 0) === 0 && change.payChangeMarked !== true) return false
  return [change.changedBookingIds, change.addedBookingIds, change.removedBookingIds, change.snapshotGapBookingIds].every((ids) => (ids?.length ?? 0) === 0)
}

/** The fields the report rules read from a sheet's change (`signedTimesheetBookingChanges` folded for lists). */
export type TimesheetReportChange = {
  reopened?: boolean | null
  changed?: boolean | null
  exported?: boolean | null
  waitingFor?: 'person' | 'lineManager' | null
  snapshotGapOnly?: boolean | null
  lateExtrasWaiting?: boolean | null
  bookingsChanged?: boolean | null
  /** 1.103.0: the booking-change ids and the pay-change signals (`timesheetChangeIsPayOnly`). */
  changedBookingIds?: ReadonlyArray<string> | null
  addedBookingIds?: ReadonlyArray<string> | null
  removedBookingIds?: ReadonlyArray<string> | null
  snapshotGapBookingIds?: ReadonlyArray<string> | null
  payChangedBookingIds?: ReadonlyArray<string> | null
  payChangeMarked?: boolean | null
}

/**
 * Rulebook 1.103.0 §7 (owner decision 2 Dec, (d) = yes): a pay change alone (a pay-rate or working-hours marker, or a
 * live pay comparison; every booking as signed, `timesheetChangeIsPayOnly`) sent a signed-off, not exported sheet back
 * to the LINE MANAGER (the person need not sign again). Reports — the weekly report feed, its pay rows and check line,
 * the Payrun Snapshot — keep the last signed figures until the line manager signs it off again, labelled "Awaiting line
 * manager approval — showing last signed figures" (the late-extras convention, 1.54.0; 1.77.0 point 6). A pay change
 * that waits for the PERSON (before the counter-signature, or self-signed) and a booking change with it keep the live
 * figures, as before.
 */
export function timesheetPayChangeKeepsSignedFigures(change: TimesheetReportChange | null | undefined): boolean {
  if (!change || change.exported === true || change.reopened !== true || change.waitingFor !== 'lineManager') return false
  return timesheetChangeIsPayOnly(change)
}

/**
 * The booking change a report (weekly report feed, check line, Payrun Snapshot, revision report state) uses: under J1 a
 * change that is only a snapshot gap counts as no change (the signed figures stand); 1.103.0: a pay
 * change alone waiting for the line manager reads as `bookingsChanged: false` (signed figures stand); otherwise the
 * change as given.
 */
export function signedTimesheetChangeForReports<
  T extends { snapshotGapOnly?: boolean | null; lateExtrasWaiting?: boolean | null; bookingsChanged?: boolean | null }
>(change: T | null | undefined): T | null {
  if (!change) return null
  // 1.103.0 (owner 2 Dec, (d)): a pay change waiting for the line manager keeps the signed figures, as late extras do.
  if (timesheetPayChangeKeepsSignedFigures(change as TimesheetReportChange)) return { ...change, bookingsChanged: false }
  if (change.snapshotGapOnly !== true || SNAPSHOT_GAP_REPORTS !== 'signed') return change
  // Late extras still wait for the line manager (`timesheetChangesWithLateExtras`): that stays (the check line and the
  // Payrun Snapshot read Submitted), as a late-extras-only change — the signed figures stand, nothing re-priced.
  if (change.lateExtrasWaiting === true) {
    return { ...change, snapshotGapOnly: false, bookingsChanged: false, changed: true, reopened: true, waitingFor: 'lineManager' }
  }
  return null
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim()
}

function realMs(value: unknown): number | null {
  const ms = timesheetTimestampMs(value)
  return ms != null && ms > TIMESHEET_SIGNED_AFTER_MS ? ms : null
}

/** A fingerprint without its status part, slot read canonically: Tentative ↔ Confirmed is not a change. */
function fingerprintCore(fingerprint: unknown): string {
  const key = overtimeFingerprintKey(fingerprint)
  if (!key) return ''
  return key.split('|').slice(0, 6).join('|')
}

function sameBooking(a: unknown, b: unknown): boolean {
  const left = fingerprintCore(a)
  return left !== '' && left === fingerprintCore(b)
}

/**
 * The booking a line names, `{ collection, bookingId }` (stored case), or null when it names none. Web's live lines
 * carry `bookingId` as the line prefix plus the id (`op-<id>`, `mgr-<id>`); this gives the stored document id. 1.87.0
 * (owner report 24 Nov): exported as `signedTimesheetLineBooking` so the review page's ⚙ / ✕ write the booking this rule
 * reads, never a second copy.
 */
export function signedTimesheetLineBooking(line: SignedTimesheetLine | null | undefined): { collection: string; bookingId: string } | null {
  return lineBooking(line)
}

function lineBooking(line: SignedTimesheetLine | null | undefined): { collection: string; bookingId: string } | null {
  if (!line) return null
  const rawId = text(line.id)
  const match = rawId.match(/^(op|mgr)-(.+)-(?:normal|ot)$/i)
  const prefix = match ? match[1].toLowerCase() : ''
  let bookingId = text(line.bookingId)
  // Web's live lines carry `bookingId` as the line prefix plus the id (`op-<id>`); the snapshot stores the bare id.
  if (bookingId && match && bookingId.toLowerCase() === `${prefix}-${match[2]}`.toLowerCase()) bookingId = match[2]
  if (!bookingId && match) bookingId = match[2]
  if (!bookingId) return null
  const stored = text(line.bookingCollection)
  return { collection: stored || (prefix === 'mgr' ? 'managerSiteBookings' : 'bookings'), bookingId }
}

function keyOf(collection: string, bookingId: string): string {
  return `${collection}|${normalizeDocumentId(bookingId)}`
}

/** The booking a line belongs to: `{collection}|{id}` (ids without case), or '' when the line names no booking. */
export function signedTimesheetLineBookingKey(line: SignedTimesheetLine | null | undefined): string {
  const booking = lineBooking(line)
  return booking ? keyOf(booking.collection, booking.bookingId) : ''
}

type SideRow = { bookingId: string; fingerprint: string; personId: string; place: string; writtenMs: number | null; amountPence?: number | null }
type Side = Map<string, SideRow>

/** Lines grouped by booking, leave and PAYE days left out on every side (a PAYE day is never a timesheet line, §8). */
function groupLines(lines: ReadonlyArray<SignedTimesheetLine | null | undefined>): { byKey: Side; keyless: number } {
  const byKey: Side = new Map()
  let keyless = 0
  for (const line of lines) {
    if (!line || line.isLeave === true || line.isPayeDay === true) continue
    const booking = lineBooking(line)
    if (!booking) {
      keyless += 1
      continue
    }
    const key = keyOf(booking.collection, booking.bookingId)
    const fingerprint = text(line.bookingFingerprint)
    const created = documentInstantMs(line.bookingCreatedAt as never)
    const updated = documentInstantMs(line.bookingUpdatedAt as never)
    const writtenMs = created == null && updated == null ? null : Math.max(created ?? 0, updated ?? 0)
    const held = byKey.get(key)
    if (!held) byKey.set(key, { bookingId: booking.bookingId, fingerprint, personId: '', place: '', writtenMs })
    else {
      if (!held.fingerprint && fingerprint) held.fingerprint = fingerprint
      if (writtenMs != null) held.writtenMs = Math.max(held.writtenMs ?? 0, writtenMs)
    }
  }
  return { byKey, keyless }
}

function recordSide(raw: unknown): Side | null {
  if (!Array.isArray(raw)) return null
  const side: Side = new Map()
  for (const row of raw) {
    if (!row || typeof row !== 'object') continue
    const r = row as Record<string, unknown>
    const booking = lineBooking({ bookingId: r.bookingId, bookingCollection: r.collection })
    if (!booking) continue
    const key = keyOf(booking.collection, booking.bookingId)
    if (!side.has(key)) {
      const amountPence = typeof r.amountPence === 'number' && Number.isFinite(r.amountPence) ? Math.round(r.amountPence) : null
      side.set(key, { bookingId: booking.bookingId, fingerprint: text(r.fingerprint), personId: text(r.personId), place: text(r.place), writtenMs: null, amountPence })
    }
  }
  return side
}

type Documents = {
  byKey: Map<string, SignedTimesheetBookingDocument>
  tombstoned: Set<string>
  /** Every id the sheet's person goes by (`personIdSet` / `bookingIdsForAccount`), without case; null = unknown. */
  personIds: Set<string> | null
  /** 1.98.0: removed booking key → the key of the booking that re-creates it (`restoredFrom` on the document). */
  restoredBy?: Map<string, string>
} | null

/**
 * Rulebook 1.90.0 (Cancel changes): whether a booking document is still exactly as a reviewer record left it — the
 * same comparison `signedTimesheetBookingChanges` makes for a reviewer edit (fingerprint without status, slot read
 * canonically; the place when the document has one).
 */
export function timesheetReviewerEditStillAsLeft(
  edit: { fingerprint?: unknown; place?: unknown } | null | undefined,
  doc: SignedTimesheetBookingDocument | null | undefined
): boolean {
  if (!edit || !doc) return false
  const placeNow = signedTimesheetBookingPlace(doc)
  return sameBooking(edit.fingerprint, documentFingerprint(doc)) && (!placeNow || text(edit.place) === placeNow)
}

/** Rulebook 1.90.0: the fingerprint a reviewer record stores for a booking document (as `timesheetReviewerBookingEditRecord`). */
export function timesheetReviewerBookingFingerprint(doc: SignedTimesheetBookingDocument): string {
  return documentFingerprint(doc)
}

function documentFingerprint(doc: SignedTimesheetBookingDocument): string {
  return overtimeBookingFingerprint({
    id: doc.bookingId,
    personId: '',
    dayKey: text(doc.dayKey),
    timeSlot: text(doc.timeSlot),
    workStartTime: text(doc.workStartTime) || undefined,
    workEndTime: text(doc.workEndTime) || undefined,
    isBreakRemoved: doc.isBreakRemoved === true,
    otMultiplierOverride: typeof doc.otMultiplierOverride === 'number' ? doc.otMultiplierOverride : null,
  } as Parameters<typeof overtimeBookingFingerprint>[0])
}

/**
 * Second review #325 item 2: a booking whose status no longer occupies the day (Cancelled, Declined, any unknown word —
 * `bookingOccupiesDay`, the rule the collector drops it by) is off the sheet. A booking stored with no status (manager
 * site bookings) occupies its day.
 */
function statusTakesItOff(status: unknown): boolean {
  return text(status) !== '' && !bookingOccupiesDay(status)
}

type Diff = { changed: string[]; added: string[]; removed: string[]; basis: 'fingerprint' | 'bookingIds' }

function diffSides(
  signed: Side,
  live: Side,
  documents: Documents,
  addedAfterMs: number | null,
  reviewerEdits: ReviewerEdits | null = null,
  restorePairs: RestorePairs | null = null
): Diff {
  const fingerprinted = Array.from(signed.values()).some((row) => row.fingerprint !== '')
  const changed: string[] = []
  const added: string[] = []
  const removed: string[] = []
  // 1.90.0 (Cancel changes, review of #457 finding 5): live bookings that stand in for a signed booking the reviewer
  // removed and then put back under a new id (`restoredAs` / `restoredFrom`); never read as added.
  const covered = new Set<string>()
  for (const [key, row] of signed) {
    const now = live.get(key)
    const doc = documents?.byKey.get(key)
    // Second review #325 item 4: a job or place change (the record holds it; the snapshot does not).
    const placeNow = signedTimesheetBookingPlace(doc)
    const placeChanged = Boolean(row.place && placeNow && row.place !== placeNow)
    // 1.74.0 §8: the reviewer changed this booking from this sheet's review and it is still exactly as they left it —
    // not a change the person must sign again (the counter-signature covers it). Any later change by anyone else still
    // counts: another fingerprint or place (a recorded '' place against a known place is a move), and — when the
    // booking is no longer on the sheet — a tombstone, a status that takes it off the day or another person (below).
    const edit = reviewerEdits?.get(key)
    const editMatches = (fingerprint: string): boolean =>
      Boolean(edit && !edit.deleted && edit.fingerprint && fingerprint && sameBooking(edit.fingerprint, fingerprint) && (!placeNow || edit.place === placeNow))
    if (edit?.deleted && !now && (!doc || documents?.tombstoned.has(key) === true || statusTakesItOff(doc.status))) continue
    if (now && editMatches(now.fingerprint)) continue
    if (now) {
      // Before 1.46.0 there is no fingerprint: only additions and removals count (hours are never compared).
      if ((row.fingerprint && now.fingerprint && !sameBooking(row.fingerprint, now.fingerprint)) || placeChanged) changed.push(row.bookingId)
      continue
    }
    // 1.90.0 (review of #457 finding 5): the reviewer removed this booking and Cancel changes re-created it under a new
    // id. The new booking, still exactly as re-created and the same as signed (fingerprint and place), is this booking.
    const pair = restorePairs?.get(key)
    if (pair) {
      const nowNew = live.get(pair.newKey)
      // Re-check of #457 (1): the re-created booking's LIVE job / place must still be the one it was re-created at (the
      // fingerprint holds no job), so a move to another job afterwards is a change.
      const docNew = documents?.byKey.get(pair.newKey)
      if (
        nowNew &&
        docNew &&
        signedTimesheetBookingPlace(docNew) === pair.place &&
        pair.fingerprint &&
        sameBooking(pair.fingerprint, nowNew.fingerprint) &&
        (!row.fingerprint || sameBooking(row.fingerprint, nowNew.fingerprint)) &&
        (!row.place || !pair.place || row.place === pair.place)
      ) {
        covered.add(pair.newKey)
        continue
      }
    }
    // Not on the sheet now. Judge it from the booking itself, never from the filters that build the sheet.
    if (!documents) continue
    // 1.98.0 (owner decision 1 Dec, item 5): Cancel changes / Cancel revision put this removed booking back under a new
    // id that stores `restoredFrom` (so the pairing outlives a deleted draft revision). The stand-in is this booking
    // while it is on the sheet, the same as signed (fingerprint), at the signed job / place and the person's.
    const standIn = documents.restoredBy?.get(key)
    if (standIn && (!doc || documents.tombstoned.has(key) || statusTakesItOff(doc.status))) {
      const nowNew = live.get(standIn)
      const docNew = documents.byKey.get(standIn)
      const newPerson = normalizeDocumentId(text(docNew?.personId))
      if (
        nowNew &&
        docNew &&
        row.fingerprint &&
        sameBooking(row.fingerprint, nowNew.fingerprint) &&
        (!row.place || row.place === signedTimesheetBookingPlace(docNew)) &&
        (!row.personId || normalizeDocumentId(row.personId) === newPerson || documents.personIds?.has(newPerson) === true)
      ) {
        covered.add(standIn)
        continue
      }
    }
    if (documents.tombstoned.has(key)) {
      removed.push(row.bookingId)
      continue
    }
    if (!doc || statusTakesItOff(doc.status)) {
      removed.push(row.bookingId)
      continue
    }
    // Given to someone else (second review #325 item 1): only when the booking's person is now outside every id the
    // sheet's person goes by — a booking rewritten from their `operatives` row to their users id is still theirs.
    // Without the person's ids nothing is read as given away.
    const docPerson = normalizeDocumentId(text(doc.personId))
    if (row.personId && docPerson && normalizeDocumentId(row.personId) !== docPerson && documents.personIds && !documents.personIds.has(docPerson)) {
      removed.push(row.bookingId)
      continue
    }
    // 1.74.0: still the person's and occupying its day, exactly as the reviewer left it — only a filter left it off.
    if (editMatches(documentFingerprint(doc))) continue
    if ((row.fingerprint && !sameBooking(row.fingerprint, documentFingerprint(doc))) || placeChanged) changed.push(row.bookingId)
    // Otherwise the booking is as signed and only a filter left it off the lines: no change.
  }
  for (const [key, row] of live) {
    if (signed.has(key) || covered.has(key)) continue
    // 1.90.0 (Cancel changes): a booking the reviewer re-created to undo their own ✕, still exactly as re-created, is
    // not an addition the person must sign again (its deleted original is the removal the ✕ record already covers).
    const restored = reviewerEdits?.get(key)
    const restoredDoc = documents?.byKey.get(key)
    if (
      restored?.restoredFrom &&
      !restored.deleted &&
      restored.fingerprint &&
      sameBooking(restored.fingerprint, row.fingerprint) &&
      // Re-check of #457 (1): still at the job / place it was re-created at.
      restoredDoc &&
      signedTimesheetBookingPlace(restoredDoc) === restored.place
    )
      continue
    // Added only when the booking was created or last written after the signature less the addition window (a filter
    // switched back on, or a person matched under another id, brings in bookings that were already there: no change).
    // A booking with no write time never counts.
    if (addedAfterMs == null || row.writtenMs == null || row.writtenMs <= addedAfterMs) continue
    added.push(row.bookingId)
  }
  return { changed, added, removed, basis: fingerprinted ? 'fingerprint' : 'bookingIds' }
}

function isEmptyDiff(diff: Diff | null): boolean {
  return !diff || (diff.changed.length === 0 && diff.added.length === 0 && diff.removed.length === 0)
}

/** Rulebook 1.74.0 §8: the sheet field that holds the reviewer's own booking edits (reviewer-only, §16). */
export const TIMESHEET_REVIEWER_BOOKING_EDITS_FIELD = 'reviewerBookingEdits'

/** One reviewer edit as stored on the sheet (`reviewerBookingEdits[key]`). `editedAt` is the server time (app). */
export type TimesheetReviewerBookingEdit = {
  bookingId: string
  collection: string
  /** `overtimeBookingFingerprint` of the booking as the reviewer left it; '' when deleted. */
  fingerprint: string
  /** `signedTimesheetBookingPlace` of the booking as the reviewer left it ('' when unknown or deleted). */
  place: string
  /** The reviewer deleted the booking (✕). */
  deleted: boolean
  /** The reviewer (line manager or admin) who made it. */
  editedBy: string
  /**
   * The person's signature (`operativeSignedAt`, epoch ms) the edit applies to; a new signature supersedes it. 0 on a
   * draft revision (1.90.0, no signature yet): such a record never matches a signature, so it never stops a change
   * reopening the sheet — it only shows the reviewer changed the draft (`timesheetRevisionDraftChanges`).
   */
  forSignedAtMs: number
  /** Rulebook 1.90.0: made on a draft revision before the person signed (`forSignedAtMs` 0). */
  forRevisionDraft?: boolean
  /**
   * Rulebook 1.90.0 (Cancel changes): the counter-signature (`managerSignedAt`, else `approvedAt`, epoch ms) in force when
   * the edit was made — 0 before the first counter-signature. The edits made under one counter-signature are one
   * "making changes" session (`timesheetReviewerSessionRecords`).
   */
  forManagerSignedAtMs?: number
  /**
   * Rulebook 1.90.0 (Cancel changes): the booking's values before the FIRST edit of this session — for a ⚙ / trim the
   * fields the edit may write (`TIMESHEET_REVIEW_BOOKING_FIELDS`, only those stored), for a ✕ the whole stored booking
   * (`timesheetReviewerEditBefore`). A later edit of the same booking in the same session keeps the first. Missing on a
   * record made before 1.90.0 (then that edit cannot be undone).
   */
  before?: Record<string, unknown> | null
  /** Rulebook 1.90.0: a ✕ undone by re-creating the booking under this new id (the old id is tombstoned for good). */
  restoredAs?: string
  /** Rulebook 1.90.0: this booking re-creates the one deleted under this id (Cancel changes). */
  restoredFrom?: string
}

type ReviewerEdits = Map<string, TimesheetReviewerBookingEdit>
/** 1.90.0: removed booking key → the booking that re-created it (`restoredFrom` record), from the current signature's records. */
type RestorePairs = Map<string, { newKey: string; fingerprint: string; place: string }>

function restorePairsOf(edits: ReviewerEdits | null): RestorePairs | null {
  if (!edits) return null
  const out: RestorePairs = new Map()
  for (const [newKey, edit] of edits) {
    if (!edit.restoredFrom || edit.deleted) continue
    out.set(keyOf(edit.collection, edit.restoredFrom), { newKey, fingerprint: edit.fingerprint, place: edit.place })
  }
  return out.size > 0 ? out : null
}

/**
 * The map key of one booking in `reviewerBookingEdits`: `{collection}__{bookingId lower case}`, with every character
 * that is not a letter, digit, `_` or `-` written as `_` (safe as a Firestore field-path segment on every SDK).
 */
export function timesheetReviewerBookingEditKey(collection: unknown, bookingId: unknown): string {
  const id = normalizeDocumentId(text(bookingId))
  if (!id) return ''
  const kind = text(collection) || 'bookings'
  return `${kind}__${id}`.replace(/[^A-Za-z0-9_-]/g, '_')
}

/** The stored edits that belong to the current person signature (`forSignedAtMs` = `operativeSignedAt`), by booking. */
function currentReviewerEdits(raw: unknown, operativeSignedMs: number | null): ReviewerEdits | null {
  if (operativeSignedMs == null || !raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const out: ReviewerEdits = new Map()
  for (const value of Object.values(raw as Record<string, unknown>)) {
    if (!value || typeof value !== 'object') continue
    const row = value as Record<string, unknown>
    const forMs = typeof row.forSignedAtMs === 'number' ? row.forSignedAtMs : realMs(row.forSignedAtMs)
    if (forMs == null || Math.abs(forMs - operativeSignedMs) > RECORD_SIGNED_AT_MATCH_MS) continue
    const booking = lineBooking({ bookingId: row.bookingId, bookingCollection: row.collection })
    if (!booking) continue
    out.set(keyOf(booking.collection, booking.bookingId), {
      bookingId: booking.bookingId,
      collection: booking.collection,
      fingerprint: text(row.fingerprint),
      place: text(row.place),
      deleted: row.deleted === true,
      editedBy: text(row.editedBy),
      forSignedAtMs: forMs,
      ...(text(row.restoredFrom) ? { restoredFrom: text(row.restoredFrom) } : {}),
    })
  }
  return out.size > 0 ? out : null
}

/**
 * Rulebook 1.74.0 §8 / §13 (owner answer 23 Nov): whether the line manager (or an admin) changed bookings from this
 * sheet's review under the person's current signature — the sheet carries a `reviewerBookingEdits` record for it. Then
 * the counter-signature notice tells the person their timesheet was updated (`timesheetSignedNoticeText`).
 */
export function timesheetSheetChangedByReviewer(sheet: SignedTimesheetSheet | null | undefined): boolean {
  if (!sheet) return false
  const signedMs = realMs(sheet.operativeSignedAt) ?? realMs(sheet.operativeSignedAtMs)
  return currentReviewerEdits(sheet.reviewerBookingEdits, signedMs) != null
}

/**
 * 1.74.0 §13: the counter-signature notice when the reviewer (the line manager, or an admin) changed the sheet before
 * signing it off. The message names the signer when known; this is the wording without a name.
 */
export const TIMESHEET_SIGNED_UPDATED_NOTICE_TITLE = 'Your timesheet was updated and signed off'
export const TIMESHEET_SIGNED_UPDATED_NOTICE_MESSAGE = 'Your timesheet was changed and signed off. Open it to check the changes.'
/** The counter-signature notice as both apps have always written it. */
export const TIMESHEET_SIGNED_NOTICE_TITLE = 'Timesheet signed'

/**
 * Rulebook 1.74.0 §13 (owner answer 23 Nov): the text of the `timesheet_signed_by_manager` row (same type, recipients
 * `timesheetSignedRecipients`, same id and deep link — it opens the person's timesheet for that pay run, where they can
 * generate the invoice). With `changedByReviewer` (`timesheetSheetChangedByReviewer` on the sheet as counter-signed):
 * "Your timesheet was updated and signed off" / "{signedByName} changed your timesheet and signed it off. Open it to
 * check the changes." — the signer may be the line manager or an admin, so it names them (without a name,
 * `TIMESHEET_SIGNED_UPDATED_NOTICE_MESSAGE`); otherwise "Timesheet signed" / "{signedByName} signed your timesheet." as
 * before. One notice at the counter-signature — never one per edit. 1.77.0 (point 5): both messages end with
 * `TIMESHEET_SIGNED_NOTICE_INVOICE_NEXT` ("Next: generate your invoice.").
 */
export function timesheetSignedNoticeText(input: {
  signedByName?: string | null
  changedByReviewer?: boolean | null
  /** 1.77.0 (point 5): end with "Next: generate your invoice." — default true; false only for a sheet with no invoice. */
  invoiceNext?: boolean | null
  /** Rulebook 1.98.0: this counter-signature follows a pay change (`payChangedBookingIds` when it was made). */
  payChanged?: boolean | null
}): {
  title: string
  message: string
} {
  const name = text(input.signedByName)
  const next = input.invoiceNext === false ? '' : ` ${TIMESHEET_SIGNED_NOTICE_INVOICE_NEXT}`
  if (input.changedByReviewer === true) {
    return {
      title: TIMESHEET_SIGNED_UPDATED_NOTICE_TITLE,
      message: `${name ? `${name} changed your timesheet and signed it off. Open it to check the changes.` : TIMESHEET_SIGNED_UPDATED_NOTICE_MESSAGE}${next}`,
    }
  }
  if (input.payChanged === true) {
    return {
      title: TIMESHEET_SIGNED_UPDATED_NOTICE_TITLE,
      message: `${name ? `Your pay changed and ${name} signed your timesheet off again. Open it to check the figures.` : TIMESHEET_SIGNED_PAY_CHANGED_NOTICE_MESSAGE}${next}`,
    }
  }
  return { title: TIMESHEET_SIGNED_NOTICE_TITLE, message: `${name || 'Your line manager'} signed your timesheet.${next}` }
}

/** 1.77.0 §13 (point 5): the last sentence of the counter-signature notice. */
export const TIMESHEET_SIGNED_NOTICE_INVOICE_NEXT = 'Next: generate your timesheet.'

/**
 * Rulebook 1.74.0 §8 (owner decision 23 Nov, reverses part of 1.72.0): what a reviewer's ⚙ / ✕ from THIS sheet's review
 * records on the sheet, in the same batch as the booking write, so the line manager can make as many changes as they
 * like before counter-signing. `after` is the booking as the write leaves it (`timesheetReviewBookingAfterEdit`; null
 * with `deleted`). Returns `{ key, value }` for `reviewerBookingEdits.{key}` (the app adds `editedAt`, server time), or
 * null when there is nothing to record: the sheet is not signed by the person, or it is exported (frozen, §16), or the
 * booking id is unusable. While the person's signature is the one recorded (`forSignedAtMs`), a booking that is still
 * exactly as the reviewer left it (same fingerprint and place, or deleted when recorded deleted) is not a change the
 * person must sign again (`signedTimesheetBookingChanges`, `signedTimesheetBookingWriteReopens`); anyone else's later
 * change still reopens the sheet as 1.47.0.
 */
export function timesheetReviewerBookingEditRecord(input: {
  sheet: SignedTimesheetSheet | null | undefined
  booking: { collection: unknown; bookingId: unknown }
  after: SignedTimesheetBookingDocument | null | undefined
  deleted?: boolean | null
  editedBy: unknown
  /** 1.90.0: the booking's values before this edit (`timesheetReviewerEditBefore` of the stored booking read fresh). */
  before?: Record<string, unknown> | null
  /** 1.90.0: the record already stored under this booking's key (its `before` is kept within the same session). */
  existing?: unknown
}): { key: string; value: TimesheetReviewerBookingEdit } | null {
  const sheet = input.sheet
  if (!sheet) return null
  if (resolveTimesheetExportedAtMs(sheet as Record<string, unknown>) != null || realMs(sheet.exportedAtMs) != null) return null
  const signedMs = realMs(sheet.operativeSignedAt) ?? realMs(sheet.operativeSignedAtMs)
  // 1.90.0: on a draft revision (the person cannot have signed it) the edit is recorded too, tied to no signature.
  const draftRevision = signedMs == null && timesheetRevisionIsDraft(sheet as Record<string, unknown>)
  if (signedMs == null && !draftRevision) return null
  const booking = lineBooking({ bookingId: input.booking?.bookingId, bookingCollection: input.booking?.collection })
  if (!booking) return null
  const key = timesheetReviewerBookingEditKey(booking.collection, booking.bookingId)
  if (!key) return null
  const deleted = input.deleted === true || !input.after
  const after = deleted ? null : (input.after as SignedTimesheetBookingDocument)
  // 1.90.0: one session = one person signature and one counter-signature; the first edit's before-values are kept.
  const managerMs = realMs((sheet as Record<string, unknown>).managerSignedAt) ?? realMs((sheet as Record<string, unknown>).approvedAt) ?? realMs(sheet.managerSignedAtMs) ?? 0
  const prior = input.existing && typeof input.existing === 'object' ? (input.existing as Record<string, unknown>) : null
  const priorFor = prior ? (typeof prior.forSignedAtMs === 'number' ? prior.forSignedAtMs : realMs(prior.forSignedAtMs) ?? 0) : null
  const priorManager = prior ? (typeof prior.forManagerSignedAtMs === 'number' ? prior.forManagerSignedAtMs : 0) : null
  const sameSession = prior != null && Math.abs((priorFor ?? -1) - (signedMs ?? 0)) <= RECORD_SIGNED_AT_MATCH_MS &&
    Math.abs((priorManager ?? -1) - managerMs) <= RECORD_SIGNED_AT_MATCH_MS && prior.before && typeof prior.before === 'object'
  const given = input.before && typeof input.before === 'object' ? input.before : null
  // Review of #457 (finding 1): a ✕ after a ⚙ in the same session keeps the ⚙'s first values for the edit fields, laid
  // over the WHOLE stored booking the delete read (person, job, day, status…), so Cancel changes can re-create it.
  const priorBefore = sameSession ? (prior!.before as Record<string, unknown>) : null
  let before: Record<string, unknown> | null = given
  if (priorBefore) {
    if (deleted && given && prior!.deleted !== true) {
      // Re-check of #457 (2): an edit field the ⚙ added that was not stored before the session is left out, as the
      // restore path removes it.
      const merged: Record<string, unknown> = { ...given, ...priorBefore }
      for (const field of TIMESHEET_REVIEW_BOOKING_FIELDS) if (priorBefore[field] === undefined) delete merged[field]
      before = merged
    } else before = priorBefore
  }
  return {
    key,
    value: {
      bookingId: booking.bookingId,
      collection: booking.collection,
      fingerprint: after ? documentFingerprint({ ...after, bookingId: booking.bookingId, collection: booking.collection }) : '',
      place: after ? signedTimesheetBookingPlace({ ...after, collection: booking.collection }) : '',
      deleted,
      editedBy: text(input.editedBy),
      forSignedAtMs: signedMs ?? 0,
      ...(draftRevision ? { forRevisionDraft: true } : {}),
      forManagerSignedAtMs: managerMs,
      ...(before ? { before } : {}),
    },
  }
}

/**
 * Rulebook 1.99.0 §8 (review of #483): the bookings whose pay is never compared for a pay change — ONE rule for the
 * opened sheet (1.97.0 / 1.98.0), the rate notice and the working-hours notice. Only a booking whose own pay the
 * reviewer set or removed: a line review `edited` or `declined` (`payrollLineReviews`, by line id), a signed line that
 * applied such a review (`appliedReviewKey` starting `edited` / `declined`, or a part an Edit hours review added,
 * `reviewPartOf`), or a booking the reviewer edited from this review for the current signature (`reviewerBookingEdits`).
 * A plain ✓ (`approved`) never skips — the line still pays the booking's own pay. Keys are `{collection}|{id}`.
 * 1.102.0: once counter-signed (`signedOff`), a reviewer-edited booking is compared (only a removed one is skipped).
 */
export function timesheetPayCompareSkippedBookingKeys(
  sheet: SignedTimesheetSheet | Record<string, unknown> | null | undefined,
  liveLines?: ReadonlyArray<SignedTimesheetLine | null | undefined> | null,
  options: {
    /**
     * Rulebook 1.102.0 (owner decision 2 Dec, (c)): the compare after sign-off (counter-signed, not exported) — the
     * signed copy was built from the bookings as the reviewer left them, so a booking the reviewer edited from this review
     * is compared like any other (a rate change on it reopens the sheet for the line manager). Only a reviewer record of
     * a booking they removed is still skipped (it has no pay). Before the counter-signature (and by default) every
     * current reviewer edit is skipped: the person's record holds the booking as they signed it.
     */
    signedOff?: boolean | null
  } = {}
): Set<string> {
  const out = new Set<string>()
  if (!sheet) return out
  const data = sheet as Record<string, unknown>
  const skips = (decision: unknown) => decision === 'edited' || decision === 'declined'
  const lineKeys = new Map<string, string>()
  for (const line of liveLines ?? []) if (line && text(line.id)) lineKeys.set(text(line.id).toLowerCase(), signedTimesheetLineBookingKey(line))
  const reviews = data.payrollLineReviews && typeof data.payrollLineReviews === 'object' ? (data.payrollLineReviews as Record<string, unknown>) : {}
  for (const [id, review] of Object.entries(reviews)) {
    if (!review || typeof review !== 'object' || !skips((review as Record<string, unknown>).decision)) continue
    const key = lineKeys.get(id.trim().toLowerCase()) || signedTimesheetLineBookingKey({ id } as SignedTimesheetLine)
    if (key) out.add(key)
  }
  const override = data.weeklyReportOverride && typeof data.weeklyReportOverride === 'object' ? (data.weeklyReportOverride as Record<string, unknown>) : null
  for (const line of Array.isArray(override?.lines) ? (override!.lines as Array<Record<string, unknown>>) : []) {
    if (!line) continue
    const applied = text(line.appliedReviewKey).split('|')[0]
    if (skips(applied) || text(line.reviewPartOf)) {
      const key = signedTimesheetLineBookingKey(line as SignedTimesheetLine)
      if (key) out.add(key)
    }
  }
  const signedMs = realMs(data.operativeSignedAt) ?? realMs(data.operativeSignedAtMs)
  for (const [key, edit] of currentReviewerEdits(data.reviewerBookingEdits, signedMs) ?? []) {
    if (options.signedOff === true && !edit.deleted) continue
    out.add(key)
  }
  return out
}

/** A line's amount in pennies, or null when it carries none (a booking with any such line has no known amount). */
function linePence(line: SignedTimesheetLine): number | null {
  return typeof line.amount === 'number' && Number.isFinite(line.amount) ? Math.round(line.amount * 100) : null
}

/** Amount per booking key, in pennies; null when a line of it carries none. */
function bookingAmounts(lines: ReadonlyArray<SignedTimesheetLine | null | undefined>): Map<string, number | null> {
  const out = new Map<string, number | null>()
  for (const line of lines) {
    if (!line || line.isLeave === true || line.isPayeDay === true) continue
    const key = signedTimesheetLineBookingKey(line)
    if (!key) continue
    const pence = linePence(line)
    const held = out.get(key)
    out.set(key, held === undefined ? pence : held == null || pence == null ? null : held + pence)
  }
  return out
}

/**
 * The live amount of a booking to compare with the `signedPence` of it, or null when there is nothing to compare: a
 * line carries no amount, or what was signed above 0 may hold another company's rate (`payNotCompared`).
 */
function liveAmountsToCompare(lines: ReadonlyArray<SignedTimesheetLine | null | undefined>): (key: string, signedPence: number) => number | null {
  const amounts = bookingAmounts(lines)
  const kept = new Set(lines.filter((line) => line?.payNotCompared === true).map((line) => signedTimesheetLineBookingKey(line)))
  return (key, signedPence) => (signedPence !== 0 && kept.has(key) ? null : amounts.get(key) ?? null)
}

/** The current person's record (`operativeSignedBookings`): it belongs to the latest signature only, else null. */
function currentSignedRecord(sheet: SignedTimesheetSheet, operativeSignedMs: number | null): Side | null {
  // An older app may have signed again without writing one: `operativeSignedBookingsSignedAt` equals
  // `operativeSignedAt`; a record without it is current when written (server time) no earlier than shortly before the
  // signature.
  const recordAtMs = realMs(sheet.operativeSignedBookingsAt)
  const recordSignedAtMs = realMs(sheet.operativeSignedBookingsSignedAt)
  const current =
    operativeSignedMs != null &&
    (recordSignedAtMs != null
      ? Math.abs(operativeSignedMs - recordSignedAtMs) <= RECORD_SIGNED_AT_MATCH_MS
      : recordAtMs != null && operativeSignedMs <= recordAtMs + RECORD_SIGNATURE_TOLERANCE_MS)
  return current ? recordSide(sheet.operativeSignedBookings) : null
}

/** A labour line as `timesheetLinesAsSigned` reads and prices it (`timesheetPayrollLines`, or an app's own copy of one). */
export type SignedPayLine = SignedTimesheetLine & {
  amount: number
  paidHours: number
  payrollBasis: string
  dayRate: number
  hourlyRate?: number | null
  /** What a day rate is divided by on this line. */
  standardDayHours?: number | null
  otMultiplier?: number | null
  otBaseRate?: number
  isOvertimeLine?: boolean
  hasRate?: boolean
  rateMissing?: true
}

type SignedPay = { pence: number; fingerprint: string; hours: number | null }

/** What was signed per booking, in pennies: the signed copy's own lines while it stands, else the person's record. */
function signedPayOf(sheet: SignedTimesheetSheet): Map<string, SignedPay> {
  const out = new Map<string, SignedPay>()
  const signedMs = realMs(sheet.operativeSignedAt) ?? realMs(sheet.operativeSignedAtMs)
  // A signature taken off again (an entry added since) leaves nothing signed, whatever copy is still stored.
  if (signedMs == null && realMs(sheet.managerSignedAt) == null && realMs(sheet.approvedAt) == null) return out
  const record = currentSignedRecord(sheet, signedMs)
  for (const [key, row] of record ?? []) if (row.amountPence != null) out.set(key, { pence: row.amountPence, fingerprint: row.fingerprint, hours: null })
  const override = sheet.weeklyReportOverride && typeof sheet.weeklyReportOverride === 'object' ? sheet.weeklyReportOverride : null
  const copiedMs = realMs(override?.approvedAt) ?? realMs(sheet.managerSignedAt)
  // A copy from before the person's latest signature is not what was signed last.
  if (!override || (signedMs != null && (copiedMs == null || copiedMs < signedMs - RECORD_SIGNED_AT_MATCH_MS))) return out
  const lines = (Array.isArray(override.lines) ? override.lines : []).filter((line): line is SignedTimesheetLine => Boolean(line))
  // A line the reviewer edited or declined holds their amount, not the booking's own pay: the person's record stands.
  const reviewed = new Set(
    lines
      .filter((line) => text(line.reviewPartOf) || ['edited', 'declined'].includes(text((line as { decision?: unknown }).decision)))
      .map((line) => signedTimesheetLineBookingKey(line))
  )
  const fingerprints = groupLines(lines).byKey
  for (const [key, pence] of bookingAmounts(lines)) {
    if (pence == null || reviewed.has(key)) continue
    const hours = lines.reduce((sum, line) => sum + (signedTimesheetLineBookingKey(line) === key ? Number((line as { paidHours?: unknown }).paidHours) || 0 : 0), 0)
    out.set(key, { pence, fingerprint: fingerprints.get(key)?.fingerprint || record?.get(key)?.fingerprint || '', hours })
  }
  return out
}

/** `lines` (one booking's) priced so that they add up to `pence`, or null when they have no hours to price. */
function linesPricedAt<T extends SignedPayLine>(lines: ReadonlyArray<T>, pence: number): T[] | null {
  const hourly = lines[0].payrollBasis === 'hourly'
  const amountAt = (line: T, rate: number) =>
    payForHours({
      payBasis: hourly ? 'hourly' : 'day',
      dayRate: rate,
      hourlyRate: rate,
      paidHours: line.paidHours,
      standardDayHours: Number(line.standardDayHours),
      otMultiplier: line.isOvertimeLine === true ? Number(line.otMultiplier) || 1 : 1,
    })
  const MILLION = 1_000_000
  const units = lines.reduce((sum, line) => sum + amountAt(line, MILLION), 0) / MILLION
  if (!(units > 0)) return null
  const rate = Math.round(pence / units) / 100
  const paid = lines.map((line) => Math.round(amountAt(line, rate) * 100))
  // The pennies a rounded rate leaves over go on the last line that has hours.
  const last = paid.reduce((found, value, at) => (value > 0 ? at : found), 0)
  paid[last] += pence - paid.reduce((sum, value) => sum + value, 0)
  return lines.map((line, at) => {
    const { rateMissing: _rateMissing, ...rest } = line
    void _rateMissing
    const overtime = line.isOvertimeLine === true
    const own = rate * (overtime ? Number(line.otMultiplier) || 1 : 1)
    return {
      ...rest,
      amount: paid[at] / 100,
      hasRate: true,
      ...(hourly ? { hourlyRate: own } : { dayRate: own, ...(overtime ? { otBaseRate: rate } : {}) }),
    } as unknown as T
  })
}

/**
 * Rulebook 1.189.0 §8 (owner, 26 Dec): a signed timesheet keeps the figures it was signed with. On a person of another
 * company, a booking that no pay change of this company covers (`payNotCompared`) and that was signed above 0 is shown,
 * totalled and signed off at the amount it was signed at, never at today's rate here or at none: `lines` with those
 * bookings priced so that they add up to it. Not while the sheet is back with the person (`change.waitingFor`), not for
 * a booking whose times changed since, and never a line of anybody else (then the same `lines` are returned).
 * What was signed: the signed copy's line while it stands and no reviewer changed it, else `operativeSignedBookings`.
 *
 * Every app: `timesheetPayrollLines`, then the change (`signedTimesheetBookingChanges`, asked with those lines), then
 * this. Its answer is what the page shows and totals, and what `timesheetSignedSnapshot` is given at the counter-signature.
 */
export function timesheetLinesAsSigned<T extends SignedPayLine>(input: {
  lines: ReadonlyArray<T>
  sheet: SignedTimesheetSheet | null | undefined
  change?: { waitingFor?: SignedTimesheetWaitingFor | null } | null
}): ReadonlyArray<T> {
  const { lines, sheet } = input
  if (!sheet || input.change?.waitingFor === 'person' || !lines.some((line) => line.payNotCompared === true)) return lines
  const byKey = new Map<string, T[]>()
  for (const line of lines) {
    const key = line.payNotCompared === true && line.isPayeDay !== true ? signedTimesheetLineBookingKey(line) : ''
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), line])
  }
  const priced = new Map<T, T>()
  for (const [key, signed] of signedPayOf(sheet)) {
    const own = byKey.get(key)
    if (!own || signed.pence <= 0) continue
    const fingerprint = own.map((line) => text(line.bookingFingerprint)).find(Boolean) ?? ''
    const same =
      signed.fingerprint && fingerprint
        ? sameBooking(signed.fingerprint, fingerprint)
        : signed.hours != null && Math.abs(own.reduce((sum, line) => sum + (Number(line.paidHours) || 0), 0) - signed.hours) < 0.01
    const now = same ? linesPricedAt(own, signed.pence) : null
    if (now) own.forEach((line, at) => priced.set(line, now[at]))
  }
  return priced.size === 0 ? lines : lines.map((line) => priced.get(line) ?? line)
}

/**
 * Rulebook 1.47.0 §8: what the person signs — one row per booking of the live payroll lines (leave and PAYE days left
 * out), `{ bookingId, collection, fingerprint, personId, place, amountPence }` (1.97.0: `amountPence`, the sum of the
 * booking's line amounts in pennies, when every line of it carries one), stored as `operativeSignedBookings` with the operative
 * signature (every app, every signature, a re-signature included) together with `operativeSignedBookingsAt` (the
 * signature's instant). `personId` comes from the booking document (`liveBookings`) when given. Sorted by collection
 * and id so the same bookings always write the same list.
 */
export function signedTimesheetBookingRecord(
  liveLines: ReadonlyArray<SignedTimesheetLine | null | undefined> | null | undefined,
  liveBookings?: ReadonlyArray<SignedTimesheetBookingDocument | null | undefined> | null
): SignedTimesheetBooking[] {
  const docs = new Map<string, SignedTimesheetBookingDocument>()
  for (const doc of liveBookings ?? []) if (doc && text(doc.bookingId)) docs.set(keyOf(text(doc.collection) || 'bookings', text(doc.bookingId)), doc)
  const out = new Map<string, SignedTimesheetBooking>()
  for (const line of liveLines ?? []) {
    if (!line || line.isLeave === true || line.isPayeDay === true) continue
    const booking = lineBooking(line)
    if (!booking) continue
    const key = keyOf(booking.collection, booking.bookingId)
    const fingerprint = text(line.bookingFingerprint)
    const pence = linePence(line)
    const held = out.get(key)
    if (held) {
      if (!held.fingerprint && fingerprint) held.fingerprint = fingerprint
      if (held.amountPence != null) {
        if (pence == null) delete held.amountPence
        else held.amountPence += pence
      }
      continue
    }
    const doc = docs.get(key)
    out.set(key, {
      bookingId: booking.bookingId,
      collection: booking.collection,
      fingerprint,
      personId: text(doc?.personId),
      place: signedTimesheetBookingPlace(doc),
      ...(pence != null ? { amountPence: pence } : {}),
    })
  }
  return Array.from(out.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([, row]) => row)
}

/**
 * 1.167.0 (P601, owner 24 Dec): whether the bookings on the page when the person opened it to sign (`shown`) are not the
 * ones their signature records (`signed`), both from `signedTimesheetBookingRecord`: one was added or removed, or its
 * hours, times or slot (fingerprint), its place or its pay differ. A value one of them does not hold is not compared, and
 * without either list nothing differs.
 */
export function signedTimesheetBookingRecordsDiffer(
  shown: ReadonlyArray<unknown> | null | undefined,
  signed: ReadonlyArray<unknown> | null | undefined
): boolean {
  const before = recordSide(shown)
  const now = recordSide(signed)
  if (!before || !now) return false
  if (before.size !== now.size) return true
  for (const [key, was] of before) {
    const row = now.get(key)
    if (!row) return true
    if (was.fingerprint && row.fingerprint && !sameBooking(was.fingerprint, row.fingerprint)) return true
    if (was.place && row.place && was.place !== row.place) return true
    if (was.amountPence != null && row.amountPence != null && was.amountPence !== row.amountPence) return true
  }
  return false
}

/**
 * Rulebook 1.47.0 §8: whether a signed timesheet's bookings changed since it was signed, and who must act.
 *
 * - `liveLines`: the period's live payroll lines for the person (the timesheet collector's lines, each with
 *   `bookingFingerprint`, `bookingCollection`, its id, and `bookingCreatedAt` / `bookingUpdatedAt`).
 * - `liveBookings`: the booking documents (labour and manager site, anyone's) loaded for at least the whole period, and
 *   `tombstonedBookingIds` (`{ collection, bookingId }`) when known. Without them a signed booking that is no longer on
 *   the sheet is never read as removed (it may only have been filtered out).
 * - `liveLoaded` must be true (the whole period's bookings arrived from the server, `timesheetSnapshotReady`), else
 *   nothing reads as changed. `selfSigned` (`timesheetSelfSigned`): the person's own signature completes the sheet.
 *
 * Exported: `exported` true, `reopened` false — frozen; `changed` and `reviewerMessage` warn only. Otherwise the person's
 * reference (`operativeSignedBookings` when it belongs to the latest signature, else the snapshot) differing from the
 * live bookings is `waitingFor: 'person'`; the person signed again but the snapshot is stale is `'lineManager'`
 * (self-signed: `'person'`). A snapshot frozen empty by the 1.43.0 loading bug is repaired by
 * `timesheetSnapshotNeedsRebuild`, not reopened.
 */
function bookingChangesBeforeMarker(input: {
  sheet: SignedTimesheetSheet | null | undefined
  liveLines: ReadonlyArray<SignedTimesheetLine | null | undefined> | null | undefined
  liveLoaded: boolean
  selfSigned?: boolean | null
  liveBookings?: ReadonlyArray<SignedTimesheetBookingDocument | null | undefined> | null
  tombstonedBookingIds?: ReadonlyArray<{ collection?: unknown; bookingId?: unknown } | null | undefined> | null
  /**
   * Every id the sheet's person goes by (`personIdSet`, former and same-email ids, `operatives` rows on their email —
   * web `bookingIdsForAccount`). A signed booking now stored under one of them is still theirs. Missing = a booking is
   * never read as given to someone else.
   */
  personIds?: ReadonlyArray<string | null | undefined> | null
  /**
   * Rulebook 1.97.0: the pay inputs the live line amounts are priced from (pay profile, rate history, working hours) have
   * loaded, so `liveLines[].amount` is the real pay. Missing / false = pay is never compared (a list that prices with no
   * rate history must never read a pay change).
   */
  payLoaded?: boolean | null
  /** Internal (1.102.0): filled with each compared booking day's outcome (marker days read it). */
  payCompareOut?: Map<string, 'equal' | 'differs' | 'unknown'> | null
}): SignedTimesheetBookingChanges {
  const note = (fingerprint: string, outcome: 'equal' | 'differs' | 'unknown') => {
    const out = input.payCompareOut
    const day = text(fingerprint).split('|')[0]
    if (!out || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return
    const held = out.get(day)
    if (held === 'differs' || (held === 'unknown' && outcome === 'equal')) return
    out.set(day, outcome)
  }
  const none: SignedTimesheetBookingChanges = {
    changed: false,
    exported: false,
    reopened: false,
    waitingFor: null,
    basis: 'none',
    changedBookingIds: [],
    addedBookingIds: [],
    removedBookingIds: [],
    message: null,
    reviewerMessage: null,
    snapshotGapBookingIds: [],
    snapshotGapOnly: false,
    payChangedBookingIds: [],
  }
  const sheet = input.sheet
  if (!sheet) return none
  const exported = resolveTimesheetExportedAtMs(sheet as Record<string, unknown>) != null || realMs(sheet.exportedAtMs) != null
  const base = { ...none, exported }
  if (input.liveLoaded !== true) return base
  const operativeSignedMs = realMs(sheet.operativeSignedAt) ?? realMs(sheet.operativeSignedAtMs)
  const override = sheet.weeklyReportOverride && typeof sheet.weeklyReportOverride === 'object' ? sheet.weeklyReportOverride : null
  const live = groupLines(input.liveLines ?? []).byKey

  let documents: Documents = null
  if (Array.isArray(input.liveBookings)) {
    const byKey = new Map<string, SignedTimesheetBookingDocument>()
    for (const doc of input.liveBookings) if (doc && text(doc.bookingId)) byKey.set(keyOf(text(doc.collection) || 'bookings', text(doc.bookingId)), doc)
    const tombstoned = new Set<string>()
    for (const row of input.tombstonedBookingIds ?? []) if (row && text(row.bookingId)) tombstoned.add(keyOf(text(row.collection) || 'bookings', text(row.bookingId)))
    const personIds = Array.isArray(input.personIds)
      ? new Set(input.personIds.map((id) => normalizeDocumentId(text(id))).filter(Boolean))
      : null
    const restoredBy = new Map<string, string>()
    for (const [newKey, doc] of byKey) {
      const from = text(doc.restoredFrom)
      if (from) restoredBy.set(keyOf(text(doc.collection) || 'bookings', from), newKey)
    }
    documents = { byKey, tombstoned, personIds, restoredBy }
  }

  let snapshotDiff: Diff | null = null
  if (override) {
    const lines = Array.isArray(override.lines) ? override.lines : []
    const grouped = groupLines(lines)
    const repairable = timesheetSnapshotNeedsRebuild(
      { weeklyReportOverride: { lines, approvedAt: override.approvedAt }, exportedAt: sheet.exportedAt, managerSignedAt: sheet.managerSignedAt, approvedAt: sheet.approvedAt },
      (input.liveLines ?? []).filter(Boolean).map((line) => ({
        isPayeDay: line?.isPayeDay === true,
        bookingCreatedAt: line?.bookingCreatedAt,
        bookingUpdatedAt: line?.bookingUpdatedAt,
        scheduleOptionPlace: line?.scheduleOptionPlace === true,
      }))
    )
    const snapshotAtMs = realMs(override.approvedAt) ?? realMs(sheet.managerSignedAt) ?? realMs(sheet.approvedAt) ?? operativeSignedMs
    // Signed lines that name no booking cannot be compared: never reopen on a guess.
    const snapshotAddedAfter = snapshotAtMs == null ? null : snapshotAtMs - SIGNED_TIMESHEET_ADDITION_WINDOW_MS
    // 1.90.0 (review of #457 finding 5): a booking the reviewer removed and put back with Cancel changes is the signed
    // booking on the snapshot side too (only that pairing is read here; other reviewer edits still make it stale).
    const snapshotPairs = restorePairsOf(currentReviewerEdits(sheet.reviewerBookingEdits, operativeSignedMs))
    if (!repairable && !(grouped.byKey.size === 0 && grouped.keyless > 0)) snapshotDiff = diffSides(grouped.byKey, live, documents, snapshotAddedAfter, null, snapshotPairs)
  }
  // The record belongs to the latest signature only (`currentSignedRecord`).
  const recordAtMs = realMs(sheet.operativeSignedBookingsAt)
  const record = currentSignedRecord(sheet, operativeSignedMs)
  // Additions against the server time of the record (else, while it is pending, the device time of the signature),
  // less the addition window.
  const recordReferenceMs = recordAtMs ?? operativeSignedMs
  const recordAddedAfter = recordReferenceMs == null ? null : recordReferenceMs - SIGNED_TIMESHEET_ADDITION_WINDOW_MS
  // 1.74.0 §8: the reviewer's own edits from this sheet's review never send it back to the person (they are judged
  // against the person's reference only; the snapshot still reads them, so the line manager counter-signs again).
  const reviewerEdits = currentReviewerEdits(sheet.reviewerBookingEdits, operativeSignedMs)
  let personDiff: Diff | null
  const pairs = restorePairsOf(reviewerEdits)
  if (record) personDiff = diffSides(record, live, documents, recordAddedAfter, reviewerEdits, pairs)
  else if (snapshotDiff && reviewerEdits && override) {
    const snapshotAtMs = realMs(override.approvedAt) ?? realMs(sheet.managerSignedAt) ?? realMs(sheet.approvedAt) ?? operativeSignedMs
    personDiff = diffSides(
      groupLines(Array.isArray(override.lines) ? override.lines : []).byKey,
      live,
      documents,
      snapshotAtMs == null ? null : snapshotAtMs - SIGNED_TIMESHEET_ADDITION_WINDOW_MS,
      reviewerEdits,
      pairs
    )
  } else personDiff = snapshotDiff

  // 1.57.0 (17 Nov owner test): a snapshot that lacks a booking the person signed (their current record) and that is
  // still on the sheet was never counter-signed for that booking — e.g. web built it without the person's same-email
  // ids, so the invoice lost labour the screen showed. That snapshot is stale: the line manager counter-signs again
  // (unexported) or a revision is due (exported). Kept apart (`snapshotGapBookingIds`, `snapshotGapOnly`) so reports can
  // treat it on its own (`SNAPSHOT_GAP_REPORTS`). Never for a repairable empty snapshot (repaired instead), a snapshot
  // whose lines name no booking, or a manager schedule booking that is not on a job (Office, WFH, Site survey, a custom
  // place: `scheduleOptionPlace`, which a repaired snapshot leaves out by design).
  const gap: string[] = []
  const gapAllowed = SNAPSHOT_GAP_FROM_MS == null || (operativeSignedMs != null && operativeSignedMs >= SNAPSHOT_GAP_FROM_MS)
  if (record && snapshotDiff && gapAllowed) {
    const snapshotKeys = groupLines(Array.isArray(override?.lines) ? override.lines : []).byKey
    const optionPlace = new Set(
      (input.liveLines ?? [])
        .filter((line) => line && line.scheduleOptionPlace === true)
        .map((line) => signedTimesheetLineBookingKey(line))
        .filter(Boolean)
    )
    const already = new Set([...snapshotDiff.added, ...(personDiff?.added ?? [])].map((id) => normalizeDocumentId(id)))
    for (const [key, row] of record) {
      if (!live.has(key) || snapshotKeys.has(key) || optionPlace.has(key)) continue
      const id = normalizeDocumentId(row.bookingId)
      if (already.has(id)) continue
      already.add(id)
      gap.push(row.bookingId)
    }
  }

  // Rulebook 1.97.0 (owner decision 29 Nov, (b)): between the person's signature and the line manager's counter-signature
  // for it, a booking on the person's current record that now pays a different amount (a rate or working-hours change on
  // its day; the booking itself is as signed) sends the sheet back to the person. Pay follows each change's effective day
  // (`payRateOnDay`, `effectivePayrollTimePolicy`), so only days from that day on can differ. Never once counter-signed
  // (the signed copy is never re-priced), exported, self-signed, for a booking the reviewer edited from this review, or
  // for a record written before 1.97.0 (no `amountPence`).
  const payChanged: string[] = []
  const managerSignedMs = realMs(sheet.managerSignedAt) ?? realMs(sheet.approvedAt)
  const counterSigned = managerSignedMs != null && operativeSignedMs != null && managerSignedMs >= operativeSignedMs
  if (input.payLoaded === true && record && !exported && input.selfSigned !== true && !counterSigned) {
    const liveAmount = liveAmountsToCompare(input.liveLines ?? [])
    const already = new Set([...(personDiff?.changed ?? []), ...(personDiff?.removed ?? [])].map((id) => normalizeDocumentId(id)))
    const skipped = timesheetPayCompareSkippedBookingKeys(sheet, input.liveLines)
    for (const [key, row] of record) {
      if (row.amountPence == null || !live.has(key) || skipped.has(key)) continue
      const now = liveAmount(key, row.amountPence)
      note(row.fingerprint, now == null ? 'unknown' : Math.abs(now - row.amountPence) < 1 ? 'equal' : 'differs')
      if (now == null || Math.abs(now - row.amountPence) < 1 || already.has(normalizeDocumentId(row.bookingId))) continue
      payChanged.push(row.bookingId)
    }
  }

  // Rulebook 1.98.0 (owner decision 1 Dec, item 1): once signed off (counter-signed) and not exported, a booking whose
  // pay now differs from the signed copy's amount for it (a rate or working-hours change; the booking itself as signed)
  // sends the sheet back to the line manager to sign it off again — the person does not sign again, and the signed copy
  // changes only at that new sign-off (rebuilt from the live figures). Only on a 1.97.0+ signature (the person's record
  // carries `amountPence` for the booking — old data never reopens), never for a booking whose signed lines carry a
  // review (an Edit hours / decline: the signed amount is not the booking's own pay), never exported (a correction is a
  // revision) and never self-signed. 1.102.0 (owner 2 Dec, (c)): a booking the reviewer edited from this review IS
  // compared — the signed copy was built from it as edited, so a later rate change on it differs from that copy.
  const payChangedSigned: string[] = []
  if (input.payLoaded === true && record && override && !exported && input.selfSigned !== true && counterSigned) {
    const signedPence = new Map<string, number | null>()
    // Review of #483: one skip rule for every pay compare (a plain ✓ never skips).
    // 1.102.0 (owner 2 Dec, (c)): a booking the reviewer edited is compared too (`signedOff`).
    const reviewed = timesheetPayCompareSkippedBookingKeys(sheet, input.liveLines, { signedOff: true })
    for (const line of Array.isArray(override.lines) ? override.lines : []) {
      if (!line || line.isLeave === true || line.isPayeDay === true || (line as { lateExtra?: unknown }).lateExtra === true) continue
      const key = signedTimesheetLineBookingKey(line)
      if (!key) continue
      const pence = linePence(line)
      const held = signedPence.get(key)
      signedPence.set(key, held === undefined ? pence : held == null || pence == null ? null : held + pence)
    }
    const liveAmount = liveAmountsToCompare(input.liveLines ?? [])
    const already = new Set([...(snapshotDiff?.changed ?? []), ...(snapshotDiff?.removed ?? [])].map((id) => normalizeDocumentId(id)))
    for (const [key, row] of record) {
      if (row.amountPence == null || !live.has(key) || reviewed.has(key)) continue
      const signedNow = signedPence.get(key)
      const now = signedNow == null ? null : liveAmount(key, signedNow)
      note(row.fingerprint, signedNow == null || now == null ? 'unknown' : Math.abs(now - signedNow) < 1 ? 'equal' : 'differs')
      if (signedNow == null || now == null || Math.abs(now - signedNow) < 1 || already.has(normalizeDocumentId(row.bookingId))) continue
      payChangedSigned.push(row.bookingId)
    }
  }

  const personChanged = operativeSignedMs != null || override ? !isEmptyDiff(personDiff) || payChanged.length > 0 : false
  const snapshotChanged = !isEmptyDiff(snapshotDiff) || payChangedSigned.length > 0
  const gapChanged = gap.length > 0
  if (!personChanged && !snapshotChanged && !gapChanged) return base
  const gapFields = {
    snapshotGapBookingIds: gap,
    snapshotGapOnly: gapChanged && !personChanged && !snapshotChanged,
    payChangedBookingIds: [...payChanged, ...payChangedSigned],
  }
  const payOnly = payChanged.length > 0 && isEmptyDiff(personDiff)
  if (!personChanged && !snapshotChanged) {
    // Only the gap: the person signed these bookings; the line manager counter-signs again (or a revision is due).
    const ids = { basis: record ? ('fingerprint' as const) : ('bookingIds' as const), changedBookingIds: [], addedBookingIds: [], removedBookingIds: [] }
    if (exported) return { ...base, ...ids, ...gapFields, changed: true, reviewerMessage: SIGNED_TIMESHEET_EXPORTED_CHANGED_MESSAGE }
    const waitingFor: SignedTimesheetWaitingFor = input.selfSigned === true ? 'person' : 'lineManager'
    return {
      ...base,
      ...ids,
      ...gapFields,
      changed: true,
      reopened: true,
      waitingFor,
      message: waitingFor === 'person' ? SIGNED_TIMESHEET_CHANGED_MESSAGE : null,
      reviewerMessage: waitingFor === 'person' ? SIGNED_TIMESHEET_CHANGED_REVIEWER_MESSAGE : SIGNED_TIMESHEET_CHANGED_COUNTERSIGN_MESSAGE,
    }
  }

  const emptyDiff: Diff = { changed: [], added: [], removed: [], basis: 'fingerprint' }
  const used = (payOnly ? emptyDiff : personChanged ? personDiff : snapshotDiff ?? emptyDiff) as Diff
  const signedPayOnly = !personChanged && payChangedSigned.length > 0 && isEmptyDiff(snapshotDiff)
  const ids = {
    ...gapFields,
    basis: used.basis,
    changedBookingIds: used.changed,
    addedBookingIds: used.added,
    removedBookingIds: used.removed,
  }
  if (exported) {
    return { ...base, ...ids, changed: true, reviewerMessage: SIGNED_TIMESHEET_EXPORTED_CHANGED_MESSAGE }
  }
  const waitingFor: SignedTimesheetWaitingFor = personChanged || input.selfSigned === true ? 'person' : 'lineManager'
  return {
    ...base,
    ...ids,
    changed: true,
    reopened: true,
    waitingFor,
    message: waitingFor === 'person' ? (payOnly ? SIGNED_TIMESHEET_PAY_CHANGED_MESSAGE : SIGNED_TIMESHEET_CHANGED_MESSAGE) : null,
    reviewerMessage:
      waitingFor === 'person'
        ? payOnly
          ? SIGNED_TIMESHEET_PAY_CHANGED_REVIEWER_MESSAGE
          : SIGNED_TIMESHEET_CHANGED_REVIEWER_MESSAGE
        : signedPayOnly
          ? SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE
          : SIGNED_TIMESHEET_CHANGED_COUNTERSIGN_MESSAGE,
  }
}

type SignedTimesheetBookingChangesInput = Omit<Parameters<typeof bookingChangesBeforeMarker>[0], 'payCompareOut'>

export function signedTimesheetBookingChanges(input: SignedTimesheetBookingChangesInput): SignedTimesheetBookingChanges {
  const compared = new Map<string, 'equal' | 'differs' | 'unknown'>()
  const change = bookingChangesBeforeMarker({ ...input, payCompareOut: compared })
  // Rulebook 1.102.0 (owner 2 Dec, item 5; review of #486): a marker whose change was undone — with pay loaded, every day
  // it names has a compared booking and each pays exactly what was signed — is never settled here. Lists price nothing
  // and keep reading the marker, so the opened sheet must answer the same, or nobody could act on it: it waits for the
  // person (before the counter-signature) or the line manager (after) until their signature replaces the marker. Only
  // the card's wording changes (`payChangeMarkerChangedBack`).
  let changedBack = false
  if (input.payLoaded === true) {
    const marker = timesheetPayChangeMarker(input.sheet as Record<string, unknown> | null, { selfSigned: input.selfSigned })
    if (marker && marker.dayKeys.length > 0 && marker.dayKeys.every((day) => compared.get(day) === 'equal')) changedBack = true
  }
  // Rulebook 1.99.0: a current server pay-change marker reopens the sheet whatever has loaded (lists price nothing).
  const folded = signedTimesheetChangesWithPayMarker(change, input.sheet as Record<string, unknown> | null, {
    selfSigned: input.selfSigned,
  }) as SignedTimesheetBookingChanges
  return changedBack ? { ...folded, payChangeMarkerChangedBack: true } : folded
}

const NO_CHANGE: SignedTimesheetBookingChanges = {
  changed: false,
  exported: false,
  reopened: false,
  waitingFor: null,
  basis: 'none',
  changedBookingIds: [],
  addedBookingIds: [],
  removedBookingIds: [],
  message: null,
  reviewerMessage: null,
  snapshotGapBookingIds: [],
  snapshotGapOnly: false,
  payChangedBookingIds: [],
}

/**
 * Rulebook 1.99.0 §8 (owner decisions 1 Dec, A and B): fold the sheet's current server pay-change marker
 * (`timesheetPayChangeMarker`) into a change answer — the one list-level signal of a rate or working-hours change on a
 * signed, not-exported sheet. A sheet with no current marker returns `change` as given. Otherwise the sheet reads
 * changed and reopened, waiting for the person (signed, not counter-signed) or the line manager (signed off), with the
 * pay messages; `payChangeMarked` and `payChangeMarkerDayKeys` say why. A change already reopened keeps its own answer
 * (the person wins when the two disagree, the least advanced). A list's answer (`timesheetChangesWithLateExtras`, or
 * none) gets the late-extras fields with `bookingsChanged` true, so the labour is rebuilt at the next sign-off.
 * Used by `signedTimesheetBookingChanges` itself and by the list paths that have no bookings loaded
 * (`userTimesheetQueue`; web `periodBookingChanges`). Old sheets have no marker: unchanged.
 */
export function signedTimesheetChangesWithPayMarker<T extends { reopened?: boolean | null; waitingFor?: SignedTimesheetWaitingFor | null }>(
  change: T | null | undefined,
  sheet: Record<string, unknown> | null | undefined,
  options: { selfSigned?: boolean | null } = {}
): T | (SignedTimesheetBookingChanges & T) | null {
  const marker = timesheetPayChangeMarker(sheet, { selfSigned: options.selfSigned })
  if (!marker) return change ?? null
  const base = (change ?? {}) as Record<string, unknown>
  // A list's answer (`timesheetChangesWithLateExtras`, or none at all): the late-extras fields, bookings to rebuild.
  const late =
    change == null || 'lateExtrasWaiting' in base
      ? { lateExtrasWaiting: base.lateExtrasWaiting === true, bookingsChanged: true, signedEntriesChanged: base.signedEntriesChanged === true }
      : {}
  const marked = { payChangeMarked: true, payChangeMarkerDayKeys: marker.dayKeys }
  if (change?.reopened === true && !(change.waitingFor === 'lineManager' && marker.waitingFor === 'person')) {
    return { ...NO_CHANGE, ...change, ...late, ...marked } as SignedTimesheetBookingChanges & T
  }
  const person = marker.waitingFor === 'person'
  return {
    ...NO_CHANGE,
    ...change,
    ...late,
    ...marked,
    changed: true,
    exported: false,
    reopened: true,
    waitingFor: marker.waitingFor,
    message: person ? SIGNED_TIMESHEET_PAY_CHANGED_MESSAGE : null,
    reviewerMessage: person ? SIGNED_TIMESHEET_PAY_CHANGED_REVIEWER_MESSAGE : SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE,
  } as SignedTimesheetBookingChanges & T
}

/**
 * Rulebook 1.47.0 §8: what each side may do with a sheet given its booking changes. A reopened sheet is never
 * exported or invoiced on its stale snapshot; while the person must sign again the line manager cannot counter-sign;
 * once they have, the line manager counter-signs again (and the snapshot is rebuilt from the live bookings,
 * `rebuildSnapshot`).
 */
export function signedTimesheetActions(change: Pick<SignedTimesheetBookingChanges, 'reopened' | 'waitingFor'> | null | undefined): {
  personMaySignAgain: boolean
  lineManagerMayCounterSign: boolean
  mayExport: boolean
  mayGenerateInvoice: boolean
  rebuildSnapshot: boolean
} {
  if (!change || change.reopened !== true) {
    return { personMaySignAgain: false, lineManagerMayCounterSign: true, mayExport: true, mayGenerateInvoice: true, rebuildSnapshot: false }
  }
  const person = change.waitingFor === 'person'
  return {
    personMaySignAgain: person,
    lineManagerMayCounterSign: !person,
    mayExport: false,
    mayGenerateInvoice: false,
    rebuildSnapshot: true,
  }
}

/**
 * Rulebook 1.54.0 (review of #337, item 3): whether ONE booking write makes the person's reference — the current
 * `operativeSignedBookings` record, else the signed snapshot's lines — differ for that booking, decided by the very
 * same comparison `signedTimesheetBookingChanges` makes (`diffSides`), restricted to that booking. The server uses it
 * for the "Your signed timesheet has changed" notice, so a notice is sent exactly when the app would show the person
 * the triangle for that booking: a sheet signed before 1.46.0 reopens only on a delete, cancel or addition, one signed
 * before 1.47.0 never on a job or place change alone. `after` is the booking as written (null when deleted);
 * `afterOnSheet` whether it is now one of the sheet's lines (the person's, in the pay run, on a self-employed day,
 * occupying its day); `nowMs` the write's server time. Exported and unsigned sheets: `reopens: false`.
 */
export function signedTimesheetBookingWriteReopens(input: {
  sheet: SignedTimesheetSheet | null | undefined
  booking: { collection: string; bookingId: string }
  after: SignedTimesheetBookingDocument | null | undefined
  afterOnSheet: boolean
  personIds?: ReadonlyArray<string | null | undefined> | null
  nowMs: number
  /**
   * 1.55.0 §8: also judge an exported sheet (a change there makes a revision due; the sheet itself stays frozen).
   * Missing = exported sheets never reopen, as before 1.55.0.
   */
  includeExported?: boolean | null
}): { reopens: boolean; kind: 'changed' | 'removed' | 'added' | null; reference: 'record' | 'snapshot' | 'none' } {
  const none = { reopens: false, kind: null, reference: 'none' as const }
  const sheet = input.sheet
  if (!sheet) return none
  const exported = resolveTimesheetExportedAtMs(sheet as Record<string, unknown>) != null || realMs(sheet.exportedAtMs) != null
  if (exported && input.includeExported !== true) return none
  const operativeSignedMs = realMs(sheet.operativeSignedAt) ?? realMs(sheet.operativeSignedAtMs)
  const override = sheet.weeklyReportOverride && typeof sheet.weeklyReportOverride === 'object' ? sheet.weeklyReportOverride : null
  if (operativeSignedMs == null && !override) return none
  const bookingKey = keyOf(text(input.booking.collection) || 'bookings', text(input.booking.bookingId))

  const recordAtMs = realMs(sheet.operativeSignedBookingsAt)
  const recordSignedAtMs = realMs(sheet.operativeSignedBookingsSignedAt)
  const recordCurrent =
    operativeSignedMs != null &&
    (recordSignedAtMs != null
      ? Math.abs(operativeSignedMs - recordSignedAtMs) <= RECORD_SIGNED_AT_MATCH_MS
      : recordAtMs != null && operativeSignedMs <= recordAtMs + RECORD_SIGNATURE_TOLERANCE_MS)
  const record = recordCurrent ? recordSide(sheet.operativeSignedBookings) : null
  let reference: Side | null = null
  let addedAfter: number | null = null
  let used: 'record' | 'snapshot' | 'none' = 'none'
  if (record) {
    reference = record
    used = 'record'
    const referenceMs = recordAtMs ?? operativeSignedMs
    addedAfter = referenceMs == null ? null : referenceMs - SIGNED_TIMESHEET_ADDITION_WINDOW_MS
  } else if (override) {
    const lines = Array.isArray(override.lines) ? override.lines : []
    const grouped = groupLines(lines)
    // Signed lines that name no booking cannot be compared (as `signedTimesheetBookingChanges`).
    if (grouped.byKey.size === 0 && grouped.keyless > 0) return none
    reference = grouped.byKey
    used = 'snapshot'
    const snapshotAtMs = realMs(override.approvedAt) ?? realMs(sheet.managerSignedAt) ?? realMs(sheet.approvedAt) ?? operativeSignedMs
    addedAfter = snapshotAtMs == null ? null : snapshotAtMs - SIGNED_TIMESHEET_ADDITION_WINDOW_MS
  }
  if (!reference) return none
  const signed: Side = new Map()
  const held = reference.get(bookingKey)
  if (held) signed.set(bookingKey, held)
  const live: Side = new Map()
  if (input.after && input.afterOnSheet) {
    live.set(bookingKey, {
      bookingId: text(input.booking.bookingId),
      fingerprint: documentFingerprint(input.after),
      personId: '',
      place: '',
      writtenMs: input.nowMs,
    })
  }
  const byKey = new Map<string, SignedTimesheetBookingDocument>()
  if (input.after) byKey.set(bookingKey, input.after)
  const personIds = Array.isArray(input.personIds)
    ? new Set(input.personIds.map((id) => normalizeDocumentId(text(id))).filter(Boolean))
    : null
  // 1.74.0 §8: a reviewer edit from this sheet's review (recorded in the same batch) is never a notice for the person.
  const reviewerEdits = currentReviewerEdits(sheet.reviewerBookingEdits, operativeSignedMs)
  const found = diffSides(signed, live, { byKey, tombstoned: new Set(), personIds }, addedAfter, reviewerEdits)
  const kind = found.changed.length > 0 ? 'changed' : found.removed.length > 0 ? 'removed' : found.added.length > 0 ? 'added' : null
  return { reopens: kind != null, kind, reference: used }
}
