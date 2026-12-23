/**
 * Rulebook 1.143.0 §7 (P236): which signed pay runs feed the Weekly report and in what order, moved unchanged from web
 * `lib/weekly-report/loadTimesheetFeed.ts`. The merge itself is `mergeTimesheetFeedWeeks` (1.22.0).
 */

import { signedTimesheetChangeForReports, type TimesheetReportChange } from './timesheetBookingChanges'
import { timesheetRevisionReportState } from './timesheetRevisions'
import type { WeeklyReportFeedWeek } from './weeklyReportData'
import { mergeTimesheetFeedWeeks } from './weeklyReportTimesheetFeed'

/**
 * Whether a fully approved sheet's signed week stays in the weekly report feed (its signed figures, never re-priced).
 * Rulebook 1.47.0 §8: a signed, unexported sheet whose bookings changed since it was signed is not approved until it is
 * signed (and counter-signed) again — the report shows its live bookings, never the stale snapshot. 1.57.0 (J1,
 * `SNAPSHOT_GAP_REPORTS`): a change that is only a snapshot gap keeps the signed figures. 1.54.0: late extras waiting for
 * the line manager never take a signed sheet out (its signed money stands). 1.103.0 (owner 2 Dec, (d)): nor does a pay
 * change alone waiting for the line manager (`signedTimesheetChangeForReports` → `timesheetPayChangeKeepsSignedFigures`).
 * 1.55.0 (J4): a revision due is not approved either; an open revision is not fully approved, so it never reaches here.
 */
export function weeklyReportFeedKeepsSignedWeek(input: {
  /** The sheet's revision number (0 for the original). */
  revision: number
  exported: boolean
  /** The sheet's change state (`signedTimesheetChangeForPeriod`); null when nothing was compared. */
  change: TimesheetReportChange & { reopened: boolean; waitingFor: 'person' | 'lineManager' | null } | null
}): boolean {
  const change = signedTimesheetChangeForReports(input.change)
  if (change?.reopened && change.bookingsChanged !== false) return false
  return (
    timesheetRevisionReportState({
      revision: input.revision,
      exported: input.exported,
      signedOff: true,
      change,
    }).state !== 'due'
  )
}

type FeedUser = { id: string; email?: string | null; passwordSet?: boolean | null; isActive?: boolean | null }

/**
 * One week per person from the approved sheets, in the order that decides whose words a merged week keeps: a signed-up,
 * active account first, then a week with a named trade (anything but "General").
 */
export function weeklyReportFeedWeeks<W extends Pick<WeeklyReportFeedWeek, 'userId' | 'trade' | 'weekStart' | 'weekEnd' | 'override'>>(input: {
  weeks: ReadonlyArray<W>
  users: ReadonlyArray<FeedUser>
  timeZone: string
}): W[] {
  const preferredIds = new Set(
    input.users.filter((user) => user.passwordSet && user.isActive !== false).map((user) => user.id)
  )
  const score = (week: W) => (preferredIds.has(week.userId) ? 0 : 2) + (week.trade && week.trade !== 'General' ? 0 : 1)
  const ordered = [...input.weeks].sort((a, b) => score(a) - score(b))
  return mergeTimesheetFeedWeeks(
    ordered as never[],
    input.users.map((user) => ({ id: user.id, email: user.email ?? undefined })),
    input.timeZone
  ) as W[]
}
