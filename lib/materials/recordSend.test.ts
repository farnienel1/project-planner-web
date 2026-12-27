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
import { MATERIAL_SEND_NOT_CONFIRMED, MATERIAL_SEND_NOT_RECORDED, confirmMaterialSend } from './recordSend.ts'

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

/** What the person is told: the line on the card, and each pop-up. */
let said = { card: 0, popUps: [] as string[], ms: 0 }
let open = true
const send = (ids = ['L1', 'L2'], timeoutMs = 1000, giveUpMs = 5000) =>
  confirmMaterialSend(
    [materials.getState().saveSendRecord('org', SEND), materials.getState().updateMaterialWorkflowStatuses('org', ids, 'order')],
    {
      sent: 'Order placed',
      sheetOpen: () => open,
      onCard: () => (said.card += 1),
      popUp: (text, ms) => {
        said.popUps.push(text)
        said.ms = ms
      },
    },
    timeoutMs,
    giveUpMs
  )
const told = () => [said.card, said.popUps]
const FAILED = `Order placed. ${MATERIAL_SEND_NOT_RECORDED}`

beforeEach(() => {
  said = { card: 0, popUps: [], ms: 0 }
  open = true
  resetFirestore({ [LINE('L1')]: { status: 'draft' }, [LINE('L2')]: { status: 'draft' } })
  signInAs('u1')
  materials.setState({ materials: [line('L1'), line('L2')], sendRecords: [] })
})

test('all saved: nothing more is said', async () => {
  await send()
  assert.deepEqual([documents.has(HISTORY), documents.get(LINE('L1'))?.status, documents.get(LINE('L2'))?.status], [true, 'ordered', 'ordered'])
  assert.deepEqual([statuses(), materials.getState().sendRecords.length, told()], [['L1 ordered', 'L2 ordered'], 1, [0, []]])
})

test('a refused history is said, and the lines are marked all the same, so nobody orders them again', async () => {
  refused.add(HISTORY)
  await send()
  assert.deepEqual([documents.get(LINE('L1'))?.status, statuses(), told()], ['ordered', ['L1 ordered', 'L2 ordered'], [1, []]])
})

test('refused while the sheet was closed during "Sending…": the pop-up says it, for ten seconds', async () => {
  refused.add(HISTORY)
  open = false
  await send()
  assert.deepEqual([told(), said.ms], [[0, [FAILED]], 10_000])
})

test('one line whose mark is refused is said; the others are marked', async () => {
  refused.add(LINE('L1'))
  await send()
  await tick()
  assert.deepEqual([documents.has(HISTORY), documents.get(LINE('L2'))?.status, statuses(), told()], [true, 'ordered', ['L1 draft', 'L2 ordered'], [1, []]])
})

test('a line a colleague has just deleted has nothing to mark, and a record saved although its answer was lost is there: neither is a failure', async () => {
  documents.delete(LINE('L1'))
  weakSignal.lostAnswers = 1
  await send()
  assert.deepEqual([documents.has(HISTORY), documents.get(LINE('L2'))?.status, documents.has(LINE('L1')), told()], [true, 'ordered', false, [0, []]])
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
  await send(['L1'], 5)
  assert.equal(writes.length, 0)
  materials.setState({ materials: [line('L1'), line('L9')] })
  await land()
  assert.deepEqual(writes.map((row) => row.path).sort(), [HISTORY, LINE('L1')])
  assert.deepEqual([statuses(), materials.getState().sendRecords.length, told()], [['L1 ordered', 'L9 draft'], 1, [0, []]])
})

test('what lands after another company was opened is not put on its page', async () => {
  adoptCurrentOrganization('org', 'u1')
  try {
    const land = noSignal()
    await send(['L1'], 5)
    adoptCurrentOrganization('org-2', 'u1')
    materials.setState({ materials: [line('X1')], sendRecords: [] })
    await land()
    assert.deepEqual([documents.has(HISTORY), statuses(), materials.getState().sendRecords.length, told()], [true, ['X1 draft'], 0, [0, []]])
  } finally {
    resetOrganizationContextForTests()
  }
})

test('no answer in time and refused after all: said then, on the card, or by the pop-up when it is closed', async () => {
  for (const stillOpen of [true, false]) {
    said = { card: 0, popUps: [], ms: 0 }
    const land = noSignal()
    refused.add(HISTORY)
    await send(['L1'], 5)
    assert.deepEqual(told(), [0, []])
    open = stillOpen
    await land()
    assert.deepEqual(told(), stillOpen ? [1, []] : [0, [FAILED]])
  }
})

test('no answer at all: said once that it is not confirmed; saved after that, nothing more', async () => {
  const land = noSignal()
  const keepAlive = setTimeout(() => undefined, 500)
  await send(['L1'], 5, 20)
  await new Promise((resolve) => setTimeout(resolve, 60))
  clearTimeout(keepAlive)
  assert.deepEqual([told(), said.ms], [[0, [`Order placed. ${MATERIAL_SEND_NOT_CONFIRMED}`]], 10_000])
  await land()
  assert.deepEqual([documents.has(HISTORY), said.popUps.length, said.card], [true, 1, 0])
})

test('the words are true whether the history or the mark of a line failed; the sheet shows them and never waits by itself', () => {
  assert.equal(MATERIAL_SEND_NOT_RECORDED, 'The history or the status of the items could not be updated. Do not send it again.')
  assert.match(MATERIAL_SEND_NOT_CONFIRMED, /not confirmed yet.*Keep this page open and do not send it again\.$/)
  const sheet = readFileSync(new URL('../../components/projects/materials/MaterialsSendListSheet.tsx', import.meta.url), 'utf8')
  assert.match(sheet, /await confirmMaterialSend\(recording, \{\s+sent: sentTitle\(type\),\s+sheetOpen: \(\) => sheetOpen\.current,\s+onCard: \(\) => setNotRecorded\(true\),\s+popUp: toast,/)
  assert.match(sheet, /sheetOpen\.current = true\s+return \(\) => \{\s+sheetOpen\.current = false/)
  assert.match(sheet, /\{notRecorded \? \(\s*<p [^>]*role="alert">\s*\{MATERIAL_SEND_NOT_RECORDED\}/)
  assert.doesNotMatch(sheet, /await saveSendRecord|await updateMaterialWorkflowStatuses/)
})
