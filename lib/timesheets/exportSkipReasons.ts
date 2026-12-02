import {
  SIGNED_TIMESHEET_CHANGED_COUNTERSIGN_MESSAGE,
  SIGNED_TIMESHEET_EXPORT_SKIPPED_MESSAGE,
  SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE,
  SIGNED_TIMESHEET_PAY_CHANGED_REVIEWER_MESSAGE,
  TIMESHEET_LATE_EXTRAS_EXPORT_SKIPPED_MESSAGE,
  TIMESHEET_SIGNED_ENTRIES_CHANGED_REVIEWER_MESSAGE,
  timesheetChangeIsPayOnly,
  timesheetSheetChangedByReviewer,
  timesheetTimestampMs,
  type SignedTimesheetSheet,
  type TimesheetChanges,
} from '@/lib/canonical'

/**
 * Why Export left a signed sheet out, in plain words (display only). Every reason is the rulebook's own reading of the
 * sheet's change (`signedTimesheetBookingChanges` folded with late extras and the server's pay marker); the sentences
 * are rulebook messages. Nothing here decides whether a sheet may be exported — that stays `signedTimesheetActions`.
 */
export type ExportSkipReason =
  | 'bookingsChanged'
  | 'bookingsCounterSign'
  | 'bookingsSignOffAgain'
  | 'payChanged'
  | 'payCounterSign'
  | 'lateExtras'
  | 'signedEntriesChanged'

const NOT_EXPORTED = 'Not exported —'

/** "Not exported — " then the rulebook sentence, its first letter lower case. */
function notExported(message: string): string {
  return `${NOT_EXPORTED} ${message.charAt(0).toLowerCase()}${message.slice(1)}`
}

export const EXPORT_SKIP_REASON_MESSAGES: Readonly<Record<ExportSkipReason, string>> = Object.freeze({
  bookingsChanged: SIGNED_TIMESHEET_EXPORT_SKIPPED_MESSAGE,
  bookingsCounterSign: notExported(SIGNED_TIMESHEET_CHANGED_COUNTERSIGN_MESSAGE),
  // A snapshot gap (1.57.0) or the reviewer's own booking edits (1.74.0 / 1.76.0): the person did not sign again.
  bookingsSignOffAgain: `${NOT_EXPORTED} bookings changed since it was signed off; it is waiting for the line manager to sign it off again.`,
  payChanged: notExported(SIGNED_TIMESHEET_PAY_CHANGED_REVIEWER_MESSAGE),
  payCounterSign: notExported(SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE),
  lateExtras: TIMESHEET_LATE_EXTRAS_EXPORT_SKIPPED_MESSAGE,
  signedEntriesChanged: notExported(TIMESHEET_SIGNED_ENTRIES_CHANGED_REVIEWER_MESSAGE),
})

/**
 * The reason a sheet Export may not stamp was skipped. `sheet` is the stored sheet the change was read from (its
 * signatures and the reviewer's edits). A change that cannot be read reads as a booking change.
 */
export function exportSkipReason(change: TimesheetChanges | null | undefined, sheet?: SignedTimesheetSheet | null): ExportSkipReason {
  if (!change) return 'bookingsChanged'
  if (change.bookingsChanged === false) {
    // Only price work / expenses wait for the line manager. The rulebook picks the reviewer's prompt
    // (`timesheetChangesWithLateExtras`): signed entries changed (1.76.0), else late extras (1.54.0).
    return change.reviewerMessage === TIMESHEET_SIGNED_ENTRIES_CHANGED_REVIEWER_MESSAGE ? 'signedEntriesChanged' : 'lateExtras'
  }
  const toLineManager = change.waitingFor === 'lineManager'
  if (timesheetChangeIsPayOnly(change)) return toLineManager ? 'payCounterSign' : 'payChanged'
  if (!toLineManager) return 'bookingsChanged'
  // Waiting for the line manager after a booking change: "counter-sign again" only when the person signed the new
  // bookings after the counter-signature; a snapshot gap or the reviewer's own edits read "sign it off again".
  if (change.snapshotGapOnly === true || timesheetSheetChangedByReviewer(sheet)) return 'bookingsSignOffAgain'
  const signedMs = timesheetTimestampMs(sheet?.operativeSignedAt)
  const managerMs = timesheetTimestampMs(sheet?.managerSignedAt)
  return signedMs != null && managerMs != null && signedMs > managerMs ? 'bookingsCounterSign' : 'bookingsSignOffAgain'
}

/** One line per reason, naming the people it covers, in a fixed order. */
export function exportSkipSummaryLines(skipped: ReadonlyArray<{ name: string; reason: ExportSkipReason }>): string[] {
  const order = Object.keys(EXPORT_SKIP_REASON_MESSAGES) as ExportSkipReason[]
  return order
    .map((reason) => {
      const names = skipped.filter((row) => row.reason === reason).map((row) => row.name)
      return names.length > 0 ? `${EXPORT_SKIP_REASON_MESSAGES[reason]} (${names.join(', ')})` : ''
    })
    .filter(Boolean)
}
