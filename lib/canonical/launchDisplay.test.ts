/** Rulebook 1.144.0 (Android launch P20, P32, P74, P75, P218). */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createContext, runInContext } from 'node:vm'
import * as R from './index.ts'

const zone = 'Europe/London'
const leave = (id: string, startDayKey: string, endDayKey: string, status = 'approved', extra: object = {}) => ({ id, startDayKey, endDayKey, status, timeSlot: 'FULL DAY', ...extra })

test('P20 leaveRowsForPerson: titles, days without weekends and bank holidays, months across a year end', () => {
  const rows = R.leaveRowsForPerson({
    records: [
      leave('a', '2026-12-24', '2026-12-29', 'approved'),
      leave('b', '2027-01-04', '2027-01-04', 'pending', { timeSlot: 'AM' }),
      leave('c', '2026-12-24', '2026-12-24', 'approved', { timeSlot: 'PM', cancellationRequested: true, startMs: -1 }),
      leave('d', '2026-12-23', '2026-12-23', 'denied'),
    ],
    todayDayKey: '2026-12-23',
    timeZone: zone,
    nonWorkingDayKeys: ['2026-12-25', '2026-12-28'],
  })
  assert.deepEqual(rows.upcoming.map((row) => [row.id, row.title, row.slotText, row.statusText, row.tone]), [
    ['c', 'Thu 24 Dec', 'PM', 'Cancellation pending', 'amber'],
    ['a', 'Thu 24 Dec – Tue 29 Dec · 2 days', 'Full day', 'Approved', 'green'],
    ['b', 'Mon 4 Jan', 'AM', 'Awaiting approval', 'amber'],
  ])
  assert.deepEqual(rows.months.map(({ label, daysText, rowIds }) => [label, daysText, rowIds]), [
    ['December 2026', '2.5 days', ['c', 'a']],
    ['January 2027', '0.5 days', ['b']],
  ])
  assert.deepEqual(rows.requests.map((row) => row.id), ['b', 'c'])
  assert.deepEqual(rows.declined.map((row) => [row.id, row.statusText, row.tone]), [['d', 'Declined', 'red']])
  assert.equal(R.leaveSpanText(leave('x', '2026-09-01', '2026-09-02')), 'Tue 1 Sept – Wed 2 Sept')
})

test('P20 teamLeaveSoon: today to 14 days ahead, each person once under every id, pending never', () => {
  const people = [
    { id: 'U-1', formerUserIds: ['old-1'] },
    { id: 'u-2', email: 'two@site.test' },
    { id: 'op-3', operativeId: 'OP-3' },
    { id: 'u-4' },
    { id: 'u-5' },
  ]
  const soon = R.teamLeaveSoon({
    records: [
      leave('a', '2026-12-21', '2026-12-21', 'approved', { userId: 'OLD-1', cancellationRequested: true }),
      leave('b', '2027-01-04', '2027-01-04', 'approved', { userId: 'Two@site.test' }),
      leave('c', '2026-12-28', '2026-12-28', 'approved', { operativeId: 'op-3' }),
      leave('d', '2026-12-22', '2026-12-22', 'pending', { userId: 'u-4' }),
      leave('e', '2027-01-05', '2027-01-05', 'approved', { userId: 'u-5' }),
    ],
    people,
    todayDayKey: '2026-12-21',
    timeZone: zone,
  })
  assert.deepEqual(soon, { awayTodayIds: ['U-1'], soonIds: ['U-1', 'u-2', 'op-3'], awayTodayCount: 1, soonCount: 3, soonText: '3 soon' })
})

test('P20 teamLeaveSoon: an approved day under a pending one still counts as away', () => {
  const records = [leave('a', '2026-12-21', '2026-12-21', 'approved', { userId: 'u' }), leave('p', '2026-12-21', '2026-12-21', 'pending', { userId: 'u' })]
  assert.equal(R.teamLeaveSoon({ records, people: [{ id: 'u' }], todayDayKey: '2026-12-21' }).awayTodayCount, 1)
})

