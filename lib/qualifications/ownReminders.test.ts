/** An operative's own expiring qualifications above their tasks, as the phones show them. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { homePendingTasks } from '@/lib/canonical'
import type { Operative, User } from '@/types'
import { qualificationExpiryOperatives } from '../warnings/generateOrgWarnings.ts'
import { ownQualificationRemindersFor } from './ownReminders.ts'

const now = new Date('2026-12-26T09:00:00Z')
const card = (id: string, name: string, until: string): Partial<Operative> => ({
  qualifications: [{ id, name, hasEndDate: true, createdAt: now, updatedAt: now }],
  qualificationExpiryDates: { [id]: new Date(until) },
})
const row = (id: string, email: string, extra: Partial<Operative>): Operative => ({
  id, firstName: 'Sam', lastName: 'Lee', email, startDate: now, hourlyRate: 0, skills: [], qualifications: [], isActive: true, createdAt: now, updatedAt: now, ...extra,
})
const sam = { id: 'u-1', email: 'sam@test.invalid', permissions: { operativeMode: true } } as unknown as User
const operatives = [
  row('U-1', '', card('Q1', 'CSCS card', '2027-01-07T00:00:00Z')),
  row('OP-9', 'SAM@test.invalid', card('Q2', 'First aid', '2026-12-23T00:00:00Z')),
  row('OP-10', 'sam@test.invalid', card('Q3', 'Asbestos', '2027-06-01T00:00:00Z')),
  row('OP-2', 'kim@test.invalid', card('Q4', 'IPAF', '2026-12-20T00:00:00Z')),
]
const shown = (user: User | null, users: User[] = [sam]) => ownQualificationRemindersFor({ user, users, operatives, managers: [], now, timeZone: 'Europe/London' })

test('their own, under every record of theirs, the earliest first; nobody else’s and none that is a long way off', () => {
  assert.deepEqual(shown(sam).map(({ title, text }) => [title, text]), [
    ['Qualification expired: First aid', 'Expired 3 days ago. Tell your manager when you have renewed it.'],
    ['Qualification expiry: CSCS card', '12 days remaining. Tell your manager when you have renewed it.'],
  ])
  assert.deepEqual(shown(sam, []).length, 2)
})

test('as many as the Home Tasks count holds; none for a manager or before anybody is signed in', () => {
  const counted = homePendingTasks({
    user: sam, viewer: { id: sam.id, email: sam.email }, roster: [{ id: sam.id, email: sam.email, formerUserIds: [] }], operatives, managers: [], tasks: [], leave: null,
    qualifications: { referenceIso: now.toISOString(), timeZone: 'Europe/London', operatives: qualificationExpiryOperatives(operatives) },
  })
  assert.equal(counted.qualifications, shown(sam).length)
  assert.deepEqual([shown({ ...sam, permissions: { manager: true } } as unknown as User), shown(null)], [[], []])
})
