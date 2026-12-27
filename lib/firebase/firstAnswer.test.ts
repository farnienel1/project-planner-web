/**
 * Lists and records with a listener of their own (deadlines, variations, a job's materials, PAYE claims, overtime, health
 * and safety): opened without a connection they go on waiting, because the browser's own empty copy is not "none".
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { DocumentReference, Query } from 'firebase/firestore'
import { listening, loadWithFakeFirestore, resetFirestore } from '../testing/firestoreFake.ts'

const { listenToDocument, listenToList } = loadWithFakeFirestore<typeof import('./firstAnswer.ts')>('../firebase/firstAnswer.ts')
const variations = loadWithFakeFirestore<typeof import('../variations/variationStorage.ts')>('../variations/variationStorage.ts')

const list = (ids: string[], fromCache: boolean, changed = ids.length) => ({
  docs: ids.map((id) => ({ id, data: () => ({ id }) })),
  docChanges: () => Array(changed).fill({}),
  metadata: { fromCache, hasPendingWrites: false },
})
const record = (data: Record<string, unknown> | null, fromCache: boolean) => ({
  exists: () => data !== null,
  data: () => data ?? undefined,
  metadata: { fromCache, hasPendingWrites: false },
})

beforeEach(() => resetFirestore())

test('a list waits for the server when the browser has nothing of it, and shows what the browser has at once', () => {
  const seen: string[][] = []
  const open = () => listenToList({ path: 'rows', filters: [] } as unknown as Query, (snap) => seen.push(snap.docs.map((row) => row.id)))
  open()
  listening.at(-1)!.next(list([], true))
  assert.deepEqual(seen, [], 'nothing was read yet')
  listening.at(-1)!.next(list([], false, 0))
  assert.deepEqual(seen, [[]], 'the server says there are none')
  listening.at(-1)!.next(list([], true, 0))
  assert.deepEqual(seen, [[]], 'the signal goes: nothing new to say')

  seen.length = 0
  open()
  listening.at(-1)!.next(list(['a'], true))
  listening.at(-1)!.next(list(['a'], false, 0))
  listening.at(-1)!.next(list([], false, 1))
  assert.deepEqual(seen, [['a'], []], 'the copy at once; the last row taken away is told')

  let taken = false
  let told = 0
  listenToList({ path: 'rows', filters: [] } as unknown as Query, () => (told++, taken ? undefined : false))
  listening.at(-1)!.next(list(['a'], true))
  taken = true
  listening.at(-1)!.next(list(['a'], false, 0))
  listening.at(-1)!.next(list(['a'], false, 0))
  assert.equal(told, 2, 'an answer that was not taken is followed by the next one')
})

test('a record that is not in the browser is only "not there" once the server says so', () => {
  const seen: Array<Record<string, unknown> | null> = []
  const open = () => listenToDocument({ path: 'one', filters: [] } as unknown as DocumentReference, (snap) => seen.push(snap.data() ?? null))
  const stop = open()
  const [own] = listening
  own.next(record(null, true))
  own.next(record(null, true))
  assert.deepEqual([seen, listening.length], [[], 2], 'waiting, with one listener more')
  listening[1].next(record(null, true))
  assert.deepEqual(seen, [])
  listening[1].next(record(null, false))
  assert.deepEqual([seen, listening[1].stopped], [[null], true], 'told once, and the second listener ends')
  own.next(record({ a: 1 }, false))
  own.next(record(null, true))
  assert.deepEqual(seen, [null, { a: 1 }, null], 'after an answer everything is handed on as it comes')
  stop()
  assert.equal(own.stopped, true)

  seen.length = 0
  const stopEarly = open()
  listening.at(-1)!.next(record(null, true))
  stopEarly()
  assert.deepEqual(listening.slice(-2).map((entry) => entry.stopped), [true, true], 'a page that is left stops both')
})

test('a record that arrives while it is waited for is handed on once', () => {
  const seen: unknown[] = []
  listenToDocument({ path: 'one', filters: [] } as unknown as DocumentReference, (snap) => seen.push(snap.data() ?? null))
  const [own] = listening
  own.next(record(null, true))
  own.next(record({ a: 1 }, false))
  listening[1].next(record({ a: 1 }, false))
  assert.deepEqual([seen, listening[1].stopped], [[{ a: 1 }], true])
})

test('the company-wide variations: complete after all three places, and the refusal of the first is no error', () => {
  const seen: Array<[number, boolean]> = []
  const errors: unknown[] = []
  variations.subscribeOrganisationVariations('org', (rows, answered) => seen.push([rows.length, answered]), (error) => errors.push(error))
  const [all, logs, items] = listening
  assert.match(all.path, /variations$/)
  logs.next(list([], false))
  items.next({ ...list(['variationItem_v1'], false), docs: [{ id: 'variationItem_v1', data: () => ({ id: 'v1', parentId: 'J', status: 'open', heading: 'Door' }) }] })
  assert.deepEqual(seen, [[0, false], [1, false]], 'one place has not answered yet, so nothing is counted as none')
  all.error!(Object.assign(new Error('refused'), { code: 'permission-denied' }))
  assert.deepEqual([seen.at(-1), errors.length], [[1, true], 0])
  all.error!(Object.assign(new Error('gone'), { code: 'unavailable' }))
  assert.equal(errors.length, 1, 'any other failure is told')
})
