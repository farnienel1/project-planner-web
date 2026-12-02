/**
 * Rulebook 1.100.0 §8 (owner bug 1 Dec: "An adjustment to bookings doesn't show for the user but adjustments to price
 * work and expenses do"): what the line manager (or an admin) changed on the person's bookings from this timesheet's
 * review — the `reviewerBookingEdits` booking records (1.74.0) of the person's current signature, read back as
 * before → after rows for the person's own timesheet. Display only: nothing is written, priced or decided here, and no
 * bucket, signature or figure depends on it.
 *
 * - A record of an earlier signature is never shown: the person signed the booking as it then was.
 * - "Before" is the record's own `before` (1.90.0: stored on every reviewer record — for a ⚙ / trim the edit fields
 *   that were stored, an absent one read as absent; for a ✕ the whole stored booking). A record with no `before`
 *   (written before 1.90.0, or by an app that did not pass it) shows the booking as left, never guessed old values.
 * - "After" is the booking as the reviewer left it (the record's fingerprint and place), so a later change by someone
 *   else (which reopens the sheet, 1.47.0) is never shown as the line manager's.
 * - Records settled by Cancel changes (`restoredAs`, `restoredFrom`), price work / expense decision records
 *   (`kind: 'extraReview'` — those show as reviews already) and draft-revision records are left out.
 */

import { bookingClock } from './bookings'
import { normalizeDocumentId } from './scheduleSources'
import {
  signedTimesheetBookingPlace,
  timesheetReviewerBookingFingerprint,
  type SignedTimesheetBookingDocument,
} from './timesheetBookingChanges'
import {
  changedPartsOf,
  timesheetChangeDayLabel,
  longDayLabel,
  parseTimesheetBookingFingerprint,
  sideFrom,
  sideText,
  PART_WORDS,
  TIMESHEET_CHANGE_DETAILS_COLLAPSED_ROWS,
  type SignedTimesheetChangeDetails,
  type TimesheetChangeJob,
  type TimesheetChangePart,
  type TimesheetChangeRow,
  type TimesheetChangeSide,
} from './timesheetClarity'
import { timesheetReviewBookingDocument } from './timesheetReviewBookingWrites'
import { timesheetReviewerSession } from './timesheetReviewerUndo'
import { timesheetTimestampMs, TIMESHEET_SIGNED_AFTER_MS } from './timesheetPeriod'
import { documentInstantMs } from './peopleDocuments'
import { dayKeyInZone } from '../orgTime/zoneTime'

/** The card heading on the person's timesheet. */
export const TIMESHEET_REVIEWER_CHANGES_HEADING = 'Changed by your line manager'
/** Review of #482: a removed booking whose record holds nothing to describe it. */
export const TIMESHEET_REVIEWER_CHANGES_REMOVED_UNKNOWN = 'A booking was removed (details not recorded)'
/** Who made the change when the roster does not name them. */
export const TIMESHEET_REVIEWER_CHANGES_DEFAULT_NAME = 'your line manager'

export type TimesheetReviewerChangeRow = TimesheetChangeRow & {
  /** "Pat Lee", or `TIMESHEET_REVIEWER_CHANGES_DEFAULT_NAME`. */
  byName: string
  /** False when the record holds no before-values (only the booking as left is shown). */
  beforeKnown: boolean
}

export type TimesheetReviewerChanges = Omit<SignedTimesheetChangeDetails, 'rows'> & { rows: TimesheetReviewerChangeRow[] }

type RosterRow = {
  id?: unknown
  displayName?: unknown
  name?: unknown
  firstName?: unknown
  surname?: unknown
  lastName?: unknown
} | null | undefined

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim()
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

/** As `timesheetReviewerSessionRecords` reads a record's signature instant (a number, or a stored timestamp). */
function recordMs(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const ms = timesheetTimestampMs(value)
  return ms != null && ms > TIMESHEET_SIGNED_AFTER_MS ? ms : 0
}

function rateOf(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN
  return Number.isFinite(n) ? n : null
}

/** The bookings the person signed under THIS signature (`operativeSignedBookings`), by booking id without case. */
function signedRows(sheet: Record<string, unknown>, signedMs: number): Map<string, { fingerprint: string; place: string }> {
  const out = new Map<string, { fingerprint: string; place: string }>()
  if (Math.abs(recordMs(sheet.operativeSignedBookingsSignedAt) - signedMs) > 1000) return out
  for (const raw of Array.isArray(sheet.operativeSignedBookings) ? sheet.operativeSignedBookings : []) {
    const row = record(raw)
    const id = normalizeDocumentId(text(row.bookingId))
    if (id && parseTimesheetBookingFingerprint(row.fingerprint) && !out.has(id)) out.set(id, { fingerprint: text(row.fingerprint), place: text(row.place) })
  }
  return out
}

