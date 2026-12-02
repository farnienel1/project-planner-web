import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Operative, User } from '../../types/index.ts'
import { leavePeopleFrom } from './leaveCoverageWarnings.ts'

const user = (over: Partial<User> & { id: string; email: string }) =>
  ({ firstName: 'A', surname: 'B', isActive: true, passwordSet: true, permissions: {}, ...over }) as unknown as User
const operative = (over: Partial<Operative> & { id: string; email: string }) =>
  ({ firstName: 'Op', lastName: 'Row', isActive: true, ...over }) as unknown as Operative

test('1.102.0 (review of #486, N2): leave-cover people are only bookable people (Book labour lists the same)', () => {
  const people = leavePeopleFrom(
    [
      user({ id: 'live', email: 'live@x.com' }),
      user({ id: 'pending', email: 'pending@x.com', passwordSet: false }),
      user({ id: 'off', email: 'off@x.com', isActive: false }),
      user({ id: 'legacy', email: 'legacy@x.com', passwordSet: undefined }),
    ],
    [operative({ id: 'rowPending', email: 'Pending@x.com' }), operative({ id: 'rowFree', email: 'free@x.com' })]
  )
  // The pending invite and the inactive person are left out; their Operatives row is not a second person.
  assert.deepEqual(people.map((p) => p.personKey), ['live', 'legacy', 'rowFree'])
})
