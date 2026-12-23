/**
 * Rulebook 1.142.0 (P235): who the signed timesheets export email may go to (1.54.1 §8, §16: the exporter's own sign-in
 * email, nobody else) moved into `lib/canonical/timesheetExport.ts`.
 */
export {
  TIMESHEET_EXPORT_NO_SIGN_IN_EMAIL_MESSAGE,
  TIMESHEET_EXPORT_RECIPIENT_REFUSED_MESSAGE,
  TIMESHEET_EXPORT_TYPED_RECIPIENTS_MAX,
  timesheetExportRecipientCheck,
  type TimesheetExportRecipientCheck,
} from '@/lib/canonical/timesheetExport'
