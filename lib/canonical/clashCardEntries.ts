/**
 * §5 Warnings (Android P544): a double booking from the stored bookings to its card and its Dismiss question. Each
 * booking's row (`ClashCardEntry`) was built by each app; the website's rule moved here unchanged from
 * `lib/scheduling/bookingClashUtils.ts`, `lib/warnings/managerClashWarnings.ts` and `lib/warnings/clashIntervals.ts`.
 */

import { bookingPayrollHours } from './bookingTimes'
import {
  clashBookingDayKey,
  clashClockText,
  clashJobPlaceLabel,
  clashTimeText,
  managerClashRows,
  operativeClashRows,
  type ClashRowBookingDay,
  type ClashRowJob,
  type ClashRowLabourBooking,
  type ClashRowPlaceBooking,
  type ManagerClashRow,
  type OperativeClashRow,
} from './clashRows'
import type { ClashCardEntry } from './clashTimeline'
import { managerSiteBookingDisplayTitle } from './dailyOverviewPeople'
import { zoneOrLondon } from './dayKeys'
import { slotInterval } from './engine'
import { DEFAULT_PAYROLL_POLICY, type OrgPayrollTimePolicy } from './organizationSettings'
import { bookingStandardDayOn, standardDayOn, type PayrollTimePolicyState } from './payrollPolicySchedule'
import { jobKind, jobsByIdAnyCase } from './staffAccess'
import { warningCard, warningDismissRequest, warningHoursText, type WarningCard, type WarningDismissRequest } from './warningCards'

/** A booking's job as its reader gives it (`parseJobDocument`). */
export type ClashEntryJob = ClashRowJob & { jobType?: string | null; collection?: string | null }

/** What the pay rule reads besides the clock: the break choice and the booking's own overtime rate. */
type ClashEntryPay = { isBreakRemoved?: boolean | null; otMultiplierOverride?: number | null }

/** A labour or manager site booking as its reader gives it (`parseBookingDocument`, `parseManagerSiteBookingDocument`). */
export type ClashEntryBooking = ClashRowBookingDay &
  ClashEntryPay & {
    id: string
    timeSlot?: string | null
    workStartTime?: string | null
    workEndTime?: string | null
    /** A manager site booking's place. */
    locationType?: string | null
    locationId?: string | null
    customLocationName?: string | null
  }

type ClashEntryOptions = {
  /** The booking's job; null or missing when it has none or the job is gone. */
  job?: ClashEntryJob | null
  /** The organisation's working-hours state (read on the booking's own day), or one policy. Missing = the defaults. */
  day?: OrgPayrollTimePolicy | PayrollTimePolicyState | null
  /** The booking's own organisation day; missing = read from the booking's date in `timeZone`. */
  dayKey?: string | null
  timeZone?: string | null
}

/** Both apps' fallback for a slot with no window that day (an Evening after a day that ends at midnight). Such a booking is in no clash. */
const NO_TIMES = { start: 8 * 60, end: 17 * 60 }

/**
 * One booking of a clash as its card needs it. `kind` says which list it is from: `operative` a labour booking
 * (`parseBookingDocument`), `manager` a manager site booking (`parseManagerSiteBookingDocument`).
 */
