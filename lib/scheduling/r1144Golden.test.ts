/** Rulebook 1.144.0 (P20, P32, P74, P75, P218): web shows and writes exactly what it did at 1.143.0. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import * as f from './r1144Golden.fixtures.ts'
import { leaveDayClass } from '@/components/annual-leave/leaveDayClass'
import { ownLeaveLists } from '@/lib/annualLeave/ownLeaveLists'
import { annualLeaveTeamFilter, annualLeaveTeamTrades, holidayCancellationRequested, leaveRowStatus, type LeaveDayKind } from '@/lib/canonical'
import { pickedPeopleFields } from '@/lib/subcontractors/bookingPeople'
import type { HolidayBooking } from '@/types'

const golden = JSON.parse(readFileSync(new URL('./r1144Golden.json', import.meta.url), 'utf8'))

test('Active users: the same rows, hours and day rows as before the move', () => {
  assert.deepEqual(f.activeUsersRecord(), golden.activeUsers)
})

test('Active users: the same people may open the screen (321 cases)', () => {
  assert.equal(Object.keys(golden.canView).length, 321)
  assert.deepEqual(f.canViewRecord(), golden.canView)
})

test('Edit booking slot: the same chips and the same saved fields', () => {
  assert.deepEqual(f.editSlotRecord(), golden.editSlot)
})

test('Sub contractor booking people: both forms write what they wrote before', () => {
  for (const firm of [f.FIRM, null]) {
    for (const picks of f.CONTACT_PICKS) {
      assert.deepEqual(pickedPeopleFields(picks, firm), f.wasEditSheetPeople(firm, picks))
      assert.deepEqual(pickedPeopleFields(picks, firm), f.wasCreateFormPeople(firm, new Set(picks), false))
      assert.deepEqual(pickedPeopleFields([], firm), f.wasCreateFormPeople(firm, new Set(picks), true))
    }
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
  assert.deepEqual(lists.awaiting.map((row) => row.id), was.awaiting)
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
