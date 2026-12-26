/**
 * Rulebook 1.186.0 §11 (P812): somebody deletes their own account whose email a colleague has too. What is the colleague's
 * (the company's claim on the email, their Operatives and Managers rows) stays. Runs on an in-memory Firestore REST server.
 */
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { after, before, test } from 'node:test'
import { restFieldsToPlain } from '../owner/firestoreRest.ts'
import { firestoreValue } from '../stripe/writeOrgBilling.ts'
import { evaluateAccountOrgs, executeAccountDelete } from './accountDeleteAdmin.ts'

type Data = Record<string, unknown>
const EMAIL = 'office@site.example'
const CLAIM = `organizations/org-1/userEmails/${EMAIL}`
const ROOT = 'https://firestore.googleapis.com/v1/projects/demo-project/databases/(default)/documents'
const store = new Map<string, Data>()
const realFetch = globalThis.fetch
const realEnv = { ...process.env }

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
const stored = (path: string) => ({ name: `projects/demo-project/databases/(default)/documents/${path}`, fields: (firestoreValue(store.get(path)!) as { mapValue: { fields: Data } }).mapValue.fields })
const under = (parent: string, name: string) => {
  const start = parent ? `${parent}/${name}/` : `${name}/`
  return [...store.keys()].filter((path) => path.startsWith(start) && !path.slice(start.length).includes('/'))
}
const valueAt = (data: Data | undefined, field: string) => field.split('.').reduce<unknown>((value, key) => (value as Data | undefined)?.[key], data)

async function serve(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input)
  const method = init?.method ?? 'GET'
  if (url.startsWith('https://oauth2.googleapis.com/token')) return answer(200, { access_token: 'ya29.test' })
  if (!url.startsWith(ROOT)) return answer(200, {})
  const [route, search = ''] = url.slice(ROOT.length).replace(/^\//, '').split('?')
  if (route.endsWith(':runQuery')) {
    const { from, where } = JSON.parse(String(init?.body)).structuredQuery
    const { field, value } = where.fieldFilter
    const hits = under(decodeURIComponent(route.slice(0, -':runQuery'.length)), from[0].collectionId)
    return answer(200, hits.filter((path) => valueAt(store.get(path), field.fieldPath) === value.stringValue).map((path) => ({ document: stored(path) })))
  }
  const path = decodeURIComponent(route)
  if (method === 'DELETE') return answer(200, void store.delete(path) ?? {})
  if (method === 'PATCH') {
    const fields = restFieldsToPlain(JSON.parse(String(init?.body)).fields)
    const next = { ...store.get(path) }
    for (const name of new URLSearchParams(search).getAll('updateMask.fieldPaths')) if (name in fields) next[name] = fields[name]
    store.set(path, next)
    return answer(200, {})
  }
  if (method === 'POST') return answer(200, {})
  if (store.has(path)) return answer(200, stored(path))
  return path.split('/').length % 2 ? answer(200, { documents: under('', path).map(stored) }) : answer(404, {})
}

before(() => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
    client_email: 'delete-test@demo-project.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), project_id: 'demo-project',
  })
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS
  delete process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = 'demo-project'
  globalThis.fetch = serve as typeof fetch
})
after(() => {
  globalThis.fetch = realFetch
  process.env = realEnv
})

const account = (firstName: string, over: Data = {}): Data => ({ email: EMAIL, firstName, surname: 'Lee', name: `${firstName} Lee`, organizationId: 'org-1', passwordSet: true, role: 'operative', ...over })
const row = (over: Data): Data => ({ email: EMAIL, firstName: 'A', lastName: 'Lee', ...over })

