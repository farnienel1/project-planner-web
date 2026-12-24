/** Rulebook 1.152.0 (P482, P20, P500): the annual leave lists as the phones lay them out, Team, and the notices. */
import assert from 'node:assert/strict'
import test from 'node:test'
import * as R from './index.ts'

const zone = 'Europe/London'
const leave = (id: string, startDayKey: string, endDayKey: string | null, status = 'approved', extra: object = {}) => ({ id, startDayKey, endDayKey, status, timeSlot: 'FULL DAY', ...extra })
const lists = (records: ReturnType<typeof leave>[], extra: object = {}) =>
  R.leavePhoneLists({ records, todayDayKey: '2026-12-08', timeZone: zone, selfBooks: false, ...extra })

test('P482 upcoming: one row per record, earliest first, never joined, each with its own button (1.160.0)', () => {
  const { upcoming } = lists([
    leave('late', '2026-12-21', '2026-12-22'),
    leave('b', '2026-12-10', '2026-12-10'),
    leave('a', '2026-12-08', '2026-12-09'),
    leave('gap', '2026-12-14', '2026-12-14'),
    leave('pending', '2026-12-15', '2026-12-15', 'pending'),
    leave('am1', '2026-12-16', '2026-12-16', 'pending', { timeSlot: 'AM' }),
    leave('am2', '2026-12-17', '2026-12-17', 'pending', { timeSlot: 'morning' }),
    leave('asked', '2026-12-23', '2026-12-23', 'approved', { cancellationRequestedByUserId: 'u1' }),
    leave('declined', '2026-12-29', '2026-12-29', 'rejected'),
    leave('over', '2026-12-04', '2026-12-07'),
    leave('running', '2026-12-05', '2026-12-08'),
  ])
  assert.deepEqual(
    upcoming.rows.map((row) => [row.recordIds.join('+'), row.title, row.days, row.statusText, row.actionText, row.waitingText]),
    [
      ['running', 'Sat 5 Dec – Tue 8 Dec · 2 days', 2, 'Approved', 'Request cancellation', ''],
      ['a', 'Tue 8 Dec – Wed 9 Dec · 2 days', 2, 'Approved', 'Request cancellation', ''],
      ['b', 'Thu 10 Dec', 1, 'Approved', 'Request cancellation', ''],
      ['gap', 'Mon 14 Dec', 1, 'Approved', 'Request cancellation', ''],
      ['pending', 'Tue 15 Dec', 1, 'Pending approval', '', ''],
      ['am1', 'Wed 16 Dec · AM', 0.5, 'Pending approval', '', ''],
      ['am2', 'Thu 17 Dec · AM', 0.5, 'Pending approval', '', ''],
      ['late', 'Mon 21 Dec – Tue 22 Dec · 2 days', 2, 'Approved', 'Request cancellation', ''],
      ['asked', 'Wed 23 Dec', 1, 'Cancellation requested', '', 'Cancellation pending manager approval'],
    ]
  )
})

test('P482 upcoming: two days running stay two rows, the clock changes and the year end included; one half day names its half', () => {
  for (const [from, next] of [['2026-03-28', '2026-03-29'], ['2026-10-24', '2026-10-25'], ['2026-12-31', '2027-01-01']]) {
    const { upcoming } = lists([leave('a', from, from), leave('b', next, next)], { todayDayKey: '2026-01-01' })
    assert.deepEqual(upcoming.rows.map((row) => row.recordIds), [['a'], ['b']])
  }
  const half = lists([leave('a', '2026-12-09', null, 'approved', { timeSlot: 'PM' })]).upcoming.rows[0]
  assert.deepEqual([half.title, half.days, half.slotText], ['Wed 9 Dec · PM', 0.5, 'PM'])
})

test('P482 requests: pending and cancellations whatever the date, declined ones not over; latest first, no button', () => {
  const { requests } = lists(
    [
      leave('old-pending', '2026-11-02', '2026-11-02', 'pending'),
      leave('old-declined', '2026-12-07', '2026-12-07', 'rejected', { decisionNote: 'x' }),
      leave('declined', '2026-12-08', '2026-12-08', 'declined', { decisionNote: ' Too busy ' }),
      leave('asked', '2026-12-09', '2026-12-11', 'approved', { cancellationRequestedAt: 5 }),
      leave('booked', '2026-12-14', '2026-12-14'),
    ],
    { selfBooks: true }
  )
  assert.deepEqual(requests.rows.map((row) => [row.id, row.statusText, row.tone, row.action, row.noteText]), [
    ['asked', 'Cancellation requested', 'green', 'none', ''],
    ['declined', 'Rejected', 'red', 'none', 'Manager note: Too busy'],
    ['old-pending', 'Pending approval', 'amber', 'none', ''],
  ])
  const own = lists([leave('booked', '2026-12-14', '2026-12-14')], { selfBooks: true }).upcoming.rows[0]
  assert.deepEqual([own.action, own.actionText], ['remove', 'Remove'])
})

