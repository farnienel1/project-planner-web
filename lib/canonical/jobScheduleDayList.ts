/**
 * §21 (Android P157): a job's scheduling days as a list, moved from the iPhone's `schedulingDayCard`,
 * `schedulingGroupedOperativeRows` and `detachBookingFromGroupAndEdit`. Per day: manager bookings by start time, then
 * labour bookings with the people booked together under one header, then firms. Rows name bookings by id; an app finds the
 * person's name with `scheduleRowPerson` and the firm's from its Sub Contractors list. Display only.
 */

import { bookingHoursLabel } from './bookingSlots'
import { bookingPayrollHours } from './bookingTimes'
import { namedSlotKind, slotInterval, formatClockMinutes } from './engine'
import { englishDayKeyText } from './englishText'
import { homeBookingDayKey } from './homeOverview'
import { subcontractorScheduleCell } from './jobScheduleLeave'
import type { OrgPayrollTimePolicy } from './organizationSettings'
import { payrollOutsideMultiplier } from './payrollHours'
import { bookingStandardDayOn, standardDayOn, type PayrollTimePolicyState } from './payrollPolicySchedule'
import { DEFAULT_PAYROLL_POLICY } from './organizationSettings'
import { isoWeekdayOfDayKey, zoneOrLondon } from './dayKeys'
import { normalizeBookingTimeSlot } from './bookings'
import { normalizeDocumentId } from './scheduleSources'
import { secondBookingTimeLabel } from './secondBooking'
import { bookingJobId } from './staffAccess'
import type { DocumentWriteFields } from './peopleDocuments'
import { bookingOccupiesDay } from './warningRows'

/** The button beside a group's header: it opens the scheduler on the whole group. */
export const JOB_SCHEDULE_EDIT_GROUP_LABEL = 'Edit group'
export const JOB_SCHEDULE_NO_BOOKINGS_TEXT = 'No bookings'

/** Hours at the multiplier below this are not shown (3 minutes, as every overtime mark on the grid). */
const OVERTIME_SHOWN_HOURS = 0.05

type JobScheduleDayBooking = {
  id: string
  /** The organisation-zone day; else `date` (ISO-8601 UTC) or `dateMs` (epoch ms), as the booking readers give them. */
  dayKey?: string | null
  date?: string | null
  dateMs?: number | null
  timeSlot?: string | null
  workStartTime?: string | null
  workEndTime?: string | null
  isBreakRemoved?: boolean | null
}

export type JobScheduleDayLabourBooking = JobScheduleDayBooking & {
  operativeId?: string | null
  projectId?: string | null
  status?: string | null
  otMultiplierOverride?: number | null
  bookingGroupId?: string | null
}

export type JobScheduleDayManagerBooking = JobScheduleDayBooking & {
  userId?: string | null
  locationType?: string | null
  locationId?: string | null
  /** A manager booking stored with no status occupies its day (§2). */
  status?: string | null
  otMultiplierOverride?: number | null
}

export type JobScheduleDaySubcontractorBooking = JobScheduleDayBooking & {
  subcontractorId?: string | null
  projectId?: string | null
  status?: string | null
}

/** The bookings are rows of the rulebook's readers (`parseBookingDocument` and its siblings), not raw documents. */
export type JobScheduleDayListInput = {
  /** The days shown, `YYYY-MM-DD`, in the order they are listed. */
  dayKeys: ReadonlyArray<string>
  /** The job. Missing: every booking given is the job's already. */
  jobId?: string | null
  bookings?: ReadonlyArray<JobScheduleDayLabourBooking> | null
  managerSiteBookings?: ReadonlyArray<JobScheduleDayManagerBooking> | null
  subcontractorBookings?: ReadonlyArray<JobScheduleDaySubcontractorBooking> | null
  /** The working hours: the state (each day read under its own rules), else one policy. */
  settings?: { payrollPolicyState?: PayrollTimePolicyState | null; payrollPolicy?: OrgPayrollTimePolicy | null } | null
  timeZone?: string | null
  /** The organisation's today, for the "Today" mark. */
  todayKey?: string | null
}

export type JobScheduleDayGroup = {
  /** The first row's stored `bookingGroupId`; rows belong together when it matches without case. */
  id: string
  /** The rows of the group on this day. */
  size: number
  /** "Group booking · 3 people". */
  headerText: string
  editLabel: string
}

export type JobScheduleDayRow = {
  kind: 'manager' | 'labour' | 'subcontractor'
  collection: 'managerSiteBookings' | 'bookings' | 'subcontractorBookings'
  bookingId: string
  /** The stored `userId`, `operativeId` or `subcontractorId`. */
  personId: string
  /** "07:30–16:00 · no break", "FULL DAY"; a firm's start–finish only. */
  timesText: string
  /** `bookingHoursLabel`: "11h (8h + 2h × 1.5)". Null for a firm: it is not priced by the working hours. */
  hoursText: string | null
  hasOvertime: boolean
  /** Set on every row of two or more labour bookings made together. */
  group: JobScheduleDayGroup | null
  /** The group's header goes above this row. */
  startsGroup: boolean
}

