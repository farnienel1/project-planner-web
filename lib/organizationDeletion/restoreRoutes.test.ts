import { afterEach, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { NextRequest } from 'next/server'
import { PLATFORM_OWNER_EMAIL } from '../canonical/passwordPolicy.ts'
import { encodeMfaOk } from '../auth/mfa/mfaCookies.ts'
import { mfaCookieName, shouldSecureMfaCookies } from '../auth/mfa/mfaCookiePolicy.ts'
import { toRestFields } from '../../scripts/owner-console-seed/restValues.mjs'
import { POST as ownerRestore } from '../../app/api/owner/restore-organisation/route.ts'
import { POST as superAdminRestore } from '../../app/api/organization/restore/route.ts'

/**
 * Restoring a company while the daily eraser works on it (rulebook §20). Both real routes run; a fetch double plays
 * Google and Firestore, with a time on every document as Firestore keeps it. The same against the real eraser, step by
 * step, is restoreAgainstEraser.emulator.test.ts.
 */
const ENV = ['NEXT_PUBLIC_FIREBASE_API_KEY', 'NEXT_PUBLIC_FIREBASE_PROJECT_ID', 'FIREBASE_SERVICE_ACCOUNT_JSON', 'GOOGLE_APPLICATION_CREDENTIALS', 'FIRESTORE_EMULATOR_HOST'] as const
const realEnv = Object.fromEntries(ENV.map((name) => [name, process.env[name]]))
const realFetch = globalThis.fetch
const realError = console.error
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const ORG = '3F2504E0-4F89-41D3-9A0C-0305E82C3301'
const BEING_ERASED = 'The time to restore this organisation is over and it is being erased. It can no longer be restored.'

type Row = { data: Record<string, unknown>; version: number }
let docs: Map<string, Row>
/** Runs just before Firestore answers the request with this number (1 = the first). */
let meddle: { at: number; run: () => void } | null
let requests: { method: string; path: string }[]

const put = (path: string, data: Record<string, unknown>) => docs.set(path, { data, version: (docs.get(path)?.version || 0) + 1 })
const timeOf = (row: Row) => `2026-12-26T10:00:${String(row.version).padStart(2, '0')}.000001Z`

beforeEach(() => {
  console.error = () => {}
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'test-key'
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = 'demo'
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
    client_email: 'restore-test@demo.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    project_id: 'demo',
  })
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS
  delete process.env.FIRESTORE_EMULATOR_HOST
  docs = new Map()
  meddle = null
  requests = []
  put(`organizations/${ORG}`, { name: 'Due Ltd', creatorUserId: 'creator-uid', deletion: { status: 'scheduled', eraseAfter: new Date(Date.now() - 1000), restoreBy: 'super_admin' } })
  put('users/creator-uid', { email: 'creator@x.com', organizationId: ORG })
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    const method = init?.method || 'GET'
    const auth = String(((init?.headers || {}) as Record<string, string>).Authorization || '')
    if (url.startsWith('https://oauth2.googleapis.com/token')) return new Response(JSON.stringify({ access_token: 'server' }))
    if (url.includes('accounts:lookup')) {
      const owner = String(init?.body).includes('owner-token')
      return new Response(JSON.stringify({ users: [{ localId: owner ? 'owner-uid' : 'creator-uid', email: owner ? PLATFORM_OWNER_EMAIL : 'creator@x.com', emailVerified: true }] }))
    }
    const path = decodeURIComponent(url.split('/documents')[1].split('?')[0]).replace(/^\//, '')
    requests.push({ method, path })
    if (meddle && requests.length === meddle.at) meddle.run()
    if (path.startsWith('adminAuditLog')) return new Response('{}')
    if (method === 'GET') {
      // Only the platform owner and the server may read the eraser's record (firestore.rules).
      if (path.startsWith('erasedOrganizations/') && auth !== 'Bearer server' && auth !== 'Bearer owner-token') return new Response('{}', { status: 403 })
      const row = docs.get(path)
      return row ? new Response(JSON.stringify({ fields: toRestFields(row.data), updateTime: timeOf(row) })) : new Response('{}', { status: 404 })
    }
    if (path === ':commit') {
      const { writes } = JSON.parse(String(init?.body)) as { writes: { update: { name: string; fields: Record<string, { stringValue: string }> }; updateMask: { fieldPaths: string[] }; currentDocument: { updateTime?: string } }[] }
      const target = writes[0].update.name.split('/documents/')[1]
      const row = docs.get(target)
      if (!row || writes[0].currentDocument.updateTime !== timeOf(row)) return new Response(JSON.stringify({ error: { status: 'FAILED_PRECONDITION' } }), { status: 400 })
      const data = { ...row.data }
      for (const field of writes[0].updateMask.fieldPaths) {
        if (field in writes[0].update.fields) data[field] = writes[0].update.fields[field].stringValue
        else delete data[field]
      }
      put(target, data)
      return new Response('{}')
    }
    // Any other write is Firestore's upsert: the old restore, which could create the company again.
    put(path, { ...docs.get(path)?.data })
    return new Response('{}')
  }) as typeof fetch
})