async function samDeletes(kim: Data | null, claim: string) {
  store.clear()
  const docs: Record<string, Data> = {
    'organizations/org-1': { name: 'Site Ltd', creatorUserId: 'u-ann', members: { 'u-ann': 'admin', 'u-sam': 'operative', 'u-kim': 'operative' } },
    'users/u-ann': account('Ann', { email: 'ann@site.example', role: 'admin' }),
    'users/u-sam': account('Sam'),
    ...(kim ? { 'users/u-kim': kim } : {}),
    [CLAIM]: { userId: claim },
    'organizations/org-1/operatives/row-sam': row({ linkedUserId: 'u-sam' }),
    'organizations/org-1/operatives/row-kim': row({ linkedUserId: 'u-kim' }),
    'organizations/org-1/managers/row-bare': { email: EMAIL },
  }
  for (const [path, data] of Object.entries(docs)) store.set(path, data)
  const { snapshots } = await evaluateAccountOrgs('u-sam')
  assert.equal(snapshots.length, 1)
  assert.equal(await executeAccountDelete({ uid: 'u-sam', email: EMAIL, snapshots }), 'completed')
  assert.equal(store.has('users/u-sam'), false)
  const emailOf = (path: string) => store.get(`organizations/org-1/${path}`)?.email
  return { claim: store.get(CLAIM)?.userId, sam: emailOf('operatives/row-sam'), kim: emailOf('operatives/row-kim'), bare: emailOf('managers/row-bare') }
}

test('1.186.0, P812: the claim and the rows of a colleague on the same email stay when somebody deletes their own account', async () => {
  const kims = { claim: 'u-kim', sam: '', kim: EMAIL, bare: EMAIL }
  assert.deepEqual(await samDeletes(account('Kim'), 'u-kim'), kims)
  assert.deepEqual(await samDeletes(account('Kim', { organizationId: 'org-2' }), 'u-kim'), kims, 'whose own company is another one')
  assert.equal(store.get('users/u-kim')?.email, EMAIL)
})

/** Sam and whoever `others` holds, with a row in each name and no link, as web writes them. */
async function samDeletesNamedRows(others: Record<string, Data>, claim: string, sam: Data = {}) {
  store.clear()
  const docs: Record<string, Data> = {
    'organizations/org-1': { name: 'Site Ltd', creatorUserId: 'u-ann', members: { 'u-ann': 'admin', 'u-sam': 'operative' } },
    'users/u-ann': account('Ann', { email: 'ann@site.example', role: 'admin' }),
    'users/u-sam': account('Sam', sam),
    ...others,
    [CLAIM]: { userId: claim },
    'organizations/org-1/operatives/r-sam': row({ firstName: 'Sam', phone: '07700 900001' }),
    'organizations/org-1/operatives/r-kim': row({ firstName: 'Kim', phone: '07700 900002' }),
  }
  for (const [path, data] of Object.entries(docs)) store.set(path, data)
  const { snapshots } = await evaluateAccountOrgs('u-sam')
  await executeAccountDelete({ uid: 'u-sam', email: EMAIL, snapshots: snapshots! })
  const kept = (id: string) => Object.values(store.get(`organizations/org-1/operatives/${id}`)!).some((value) => value === EMAIL || /^07700|^Sam$|^Kim$/.test(String(value)))
  return { claim: store.get(CLAIM)?.userId, sam: kept('r-sam'), kim: kept('r-kim') }
}

test('1.186.0, P812: a row with no link loses its name, email and phone with the person of that name, whoever the claim names', async () => {
  const kim = { 'users/u-kim': account('Kim') }
  assert.deepEqual(await samDeletesNamedRows(kim, 'u-kim'), { claim: 'u-kim', sam: false, kim: true })
  assert.deepEqual(await samDeletesNamedRows(kim, 'u-sam'), { claim: undefined, sam: false, kim: true })
})

test('1.186.0, P812: a delete that is tried again, with the name already off the account, still clears every row but the colleague\'s', async () => {
  const again = { email: '', firstName: 'Deleted', surname: 'user', name: 'Deleted user' }
  for (const claim of ['u-kim', 'u-gone']) {
    const others = { 'users/u-kim': account('Kim'), 'users/u-sam/orgMemberships/org-1': { role: 'operative' } }
    const { sam, kim } = await samDeletesNamedRows(others, claim, again)
    assert.deepEqual([sam, kim], [false, true], claim)
  }
})

