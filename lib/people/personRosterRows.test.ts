import assert from 'node:assert/strict'
import test from 'node:test'
import { personEmailQueryValues, personRosterRowBelongs, personRosterRowLink } from './personRosterRows'

const person = { ids: ['UID-1', 'invite-a'], email: 'p.n@site.com' }

test('a person delete finds their row by email in any case, by their id, and by account link', () => {
  assert.equal(personRosterRowBelongs({ id: 'r1', data: { email: 'P.N@Site.com' } }, person), true)
  assert.equal(personRosterRowBelongs({ id: 'uid-1', data: { email: '' } }, person), true)
  assert.equal(personRosterRowBelongs({ id: 'r2', data: { linkedUserId: 'INVITE-A' } }, person), true)
  assert.equal(personRosterRowBelongs({ id: 'r3', data: { userId: 'uid-1', email: 'p.n@site.com' } }, person), true)
})

test('a row linked to the person but on someone else\'s email is never removed with them', () => {
  assert.equal(personRosterRowBelongs({ id: 'r4', data: { linkedUserId: 'UID-1', email: 'other@site.com' } }, person), false)
  assert.equal(personRosterRowBelongs({ id: 'UID-1', data: { email: 'other@site.com' } }, person), false)
  assert.equal(personRosterRowBelongs({ id: 'r5', data: { email: 'someone@site.com' } }, person), false)
})

test('row link and email spellings', () => {
  assert.equal(personRosterRowLink({ id: 'r', data: { userId: ' u2 ' } }), 'u2')
  assert.deepEqual(personEmailQueryValues(' P.N@Site.com ', 'p.n@site.com', ''), ['P.N@Site.com', 'p.n@site.com'])
})
