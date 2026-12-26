import { test } from 'node:test'
import assert from 'node:assert/strict'
import { UserRole } from '../../types/index.ts'
import type { User } from '../../types/index.ts'
import {
  getManagerUsers,
  getManagersRosterUsers,
  searchRoster,
} from '../staff/userRosterUtils.ts'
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

test('searchRoster: a phone number or "smith ann" finds the person, best match first, and nothing typed is everybody by name', () => {
  const rows = [
    user({ id: '1', email: 'smithy@x.com', firstName: 'Ada', surname: 'Booked', mobileNumber: '07700 900' }),
    user({ id: '2', email: 'z@x.com', firstName: 'Bob', surname: 'Smith' }),
    user({ id: '3', email: 'ann@x.com', firstName: 'Ann', surname: 'Smith' }),
    user({ id: '4', email: 's@x.com', firstName: 'Smith', surname: 'Zed' }),
  ]
  const ids = (search: string, phones?: Record<string, string>) => searchRoster(rows, search, phones).map((row) => row.id)
  assert.deepEqual(ids('smith ann'), ['3'])
  assert.deepEqual(ids('077'), ['1'])
  assert.deepEqual(ids('smith'), ['4', '3', '2', '1'])
  assert.deepEqual(ids(' '), ['1', '3', '2', '4'])
  assert.deepEqual(ids('zzz'), [])
  // A number that is only on the staff record is found on the pages that show it.
  assert.deepEqual([ids('0800'), ids('0800', { '2': '0800 1' })], [[], ['2']])
  assert.equal(searchRoster(rows, 'smith ann')[0], rows[2])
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
