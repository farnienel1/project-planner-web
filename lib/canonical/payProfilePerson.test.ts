/** P495: which `payProfiles` document counts for a person who goes by former ids; P496: the rate-history collection. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PAY_RATE_HISTORY_COLLECTION, parsePayProfileDocument, personPayProfile, personPayProfileIds } from './index'

const profile = (id: string, fields: Record<string, unknown> = { dayRate: 200 }) => parsePayProfileDocument(id, fields)

test('P495: ids are the own id, then former ids in stored order, once each, exactly as stored', () => {
  assert.deepEqual(personPayProfileIds({ id: 'U1', formerUserIds: ['ghost', ' INVITE ', '', 'U1', 'ghost', 7, null] }), ['U1', 'ghost', 'INVITE'])
  assert.deepEqual(personPayProfileIds({ id: 'u1', formerUserIds: ['U1'] }), ['u1', 'U1'])
  assert.deepEqual(personPayProfileIds({ id: 'u1', sameEmailUserIds: ['u2'] }), ['u1'])
  assert.deepEqual(personPayProfileIds({ formerUserIds: ['a'] }), ['a'])
  assert.deepEqual(personPayProfileIds(null), [])
})

test('P495: the own profile wins, whole, over a former id; else the first former id that has one', () => {
  const person = { id: 'u1', formerUserIds: ['invite-a', 'invite-b'] }
  const own = profile('u1', { payBasis: 'day' })
  const a = profile('invite-a', { dayRate: 180 })
  const b = profile('invite-b', { dayRate: 150 })
  assert.deepEqual(personPayProfile(person, [b, a, own]), own)
  assert.deepEqual(personPayProfile(person, [b, a]), a)
  assert.deepEqual(personPayProfile(person, [null, b]), b)
})

test('P495: no profile, a stranger’s, a same-email account’s or another letter case is no profile', () => {
  const person = { id: 'u1', formerUserIds: ['invite-a'], sameEmailUserIds: ['u2'] }
  assert.equal(personPayProfile(person, []), null)
  assert.equal(personPayProfile(person, null), null)
  assert.equal(personPayProfile(person, [profile('u2'), profile('U1'), profile('other')]), null)
  assert.equal(personPayProfile(null, [profile('u1')]), null)
})

test('P496: the pay-rate history collection name', () => {
  assert.equal(PAY_RATE_HISTORY_COLLECTION, 'operativeDayRateHistory')
})
