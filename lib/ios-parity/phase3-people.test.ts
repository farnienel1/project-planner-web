import { test } from 'node:test'
import assert from 'node:assert/strict'
import { UserRole } from '../../types/index.ts'
import type { User } from '../../types/index.ts'
import {
  filterRosterByNameQuery,
  getManagerUsers,
  getManagersRosterUsers,
} from '../staff/userRosterUtils.ts'
import { peopleSearch } from '../canonical/peopleSearch.ts'
import { lineManagerCandidates } from '../canonical/lineManagers.ts'
import { coversCalendarDay, dateFromDayKey, dayKey } from './londonTime.ts'
import { normalizeTimeSlot } from './enums.ts'

function user(partial: Partial<User> & { id: string; email: string }): User {
  return {
    firstName: 'Ada',
    surname: 'Lovelace',
    organizationId: 'org',
    role: UserRole.MANAGER,
    isActive: true,
    passwordSet: true,
    isSuperAdmin: false,
    policyAccepted: true,
    permissions: {
      adminAccess: false,
      manager: true,
      operatives: true,
      skills: false,
      qualifications: false,
      materials: false,
      projects: true,
      smallWorks: true,
      operativeMode: false,
      annualLeaveSelfBook: false,
      weeklyReports: true,
      dailyOverview: true,
      subContractors: false,
      siteAudit: true,
      wholesalersOrderHistory: true,
    },
    createdAt: new Date(),
    updatedAt: new Date(),
    ...partial,
  } as User
}

test('getManagersRosterUsers excludes admins; getManagerUsers still includes them', () => {
  const manager = user({ id: 'm', email: 'm@x.com', firstName: 'Mo', surname: 'Manager' })
  const admin = user({
    id: 'a',
    email: 'a@x.com',
    firstName: 'Al',
    surname: 'Admin',
    role: UserRole.ADMIN,
    permissions: { ...manager.permissions, adminAccess: true, manager: true },
  })
  const roster = getManagersRosterUsers([manager, admin])
  const pickers = getManagerUsers([manager, admin])
  assert.equal(roster.length, 1)
  assert.equal(roster[0].id, 'm')
  assert.equal(pickers.length, 2)
})

test('line manager choices omit pending invites', () => {
  const admin = user({ id: 'admin', email: 'admin@x.com', firstName: 'Test', surname: 'Admin' })
  const pending = user({
    id: 'pending',
    email: 'tes@user.co.uk',
    firstName: 'Test',
    surname: 'User',
    passwordSet: false,
  })
  const self = user({ id: 'op', email: 'op@x.com', firstName: 'Test', surname: 'Operative', role: UserRole.OPERATIVE })
  const choices = lineManagerCandidates(self as never, [admin, pending, self] as never)
  assert.deepEqual(
    choices.map((row) => row.id),
    ['admin']
  )
})

test('filterRosterByNameQuery token-matches name email and phone', () => {
  const rows = [
    user({ id: '1', email: 'ada@x.com', firstName: 'Ada', surname: 'Booked', mobileNumber: '07700' }),
    user({ id: '2', email: 'bob@x.com', firstName: 'Bob', surname: 'Free' }),
  ]
  assert.equal(filterRosterByNameQuery(rows, 'ada booked').length, 1)
  assert.equal(filterRosterByNameQuery(rows, '077').length, 1)
  assert.equal(filterRosterByNameQuery(rows, 'zzz').length, 0)
})

test('P350: with the same phone numbers the website finds the people the phones find; it also looks at the staff record\'s phone', () => {
  let seed = 7
  const next = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  const words = ['Ann', 'Smith', 'JO', 'O’Neil', 'Élan', 'Weiß', '07700', '900']
  const some = () => Array.from({ length: next(3) }, () => words[next(words.length)]).join(' ')
  const ids = (rows: User[]) => rows.map((row) => row.id).sort()
  for (let i = 0; i < 5_000; i++) {
    const rows = Array.from({ length: next(6) }, (_, id) => user({ id: String(id), email: `${words[next(6)]}@x.com`, firstName: some(), surname: some(), mobileNumber: some() }))
    const query = [some(), some().slice(0, 3), ` ${some().toUpperCase()} `][next(3)]
    assert.deepEqual(ids(filterRosterByNameQuery(rows, query)), ids(peopleSearch({ people: rows, query })), query)
  }
  const rows = [user({ id: '1', email: 'ada@x.com', firstName: 'Ada', surname: 'Booked' })]
  assert.equal(filterRosterByNameQuery(rows, '077', { '1': '07700' }).length, 1)
  assert.equal(peopleSearch({ people: rows, query: '077' }).length, 0)
})

test('coversCalendarDay matches UTC midnight and London midnight', () => {
  const londonDay = new Date('2026-09-16T12:00:00Z')
  assert.equal(dayKey(londonDay), '2026-09-16')
  assert.equal(coversCalendarDay(new Date('2026-09-16T00:00:00Z'), londonDay), true)
  assert.equal(coversCalendarDay(new Date('2026-09-15T23:00:00Z'), londonDay), true)
  assert.equal(coversCalendarDay(new Date('2026-09-14T12:00:00Z'), londonDay), false)
  // Adjacent UTC calendar dates must not leak in via toDateString().
  assert.equal(coversCalendarDay(new Date('2026-09-15T12:00:00Z'), londonDay), false)
})

test('dateFromDayKey stays on the London calendar day', () => {
  const day = dateFromDayKey('2026-09-16')
  assert.equal(dayKey(day), '2026-09-16')
  assert.equal(coversCalendarDay(day, new Date('2026-09-16T12:00:00Z')), true)
})

test('normalizeTimeSlot accepts Full Day aliases', () => {
  assert.equal(normalizeTimeSlot('Full Day'), 'FULL DAY')
  assert.equal(normalizeTimeSlot('FULL_DAY'), 'FULL DAY')
  assert.equal(normalizeTimeSlot('morning'), 'AM')
})
