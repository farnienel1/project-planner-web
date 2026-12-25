/**
 * Rulebook 1.183.0 §8 (fault 94, owner 24 Dec): which of a person's manager site bookings are on their timesheet as THEY
 * see and sign it, for somebody at operative level. They are days booked while the person was a manager; the person
 * could not read them before 1.183.0. A reviewer's lines do not go through here and are as before.
 *
 *  - A sheet that stands as signed holds the bookings it was signed with and no others, so one signed before this
 *    version keeps its days and its amount.
 *  - A sheet they still have to sign, or that is back with them to sign again (`change.waitingFor` 'person'), holds the
 *    bookings under their account, so they see them before they sign.
 *  - Never a booking that another signed or exported sheet of theirs holds: it is paid there.
 *  - Never one under an id they had before, unless this sheet was signed with it. They may not read the timesheets filed
 *    under that id, so nothing can tell them whether the day was paid there.
 *
 * A change since the signature is still read from every booking (`signedTimesheetBookingChanges`), not from this list.
 */
import { normalizeDocumentId } from './scheduleSources'
import { signedTimesheetLineBookingKey, type SignedTimesheetLine } from './timesheetBookingChanges'
import { parseTimesheetStatusFields } from './timesheetPeriod'

/** The fields of a timesheet this rule reads, as stored or as an app holds them (the times also as `…Ms`). */
export type OwnTimesheetSheet = {
  operativeSignedAt?: unknown
  operativeSignedAtMs?: unknown
  managerSignedAt?: unknown
  managerSignedAtMs?: unknown
  approvedAt?: unknown
  exportedAt?: unknown
  exportedAtMs?: unknown
  /** What the person signed for (`signedTimesheetBookingRecord`). */
  operativeSignedBookings?: unknown
  reviewerBookingEdits?: unknown
  /** The signed copy. */
  weeklyReportOverride?: unknown
}

export type OwnTimesheetManagerBookingsInput<T> = {
  /** The person's account id. */
  personId: string
  /** The timesheet they have open; null when none is stored. */
  sheet: OwnTimesheetSheet | null | undefined
  /** The sheet's `signedTimesheetChangeForPeriod`, from every booking. */
  change: { waitingFor?: unknown } | null | undefined
  /**
   * Their other stored timesheets, whatever pay run: not the open one, nor another version of it. Null when they could
   * not be read: then only the bookings the open sheet was signed with are on it.
   */
  otherSheets: ReadonlyArray<OwnTimesheetSheet | null | undefined> | null
  /** Their own manager site bookings. */
  managerSiteBookings: ReadonlyArray<T>
}

const COLLECTION = 'managerSiteBookings'

const rows = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === 'object') : []

/** Signed, signed off or exported. */
function isSigned(sheet: OwnTimesheetSheet | null | undefined): boolean {
  if (!sheet) return false
  const stored = parseTimesheetStatusFields(sheet as Record<string, unknown>)
  return [stored.operativeSignedAtMs, stored.managerSignedAtMs, stored.exportedAtMs, sheet.operativeSignedAtMs, sheet.managerSignedAtMs, sheet.exportedAtMs].some(
    (ms) => typeof ms === 'number' && ms > 0
  )
}

const keyOf = (bookingId: unknown): string => signedTimesheetLineBookingKey({ bookingId, bookingCollection: COLLECTION })

/** The bookings a sheet was signed with: the person's record and the signed copy, and one put back in place of either. */
function heldKeys(sheet: OwnTimesheetSheet | null | undefined, held: Set<string> = new Set()): Set<string> {
  if (!sheet || !isSigned(sheet)) return held
  for (const row of rows(sheet.operativeSignedBookings)) held.add(signedTimesheetLineBookingKey({ bookingId: row.bookingId, bookingCollection: row.collection }))
  const copy = sheet.weeklyReportOverride as { lines?: unknown } | null | undefined
  for (const line of rows(copy?.lines)) held.add(signedTimesheetLineBookingKey(line as SignedTimesheetLine))
  const edits = sheet.reviewerBookingEdits
  for (const edit of edits && typeof edits === 'object' ? rows(Object.values(edits)) : [])
    if (edit.collection === COLLECTION && edit.restoredFrom && held.has(keyOf(edit.restoredFrom))) held.add(keyOf(edit.bookingId))
  held.delete('')
  return held
}

export function ownTimesheetManagerBookings<T extends { id: string; userId?: string | null; restoredFrom?: string | null }>(
  input: OwnTimesheetManagerBookingsInput<T>
): T[] {
  const held = heldKeys(input.sheet)
  const open = input.otherSheets != null && (!isSigned(input.sheet) || input.change?.waitingFor === 'person')
  const elsewhere = new Set<string>()
  for (const sheet of input.otherSheets ?? []) heldKeys(sheet, elsewhere)
  const account = normalizeDocumentId(input.personId)
  const isIn = (keys: Set<string>, row: T) => keys.has(keyOf(row.id)) || Boolean(row.restoredFrom && keys.has(keyOf(row.restoredFrom)))
  return input.managerSiteBookings.filter(
    (row) => isIn(held, row) || (open && Boolean(account) && normalizeDocumentId(row.userId ?? '') === account && !isIn(elsewhere, row))
  )
}
