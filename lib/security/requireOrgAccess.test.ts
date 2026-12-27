import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import {
  membershipAllows,
  membershipFromDocuments,
  membershipFromOrgFields,
  parseOrganizationId,
  requireOrgAccess,
  timestampMs,
} from './requireOrgAccess.ts'

test('membershipFromOrgFields reads members map and creator', () => {
  const membership = membershipFromOrgFields(
    { members: { admin1: 'admin', mgr1: 'manager', op1: 'operative' }, creatorUserId: 'creator1' },
    'mgr1'
  )
  assert.deepEqual(membership, { role: 'manager', isCreator: false })
  assert.deepEqual(membershipFromOrgFields({ creatorUserId: 'creator1' }, 'creator1'), {
    role: 'none',
    isCreator: true,
  })
  assert.equal(membershipFromOrgFields({ members: { other: 'admin' } }, 'missing').role, 'none')
})

test('membershipAllows: creator counts as admin; staff is admin or manager', () => {
  const creator = { role: 'none' as const, isCreator: true }
  const manager = { role: 'manager' as const, isCreator: false }
  const operative = { role: 'operative' as const, isCreator: false }
  const outsider = { role: 'none' as const, isCreator: false }

  assert.equal(membershipAllows(creator, 'admin'), true)
  assert.equal(membershipAllows(manager, 'staff'), true)
  assert.equal(membershipAllows(manager, 'admin'), false)
  assert.equal(membershipAllows(operative, 'member'), true)
  assert.equal(membershipAllows(operative, 'staff'), false)
  assert.equal(membershipAllows(outsider, 'member'), false)
})

test('parseOrganizationId accepts UUID only', () => {
  assert.equal(parseOrganizationId('2c1d8b5a-4f3e-4a1b-9c0d-1234567890ab'), '2c1d8b5a-4f3e-4a1b-9c0d-1234567890ab')
  assert.equal(parseOrganizationId('not-an-id'), null)
  assert.equal(parseOrganizationId(''), null)
})

test('timestampMs reads Date, number, and ISO string', () => {
  const at = new Date('2026-10-14T08:00:00.000Z')
  assert.equal(timestampMs(at), at.getTime())
  assert.equal(timestampMs(at.getTime()), at.getTime())
  assert.equal(timestampMs(at.toISOString()), at.getTime())
  assert.equal(timestampMs('nope'), null)
})

const ORG = '2c1d8b5a-4f3e-4a1b-9c0d-1234567890ab'
const OTHER = '9f1d8b5a-4f3e-4a1b-9c0d-1234567890ab'
const invited = { organizationId: ORG, passwordSet: true, isActive: true }

/** What `membershipFromDocuments` answers, with the company's list and creator, the account and the membership given. */
function decided(user: Record<string, unknown> | null, organization: Record<string, unknown> = {}, membership: Record<string, unknown> | null = null) {
  return membershipFromDocuments({ uid: 'p1', organizationId: ORG, organization: { creatorUserId: 'boss', members: { boss: 'admin' }, ...organization }, user, membership })
}

test('somebody who joined by an invitation has the level on their account, though the company does not list them', () => {
  assert.deepEqual(decided({ ...invited, role: 'admin', adminAccess: true }), { role: 'admin', isCreator: false })
  assert.deepEqual(decided({ ...invited, role: 'manager', manager: true, operativeMode: false }), { role: 'manager', isCreator: false })
  assert.deepEqual(decided({ ...invited, role: 'operative', operativeMode: true }), { role: 'operative', isCreator: false })
  assert.deepEqual(decided({ ...invited, permissions: { adminAccess: true } }), { role: 'admin', isCreator: false })
})

test('somebody the company switched off has nothing, listed or not', () => {
  assert.equal(decided({ ...invited, role: 'admin', isActive: false }).role, 'none')
  assert.equal(decided({ ...invited, role: 'admin', isActive: false }, { members: { p1: 'admin' } }).role, 'none')
  assert.equal(decided({ organizationId: OTHER, role: 'admin' }, { members: { p1: 'manager' } }, { role: 'manager', accountActive: false }).role, 'none')
})

