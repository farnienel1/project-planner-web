/**
 * Payrun Snapshot (rulebook §7, 1.47.0 / 1.55.0): each stored sheet's booking changes, worked out without letting one
 * sheet stop the whole Snapshot. No rule lives here: the change is `periodBookingChanges` (the rule User Timesheets uses),
 * the owner is `timesheetOwnerResolver` (every id the person goes by, `personIdSet` — as iOS `RulebookPeople.ownerIds`),
 * and a sheet's pay run is the rulebook's `resolveTimesheetPeriod` against the live payment run
 * (`timesheetPeriodFromInvoicing` for today) — exactly as iOS `TimesheetPayrollPolicy.periodMatchingStoredStart`: a
 * stored start and end win; a start-only sheet whose start is the live run's start is the live run; any other
 * start-only sheet is that one day. Missing invoicing settings use `DEFAULT_INVOICING` (iOS `.default`).
 *
 * Owner 7 Dec (crash on Snapshot): a sheet with no stored end was read as the run "start → Invalid Date", which threw
 * `RangeError: Invalid time value` inside the render and replaced the whole Weekly report with the error screen. A sheet
 * whose pay run still cannot be read, or whose change throws, now keeps its stored state and its person's row says so.
 */
import { dateFromDayKeyInZone } from '@/lib/orgTime/zoneTime'
import { dayKeyInZone } from '@/lib/orgTime/zoneTime'
import { timesheetMemberIds, timesheetOwnerResolver } from '@/lib/timesheets/timesheetQueue'
import { normalizeDocumentId, resolveTimesheetPeriod, timesheetPeriodFromInvoicing } from '@/lib/canonical'
import { DEFAULT_INVOICING, type OrgInvoicingSettings } from '@/lib/settings/organizationSettings'
import type { User } from '@/types'

/** Shown under a person's name when one of their sheets' booking changes could not be read. */
export const PAYRUN_SNAPSHOT_SHEET_UNREAD_NOTE =
  'One timesheet could not be checked for booking changes, so its stored sign-off is shown.'
/** Shown in place of the table when the rows themselves could not be worked out. */
export const PAYRUN_SNAPSHOT_ROWS_FAILED_MESSAGE =
  'The snapshot could not be worked out for this period. Nothing has been changed. Try another period, or reload the page.'

/** The error sent to Errors when a stored sheet has no readable pay run (fixed text: no personal data). */
export const PAYRUN_SNAPSHOT_NO_RUN_ERROR = 'Payrun Snapshot: a timesheet has no readable pay run'

const DAY_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function validDate(value: Date): boolean {
  return value instanceof Date && !Number.isNaN(value.getTime())
}

/**
 * The pay run a stored sheet covers (`resolveTimesheetPeriod`, as iOS `periodMatchingStoredStart`). `todayKey` is the
 * organisation-zone day the live run is taken from. Null only when the sheet has no readable start (or an end before
 * its start) — never an Invalid Date.
 */
export function payrunSnapshotSheetRun(
  sheet: { startDayKey: string; endDayKey?: string | null },
  invoicing: OrgInvoicingSettings | null | undefined,
  timeZone: string,
  todayKey: string = dayKeyInZone(new Date(), timeZone)
): { start: Date; end: Date } | null {
  const startKey = String(sheet.startDayKey ?? '').trim()
  if (!DAY_KEY_PATTERN.test(startKey)) return null
  const settings = invoicing ?? DEFAULT_INVOICING
  const live = timesheetPeriodFromInvoicing({
    paymentRunMode: settings.paymentRunMode,
    ranges: settings.paymentRunDateRanges,
    recurringRunStartDay: settings.recurringRunStartDay,
    recurringRunEndDay: settings.recurringRunEndDay,
    referenceDayKey: todayKey,
    timeZone,
  })
  const resolved = resolveTimesheetPeriod({ storedStartDayKey: startKey, storedEndDayKey: sheet.endDayKey ?? null, currentPeriod: live })
  if (!DAY_KEY_PATTERN.test(resolved.startDayKey) || !DAY_KEY_PATTERN.test(resolved.endDayKey)) return null
  const start = dateFromDayKeyInZone(resolved.startDayKey, timeZone)
  const end = dateFromDayKeyInZone(resolved.endDayKey, timeZone)
  if (!validDate(start) || !validDate(end) || end.getTime() < start.getTime()) return null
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
  /** Organisation-zone today (the live payment run). Missing: now. */
  todayKey?: string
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
    const run = payrunSnapshotSheetRun(sheet, input.invoicing, input.timeZone, input.todayKey)
    if (!run) {
      markUnread(sheet, person)
      input.onError?.(new RangeError(PAYRUN_SNAPSHOT_NO_RUN_ERROR))
      return null
    }
    try {
      return input.read(person, sheet.draft, run)
    } catch (error) {
      markUnread(sheet, person)
      // As `guardedReportBuild`: a thrown null / undefined is still an error.
      input.onError?.(error ?? new Error('Snapshot booking change failed'))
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
