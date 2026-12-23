/**
 * The rows of Home's "Who's on today" (admins; owner decisions 3 and 4, 5 Nov 2026): Daily Overview's own model for
 * today, laid out as one table. Display mapping only — every name, job, time and hours label is what Daily Overview
 * shows for the same day (`buildDailyOverview` → `projectCards[].people`, office / WFH / custom / site survey
 * bookings, `unbookedRows`, approved leave with `leaveHalfDayLabel`).
 */

import { bookingHoursCountText } from '@/lib/canonical'
import type { DailyOverviewModel } from '@/lib/daily-overview/buildDailyOverview'
import { overviewPersonName } from '@/lib/daily-overview/dailyOverviewToday'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { User } from '@/types'

export type WhosOnTone = 'blue' | 'teal' | 'red' | 'amber' | 'grey'
export type WhosOnKind = 'booked' | 'subcontractor' | 'other' | 'unbooked' | 'leave'

export type WhosOnRow = {
  key: string
  name: string
  booking: string
  kind: WhosOnKind
  typeLabel: string
  tone: WhosOnTone
  hours: string
  /** The hours a person still has to be booked, as text ("8h"); the Hours column shows it in red with a minus. */
  missingHours?: string
  /** The same for a screen reader, "8 hours missing" (the minus is a sign, not a word). */
  missingHoursSpoken?: string
  time: string
}

export const WHOS_ON_KIND_LABELS: Record<WhosOnKind, string> = {
  booked: 'Booked',
  subcontractor: 'Subcontractor',
  other: 'Office and other',
  unbooked: 'Unbooked',
  leave: 'Annual leave',
}

export function whosOnRows(input: {
  model: DailyOverviewModel
  /** Unbooked names are listed only once Daily Overview may publish them (`dailyOverviewMayPublish`). */
  unbookedReady: boolean
  users: User[]
  userIdAliases?: Record<string, string>
}): WhosOnRow[] {
  const { model, users, userIdAliases } = input
  const rows: WhosOnRow[] = []
  for (const card of model.projectCards) {
    const job = [card.project.jobNumber, card.project.siteName].filter(Boolean).join(' · ')
    for (const person of card.people) {
      const subcontractor = person.kind === 'subcontractor'
      rows.push({
        key: `job-${card.project.id}-${person.personKey}-${person.id}`,
        name: person.name,
        booking: job,
        kind: subcontractor ? 'subcontractor' : 'booked',
        typeLabel: subcontractor ? 'Subcontractor' : 'Booked',
        tone: subcontractor ? 'teal' : 'blue',
        hours: person.pillText,
        time: person.subtitle,
      })
    }
  }
  const other = (title: string, bookings: ManagerSiteBooking[]) => {
    for (const booking of bookings) {
      const name = overviewPersonName(booking.userId, users, userIdAliases)
      if (!name) continue
      rows.push({
        key: `other-${booking.id}`,
        name,
        booking: title,
        kind: 'other',
        typeLabel: title,
        tone: 'grey',
        hours: '—',
        time: booking.timeSlot,
      })
    }
  }
  other('Office', model.officeBookings)
  other('Working from home', model.wfhBookings)
  for (const group of model.customGroups) other(group.name, group.bookings)
  other('Site survey', model.siteSurveyBookings)
  if (input.unbookedReady) {
    model.unbookedRows.forEach((person, index) => {
      rows.push({
        // Index keeps two people with the same display name as two rows.
        key: `unbooked-${index}-${person.personKey}`,
        name: person.name,
        booking: person.bookingText,
        kind: 'unbooked',
        typeLabel: 'Unbooked',
        tone: 'red',
        hours: '—',
        missingHours: person.missingHoursText,
        missingHoursSpoken: `${bookingHoursCountText(person.missingHours)} missing`,
        time: '—',
      })
    })
  }
  // Rulebook 1.121.3 §6: Daily Overview's own leave rows (`leaveRows`: `overviewHolidayName`, `leaveHalfDayLabel` under
  // the day's working hours), so the table and the Daily Overview card read the same.
  for (const leave of model.leaveRows) {
    rows.push({
      key: `leave-${leave.id}`,
      name: leave.personName,
      booking: `Annual leave · ${leave.slotLabel}`,
      kind: 'leave',
      typeLabel: 'Leave',
      tone: 'amber',
      hours: '—',
      time: '—',
    })
  }
  return rows
}
