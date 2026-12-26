/**
 * Points 77 and 84: an operative is offered only the lines they added (`canManageMaterialLine`), an older one is made
 * theirs before the edit, and a material an admin types on a job joins the catalogue (`materialCatalogueItemFromLine`).
 * Web's own stores on the in-memory Firestore.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import type { User } from '../../types/index.ts'
import { FakeTimestamp, loadWithFakeFirestore, resetFirestore, signInAs, store, unreadable, writes } from '../testing/firestoreFake.ts'

const { useMaterialProjectStore: materials } = loadWithFakeFirestore<typeof import('./materialProjectStore.ts')>('../stores/materialProjectStore.ts')
const { useMaterialCatalogStore: catalogue } = loadWithFakeFirestore<typeof import('./materialCatalogStore.ts')>('../stores/materialCatalogStore.ts')
const access = loadWithFakeFirestore<typeof import('../materials/materialLineAccess.ts')>('../materials/materialLineAccess.ts')

const ORG = 'ORG-1'
const JOB = 'b7f0c2d4-1111-4222-8333-444455556666'
const LINES = `organizations/${ORG}/materials`
const ITEMS = `organizations/${ORG}/materialCatalogue`
const stored = (material: string, owner: Record<string, unknown>) => ({
  projectId: JOB, material, quantity: 2, unit: 'Number', dayKey: '2026-12-23', status: 'draft', addedBy: 'Pat Test', ...owner,
  addedAt: new FakeTimestamp(Date.parse('2026-12-23T09:00:00Z')),
})
const person = (id: string, extra: Record<string, unknown>) =>
  ({ id, firstName: 'Pat', surname: 'Test', email: `${id}@test.com`, ...extra }) as unknown as User
const pat = person('u1', { role: 'operative', permissions: { operativeMode: true } })
const manager = person('u2', { role: 'manager', permissions: { manager: true } })

beforeEach(() => {
  resetFirestore({
    [`${LINES}/MINE`]: stored('Cable', { addedByUserId: 'u1' }),
    [`${LINES}/THEIRS`]: stored('Clips', { addedByUserId: 'u9', addedBy: 'Sam Test' }),
    [`${LINES}/OLD`]: stored('Tape', {}),
    [`${ITEMS}/C1`]: { id: 'C1', name: 'Clips', brand: '', defaultUnit: 'Number', category: 'Other' },
  })
  signInAs('u1')
  materials.setState({ materials: [], sendRecords: [] })
})
const line = (id: string) => materials.getState().materials.find((row) => row.id === id)!

test('point 77: an operative is offered the lines they added and no others; a manager every line', async () => {
  await materials.getState().loadProjectMaterials(ORG, JOB)
  const offered = (user: User) => ['MINE', 'THEIRS', 'OLD'].filter((id) => access.canChangeMaterialLine(user, line(id)))
  assert.deepEqual(offered(pat), ['MINE', 'OLD'])
  assert.deepEqual(offered(manager), ['MINE', 'THEIRS', 'OLD'])
  assert.equal(access.canChangeMaterialLine(null, line('MINE')), false)
  assert.deepEqual(['MINE', 'THEIRS', 'OLD'].filter((id) => access.materialLineNeedsClaim(pat, line(id))), ['OLD'])
  assert.equal(access.materialLineNeedsClaim(manager, line('OLD')), false)
  const screen = readFileSync(new URL('../../components/projects/features/ProjectMaterialsSection.tsx', import.meta.url), 'utf8')
  assert.match(screen, /canManage=\{canChangeMaterialLine\(user, line\)\}/)
  assert.match(screen, /\{canManage \? \(\s*<button type="button" onClick=\{onOpen\}/)
})

test('point 77: an older line is made theirs in a write of its own, and then edited', async () => {
  await materials.getState().loadProjectMaterials(ORG, JOB)
  await materials.getState().saveMaterialLine(ORG, { ...line('OLD'), addedByUserId: 'u1', claimFirst: true, quantity: 5 })
  assert.deepEqual(writes[0].data, { addedByUserId: 'u1' })
  assert.equal(writes.length, 2)
  assert.equal((writes[1].data as { quantity?: number }).quantity, 5)
  assert.equal(store.get(`${LINES}/OLD`)?.addedByUserId, 'u1')
  assert.equal(line('OLD').addedByUserId, 'u1')
})

test('point 77: a manager who edits somebody else’s line leaves it theirs, on the screen too', async () => {
  await materials.getState().loadProjectMaterials(ORG, JOB)
  await materials.getState().saveMaterialLine(ORG, { ...line('THEIRS'), addedByUserId: 'u2', quantity: 5 })
  assert.equal(store.get(`${LINES}/THEIRS`)?.addedByUserId, 'u9')
  assert.equal(line('THEIRS').addedByUserId, 'u9')
})

const typed = { material: 'Conduit', brand: '', productCode: 'CON-20', orderUnit: 'Metre', category: 'Containment' }
const admin = { id: 'u3', name: 'Pat Test', role: { isAdmin: true } } as Parameters<ReturnType<typeof catalogue.getState>['addItemFromLine']>[2]
const added = () => [...store.keys()].filter((path) => path.startsWith(`${ITEMS}/`) && !path.endsWith('/C1'))

test('point 84: what an admin types on a job joins the catalogue once', async () => {
  await catalogue.getState().addItemFromLine(ORG, typed, admin)
  assert.equal(added().length, 1)
  const item = store.get(added()[0])!
  assert.deepEqual([item.name, item.productCode, item.orderUnit, item.category, item.createdByUserId, item.createdByName], ['Conduit', 'CON-20', 'Metre', 'Containment', 'u3', 'Pat Test'])
  await catalogue.getState().addItemFromLine(ORG, typed, admin)
  assert.equal(added().length, 1, 'the second line finds it there')
  await catalogue.getState().addItemFromLine(ORG, { ...typed, material: 'Clips', productCode: '' }, admin)
  assert.equal(added().length, 1, 'a name that is there already')
})

test('point 84: nothing for a picked item, for a manager, or when the catalogue cannot be read', async () => {
  await catalogue.getState().addItemFromLine(ORG, { ...typed, catalogueItemId: 'C1' }, admin)
  await catalogue.getState().addItemFromLine(ORG, typed, { ...admin, role: { isManager: true } as typeof admin.role })
  unreadable.add(ITEMS)
  await assert.rejects(catalogue.getState().addItemFromLine(ORG, typed, admin))
  assert.deepEqual(added(), [])
  const sheet = readFileSync(new URL('../../components/projects/materials/MaterialsAddSheet.tsx', import.meta.url), 'utf8')
  assert.match(sheet, /afterPrimaryWrite\(\s*'addItemFromLine'/)
})