afterEach(() => {
  globalThis.fetch = realFetch
  console.error = realError
  for (const name of ENV) {
    if (realEnv[name] === undefined) delete process.env[name]
    else process.env[name] = realEnv[name]
  }
})

let ip = 1
async function call(who: 'super admin' | 'platform owner') {
  const owner = who === 'platform owner'
  const text = JSON.stringify(owner ? { orgId: ORG } : { organizationId: ORG })
  const request = new NextRequest('http://localhost/api/restore', {
    method: 'POST',
    headers: { authorization: `Bearer ${owner ? 'owner-token' : 'creator-token'}`, 'content-type': 'application/json', 'content-length': String(text.length), 'x-forwarded-for': `198.51.100.${ip++ % 250}` },
    body: text,
  })
  if (owner) request.cookies.set(mfaCookieName('ok', shouldSecureMfaCookies(request)), encodeMfaOk('owner-uid', Date.now() + 3600_000, Date.now()))
  const response = await (owner ? ownerRestore(request) : superAdminRestore(request))
  return { status: response.status, body: (await response.json()) as { error?: string; message?: string } }
}
const claim = () => {
  const org = docs.get(`organizations/${ORG}`)!.data
  put(`erasedOrganizations/${ORG}`, { name: 'Due Ltd', status: 'erasing' })
  put(`organizations/${ORG}`, { ...org, deletion: { ...(org.deletion as object), restoreBy: 'platform_owner', erasingAt: new Date() } })
}
const WHO = ['super admin', 'platform owner'] as const

for (const who of WHO) {
  test(`${who}: a company the eraser has not begun on is restored, and only its deletion goes`, async () => {
    // A row taken back (an erasure begun before 26 Dec on a company that was then restored) is no obstacle.
    put(`erasedOrganizations/${ORG}`, { name: 'Due Ltd', status: 'restored' })
    assert.deepEqual((await call(who)).status, 200)
    const { updatedBy, updatedFrom, ...rest } = docs.get(`organizations/${ORG}`)!.data
    assert.deepEqual(rest, { name: 'Due Ltd', creatorUserId: 'creator-uid' })
    assert.deepEqual([updatedBy, updatedFrom], [who === 'platform owner' ? 'owner-uid' : 'creator-uid', 'web'])
  })

  test(`${who}: once the eraser has begun the restore is refused with a clear sentence, and nothing changes`, async () => {
    claim()
    const before = JSON.stringify(docs.get(`organizations/${ORG}`))
    assert.deepEqual(await call(who), { status: 409, body: { error: BEING_ERASED } })
    assert.equal(JSON.stringify(docs.get(`organizations/${ORG}`)), before)
  })

  test(`${who}: the eraser beginning, or the company going, at any moment of the restore refuses it whole`, async () => {
    await call(who)
    // Up to the write itself; whatever comes after it (the owner's audit row) is after the restore.
    const steps = requests.findIndex((row) => row.path === ':commit') + 1
    assert.ok(steps >= 4)
    for (const erased of [false, true]) {
      for (let at = 1; at <= steps; at += 1) {
        docs.clear()
        put(`organizations/${ORG}`, { name: 'Due Ltd', creatorUserId: 'creator-uid', deletion: { status: 'scheduled', eraseAfter: new Date(Date.now() - 1000), restoreBy: 'super_admin' } })
        put('users/creator-uid', { email: 'creator@x.com', organizationId: ORG })
        requests = []
        meddle = {
          at,
          run: () => {
            claim()
            if (erased) {
              docs.delete(`organizations/${ORG}`)
              put(`erasedOrganizations/${ORG}`, { name: 'Due Ltd', status: 'erased' })
            }
          },
        }
        const out = await call(who)
        assert.ok([404, 409].includes(out.status), `${erased} ${at}: ${out.status}`)
        assert.ok(out.body.error)
        assert.equal(docs.has(`organizations/${ORG}`), !erased, `never created again (${at})`)
        if (!erased) assert.ok(docs.get(`organizations/${ORG}`)!.data.deletion, `not restored (${at})`)
      }
    }
  })
}

test('the eraser’s record cannot be read: nothing is restored', async () => {
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON
  for (const who of WHO) {
    assert.ok((await call(who)).status >= 400)
    assert.ok(docs.get(`organizations/${ORG}`)!.data.deletion)
  }
})

test('somebody who may not restore learns nothing about the erasure', async () => {
  put(`organizations/${ORG}`, { ...docs.get(`organizations/${ORG}`)!.data, creatorUserId: 'someone-else' })
  claim()
  assert.deepEqual(await call('super admin'), { status: 403, body: { error: 'Only the super admin can restore this organisation.' } })
})