/** The day of a booking on the signed copy's lines (`weeklyReportOverride.lines`), '' when not there. */
function snapshotDay(sheet: Record<string, unknown>, bookingId: string, timeZone: string): string {
  const id = normalizeDocumentId(bookingId)
  for (const raw of Array.isArray(record(sheet.weeklyReportOverride).lines) ? (record(sheet.weeklyReportOverride).lines as unknown[]) : []) {
    const line = record(raw)
    if (normalizeDocumentId(text(line.bookingId)) !== id) continue
    if (typeof line.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(line.date.trim())) return line.date.trim()
    const ms = documentInstantMs(line.date as never)
    if (ms != null) return dayKeyInZone(new Date(ms), timeZone)
  }
  return ''
}

function nameOf(id: string, roster: ReadonlyArray<RosterRow> | null | undefined): string {
  const key = normalizeDocumentId(id)
  if (!key) return ''
  for (const row of roster ?? []) {
    if (!row || normalizeDocumentId(text(row.id)) !== key) continue
    const full = [text(row.firstName), text(row.surname) || text(row.lastName)].filter(Boolean).join(' ')
    return text(row.displayName) || text(row.name) || full
  }
  return ''
}

/** The booking a ⚙ / trim record's `before` describes: the edit fields as stored, laid on the booking's own day. */
function editBeforeDoc(before: Record<string, unknown>, after: TimesheetChangeSide, bookingId: string, collection: string, timeZone: string): SignedTimesheetBookingDocument {
  return {
    bookingId,
    collection,
    dayKey: after.dayKey,
    timeSlot: text(before.timeSlot),
    workStartTime: bookingClock(before.workStartTime, timeZone) ?? '',
    workEndTime: bookingClock(before.workEndTime, timeZone) ?? '',
    isBreakRemoved: before.isBreakRemoved === true,
    otMultiplierOverride: rateOf(before.otMultiplierOverride),
  } as SignedTimesheetBookingDocument
}

/**
 * Rulebook 1.100.0 §8: the rows of the "Changed by your line manager" card on the person's timesheet (web and iOS),
 * in the shape of `signedTimesheetChangeDetails` so both apps draw it with the same card. `liveBookings` only fills a
 * booking's after-side when its record holds no fingerprint; `roster` names the reviewer (`editedBy`).
 */