test('P20 leaveAlsoOff: people with the same line manager and approved leave on a shared leave day', () => {
  const lead = { id: 'boss', isActive: true, role: { isManager: true } }
  const person = (id: string, name: string, manager = 'boss') => ({ id, name, isActive: true, assignedManagerUserId: manager })
  const people = [person('ann', 'Ann Lee'), person('zed', 'zed Hall'), person('bob', 'Bob Fox'), person('cy', 'Cy Orr', 'other-boss')]
  const roster = [lead, { ...lead, id: 'other-boss' }, ...people]
  const teamRecords = [
    leave('1', '2026-12-10', '2026-12-10', 'approved', { userId: 'ZED' }),
    leave('2', '2026-12-11', '2026-12-14', 'approved', { userId: 'bob', cancellationRequested: true }),
    leave('3', '2026-12-10', '2026-12-10', 'approved', { userId: 'cy' }),
    leave('4', '2026-12-10', '2026-12-10', 'approved', { userId: 'ann' }),
  ]
  const ask = (record: ReturnType<typeof leave>) => R.leaveAlsoOff({ record: record as never, teamRecords: teamRecords as never, people, roster, timeZone: zone })
  assert.deepEqual(ask(leave('r', '2026-12-09', '2026-12-11', 'pending', { userId: 'ann' })), { names: ['Bob Fox', 'zed Hall'], text: 'Also off: Bob Fox, zed Hall' })
  // Bob is off 11 and 14 December; a request over the weekend between shares no leave day.
  assert.deepEqual(ask(leave('r', '2026-12-12', '2026-12-13', 'pending', { userId: 'ann' })).names, [])
  assert.deepEqual(ask(leave('r', '2026-12-10', '2026-12-10', 'approved', { userId: 'ann', cancellationRequested: true })).names, [])
})

test('P20 calendar colours', () => {
  assert.equal(R.leaveCalendarDayColour({ kind: 'approvedFull', bankHoliday: true }), 'bankHoliday')
  assert.equal(R.leaveCalendarDayColour({ teamCount: 3, teamPending: true, bankHoliday: true }), 'teamManyPending')
  assert.equal(R.leaveCalendarDayColour({ weekend: true }), 'weekend')
  const colour = (status: string, timeSlot: string) => R.leaveRecordColour({ startDayKey: '2026-12-12', endDayKey: '2026-12-16', status, timeSlot })
  assert.deepEqual([colour('approved', 'FULL DAY'), colour('approved', 'AM'), colour('pending', 'PM'), colour('rejected', 'PM')], ['approvedFull', 'approvedHalf', 'pending', 'none'])
})

const labour = (id: string, operativeId: string, dayKey: string, extra: object = {}) => ({ id, operativeId, projectId: 'J', status: 'Confirmed', date: `${dayKey}T00:00:00Z`, timeSlot: 'FULL DAY', ...extra })
const users = [
  { id: 'u-1', firstName: 'Jo', surname: 'Hall', email: 'jo@site.test', formerUserIds: ['old-1'], sameEmailUserIds: ['twin-1'], permissions: { manager: true } },
]

test('P32 jobActiveUsers: one person under every id, their own day policy, overtime rate and paid hours', () => {
  const day = (over: object) => ({ ...R.DEFAULT_PAYROLL_POLICY, standardDayStart: '08:00', standardDayEnd: '16:00', breakPaid: true, ...over })
  const result = R.jobActiveUsers({
    job: { id: 'j' },
    bookings: [
      labour('a', 'OLD-1', '2026-11-16'),
      labour('b', 'op-1', '2026-11-18'),
      labour('c', 'u-1', '2026-11-18', { timeSlot: 'CUSTOM_HOURS', workStartTime: '17:00', workEndTime: '19:00', otMultiplierOverride: 2 }),
      labour('x', 'u-1', '2026-11-19', { status: 'cancelled' }),
      labour('gone', '6a9632ba-1111', '2026-11-16'),
    ],
    managerSiteBookings: [
      { id: 'm1', userId: 'u-1', locationId: 'J', locationType: 'project', date: '2026-11-20T00:00:00Z', timeSlot: 'FULL_DAY' },
      { id: 'm2', userId: 'TWIN-1', locationId: 'J', locationType: 'small_work', date: '2026-11-23T00:00:00Z', timeSlot: 'FULL_DAY' },
    ],
    roster: { users, operatives: [{ id: 'op-1', firstName: 'Jo', lastName: 'Hall', email: 'JO@site.test' }] },
    policyState: {
      current: day({ standardDayEnd: '17:00' }), prior: null, effectiveFrom: '2026-11-18', scheduled: null,
      history: [{ effectiveFrom: '1970-01-01', policy: day({}) }, { effectiveFrom: '2026-11-18', policy: day({ standardDayEnd: '17:00' }) }],
    } as never,
    timeZone: zone,
  })
  assert.deepEqual(Object.keys(result), ['people'])
  const [first, second] = result.people
  assert.deepEqual([first.kind, first.personId, first.name, first.initials, first.bookingCount, first.days, first.hours, first.hoursText, first.firstDayKey, first.lastDayKey], ['staff', 'u-1', 'Jo Hall', 'JH', 5, 4, 39, '39', '2026-11-16', '2026-11-23'])
  assert.deepEqual([first.id, first.personIds, first.unresolved], ['staff-u-1', ['OLD-1', 'op-1', 'u-1', 'TWIN-1'], false])
  assert.deepEqual(first.dayRows.map((row) => [row.bookingId, row.dayKey, row.hours, row.timeText]), [
    ['m2', '2026-11-23', 9, 'FULL DAY'],
    ['m1', '2026-11-20', 9, 'FULL DAY'],
    ['b', '2026-11-18', 9, 'FULL DAY'],
    ['c', '2026-11-18', 4, '17:00–19:00'],
    ['a', '2026-11-16', 8, 'FULL DAY'],
  ])
  assert.deepEqual([second.name, second.subtitle, second.unresolved, second.bookingCount], ['Unknown person · 6A9632BA', 'Not linked to a person', true, 1])
  // Links made from an older list, whichever id they were keyed by, still open the one row.
  for (const id of ['op-op-1', 'op-old-1', 'staff-u-1', 'staff-TWIN-1']) assert.equal(R.findJobActiveUser(result.people, id)?.id, 'staff-u-1', id)
  assert.equal(R.findJobActiveUser(result.people, 'op-else'), null)
})

