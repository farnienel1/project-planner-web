/**
 * After a quote or an order was emailed: the history and the lines' marks are saved, the sheet says so when that failed,
 * and it never waits for ever. Web's own store on the in-memory Firestore.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import { adoptCurrentOrganization, resetOrganizationContextForTests } from '../canonical/engine.ts'
import { loadWithFakeFirestore, refused, resetFirestore, signInAs, store as documents, weakSignal, writes } from '../testing/firestoreFake.ts'
import type { MaterialSendRecord, ProjectMaterialLine } from '@/types'
import { MATERIAL_SEND_NOT_RECORDED, materialSendNotRecorded } from './recordSend.ts'

const { useMaterialProjectStore: materials } = loadWithFakeFirestore<typeof import('../stores/materialProjectStore.ts')>('../stores/materialProjectStore.ts')
const HISTORY = 'organizations/org/materialSendRecords/S1'
const LINE = (id: string) => `organizations/org/materials/${id}`
const SEND = {
  id: 'S1', projectId: 'P1', requestType: 'order', sentAt: new Date('2026-12-27T09:00:00Z'), materialsDate: new Date('2026-12-28T00:00:00Z'),
  sentBy: 'Ann Test', recipients: [{ name: 'Bob', email: 'bob@x.test' }], lines: [{ materialId: 'L1', name: 'Clips', quantity: 1, unit: 'Number' }],
} as unknown as MaterialSendRecord
const line = (id: string) => ({ id, projectId: 'P1', material: 'Clips', quantity: 1, status: 'draft' }) as unknown as ProjectMaterialLine
const statuses = () => materials.getState().materials.map((row) => `${row.id} ${row.status}`)
const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

let late = 0
const send = (ids = ['L1', 'L2'], timeoutMs = 1000) =>
  materialSendNotRecorded(
    [materials.getState().saveSendRecord('org', SEND), materials.getState().updateMaterialWorkflowStatuses('org', ids, 'order')],
    () => (late += 1),
    timeoutMs
  )

beforeEach(() => {
  late = 0
  resetFirestore({ [LINE('L1')]: { status: 'draft' }, [LINE('L2')]: { status: 'draft' } })
  signInAs('u1')
  materials.setState({ materials: [line('L1'), line('L2')], sendRecords: [] })
})

test('all saved: nothing more is said', async () => {
  assert.equal(await send(), false)
  assert.deepEqual([documents.has(HISTORY), documents.get(LINE('L1'))?.status, documents.get(LINE('L2'))?.status], [true, 'ordered', 'ordered'])
  assert.deepEqual([statuses(), materials.getState().sendRecords.length, late], [['L1 ordered', 'L2 ordered'], 1, 0])
})

test('a refused history is said, and the lines are marked all the same, so nobody orders them again', async () => {
  refused.add(HISTORY)
  assert.equal(await send(), true)
  assert.deepEqual([documents.get(LINE('L1'))?.status, statuses()], ['ordered', ['L1 ordered', 'L2 ordered']])
})

test('one line whose mark is refused is said; the others are marked', async () => {
  refused.add(LINE('L1'))
  assert.equal(await send(), true)
  await tick()
  assert.deepEqual([documents.has(HISTORY), documents.get(LINE('L2'))?.status, statuses()], [true, 'ordered', ['L1 draft', 'L2 ordered']])
})

test('a line a colleague has just deleted has nothing to mark, and a record saved although its answer was lost is there: neither is a failure', async () => {
  documents.delete(LINE('L1'))
  weakSignal.lostAnswers = 1
  assert.equal(await send(), false)
  assert.deepEqual([documents.has(HISTORY), documents.get(LINE('L2'))?.status, documents.has(LINE('L1'))], [true, 'ordered', false])
})

/** Both saves wait for the server until the answer is given back. */
function noSignal() {
  let land = () => undefined as void
  weakSignal.held = new Promise<void>((resolve) => (land = resolve))
  return async () => {
    land()
    await tick()
  }
}

test('no answer in time: the sheet goes on, and what lands later is there once and goes onto the list as it is then', async () => {
  const land = noSignal()
  assert.equal(await send(['L1'], 5), false)
  assert.equal(writes.length, 0)
  materials.setState({ materials: [line('L1'), line('L9')] })
  await land()
  assert.deepEqual(writes.map((row) => row.path).sort(), [HISTORY, LINE('L1')])
  assert.deepEqual([statuses(), materials.getState().sendRecords.length, late], [['L1 ordered', 'L9 draft'], 1, 0])
})

test('what lands after another company was opened is not put on its page', async () => {
  adoptCurrentOrganization('org', 'u1')
  try {
    const land = noSignal()
    assert.equal(await send(['L1'], 5), false)
    adoptCurrentOrganization('org-2', 'u1')
    materials.setState({ materials: [line('X1')], sendRecords: [] })
    await land()
    assert.deepEqual([documents.has(HISTORY), statuses(), materials.getState().sendRecords.length, late], [true, ['X1 draft'], 0, 0])
  } finally {
    resetOrganizationContextForTests()
  }
})

test('no answer in time and refused after all: said then', async () => {
  const land = noSignal()
  refused.add(HISTORY)
  assert.equal(await send(['L1'], 5), false)
  assert.equal(late, 0)
  await land()
  assert.equal(late, 1)
})

test('the sheet waits by `materialSendNotRecorded` and says the one line only then', () => {
  assert.equal(MATERIAL_SEND_NOT_RECORDED, 'It could not be added to the history. Do not send it again.')
  const sheet = readFileSync(new URL('../../components/projects/materials/MaterialsSendListSheet.tsx', import.meta.url), 'utf8')
  assert.match(sheet, /const notRecorded = await materialSendNotRecorded\(recording, /)
  assert.match(sheet, /setConfirmation\(\{[^}]*notRecorded \}\)/)
  assert.match(sheet, /\{confirmation\.notRecorded \? \(\s*<p [^>]*role="alert">\s*\{MATERIAL_SEND_NOT_RECORDED\}/)
  assert.doesNotMatch(sheet, /await saveSendRecord|await updateMaterialWorkflowStatuses/)
})
