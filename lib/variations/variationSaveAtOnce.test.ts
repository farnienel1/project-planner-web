/**
 * Rulebook 1.168.0 §22 "Saving a variation" (P658, P659), through web's own storage code: two saves of one job at the
 * same moment, a save whose answer was lost, and variations an older iPhone filed under the job's id in capitals. The
 * same on the Firestore emulator with the real rules: `tests/variationSaves.rules.test.ts`.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { atSizeLimit, loadWithFakeFirestore, missingRefused, refused, resetFirestore, signInAs, store, trouble, writes } from '../testing/firestoreFake.ts'
import { storedVariation } from '../testing/r1146Golden.fixtures.ts'
import { stableManagerId } from '../canonical/staffAccess.ts'
import { jobIdByVariationParent } from './variationFallback.ts'
import { variationSaveInTime } from './variationSaveLimit.ts'

type Storage = typeof import('./variationStorage.ts')
type Data = Record<string, unknown>
const storage = loadWithFakeFirestore<Storage>('../variations/variationStorage.ts')
const firestore = loadWithFakeFirestore<{ runTransaction: (...args: unknown[]) => Promise<unknown> }>('firebase/firestore')

const VO = 'organizations/org/variations/'
const SETTINGS = 'organizations/org/settings/'
const LOG = `${SETTINGS}variations_JOB-1`
const TRACKER = 'organizations/org/variationTrackers/JOB-1'
const actor = { uid: 'U-MGR', name: 'Max Manager' }

/** VO-001 to VO-003 saved in all three places, as every app saves them. */
function job(parentId = 'JOB-1', filedUnder = parentId): Record<string, Data> {
  const rows = [1, 2, 3].map((n) => storedVariation(`v${n}`, `VO-00${n}`, n, { parentId: filedUnder }))
  const docs: Record<string, Data> = {
    [`organizations/org/variationTrackers/${parentId}`]: { parentId, parentType: 'project', enabled: true, prefix: 'VO-', padding: 3, version: 4 },
    [`${SETTINGS}variations_${filedUnder}`]: { parentId: filedUnder, parentType: 'project', organizationId: 'org', recordType: 'variationLog', items: rows, updatedAt: rows[0].updatedAt },
  }
  for (const row of rows) {
    docs[VO + row.id] = row
    docs[`${SETTINGS}variationItem_${row.id}`] = { ...row, recordType: 'variationItem', organizationId: 'org' }
  }
  return docs
}

function start(docs: Record<string, Data>) {
  resetFirestore(docs)
  signInAs(actor.uid)
}
const saved = () => [...store.entries()].filter(([path]) => path.startsWith(VO)).map(([path, data]) => storage.variationFromFirestore(path.slice(VO.length), data))
const logItems = () => (store.get(LOG)?.items ?? []) as Data[]
const numbers = () => saved().map((row) => row.voNumber).sort()
const add = (extra: Partial<Parameters<Storage['createVariation']>[0]> = {}) =>
  storage.createVariation({
    organizationId: 'org', parentType: 'project', parentId: 'JOB-1', parentName: 'Riverside', origin: 'app', voNumber: 'VO-004',
    heading: 'New wall', description: 'Text', labour: [], materials: [], evidence: [], actor, ...extra,
  })

test('P658: two people add from the same list; the second is refused and nothing of theirs is written', async () => {
  start(job())
  const existingRows = saved()
  await add({ existingRows, heading: 'Mine' })
  const before = writes.length
  await assert.rejects(add({ existingRows, heading: 'Theirs' }), { message: 'VO-004 is already used on this job. Pick another number.' })
  assert.equal(writes.length, before)
  assert.deepEqual(numbers(), ['VO-001', 'VO-002', 'VO-003', 'VO-004'])
})

