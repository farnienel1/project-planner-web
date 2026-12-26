/** Contract fixtures for the notices and access points of 26 December (66, 69, 78, 80). Plain JSON in; the expected answers are the rulebook's. */
import { homeQuickActionTitle } from './homeQuickActions'
import { bookingCreatedNotices, holidayRequestNotice } from './bookingLeaveNotices'
import { holidayDecisionNotice, leaveDecisionPeerNotices } from './leaveDecisions'
import { jobManagerUserIds, type StaffAccountRole } from './staffAccess'
import { variationNoticeRecipients } from './variationSaves'

const level = (over: Partial<StaffAccountRole>): StaffAccountRole => ({ isSuperAdmin: false, isAdmin: false, isManager: false, isOperativeMode: false, ...over })
export const NOTICE_LEVELS = { admin: level({ isAdmin: true }), manager: level({ isManager: true }), operative: level({ isOperativeMode: true }) }

/** Two managers, one of them known by an invitation id before, an admin and an operative. */
export const NOTICE_ROSTER = [
  { id: 'U-ADMIN', email: 'office@site.example', role: NOTICE_LEVELS.admin, passwordSet: true },
  { id: 'U-PAT', email: 'pat@site.example', role: NOTICE_LEVELS.manager, passwordSet: true, formerUserIds: ['Invite-Pat'] },
  { id: 'U-ANN', email: 'ann@site.example', role: NOTICE_LEVELS.manager, passwordSet: true },
  { id: 'U-SAM', email: 'sam@site.example', role: NOTICE_LEVELS.operative, passwordSet: true, assignedManagerUserIds: ['U-PAT', 'U-ANN'] },
]

/** Asked to cancel on 1 September 2026, and again a day later. */
export const FIRST_ASK = Date.UTC(2026, 8, 1, 9)
export const SECOND_ASK = Date.UTC(2026, 8, 2, 9)

export const CANCELLATION = {
  kind: 'cancellationDeclined' as const,
  holidayId: 'H-1',
  recipientUserId: 'U-SAM',
  decidedByName: 'Pat Lee',
  startDayKey: '2026-10-20',
  endDayKey: '2026-10-22',
  timeSlot: 'FULL DAY',
}
export const CANCELLATION_PEERS = { ...CANCELLATION, subject: NOTICE_ROSTER[3], subjectName: 'Sam Lee', decider: 'U-PAT', roster: NOTICE_ROSTER }
export const CANCELLATION_ASKED = { approverUserId: 'U-PAT', holidayId: 'H-1', requesterName: 'Sam Lee', startDayKey: '2026-10-20', endDayKey: '2026-10-22', cancellation: true }

/** Pat, a manager, booked by Ann. */
export const MANAGER_BOOKED = { booked: [{ personId: 'u-pat', dayKeys: ['2026-12-28', '2026-12-29'] }], booker: { id: 'U-ANN' }, roster: NOTICE_ROSTER, bookedBy: 'Ann Roe' }

export function noticesAndAccessCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const plain = (value: unknown) => JSON.parse(JSON.stringify(value))
  const call = <A extends unknown[]>(fn: string, name: string, args: A, run: (...args: A) => unknown) =>
    out.push({ function: fn, name, input: plain(args[0]), args: plain(args), expected: plain(run(...args)) })

  for (const [name, cancellationRequestedAtMs] of [
    ['the first request to cancel', FIRST_ASK],
    ['asked again: a new notice', SECOND_ASK],
    ['no time stored: as before', null],
  ] as const) {
    call('holidayDecisionNotice', name, [{ ...CANCELLATION, cancellationRequestedAtMs }], holidayDecisionNotice)
    call('leaveDecisionPeerNotices', name, [{ ...CANCELLATION_PEERS, cancellationRequestedAtMs }], leaveDecisionPeerNotices)
    call('holidayRequestNotice', name, [{ ...CANCELLATION_ASKED, cancellationRequestedAtMs }], holidayRequestNotice)
  }
  for (const [name, managerIds] of [
    ['a manager stored under an old id', ['invite-pat']],
    ['with user: in front, and one nobody has', ['user:INVITE-PAT', 'U-GONE']],
  ] as const) call('jobManagerUserIds', name, [{ managerIds: [...managerIds] }, [], NOTICE_ROSTER], jobManagerUserIds)
  for (const [name, managers] of [
    ['a manager stored under an old id is told', ['invite-pat']],
    ['in other letters', ['u-pat']],
    ['nobody manages the job: the admins', []],
  ] as const) call('variationNoticeRecipients', name, [{ roster: NOTICE_ROSTER, jobManagerUserIds: [...managers], actorUserId: null }], variationNoticeRecipients)
  for (const [name, over] of [
    ['a manager booked on a job', { job: { id: 'job-1', jobNumber: 'C12', siteName: 'Station Road' }, place: { locationType: 'project' } }],
    ['a manager booked at the office', { place: { locationType: 'office' } }],
    ['a manager booked at a place of their own', { place: { locationType: 'custom', customLocationName: 'Yard' } }],
    ['a booking of its own: its id is in the row id', { booked: [{ personId: 'u-pat', dayKeys: ['2026-12-28'], bookingIds: ['b-2', 'B-1', 'B-2'] }], place: { locationType: 'office' } }],
    ['a manager who booked themselves', { booker: { id: 'U-PAT' }, place: { locationType: 'working_from_home' } }],
  ] as const) call('bookingCreatedNotices', name, [{ ...MANAGER_BOOKED, ...over }], bookingCreatedNotices)
  for (const [name, id, user] of [
    ['an admin adds users', 'staff-add-user', { role: 'admin', permissions: { adminAccess: true } }],
    ['a manager who may only add operatives', 'staff-add-user', { role: 'manager', manager: true, operatives: true }],
    ['another tile stays as it is', 'staff-map', { role: 'manager', manager: true }],
    ['not a tile', 'staff-skills', null],
  ] as const) call('homeQuickActionTitle', name, [id, user], homeQuickActionTitle)
  return out
}
