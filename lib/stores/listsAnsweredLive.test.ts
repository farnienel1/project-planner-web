/** On a slow line an operative's pages say "Loading…", not "none", until every query of theirs has answered. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FakeTimestamp, listening, loadWithFakeFirestore, resetFirestore } from '../testing/firestoreFake.ts'

const { useAuthStore } = loadWithFakeFirestore<typeof import('./authStore.ts')>('../stores/authStore.ts')
const { useBookingStore } = loadWithFakeFirestore<typeof import('./bookingStore.ts')>('../stores/bookingStore.ts')
const { useManagerScheduleStore } = loadWithFakeFirestore<typeof import('./managerScheduleStore.ts')>('../stores/managerScheduleStore.ts')
const { useProjectStore } = loadWithFakeFirestore<typeof import('./projectStore.ts')>('../stores/projectStore.ts')
const { useDeadlineStore } = loadWithFakeFirestore<typeof import('./deadlineStore.ts')>('../stores/deadlineStore.ts')

loadWithFakeFirestore<typeof import('../access/readPlanSync.ts')>('../access/readPlanSync.ts')

const ORG = 'org-1'
const JOB = 'JOB-1'
const open = (path: string) => listening.filter((entry) => !entry.stopped && entry.path === path)
const settle = () => new Promise((resolve) => setTimeout(resolve, 60))
const meta = { fromCache: false, hasPendingWrites: false }
const rows = (docs: Array<{ id: string; data: Record<string, unknown> }>) => ({
  docs: docs.map((entry) => ({ id: entry.id, data: () => entry.data })),
  docChanges: () => docs,
  metadata: meta,
  size: docs.length,
  empty: docs.length === 0,
})
const signIn = (role: 'admin' | 'operative') => {
  resetFirestore({ [`organizations/${ORG}`]: { name: 'Site Ltd' } })
  const user = { id: 'u-oli', email: 'oli@site.test', firstName: 'Oli', surname: 'Paye', organizationId: ORG, role, permissions: { adminAccess: role === 'admin' } }
  useAuthStore.setState({ user, organization: { id: ORG, name: 'Site Ltd' }, loading: false } as never)
}
const answerSwitches = () => {
  for (const entry of open('platformConfig/app')) entry.next({ exists: () => false, data: () => undefined, metadata: meta })
}

test("an operative's bookings and jobs are none only after their own answer", async () => {
  signIn('operative')
  void useBookingStore.getState().loadBookings(ORG)
  const said: Array<string | null> = []
  const stop = useProjectStore.subscribe((state) => said.push(state.projectsLoadedOrgId))
  void useProjectStore.getState().loadProjects(ORG)
  answerSwitches()
  await settle()
  stop()
  // The start of the load, then the first plan's publish: made before anybody looked up their jobs, it is no answer.
  assert.deepEqual(said.slice(0, 2), [null, null])
  assert.ok(said.includes(ORG), 'the plan that follows answers')
  const asked = open(`organizations/${ORG}/bookings`)
  assert.ok(asked.length > 0)
  assert.equal(useBookingStore.getState().ready, false)
  assert.equal(useBookingStore.getState().loading, true)
  for (const entry of asked) {
    entry.next(rows([{ id: 'B1', data: { id: 'B1', organizationId: ORG, projectId: JOB, operativeId: 'u-oli', operativeName: 'Oli Paye', bookedBy: 'Ada', date: FakeTimestamp.now(), startTime: '07:30', endTime: '16:00', timeSlot: 'Full Day', status: 'Confirmed', createdAt: FakeTimestamp.now() } }]))
  }
  await settle()
  assert.equal(useBookingStore.getState().ready, true)
  assert.equal(useBookingStore.getState().loading, false)
  const job = open(`organizations/${ORG}/projects/${JOB}`)
  assert.equal(job.length, 1, 'their job is asked for once its booking is here')
  assert.equal(useProjectStore.getState().projectsLoadedOrgId, null)
  job[0].next({ exists: () => true, id: JOB, data: () => ({ id: JOB, organizationId: ORG, jobNumber: 'J1', siteName: 'Mill Lane', isLive: true }), metadata: meta })
  await settle()
  assert.equal(useProjectStore.getState().projectsLoadedOrgId, ORG)
  assert.deepEqual(useProjectStore.getState().projects.map((row) => row.id), [JOB])
})

test('a second page that asks for the bookings before the first answer keeps "Loading…"', async () => {
  signIn('admin')
  useBookingStore.setState({ bookings: [], ready: false, loading: false, error: null })
  for (const load of [
    () => useBookingStore.getState().loadBookings(ORG),
    () => useManagerScheduleStore.getState().loadManagerSiteBookings(ORG),
  ]) {
    void load()
    answerSwitches()
    await settle()
    void load()
    await settle()
  }
  assert.equal(useBookingStore.getState().loading, true)
  assert.equal(useManagerScheduleStore.getState().loading, true)
  for (const name of ['bookings', 'managerSiteBookings']) for (const entry of open(`organizations/${ORG}/${name}`)) entry.next(rows([]))
  await settle()
  assert.equal(useBookingStore.getState().loading, false)
  assert.equal(useBookingStore.getState().ready, true)
  assert.equal(useManagerScheduleStore.getState().loading, false)
})

test('deadlines: "Try again" after a refused read asks again', async () => {
  signIn('admin')
  const ask = () => useDeadlineStore.getState().load(ORG, JOB, false)
  const asked = () => listening.filter((entry) => /settings\/.*deadlines/i.test(entry.path) && !/Assignments/.test(entry.path))
  const first = ask()
  asked()[0].error!(new Error('refused'))
  await first
  assert.equal(useDeadlineStore.getState().error, 'refused')
  void ask()
  assert.equal(asked().length, 2)
})
