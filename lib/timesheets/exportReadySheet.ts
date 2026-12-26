/**
 * One stored timesheet, ready to export or left out, from the copy given (fresh from the server). Export asks this twice:
 * when it prepares the sheets, and again on the copy read inside the transaction that marks one exported, so the signed
 * copy, the stamp and the emailed PDF always come from the timesheet as it stands (rulebook §8). Pure: nothing is read or
 * written, so a transaction may run it again. The rules are the rulebook's (`signedTimesheetActions` through
 * `periodBookingChanges`, `timesheetExportSkipReason`, `timesheetSignedSnapshot`).
 */
import { signedTimesheetActions } from '@/lib/canonical'
import { exportSkipReason, type ExportSkipReason } from '@/lib/timesheets/exportSkipReasons'
import { periodBookingChanges, signedTimesheetSheetFromDraft, type BookingChangeCatalogue } from '@/lib/timesheets/timesheetBookingChanges'
import type { TimesheetDraft } from '@/lib/timesheets/timesheetDraft'
import { applyWeeklyReportOverride } from '@/lib/timesheets/weeklyReportOverride'
import type { User } from '@/types'

export type ExportSheetLeftOut =
  | { why: 'exported' | 'notSigned' | 'inputsLoading' }
  /** Its bookings, pay or late extras changed since it was signed: the reason the message after an export gives. */
  | { why: 'changed'; reason: ExportSkipReason }

/**
 * How the message after an export names a sheet that was not marked exported, so none is left out in silence: with the ones
 * already exported (another device was first, or a newer version took its place), with its own reason, or with the people
 * whose bookings were still loading.
 */
export function exportLeftOutAs(
  stamp: { result: 'already-exported' | 'superseded' | 'missing' | 'late-extras-waiting' } | { result: 'left-out'; leftOut: ExportSheetLeftOut }
): 'exported' | 'inputsLoading' | { reason: ExportSkipReason } {
  if (stamp.result === 'missing') return { reason: 'missing' }
  if (stamp.result === 'late-extras-waiting') return { reason: 'lateExtras' }
  if (stamp.result !== 'left-out') return 'exported'
  const { leftOut } = stamp
  if (leftOut.why === 'changed') return { reason: leftOut.reason }
  return leftOut.why === 'notSigned' ? { reason: 'notSigned' } : leftOut.why
}

export type ExportReadySheet = { draft: TimesheetDraft; leftOut?: undefined } | { draft?: undefined; leftOut: ExportSheetLeftOut }

export function exportReadySheet(input: {
  /** The stored sheet, as just read. */
  stored: TimesheetDraft
  member: User
  viewer: User
  period: { start: Date; end: Date }
  /** The bookings, people and pay inputs as they are now: what a change is read from and a missing signed copy is built from. */
  catalogue: BookingChangeCatalogue
  /** The bookings and the pay inputs have loaded. */
  inputsReady: boolean
  /** This person's own pay is known (`periodBookingChanges`). */
  payLoaded: boolean
}): ExportReadySheet {
  const { stored, member, period, catalogue } = input
  if (stored.exportedAt) return { leftOut: { why: 'exported' } }
  if (!stored.operativeSignedAt) return { leftOut: { why: 'notSigned' } }
  // Second review #325: never export when the booking change cannot be read (bookings or pay inputs not loaded:
  // `periodBookingChanges` is then null, which must not count as "unchanged").
  if (!input.inputsReady) return { leftOut: { why: 'inputsLoading' } }
  // Rulebook 1.47.0 §8 (`signedTimesheetActions`): never export a sheet whose bookings changed since it was signed. Its
  // snapshot is stale until the person signs again and the line manager counter-signs again. 1.54.0: nor one whose late
  // extras (added after sign-off) wait for the line manager. 1.102.0 (owner 2 Dec, item 3): Export compares pay itself, so
  // a rate or working-hours change since sign-off is seen even with no server marker yet.
  const change = periodBookingChanges(catalogue, member, stored, period, { payLoaded: input.payLoaded })
  if (!signedTimesheetActions(change).mayExport) {
    return { leftOut: { why: 'changed', reason: exportSkipReason(change, signedTimesheetSheetFromDraft(stored)) } }
  }
  const { users, liveLoaded: _loaded, coversPeriod: _covers, ...inputs } = catalogue
  void [_loaded, _covers]
  return {
    draft: applyWeeklyReportOverride({
      ...inputs,
      users,
      user: member,
      viewer: input.viewer,
      draft: { ...stored, exportedAt: null },
      weekStart: period.start,
      weekEnd: period.end,
    }),
  }
}
