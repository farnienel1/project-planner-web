/** Rulebook 1.202.0 §11: the real server step, with a stand-in for the database. */
import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { NextRequest } from 'next/server'
import { POST } from '../../app/api/organization/staff-entries/route'
import { firestoreValue } from '../stripe/writeOrgBilling'

const ORG = '3f9d5b10-3333-4333-8333-e0e0e0e0e0e0'
const OTHER = '4f9d5b10-3333-4333-8333-e0e0e0e0e0e0'
const ENV = ['NEXT_PUBLIC_FIREBASE_PROJECT_ID', 'NEXT_PUBLIC_FIREBASE_API_KEY', 'FIRESTORE_EMULATOR_HOST', 'FIREBASE_SERVICE_ACCOUNT_JSON']
const previousEnv = Object.fromEntries(ENV.map((name) => [name, process.env[name]]))
const previousFetch = globalThis.fetch
const previousError = console.error
type Row = Record<string, unknown>
let docs: Record<string, Row> = {}
let caller = 'ann'
let created: string[] = []
let tokens = 0
let turn = 0

const person = (id: string, permissions: Row, more: Row = {}): Row => ({ email: `${id}@site.test`, firstName: id, surname: 'Test', passwordSet: true, isActive: true, organizationId: ORG, permissions, ...more })
const fieldsOf = (row: Row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, firestoreValue(value)]))
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

before(async () => {
  const { generateKeyPairSync } = await import('node:crypto')
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } })
  Object.assign(process.env, {
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: 'demo-project',
    NEXT_PUBLIC_FIREBASE_API_KEY: 'demo-api-key',
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({ project_id: 'demo-project', client_email: 'robot@demo-project.test', private_key: privateKey }),
  })
  delete process.env.FIRESTORE_EMULATOR_HOST
  console.error = () => {}
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input))
    if (url.hostname === 'oauth2.googleapis.com') return (tokens += 1), answer({ access_token: 'server', expires_in: 3600 })
    if (url.hostname === 'identitytoolkit.googleapis.com') return answer({ users: [{ localId: caller, email: `${caller}@site.test`, emailVerified: true }] })
    if (url.hostname !== 'firestore.googleapis.com') throw new Error(`not expected: ${url}`)
    const path = decodeURIComponent(url.pathname.split('/documents/')[1] ?? '')
    if (init?.method === 'POST') {
      const id = `${path}/${url.searchParams.get('documentId')}`
      if (docs[id]) return answer({ error: { status: 'ALREADY_EXISTS' } }, 409)
      docs[id] = (JSON.parse(String(init.body)) as { fields: Row }).fields
      created.push(id)
      return answer({ name: id })
    }
    if (path.split('/').length % 2 === 1) {
      const rows = Object.keys(docs).filter((id) => id.startsWith(`${path}/`) && id.split('/').length === path.split('/').length + 1)
      // Two at a time, as the real one gives a long list in pages.
      const from = Number(url.searchParams.get('pageToken') ?? 0)
      const documents = rows.slice(from, from + 2).map((id) => ({ name: `projects/p/databases/(default)/documents/${id}`, fields: fieldsOf(docs[id]) }))
      return answer({ documents, ...(rows.length > from + 2 ? { nextPageToken: String(from + 2) } : {}) })
    }
    return docs[path] ? answer({ name: path, fields: fieldsOf(docs[path]) }) : answer({ error: { status: 'NOT_FOUND' } }, 404)
  }) as typeof fetch
})
after(() => {
  globalThis.fetch = previousFetch
  console.error = previousError
  for (const [name, value] of Object.entries(previousEnv)) if (value === undefined) delete process.env[name]
  else process.env[name] = value
})
beforeEach(() => {
  caller = 'ann'
  created = []
  tokens = 0
  docs = {
    [`organizations/${ORG}`]: { name: 'Test Ltd', creatorUserId: 'ann', members: { ann: 'admin', kay: 'operative' } },
    'users/ann': person('ann', { adminAccess: true }, { isSuperAdmin: true }),
    'users/ed': person('ed', { operativeMode: true }, { mobileNumber: '07700 900123', tradeTypePreset: 'Electrician', dayRate: 150, payBasis: 'day', createdAt: new Date('2026-10-05T08:00:00Z') }),
    'users/zoe': person('zoe', { adminAccess: true }, { organizationId: OTHER }),
    'users/kay': person('kay', { adminAccess: true }, { organizationId: OTHER, isSuperAdmin: true, mobileNumber: '07700 900999', tradeTypePreset: 'Plumber', dayRate: 300 }),
    [`users/kay/orgMemberships/${ORG}`]: { organizationId: ORG, role: 'operative', status: 'active', acceptedAt: new Date('2026-11-02T08:00:00Z') },
    [`organizations/${ORG}/memberNames/kay`]: { firstName: 'Kay', surname: 'Here' },
  }
})