test('P482: lists are the same whatever order the records arrive in, and never change them', () => {
  const records = Array.from({ length: 30 }, (_, i) => {
    const day = `2026-12-${String(8 + ((i * 7) % 23)).padStart(2, '0')}`
    return leave(`r${i}`, day, day, i % 3 ? 'approved' : 'pending', { startMs: i })
  })
  const before = JSON.stringify(records)
  const expected = lists(records)
  assert.deepEqual(lists([...records].reverse()), expected)
  assert.equal(JSON.stringify(records), before)
  assert.deepEqual(expected.upcoming.rows.flatMap((row) => row.recordIds).sort(), records.map((row) => row.id).sort())
})

test('P482 a person’s leave page: booked, pending and upcoming booked', () => {
  const page = R.leavePersonPageLists({
    records: [
      leave('past', '2026-10-05', '2026-10-05'),
      leave('next', '2026-12-10', '2026-12-10'),
      leave('later', '2026-12-14', '2026-12-14'),
      leave('asked', '2026-12-15', '2026-12-15', 'approved', { cancellationRequested: true }),
      leave('wait', '2026-12-16', '2026-12-16', 'pending'),
      leave('no', '2026-12-17', '2026-12-17', 'rejected'),
    ],
    todayDayKey: '2026-12-08',
    timeZone: zone,
  })
  assert.deepEqual(
    [page.booked, page.pending, page.upcomingBooked].map((list) => [list.title, list.rows.map((row) => row.id).join()]),
    [
      ['Booked annual leave', 'asked,later,next,past'],
      ['Pending requests', 'wait'],
      ['Upcoming booked annual leave', 'next,later'],
    ]
  )
})

test('P20 Team’s figures and "Remaining after"', () => {
  const hero = R.teamLeaveHero({ awayTodayCount: 2, soonCount: 3, requestsWaiting: 1, peopleCount: 8, takenDays: [10.5, null, 4, undefined, NaN], leaveYearLabel: 'Apr 2026 – Mar 2027' })
  assert.deepEqual([hero.eyebrow, hero.awayToday, hero.ringFraction, hero.soonText], ['TEAM · Apr 2026 – Mar 2027', '2', 0.25, '3 soon'])
  assert.deepEqual(hero.tiles.map((tile) => [tile.label, tile.value]), [['Requests waiting', '1'], ['People', '8'], ['Days booked', '14.5']])
  const empty = R.teamLeaveHero({ awayTodayCount: 0, soonCount: 0, requestsWaiting: 0, peopleCount: 0, takenDays: [] })
  assert.deepEqual([empty.eyebrow, empty.ringFraction, empty.tiles[2].value], ['TEAM · This leave year', 0, '0'])
  const after = (extra: object) => R.leaveRemainingAfterText({ hasAllowance: true, remaining: 12, allowance: 25, days: 2, cancellationRequested: false, ...extra })
  assert.equal(after({}), 'Remaining after: 12 of 25')
  assert.equal(after({ cancellationRequested: true, days: 0.5 }), 'Remaining after: 12.5 of 25')
  assert.equal(after({ hasAllowance: false }), '')
  assert.equal(after({ remaining: null }), '')
})

test('P20 a Team row reads exactly as web’s own code did before the move (every mix of fields)', () => {
  type Row = Record<string, unknown>
  const s = (value: unknown) => (value ?? '') as string
  const oldTrade = (op: Row) => s(op.tradeTypeCustom).trim() || s(op.tradeTypePreset).trim() || 'General'
  const oldRow = (user: Row | null, op: Row | null) => {
    if (!user) {
      return {
        displayName: R.personSignatureName({ firstName: s(op!.firstName), surname: s(op!.lastName), email: s(op!.email) }),
        subtitle: `Operative · ${op!.email || 'No email'}`,
        tradeLabel: oldTrade(op!),
        firstNameSort: op!.firstName,
        surnameSort: op!.lastName,
      }
    }
    const flags = user.permissions as Row
    const display = R.personSignatureName(user as never)
    const parts = display.split(/\s+/).filter(Boolean)
    const names = op?.firstName ? [op.firstName, op.lastName] : parts.length >= 2 ? [parts[0], parts[parts.length - 1]] : [display, display]
    let role = 'Team member'
    if (flags.operativeMode || user.role === 'operative') role = 'Operative'
    else if (flags.adminAccess || user.role === 'admin' || user.isSuperAdmin) role = 'Admin'
    else if (flags.manager) role = 'Manager'
    return {
      displayName: display,
      subtitle: `${role} · ${user.email || R.ghostBadgeLabel(user as never)}`,
      tradeLabel: op ? oldTrade(op) : flags.manager ? 'Management' : oldTrade(user),
      firstNameSort: names[0],
      surnameSort: names[1],
    }
  }
  let seed = 7
  const pick = <T,>(values: readonly T[]): T => values[(seed = (seed * 48271) % 2147483647) % values.length]
  for (let i = 0; i < 4000; i++) {
    const user = pick([0, 1, 1, 1])
      ? {
          firstName: pick(['Sam', '', 'Mary Ann ', ' Jo']), surname: pick(['Lee', '', 'van der Berg']), email: pick(['a@b.com', '']), role: pick(['operative', 'admin', 'manager', undefined]),
          isSuperAdmin: pick([true, false, undefined]), ghost: pick([true, false]), tradeTypePreset: pick(['Electrician', ' ', undefined]), tradeTypeCustom: pick(['Rigger', '', undefined]),
          permissions: { operativeMode: pick([true, false]), adminAccess: pick([true, false]), manager: pick([true, false]) },
        }
      : null
    const operative = !user || pick([0, 1])
      ? { firstName: pick(['Samuel', '']), lastName: pick(['Lees', '']), email: pick(['a@b.com', '']), tradeTypePreset: pick(['Plumber', undefined]), tradeTypeCustom: pick(['', ' Fixer ']) }
      : null
    assert.deepEqual(R.annualLeaveTeamPersonRow({ user, operative }), oldRow(user, operative), JSON.stringify({ user, operative }))
  }
})

