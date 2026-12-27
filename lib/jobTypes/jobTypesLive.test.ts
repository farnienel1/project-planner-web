/**
 * The job type lists follow the stored list while they are open (Job types page and the job form), and a name that only a job
 * still has stays on them, also after a live change, after a save here, and when the last stored one was deleted.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { listeners, loadWithFakeFirestore, resetFirestore, signInAs, store } from '../testing/firestoreFake.ts'

const { useAuthStore } = loadWithFakeFirestore<typeof import('../stores/authStore.ts')>('../stores/authStore.ts')
const types = loadWithFakeFirestore<typeof import('./jobTypesStorage.ts')>('../jobTypes/jobTypesStorage.ts')

const ORG = 'org-types'
const PATH = `organizations/${ORG}/settings/jobTypes`
const hears = (jobTypes: string[], organizationId = ORG) => {
  const path = `organizations/${organizationId}/settings/jobTypes`
  store.set(path, { ...store.get(path), jobTypes })
  listeners.get(path)!({ id: 'jobTypes', exists: () => true, data: () => store.get(path), metadata: { fromCache: false, hasPendingWrites: false } })
}
const has = (names: string[], ...wanted: string[]) => wanted.map((name) => names.includes(name))

test('an open list follows the stored one and keeps the names on jobs', async () => {
  signInAs('ann')
  resetFirestore({
    [`organizations/${ORG}`]: { creatorUserId: 'ann' },
    [PATH]: { organizationId: ORG, jobTypes: ['Fit out'] },
    [`organizations/${ORG}/projects/p-1`]: { jobType: 'CAT A', customJobType: 'Shopfront' },
  })
  useAuthStore.setState({ user: { id: 'ann', organizationId: ORG } as never, organization: { id: ORG, name: 'B' } as never })
  let shown: string[] = []
  const stop = types.followJobTypes(ORG, (names) => { shown = names })
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(has(shown, 'Fit out', 'Shopfront', 'CAT A', 'New one'), [true, true, true, false])

  hears(['Fit out', 'New one'])
  assert.deepEqual(has(shown, 'Fit out', 'Shopfront', 'CAT A', 'New one'), [true, true, true, true], 'added on another device')
  hears([])
  assert.deepEqual(has(shown, 'Fit out', 'Shopfront', 'CAT A', 'New one'), [false, true, true, false], 'the last stored one was deleted')

  await types.saveJobTypes(ORG, { add: ['Roofing'] })
  assert.deepEqual(has(await types.recoverJobTypesFromWork(ORG), 'Roofing', 'Shopfront', 'CAT A'), [true, true, true], 'opened again after a save here')
  assert.deepEqual(store.get(PATH)?.jobTypes, ['Roofing'], 'a name on a job is shown, never saved')
  stop()
})

test('a name only on the older list of the company document stays after a live change', async () => {
  signInAs('ann')
  const OTHER = 'org-types-older'
  resetFirestore({
    [`organizations/${OTHER}`]: { creatorUserId: 'ann', jobTypes: ['Heritage'] },
    [`organizations/${OTHER}/settings/jobTypes`]: { organizationId: OTHER, jobTypes: ['Fit out'] },
  })
  const before = await types.loadJobTypes(OTHER)
  let shown: string[] = []
  const stop = types.watchJobTypes(OTHER, (names) => { shown = names })
  hears(['Fit out', 'New one'], OTHER)
  assert.deepEqual([has(before, 'Heritage'), has(shown, 'Heritage', 'Fit out', 'New one')], [[true], [true, true, true]])
  stop()
})

test('a change that arrives while the page still loads is not covered by the older list read first', async () => {
  signInAs('ann')
  const LOADING = 'org-types-loading'
  resetFirestore({
    [`organizations/${LOADING}`]: { creatorUserId: 'ann' },
    [`organizations/${LOADING}/settings/jobTypes`]: { organizationId: LOADING, jobTypes: ['Fit out', 'Old one'] },
  })
  const stop = types.watchJobTypes(LOADING, () => undefined)
  // The read has the older list in hand; another device's change is heard before the jobs are read too.
  const loading = types.recoverJobTypesFromWork(LOADING)
  hears(['Fit out', 'New one'], LOADING)
  assert.deepEqual(has(await loading, 'Fit out', 'New one', 'Old one'), [true, true, false])
  assert.deepEqual(has(await types.recoverJobTypesFromWork(LOADING), 'New one', 'Old one'), [true, false], 'opened again')
  stop()
})

test('both screens show what the storage gives', () => {
  const read = (path: string) => readFileSync(new URL(`../../components/${path}`, import.meta.url), 'utf8')
  assert.match(read('projects/ProjectForm.tsx'), /followJobTypes\(jobTypesOrganizationId, \(names\) => showJobTypes\(names\)\)/)
  assert.match(read('job-types/JobTypesScreen.tsx'), /watchJobTypes\(orgId, \(names\) => \{[\s\S]{0,260}showList\(names\)/)
})