test('P658: the other save lands between this one reading and writing; it runs again on what they saved', async () => {
  start(job())
  const existingRows = saved()
  trouble.meanwhile.push(() => {
    const theirs = storedVariation('theirs', 'VO-004', 4)
    store.set(`${VO}theirs`, theirs)
    store.set(LOG, { ...store.get(LOG), items: [...logItems(), theirs] })
  })
  await assert.rejects(add({ existingRows }), /VO-004 is already used on this job/)
  assert.deepEqual(numbers(), ['VO-001', 'VO-002', 'VO-003', 'VO-004'])
  // With no number typed (the tracker's quick add) the next number and place are worked out again.
  const next = await add({ existingRows, origin: 'tracker', voNumber: undefined })
  assert.deepEqual([next.voNumber, next.sequence], ['VO-005', 5])
})

test('P658: the variation, its copy and its log entry are saved together or not at all', async () => {
  start(job())
  const row = await add({ id: 'NEW-1', existingRows: saved() })
  assert.deepEqual(writes.map((write) => write.path), [`${VO}NEW-1`, `${SETTINGS}variationItem_NEW-1`, LOG])
  assert.equal(row.saveOutcome.copiesFailed.length, 0)
  assert.deepEqual(logItems().map((item) => item.id), ['v1', 'v2', 'v3', 'NEW-1'])

  start(job())
  refused.add(LOG)
  await assert.rejects(add({ existingRows: saved() }), /refused/)
  assert.equal(writes.length, 0)
})

test('P658: an answer that is lost keeps the save, and the same form saved again never adds a second one', async () => {
  start(job())
  const existingRows = saved()
  trouble.lostAnswers = 1
  const row = await add({ id: 'NEW-1', existingRows })
  assert.deepEqual([row.id, row.voNumber, row.sequence, row.heading], ['NEW-1', 'VO-004', 4, 'New wall'])
  assert.deepEqual(numbers(), ['VO-001', 'VO-002', 'VO-003', 'VO-004'])
  assert.equal(writes.length, 3, 'written once')

  // Pressed again (the first press ended in an error on the screen). The list on screen already holds it.
  writes.length = 0
  const again = await add({ id: 'NEW-1', existingRows: saved() })
  assert.deepEqual([again.id, again.voNumber, again.saveOutcome.copiesFailed], ['NEW-1', 'VO-004', []])
  assert.deepEqual(writes.filter((write) => write.path.startsWith(VO)), [], 'nothing changed, so the variation is not written')
  assert.equal(numbers().length, 4)

  // With more typed since: that goes in as an edit. The number stays the one it was saved with.
  const edited = await add({ id: 'NEW-1', existingRows: saved(), heading: 'New wall, east', voNumber: 'VO-009' })
  assert.deepEqual([edited.voNumber, edited.heading], ['VO-004', 'New wall, east'])
  const [, stored] = [...store.entries()].find(([path]) => path === `${VO}NEW-1`)!
  assert.deepEqual([stored.voNumber, stored.heading, stored.createdByUid], ['VO-004', 'New wall, east', actor.uid])
  assert.equal(logItems().find((item) => item.id === 'NEW-1')?.heading, 'New wall, east')
  assert.equal(numbers().length, 4)
})

test('P658: a job with no log yet starts one', async () => {
  start({})
  const row = await add({ voNumber: undefined })
  assert.equal(row.voNumber, 'VO-001')
  assert.deepEqual([store.get(LOG)?.recordType, store.get(LOG)?.parentId, logItems().length], ['variationLog', 'JOB-1', 1])
})

const order = (ids: string[], baseRows = saved()) =>
  storage.applyVariationOrder({
    organizationId: 'org', parentId: 'JOB-1', order: ids, baseRows, tracker: storage.trackerFromFirestore('JOB-1', store.get(TRACKER)), actor,
  })
const change = (typed: string, screenRows = saved()) =>
  storage.changeVariationNumber({
    organizationId: 'org', parentId: 'JOB-1', parentType: 'project', variationId: 'v3', typed, confirmedReuse: false, screenRows,
    role: { isAdmin: true, isSuperAdmin: false, isManager: false, isOperativeMode: false } as never, managesJob: false, actor,
  })
