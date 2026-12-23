/**
 * Contract fixtures for P166 (`leavePeopleFrom`, `leaveCoverageRowsForDays`, `managerSiteBookingDisplayTitle`) and
 * P21, P26 item 37 (`scopedDeadlines`, `deadlineCreatedAt`). Plain JSON in; the expected answers are the rulebook's.
 */

import { leaveCoverageRowsForDays, leavePeopleFrom, managerSiteBookingDisplayTitle } from './dailyOverviewPeople'
import { deadlineCreatedAt, scopedDeadlines } from './deadlineScope'
import { labourHolidayInput } from './holidayDocument'

const ZONE = 'Europe/London'
/** A working week: Mon 16 to Fri 20 Nov 2026, 07:30–16:00 with an unpaid 12:00–12:30 break (the default policy). */
const MON = '2026-11-16'
const TUE = '2026-11-17'
const WED = '2026-11-18'
const THU = '2026-11-19'
const FRI = '2026-11-20'

const person = (id: string, firstName: string, surname: string, email: string, over: Record<string, unknown> = {}) => ({
  id,
  firstName,
  surname,
  email,
  isActive: true,
  passwordSet: true,
  formerUserIds: [],
  sameEmailUserIds: [],
  ...over,
})

/** The roster as `rosterPeople` keeps it: Sam's second login on his email is folded away (`userIdAliases`). */
export const LEAVE_ROWS_ORGANISATION = {
  users: [
    person('u-ann', 'Ann', 'Admin', 'ann@site.test'),
    person('u-max', 'Max', 'Manager', 'max@site.test'),
    person('u-olly', 'Olly', 'Operative', 'Olly@site.test', { formerUserIds: ['INVITE-OLLY'] }),
    person('u-gil', 'Gil', 'Ghost', '', { ghost: true, passwordSet: false }),
    person('u-sam', 'Sam', 'Twologins', 'sam@site.test'),
    person('u-pip', 'Pip', 'Pending', 'pip@site.test', { passwordSet: false }),
  ],
  operatives: [
    { id: 'OP-OLLY', firstName: 'Olly', lastName: 'Operative', email: 'olly@site.test', isActive: true },
    { id: 'OP-PIP', firstName: 'Pip', lastName: 'Pending', email: 'pip@site.test', isActive: true },
    { id: 'OP-LIST', firstName: 'Lee', lastName: 'List', email: 'lee@site.test', isActive: true },
    { id: 'OP-PLACE', firstName: 'Placeholder', lastName: 'Row', email: '', isActive: true },
  ],
  userIdAliases: { 'u-sam-2': 'u-sam', 'u-sam-1': 'u-sam' },
  projects: [
    { id: 'J1', jobNumber: 'C123', siteName: 'Station Rd' },
    { id: 'S1', jobNumber: 'SW7', siteName: 'Mill Lane' },
  ],
}

const leave = (id: string, who: { userId?: string; operativeId?: string }, dayKey: string, timeSlot: string, approved = true) =>
  labourHolidayInput({ id, userId: who.userId ?? null, operativeId: who.operativeId ?? null, startDayKey: dayKey, endDayKey: dayKey, timeSlot: timeSlot as never, approved })

const labour = (id: string, operativeId: string, dayKey: string, over: Record<string, unknown> = {}) => ({
  id,
  operativeId,
  projectId: 'J1',
  status: 'Confirmed',
  dayKey,
  timeSlot: 'FULL_DAY',
  workStartTime: null,
  workEndTime: null,
  ...over,
})

const place = (id: string, userId: string, dayKey: string, over: Record<string, unknown> = {}) => ({
  id,
  userId,
  dayKey,
  timeSlot: 'FULL_DAY',
  workStartTime: null,
  workEndTime: null,
  locationType: 'office',
  locationId: null,
  customLocationName: null,
  ...over,
})

