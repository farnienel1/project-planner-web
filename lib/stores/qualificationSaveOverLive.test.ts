/**
 * A person's qualifications are saved over the row as the server has it: a save made on an older copy never puts back
 * what somebody else changed. Web's own store on the in-memory Firestore.
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { Operative } from '../../types/index.ts'
import { loadWithFakeFirestore, resetFirestore, signInAs, store, trouble, writes } from '../testing/firestoreFake.ts'

const { useOperativeStore } = loadWithFakeFirestore<typeof import('./operativeStore.ts')>('../stores/operativeStore.ts')
const PATH = 'organizations/org-1/operatives/OP1'
const card = (id: string, name: string) => ({ id, name, category: 'Safety', isRequired: true })
const CSCS = card('Q1', 'CSCS')
const IPAF = card('Q2', 'IPAF')
const FIRST_AID = card('Q3', 'First aid')
const stored = (qualifications: unknown[], certificates: Record<string, string> = {}) => ({
  id: 'OP1', firstName: 'Sam', lastName: 'Lee', email: 'sam@x.test', isActive: true, organizationId: 'org-1', qualifications, qualificationCertificateURLs: certificates,
})
const names = () => (store.get(PATH)?.qualifications as Array<{ name: string }>).map((row) => row.name)

beforeEach(() => {
  resetFirestore({ [PATH]: stored([CSCS, IPAF], { Q1: 'https://files.test/cscs.pdf' }) })
  signInAs('ann')
})
/** What this browser shows: the row before the colleague's change. */
function shown() {
  const row = { ...stored([CSCS, IPAF], { Q1: 'https://files.test/cscs.pdf' }), startDate: new Date(0), createdAt: new Date(0), updatedAt: new Date(0) } as unknown as Operative
  useOperativeStore.setState({ operatives: [row], operativesLoadedOrgId: 'org-1' })
  return row
}
const save = (row: Operative, change: Partial<Operative>) => useOperativeStore.getState().patchOperativeQualifications('org-1', { ...row, ...change }, row)

test('a qualification added here keeps the one a colleague added and does not bring back the one they removed', async () => {
  const row = shown()
  store.set(PATH, { ...store.get(PATH), qualifications: [CSCS, FIRST_AID] })
  const slinger = card('Q4', 'Slinger')
  await save(row, { qualifications: [...row.qualifications, slinger] as never })
  assert.deepEqual(names(), ['CSCS', 'First aid', 'Slinger'])
  const onScreen = useOperativeStore.getState().operatives.find((entry) => entry.id === 'OP1')
  assert.deepEqual(onScreen?.qualifications.map((entry) => entry.name), ['CSCS', 'First aid', 'Slinger'])
})

test('a change that lands while this save is under way is kept too', async () => {
  const row = shown()
  trouble.meanwhile.push(() => store.set(PATH, { ...store.get(PATH), qualifications: [CSCS, IPAF, FIRST_AID] }))
  await save(row, { qualifications: [CSCS] as never, qualificationCertificateURLs: {} })
  assert.deepEqual(names(), ['CSCS', 'First aid'])
  assert.deepEqual(store.get(PATH)?.qualificationCertificateURLs, {}, 'the certificate taken off here is gone')
})

test('nothing changed: nothing is written; a row deleted meanwhile is refused and not made again', async () => {
  const row = shown()
  await save(row, {})
  assert.equal(writes.length, 0)
  store.delete(PATH)
  await assert.rejects(save(row, { qualifications: [CSCS] as never }))
  assert.equal(store.has(PATH), false)
})
