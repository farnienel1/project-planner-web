import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { User } from '../../types/index.ts'
import type { ManagerSiteBooking } from '../scheduling/managerSiteBookingUtils.ts'
import { aliasIdsForRoster, dedupeUsersByEmail } from '../staff/userRosterUtils.ts'
import { ownManagerSiteBookings } from './ownManagerBookings.ts'

// Fault 94: My Schedule left out the manager days booked under an id the person had before; their timesheet had them.
const at = new Date('2026-12-01T00:00:00Z')
const row = (id: string, email: string, more: Partial<User> = {}) => ({ id, email, passwordSet: true, isActive: true, createdAt: at, updatedAt: at, ...more }) as unknown as User
const documents = [row('sam', 'sam@x.com', { formerUserIds: ['SAM-OLD'] }), row('sam-second', 'Sam@X.com', { passwordSet: false }), row('lee', 'lee@x.com', { formerUserIds: ['lee-old'] })]
const users = dedupeUsersByEmail(documents)
const aliases = aliasIdsForRoster(documents)
const days = ['sam', 'sam-old', 'sam-second', 'lee', 'lee-old', ''].map((userId) => ({ id: `day-${userId}`, userId, date: at })) as unknown as ManagerSiteBooking[]
const own = (person: User) => ownManagerSiteBookings(days, person, users, aliases).map((booking) => booking.userId)

test('My Schedule: the manager days under the account, an id from before and a second people record', () => {
  assert.deepEqual(users.map((user) => user.id).sort(), ['lee', 'sam'])
  assert.deepEqual(own(users.find((user) => user.id === 'sam')!), ['sam', 'sam-old', 'sam-second'])
  assert.deepEqual(own(users.find((user) => user.id === 'lee')!), ['lee', 'lee-old'])
  // Nobody else's, and nothing for a person who is not on the roster yet but their own id.
  assert.deepEqual(own(row('new', 'new@x.com')), [])
  assert.deepEqual(ownManagerSiteBookings(days, { id: 'sam' }, [], {}).map((booking) => booking.userId), ['sam'])
})