function rowsInput(over: Record<string, unknown>) {
  return {
    ...LEAVE_ROWS_ORGANISATION,
    bookings: [],
    managerSiteBookings: [],
    leave: [],
    includeWeekends: false,
    excludedUserIds: [],
    payrollPolicyState: null,
    startDayKey: MON,
    endDayKey: FRI,
    timeZone: ZONE,
    bankHolidayDayKeys: [],
    ...over,
  }
}

/** One input per case the owner listed. */
export const LEAVE_ROWS_CASES: ReadonlyArray<{ name: string; input: Record<string, unknown> }> = [
  { name: 'a confirmed booking on a leave day', input: rowsInput({ leave: [leave('L1', { userId: 'u-olly' }, TUE, 'FULL DAY')], bookings: [labour('B1', 'OP-OLLY', TUE)] }) },
  { name: 'a cancelled booking on a leave day', input: rowsInput({ leave: [leave('L1', { userId: 'u-olly' }, TUE, 'FULL DAY')], bookings: [labour('B1', 'OP-OLLY', TUE, { status: 'Cancelled' })] }) },
  { name: 'a half-day leave with nothing else booked', input: rowsInput({ leave: [leave('L1', { userId: 'u-olly' }, WED, 'AM')] }) },
  {
    name: 'a half-day leave with the other half booked under a former invite id',
    input: rowsInput({
      leave: [leave('L1', { userId: 'INVITE-OLLY' }, WED, 'AM')],
      bookings: [labour('B1', 'u-olly', WED, { timeSlot: 'CUSTOM_HOURS', workStartTime: '11:45', workEndTime: '16:00' })],
    }),
  },
  { name: 'a half-day leave on a bank holiday', input: rowsInput({ leave: [leave('L1', { userId: 'u-olly' }, WED, 'AM')], bankHolidayDayKeys: [WED] }) },
  {
    name: 'a manager office day and a small works day on leave',
    input: rowsInput({
      leave: [leave('L1', { userId: 'u-max' }, THU, 'FULL DAY'), leave('L2', { userId: 'u-max' }, FRI, 'FULL DAY')],
      managerSiteBookings: [place('M1', 'u-max', THU), place('M2', 'U-MAX', FRI, { locationType: 'small_work', locationId: 'S1' })],
    }),
  },
  {
    name: 'two accounts with the same email: leave on one, booked on the other',
    input: rowsInput({
      leave: [leave('L1', { userId: 'u-sam-2' }, MON, 'AM'), leave('L2', { userId: 'u-sam-2' }, TUE, 'FULL DAY')],
      managerSiteBookings: [
        place('M1', 'u-sam', MON, { timeSlot: 'CUSTOM_HOURS', workStartTime: '11:45', workEndTime: '16:00' }),
        place('M2', 'u-sam-1', TUE, { locationType: 'custom', customLocationName: 'Yard' }),
      ],
    }),
  },
  { name: 'pending leave, an excluded person and a day outside the range give no rows',
    input: rowsInput({
      leave: [leave('L1', { userId: 'u-olly' }, TUE, 'AM', false), leave('L2', { userId: 'u-max' }, TUE, 'AM'), leave('L3', { userId: 'u-ann' }, '2026-11-23', 'AM')],
      excludedUserIds: ['U-MAX'],
    }),
  },
]

export const DEADLINE_SCOPE_ITEMS = [
  { id: 'D-1', title: 'First fix', assigneeUserIds: ['u-olly'] },
  { id: 'D-2', title: 'Second fix', assigneeUserIds: ['invite-olly', 'u-max'] },
  { id: 'D-3', title: 'Handover', assigneeUserIds: ['u-max'] },
  { id: 'D-4', title: 'Nobody yet', assigneeUserIds: [] },
]