/** Someone else's Add while a renumber is between its reads and its commit. */
const addMeanwhile = (id: string, voNumber: string, sequence: number) =>
  trouble.meanwhile.push(() => {
    const theirs = storedVariation(id, voNumber, sequence)
    store.set(VO + id, theirs)
    store.set(LOG, { ...store.get(LOG), items: [...logItems(), theirs] })
  })

test('P658, renumber: a variation added at the same moment stops a drag and counts against a typed number', async () => {
  start(job())
  addMeanwhile('theirs', 'VO-004', 4)
  await assert.rejects(order(['v3', 'v1', 'v2']), { name: 'VariationsChangedError' })
  assert.equal(writes.length, 0)

  start(job())
  addMeanwhile('theirs', 'VO-010', 4)
  await assert.rejects(change('10'), /VO-010/)
  assert.equal(writes.length, 0)
})

test('P658, renumber: every moved variation keeps its log entry, and a lost answer is not a conflict with itself', async () => {
  start(job())
  trouble.lostAnswers = 1
  const moved = await order(['v3', 'v1', 'v2'])
  assert.deepEqual(moved.changed.map((row) => row.id).sort(), ['v1', 'v2', 'v3'])
  assert.deepEqual(moved.copiesFailed, [])
  assert.equal(writes.filter((write) => write.path === LOG).length, 1)
  const byId = new Map(saved().map((row) => [row.id, [row.voNumber, row.sequence]]))
  for (const item of logItems()) assert.deepEqual([item.voNumber, item.sequence], byId.get(String(item.id)), String(item.id))

  start(job())
  trouble.lostAnswers = 1
  const changed = await change('10')
  assert.deepEqual([changed.from, changed.to, changed.copiesFailed], ['VO-003', 'VO-010', false])
  assert.equal(writes.filter((write) => write.path === `${VO}v3`).length, 1)
  assert.equal(logItems().find((item) => item.id === 'v3')?.voNumber, 'VO-010')
})

test('P658: a log at the size limit never stops the variation: saved with the copy warning, and its number still counts', async () => {
  start(job())
  atSizeLimit.add(LOG)
  const existingRows = saved()
  const row = await add({ id: 'NEW-1', existingRows })
  assert.deepEqual([row.voNumber, row.sequence, row.saveOutcome.copiesFailed], ['VO-004', 4, ['log']])
  assert.ok(storage.variationCopyWarning(row.saveOutcome))
  assert.deepEqual(writes.map((write) => write.path), [`${VO}NEW-1`, `${SETTINGS}variationItem_NEW-1`, LOG])
  assert.deepEqual(Object.keys(writes[2].data as Data), ['updatedAt'], 'the log is only touched, so a save at the same moment runs again')
  assert.equal(logItems().length, 3)

  // The next person still has the old list; the log does not name VO-004, the variations do.
  await assert.rejects(add({ existingRows }), /VO-004 is already used on this job/)
  // At the same moment: the other save lands between this one's reads and its commit.
  trouble.meanwhile.push(() => {}, () => store.set(`${VO}theirs`, storedVariation('theirs', 'VO-005', 5)))
  await assert.rejects(add({ existingRows, voNumber: 'VO-005' }), /VO-005 is already used on this job/)

  // A log that never had an `updatedAt` has no room for one either: the variation still saves.
  const undated = job()
  delete undated[LOG].updatedAt
  start(undated)
  atSizeLimit.add(LOG)
  assert.deepEqual((await add({ existingRows: saved() })).saveOutcome.copiesFailed, ['log'])

  start(job())
  atSizeLimit.add(LOG)
  const moved = await order(['v3', 'v1', 'v2'])
  assert.deepEqual([moved.changed.length, [...moved.copiesFailed].sort()], [3, ['v1', 'v2', 'v3']])
  assert.deepEqual(saved().sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)).map((item) => item.id), ['v3', 'v1', 'v2'])
  assert.equal(store.get(`${SETTINGS}variationItem_v3`)?.voNumber, store.get(`${VO}v3`)?.voNumber, 'the item copy still follows')

  start(job())
  atSizeLimit.add(LOG)
  const changed = await change('10')
  assert.deepEqual([changed.from, changed.copiesFailed], ['VO-003', true])
  assert.equal(store.get(`${VO}v3`)?.voNumber, changed.to)
})

