/**
 * Two people on one material line or one catalogue item (rulebook §1 "Never re-save what you didn't change" and 1.9.0
 * "an edit of a deleted record is refused"): a save writes only what the person changed since the form opened. Web's own
 * stores on the in-memory Firestore.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import { FakeTimestamp, loadWithFakeFirestore, resetFirestore, store, trouble, writes } from '../testing/firestoreFake.ts'

const { useMaterialProjectStore: materials } = loadWithFakeFirestore<typeof import('./materialProjectStore.ts')>('../stores/materialProjectStore.ts')
const { useMaterialCatalogStore: catalogue } = loadWithFakeFirestore<typeof import('./materialCatalogStore.ts')>('../stores/materialCatalogStore.ts')

const ORG = 'ORG-1'
const JOB = 'b7f0c2d4-1111-4222-8333-444455556666'
const LINE = `organizations/${ORG}/materials/L1`
const ITEM = `organizations/${ORG}/materialCatalogue/C1`
const DELETED = 'This was deleted on another device.'

beforeEach(() => {
  resetFirestore({
    [LINE]: {
      id: 'L1', projectId: JOB, material: 'Clips', quantity: 10, unit: 'Box', orderUnit: 'Box', dayKey: '2026-12-23', status: 'draft',
      addedBy: 'Ann Test', addedByUserId: 'u1', addedAt: new FakeTimestamp(Date.parse('2026-12-23T09:00:00Z')),
    },
    [ITEM]: { id: 'C1', name: 'Clips', brand: 'Acme', defaultUnit: 'Number', category: 'Other', createdByUserId: 'u1', createdByName: 'Ann Test' },
  })
  materials.setState({ materials: [], sendRecords: [] })
  catalogue.setState({ items: [] })
})
const openLine = async () => {
  await materials.getState().loadProjectMaterials(ORG, JOB)
  return materials.getState().materials[0]
}
/** As the form sends it: every field of the opened line, with what the person typed over it. */
const saveLine = (opened: Awaited<ReturnType<typeof openLine>>, typed: Record<string, unknown>) =>
  materials.getState().saveMaterialLine(ORG, { ...opened, ...typed, addedByUserId: 'u2' }, opened)

test('M1: the quantity and the order a colleague made stay when only a note is typed on the older copy', async () => {
  const opened = await openLine()
  const sent = new FakeTimestamp(Date.parse('2026-12-23T11:00:00Z'))
  store.set(LINE, { ...store.get(LINE), quantity: 25, status: 'ordered', lastSentRequestType: 'Order', lastSentAt: sent })
  await saveLine(opened, { notes: 'Back gate' })
  const { updatedAt: _at, updatedBy: _by, updatedFrom: _from, ...written } = writes[0].data as Record<string, unknown>
  assert.deepEqual([writes.length, written], [1, { notes: 'Back gate' }])
  const shown = materials.getState().materials[0]
  assert.deepEqual([shown.quantity, shown.status, shown.lastSentRequestType, shown.notes, shown.addedByUserId], [25, 'ordered', 'Order', 'Back gate', 'u1'])
})

test('M1: what is typed goes in, also when a colleague saves in the same moment', async () => {
  const opened = await openLine()
  trouble.meanwhile.push(() => store.set(LINE, { ...store.get(LINE), notes: 'Theirs' }))
  await saveLine(opened, { quantity: 12 })
  assert.deepEqual([store.get(LINE)?.quantity, store.get(LINE)?.notes, materials.getState().materials[0].notes], [12, 'Theirs', 'Theirs'])
})

test('M1: a line deleted meanwhile is refused and not made again, also when the live list has dropped it', async () => {
  const opened = await openLine()
  store.delete(LINE)
  materials.setState({ materials: [] })
  await assert.rejects(saveLine(opened, { notes: 'Late' }), { message: DELETED })
  assert.equal(store.has(LINE), false)
  // A new line is still added.
  const { id: _id, ...fresh } = opened
  await materials.getState().saveMaterialLine(ORG, { ...fresh, addedByUserId: 'u2' }, null)
  assert.equal(materials.getState().materials.length, 1)
  assert.match(readFileSync(new URL('../../components/projects/materials/MaterialsAddSheet.tsx', import.meta.url), 'utf8'), /\}, existing\)/)
})

const openItem = () => ({
  id: 'C1', name: 'Clips', brand: 'Acme', defaultUnit: 'Number' as const, orderUnit: 'Each' as const, category: 'Other', createdAt: new Date('2026-12-01T00:00:00Z'),
  createdByUserId: 'u1', createdByName: 'Ann Test',
})

test('M2: the product code a colleague added stays when the size is changed on the older copy', async () => {
  const opened = openItem()
  store.set(ITEM, { ...store.get(ITEM), productCode: 'AC-1' })
  await catalogue.getState().saveItem(ORG, { ...opened, size: '10 mm' }, opened)
  const { updatedAt: _at, updatedBy: _by, updatedFrom: _from, ...written } = writes[0].data as Record<string, unknown>
  assert.deepEqual(written, { size: '10 mm' })
  assert.deepEqual([store.get(ITEM)?.productCode, catalogue.getState().items[0].productCode, catalogue.getState().items[0].size], ['AC-1', 'AC-1', '10 mm'])
})

test('M2: a deleted item is refused and not made again; a new one is still added', async () => {
  const opened = openItem()
  store.delete(ITEM)
  await assert.rejects(catalogue.getState().saveItem(ORG, { ...opened, size: '10 mm' }, opened), { message: DELETED })
  assert.equal(store.has(ITEM), false)
  await catalogue.getState().saveItem(ORG, { ...opened, id: 'C2' }, null)
  assert.equal(store.get(`organizations/${ORG}/materialCatalogue/C2`)?.name, 'Clips')
  const screen = readFileSync(new URL('../../components/materials/MaterialCatalogueScreen.tsx', import.meta.url), 'utf8')
  assert.match(screen, /existingId \? editor : null\)/)
  assert.match(screen, /refusedWriteMessage\(error, 'Could not save material'\)/)
})
