/** Somebody's line manager changes while their sheet is open here: the rates read for it stay, never only their present one. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { User } from '../../types/index.ts'
import { FakeTimestamp, listening, loadWithFakeFirestore, resetFirestore, signInAs } from '../testing/firestoreFake.ts'

const { watchWholeDayRateHistory, mergedDayRateEntries } = loadWithFakeFirestore<typeof import('./dayRateHistoryStorage.ts')>('../timesheets/dayRateHistoryStorage.ts')
const { useAuthStore } = loadWithFakeFirestore<typeof import('../stores/authStore.ts')>('../stores/authStore.ts')
const { useOrgUserStore } = loadWithFakeFirestore<typeof import('../stores/siteAuditStore.ts')>('../stores/siteAuditStore.ts')
const switches = loadWithFakeFirestore<typeof import('../access/securitySwitches.ts')>('../access/securitySwitches.ts')
const { adoptCurrentOrganization } = loadWithFakeFirestore<typeof import('../canonical/engine.ts')>('../canonical/engine.ts')

const person = (id: string, more: Record<string, unknown> = {}) =>
  ({ id, email: `${id}@site.test`, firstName: id, surname: 'Lee', role: 'operative', isActive: true, passwordSet: true, organizationId: 'org', employmentType: 'self_employed', permissions: { operativeMode: true }, ...more }) as unknown as User
const boss = (id: string) => person(id, { role: 'manager', permissions: { manager: true } })
const roster = (managerOfSam: string) => [boss('max'), boss('kim'), person('sam', { assignedManagerUserIds: [managerOfSam] })]
const open = (userId: string) => listening.filter((entry) => !entry.stopped && entry.filters?.some((filter) => filter[2] === userId))
const answer = (userId: string, rates: number[]) =>
  open(userId)[0].next({
    docs: rates.map((dayRate, at) => ({
      id: `${userId}-${at}`,
      data: () => ({ userId, operativeId: '', dayRate, payBasis: 'day', effectiveAt: new FakeTimestamp(Date.UTC(2026, at, 5)), createdAt: new FakeTimestamp(Date.UTC(2026, at, 5)) }),
    })),
    docChanges: () => rates,
    metadata: { fromCache: false, hasPendingWrites: false },
  })
const started = () => new Promise((resolve) => setTimeout(resolve, 20))

test('a line manager changed while a sheet is open: the rates that were read stay', async () => {
  resetFirestore({})
  signInAs('max')
  switches.setSecuritySwitchConfigForTests({ privatePay: true })
  adoptCurrentOrganization('org')
  useAuthStore.setState({ user: boss('max') as never, organization: { id: 'org' } as never })
  useOrgUserStore.setState({ users: roster('max') })
  let rates: number[] | null = null
  const onHistory: Parameters<typeof watchWholeDayRateHistory>[1] = (history) => {
    rates = history && mergedDayRateEntries(history, 'sam').map((row) => row.dayRate as number)
  }
  let stop = watchWholeDayRateHistory('org', onHistory)
  await started()
  answer('max', [])
  answer('sam', [180, 200])
  assert.deepEqual(rates, [180, 200])

  // Kim is their line manager now: the rules refuse the open query first, then the page asks only for its own.
  open('sam')[0].error?.(Object.assign(new Error('refused'), { code: 'permission-denied' }) as never)
  assert.deepEqual(rates, [180, 200])
  stop()
  useOrgUserStore.setState({ users: roster('kim') })
  stop = watchWholeDayRateHistory('org', onHistory)
  await started()
  assert.equal(open('sam').length, 0)
  rates = null
  answer('max', [])
  assert.deepEqual(rates, [180, 200])
  stop()

  // Somebody else signs in on this browser: nothing of it is theirs.
  useAuthStore.setState({ user: person('sue') as never })
  stop = watchWholeDayRateHistory('org', onHistory)
  await started()
  answer('sue', [])
  assert.deepEqual(rates, [])
  stop()
  switches.setSecuritySwitchConfigForTests(null)
})
