/**
 * The fields of a sheet's booking change (`periodBookingChanges` → `signedTimesheetBookingChanges` folded with late
 * extras and the pay marker) that the report rules read — `signedTimesheetChangeForReports`, `timesheetReportWaiting`.
 * Rulebook 1.103.0 (owner 2 Dec, (d)): the booking-change ids and pay signals travel too, so a pay change alone waiting
 * for the line manager keeps the signed figures (`timesheetPayChangeKeepsSignedFigures`). Copies only; decides nothing.
 */
import type { TimesheetReportChange } from '@/lib/canonical'

export function reportChangeFields<T extends TimesheetReportChange & { reopened: boolean; waitingFor: 'person' | 'lineManager' | null }>(
  change: T
): TimesheetReportChange & { reopened: boolean; waitingFor: 'person' | 'lineManager' | null } {
  return {
    reopened: change.reopened,
    waitingFor: change.waitingFor,
    changed: change.changed ?? null,
    exported: change.exported ?? null,
    snapshotGapOnly: change.snapshotGapOnly ?? null,
    lateExtrasWaiting: change.lateExtrasWaiting ?? null,
    bookingsChanged: change.bookingsChanged ?? null,
    changedBookingIds: change.changedBookingIds ?? null,
    addedBookingIds: change.addedBookingIds ?? null,
    removedBookingIds: change.removedBookingIds ?? null,
    snapshotGapBookingIds: change.snapshotGapBookingIds ?? null,
    payChangedBookingIds: change.payChangedBookingIds ?? null,
    payChangeMarked: change.payChangeMarked ?? null,
  }
}
