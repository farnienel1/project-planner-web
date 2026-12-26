/**
 * Annual leave → Team: the people that tab lists and their records. The requests to decide are not cut to these people:
 * they are `leaveDecisionQueue` (`getPendingHolidayApprovalsForUser`), as on Home and Tasks, so all of them show the
 * same number (owner decision 12, 5 Nov 2026) and a request of somebody made inactive can still be decided.
 */

import type { HolidayBooking, Operative, User } from '@/types'
import { bookingMatchesPerson, teamLeavePeopleFor, teamLeaveTabVisible, type AnnualLeavePerson } from './annualLeavePerson'

/** The people Annual leave → Team lists for this viewer (rulebook 1.40.0 `annualLeaveTeamPeople`). */
export function teamLeavePeople(
  user: User | null,
  users: User[],
  operatives: Operative[],
  userIdAliases?: Record<string, string>
): AnnualLeavePerson[] {
  return teamLeavePeopleFor(user, users, operatives, userIdAliases)
}

/** Whether Annual leave shows the Team tab (rulebook 1.40.0 `annualLeaveTeamTabVisible`). */
export function teamLeaveTab(user: User | null, users: User[], operatives: Operative[]): boolean {
  return teamLeaveTabVisible(user, users, operatives)
}

/** Leave records of those people. */
export function teamLeaveBookings(bookings: HolidayBooking[], people: AnnualLeavePerson[]): HolidayBooking[] {
  return bookings.filter((b) => people.some((p) => bookingMatchesPerson(b, p)))
}
