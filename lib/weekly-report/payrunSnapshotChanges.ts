/**
 * Payrun Snapshot (rulebook §7, 1.47.0 / 1.55.0): each stored sheet's booking changes, worked out without letting one
 * sheet stop the whole Snapshot. No rule lives here: the change is `periodBookingChanges` (the rule User Timesheets uses),
 * the owner is `timesheetOwnerResolver` (every id the person goes by, `personIdSet` — as iOS `RulebookPeople.ownerIds`),
 * and a sheet with no stored end (`weekEndKey` / `weekEnd` missing) is read over its payment run from
 * `computeInvoicingPeriod` — exactly as User Timesheets fills it (`timesheetQueue`) and iOS `periodMatchingStoredStart`.
 *
 * Owner 7 Dec (crash on Snapshot): a sheet with no stored end was read as the run "start → Invalid Date", which threw
 * `RangeError: Invalid time value` inside the render and replaced the whole Weekly report with the error screen. A sheet
 * whose pay run still cannot be read, or whose change throws, now keeps its stored state and its person's row says so.
 */
import { dateFromDayKeyInZone } from '@/lib/orgTime/zoneTime'
import { computeInvoicingPeriod } from '@/lib/warnings/warningLookahead'
import { timesheetMemberIds, timesheetOwnerResolver } from '@/lib/timesheets/timesheetQueue'
import { normalizeDocumentId } from '@/lib/canonical'
import type { OrgInvoicingSettings } from '@/lib/settings/organizationSettings'
import type { User } from '@/types'

/** Shown under a person's name when one of their sheets' booking changes could not be read. */
export const PAYRUN_SNAPSHOT_SHEET_UNREAD_NOTE =
  'One timesheet could not be checked for booking changes, so its stored sign-off is shown.'
/** Shown in place of the table when the rows themselves could not be worked out. */
export const PAYRUN_SNAPSHOT_ROWS_FAILED_MESSAGE =
  'The snapshot could not be worked out for this period. Nothing has been changed. Try another period, or reload the page.'

const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function validDate(value: Date): boolean {
  return value instanceof Date && !Number.isNaN(value.getTime())
}

/**
 * The pay run a stored sheet covers: its stored start and end, or (no stored end) the payment run starting on its start
 * day. Null when neither can be read — never an Invalid Date.
 */
export function payrunSnapshotSheetRun(
  sheet: { startDayKey: string; endDayKey?: string | null },
  invoicing: OrgInvoicingSettings | null | undefined,
  timeZone: string
): { start: Date; end: Date } | null {
  const startKey = String(sheet.startDayKey ?? '').trim()
  if (!DAY_KEY_PATTERN.test(startKey)) return null
  const start = dateFromDayKeyInZone(startKey, timeZone)
  if (!validDate(start)) return null
  const endKey = String(sheet.endDayKey ?? '').trim()
  let end: Date | null = null
  if (DAY_KEY_PATTERN.test(endKey)) end = dateFromDayKeyInZone(endKey, timeZone)
  else if (invoicing) end = computeInvoicingPeriod(start, invoicing, timeZone).end
  if (!end || !validDate(end) || end.getTime() < start.getTime()) return null
  return { start, end }
}

/**
 * Builds the Snapshot's `bookingsChange` reader. `read` is the rule (`periodBookingChanges` with the Snapshot's
 * catalogue). Every sheet that could not be read is remembered (`unreadOwnerIds`) instead of thrown, so the caller can
 * mark that person's row.
 */
export function payrunSnapshotChangeReader<S extends { userId: string; startDayKey: string; endDayKey?: string | null; draft?: D }, D, R>(input: {
  users: ReadonlyArray<User>
  invoicing: OrgInvoicingSettings | null | undefined
  timeZone: string
  read: (person: User, draft: D, run: { start: Date; end: Date }) => R | null
  onError?: (error: unknown) => void
}): { change: (sheet: S) => R | null; unreadOwnerIds: Set<string> } {
  const ownerOf = timesheetOwnerResolver(input.users, input.users)
  const unreadOwnerIds = new Set<string>()
  const markUnread = (sheet: S, person: User | null) => {
    unreadOwnerIds.add(normalizeDocumentId(sheet.userId))
    if (person) unreadOwnerIds.add(normalizeDocumentId(person.id))
  }
  const change = (sheet: S): R | null => {
    const person = ownerOf(sheet.userId)
    if (!person || !sheet.draft) return null
    const run = payrunSnapshotSheetRun(sheet, input.invoicing, input.timeZone)
    if (!run) {
      markUnread(sheet, person)
      return null
    }
    try {
      return input.read(person, sheet.draft, run)
    } catch (error) {
      markUnread(sheet, person)
      input.onError?.(error)
      return null
    }
  }
  return { change, unreadOwnerIds }
}

/** Whether a Snapshot row (`personId`) is the person of a sheet that could not be read (any id they go by). */
export function payrunSnapshotRowHasUnreadSheet(personId: string, users: ReadonlyArray<User>, unreadOwnerIds: ReadonlySet<string>): boolean {
  if (unreadOwnerIds.size === 0) return false
  const key = normalizeDocumentId(personId)
  if (unreadOwnerIds.has(key)) return true
  const user = users.find((row) => normalizeDocumentId(row.id) === key)
  if (!user) return false
  return timesheetMemberIds(user, users).some((id) => unreadOwnerIds.has(normalizeDocumentId(id)))
}
