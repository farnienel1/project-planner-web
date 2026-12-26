/**
 * Rulebook 1.179.0 §1 "Job keys": the website asks for a job's material lines and orders under every spelling of its id,
 * lists each once, and an edit or a delete reaches the document it came from. Web's own store on the in-memory Firestore.
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { variationParentIdForms } from '../canonical/variations.ts'
import { FakeTimestamp, listened, loadWithFakeFirestore, resetFirestore, signInAs, store, writes } from '../testing/firestoreFake.ts'

const { useMaterialProjectStore: materials } = loadWithFakeFirestore<typeof import('./materialProjectStore.ts')>('../stores/materialProjectStore.ts')

const ORG = 'ORG-1'
const JOB = 'b7f0c2d4-1111-4222-8333-444455556666'
const CAPITALS = JOB.toUpperCase()
const line = (projectId: string, material: string) => ({
  projectId, material, quantity: 2, unit: 'Number', dayKey: '2026-12-23', status: 'draft', addedBy: 'Pat', addedByUserId: 'u1',
  addedAt: new FakeTimestamp(Date.parse('2026-12-23T09:00:00Z')),
})
const order = (projectId: string) => ({ projectId, requestType: 'Order', sentAt: new FakeTimestamp(Date.parse('2026-12-23T10:00:00Z')), sentBy: 'Pat', recipients: [], lines: [] })

beforeEach(() => {
  resetFirestore({
    [`organizations/${ORG}/materials/OWN`]: line(JOB, 'Cable'),
    [`organizations/${ORG}/materials/OLD`]: line(CAPITALS, 'Clips'),
    [`organizations/${ORG}/materials/OTHER`]: line('another-job', 'Screws'),
    [`organizations/${ORG}/materialSendRecords/S-OWN`]: order(JOB),
    [`organizations/${ORG}/materialSendRecords/S-OLD`]: order(CAPITALS),
    [`organizations/${ORG}/materialSendRecords/S-OTHER`]: order('another-job'),
  })
  signInAs('u1')
  materials.setState({ materials: [], sendRecords: [] })
})
const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id).sort()

test('a job’s lines and orders in either spelling, each once', async () => {
  await materials.getState().loadProjectMaterials(ORG, JOB)
  assert.deepEqual(ids(materials.getState().materials), ['OLD', 'OWN'])
  await materials.getState().loadProjectMaterials(ORG, JOB)
  assert.deepEqual(ids(materials.getState().materials), ['OLD', 'OWN'], 'not twice after a second load')
  await materials.getState().loadSendRecords(ORG, JOB)
  assert.deepEqual(ids(materials.getState().sendRecords), ['S-OLD', 'S-OWN'])
})

test('the live list asks for the same spellings', () => {
  materials.getState().watchProjectMaterials(ORG, JOB)
  assert.deepEqual(listened, ['materials', 'materialSendRecords'].map((name) => ({ path: `organizations/${ORG}/${name}`, filters: [['projectId', 'in', [JOB, CAPITALS]]] })))
})

test('a changed quantity and a delete reach the document itself, and it keeps its spelling of the job', async () => {
  await materials.getState().loadProjectMaterials(ORG, JOB)
  const old = materials.getState().materials.find((row) => row.id === 'OLD')!
  await materials.getState().saveMaterialLine(ORG, { ...old, projectId: JOB, quantity: 5 })
  assert.deepEqual([...new Set(writes.map((write) => write.path))], [`organizations/${ORG}/materials/OLD`])
  assert.equal(writes.some((write) => 'projectId' in (write.data as object)), false)
  assert.equal(store.get(`organizations/${ORG}/materials/OLD`)?.projectId, CAPITALS)
  assert.equal(store.get(`organizations/${ORG}/materials/OLD`)?.quantity, 5)
  assert.deepEqual(ids(materials.getState().materials), ['OLD', 'OWN'])
  await materials.getState().deleteMaterialLine(ORG, 'OLD')
  assert.equal(store.has(`organizations/${ORG}/materials/OLD`), false)
  assert.equal(store.has(`organizations/${ORG}/materials/OWN`), true)
})

test('P782: a line stored without a day is on the day it was added, not on 1 January 1970', async () => {
  const { dayKey: _none, ...noDay } = line(JOB, 'Old')
  store.set(`organizations/${ORG}/materials/OWN`, noDay)
  await materials.getState().loadProjectMaterials(ORG, JOB)
  const row = materials.getState().materials.find((entry) => entry.id === 'OWN')!
  assert.equal(row.dayKey, '2026-12-23')
  assert.equal(row.date.toISOString(), '2026-12-23T00:00:00.000Z')
})

test('point 138: a job whose id is not a UUID also lists the lines an old iPhone filed under an id of its own making', async () => {
  const job = 'job_42'
  const made = variationParentIdForms(job)[1]
  store.set(`organizations/${ORG}/materials/NEW`, line(job, 'Cable'))
  store.set(`organizations/${ORG}/materials/VERY-OLD`, line(made, 'Clips'))
  store.set(`organizations/${ORG}/materialSendRecords/S-VERY-OLD`, order(made))
  await materials.getState().loadProjectMaterials(ORG, job)
  assert.deepEqual(ids(materials.getState().materials), ['NEW', 'VERY-OLD'])
  await materials.getState().loadSendRecords(ORG, job)
  assert.deepEqual(ids(materials.getState().sendRecords), ['S-VERY-OLD'])
  const old = materials.getState().materials.find((row) => row.id === 'VERY-OLD')!
  await materials.getState().saveMaterialLine(ORG, { ...old, projectId: job, quantity: 5 })
  assert.deepEqual([store.get(`organizations/${ORG}/materials/VERY-OLD`)?.projectId, store.get(`organizations/${ORG}/materials/VERY-OLD`)?.quantity], [made, 5])
})