test('P658: a variation that is neither on screen nor in the log still counts, and stops a drag', async () => {
  const docs = job()
  docs[`${VO}theirs`] = storedVariation('theirs', 'VO-004', 4)
  start(docs)
  const existingRows = saved().filter((row) => row.id !== 'theirs')
  await assert.rejects(add({ existingRows }), /VO-004 is already used on this job/)
  const next = await add({ existingRows, origin: 'tracker', voNumber: undefined })
  assert.deepEqual([next.voNumber, next.sequence], ['VO-005', 5])
  await assert.rejects(order(['v3', 'v1', 'v2'], existingRows), { name: 'VariationsChangedError' })
})

test('a log entry stored without an id is never a new variation: the order can be dragged', async () => {
  const docs = job()
  const { id: _id, ...old } = storedVariation('x', 'VO-900', 9)
  for (const id of [undefined, '', '  ']) {
    start({ ...docs, [LOG]: { ...docs[LOG], items: [...(docs[LOG].items as Data[]), id === undefined ? old : { ...old, id }] } })
    const moved = await order(['v3', 'v1', 'v2'])
    assert.equal(moved.changed.length, 3)
    // Its number was issued, so it is not given out again.
    await assert.rejects(add({ existingRows: saved(), voNumber: 'VO-900' }), /VO-900 is already used on this job/)
  }
})

test('P658: an earlier press that landed while this one was saving keeps its number; what is typed now goes in', async () => {
  start(job())
  const existingRows = saved()
  trouble.meanwhile.push(() => {
    const earlier = storedVariation('NEW-1', 'VO-004', 4, { heading: 'First press', createdByUid: actor.uid })
    store.set(`${VO}NEW-1`, earlier)
    store.set(`${SETTINGS}variationItem_NEW-1`, { ...earlier, recordType: 'variationItem', organizationId: 'org' })
    store.set(LOG, { ...store.get(LOG), items: [...logItems(), earlier] })
  })
  const row = await add({ id: 'NEW-1', existingRows, heading: 'Second press' })
  assert.deepEqual([row.voNumber, row.heading], ['VO-004', 'Second press'])
  assert.equal(store.get(`${VO}NEW-1`)?.heading, 'Second press')
  assert.equal(numbers().length, 4)
})

test('P659: variations an older iPhone filed under the job id in capitals are listed, and keep their numbers', async () => {
  for (const jobId of ['3f2b6c1e-1111-4222-8333-444455556666', 'job_not_a_uuid']) {
    const legacy = stableManagerId(jobId)
    assert.notEqual(legacy, jobId)
    start(job(jobId, legacy))
    // No rows given: the storage reads the job's list itself.
    await assert.rejects(add({ parentId: jobId, voNumber: 'VO-003' }), /VO-003 is already used on this job/)
    const next = await add({ parentId: jobId, voNumber: undefined })
    assert.deepEqual([next.voNumber, next.sequence], ['VO-004', 4])
    assert.equal(store.get(VO + next.id)?.parentId, jobId, 'a new variation stores the job id itself')
    assert.equal(store.get(`${VO}v1`)?.parentId, legacy, 'an old one keeps the id it has')

    // Only the settings copy left (the variation document is unreadable to this person): still counted.
    start(job(jobId, legacy))
    for (const id of ['v1', 'v2', 'v3']) store.delete(VO + id)
    await assert.rejects(add({ parentId: jobId, voNumber: 'VO-002' }), /VO-002 is already used on this job/)

    // Another job's variation never counts.
    start(job('other-job'))
    assert.equal((await add({ parentId: jobId, voNumber: 'VO-003' })).voNumber, 'VO-003')
  }
})

