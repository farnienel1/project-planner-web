import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  deadlineCreatedAt,
  deadlineDisplay,
  leaveCoverageRowsForDays,
  leavePeopleFrom,
  managerSiteBookingDisplayTitle,
  rosterPeople,
  scopedDeadlines,
} from './index'
import { DEADLINE_SCOPE_ITEMS, LEAVE_ROWS_CASES, LEAVE_ROWS_ORGANISATION } from './leaveRowsAndDeadlines.samples'

const rowsOf = (name: string) => {
  const found = LEAVE_ROWS_CASES.find((entry) => entry.name === name)
  assert.ok(found, name)
  return leaveCoverageRowsForDays(found.input as never).map((row) => ({
    kind: row.kind,
    who: row.personKey,
    dayKey: row.dayKey,
    message: row.message,
    clashes: row.clashes.map((clash) => clash.bookingId),
    missingHours: row.missingHours,
  }))
}

test('P166: a confirmed booking on a leave day is a clash that names the job; a cancelled one is not', () => {
  const rows = rowsOf('a confirmed booking on a leave day')
  assert.equal(rows.length, 1)
  assert.deepEqual([rows[0].kind, rows[0].who, rows[0].clashes], ['leave_clash', 'u-olly', ['B1']])
  assert.match(rows[0].message, /C123 Station Rd 07:30–16:00/)
  assert.deepEqual(rowsOf('a cancelled booking on a leave day'), [])
})

test('P166: half-day leave needs the other half booked, never on a bank holiday', () => {
  const rows = rowsOf('a half-day leave with nothing else booked')
  assert.deepEqual(rows.map((row) => [row.kind, row.who, row.dayKey]), [['leave_cover', 'u-olly', '2026-11-18']])
  assert.deepEqual(rowsOf('a half-day leave with the other half booked under a former invite id'), [])
  assert.deepEqual(rowsOf('a half-day leave on a bank holiday'), [])
})

test('P166: a manager office day and a small works day on leave are clashes, whatever the id letter case', () => {
  const rows = rowsOf('a manager office day and a small works day on leave')
  assert.deepEqual(rows.map((row) => [row.kind, row.who, row.clashes[0]]), [['leave_clash', 'u-max', 'M1'], ['leave_clash', 'u-max', 'M2']])
  assert.match(rows[0].message, /Office 07:30–16:00/)
  assert.match(rows[1].message, /SW7 Mill Lane 07:30–16:00/)
})

test('P166: manager site bookings are read by person and date only (they store no status)', () => {
  const found = LEAVE_ROWS_CASES.find((entry) => entry.name === 'a manager office day and a small works day on leave')!
  const input = found.input as { managerSiteBookings: object[] }
  const withStatus = { ...found.input, managerSiteBookings: input.managerSiteBookings.map((row) => ({ ...row, status: 'Cancelled' })) }
  assert.deepEqual(leaveCoverageRowsForDays(withStatus as never), leaveCoverageRowsForDays(found.input as never))
})

test('P166: two accounts with the same email are one person', () => {
  // Leave on the folded-away login; the uncovered half is booked and Tuesday clashes, both under another login.
  const rows = rowsOf('two accounts with the same email: leave on one, booked on the other')
  assert.deepEqual(rows.map((row) => [row.kind, row.who, row.dayKey]), [['leave_clash', 'u-sam', '2026-11-17']])
  assert.match(rows[0].message, /Yard/)
  // The same through the roster fold the apps run (`rosterPeople`).
  const login = (id: string) => ({ id, email: 'sam@site.test', firstName: 'Sam', surname: 'Two', isActive: true, passwordSet: true })
  const fold = rosterPeople([login('u-sam'), login('u-sam-2')] as never) as unknown as { people: ReturnType<typeof login>[]; userIdAliases: Record<string, string> }
  assert.equal(fold.people.length, 1)
  const people = leavePeopleFrom(fold.people, [], fold.userIdAliases)
  assert.equal(people.length, 1)
  assert.deepEqual([...new Set([people[0].userId, ...(people[0].aliasUserIds ?? [])])].sort(), ['u-sam', 'u-sam-2'])
})

test('P166: pending leave, excluded people and days outside the range give no rows', () => {
  assert.deepEqual(rowsOf('pending leave, an excluded person and a day outside the range give no rows'), [])
})

test('P166: leavePeopleFrom lists each bookable person once, and does not depend on the alias object order', () => {
  const { users, operatives, userIdAliases } = LEAVE_ROWS_ORGANISATION
  const people = leavePeopleFrom(users, operatives, userIdAliases)
  assert.deepEqual(people.map((person) => person.personKey), ['u-ann', 'u-max', 'u-olly', 'u-gil', 'u-sam', 'OP-LIST'])
  assert.deepEqual(people.find((person) => person.personKey === 'u-olly')?.operativeIds, ['OP-OLLY'])
  const reversed = Object.fromEntries(Object.entries(userIdAliases).reverse())
  assert.deepEqual(leavePeopleFrom(users, operatives, reversed), people)
  assert.equal(leavePeopleFrom([], [{ id: 'OP', firstName: null, lastName: 'Row', email: null }])[0].name, 'Row')
})

