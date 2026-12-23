/**
 * Rulebook 1.144.0 (P20, P32, P74, P75, P218): web shows and writes what it did at 1.143.0, except the owner's answers
 * of 23 Dec built in 1.160.0, each listed in its test.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import * as f from './r1144Golden.fixtures.ts'
import { leaveDayClass } from '@/components/annual-leave/leaveDayClass'
import { ownLeaveLists } from '@/lib/annualLeave/ownLeaveLists'
import { annualLeaveTeamFilter, annualLeaveTeamTrades, holidayCancellationRequested, leaveRowStatus, type LeaveDayKind } from '@/lib/canonical'
import { subcontractorBookingPeopleWriteFields as people } from '@/lib/subcontractors/bookingPeople'
import type { HolidayBooking } from '@/types'

const golden = JSON.parse(readFileSync(new URL('./r1144Golden.json', import.meta.url), 'utf8'))

type ActiveRow = { id: string; displayName: string; subtitle: string; bookingCount: number; days?: number; totalHours: number; dayRows: { id: string; date: string; hours: number }[] }

test('Active users: only the rows the owner answered changed', () => {
  const was = new Map((golden.activeUsers as ActiveRow[]).map((row) => [row.id, row]))
  const now = new Map((f.activeUsersRecord() as ActiveRow[]).map((row) => [row.id, row]))
  const same = ['sub-sub-2', 'op-u-noname', 'staff-u-pat', 'sub-sub-1', 'op-op-solo']
  for (const id of same) {
    const row = now.get(id)
    // 1.160.0: the row also says how many different days were booked.
    assert.equal(row?.days, new Set(row?.dayRows.map((day) => String(day.date).slice(0, 10))).size, id)
    assert.deepEqual({ ...row, days: undefined }, { ...was.get(id), days: undefined }, id)
  }
  // One row for Ada (labour and manager schedule); her Saturday 08:00–13:00 is priced by the weekend rule.
  assert.deepEqual([was.get('op-op-ada')?.totalHours, was.get('staff-u-ada')?.totalHours], [31, 8])
  const ada = now.get('op-u-ada')
  assert.deepEqual(ada?.dayRows.map((row) => [row.id, Math.round(row.hours * 100) / 100]), [['m5', 8], ['b4', 7.27], ['b2', 11], ['b10', 3], ['b3', 4], ['b1', 8]])
  // People and firms nobody finds are listed, as the tile already counted them.
  assert.equal(was.get('staff-gone')?.displayName, 'Staff member')
  const named = ['staff-gone', 'op-nobody', 'sub-missing'].map((id) => [now.get(id)?.displayName, now.get(id)?.subtitle])
  assert.deepEqual(named, [['Unknown person · GONE', 'Not linked to a person'], ['Unknown person · NOBODY', 'Not linked to a person'], ['Subcontractor', 'Subcontractor']])
  assert.equal(now.size, same.length + 1 + named.length)
})

test('Active users: only managers of the job gain the screen (321 cases)', () => {
  assert.equal(Object.keys(golden.canView).length, 321)
  const now = f.canViewRecord()
  const changed = Object.keys(now).filter((key) => now[key] !== golden.canView[key])
  assert.ok(changed.every((key) => now[key]), 'nobody loses it')
  // Linked by a Managers row without the stored manager switch, or only by their account (`norow`).
  assert.deepEqual(changed, [
    'assigned|manager|false|0', 'assigned||false|0', 'assigned2|manager|false|0', 'assigned2||false|0',
    'norow|manager|false|0', 'norow|manager|false|2', 'norow||false|0', 'norow||false|2',
  ])
})

test('Edit booking slot: the same chips, the same one selected', () => {
  assert.deepEqual(f.editSlotRecord(), (golden.editSlot as Record<string, unknown>[]).map((row) => Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'saves'))))
})

test('Sub contractor booking people: a loaded firm writes what both forms wrote before', () => {
  for (const picks of f.CONTACT_PICKS) {
    const now = people(picks, f.FIRM)
    assert.deepEqual(people([], f.FIRM), f.wasCreateFormPeople(f.FIRM, new Set(picks), true))
    // 1.160.0: a contact is matched without letter case (§1); every other pick is as before.
    if (picks.every((id) => f.FIRM.contacts.some((row) => row.id === id) || !f.FIRM.contacts.some((row) => row.id.toLowerCase() === id.toLowerCase()))) {
      assert.deepEqual(now, f.wasEditSheetPeople(f.FIRM, picks))
      assert.deepEqual(now, f.wasCreateFormPeople(f.FIRM, new Set(picks), false))
    }
    // Before the firm loads the names were cleared; an edit now leaves them.
    if (picks.length > 0) assert.deepEqual(people(picks, null, { bookedContactIds: [...picks].reverse() }), {})
  }
})

test('My leave: the same lists, in the same order, with the same words', () => {
  const booking = (id: string, start: string, end: string, status: string, extra: object = {}) =>
    ({ id, status, startDate: new Date(`${start}T00:00:00Z`), endDate: new Date(`${end}T00:00:00Z`), timeSlot: 'FULL DAY', ...extra }) as unknown as HolidayBooking
  const rows = [
    booking('late', '2027-01-05', '2027-01-08', 'approved'),
    booking('today', '2026-12-21', '2026-12-21', 'pending', { timeSlot: 'AM' }),
    booking('running', '2026-12-17', '2026-12-22', 'approved', { cancellationRequestedAt: new Date() }),
    booking('over', '2026-12-01', '2026-12-04', 'approved'),
    booking('old-request', '2026-11-02', '2026-11-02', 'pending'),
    booking('asked-by-only', '2026-11-03', '2026-11-03', 'approved', { cancellationRequestedByUserId: 'u' }),
    booking('declined-old', '2026-12-10', '2026-12-10', 'rejected'),
    booking('declined-late', '2027-02-01', '2027-02-02', 'rejected'),
    booking('declined-soon', '2026-12-23', '2026-12-23', 'rejected'),
    booking('same-day-pm', '2027-01-05', '2027-01-05', 'pending', { timeSlot: 'PM' }),
    // The leave store always hands leave over latest start first (`holidayStore.ts`), so both sides get it that way.
  ].sort((a, b) => b.startDate.getTime() - a.startDate.getTime())
  const was = f.wasLeaveLists(rows as never, new Date('2026-12-21T00:00:00Z'), holidayCancellationRequested as never)
  const lists = ownLeaveLists(rows, 'Europe/London', new Date('2026-12-21T09:00:00Z'))
  assert.deepEqual(lists.months.flatMap((month) => month.rows.map((row) => row.id)), was.upcoming)
  assert.deepEqual(lists.months.map((month) => [month.label, month.daysText]), [['December 2026', '4.5 days'], ['January 2027', '4.5 days']])
  // 1.160.0: requests are newest first (they were in stored order).
  assert.deepEqual([...lists.awaiting.map((row) => row.id)].sort(), [...was.awaiting].sort())
  assert.deepEqual(lists.awaiting.map((row) => row.id), ['same-day-pm', 'today', 'running', 'asked-by-only', 'old-request'])
  assert.deepEqual(lists.declined.map((row) => row.id), was.declined)
  for (const row of rows) assert.equal(leaveRowStatus(row).text, f.wasStatusLabel(row, holidayCancellationRequested(row)))
})

test('Team list: the same search, trades and orders', () => {
  const person = (id: string, first: string, last: string, tradeLabel: string, subtitle: string) => ({ id, displayName: `${first} ${last}`.trim(), subtitle, tradeLabel, firstNameSort: first, surnameSort: last })
  const people = [
    person('1', 'zoe', 'Adams', 'Plumber', 'zoe@site.test'),
    person('2', 'Ann', 'smith', 'General', 'Operative'),
    person('3', 'bob', 'Smith', 'plumber', 'bob@site.test'),
    person('4', 'Ann', 'Brown', 'Management', 'Manager'),
    person('5', 'Cy', '', '', ''),
  ]
  assert.deepEqual(annualLeaveTeamTrades(people), f.wasTradeChoices(people))
  for (const trade of ['', 'Plumber', 'General', 'none']) {
    for (const search of ['', '  ANN ', 'smith', 'site.test', 'plumb', 'zz']) {
      for (const sort of ['firstName', 'surname', 'trade'] as const) {
        assert.deepEqual(annualLeaveTeamFilter({ people, search, trade, sort }).map((row) => row.id), f.wasTeamRows(people, trade, search, sort))
      }
    }
  }
})

test('Leave calendar: every day has the same colours', () => {
  const kinds: LeaveDayKind[] = ['none', 'approvedFull', 'approvedHalf', 'pendingFull', 'pendingHalf']
  let cases = 0
  for (const kind of kinds) {
    for (const teamCount of [undefined, 0, 1, 2, 5]) {
      for (let bits = 0; bits < 256; bits += 1) {
        const on = (bit: number) => Boolean(bits & (1 << bit))
        const opts = { inMonth: on(0), todayDay: on(1), weekend: on(2), bankHoliday: on(3), teamPending: on(4), teamSelected: on(5), teamCount }
        const was = f.wasDayStyles(kind, { ...opts, isSelected: on(6), isMultiSelected: on(7) })
        assert.equal(leaveDayClass({ kind, ...opts, selected: on(6) || on(7) }).trim(), was.trim())
        cases += 1
      }
    }
  }
  assert.equal(cases, 6400)
})