test('P659: the company list files an old variation under its own job, and under no other', () => {
  const jobs = ['3f2b6c1e-1111-4222-8333-444455556666', 'job_not_a_uuid']
  const map = jobIdByVariationParent(jobs)
  for (const jobId of jobs) {
    assert.equal(map.get(jobId.toLowerCase()), jobId)
    assert.equal(map.get(stableManagerId(jobId).toLowerCase()), jobId)
  }
  assert.equal(map.get('someone-elses-job'), undefined)
  assert.equal(map.get(''), undefined)
})

/** The variation in its three places, without what only a copy carries. */
function places(id: string): Data[] {
  const { recordType: _recordType, organizationId: _organizationId, ...item } = store.get(`${SETTINGS}variationItem_${id}`)!
  const [one, copy, entry] = [store.get(VO + id)!, item, logItems().find((row) => row.id === id)!].map(({ updatedAt: _updatedAt, updatedBy: _by, updatedFrom: _from, ...rest }) => rest as Data)
  return [one, copy, entry]
}

test('two people add a line to one open variation: both lines stay, in all three places', async () => {
  start(job())
  const opened = saved().find((row) => row.id === 'v1')!
  const edit = (changes: object) => storage.updateVariation({ organizationId: 'org', actorUid: actor.uid, variation: { ...opened, ...changes }, base: opened })
  const names = (kind: string, row: Data) => ((row[kind] ?? []) as Data[]).map((line) => line.trade ?? line.name)
  const [labour, materials] = [names('labour', store.get(`${VO}v1`)!), names('materials', store.get(`${VO}v1`)!)]

  await edit({ labour: [...opened.labour, { id: 'LA', trade: 'Roofer', hours: 5, operatives: 1, hoursEach: 5 }], customLines: [...(opened.customLines ?? []), { id: 'CA', name: 'Skip', description: '', quantity: 1, cost: 200 }] })
  // The second save starts from the same opened copy; the first one's transaction lands in the middle of a third.
  trouble.meanwhile = [() => store.set(`${VO}v1`, { ...store.get(`${VO}v1`)!, subcontractorLines: [{ id: 'SX', name: 'Scaffold Ltd', quantity: 1, cost: 90 }] })]
  const outcome = await edit({
    labour: [...opened.labour, { id: 'LB', trade: 'Painter', hours: 7, operatives: 1, hoursEach: 7 }],
    materials: [...opened.materials, { id: 'MB', name: 'Paint', quantity: '2no', quantityValue: 2, unit: 'no' }],
    subcontractorLines: [...(opened.subcontractorLines ?? []), { id: 'SB', name: 'Lifts Ltd', quantity: 1, cost: 40 }],
  })
  assert.deepEqual(outcome.copiesFailed, [])
  const [one, copy, entry] = places('v1')
  assert.deepEqual(names('labour', one), [...labour, 'Roofer', 'Painter'])
  assert.deepEqual(names('materials', one), [...materials, 'Paint'])
  assert.deepEqual(names('customLines', one).at(-1), 'Skip')
  assert.deepEqual(names('subcontractorLines', one), ['Scaffold Ltd', 'Lifts Ltd'])
  assert.equal(one.totalLabourHours, (one.labour as Data[]).reduce((sum, line) => sum + Number(line.hours), 0), 'the total follows the merged lines')
  assert.equal(one.materialLineCount, (one.materials as Data[]).length)
  assert.deepEqual(copy, one, 'the item copy is the same')
  assert.deepEqual(entry, one, 'the log entry is the same')
})

test('an edit is saved in its three places or in none', async () => {
  start(job())
  const opened = saved().find((row) => row.id === 'v1')!
  refused.add(`${SETTINGS}variationItem_v1`)
  await assert.rejects(storage.updateVariation({ organizationId: 'org', actorUid: actor.uid, variation: { ...opened, heading: 'Edited' }, base: opened }), /refused/)
  assert.deepEqual([store.get(`${VO}v1`)!.heading, logItems()[0].heading], [opened.heading, opened.heading])
})