test('P32 jobActiveUsers: days are the organisation zone', () => {
  const input = { job: { id: 'J' }, bookings: [labour('a', 'u-1', '2026-11-16')], managerSiteBookings: [], roster: { users, operatives: [] } }
  assert.equal(R.jobActiveUsers({ ...input, timeZone: 'America/New_York' }).people[0].firstDayKey, '2026-11-15')
  assert.equal(R.jobActiveUsers({ ...input, timeZone: 'Pacific/Auckland' }).people[0].firstDayKey, '2026-11-16')
})

test('P32 canViewJobActiveUsers', () => {
  const managers = [{ id: 'M-1', email: 'jo@site.test' }]
  const manager = { email: 'JO@site.test', role: 'manager', permissions: { manager: true } }
  assert.equal(R.canViewJobActiveUsers(manager, { managerIds: ['m-1'] }, managers), true)
  assert.equal(R.canViewJobActiveUsers(manager, { managerIds: ['m-2'] }, managers), false)
  assert.equal(R.canViewJobActiveUsers({ ...manager, role: 'operative' }, { managerIds: ['m-1'] }, managers), false)
  assert.equal(R.canViewJobActiveUsers({ role: 'admin' }, {}, []), true)
  assert.equal(R.canViewJobActiveUsers(null, {}, []), false)
})

test('P74 editSlotChoices: chips per day, the stored slot, and the times to open with', () => {
  const open = (storedTimeSlot: string | null, dayKey: string, extra: object = {}) => R.editSlotChoices({ storedTimeSlot, dayKey, timeZone: zone, policyState: R.DEFAULT_PAYROLL_POLICY, ...extra })
  const am = open('AM', '2026-11-17')
  assert.deepEqual(am.chips.map((chip) => chip.label), ['Morning (AM)', 'Full day', 'Custom hours'])
  assert.deepEqual([am.selected, am.openedTimes], ['AM', { start: '07:30', end: '12:00' }])
  assert.deepEqual(open('FULL DAY', '2026-11-17').openedTimes, { start: '07:30', end: '16:00' })
  assert.deepEqual(open('CUSTOM', '2026-11-21').chips.map((chip) => chip.value), ['CUSTOM'])
  assert.deepEqual(open('CUSTOM', '2026-11-17', { workStartTime: '22:00', workEndTime: '06:00' }).openedTimes, { start: '22:00', end: '06:00' })
  const evening = open('Evening', '2026-11-17', { workStartTime: '18:00', workEndTime: '22:00' })
  assert.deepEqual([evening.selected, evening.storedSlotKnown, evening.openedTimes], ['CUSTOM', false, { start: '18:00', end: '22:00' }])
})

