/** Point 131: a ready-made qualification the company deletes stays deleted, through web's own reads and writes on the in-memory Firestore. */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { Operative } from '../../types/index.ts'
import { missingStarterQualificationCodes } from '../canonical/organizationSettings.ts'
import { STARTER_QUALIFICATION_LIBRARY } from '../canonical/starterQualificationLibrary.ts'
import { loadWithFakeFirestore, resetFirestore, store } from '../testing/firestoreFake.ts'

const library = loadWithFakeFirestore<typeof import('./starterLibrary.ts')>('../qualifications/starterLibrary.ts')
const storage = loadWithFakeFirestore<typeof import('./orgQualificationStorage.ts')>('../qualifications/orgQualificationStorage.ts')
const { useAuthStore } = loadWithFakeFirestore<typeof import('../stores/authStore.ts')>('../stores/authStore.ts')

const ORG = 'org-1'
const at = (id: string) => `organizations/${ORG}/qualifications/${id}`
const first = STARTER_QUALIFICATION_LIBRARY[0]
const holds = [{ qualifications: [{ id: first.code, name: first.name, createdAt: new Date(0) }] }] as unknown as Operative[]

beforeEach(async () => {
  resetFirestore({ [`organizations/${ORG}`]: { name: 'Site Ltd' }, [at('own')]: { name: 'House rules', hasEndDate: false } })
  useAuthStore.setState({ organization: { id: ORG } as never })
})

test('a deleted ready-made entry does not come back, not even while somebody has it', async () => {
  const before = await library.loadOrganisationQualificationsEnsuringStarter(ORG)
  assert.equal(before.rows.length, STARTER_QUALIFICATION_LIBRARY.length + 1)
  await library.deleteOrganisationQualification(ORG, before.rows.find((row) => row.id === first.code)!)
  const after = await library.loadOrganisationQualificationsEnsuringStarter(ORG)
  assert.equal(after.rows.some((row) => row.id === first.code), false)
  assert.equal(after.rows.length, STARTER_QUALIFICATION_LIBRARY.length)
  const restored = await storage.restoreOrganisationQualificationsFromAssignments(ORG, holds, after)
  assert.equal(restored.rows.some((row) => row.name === first.name), false)
})

test('the mark holds no name, and its id keeps today’s apps from writing the row again', async () => {
  const before = await library.loadOrganisationQualificationsEnsuringStarter(ORG)
  await library.deleteOrganisationQualification(ORG, before.rows.find((row) => row.id === first.code)!)
  const mark = store.get(at(first.code)) as Record<string, unknown>
  assert.deepEqual([mark.removed, mark.removedName, 'name' in mark, 'code' in mark], [true, first.name, false, false])
  const ids = [...store.keys()].filter((path) => path.startsWith(at(''))).map((path) => path.slice(at('').length))
  assert.deepEqual(missingStarterQualificationCodes(ids, [first.code]), [])
})

test('an entry of the company’s own is deleted as before', async () => {
  await library.deleteOrganisationQualification(ORG, { id: 'own', name: 'House rules' })
  assert.equal(store.has(at('own')), false)
})

test('an entry with a name is an entry, whatever is left beside it', async () => {
  resetFirestore({ [at(first.code)]: { removed: true, removedName: 'Old', name: 'New name', hasEndDate: false } })
  const { rows, removed } = await storage.loadOrganisationQualificationLibrary(ORG)
  assert.deepEqual([rows.map((row) => row.name), removed], [['New name'], []])
})
