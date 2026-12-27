/**
 * Whether a company list has loaded, for the Weekly report (rulebook §7): only the server's answer to the listener as it is
 * asked for now counts, never the browser's own copy, and a listener refused since does not. The Firebase SDK is stood in for.
 */
import assert from 'node:assert/strict'
import Module, { createRequire } from 'node:module'
import { test } from 'node:test'

const requireHere = createRequire(import.meta.url)
type Row = { id: string; data: () => Record<string, unknown>; metadata: { hasPendingWrites: boolean } }
type Listener = { next: (snap: unknown) => void; error: (error: unknown) => void }
let listener: Listener | null = null
let server: string[] | null = []
const row = (id: string): Row => ({ id, data: () => ({ name: id }), metadata: { hasPendingWrites: false } })
const memory = {
  ...(requireHere('firebase/firestore') as Record<string, unknown>),
  collection: (_db: unknown, ...segments: string[]) => segments.join('/'),
  doc: (_db: unknown, ...segments: string[]) => segments.join('/'),
  query: (source: unknown) => source,
  onSnapshot: (_source: unknown, _options: unknown, next: Listener['next'], error: Listener['error']) => {
    listener = { next, error }
    return () => undefined
  },
  getDocsFromServer: async () => {
    if (!server) throw Object.assign(new Error('unavailable'), { code: 'unavailable' })
    return { docs: server.map(row) }
  },
}
const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown }
const load = loader._load
loader._load = function (this: unknown, request: string, ...rest: unknown[]) {
  if (request === 'firebase/firestore') return memory
  if (/lib\/firebase\/config(\.ts)?$/.test(request)) return { auth: { currentUser: { uid: 'm1', getIdToken: async () => 't' } }, db: {} }
  if (/waitForAuthToken(\.ts)?$/.test(request)) return { waitForAuthToken: async () => undefined }
  return load.call(this, request, ...rest)
}
const { orgCollectionAnswered, orgCollectionLoaded, reloadOrgCollectionFromServer, subscribeOrgCollection, subscribeOrgCollectionLoaded, unsubscribeOrgCollection } =
  requireHere('./subscribeOrgCollection.ts') as typeof import('./subscribeOrgCollection.ts')
const { subscribeOrgPlan, unsubscribeOrgPlan } = requireHere('./subscribeOrgPlan.ts') as typeof import('./subscribeOrgPlan.ts')
loader._load = load

const settle = () => new Promise((resolve) => setImmediate(resolve))
const snapshot = (ids: string[], fromCache: boolean) => {
  const docs = ids.map(row)
  listener!.next({ docs, metadata: { fromCache, hasPendingWrites: false }, docChanges: () => docs })
}

test("only the server's answer counts, and a refused list can be read again", async () => {
  const seen: string[][] = []
  const start = async (queryId = '') => {
    subscribeOrgCollection('jobs', 'org', 'projects', (docs) => seen.push(docs.map((entry) => entry.id)), undefined, { queryId })
    await settle()
  }
  assert.equal(orgCollectionLoaded('jobs', 'org'), false, 'nothing is listening')
  await start()
  assert.equal(orgCollectionLoaded('jobs', 'org'), false, 'still loading')
  snapshot(['a'], true)
  assert.equal(orgCollectionLoaded('jobs', 'org'), false, "the browser's own copy")
  assert.equal(orgCollectionAnswered('jobs', 'org'), false, 'still waited for')
  snapshot(['a', 'b'], false)
  assert.equal(orgCollectionLoaded('jobs', 'org'), true)
  assert.equal(orgCollectionLoaded('jobs', 'other'), false)

  listener!.error(Object.assign(new Error('refused'), { code: 'failed-precondition' }))
  assert.equal(orgCollectionLoaded('jobs', 'org'), false, 'refused since')
  assert.equal(orgCollectionAnswered('jobs', 'org'), true, 'a refusal is an answer: nothing more to wait for')
  server = null
  assert.equal(await reloadOrgCollectionFromServer('jobs', 'org'), false)
  server = ['a', 'b', 'c']
  assert.equal(await reloadOrgCollectionFromServer('jobs', 'org'), true)
  assert.deepEqual(seen[seen.length - 1], ['a', 'b', 'c'], 'the rows read again reach the page')
  await settle()
  snapshot(['a', 'b', 'c'], false)
  assert.equal(orgCollectionLoaded('jobs', 'org'), true, 'listening again')

  await start('from 2020')
  assert.equal(orgCollectionLoaded('jobs', 'org'), false, 'a wider list has not answered yet')
  unsubscribeOrgCollection('jobs')
  assert.equal(orgCollectionLoaded('jobs', 'org'), false)
})