test('P74 editSlotSave: words, breaks, and an unchanged Evening booking kept as stored', () => {
  const times = { workStartTime: '18:00', workEndTime: '22:00', isBreakRemoved: true }
  assert.deepEqual(R.editSlotSave({ chip: 'CUSTOM', collection: 'bookings', times }), { timeSlot: 'CUSTOM_HOURS', ...times, hoursChanged: true })
  assert.deepEqual(R.editSlotSave({ chip: 'FULL DAY', collection: 'managerSiteBookings', times }), { timeSlot: 'FULL_DAY', workStartTime: null, workEndTime: null, isBreakRemoved: false, hoursChanged: true })
  assert.equal(R.editSlotSave({ chip: 'FULL DAY', collection: 'bookings', times, fullDayBreakRemoved: true }).isBreakRemoved, true)
  assert.equal(R.editSlotSave({ chip: 'AM', collection: 'bookings', times, fullDayBreakRemoved: true }).isBreakRemoved, false)
  const stored = { collection: 'bookings' as const, timeSlot: 'Evening', workStartTime: '18:00', workEndTime: '22:00', isBreakRemoved: true }
  const openedTimes = { start: '18:00', end: '22:00' }
  assert.deepEqual(R.editSlotSave({ chip: 'CUSTOM', collection: 'bookings', times, openedTimes, stored }), { timeSlot: 'Evening', ...times, hoursChanged: false })
  assert.equal(R.editSlotSave({ chip: 'CUSTOM', collection: 'bookings', times: { ...times, workEndTime: '23:00' }, openedTimes, stored }).timeSlot, 'CUSTOM_HOURS')
  assert.equal(R.editSlotSave({ chip: 'CUSTOM', collection: 'managerSiteBookings', times, openedTimes, stored }).timeSlot, 'CUSTOM_HOURS')
})

test('P75, P218 subcontractorBookingPeopleWriteFields', () => {
  const firm = { contacts: [{ id: 'C1', name: 'Sam Steele' }, { id: 'c2', name: 'Ann Steele' }, { id: 'c3', name: ' ' }] }
  const people = R.subcontractorBookingPeopleWriteFields
  assert.deepEqual(people(['c2', 'c1', '', 'c3'], firm as never), { bookedContactIds: ['c2', 'c1', 'c3'], bookedOperativeNames: ['Sam Steele', 'Ann Steele'] })
  assert.deepEqual(people([], null), { bookedContactIds: [], bookedOperativeNames: [] })
  assert.deepEqual(people(['c1'], null), { bookedContactIds: ['c1'], bookedOperativeNames: [] })
  // An edit with the firm not loaded leaves the stored names alone.
  const stored = { bookedContactIds: ['c1'], bookedOperativeNames: ['Sam Steele'], timeSlot: 'AM' }
  assert.equal('bookedOperativeNames' in R.subcontractorBookingWriteFields(stored, { ...stored, ...people(['c1'], null, stored) }).set, false)
})

test('the packed script answers every 1.144.0 contract sample as the source does', () => {
  const context = createContext({})
  const packed = readFileSync(new URL('./dist/canonical-business.js', import.meta.url), 'utf8')
  const contract = JSON.parse(readFileSync(new URL('./cross-platform-contract.json', import.meta.url), 'utf8')) as {
    ruleCalls: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }>
  }
  const names = [
    'leaveRowsForPerson', 'teamLeaveSoon', 'leaveAlsoOff', 'leaveCalendarDayColour', 'leaveRecordColour', 'annualLeaveTeamFilter', 'annualLeaveTeamTrades',
    'jobActiveUsers', 'canViewJobActiveUsers', 'editSlotChoices', 'editSlotSave', 'subcontractorBookingPeopleWriteFields', 'resolveSubcontractorBookingPeople',
  ]
  const samples = contract.ruleCalls.filter((call) => names.includes(call.function))
  assert.deepEqual(names.filter((name) => !samples.some((call) => call.function === name)), [])
  context.calls = JSON.stringify(samples.map((call) => [call.function, call.args ?? [call.input]]))
  const answers = JSON.parse(
    runInContext(`${packed}\n;(() => { const lib = ProjectPlannerCanonical; return JSON.stringify(JSON.parse(calls).map(([name, args]) => lib[name](...args))) })()`, context) as string
  ) as unknown[]
  samples.forEach((call, index) => assert.deepEqual(answers[index], call.expected, `${call.function}: ${call.name}`))
})
