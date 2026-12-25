/**
 * Contract fixtures for the money fields (P778), the variation hours buttons (P592), a new task's person (P767), the
 * site audit photo date (P700), a deadline's people (P631, P632) and the Generate Timesheet button (P765). One
 * block each. Plain JSON in; the expected answers are the rulebook's.
 */
import { deadlinePeopleForJob, type DeadlinePeopleInput } from './deadlinePeople'
import { parsePayrollPolicy } from './organizationSettings'
import { siteAuditPhotoStampText } from './siteAuditPhotos'
import { newTaskAssignees, taskOwnPerson } from './taskPeople'
import { timesheetGenerateButton, type TimesheetGenerateButtonInput } from './timesheetGenerateButton'
import { moneyFieldValue, typedMoney } from './typedMoney'
import { variationHourShortcuts } from './variationHourShortcuts'

/** P778: what is typed. */
export const MONEY_TYPED: ReadonlyArray<string | number | null> = [
  '1250', '1,250', '1,250.50', '£1,250', '£ 1,250.50', '1,234,567.89', '18.5', '.5', '12.', '0', '1.250', 'kr 45', 'A$45', '1250£', '12.34 £', 18.5,
  '', '   ', null,
  '1,25', '1.250,50', '12,50', '1,2500', '0,250', ',250', '1 250', '12abc', 'abc', '£', '££5', '-5', '1e3', '1.2.3', -5,
  '18.555', '1.005', '18.375', '1,250.505', 18.375,
]

const LEVELS = {
  manager: { isSuperAdmin: false, permissions: { adminAccess: false, manager: true, operativeMode: false } },
  operative: { isSuperAdmin: false, permissions: { adminAccess: false, manager: false, operativeMode: true } },
}

const workingHours = (standardDayStart: string, standardDayEnd: string, unpaidBreakMinutes: number) =>
  parsePayrollPolicy({ standardDayStart, standardDayEnd, unpaidBreakMinutes, paidHoursDerived: true })
/** P592: the working hours as `parsePayrollPolicy` reads them. */
export const WORKING_HOURS = {
  '08:00 to 16:30 with 30 minutes unpaid': workingHours('08:00', '16:30', 30),
  '07:30 to 15:00 with no break': workingHours('07:30', '15:00', 0),
}

/** P767. */
export const TASK_ROWS = {
  managers: [{ id: 'm-1', email: 'Sam@site.example', isActive: true }, { id: 'm-2', email: 'kim@site.example', isActive: false }],
  operatives: [{ id: 'o-1', email: 'sam@site.example' }, { id: 'o-2', email: 'kim@site.example' }, { id: 'o-3', email: 'ann@site.example', isActive: false }],
}

/** P631, P632. */
const member = (id: string, firstName: string, over: Record<string, unknown> = {}) => ({ id, firstName, surname: 'Lee', email: `${firstName.toLowerCase()}@site.example`, isActive: true, passwordSet: true, ...LEVELS.operative, ...over })
export const DEADLINE_JOB: DeadlinePeopleInput = {
  jobId: 'job-1',
  users: [
    member('u-zed', 'Zed', { tradeTypePreset: 'Electrician' }),
    member('u-ann', 'Ann', { ...LEVELS.manager }),
    member('u-new', 'New', { passwordSet: false }),
    member('u-left', 'Left', { passwordSet: false }),
    member('u-old', 'Old', { isActive: false }),
    member('u-gone', 'Deleted', { surname: 'user', email: '', isActive: false }),
    member('u-kim', 'Kim'),
    member('u-bob', 'Bob', { tradeTypePreset: 'Labourer' }),
    member('u-cat', 'Cat', { ...LEVELS.manager }),
  ] as DeadlinePeopleInput['users'],
  claimedEmails: ['zed@site.example', 'ann@site.example', 'new@site.example', 'old@site.example', 'kim@site.example', 'bob@site.example', 'cat@site.example'],
  operatives: [{ id: 'op-zed', email: 'zed@site.example' }],
  managers: [{ id: 'mg-ann', email: 'ann@site.example' }],
  bookings: [
    { operativeId: 'op-zed', projectId: 'JOB-1', status: 'Confirmed' },
    { operativeId: 'u-kim', projectId: 'job-1', status: 'Cancelled' },
    { operativeId: 'u-bob', projectId: 'job-2', status: 'Confirmed' },
  ],
  managerSiteBookings: [{ userId: 'u-cat', locationId: 'job-1', locationType: 'project' }],
  tasks: [{ projectId: 'job-1', assignedManagerIds: ['mg-ann'], assignedOperativeIds: [] }, { projectId: 'job-2', assignedOperativeId: 'u-kim' }],
}