const ask = async (userIds?: unknown) => {
  turn += 1
  const request = new NextRequest('https://projectplanner.us/api/organization/staff-entries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token', 'x-nf-client-connection-ip': `10.0.0.${turn}` },
    body: JSON.stringify({ organizationId: ORG, ...(userIds === undefined ? {} : { userIds }) }),
  })
  const response = await POST(request)
  return { status: response.status, body: (await response.json()) as { made?: number; error?: string } }
}
const stored = (id: string) => docs[id] as Record<string, Record<string, unknown>>

test('an operative who has just joined gets their own entry, once', async () => {
  caller = 'ed'
  assert.deepEqual(await ask(), { status: 200, body: { ok: true, made: 1 } })
  assert.deepEqual(created, [`organizations/${ORG}/operatives/ed`])
  const row = stored(created[0])
  assert.deepEqual([row.email.stringValue, row.phone.stringValue, row.tradeTypePreset.stringValue], ['ed@site.test', '07700 900123', 'Electrician'])
  // They started on the day they joined, not on the day the entry was made.
  assert.equal(row.startDate.timestampValue, '2026-10-05T08:00:00.000Z')
  docs[created[0]] = { email: 'ed@site.test', isActive: true, firstName: 'Ed' }
  assert.deepEqual(await ask(), { status: 200, body: { ok: true, made: 0 } })
  assert.equal(created.length, 1)
})

test('an admin asks for everybody; only the people of this company get one', async () => {
  assert.deepEqual((await ask(['ann', 'ed', 'zoe', 'nobody', '../users/ed', 7])).body, { ok: true, made: 2 })
  assert.deepEqual(created.map((id) => id.split('/')[2]).sort(), ['managers', 'operatives'])
})

test('an operative may not ask for somebody else, and somebody of another company for nobody', async () => {
  caller = 'ed'
  assert.equal((await ask(['ann'])).status, 403)
  caller = 'zoe'
  assert.equal((await ask()).status, 403)
  assert.deepEqual(created, [])
})

test('somebody whose own company is another one: the level and name they have here, nothing of the other company', async () => {
  caller = 'kay'
  assert.equal((await ask()).body.made, 1)
  assert.deepEqual(created, [`organizations/${ORG}/operatives/kay`])
  const row = stored(created[0])
  assert.deepEqual([row.lastName.stringValue, row.phone.stringValue, row.tradeTypePreset.stringValue, row.dayRate], ['Here', '', '', firestoreValue(0)])
  assert.equal(row.startDate.timestampValue, '2026-11-02T08:00:00.000Z')
})

test('the founder of another company who is an operative here goes on Operatives', async () => {
  // As signing up stores them: every mark at the top of the account too.
  const marks = { adminAccess: true, manager: true, operatives: true, operativeMode: false, isSuperAdmin: true }
  docs['users/kay'] = { ...docs['users/kay'], ...marks, role: 'admin', permissions: marks }
  docs[`users/kay/orgMemberships/${ORG}`].permissions = { adminAccess: false, manager: false, operatives: false, operativeMode: true }
  assert.equal((await ask(['kay'])).body.made, 1)
  assert.deepEqual(created, [`organizations/${ORG}/operatives/kay`])
})

