/**
 * The person's own "Generate Timesheet" button (P765): whether it can be pressed, and the line under it that says why it
 * is grey. The words are the website's; `timesheetGenerateLockedText` gives the lines of a sheet that has not changed.
 */
import { timesheetGenerateLockedText } from './timesheetClarity'
import { TIMESHEET_LATE_EXTRA_WAITING_LABEL, TIMESHEET_SIGNED_ENTRIES_CHANGED_PERSON_MESSAGE } from './timesheetLateExtras'

/** The note while a signed copy that was saved empty waits for its rebuild. */
export const SNAPSHOT_BEING_REBUILT_NOTE = "Being rebuilt from your bookings — your line manager's next visit saves it."
/** The same note for a person who signs their own sheet (no line manager visit saves it). */
export const SNAPSHOT_BEING_REBUILT_SELF_SIGNED_NOTE = "Being rebuilt from your bookings — these figures stand until it's re-signed."
export const TIMESHEET_GENERATE_SIGN_AGAIN_TEXT = 'Bookings changed since you signed — review and sign again to unlock Generate Timesheet.'
export const TIMESHEET_GENERATE_COUNTER_SIGN_AGAIN_TEXT =
  'Timesheet pending manager signature — Generate Timesheet unlocks after your line manager counter-signs again.'

export type TimesheetGenerateButtonInput = {
  /** The person has signed. */
  signed: boolean
  /** Somebody else has to sign it off (not self-signed). */
  lineManagerSigns: boolean
  /** Every signature it needs is on it and nothing changed since (`signedTimesheetBookingChanges` not `reopened`). */
  signedOff: boolean
  /** What the page says while pay or bookings load, or could not be read; null once they have loaded. */
  loadingText?: string | null
  /** The signed copy was saved empty and is waiting for its rebuild (`timesheetSnapshotNeedsRebuild`). */
  beingRebuilt?: boolean | null
  /** `signedTimesheetBookingChanges`, as it answers. */
  change?: {
    reopened?: boolean | null
    /** False: only price work or expenses are waiting. */
    bookingsChanged?: boolean | null
    signedEntriesChanged?: boolean | null
    waitingFor?: string | null
  } | null
}

/** `reason` is null only when the button can be pressed. */
export function timesheetGenerateButton(input: TimesheetGenerateButtonInput): { enabled: boolean; reason: string | null } {
  const grey = (reason: string) => ({ enabled: false, reason })
  if (input.signedOff) {
    if (input.beingRebuilt) return grey(input.lineManagerSigns ? SNAPSHOT_BEING_REBUILT_NOTE : SNAPSHOT_BEING_REBUILT_SELF_SIGNED_NOTE)
    return input.loadingText ? grey(input.loadingText) : { enabled: true, reason: null }
  }
  const change = input.change
  if (change?.reopened) {
    if (change.bookingsChanged === false) return grey(change.signedEntriesChanged ? TIMESHEET_SIGNED_ENTRIES_CHANGED_PERSON_MESSAGE : TIMESHEET_LATE_EXTRA_WAITING_LABEL)
    return grey(change.waitingFor === 'person' ? TIMESHEET_GENERATE_SIGN_AGAIN_TEXT : TIMESHEET_GENERATE_COUNTER_SIGN_AGAIN_TEXT)
  }
  return grey(timesheetGenerateLockedText(input))
}
