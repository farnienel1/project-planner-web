/**
 * Rulebook 1.107.0 "Change number" (§22): what the web save writes, with fake stored documents (as the VO tracker
 * harness stubs do). The answer and the field sets are the rulebook's (`variationNumberChangeChoice`,
 * `variationNumberChangeWriteFields`, `variationNumberChangeTrackerWriteFields`); this locks how the storage passes the
 * stored copies and which writes it makes.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { variationFromFirestore } from '@/lib/variations/variationCodec'
import {
  VariationNumberChangeConfirmError,
  VariationNumberChangeRefusedError,
  variationNumberChangeAnswer,
  variationNumberChangeWrites,
  type VariationNumberChangeAsk,
} from '@/lib/variations/variationNumberChange'
import type { Variation } from '@/lib/variations/variationModel'

const AT = { seconds: 1, nanoseconds: 0, fake: 'serverTime' }
const admin = { adminAccess: true, isAdmin: true, isSuperAdmin: false, operativeMode: false, manager: false, role: 'admin' }

function stored(n: number, over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    parentId: 'p1',
    parentType: 'project',
    voNumber: `VO-${String(n).padStart(3, '0')}`,
    sequence: n,
    status: 'open',
    voNumberLocked: false,
    numberHistory: [],
    statusHistory: [],
    isDeleted: false,
    heading: `Variation ${n}`,
    ...over,
  }
}

function docs(entries: Array<[string, Record<string, unknown>]>) {
  return new Map(entries)
}

const ask = (typed: string, variationId = 'v3', confirmedReuse = false): VariationNumberChangeAsk => ({
  typed,
  variationId,
  confirmedReuse,
  role: admin as never,
  managesJob: false,
})

const run = (input: { ask: VariationNumberChangeAsk; stored: Map<string, Record<string, unknown>>; trackerData?: Record<string, unknown> | null; screenOnly?: Variation[] }) =>
  variationNumberChangeWrites({
    ask: input.ask,
    stored: input.stored,
    parse: variationFromFirestore,
    screenOnly: input.screenOnly ?? [],
    trackerData: input.trackerData === undefined ? { parentId: 'p1', parentType: 'project', enabled: true, prefix: 'VO-', padding: 3, version: 4, lockedByUid: 'old', lockedAt: 1 } : input.trackerData,
    tracker: { prefix: 'VO-', padding: 3, orderLocked: Boolean(input.trackerData?.orderLocked) },
    parentId: 'p1',
    parentType: 'project',
    actorUid: 'u1',
    at: AT,
  })

test('a free number: the variation gets voNumber, one numberHistory entry and the stamps; no sequence', () => {
  const out = run({ ask: ask('7'), stored: docs([['v1', stored(1)], ['v3', stored(3, { numberHistory: [{ from: 'VO-002', to: 'VO-003', at: 0, byUid: 'x' }] })]]) })
  assert.equal(out.from, 'VO-003')
  assert.equal(out.to, 'VO-007')
  assert.deepEqual(out.variationSet, {
    voNumber: 'VO-007',
    numberHistory: [
      { from: 'VO-002', to: 'VO-003', at: 0, byUid: 'x' },
      { from: 'VO-003', to: 'VO-007', at: AT, byUid: 'u1' },
    ],
    updatedAt: AT,
    updatedByUid: 'u1',
    updatedBy: 'u1',
    updatedFrom: 'web',
  })
  assert.ok(!('sequence' in out.variationSet))
})

test('the tracker is ALWAYS written: a stored tracker gets the renumbered update (version + 1, old lock removed)', () => {
  const out = run({ ask: ask('7'), stored: docs([['v3', stored(3)]]) })
  assert.equal(out.tracker.create, false)
  assert.deepEqual(out.tracker.set, { version: 5 })
  assert.deepEqual(out.tracker.remove.sort(), ['lockedAt', 'lockedByName', 'lockedByUid'].filter((k) => out.tracker.remove.includes(k)).sort())
  assert.ok(out.tracker.remove.includes('lockedByUid'))
})

test('a job with no tracker document: the tracker is created (enable) in the same transaction', () => {
  const out = run({ ask: ask('7'), stored: docs([['v3', stored(3)]]), trackerData: null })
  assert.equal(out.tracker.create, true)
  assert.equal(out.tracker.set.enabled, true)
  assert.equal(out.tracker.set.parentId, 'p1')
  assert.equal(out.tracker.set.parentType, 'project')
  assert.equal(out.tracker.set.enabledByUid, 'u1')
  assert.deepEqual(out.tracker.remove, [])
})

test('refusals throw the rulebook message and write nothing: taken, retired, pinned, format, locked, missing', () => {
  const base = (over: Record<string, unknown> = {}) => docs([['v1', stored(1, over)], ['v3', stored(3)]])
  const refused = (fn: () => unknown, message: RegExp) =>
    assert.throws(fn, (error: unknown) => error instanceof VariationNumberChangeRefusedError && message.test(error.message))
  refused(() => run({ ask: ask('1'), stored: base() }), /VO-001 is already used on this job/)
  refused(() => run({ ask: ask('1'), stored: base({ isDeleted: true, submittedAt: 5 }) }), /VO-001 was on a variation sent to the client/)
  refused(() => run({ ask: ask('9', 'v1'), stored: base({ status: 'submitted' }) }), /Submitted and closed variations keep their numbers/)
  refused(() => run({ ask: ask('X4'), stored: base() }), /Enter the number like VO-004/)
  refused(() => run({ ask: ask('3'), stored: base() }), /That is already its number/)
  refused(() => run({ ask: ask('7'), stored: base(), trackerData: { enabled: true, orderLocked: true, version: 1 } }), /locked/i)
  refused(() => run({ ask: ask('7', 'v9'), stored: base() }), /removed or has not loaded yet/)
})

test('reuse of a removed, never-sent number asks first; once confirmed it is written', () => {
  const stores = docs([['v1', stored(1, { isDeleted: true })], ['v3', stored(3)]])
  assert.throws(
    () => run({ ask: ask('vo 1'), stored: stores }),
    (error: unknown) =>
      error instanceof VariationNumberChangeConfirmError &&
      error.question === 'VO-001 belonged to a removed variation that was never sent to the client. Use VO-001 again for this variation?'
  )
  const out = run({ ask: ask('vo 1', 'v3', true), stored: stores })
  assert.equal(out.to, 'VO-001')
  assert.equal(out.variationSet.voNumber, 'VO-001')
})

test('ids compare without case; a variation shown with only its settings copies still counts', () => {
  const out = run({ ask: ask('7', 'V3'), stored: docs([['v3', stored(3)]]) })
  assert.equal(out.to, 'VO-007')
  const screenOnly = [variationFromFirestore('v7', stored(7))]
  assert.throws(() => run({ ask: ask('7'), stored: docs([['v3', stored(3)]]), screenOnly }), /VO-007 is already used/)
})

test('the screen asks the same rule first (variationNumberChangeAnswer) on every variation, removed included', () => {
  const rows = [variationFromFirestore('v1', stored(1, { isDeleted: true })), variationFromFirestore('v3', stored(3))]
  assert.throws(() => variationNumberChangeAnswer(ask('1'), rows, { prefix: 'VO-', padding: 3 }), VariationNumberChangeConfirmError)
  assert.equal(variationNumberChangeAnswer(ask('1', 'v3', true), rows, { prefix: 'VO-', padding: 3 }), 'VO-001')
  assert.throws(
    () => variationNumberChangeAnswer({ ...ask('9'), role: { adminAccess: false, operativeMode: true } as never }, rows, null),
    /Only an admin or one of the job's managers/
  )
})

test('changeVariationNumber: stale lock cleared first, then ONE transaction that reads, re-asks and writes both docs (source lock)', () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'lib/variations/variationStorage.ts'), 'utf8')
  const fn = source.slice(source.indexOf('export async function changeVariationNumber('), source.indexOf('export async function removeEvidenceObject('))
  const order = [
    "getDocs(query(variationsCollection(input.organizationId), where('parentId', '==', input.parentId)))",
    'const number = variationNumberChangeAnswer(',
    'if (targetId && preview?.clearStaleLockFirst) await clearStaleNumberLock(input.organizationId, targetId, stamp)',
    'const outcome = await runTransaction(db!, async (transaction) => {',
    'const trackerSnap = await transaction.get(trackerDoc)',
    'storedIds.map((id) => transaction.get(variationRef(input.organizationId, id)))',
    'const writes = variationNumberChangeWrites({',
    'transaction.update(variationRef(input.organizationId, id), writes.variationSet)',
    'if (writes.tracker.create) transaction.set(trackerDoc, writes.tracker.set)',
    'else transaction.update(trackerDoc, firestoreUpdateFields(writes.tracker))',
    'variationNumberChangeWriteFields({ stored: item.data() as Record<string, unknown>, number: outcome.writes.to',
    'await saveVariationSettingsLog(',
    "type: 'variation_renumbered',",
  ]
  let at = -1
  for (const needle of order) {
    const next = fn.indexOf(needle)
    assert.ok(next > at, `in order: ${needle}`)
    at = next
  }
  assert.equal((fn.match(/runTransaction\(/g) || []).length, 1, 'one transaction for the change (the stale lock clear has its own)')
  assert.ok(fn.includes('excludeActor(input.notifyUserIds || [], input.actor.uid)'))
})