export type JobScheduleDay = {
  dayKey: string
  /** "Tue · 17 Nov", with " · Today" on the organisation's today. */
  title: string
  /** "Tue 17". */
  shortTitle: string
  isToday: boolean
  bookedCount: number
  /** "3 booked", or "No bookings". */
  countText: string
  /**
   * The iPhone's figure: `outsideHours` added up over the labour and manager rows, never the firms. That is the clock
   * hours at a multiplier less the unpaid break divided by the multiplier, so hours × multiplier is what is paid: two
   * Sunday bookings of 6.5h at ×2 with a 30-minute unpaid break give 12.5, not 13.
   */
  overtimeHours: number
  /** "+2.5h OT (x1.5)": to the nearest half hour, at the organisation's rate that day. Null with none. */
  overtimeText: string | null
  rows: JobScheduleDayRow[]
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const round2 = (value: number): number => Math.round(value * 100) / 100
const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

function rowsOf<T extends { id: string }>(value: ReadonlyArray<T> | null | undefined): T[] {
  return Array.isArray(value) ? value.filter((row): row is T => Boolean(row && typeof row === 'object' && text(row.id))) : []
}

function occupies(status: unknown, whenMissing: boolean): boolean {
  return text(status) ? bookingOccupiesDay(status) : whenMissing
}

/** Labour AM / PM as that day's clock half; other rows the iPhone's `scheduleLabel` words. */
function rowTimes(booking: JobScheduleDayBooking, labour: boolean, day: ReturnType<typeof bookingStandardDayOn>): string {
  const slot = namedSlotKind(booking.timeSlot)
  if (labour && (slot === 'AM' || slot === 'PM')) {
    const span = slotInterval(booking, day)
    if (span) return `${formatClockMinutes(span.start)}–${formatClockMinutes(span.end)}`
  }
  const hasClocks = text(booking.workStartTime) && text(booking.workEndTime)
  if (!hasClocks && slot === 'EVENING') return 'Evening'
  if (!hasClocks && slot === 'OVERTIME') return 'Overtime'
  return secondBookingTimeLabel({
    timeSlot: booking.timeSlot ?? undefined,
    workStartTime: booking.workStartTime ?? undefined,
    workEndTime: booking.workEndTime ?? undefined,
    isBreakRemoved: booking.isBreakRemoved === true,
  } as Parameters<typeof secondBookingTimeLabel>[0])
}

/** The scheduling days of one job, in the order of `dayKeys`. */
export function jobScheduleDayList(input: JobScheduleDayListInput): JobScheduleDay[] {
  const zone = zoneOrLondon(input?.timeZone)
  const hours = input?.settings?.payrollPolicyState ?? input?.settings?.payrollPolicy ?? null
  const jobId = input?.jobId == null ? null : normalizeDocumentId(input.jobId)
  const onJob = (id: unknown): boolean => jobId == null || (jobId !== '' && normalizeDocumentId(id) === jobId)
  const dayOf = (row: JobScheduleDayBooking): string =>
    homeBookingDayKey({ dayKey: text(row.dayKey) || null, date: text(row.date) || row.dateMs }, zone)

  const labour = rowsOf(input?.bookings).filter((row) => onJob(row.projectId) && occupies(row.status, false))
  const managers = rowsOf(input?.managerSiteBookings).filter((row) => {
    const id = bookingJobId({ collection: 'managerSiteBookings', locationType: row.locationType, locationId: row.locationId })
    return id != null && onJob(id) && occupies(row.status, true)
  })
  const firms = rowsOf(input?.subcontractorBookings).filter((row) => onJob(row.projectId) && occupies(row.status, false))
  const today = text(input?.todayKey)

  const days = Array.from(new Set((input?.dayKeys ?? []).map(text))).filter((key) => /^\d{4}-\d{2}-\d{2}$/.test(key))
  return days.map((dayKey) => {
    const policy = (standardDayOn<OrgPayrollTimePolicy>(hours, dayKey) as OrgPayrollTimePolicy | null) ?? DEFAULT_PAYROLL_POLICY
    const standardDay = bookingStandardDayOn(hours ?? DEFAULT_PAYROLL_POLICY, dayKey)
    let overtimeHours = 0

    const byStart = <T extends JobScheduleDayBooking>(rows: T[]): T[] =>
      rows
        .filter((row) => dayOf(row) === dayKey)
        .map((row) => ({ row, start: slotInterval(row, standardDay)?.start ?? 0, id: row.id.toUpperCase() }))
        .sort((a, b) => a.start - b.start || compare(a.id, b.id))
        .map((entry) => entry.row)

    const priced = (
      booking: JobScheduleDayLabourBooking | JobScheduleDayManagerBooking,
      kind: 'labour' | 'manager',
      personId: unknown
    ): JobScheduleDayRow => {
      const result = bookingPayrollHours({
        timeSlot: booking.timeSlot ?? undefined,
        workStartTime: booking.workStartTime ?? undefined,
        workEndTime: booking.workEndTime ?? undefined,
        isBreakRemoved: booking.isBreakRemoved === true,
        otMultiplierOverride: booking.otMultiplierOverride ?? undefined,
        dayKey,
        policy,
        timeZone: zone,
      })
      overtimeHours += result.outsideHours
      return {
        kind,
        collection: kind === 'labour' ? 'bookings' : 'managerSiteBookings',
        bookingId: booking.id,
        personId: text(personId),
        timesText: rowTimes(booking, kind === 'labour', standardDay),
        hoursText: bookingHoursLabel(result).label,
        hasOvertime: result.outsideHours > OVERTIME_SHOWN_HOURS,
        group: null,
        startsGroup: false,
      }
    }

    const managerRows = byStart(managers).map((booking) => priced(booking, 'manager', booking.userId))

    // The bookings made together, by group id; then the bookings made on their own, by booking id (the iPhone's order).
    const groups = new Map<string, JobScheduleDayLabourBooking[]>()
    for (const booking of byStart(labour)) {
      const groupId = text(booking.bookingGroupId).toUpperCase()
      const key = groupId ? `0${groupId}` : `1${booking.id.toUpperCase()}`
      groups.set(key, [...(groups.get(key) ?? []), booking])
    }
    const labourRows = Array.from(groups.keys())
      .sort(compare)
      .flatMap((key) => {
        const members = groups.get(key) ?? []
        const group: JobScheduleDayGroup | null =
          key.startsWith('0') && members.length > 1
            ? {
                id: text(members[0].bookingGroupId),
                size: members.length,
                headerText: `Group booking · ${members.length} people`,
                editLabel: JOB_SCHEDULE_EDIT_GROUP_LABEL,
              }
            : null
        return members.map((booking, index) => ({
          ...priced(booking, 'labour', booking.operativeId),
          group,
          startsGroup: group != null && index === 0,
        }))
      })

    const firmSlot = (booking: JobScheduleDaySubcontractorBooking): string => normalizeBookingTimeSlot(booking.timeSlot) ?? ''
    const firmRows = byStart(firms)
      .map((booking, index) => ({ booking, index }))
      .sort((a, b) => compare(firmSlot(a.booking), firmSlot(b.booking)) || a.index - b.index)
      .map(
        ({ booking }): JobScheduleDayRow => ({
          kind: 'subcontractor',
          collection: 'subcontractorBookings',
          bookingId: booking.id,
          personId: text(booking.subcontractorId),
          timesText: subcontractorScheduleCell({ bookings: [booking], day: hours ?? DEFAULT_PAYROLL_POLICY, dayKey })?.timesText || 'Booked',
          hoursText: null,
          hasOvertime: false,
          group: null,
          startsGroup: false,
        })
      )

    const rows = [...managerRows, ...labourRows, ...firmRows]
    const [weekday, day, month] = englishDayKeyText(dayKey, 'shortWeekdayDayShortMonth').split(' ')
    const isToday = dayKey === today
    const shownOvertime = overtimeHours > OVERTIME_SHOWN_HOURS ? Math.round(overtimeHours * 2) / 2 : 0
    const rate = round2(payrollOutsideMultiplier({}, isoWeekdayOfDayKey(dayKey, zone), policy))
    return {
      dayKey,
      title: `${weekday} · ${day} ${month}${isToday ? ' · Today' : ''}`,
      shortTitle: `${weekday} ${day}`,
      isToday,
      bookedCount: rows.length,
      countText: rows.length ? `${rows.length} booked` : JOB_SCHEDULE_NO_BOOKINGS_TEXT,
      overtimeHours: round2(overtimeHours),
      overtimeText: shownOvertime > 0 ? `+${shownOvertime}h OT (x${rate})` : null,
      rows,
    }
  })
}

/**
 * The extra fields of a labour booking's edit when it was opened from inside a group: the booking leaves the group.
 * Written in the same update as the edit, only when it is saved (owner, 23 Dec); opening or cancelling the editor writes
 * nothing. Nothing for a booking in no group. The app adds the write metadata.
 */
export function bookingLeaveGroupWriteFields(booking: { bookingGroupId?: unknown } | null | undefined): DocumentWriteFields {
  return { set: {}, remove: text(booking?.bookingGroupId) ? ['bookingGroupId'] : [] }
}