/** P765. */
const signedOff: TimesheetGenerateButtonInput = { signed: true, lineManagerSigns: true, signedOff: true, loadingText: null, beingRebuilt: false, change: { reopened: false } }
const reopened = (over: NonNullable<TimesheetGenerateButtonInput['change']>): TimesheetGenerateButtonInput => ({ ...signedOff, signedOff: false, change: { reopened: true, bookingsChanged: true, ...over } })
export const GENERATE_BUTTONS: Record<string, TimesheetGenerateButtonInput> = {
  'signed off': signedOff,
  'signed off, bookings still loading': { ...signedOff, loadingText: 'Loading bookings…' },
  'signed off, being rebuilt': { ...signedOff, beingRebuilt: true },
  'signs for themselves, being rebuilt': { ...signedOff, lineManagerSigns: false, beingRebuilt: true },
  'not signed': { ...signedOff, signed: false, signedOff: false },
  'not signed, signs for themselves': { ...signedOff, signed: false, signedOff: false, lineManagerSigns: false },
  'waiting for the line manager': { ...signedOff, signedOff: false },
  'bookings changed, the person signs again': reopened({ waitingFor: 'person' }),
  'bookings changed, the line manager signs again': reopened({ waitingFor: 'line_manager' }),
  'price work added after the sign-off': reopened({ bookingsChanged: false }),
  'signed price work changed': reopened({ bookingsChanged: false, signedEntriesChanged: true }),
}

type Sample = { function: string; name: string; args: unknown[]; expected: unknown }

export function formsAuditsDeadlinesCases(): Sample[] {
  const out: Sample[] = []
  const push = (fn: string, name: string, args: unknown[], run: (...args: never[]) => unknown) => {
    out.push({ function: fn, name, args, expected: JSON.parse(JSON.stringify(run(...(args as never[])))) })
  }
  // P778.
  for (const typed of MONEY_TYPED) push('typedMoney', typeof typed === 'string' ? `"${typed}"` : `not a text: ${typed}`, [typed], typedMoney as never)
  for (const [name, args] of Object.entries({ 'not edited': ['18.375', 18.375], 'edited': ['18.38', 18.375], 'edited to another with three decimals': ['18.555', 18.375], 'emptied': ['', 18.375], 'a new field': ['1,250', null] }))
    push('moneyFieldValue', name, args, moneyFieldValue as never)
  // P592.
  for (const [name, policy] of Object.entries(WORKING_HOURS)) push('variationHourShortcuts', name, [{ policy, dayKey: '2026-12-21' }], variationHourShortcuts as never)
  push('variationHourShortcuts', 'the working hours are not known', [{ policy: null, dayKey: '2026-12-21' }], variationHourShortcuts as never)
  // P767.
  for (const [name, email] of Object.entries({ 'on both lists': 'sam@site.example', 'their Managers row is off': 'Kim@site.example', 'their only row is off': 'ann@site.example', 'on neither list': 'jo@site.example', 'no email': '' })) {
    push('taskOwnPerson', name, [{ email, ...TASK_ROWS }], taskOwnPerson as never)
    push('newTaskAssignees', name, [{ email, ...TASK_ROWS }], newTaskAssignees as never)
  }
  // P700.
  for (const zone of ['Europe/London', 'Australia/Sydney']) push('siteAuditPhotoStampText', zone, [Date.UTC(2026, 11, 21, 14, 5), zone], siteAuditPhotoStampText as never)
  // P631, P632.
  push('deadlinePeopleForJob', 'everybody active, those on the job first', [DEADLINE_JOB], deadlinePeopleForJob as never)
  push('deadlinePeopleForJob', 'a job with nobody on it', [{ ...DEADLINE_JOB, jobId: 'job-3' }], deadlinePeopleForJob as never)
  // P765.
  for (const [name, input] of Object.entries(GENERATE_BUTTONS)) push('timesheetGenerateButton', name, [input], timesheetGenerateButton as never)
  return out
}
