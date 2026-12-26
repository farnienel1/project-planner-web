/**
 * Which of a person's stored timesheets is listed for a pay run (§8, P781). Somebody whose login was replaced can have
 * two sheets for one pay run, one under each login. Moved from the website as it was.
 */
import { normalizeDocumentId } from './scheduleSources'
import { isTimesheetExported, isTimesheetManagerSigned, isTimesheetOperativeSigned, parseTimesheetStatusFields } from './timesheetPeriod'
import { timesheetSheetIsRevision } from './timesheetSnapshot'

/** One stored sheet: the id it is filed under (`userId`, else the id its document id names) and its stored first day. */
export type OwnTimesheetRow = {
  userId: string
  /** The stored `weekStart`: an instant, or its epoch milliseconds. */
  weekStart: Date | number
  /** The sheet as read or as stored, for its signatures and entries. Without it the sheet counts as neither signed nor empty. */
  sheet?: object | null
}

/** What people write on a sheet: entries, a line manager's decisions and changes, the note (also a query), signatures, the export. */
const WRITTEN_FIELDS = [
  'priceWorkEntries', 'expenseEntries', 'lateExtras', 'lateExtrasUnread',
  'payrollLineReviews', 'extraEntryReviews', 'reviewerBookingEdits', 'managerNote',
  'operativeSignedAt', 'managerSignedAt', 'approvedAt', 'exportedAt',
]

function blank(value: unknown): boolean {
  if (typeof value === 'string') return value.trim() === ''
  return value == null || (Array.isArray(value) && value.length === 0) || (Object.getPrototypeOf(value) === Object.prototype && Object.keys(value).length === 0)
}

/** Signed by the person or their line manager, or exported. */
function timesheetIsSigned(sheet: object | null | undefined): boolean {
  const status = parseTimesheetStatusFields(sheet as Record<string, unknown> | null | undefined)
  return isTimesheetOperativeSigned(status) || isTimesheetManagerSigned(status) || isTimesheetExported(status)
}

/**
 * Nobody wrote anything on it: no entry, decision, change, note, signature or export. Never a revision: one with days only
 * waits for a signature.
 */
export function timesheetIsEmpty(sheet: object | null | undefined): boolean {
  const fields = sheet as Record<string, unknown> | null | undefined
  return fields != null && !timesheetSheetIsRevision(fields) && WRITTEN_FIELDS.every((field) => blank(fields[field]))
}

/**
 * Newest pay run first; within one pay run (same `weekStart`) the sheet filed under the person's own id comes last, so
 * a screen that keys one sheet per pay run and lets the later row win keeps the own-id sheet and shows an alias's sheet
 * only for a pay run that has none under the own id. Review of #386: the order across pay runs stays newest first.
 */
export function newestFirstOwnIdLast<T extends OwnTimesheetRow>(rows: ReadonlyArray<T>, ownId: string): T[] {
  const own = normalizeDocumentId(ownId)
  const isOwn = (row: T) => Number(normalizeDocumentId(row.userId) === own)
  return [...rows].sort((a, b) => Number(b.weekStart) - Number(a.weekStart) || isOwn(a) - isOwn(b))
}

/**
 * The one sheet to list for each pay run, newest pay run first: the sheet under the person's present login
 * (`currentUserId`), else the last one read of their other ids. Owner 26 Dec, point 22: when that one is empty and another
 * of the pay run is signed, the signed one. `startDayKey` and `endDayKey` are the pay run of the sheet
 * (`resolveTimesheetPeriod`). Give the latest version of each sheet. A list only: it says nothing about pay.
 */
export function ownTimesheetPerPeriod<T extends OwnTimesheetRow & { startDayKey: string; endDayKey: string }>(
  sheets: ReadonlyArray<T> | null | undefined,
  currentUserId: string
): T[] {
  const listed = new Map<string, T>()
  for (const sheet of newestFirstOwnIdLast(sheets ?? [], currentUserId)) {
    const payRun = `${sheet.startDayKey}|${sheet.endDayKey}`
    const before = listed.get(payRun)
    if (!before || !timesheetIsSigned(before.sheet) || !timesheetIsEmpty(sheet.sheet)) listed.set(payRun, sheet)
  }
  return [...listed.values()]
}
