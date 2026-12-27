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
/** A field path as the real server reads it: a name that is no plain word stands in backticks, else the path is refused. */
const segments = (field: string): string[] | null => {
  if (!/^(?:[A-Za-z_]\w*|`(?:[^`\\]|\\.)+`)(?:\.(?:[A-Za-z_]\w*|`(?:[^`\\]|\\.)+`))*$/.test(field)) return null
  return (field.match(/`(?:[^`\\]|\\.)+`|\w+/g) ?? []).map((name) => name.replace(/^`|`$/g, '').replace(/\\(.)/g, '$1'))
}
const valueAt = (data: Data | undefined, names: string[]) => names.reduce<unknown>((value, key) => (value as Data | undefined)?.[key], data)
const badPath = (field: string) => answer(400, { error: { code: 400, message: `Invalid property path "${field}".`, status: 'INVALID_ARGUMENT' } })

async function serve(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = String(input)
  const method = init?.method ?? 'GET'
  if (url.startsWith('https://oauth2.googleapis.com/token')) return answer(200, { access_token: 'ya29.test' })
  if (!url.startsWith(ROOT)) return answer(200, {})
  if (url === `${ROOT}:commit`) {
    const { writes } = JSON.parse(String(init?.body))
    if (writes.length > 500) return answer(400, { error: { message: 'maximum 500 writes allowed per request' } })
    for (const write of writes) if (write.delete) store.delete(write.delete.split('/documents/')[1])
    return answer(200, {})
  }
  const [route, search = ''] = url.slice(ROOT.length).replace(/^\//, '').split('?')
  if (route.endsWith(':runQuery')) {
    const { from, where, startAt, limit } = JSON.parse(String(init?.body)).structuredQuery
    const { field, value } = where.fieldFilter
    const names = segments(field.fieldPath)
    if (!names) return badPath(field.fieldPath)
    const after = startAt?.values[0].referenceValue.split('/documents/')[1] ?? ''
    const hits = under(decodeURIComponent(route.slice(0, -':runQuery'.length)), from[0].collectionId).filter((path) => valueAt(store.get(path), names) === value.stringValue)
    // The real server answers a query without a hit with one row that holds the time it was read, and no document.
    const page = hits.sort().filter((path) => path > after).slice(0, limit)
    return answer(200, page.length ? page.map((path) => ({ document: stored(path) })) : [{ readTime: '2026-12-27T09:00:00Z' }])
  }
  const path = decodeURIComponent(route)
  if (method === 'DELETE') return answer(200, void store.delete(path) ?? {})
  if (method === 'PATCH') {
    const fields = restFieldsToPlain(JSON.parse(String(init?.body)).fields)
    const next = structuredClone(store.get(path) ?? {})
    for (const field of new URLSearchParams(search).getAll('updateMask.fieldPaths')) {
      const names = segments(field)
      if (!names) return badPath(field)
      const last = names.at(-1)!
      const holder = valueAt(next, names.slice(0, -1)) as Data | undefined
      const value = valueAt(fields, names)
      if (value !== undefined) (holder ?? next)[last] = value
      else if (holder) delete holder[last]
    }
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

/** Ann made the company and wants her account gone. Nobody else is on the company's own list. */
async function annDeletes(others: Record<string, Data>, listed: Record<string, string> = {}) {
  store.clear()
  store.set('organizations/org-1', { name: 'Site Ltd', creatorUserId: 'u-ann', members: { 'u-ann': 'admin', ...listed } })
  store.set('users/u-ann', account('Ann', { email: 'ann@site.example', role: 'admin', isSuperAdmin: true, isActive: true }))
  for (const [id, data] of Object.entries(others)) store.set(`users/${id}`, data)
  const answer = await evaluateAccountOrgs('u-ann')
  return 'handover' in answer ? answer.handover.path : answer.paths.map((row) => row.path)
}

test('somebody who joined by an invitation is a member: the company is handed over, never deleted with the account', async () => {
  assert.equal(await annDeletes({ 'u-kim': account('Kim', { email: 'kim@site.example', isActive: true }) }), 'handover_required')
})

test('nobody to hand it to: invited and not signed up, switched off, no app login, of another company, or Ann\'s own older account', async () => {
  assert.deepEqual(
    await annDeletes({
      'u-new': account('New', { email: 'new@site.example', isActive: true, passwordSet: false }),
      'u-off': account('Off', { email: 'off@site.example', isActive: false }),
      'u-ghost': account('Ghost', { email: '', isActive: true, passwordSet: false, ghost: true }),
      'u-else': account('Else', { email: 'else@site.example', isActive: true, organizationId: 'org-2' }),
      'u-ann-old': account('Ann', { email: 'Ann@site.example', isActive: true }),
    }),
    ['delete_with_company']
  )
})

test('an old account that says neither signed up nor active counts, as in the apps; so do a former id stored as a map and the company\'s list', async () => {
  const old = account('Kim', { email: 'kim@site.example', passwordSet: undefined })
  delete old.passwordSet
  assert.equal(await annDeletes({ 'u-kim': old }), 'handover_required')
  assert.equal(await annDeletes({ 'u-kim': old }, { 'u-kim': 'operative' }), 'handover_required')
  assert.equal(await annDeletes({ 'u-kim': { ...old, formerUserIds: { a: 'x' } } }), 'handover_required')
  assert.deepEqual(await annDeletes({}, { 'u-kim': 'operative' }), ['delete_with_company'], 'a name on the list without an account is nobody')
})

test('an account id that starts with a digit goes completely: the company\'s list, every notification, the account', async () => {
  const uid = '5AbCdEfGhIjKlMnOpQrStUvWxYz1'
  store.clear()
  store.set('organizations/org-1', { name: 'Site Ltd', creatorUserId: 'u-ann', members: { 'u-ann': 'admin', [uid]: 'operative' } })
  // Known through the list alone: no home company on the account, no membership document.
  store.set(`users/${uid}`, account('Sam', { organizationId: '', isActive: true }))
  store.set('users/u-ann', account('Ann', { email: 'ann@site.example', role: 'admin', isActive: true }))
  for (let index = 0; index < 650; index += 1) store.set(`organizations/org-1/notifications/n${String(index).padStart(3, '0')}`, { userId: uid })
  store.set('organizations/org-1/notifications/of-ann', { userId: 'u-ann' })
  const { snapshots } = await evaluateAccountOrgs(uid)
  assert.equal(snapshots.length, 1)
  const usual = globalThis.fetch
  let [open, most] = [0, 0]
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    most = Math.max(most, (open += 1))
    await new Promise((resolve) => setImmediate(resolve))
    return usual(input, init).finally(() => (open -= 1))
  }) as typeof fetch
  try {
    assert.equal(await executeAccountDelete({ uid, email: EMAIL, snapshots }), 'completed')
  } finally {
    globalThis.fetch = usual
  }
  assert.ok(most < 20, `${most} requests at the same time`)
  assert.deepEqual(store.get('organizations/org-1')?.members, { 'u-ann': 'admin' })
  assert.equal(store.has(`users/${uid}`), false)
  assert.deepEqual([...store.keys()].filter((path) => path.includes('/notifications/')), ['organizations/org-1/notifications/of-ann'])
})

test('nothing is deleted while the company\'s people, or the person\'s companies, cannot be read', async () => {
  const usual = globalThis.fetch
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
    String(init?.body ?? '').includes(refused) ? answer(503, { error: { message: 'unavailable' } }) : usual(input, init)) as typeof fetch
  let refused = ''
  try {
    for (refused of ['"organizationId"', '"members.`u-ann`"', '"creatorUserId"']) await assert.rejects(annDeletes({}), refused)
  } finally {
    globalThis.fetch = usual
  }
})

test('1.202.0: an entry linked to the account goes also when it is on another email or in other letters', async () => {
  store.clear()
  const mine = (over: Data = {}): Data => ({ email: 'Sam.Old@site.example', firstName: 'Sam', lastName: 'Lee', mobileNumber: '07700 900001', linkedUserId: 'u-sam', ...over })
  const docs: Record<string, Data> = {
    'organizations/org-1': { name: 'Site Ltd', creatorUserId: 'u-ann', members: { 'u-ann': 'admin', 'u-sam': 'manager' } },
    'users/u-ann': account('Ann', { email: 'ann@site.example', role: 'admin' }),
    'users/u-sam': account('Sam', { role: 'manager' }),
    'organizations/org-1/managers/M-1': mine(),
    'organizations/org-1/managers/M-2': mine({ linkedUserId: 'u-ann', firstName: 'Ann' }),
  }
  for (const [path, data] of Object.entries(docs)) store.set(path, data)
  const { snapshots } = await evaluateAccountOrgs('u-sam')
  await executeAccountDelete({ uid: 'u-sam', email: EMAIL, snapshots: snapshots! })
  const kept = (id: string) => JSON.stringify(store.get(`organizations/org-1/managers/${id}`))
  assert.doesNotMatch(kept('M-1'), /Sam|07700|site\.example/)
  assert.match(kept('M-2'), /Ann.*07700/)
})