export function clashCardEntry(
  booking: ClashEntryBooking,
  options: ClashEntryOptions & { kind: 'operative' | 'manager' }
): ClashCardEntry {
  const timeZone = zoneOrLondon(options.timeZone)
  const dayKey = options.dayKey || clashBookingDayKey(booking, timeZone)
  const policy = (standardDayOn(options.day, dayKey) as OrgPayrollTimePolicy | null) ?? DEFAULT_PAYROLL_POLICY
  const interval =
    slotInterval(
      {
        timeSlot: String(booking.timeSlot ?? ''),
        workStartTime: clashClockText(booking.workStartTime),
        workEndTime: clashClockText(booking.workEndTime),
      },
      // The day the clash scan measures with: a Saturday's or Sunday's own window for a Full day without times.
      bookingStandardDayOn(options.day, dayKey) ?? policy
    ) ?? NO_TIMES
  const paid = bookingPayrollHours({
    timeSlot: String(booking.timeSlot ?? ''),
    workStartTime: booking.workStartTime ?? undefined,
    workEndTime: booking.workEndTime ?? undefined,
    isBreakRemoved: booking.isBreakRemoved === true,
    otMultiplierOverride: booking.otMultiplierOverride,
    policy,
    dayKey: dayKey || undefined,
    timeZone,
  }).totalPaidHours
  const manager = options.kind === 'manager'
  // A manager booking off a job (Office, a custom place) never shows a job, even when a stored location id names one.
  const onJob = !manager || (Boolean(booking.locationId) && (booking.locationType === 'project' || booking.locationType === 'small_work'))
  const job = onJob ? (options.job ?? null) : null
  return {
    bookingId: booking.id,
    ...(manager ? { managerBookingId: booking.id } : {}),
    ...(job?.jobNumber != null ? { jobNumber: job.jobNumber } : {}),
    ...(job?.siteName != null ? { siteName: job.siteName } : {}),
    isSmallWorks: job ? jobKind(job, job.collection) === 'smallWorks' : false,
    locationLabel: manager
      ? managerSiteBookingDisplayTitle(booking, job ? new Map([[String(booking.locationId), clashJobPlaceLabel(job)]]) : null)
      : clashJobPlaceLabel(job),
    timeLabel: clashTimeText(booking, options.kind, interval),
    startMinutes: interval.start,
    endMinutes: interval.end,
    hoursLabel: `${warningHoursText(paid)}h`,
  }
}

type ClashCardParts = {
  /** One per booking, in the group's order. */
  entries: ClashCardEntry[]
  card: WarningCard
  dismiss: WarningDismissRequest
}
export type OperativeClashCard = OperativeClashRow & ClashCardParts
export type ManagerClashCard = ManagerClashRow & ClashCardParts

type WithEntryFields<Input extends { bookings: unknown; jobs: unknown }> = Omit<Input, 'bookings' | 'jobs' | 'managerBookings'> & {
  bookings: ReadonlyArray<ClashRowLabourBooking & ClashEntryPay>
  jobs: ReadonlyArray<ClashEntryJob>
}
export type OperativeClashCardsInput = WithEntryFields<Parameters<typeof operativeClashRows>[0]>
export type ManagerClashCardsInput = WithEntryFields<Parameters<typeof managerClashRows>[0]> & {
  managerBookings: ReadonlyArray<ClashRowPlaceBooking & ClashEntryPay>
}

function entriesOf(
  places: OperativeClashRow['places'],
  input: OperativeClashCardsInput & { managerBookings?: ManagerClashCardsInput['managerBookings'] },
  jobsById: ReadonlyMap<string, ClashEntryJob>
): ClashCardEntry[] {
  const shared = { day: input.day, timeZone: input.timeZone }
  return places.map((place) => {
    if (place.kind === 'manager') {
      const booking = input.managerBookings![place.index]
      return clashCardEntry(booking, { ...shared, kind: 'manager', job: booking.locationId ? jobsById.get(booking.locationId) : null })
    }
    const booking = input.bookings[place.index]
    return clashCardEntry(booking, { ...shared, kind: 'operative', job: jobsById.get(String(booking.projectId)) })
  })
}

/** Operative double bookings (`operativeClashRows`), each with its bookings' rows, its card and its Dismiss question. */
export function operativeClashCards(input: OperativeClashCardsInput): OperativeClashCard[] {
  const jobsById = jobsByIdAnyCase(input.jobs.map((job) => [job.id, job]))
  return operativeClashRows(input).map((row) => {
    const clash = { kind: 'operativeClash' as const, personName: row.name, dayKey: row.dayKey, entries: entriesOf(row.places, input, jobsById) }
    const { resolutionKey, pairs } = row.group
    return { ...row, entries: clash.entries, card: warningCard(clash), dismiss: warningDismissRequest({ ...clash, resolutionKey, pairs }) }
  })
}

/** Manager and admin double bookings (`managerClashRows`), each with its rows, its card and its Dismiss question. */
export function managerClashCards(input: ManagerClashCardsInput): ManagerClashCard[] {
  const jobsById = jobsByIdAnyCase(input.jobs.map((job) => [job.id, job]))
  return managerClashRows(input).map((row) => {
    const { name: personName, personLevel, dayKey } = row
    const clash = { kind: 'managerClash' as const, personLevel, personName, dayKey, entries: entriesOf(row.places, input, jobsById) }
    return { ...row, entries: clash.entries, card: warningCard(clash), dismiss: warningDismissRequest({ ...clash, resolutionKey: row.group.resolutionKey }) }
  })
}
