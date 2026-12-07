import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rosterWithFreshPerson } from './rosterWithFreshPerson.ts'
import {
  linkBookingPersonCandidates,
  linkBookingPersonRefusal,
  type LinkCandidateProfile,
} from '../canonical/unresolvedBookingPeople.ts'

const person = (id: string): LinkCandidateProfile => ({
  id,
  firstName: 'Sam',
  surname: 'Smith',
  email: 'sam@example.com',
  organizationId: 'org-1',
  isActive: true,
  passwordSet: true,
  formerUserIds: [],
  sameEmailUserIds: [],
})

test('the fresh document keeps its place in the roster', () => {
  const roster = [person('A'), person('B'), person('C')]
  const fresh = { ...person('B'), firstName: 'Samuel' }
  assert.deepEqual(rosterWithFreshPerson(roster, fresh).map((r) => r.id), ['A', 'B', 'C'])
  assert.equal(rosterWithFreshPerson(roster, fresh)[1].firstName, 'Samuel')
})

test('a fresh document missing from the roster is added at the end', () => {
  assert.deepEqual(rosterWithFreshPerson([person('A')], person('Z')).map((r) => r.id), ['A', 'Z'])
})

test('a person with two equal documents can be linked to the one the picker offered', () => {
  const roster = [person('A'), person('B')]
  const offered = linkBookingPersonCandidates(roster, 'org-1')
  assert.equal(offered.length, 1)
  const targetId = offered[0].id
  const fresh = roster.find((r) => r.id === targetId)!
  const refusal = linkBookingPersonRefusal({
    personId: 'UNKNOWN-1',
    targetId,
    roster: rosterWithFreshPerson(roster, fresh),
    operatives: [],
    organizationId: 'org-1',
  })
  assert.equal(refusal, null)
})
