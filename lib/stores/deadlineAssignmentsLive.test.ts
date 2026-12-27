/** §1 `LIVE_COLLECTIONS` `deadlines`: an operative newly put on a deadline sees its job without a reload. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { listeners, listenerRefusals, listening, loadWithFakeFirestore, resetFirestore } from '../testing/firestoreFake.ts'

const { useDeadlineStore } = loadWithFakeFirestore<typeof import('./deadlineStore.ts')>('../stores/deadlineStore.ts')

const ORG = 'org-1'
const PATH = `organizations/${ORG}/settings/deadlineAssignments`
const arrive = (projects: Record<string, string[]> | null) =>
  listeners.get(PATH)!({ exists: () => projects !== null, data: () => ({ projects }), metadata: { hasPendingWrites: false } })
const ids = () => useDeadlineStore.getState().assignedProjectIds
const load = (...people: string[]) => useDeadlineStore.getState().loadAssignedProjectIds(ORG, people)

test('the jobs a person has a deadline on follow the stored list; one listener, however often it is asked', async () => {
  resetFirestore({ [`organizations/${ORG}`]: { name: 'Site Ltd' } })
  const first = load('u-pat')
  void load('u-pat')
  assert.equal(listening.filter((entry) => entry.path === PATH).length, 1)
  assert.equal(useDeadlineStore.getState().assignedLoadedOrgId, null)
  arrive({ 'JOB-1': ['someone'] })
  await first
  assert.equal(useDeadlineStore.getState().assignedLoadedOrgId, ORG)
  assert.deepEqual(ids(), [])
  arrive({ 'JOB-1': ['someone', 'U-PAT'] })
  assert.deepEqual(ids().map((id) => id.toLowerCase()), ['job-1'])
  const shown = ids()
  arrive({ 'JOB-1': ['u-pat'] })
  assert.equal(ids(), shown, 'the same jobs: nothing starts again')
  arrive({ 'JOB-1': [] })
  assert.deepEqual(ids(), [])
})

test('a refused read answers "none" and can be asked again; nobody signed in listens to nothing', async () => {
  resetFirestore({ [`organizations/${ORG}`]: { name: 'Site Ltd' } })
  const waiting = load('u-kim')
  arrive({ 'JOB-2': ['u-kim'] })
  listenerRefusals.get(PATH)!(new Error('refused'))
  await waiting
  assert.deepEqual(ids(), [])
  const before = listening.length
  void load('u-kim')
  assert.equal(listening.length, before + 1)
  await load()
  assert.deepEqual(ids(), [])
})

test('somebody else is not shown the jobs of the person before; the same person with one more id keeps theirs', async () => {
  resetFirestore({ [`organizations/${ORG}`]: { name: 'Site Ltd' } })
  const state = () => useDeadlineStore.getState()
  void load('u-pat')
  arrive({ 'JOB-1': ['u-pat'] })
  void load('u-pat', 'old-pat')
  assert.deepEqual(ids().map((id) => id.toLowerCase()), ['job-1'])
  assert.equal(state().assignedLoadedOrgId, ORG)
  void load('u-oli')
  assert.deepEqual(ids(), [])
  assert.equal(state().assignedLoadedOrgId, null)
  arrive({ 'JOB-1': ['u-pat'] })
  assert.deepEqual(ids(), [])
  assert.equal(state().assignedLoadedOrgId, ORG)
})
