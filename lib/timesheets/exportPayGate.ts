/**
 * Pay strip (review #342 item 1, re-review item 1): Export and the Exported tab's Download PDF never build a PDF from a
 * person's record while their pay is not known. The status comes from `payProfilesStatusForPerson`; the words are the
 * rulebook's (1.142.0, P235, `lib/canonical/timesheetExport.ts`).
 */
export {
  TIMESHEET_EXPORT_PAY_UNKNOWN_MESSAGE as EXPORT_PAY_UNKNOWN_SKIPPED_MESSAGE,
  timesheetExportPayRefusal as exportedPdfPayRefusal,
} from '@/lib/canonical/timesheetExport'
