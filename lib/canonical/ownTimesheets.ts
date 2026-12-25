/**
 * Which of a person's stored timesheets is listed for a pay run (§8, P781). Somebody whose login was replaced can have
 * two sheets for one pay run, one under each login. Moved from the website as it was.
 */
import { normalizeDocumentId } from './scheduleSources'

/** One stored sheet: the id it is filed under (`userId`, else the id its document id names) and its stored first day. */
export type OwnTimesheetRow = {
  userId: string
  /** The stored `weekStart`: an instant, or its epoch milliseconds. */
  weekStart: Date | number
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
 * (`currentUserId`), else the last one read of their other ids. `startDayKey` and `endDayKey` are the pay run of the
 * sheet (`resolveTimesheetPeriod`). Give the latest version of each sheet. A list only: it says nothing about pay.
 */
export function ownTimesheetPerPeriod<T extends OwnTimesheetRow & { startDayKey: string; endDayKey: string }>(
  sheets: ReadonlyArray<T> | null | undefined,
  currentUserId: string
): T[] {
  const listed = new Map<string, T>()
  for (const sheet of newestFirstOwnIdLast(sheets ?? [], currentUserId)) listed.set(`${sheet.startDayKey}|${sheet.endDayKey}`, sheet)
  return [...listed.values()]
}
