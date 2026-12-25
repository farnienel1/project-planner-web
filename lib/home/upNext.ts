/**
 * Home "Up next": which bookings, in which order, on which day is the rulebook's `homeUpNextRows` (1.53.0, §23) —
 * every id the viewer goes by, organisation-zone days, today's bookings kept all day, Completed kept. This file only
 * adds the titles (job, place, booker) and the day headings.
 */

import type { Booking, Operative, Project, User } from '@/types'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { homeUpNextBookerName, homeUpNextDayHeading, homeUpNextLabourRowText, homeUpNextManagerRowText } from '@/lib/canonical/homeCards'
import {
  homeUpNextRows,
  jobsByIdAnyCase,
  rosterAliasIdsFor,
  type PayrollTimePolicyState,
} from '@/lib/canonical'

export interface HomeUpNextRow {
  id: string
  title: string
  subtitle: string
  dayKey: string
  accent: 'blue' | 'purple'
}

export interface HomeUpNextDaySection {
  id: string
  heading: string
  rows: HomeUpNextRow[]
}

export function upcomingDaySections(params: {
  minDistinctDays?: number
  mergeRowLimit?: number
  now: Date
  timeZone: string
  viewer: Pick<User, 'id' | 'email' | 'formerUserIds'> | null | undefined
  /** Folded same-email `users` id → the id the roster kept. */
  userIdAliases?: Readonly<Record<string, string>> | null
  operatives: Operative[]
  bookings: Booking[]
  managerBookings: ManagerSiteBooking[]
  allProjects: Project[]
  organizationUsers: User[]
  /** The organisation's working-hours state (each booking's own day is read under the rules in effect then). */
  policyState?: PayrollTimePolicyState | null
}): HomeUpNextDaySection[] {
  const viewer = params.viewer
  if (!viewer?.id) return []
  const result = homeUpNextRows({
    nowMs: params.now.getTime(),
    timeZone: params.timeZone,
    viewer: {
      id: viewer.id,
      email: viewer.email,
      formerUserIds: viewer.formerUserIds ?? [],
      sameEmailUserIds: rosterAliasIdsFor(viewer.id, params.userIdAliases ?? null),
    },
    roster: params.organizationUsers.map((user) => ({
      id: user.id,
      email: user.email,
      formerUserIds: user.formerUserIds ?? [],
    })),
    operatives: params.operatives.map((operative) => ({ id: operative.id, email: operative.email })),
    bookings: params.bookings.map((booking) => ({
      id: booking.id,
      personId: booking.operativeId,
      date: booking.date,
      status: booking.status,
      timeSlot: booking.timeSlot,
      workStartTime: booking.workStartTime,
      workEndTime: booking.workEndTime,
    })),
    managerSiteBookings: params.managerBookings.map((booking) => ({
      id: booking.id,
      personId: booking.userId,
      date: booking.date,
      timeSlot: booking.timeSlot,
      workStartTime: booking.workStartTime,
      workEndTime: booking.workEndTime,
    })),
    policy: params.policyState ?? null,
    limit: params.mergeRowLimit ?? 48,
    minDistinctDays: params.minDistinctDays ?? 2,
  })
  const labourById = new Map(params.bookings.map((booking) => [booking.id, booking]))
  const managerById = new Map(params.managerBookings.map((booking) => [booking.id, booking]))
  const projectsById = jobsByIdAnyCase(params.allProjects.map((project) => [project.id, project]))
  const siteNames = Object.fromEntries(params.allProjects.map((project) => [project.id, project.siteName]))
  return result.days.map((day) => ({
    id: day.dayKey,
    heading: homeUpNextDayHeading(day.dayKey),
    rows: day.rows.map((row): HomeUpNextRow => {
      if (row.kind === 'manager') {
        const booking = managerById.get(row.id)!
        const text = homeUpNextManagerRowText({
          booking,
          siteNameByJobId: siteNames,
          startText: row.startText,
          timeRange: row.timeRange,
        })
        return {
          id: row.id,
          title: text.title,
          subtitle: text.subtitle,
          dayKey: row.dayKey,
          accent: 'purple',
        }
      }
      const booking = labourById.get(row.id)!
      const project = projectsById.get(booking.projectId)
      const text = homeUpNextLabourRowText({
        job: project ?? null,
        startText: row.startText,
        bookedByName: homeUpNextBookerName(booking.bookedBy, params.organizationUsers as unknown as Array<Record<string, unknown>>),
      })
      return {
        id: row.id,
        title: text.title,
        subtitle: text.subtitle,
        dayKey: row.dayKey,
        accent: 'blue',
      }
    }),
  }))
}
