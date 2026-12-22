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
    createdAt: booking.createdAt,
    updatedAt: booking.updatedAt,
    organizationId,
    displayTitle,
    source: 'manager',
  }
}