test('somebody whose own company is another one has the level this company lists, never the one on their account', () => {
  const elsewhere = { organizationId: OTHER, role: 'admin', adminAccess: true, isSuperAdmin: true }
  assert.deepEqual(decided(elsewhere, { members: { p1: 'operative' } }), { role: 'operative', isCreator: false })
  assert.deepEqual(decided(elsewhere, { members: { p1: 'manager' } }, { role: 'manager', accountActive: true }), { role: 'manager', isCreator: false })
  assert.equal(decided(elsewhere).role, 'none')
  // A membership document alone, without the company's list, gives nothing, as in the security rules.
  assert.equal(decided(elsewhere, {}, { role: 'admin', status: 'active' }).role, 'none')
})

test('the creator, a listed admin and an old account without a level keep what they had', () => {
  assert.deepEqual(decided(null, { creatorUserId: 'p1' }), { role: 'member', isCreator: true })
  assert.deepEqual(decided({ organizationId: OTHER, role: 'operative' }, { creatorUserId: 'p1' }).isCreator, true)
  assert.equal(decided({ ...invited, role: 'operative', operativeMode: true }, { members: { p1: 'admin' } }).role, 'admin')
  assert.equal(decided({ organizationId: ORG }, { members: { p1: 'manager' } }).role, 'manager')
  assert.equal(decided({ organizationId: `organizations/${ORG.toUpperCase()}`, role: 'manager', manager: true }).role, 'manager')
})

const realFetch = globalThis.fetch
const realEnv = { key: process.env.NEXT_PUBLIC_FIREBASE_API_KEY, project: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID }
afterEach(() => {
  globalThis.fetch = realFetch
  for (const [name, value] of [['NEXT_PUBLIC_FIREBASE_API_KEY', realEnv.key], ['NEXT_PUBLIC_FIREBASE_PROJECT_ID', realEnv.project]] as const) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
})

/** The three documents the step reads, as Google's server answers them; `refused` answers 403. */
function answering(documents: Record<string, Record<string, unknown> | 'refused'>) {
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'test-key'
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = 'demo'
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = String(input)
    if (url.includes('accounts:lookup?key=')) return new Response(JSON.stringify({ users: [{ localId: 'p1', email: 'p1@firm.test', emailVerified: true }] }))
    const found = documents[decodeURIComponent(url.split('/documents/')[1] || '')]
    if (found === 'refused') return new Response('{}', { status: 403 })
    return found ? new Response(JSON.stringify({ fields: found })) : new Response('{}', { status: 404 })
  }) as typeof fetch
}
const asked = (organizationId: string) =>
  requireOrgAccess(
    new NextRequest('https://www.projectplanner.us/api/materials/send-request-email', { method: 'POST', headers: { Authorization: 'Bearer token' } }),
    organizationId,
    'staff'
  )

test('a server step lets a newly invited admin through, and still refuses an operative and a stranger', async () => {
  const company = { creatorUserId: { stringValue: 'boss' }, members: { mapValue: { fields: { boss: { stringValue: 'admin' } } } } }
  const account = (role: string, organizationId = ORG) => ({ organizationId: { stringValue: organizationId }, role: { stringValue: role } })

  answering({ [`organizations/${ORG}`]: company, 'users/p1': account('admin') })
  const allowed = await asked(ORG)
  assert.equal(allowed.ok, true)
  assert.deepEqual(allowed.ok && allowed.membership, { role: 'admin', isCreator: false })

  for (const user of [account('operative'), account('admin', OTHER)]) {
    answering({ [`organizations/${ORG}`]: company, 'users/p1': user })
    const refused = await asked(ORG)
    assert.equal(refused.ok, false)
    assert.equal(!refused.ok && refused.response.status, 403)
  }

  // Nothing is assumed when the account could not be read.
  answering({ [`organizations/${ORG}`]: company, 'users/p1': 'refused' })
  assert.equal((await asked(ORG)).ok, false)
})