export function timesheetReviewerChangesForPerson(input: {
  sheet: Record<string, unknown> | null | undefined
  liveBookings?: ReadonlyArray<SignedTimesheetBookingDocument | null | undefined> | null
  jobs?: ReadonlyArray<TimesheetChangeJob | null | undefined> | null
  roster?: ReadonlyArray<RosterRow> | null
  timeZone: string
}): TimesheetReviewerChanges {
  const sheet = record(input.sheet)
  const jobs = new Map<string, TimesheetChangeJob>()
  for (const job of input.jobs ?? []) if (job && text(job.id)) jobs.set(normalizeDocumentId(job.id), job)
  const docs = new Map<string, SignedTimesheetBookingDocument>()
  for (const doc of input.liveBookings ?? []) if (doc && text(doc.bookingId)) docs.set(normalizeDocumentId(doc.bookingId), doc)
  const signedMs = timesheetReviewerSession(sheet).forSignedAtMs
  const signed = signedMs > 0 ? signedRows(sheet, signedMs) : new Map<string, { fingerprint: string; place: string }>()
  const rows: TimesheetReviewerChangeRow[] = []
  if (signedMs > 0) {
    for (const raw of Object.values(record(sheet.reviewerBookingEdits))) {
      const value = record(raw)
      if (value.kind === 'extraReview' || value.forRevisionDraft === true) continue
      if (text(value.restoredAs) || text(value.restoredFrom)) continue
      if (Math.abs(recordMs(value.forSignedAtMs) - signedMs) > 1000) continue
      const bookingId = text(value.bookingId)
      if (!bookingId) continue
      const collection = text(value.collection) || 'bookings'
      const deleted = value.deleted === true
      const beforeRaw = value.before && typeof value.before === 'object' ? (value.before as Record<string, unknown>) : null
      const byName = nameOf(text(value.editedBy), input.roster) || TIMESHEET_REVIEWER_CHANGES_DEFAULT_NAME

      // After: the booking as the reviewer left it.
      let after: TimesheetChangeSide | null = null
      if (!deleted) {
        if (parseTimesheetBookingFingerprint(value.fingerprint)) after = sideFrom({ fingerprint: text(value.fingerprint), place: text(value.place) }, jobs)
        else {
          const doc = docs.get(normalizeDocumentId(bookingId))
          if (doc) after = sideFrom({ fingerprint: timesheetReviewerBookingFingerprint(doc), place: signedTimesheetBookingPlace(doc), customName: text(doc.customLocationName) }, jobs)
        }
      }
      // Before: what the person signed (review of #482: a later Make-changes session's record holds only that session's
      // start), else the record's own before-values; never guessed.
      let before: TimesheetChangeSide | null = null
      const signedRow = signed.get(normalizeDocumentId(bookingId))
      if (signedRow) before = sideFrom({ fingerprint: signedRow.fingerprint, place: signedRow.place || text(value.place) }, jobs)
      else if (beforeRaw) {
        if (deleted) {
          const doc = timesheetReviewBookingDocument({ collection, id: bookingId, data: beforeRaw, timeZone: input.timeZone })
          if (doc) before = sideFrom({ fingerprint: timesheetReviewerBookingFingerprint(doc), place: signedTimesheetBookingPlace(doc), customName: text(beforeRaw.customLocationName) }, jobs)
        } else if (after) {
          const doc = editBeforeDoc(beforeRaw, after, bookingId, collection, input.timeZone)
          before = sideFrom({ fingerprint: timesheetReviewerBookingFingerprint(doc), place: text(value.place) }, jobs)
        }
      }
      if (!deleted && !after) continue
      const side = after ?? before
      const dayKey = side?.dayKey || (deleted ? snapshotDay(sheet, bookingId, input.timeZone) : '')
      const unknownRemoval = deleted && !before
      const title = unknownRemoval ? TIMESHEET_REVIEWER_CHANGES_REMOVED_UNKNOWN : after?.placeLabel || before?.placeLabel || 'A booking'
      let changedParts: TimesheetChangePart[] = []
      let beforeText: string | null = null
      let afterText: string | null = null
      if (deleted) beforeText = before ? sideText(before, null) || null : null
      else if (before && after) {
        changedParts = changedPartsOf(before, after)
        if (changedParts.length === 0) continue // nothing changed from what the person signed (or no visible change)
        const shown = Array.from(new Set<TimesheetChangePart>(['times', ...changedParts]))
        beforeText = sideText(before, shown) || null
        afterText = sideText(after, shown) || null
      } else afterText = after ? sideText(after, null) || null : null
      const where = [longDayLabel(dayKey), title].filter(Boolean).join(', ')
      const accessibilityLabel = unknownRemoval
        ? `${[longDayLabel(dayKey), `A booking was removed by ${byName} (details not recorded)`].filter(Boolean).join(': ')}`
        : deleted
        ? `${where}: removed by ${byName}${beforeText ? `, was ${beforeText}` : ''}`
        : `${where}: ${changedParts.length ? `${changedParts.map((part) => PART_WORDS[part]).join(' and ')} changed` : 'booking changed'} by ${byName}${
            beforeText && afterText ? ` from ${beforeText} to ${afterText}` : afterText ? `, now ${afterText}` : ''
          }`
      rows.push({
        key: `reviewer:${collection}:${normalizeDocumentId(bookingId)}`,
        type: 'booking',
        kind: deleted ? 'removed' : 'changed',
        chipLabel: deleted ? 'Removed' : 'Changed',
        tone: deleted ? 'red' : 'amber',
        dayKey,
        dayLabel: timesheetChangeDayLabel(dayKey),
        title,
        beforeText,
        afterText,
        changedParts,
        bookingId,
        before,
        after,
        accessibilityLabel,
        byName,
        beforeKnown: before != null,
      })
    }
  }
  rows.sort((a, b) => (a.dayKey < b.dayKey ? -1 : a.dayKey > b.dayKey ? 1 : a.key.localeCompare(b.key)))
  const names = Array.from(new Set(rows.map((row) => row.byName)))
  const count = rows.length
  // 1.102.0 (owner 2 Dec, item 7): say "removed" when every row is a removal, "changed or removed" when some are.
  const removedCount = rows.filter((row) => row.kind === 'removed').length
  const verb = removedCount === 0 ? 'changed' : removedCount === count ? 'removed' : 'changed or removed'
  return {
    rows,
    bookingRows: count,
    entryRows: 0,
    payRows: 0,
    firstDayLabel: rows.find((row) => row.dayLabel)?.dayLabel ?? '',
    heading: TIMESHEET_REVIEWER_CHANGES_HEADING,
    summary: count ? `${count} ${count === 1 ? 'booking' : 'bookings'} ${verb} by ${names.length === 1 ? names[0] : TIMESHEET_REVIEWER_CHANGES_DEFAULT_NAME}` : '',
    collapsedCount: Math.min(count, TIMESHEET_CHANGE_DETAILS_COLLAPSED_ROWS),
    showAllLabel: count > TIMESHEET_CHANGE_DETAILS_COLLAPSED_ROWS ? `Show all (${count})` : null,
  }
}