/** VO-003 as an iPhone build left it: its two settings copies, and no `variations/v3`, which the rules let nobody read. */
function copiesOnly(extra: Data = {}) {
  const docs = job()
  delete docs[`${VO}v3`]
  docs[`${SETTINGS}variationItem_v3`] = { ...docs[`${SETTINGS}variationItem_v3`], ...extra }
  start(docs)
  missingRefused.add('organizations/org/variations')
  return storage.variationFromFirestore('v3', store.get(`${SETTINGS}variationItem_v3`)!)
}
const main = () => store.get(`${VO}v3`)
const file = (id: string) => ({ id, storagePath: `files/${id}`, fileName: `${id}.jpg`, contentType: 'image/jpeg', uploadedAt: new Date('2026-12-20T09:00:00Z') }) as never

test('V1: a variation with only its settings copies can be submitted, edited, removed and given photos', async () => {
  const change = { organizationId: 'org', actorUid: actor.uid }

  let row = copiesOnly({ removedEvidence: [{ path: 'files/old', name: 'old.jpg', removedBy: 'U-MGR', removedAt: 1 }] })
  await storage.setVariationStatus({ organizationId: 'org', variation: row, status: 'submitted' as never, actor })
  assert.deepEqual([main()?.status, main()?.voNumber, main()?.voNumberLocked, main()?.isDeleted], ['submitted', 'VO-003', true, false])
  assert.deepEqual([main()?.recordType, main()?.organizationId], [undefined, undefined], 'the marks of a copy stay with the copy')
  assert.equal((main()?.removedEvidence as Data[]).length, 1, 'what the screen does not hold is kept')
  assert.equal(store.get(`${SETTINGS}variationItem_v3`)?.status, 'submitted')

  row = copiesOnly()
  const saved = await storage.updateVariation({ ...change, variation: { ...row, heading: 'Edited' }, base: row })
  assert.deepEqual([main()?.heading, main()?.createdByUid, saved.copiesFailed], ['Edited', row.createdByUid, []])

  row = copiesOnly()
  await storage.softDeleteVariation('org', row, actor.uid)
  assert.equal(main()?.isDeleted, true)

  row = copiesOnly()
  const linked = await storage.addVariationEvidence({ ...change, variation: row, entries: [file('p1')] })
  assert.deepEqual([linked.linked, linked.notLinked, linked.error], [['files/p1'], [], null])
  assert.equal((main()?.evidence as Data[]).some((entry) => entry.id === 'p1'), true)

  row = copiesOnly({ evidence: [{ id: 'p0', storagePath: 'files/p0', fileName: 'p0.jpg', uploadedAt: 1 }] })
  await storage.removeVariationEvidence({ ...change, variation: row, evidenceId: 'p0' })
  assert.deepEqual([(main()?.evidence as Data[]).length, (main()?.removedEvidence as Data[]).length], [0, 1])
})

test('V1: it can be dragged, given another number, and the tracker can be turned on', async () => {
  let row = copiesOnly()
  const moved = await order(['v3', 'v1', 'v2'], [...saved(), row])
  assert.deepEqual([moved.changed.map((item) => item.id).sort(), moved.copiesFailed], [['v1', 'v2', 'v3'], []])
  assert.deepEqual([main()?.voNumber, main()?.sequence], ['VO-001', 1])

  row = copiesOnly()
  assert.deepEqual([(await change('10', [...saved(), row])).to, main()?.voNumber], ['VO-010', 'VO-010'])

  copiesOnly()
  store.set(TRACKER, { ...store.get(TRACKER), enabled: false })
  await storage.enableTracker({ organizationId: 'org', parentId: 'JOB-1', parentType: 'project' as never, actorUid: actor.uid })
  assert.deepEqual([main()?.sequence, store.get(TRACKER)?.enabled], [3, true])
})

