import {
  SIGNED_TIMESHEET_CHANGED_COUNTERSIGN_MESSAGE,
  SIGNED_TIMESHEET_EXPORT_SKIPPED_MESSAGE,
  SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE,
  SIGNED_TIMESHEET_PAY_CHANGED_REVIEWER_MESSAGE,
  TIMESHEET_LATE_EXTRAS_EXPORT_SKIPPED_MESSAGE,
  TIMESHEET_SIGNED_ENTRIES_CHANGED_REVIEWER_MESSAGE,
  timesheetChangeIsPayOnly,
  type TimesheetChanges,
} from '@/lib/canonical'

/**
 * Why Export left a signed sheet out, in plain words (display only). Every reason is the rulebook's own reading of the
 * sheet's change (`signedTimesheetBookingChanges` folded with late extras and the server's pay marker); every sentence
 * is a rulebook message. Nothing here decides whether a sheet may be exported — that stays `signedTimesheetActions`.
 */
export type ExportSkipReason = 'bookingsChanged' | 'bookingsCounterSign' | 'payChanged' | 'payCounterSign' | 'lateExtras' | 'signedEntriesChanged'

const NOT_EXPORTED = 'Not exported —'

export const EXPORT_SKIP_REASON_MESSAGES: Readonly<Record<ExportSkipReason, string>> = Object.freeze({
  bookingsChanged: SIGNED_TIMESHEET_EXPORT_SKIPPED_MESSAGE,
  bookingsCounterSign: `${NOT_EXPORTED} ${SIGNED_TIMESHEET_CHANGED_COUNTERSIGN_MESSAGE}`,
  payChanged: `${NOT_EXPORTED} ${SIGNED_TIMESHEET_PAY_CHANGED_REVIEWER_MESSAGE}`,
  payCounterSign: `${NOT_EXPORTED} ${SIGNED_TIMESHEET_PAY_CHANGED_COUNTERSIGN_MESSAGE}`,
  lateExtras: TIMESHEET_LATE_EXTRAS_EXPORT_SKIPPED_MESSAGE,
  signedEntriesChanged: `${NOT_EXPORTED} ${TIMESHEET_SIGNED_ENTRIES_CHANGED_REVIEWER_MESSAGE}`,
})

/** The reason a sheet Export may not stamp was skipped. A change that cannot be read reads as a booking change. */
export function exportSkipReason(change: TimesheetChanges | null | undefined): ExportSkipReason {
  if (!change) return 'bookingsChanged'
  if (change.bookingsChanged === false) {
    // Only price work / expenses wait for the line manager (1.54.0 late extras, 1.76.0 signed entries changed).
    return change.lateExtrasWaiting ? 'lateExtras' : change.signedEntriesChanged ? 'signedEntriesChanged' : 'lateExtras'
  }
  const toLineManager = change.waitingFor === 'lineManager'
  if (timesheetChangeIsPayOnly(change)) return toLineManager ? 'payCounterSign' : 'payChanged'
  return toLineManager ? 'bookingsCounterSign' : 'bookingsChanged'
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