test('a company with nothing in a list: the empty answer counts as loaded, first or after an empty copy of the browser', async () => {
  const answers: unknown[] = []
  for (const [key, first] of [['noBookings', false], ['noLeave', true]] as const) {
    subscribeOrgCollection(key, 'new-org', key, (docs, meta) => answers.push([key, docs.length, meta?.authoritative]))
    await settle()
    snapshot([], first)
    assert.equal(orgCollectionLoaded(key, 'new-org'), !first)
    if (first) snapshot([], false)
    assert.equal(orgCollectionLoaded(key, 'new-org'), true)
    unsubscribeOrgCollection(key)
  }
  assert.deepEqual(answers, [['noBookings', 0, true], ['noLeave', 0, true]], "the server's answer is handed on; the browser's empty copy, without a connection, is not")
})

test('no connection: a list opened then keeps loading, shows what comes, and is never taken for an empty one', async () => {
  const seen: string[][] = []
  let loaded = false
  const load = subscribeOrgCollectionLoaded('clients', 'org', 'clients', (docs) => seen.push(docs.map((entry) => entry.id))).then(() => (loaded = true))
  await settle()
  snapshot([], true)
  await settle()
  assert.deepEqual([seen, loaded], [[], false], 'nothing was read')
  snapshot(['a', 'b'], false)
  await load
  assert.deepEqual(seen, [['a', 'b']])

  // The signal goes again: what was read stays, and a list the server said is empty stays "none".
  snapshot([], true)
  assert.deepEqual(seen.at(-1), ['a', 'b'])
  snapshot([], false)
  assert.deepEqual(seen.at(-1), [])
  const before = seen.length
  subscribeOrgCollection('clients', 'org', 'clients', (docs) => seen.push(docs.map((entry) => entry.id)))
  assert.deepEqual([seen.length, seen.at(-1)], [before + 1, []])
  unsubscribeOrgCollection('clients')
})

test('no connection: the jobs of an operative, asked for one by one, are not "none" either', async () => {
  const seen: Array<[string[], boolean | undefined]> = []
  let loaded = false
  const load = subscribeOrgPlan('jobs', 'org', 'projects', [{ id: 'job:a', documentId: 'a' }], (docs, meta) => seen.push([docs.map((entry) => entry.id), meta?.answered])).then(() => (loaded = true))
  await settle()
  const job = (exists: boolean, fromCache: boolean) => listener!.next({ id: 'a', exists: () => exists, data: () => (exists ? { name: 'a' } : undefined), metadata: { fromCache, hasPendingWrites: false } })
  job(false, true)
  await settle()
  assert.equal(loaded, false)
  assert.equal(seen.some(([, answered]) => answered !== false), false)
  job(true, false)
  await load
  assert.deepEqual(seen.at(-1), [['a'], true])
  unsubscribeOrgPlan('jobs')

  const own: Array<[string[], boolean | undefined]> = []
  void subscribeOrgPlan('bookings', 'org', 'bookings', [{ id: 'mine' }], (docs, meta) => own.push([docs.map((entry) => entry.id), meta?.answered]))
  await settle()
  snapshot([], true)
  assert.equal(own.some(([, answered]) => answered !== false), false)
  snapshot([], false)
  assert.deepEqual(own.at(-1), [[], true])
  unsubscribeOrgPlan('bookings')
})