test('V1: the newest copy counts, a document somebody made meanwhile stands, and a real refusal is still told', async () => {
  let row = copiesOnly()
  const items = logItems().map((item) => (item.id === 'v3' ? { ...item, heading: 'Newer in the log', updatedAt: { toDate: () => new Date('2027-01-01T00:00:00Z'), toMillis: () => Date.parse('2027-01-01T00:00:00Z') } } : item))
  store.set(LOG, { ...store.get(LOG), items })
  await storage.setVariationStatus({ organizationId: 'org', variation: row, status: 'submitted' as never, actor })
  assert.equal(main()?.heading, 'Newer in the log')

  row = copiesOnly()
  trouble.meanwhile.push(() => store.set(`${VO}v3`, { ...storedVariation('v3', 'VO-003', 3), description: 'Theirs' }))
  await storage.updateVariation({ organizationId: 'org', actorUid: actor.uid, variation: { ...row, heading: 'Mine' }, base: row })
  assert.deepEqual([main()?.description, main()?.heading], ['Theirs', 'Mine'], 'never written over from a copy')

  // No copy at all: nothing is made up.
  row = copiesOnly()
  store.delete(`${SETTINGS}variationItem_v3`)
  store.set(LOG, { ...store.get(LOG), items: logItems().filter((item) => item.id !== 'v3') })
  await assert.rejects(storage.setVariationStatus({ organizationId: 'org', variation: row, status: 'submitted' as never, actor }), { code: 'permission-denied' })
  assert.equal(main(), undefined)
})

test('A variation somebody removed while its Edit page was open: every change is refused, nothing is written', async () => {
  start(job())
  const opened = saved().find((row) => row.voNumber === 'VO-002')!
  await storage.softDeleteVariation('org', opened, 'U-OTHER')
  const before = writes.length
  const gone = { message: 'This was deleted on another device.' }
  const base = { organizationId: 'org', actorUid: actor.uid }
  await assert.rejects(storage.updateVariation({ ...base, variation: { ...opened, heading: 'Typed meanwhile' }, base: opened }), gone)
  await assert.rejects(storage.setVariationStatus({ organizationId: 'org', variation: opened, status: 'submitted', actor }), gone)
  await assert.rejects(storage.removeVariationEvidence({ ...base, variation: opened, evidenceId: 'e1' }), gone)
  const file = { id: 'e9', name: 'photo.jpg', storagePath: 'organizations/org/e9.jpg', uploadedAt: new Date(), uploadedByUid: actor.uid }
  const linked = await storage.addVariationEvidence({ ...base, variation: opened, entries: [file as never] })
  assert.deepEqual([linked.linked, linked.notLinked, (linked.error as Error).message], [[], ['organizations/org/e9.jpg'], gone.message])
  assert.equal(writes.length, before)
  assert.equal(store.get(`${VO}${opened.id}`)?.heading, opened.heading)
  // Removing it once more is no error.
  await storage.softDeleteVariation('org', opened, actor.uid)
  assert.equal(store.get(`${VO}${opened.id}`)?.isDeleted, true)
})

test('A new variation saved by a press whose answer was lost, then removed: the next press is refused, a new id saves it', async () => {
  start(job())
  const first = await add({ id: 'new-1', existingRows: saved() })
  await storage.softDeleteVariation('org', first, 'U-OTHER')
  const before = writes.length
  await assert.rejects(add({ id: 'new-1', heading: 'Typed since' }), { name: 'MissingDocumentError', message: 'This was deleted on another device.' })
  assert.equal(writes.length, before)
  assert.equal(store.get(`${VO}new-1`)?.heading, 'New wall')
  const again = await add({ id: 'new-2', voNumber: undefined, heading: 'Typed since' })
  assert.equal(store.get(`${VO}new-2`)?.heading, 'Typed since')
  assert.notEqual(again.voNumber, first.voNumber)
})

