/**
 * Rulebook 1.180.0 §8: the manager site bookings on the timesheet somebody at operative level has open, from what the
 * page holds. The rule is `ownTimesheetManagerBookings`.
 */
import { ownTimesheetManagerBookings, parseTimesheetRevisionDocId } from '@/lib/canonical'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { TimesheetDraft } from '@/lib/timesheets/timesheetDraft'

export type StoredTimesheet = { id: string; data: Record<string, unknown> }

export function ownSheetManagerBookings(input: {
  personId: string
  draft: TimesheetDraft
  /** `signedTimesheetBookingChanges`, from every booking: the sheet is back with them to sign again. */
  waitingForPerson: boolean
  /** Every stored timesheet of theirs (`loadOwnStoredTimesheets`); null when they could not be read, or not yet. */
  stored: ReadonlyArray<StoredTimesheet> | null
  /** The first version of the open sheet (`baseDocumentId`); null when nothing is stored for it. */
  openSheetId: string | null
  managerSiteBookings: ManagerSiteBooking[]
}): ManagerSiteBooking[] {
  const firstVersion = (id: string) => parseTimesheetRevisionDocId(id)?.baseDocumentId ?? id
  return ownTimesheetManagerBookings({
    personId: input.personId,
    sheet: input.draft,
    change: { waitingFor: input.waitingForPerson ? 'person' : null },
    otherSheets: input.stored && input.stored.filter((sheet) => firstVersion(sheet.id) !== input.openSheetId).map((sheet) => sheet.data),
    managerSiteBookings: input.managerSiteBookings,
  })
}
