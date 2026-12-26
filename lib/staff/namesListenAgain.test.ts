/**
 * The company's own names for people and its line managers of visiting members: a refused listener starts again by
 * itself, so a change made on another device still arrives (web's own code on the in-memory Firestore).
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { listened, listenerRefusals, listeners, loadWithFakeFirestore, resetFirestore, signInAs } from '../testing/firestoreFake.ts'

const { useAuthStore } = loadWithFakeFirestore<typeof import('../stores/authStore.ts')>('../stores/authStore.ts')
const { useOrgUserStore } = loadWithFakeFirestore<typeof import('../stores/siteAuditStore.ts')>('../stores/siteAuditStore.ts')
const { installMemberNames, currentMemberNames } = loadWithFakeFirestore<typeof import('./memberNamesLive.ts')>('../staff/memberNamesLive.ts')
const { installMemberLineManagers, heldLineManagerRecord } = loadWithFakeFirestore<typeof import('./memberLineManagersLive.ts')>('../staff/memberLineManagersLive.ts')

const ANN = { id: 'ann', email: 'ann@x.test', firstName: 'Ann', surname: 'Roe', role: 'admin', isActive: true, organizationId: 'org-1', permissions: { adminAccess: true } } as never
const answer = (rows: Record<string, Record<string, unknown>>) => ({
  docs: Object.entries(rows).map(([id, data]) => ({ id, data: () => data })), metadata: { fromCache: false, hasPendingWrites: false },
})

test('both listeners start again after a refusal, later each time, and stop with the company', (t) => {
  ;(globalThis as Record<string, unknown>).window = globalThis
  t.mock.timers.enable({ apis: ['setTimeout'] })
  resetFirestore({})
  signInAs('ann')
  useOrgUserStore.setState({ users: [] })
  useAuthStore.setState({ user: ANN, organization: { id: 'org-1', name: 'One' } as never })
  installMemberNames()
  installMemberLineManagers()
  for (const [collection, row, held] of [
    ['memberNames', { firstName: 'Samuel', surname: 'Lee' }, () => currentMemberNames('org-1').sam?.firstName],
    ['memberLineManagers', { assignedManagerUserIds: ['ann'], firstName: 'Samuel' }, () => heldLineManagerRecord('org-1', 'sam')?.firstName],
  ] as const) {
    const path = `organizations/org-1/${collection}`
    const started = () => listened.filter((entry) => entry.path === path).length
    const refuse = () => listenerRefusals.get(path)!(new Error('Missing or insufficient permissions.'))
    assert.equal(started(), 1, collection)
    refuse()
    t.mock.timers.tick(1_999)
    assert.equal(started(), 1)
    t.mock.timers.tick(1)
    assert.equal(started(), 2, 'asked again after 2 seconds')
    refuse()
    t.mock.timers.tick(3_999)
    assert.equal(started(), 2)
    t.mock.timers.tick(1)
    assert.equal(started(), 3, 'twice as long the second time')
    listeners.get(path)!(answer({ sam: row }))
    assert.equal(held(), 'Samuel', 'what it then hears is used')
    // An answer starts the count again.
    refuse()
    assert.equal(held(), 'Samuel', 'a refusal takes nothing away')
    t.mock.timers.tick(2_000)
    assert.equal(started(), 4)
    refuse()
  }
  const count = listened.length
  useAuthStore.setState({ user: null, organization: null })
  t.mock.timers.tick(200_000)
  assert.equal(listened.length, count, 'nobody signed in: the old company is not asked again')
})
