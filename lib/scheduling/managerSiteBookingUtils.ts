import type { Booking } from '@/types'
import { managerSiteBookingDisplayTitle } from '@/lib/canonical/dailyOverviewPeople'

export type ManagerLocationType =
  | 'project'
  | 'small_work'
  | 'office'
  | 'working_from_home'
  | 'site_survey'
  | 'custom'

export interface ManagerSiteBooking {
  id: string
  userId: string
  date: Date
  timeSlot: string
  locationType: ManagerLocationType
  locationId?: string
  customLocationName?: string
  workStartTime?: string
  workEndTime?: string
  isBreakRemoved?: boolean
  bookingGroupId?: string
  /** Rulebook 1.11.0: the job's collection for a job-linked booking (`jobCollection`). */
  jobCollection?: 'projects' | 'smallWorks'
  /** Rulebook 1.29.0: the booking's own overtime rate (1–3; missing = the organisation's). */
  otMultiplierOverride?: number | null
  /** Rulebook 1.98.0: the removed booking this one re-creates (Cancel changes / Cancel revision). */
  restoredFrom?: string
  /** Rulebook 1.138.0: the account (Auth uid) of who booked it; absent on older bookings, never changed by an edit. */
  bookedByUserId?: string
  createdAt: Date
  updatedAt: Date
  organizationId?: string
}

// Rulebook 1.118.0 (P16): moved into the rulebook (`lib/canonical/dailyOverviewPeople.ts`) for `dailyOverviewDay`.
export { managerSiteBookingDisplayTitle }

export function managerSiteBookingToScheduleBooking(
  booking: ManagerSiteBooking,
  projectsById: Map<string, string>,
  organizationId?: string
): Booking {
  const displayTitle = managerSiteBookingDisplayTitle(booking, projectsById)
  return {
    id: booking.id,
    operativeId: '',
    projectId: booking.locationId || '',
    date: booking.date,
    timeSlot: booking.timeSlot,
    bookedBy: booking.userId,
    notes: displayTitle,
    status: 'Confirmed',
    workStartTime: booking.workStartTime,
    workEndTime: booking.workEndTime,
    // Rulebook 1.160.0 §4.3: Edit booking keeps, and shows the hours with, the booking's own break and rate.
    isBreakRemoved: booking.isBreakRemoved === true,
    ...(typeof booking.otMultiplierOverride === 'number' ? { otMultiplierOverride: booking.otMultiplierOverride } : {}),
    createdAt: booking.createdAt,
    updatedAt: booking.updatedAt,
    organizationId,
    displayTitle,
    source: 'manager',
  }
}

/**
 * The hours of a `BookingEditSheet` save, for the manager schedule: the sheet's four fields together, or nothing when
 * it left them out because the hours were not changed (rulebook 1.160.0 `editSlotSave`) — a missing time is then never
 * read as a time to remove.
 */
export function bookingHoursOfUpdates(
  updates: Partial<Booking>
): Partial<Pick<ManagerSiteBooking, 'timeSlot' | 'workStartTime' | 'workEndTime' | 'isBreakRemoved'>> {
  if (!updates.timeSlot) return {}
  return {
    timeSlot: updates.timeSlot,
    workStartTime: updates.workStartTime,
    workEndTime: updates.workEndTime,
    isBreakRemoved: updates.isBreakRemoved,
  }
}