test('P166: managerSiteBookingDisplayTitle reads the job list, an id to title object or a Map the same', () => {
  const booking = { locationType: 'project', locationId: 'J1' }
  const jobs = LEAVE_ROWS_ORGANISATION.projects
  assert.equal(managerSiteBookingDisplayTitle(booking, jobs), 'C123 Station Rd')
  assert.equal(managerSiteBookingDisplayTitle(booking, { J1: 'C123 Station Rd' }), 'C123 Station Rd')
  assert.equal(managerSiteBookingDisplayTitle(booking, new Map([['J1', 'C123 Station Rd']])), 'C123 Station Rd')
  assert.equal(managerSiteBookingDisplayTitle(booking, [{ id: 'J1', jobNumber: null, siteName: 'Station Rd' }]), 'Station Rd')
  for (const none of [undefined, null, [], {}, new Map()]) {
    assert.equal(managerSiteBookingDisplayTitle(booking, none as never), 'Project')
    assert.equal(managerSiteBookingDisplayTitle({ ...booking, locationType: 'small_work' }, none as never), 'Small work')
  }
  assert.equal(managerSiteBookingDisplayTitle({ locationType: 'project', locationId: 'toString' }, {}), 'Project')
  assert.equal(managerSiteBookingDisplayTitle({ locationType: 'custom', customLocationName: '  ' }), 'Custom location')
})

const ids = (input: Parameters<typeof scopedDeadlines>[0]) => scopedDeadlines(input as never).map((item) => (item as unknown as { id: string }).id)

test('P21, P26: an operative sees only the deadlines assigned to them, a former id included, without case', () => {
  const olly = { id: 'u-olly', role: 'operative', formerUserIds: ['INVITE-OLLY'] }
  assert.deepEqual(ids({ deadlines: DEADLINE_SCOPE_ITEMS, viewer: olly, roster: [olly] }), ['D-1', 'D-2'])
  assert.deepEqual(ids({ deadlines: DEADLINE_SCOPE_ITEMS, viewer: { id: 'u-olly', role: 'operative' }, roster: [] }), ['D-1'])
  assert.deepEqual(ids({ deadlines: DEADLINE_SCOPE_ITEMS, viewer: olly, viewerIds: [' U-OLLY ', 'invite-olly'] }), ['D-1', 'D-2'])
  assert.deepEqual(ids({ deadlines: DEADLINE_SCOPE_ITEMS, viewer: { id: 'u-new', role: 'operative' }, viewerIds: [] }), [])
  // A ghost's or a second login's id reaches them through the roster (same email).
  const twin = { id: 'u-max', email: 'olly@site.test' }
  assert.deepEqual(ids({ deadlines: DEADLINE_SCOPE_ITEMS, viewer: { ...olly, email: 'Olly@site.test' }, roster: [twin] }), ['D-1', 'D-2', 'D-3'])
})

test('P21, P26: a manager, an admin and a person with no level flag see every deadline', () => {
  const all = ['D-1', 'D-2', 'D-3', 'D-4']
  for (const viewer of [
    { id: 'u-max', role: 'manager' },
    { id: 'u-old' },
    { id: 'u-ann', role: 'admin', permissions: { adminAccess: true, operativeMode: true } },
    null,
  ])
    assert.deepEqual(ids({ deadlines: DEADLINE_SCOPE_ITEMS, viewer, roster: [], viewerIds: ['u-olly'] }), all)
  assert.deepEqual(ids({ deadlines: null, viewer: null }), [])
})

test('P26: deadlineCreatedAt reads the created entry in either shape, else null', () => {
  const at = Date.UTC(2026, 10, 2, 23, 30)
  assert.equal(deadlineCreatedAt([{ type: 'progress', atMs: at + 5 }, { type: 'created', atMs: at }]), '2026-11-02T23:30:00.000Z')
  assert.equal(deadlineCreatedAt([{ kind: { type: 'created' }, at: new Date(at) }]), '2026-11-02T23:30:00.000Z')
  for (const none of [null, undefined, [], [{ type: 'progress', atMs: at }], [{ type: 'created', atMs: null }], [{ kind: { type: 'created' }, at: new Date(NaN) }], [null]])
    assert.equal(deadlineCreatedAt(none as never), null)
})

test('P26: a deadline with no start date gets its pace from the created date, on the organisation day', () => {
  const now = Date.UTC(2026, 10, 7, 12)
  const base = { status: 'inProgress', progress: 0.1, due: '2026-11-12' }
  const history = [{ type: 'created', atMs: Date.UTC(2026, 10, 2, 9) }]
  const shown = deadlineDisplay({ ...base, start: null, createdAt: deadlineCreatedAt(history) }, now, 'Europe/London')
  assert.deepEqual([shown.expectedPercent, shown.status, shown.paceText], [50, 'behindPace', '10% · expected 50%'])
  const none = deadlineDisplay({ ...base, start: null, createdAt: deadlineCreatedAt([]) }, now, 'Europe/London')
  assert.deepEqual([none.expectedPercent, none.status], [null, 'onTrack'])
  // 23:30 UTC on 2 Nov is 3 Nov in Auckland: the ISO moment is read in the organisation's zone, as the stored date was.
  const late = [{ type: 'created', atMs: Date.UTC(2026, 10, 2, 23, 30) }]
  const auckland = (createdAt: unknown) => deadlineDisplay({ ...base, start: null, createdAt }, now, 'Pacific/Auckland').expectedPercent
  assert.equal(auckland(deadlineCreatedAt(late)), auckland(new Date(late[0].atMs)))
})