const OLLY = { id: 'u-olly', email: 'olly@site.test', role: 'operative', permissions: { operativeMode: true }, formerUserIds: ['INVITE-OLLY'], sameEmailUserIds: [] }
const MAX = { id: 'u-max', email: 'max@site.test', role: 'manager', permissions: { manager: true }, formerUserIds: [], sameEmailUserIds: [] }

export const DEADLINE_SCOPE_CASES: ReadonlyArray<{ name: string; input: Parameters<typeof scopedDeadlines>[0] }> = [
  { name: 'an operative: assigned to them, a former id included', input: { deadlines: DEADLINE_SCOPE_ITEMS, viewer: OLLY, roster: [OLLY, MAX] } },
  { name: 'an operative with their ids already worked out', input: { deadlines: DEADLINE_SCOPE_ITEMS, viewer: { id: 'u-olly', role: 'operative' }, viewerIds: ['U-OLLY'] } },
  { name: 'an operative with nothing assigned', input: { deadlines: DEADLINE_SCOPE_ITEMS, viewer: { id: 'u-new', role: 'operative' }, roster: [OLLY, MAX] } },
  { name: 'a manager sees every deadline', input: { deadlines: DEADLINE_SCOPE_ITEMS, viewer: MAX, roster: [OLLY, MAX] } },
  { name: 'an admin with a stray operative-mode flag sees every deadline', input: { deadlines: DEADLINE_SCOPE_ITEMS, viewer: { id: 'u-ann', role: 'admin', permissions: { adminAccess: true, operativeMode: true } }, roster: [] } },
]

const entry = (type: string, atMs: number | null) => ({ id: `H-${type}`, type, atMs, author: 'Max' })
export const DEADLINE_CREATED_CASES: ReadonlyArray<{ name: string; history: unknown[] | null }> = [
  { name: 'the created entry of a newest-first history', history: [entry('progress', Date.UTC(2026, 10, 10, 9)), entry('assigned', Date.UTC(2026, 10, 2, 8, 30)), entry('created', Date.UTC(2026, 10, 2, 8, 30))] },
  { name: 'no created entry', history: [entry('progress', Date.UTC(2026, 10, 10, 9))] },
  { name: 'a created entry with no time', history: [entry('created', null)] },
  { name: 'no history', history: null },
]

export function leaveRowsAndDeadlineCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], expected: unknown) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: expected ?? null }))

  const { users, operatives, userIdAliases, projects } = LEAVE_ROWS_ORGANISATION
  push('leavePeopleFrom', 'admin, manager, operative, ghost, two logins, pending invite, placeholder row', [users, operatives, userIdAliases], leavePeopleFrom(users, operatives, userIdAliases))
  for (const { name, input } of LEAVE_ROWS_CASES) push('leaveCoverageRowsForDays', name, [input], leaveCoverageRowsForDays(input as never))
  for (const [name, booking] of [
    ['office', { locationType: 'office' }],
    ['working from home', { locationType: 'working_from_home' }],
    ['site survey', { locationType: 'site_survey' }],
    ['a custom place', { locationType: 'custom', customLocationName: ' Yard ' }],
    ['a job in the list', { locationType: 'project', locationId: 'J1' }],
    ['a small work not in the list', { locationType: 'small_work', locationId: 'GONE' }],
  ] as const) {
    push('managerSiteBookingDisplayTitle', `${name} (job list)`, [booking, projects], managerSiteBookingDisplayTitle(booking, projects))
  }
  const titles = { J1: 'Station Rd' }
  push('managerSiteBookingDisplayTitle', 'a job (id to title)', [{ locationType: 'project', locationId: 'J1' }, titles], managerSiteBookingDisplayTitle({ locationType: 'project', locationId: 'J1' }, titles))

  for (const { name, input } of DEADLINE_SCOPE_CASES) push('scopedDeadlines', name, [input], scopedDeadlines(input))
  for (const { name, history } of DEADLINE_CREATED_CASES) push('deadlineCreatedAt', name, [history], deadlineCreatedAt(history as never))
  return out
}
