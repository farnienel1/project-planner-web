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
import { variationRenumberCopyWrites, variationRenumberPlan, variationTrackerOrder } from '@/lib/canonical'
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

test('a free number already in its place: voNumber, one numberHistory entry and the stamps; no sequence (nothing moves)', () => {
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

test('refusals throw the rulebook message and write nothing: taken, pinned, format, locked, missing', () => {
  const base = (over: Record<string, unknown> = {}) => docs([['v1', stored(1, over)], ['v3', stored(3)]])
  const refused = (fn: () => unknown, message: RegExp) =>
    assert.throws(fn, (error: unknown) => error instanceof VariationNumberChangeRefusedError && message.test(error.message))
  refused(() => run({ ask: ask('1'), stored: base() }), /VO-001 is already used on this job/)
  // 1.109.0 (owner 7 Dec): a removed variation's number that was sent to the client is no longer refused — it asks first.
  assert.throws(
    () => run({ ask: ask('1'), stored: base({ isDeleted: true, submittedAt: 5 }) }),
    (error: unknown) =>
      error instanceof VariationNumberChangeConfirmError &&
      error.question === 'VO-001 was on a variation sent to the client that has since been removed. The client may already have a VO-001. Use VO-001 again for this variation?'
  )
  assert.equal(run({ ask: ask('1', 'v3', true), stored: base({ isDeleted: true, submittedAt: 5 }) }).to, 'VO-001')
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
    'getDocs(jobVariationsServerQuery(input.organizationId, input.parentId))',
    'const number = variationNumberChangeAnswer(',
    'if (targetId && preview?.clearStaleLockFirst) await clearStaleNumberLock(input.organizationId, targetId, stamp)',
    'const copyWrites = (save: NumberSave, item: Record<string, unknown> | null) =>',
    'numberChange: { variations: save.rows, tracker: save.tracker },',
    'const { result: outcome, logSaved } = await savingWithLog((full) => runTransaction(db!, async (transaction): Promise<NumberSave> => {',
    'const trackerSnap = await transaction.get(trackerDoc)',
    // 1.168.0: the job's log is read and written in the same transaction, so a variation added meanwhile counts.
    'const log = logRead(await transaction.get(logRef))',
    'storedIds.map((id) => transaction.get(variationRef(input.organizationId, id)))',
    'const writes = variationNumberChangeWrites({',
    'transaction.update(variationRef(input.organizationId, id), writes.variationSet)',
    'if (writes.tracker.create) transaction.set(trackerDoc, writes.tracker.set)',
    'else transaction.update(trackerDoc, firestoreUpdateFields(writes.tracker))',
    'if (entry) writeLogIn(transaction, input.organizationId, input, log, [entry], full)',
    'copyWrites(outcome, item.data() as Record<string, unknown>).item',
    'if (copy) await updateDoc(itemRef, { ...firestoreSaveFields(copy), ...stamp })',
    'variationRenumberedNotices({',
  ]
  let at = -1
  for (const needle of order) {
    const next = fn.indexOf(needle)
    assert.ok(next > at, `in order: ${needle}`)
    at = next
  }
  assert.equal((fn.match(/runTransaction\(/g) || []).length, 1, 'one transaction for the change (the stale lock clear has its own)')
  assert.ok(fn.includes('actorUserId: input.actor.uid,') && fn.includes('recipientUserIds: input.notifyUserIds || [],'))
})

// ---- Rulebook 1.108.0: a changed number moves to its number's place ------------------------------------------------

/** The job after the write: each stored document with the transaction's `set` laid over the changed one. */
function after(stores: Map<string, Record<string, unknown>>, id: string, set: Record<string, unknown>) {
  return [...stores.entries()].map(([key, data]) => variationFromFirestore(key, key === id ? { ...data, ...set } : data))
}
const liveOrder = (rows: Variation[]) => variationTrackerOrder(rows.filter((row) => !row.isDeleted))

test('VO-003 → VO-011 above open VO-004 and VO-005: the write moves it to the last place (sequence 3), no pending renumber', () => {
  // Places 1–3: VO-003, VO-004, VO-005 open; VO-011 a removed, never-sent variation (reused after the question).
  const stores = docs([
    ['v3', stored(3, { sequence: 1 })],
    ['v4', stored(4, { sequence: 2 })],
    ['v5', stored(5, { sequence: 3 })],
    ['v11', stored(11, { sequence: 4, isDeleted: true })],
  ])
  const out = run({ ask: ask('11', 'v3', true), stored: stores })
  assert.equal(out.to, 'VO-011')
  assert.equal(out.variationSet.sequence, 3, 'the new place is written with the number')
  assert.ok(Number.isInteger(out.variationSet.sequence))
  const rows = after(stores, 'v3', out.variationSet)
  // The bug 1.108.0 fixes: before, the plan over the stored order read VO-011 → VO-004, VO-004 → VO-005, VO-005 → VO-011.
  const plan = variationRenumberPlan({ rows, order: liveOrder(rows), prefix: 'VO-', padding: 3 })
  assert.deepEqual(plan.rows.filter((row) => row.changed), [], 'no pending renumber after the change')
  assert.deepEqual(liveOrder(rows), ['v4', 'v5', 'v3'])
})

test('a following drag or ↑ ↓ keeps the changed number on its variation', () => {
  const stores = docs([
    ['v3', stored(3, { sequence: 1 })],
    ['v4', stored(4, { sequence: 2 })],
    ['v5', stored(5, { sequence: 3 })],
  ])
  const out = run({ ask: ask('20', 'v3'), stored: stores })
  const rows = after(stores, 'v3', out.variationSet)
  // ↑ on VO-005 (swap with VO-004): only those two trade numbers; VO-020 stays on v3.
  const order = liveOrder(rows)
  const plan = variationRenumberPlan({ rows, order: [order[1], order[0], order[2]], prefix: 'VO-', padding: 3 })
  const v3 = plan.rows.find((row) => row.id === 'v3')
  assert.equal(v3?.to, 'VO-020')
  assert.equal(v3?.changed, false)
  assert.deepEqual(plan.rows.filter((row) => row.changed).map((row) => `${row.from}→${row.to}`).sort(), ['VO-004→VO-005', 'VO-005→VO-004'])
})

test('sequence goes to both places: variations/{id} (set) and the settings copies built from it', () => {
  const stores = docs([
    ['v3', stored(3, { sequence: 1 })],
    ['v4', stored(4, { sequence: 2 })],
    ['v5', stored(5, { sequence: 3 })],
  ])
  const out = run({ ask: ask('9', 'v3'), stored: stores })
  assert.equal(out.variationSet.sequence, 3)
  // The settings item copy takes the transaction's `sequence` over its own write (1.146.0 `variationRenumberCopyWrites`).
  const item = { ...stores.get('v3'), sequence: 7 }
  const copy = variationRenumberCopyWrites({ variationId: 'v3', stored: stores.get('v3'), set: out.variationSet, item, actorUserId: 'u1', atMs: 1, numberChange: { variations: [], tracker: null } })
  assert.equal(copy.item?.fields.sequence, 3)
  assert.equal(copy.item?.fields.voNumber, 'VO-009')
  // The settings log entry is the whole stored variation with `set` laid over it.
  assert.equal(copy.log?.fields.sequence, 3)
  assert.equal(copy.log?.fields.voNumber, 'VO-009')
  assert.equal(copy.log?.fields.heading, stores.get('v3')?.heading)
})

test('a job never given places (all sequence 0) writes no sequence: it already sorts by number', () => {
  const stores = docs([
    ['v3', stored(3, { sequence: 0 })],
    ['v4', stored(4, { sequence: 0 })],
  ])
  const out = run({ ask: ask('9', 'v3'), stored: stores })
  assert.ok(!('sequence' in out.variationSet))
})

test('a settings-only variation (no variations/{id} document) counts when the place is chosen, as on iOS', () => {
  const stores = docs([
    ['v3', stored(3, { sequence: 1 })],
    ['v4', stored(4, { sequence: 2 })],
  ])
  const screenOnly = [variationFromFirestore('v5', stored(5, { sequence: 3 }))]
  const without = run({ ask: ask('11', 'v3'), stored: stores })
  const withRow = run({ ask: ask('11', 'v3'), stored: stores, screenOnly })
  // Without it VO-011 would take place 2 (after VO-004); with it, place 3, after the settings-only VO-005.
  assert.equal(without.variationSet.sequence, 2)
  assert.equal(withRow.variationSet.sequence, 3)
  // The storage passes the same rows (stored + settings-only) to the preview and the settings copy's write.
  const source = fs.readFileSync(path.join(process.cwd(), 'lib/variations/variationStorage.ts'), 'utf8')
  assert.ok(source.includes('const readRows = [...[...current.entries()].map(([id, data]) => variationFromFirestore(id, data)), ...screenOnly]'))
  assert.ok(source.includes('variations: readRows.map(variationNumberChangeRow),'))
  assert.ok(source.includes('rows: [...[...stored.entries()].map(([key, data]) => variationFromFirestore(key, data)), ...alsoSaved].map(variationNumberChangeRow),'))
})