test('an account that names no company goes by its membership here', async () => {
  for (const organizationId of ['', undefined]) {
    docs['users/kay'].organizationId = organizationId
    if (organizationId === undefined) delete docs['users/kay'].organizationId
    delete docs[`organizations/${ORG}/operatives/kay`]
    assert.equal((await ask(['kay'])).body.made, 1, String(organizationId))
  }
  assert.deepEqual(new Set(created), new Set([`organizations/${ORG}/operatives/kay`]))
})

test('somebody switched off here gets none', async () => {
  docs['users/ed'].isActive = false
  assert.equal((await ask(['ed'])).body.made, 0)
  docs[`users/kay/orgMemberships/${ORG}`].isActive = false
  assert.equal((await ask(['kay'])).body.made, 0)
  assert.deepEqual(created, [])
})

test('somebody switched off in their own company, and active here, gets one', async () => {
  docs['users/kay'].isActive = false
  assert.equal((await ask(['kay'])).body.made, 1)
  assert.deepEqual(created, [`organizations/${ORG}/operatives/kay`])
})

test('somebody of another company whose entry is on the email this company gave them keeps that one, with what is on it', async () => {
  docs[`organizations/${ORG}/userEmails/kay@here.test`] = { userId: 'kay' }
  // On the second page of the list.
  for (const id of ['A-1', 'A-2', 'OP-1']) docs[`organizations/${ORG}/operatives/${id}`] = { email: id === 'OP-1' ? 'Kay@here.test' : `${id}@old.test`, isActive: true, firstName: 'Kay' }
  assert.equal((await ask(['kay'])).body.made, 0)
  assert.deepEqual(created, [])
})

test('an account from before the marks "password set" and "active" counts, as on every page', async () => {
  for (const missing of ['passwordSet', 'isActive']) delete docs['users/ed'][missing]
  docs['users/ann'].passwordSet = 1
  assert.equal((await ask(['ann', 'ed'])).body.made, 2)
})

test('the level is the one the lists show: the membership here, else the list of this company', async () => {
  docs[`organizations/${ORG}`].members = { ann: 'admin', kay: 'member' }
  assert.equal((await ask(['kay'])).body.made, 1)
  assert.deepEqual(created, [`organizations/${ORG}/operatives/kay`])
})

test('a company that is closed gets none, as with every other change there', async () => {
  const company = docs[`organizations/${ORG}`]
  company.billing = { status: 'canceled' }
  assert.equal((await ask(['ed'])).body.made ?? 0, 0)
  delete company.billing
  company.deletion = { status: 'scheduled', eraseAfter: new Date(Date.now() + 864e5) }
  assert.equal((await ask(['ed'])).body.made ?? 0, 0)
  assert.deepEqual(created, [])
})

test('pay goes on the entry only where the company does not keep pay apart', async () => {
  await ask(['ed'])
  assert.deepEqual(stored(created[0]).dayRate, firestoreValue(150))
  delete docs[created[0]]
  docs['platformConfig/app'] = { privatePay: true }
  created = []
  await ask(['ed'])
  assert.deepEqual(created.map((id) => stored(id).dayRate), [undefined])
})

test('many people are made with one access, and each once', async () => {
  const ids = Array.from({ length: 23 }, (_, index) => `p${index}`)
  for (const id of ids) docs[`users/${id}`] = person(id, { operativeMode: true })
  assert.equal((await ask(ids)).body.made, 23)
  assert.equal(new Set(created).size, 23)
  assert.ok(tokens <= 3, `${tokens} times asked for access`)
  assert.equal((await ask(Array.from({ length: 26 }, (_, index) => `p${index}`))).status, 400)
})
