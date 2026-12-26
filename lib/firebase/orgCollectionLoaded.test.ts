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
const { orgCollectionAnswered, orgCollectionLoaded, reloadOrgCollectionFromServer, subscribeOrgCollection, unsubscribeOrgCollection } =
  requireHere('./subscribeOrgCollection.ts') as typeof import('./subscribeOrgCollection.ts')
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
  assert.deepEqual(answers, [['noBookings', 0, true], ['noLeave', 0, false], ['noLeave', 0, true]], "the bookings' own check (the whole archive) is told the server answered")
})