test('Turning the tracker on is not stopped by a variation that is removed meanwhile', async () => {
  const docs = job()
  delete docs[TRACKER]
  // Removed on its own document; its settings copy is newer and does not know.
  docs[`${VO}v2`] = { ...docs[`${VO}v2`], isDeleted: true }
  docs[`${SETTINGS}variationItem_v2`] = { ...docs[`${SETTINGS}variationItem_v2`], updatedAt: new Date('2026-12-20T09:00:00Z') }
  start(docs)
  await storage.enableTracker({ organizationId: 'org', parentId: 'JOB-1', parentType: 'project', actorUid: actor.uid })
  assert.equal(store.get(TRACKER)?.enabled, true)
  assert.equal(store.get(`${VO}v2`)?.isDeleted, true)
})

/** The next save hangs until the function returned is called: the database client then runs it after all. */
function holdNextSave(): () => void {
  const run = firestore.runTransaction
  let go = () => {}
  const until = new Promise<void>((resolve) => { go = resolve })
  firestore.runTransaction = async (...args) => {
    firestore.runTransaction = run
    await until
    return run(...args)
  }
  return () => go()
}
const settled = (work: Promise<unknown> | undefined) => work?.then(() => 'saved', (error: Error) => error.message)

test('A save the sheet no longer waits for writes nothing when it gets through later: new, edit and status', async () => {
  start(job())
  const inTime = <T>(save: Parameters<typeof variationSaveInTime<T>>[0], late?: (work: Promise<T>) => void) =>
    variationSaveInTime((stillWanted) => {
      const work = save(stillWanted)
      late?.(work)
      return work
    }, 'late', 10)
  let first: Promise<unknown> | undefined
  const keep = (work: Promise<unknown>) => { first = work }
  // A new variation: the second press is what stays.
  let release = holdNextSave()
  await assert.rejects(inTime((stillWanted) => add({ id: 'new-1', heading: 'First words', existingRows: saved(), stillWanted }), keep), { message: 'late' })
  await inTime((stillWanted) => add({ id: 'new-1', heading: 'Second words', existingRows: saved(), stillWanted }))
  release()
  await settled(first)
  assert.equal(store.get(`${VO}new-1`)?.heading, 'Second words')
  // An edit, then a status.
  const base = saved()[0]
  const edit = (heading: string, stillWanted: () => void) =>
    storage.updateVariation({ organizationId: 'org', actorUid: actor.uid, variation: { ...base, heading }, base, stillWanted })
  release = holdNextSave()
  await assert.rejects(inTime((stillWanted) => edit('First words', stillWanted), keep), { message: 'late' })
  await inTime((stillWanted) => edit('Second words', stillWanted))
  release()
  assert.equal(await settled(first), 'late')
  assert.equal(store.get(VO + base.id)?.heading, 'Second words')
  release = holdNextSave()
  await assert.rejects(inTime((stillWanted) => storage.setVariationStatus({ organizationId: 'org', variation: base, status: 'submitted', actor, stillWanted }), keep), { message: 'late' })
  const before = store.get(VO + base.id)?.status
  release()
  assert.equal(await settled(first), 'late')
  assert.equal(store.get(VO + base.id)?.status, before)
})

test('The managers of the job hear once of a new variation, however often Save was pressed', async () => {
  start(job())
  const users = [{ id: 'U-BOSS', email: 'boss@site.test', firstName: 'Bo', surname: 'Boss', organizationId: 'org', isActive: true, passwordSet: true, permissions: { adminAccess: true, manager: false, operativeMode: false } }] as never
  const told = () => [...store.entries()].filter(([path]) => /notifications\//i.test(path))
  await add({ id: 'new-7', heading: 'First words', existingRows: saved(), users, managerIds: ['U-BOSS'] })
  await new Promise((resolve) => setTimeout(resolve, 5))
  const once = told().length
  assert.ok(once >= 1)
  await add({ id: 'new-7', heading: 'Second words', existingRows: saved(), users, managerIds: ['U-BOSS'] })
  await new Promise((resolve) => setTimeout(resolve, 5))
  assert.equal(told().length, once)
})