test('1.186.0, P812: a row in another spelling, or under the company\'s own name for them, goes too', async () => {
  const names = {
    'organizations/org-1/memberNames/u-sam': { firstName: 'Samuel', surname: 'Lee' },
    'organizations/org-1/memberNames/u-kim': { firstName: 'Kimberley', surname: 'Lee' },
  }
  const rows = Object.fromEntries(['Samuel', 'Sammy', 'Kimberley'].map((firstName) => [`organizations/org-1/managers/r-${firstName}`, row({ firstName })]))
  assert.deepEqual(await samDeletesNamedRows({ 'users/u-kim': account('Kim'), ...names, ...rows }, 'u-kim'), { claim: 'u-kim', sam: false, kim: true })
  const kept = Object.keys(rows).filter((path) => store.get(path)?.email === EMAIL)
  assert.deepEqual(kept, ['organizations/org-1/managers/r-Kimberley'], 'the colleague\'s, under the company\'s own name for them')
})

test('1.186.0, P812: an old invitation of the person themselves is nobody else, as before', async () => {
  const invitation = '11111111-2222-4333-8444-555555555555'
  for (const claim of ['u-sam', invitation]) {
    assert.deepEqual(await samDeletesNamedRows({ [`users/${invitation}`]: account('Sam', { passwordSet: false }) }, claim), { claim: undefined, sam: false, kim: false }, claim)
    assert.equal(store.has(`users/${invitation}`), false, claim)
  }
})

test('1.186.0, P812: a claim that names an old id a colleague on the email took over stays with the colleague', async () => {
  const kim = { 'users/u-kim': account('Kim', { formerUserIds: ['old-1'] }) }
  assert.equal((await samDeletesNamedRows(kim, 'old-1', { formerUserIds: ['old-1'] })).claim, 'old-1')
  assert.equal((await samDeletesNamedRows({ 'users/u-kim': account('Kim') }, 'old-1', { formerUserIds: ['old-1'] })).claim, undefined)
})

test('1.186.0, P812: their own claim, one of a deleted account and the rows on an email nobody else has go, as before', async () => {
  assert.deepEqual(await samDeletes(account('Kim'), 'u-sam'), { claim: undefined, sam: '', kim: EMAIL, bare: '' })
  const everything = { claim: undefined, sam: '', kim: '', bare: '' }
  assert.deepEqual(await samDeletes(null, 'u-gone'), everything)
  assert.deepEqual(await samDeletes(account('Kim', { email: '', name: 'Deleted user' }), 'u-kim'), everything, 'a deleted profile has no email')
})

test('what a company kept of the person goes with their account, a colleague\'s stays', async () => {
  const record = (uid: string) => `organizations/org-1/memberDetails/${uid}`
  await samDeletesNamedRows({ 'users/u-kim': account('Kim'), [record('u-sam')]: { mobileNumber: '1' }, [record('u-kim')]: { mobileNumber: '2' } }, 'u-kim')
  assert.deepEqual([store.has(record('u-sam')), store.has(record('u-kim'))], [false, true])
})

test('and in every other company they were in, also when the delete is tried again after their account was emptied', async () => {
  const theirs = 'organizations/org-2/memberDetails/u-sam'
  const other = { 'organizations/org-2': { name: 'Other Ltd', creatorUserId: 'u-bea', members: { 'u-bea': 'admin', 'u-sam': 'operative' } }, 'users/u-bea': account('Bea', { email: 'bea@site.example', organizationId: 'org-2' }), [theirs]: { mobileNumber: '1' } }
  await samDeletesNamedRows(other, 'u-sam')
  assert.equal(store.has(theirs), false)
  await samDeletesNamedRows(other, 'u-sam', { email: '', firstName: 'Deleted', surname: 'user', name: 'Deleted user' })
  assert.deepEqual([store.has('users/u-sam'), store.has(theirs)], [false, false])
})