test('P500: leave of a list row with no account tells nobody, once the people have loaded', () => {
  const roster = [{ id: 'u1', email: 'a@b.com' }, { id: 'mgr', email: 'm@b.com' }]
  assert.deepEqual(R.holidayDecisionRecipients('op-row-9', 'mgr', roster), [])
  assert.deepEqual(R.holidayDecisionRecipients({ id: 'op-row-9', email: 'none@b.com' }, 'mgr', roster), [])
  assert.deepEqual(R.holidayDecisionRecipients('U1', 'mgr', roster), ['u1'])
})

test('P500: leave notices name the person by record: name, else email, else the notice’s own word', () => {
  const base = { holidayId: 'h1', recipientUserId: 'u1', startDayKey: '2026-12-08', endDayKey: '2026-12-08', timeSlot: 'FULL DAY' }
  const booked = (bookedBy: object | null) => R.holidayBookedForYouNotice({ ...base, bookedBy })?.message.split(' booked')[0]
  const cancelled = (manager: object | null) => R.holidayCancelledByManagerNotice({ ...base, manager })?.message.split(' has cancelled')[0]
  const decided = (decidedBy: object | null) => R.holidayDecisionNotice({ ...base, kind: 'approved', decidedBy })?.message.split(' approved')[0]
  assert.deepEqual([booked, cancelled, decided].map((say) => say({ firstName: 'Pat', surname: 'Lee' })), ['Pat Lee', 'Pat Lee', 'Pat Lee'])
  assert.deepEqual([booked, cancelled, decided].map((say) => say({ firstName: ' ', email: 'pat@x.com' })), ['pat@x.com', 'pat@x.com', 'pat@x.com'])
  assert.deepEqual([booked, cancelled, decided].map((say) => say({ email: '' })), ['Your manager', 'Manager', 'Manager'])
  assert.deepEqual([booked, cancelled, decided].map((say) => say(null)), ['Your manager', 'Manager', 'Manager'])
  assert.equal(R.holidayBookedForYouNotice({ ...base, bookedByName: 'Someone' })?.message, 'Your manager booked your annual leave for 8 Dec 2026 (FULL DAY). Tap to view your annual leave.')
})

test('P20: a person’s requests are latest start first, whatever order the records come in', () => {
  // As `parseHolidayDocument` gives them: no startMs. Two on one day keep the order given.
  const records = [
    leave('mar', '2027-03-01', '2027-03-02', 'pending'),
    leave('jan', '2027-01-04', '2027-01-04', 'pending'),
    leave('may-1', '2027-05-04', '2027-05-04', 'pending'),
    leave('may-2', '2027-05-04', '2027-05-04', 'pending'),
    leave('past', '2026-11-02', '2026-11-02', 'approved', { cancellationRequested: true }),
  ]
  const ids = (input: typeof records) => R.leaveRowsForPerson({ records: input, todayDayKey: '2026-12-23', timeZone: 'Europe/London' }).requests.map((row) => row.id)
  assert.deepEqual(ids(records), ['may-1', 'may-2', 'mar', 'jan', 'past'])
  // Web hands them over latest first already, so its list does not change.
  assert.deepEqual(ids(['may-1', 'may-2', 'mar', 'jan', 'past'].map((id) => records.find((record) => record.id === id)!)), ['may-1', 'may-2', 'mar', 'jan', 'past'])
})
