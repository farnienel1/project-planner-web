/**
 * Somebody whose own company is another one, on this company's people list (web's own store on the in-memory Firestore):
 * their level here is the one on this company's list, on the first load and after a live change; and their pay here is
 * this company's own, never the rate or the employment type of their other company (owner, 26 Dec).
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { Booking, Project, User } from '../../types/index.ts'
import { FakeTimestamp, listeners, loadWithFakeFirestore, resetFirestore, signInAs, store } from '../testing/firestoreFake.ts'

type Data = Record<string, unknown>
const { useOrgUserStore } = loadWithFakeFirestore<typeof import('./siteAuditStore.ts')>('../stores/siteAuditStore.ts')
const { useOrganizationDocumentStore } = loadWithFakeFirestore<typeof import('./organizationDocumentStore.ts')>('../stores/organizationDocumentStore.ts')
const { useAuthStore } = loadWithFakeFirestore<typeof import('./authStore.ts')>('../stores/authStore.ts')
const { useUserStore } = loadWithFakeFirestore<typeof import('./userStore.ts')>('../stores/userStore.ts')
const { permissionLevelOf } = loadWithFakeFirestore<typeof import('../canonical/index.ts')>('../canonical/index.ts')
const switches = loadWithFakeFirestore<typeof import('../access/securitySwitches.ts')>('../access/securitySwitches.ts')
const { whenPayProfilesSettled, payProfilesStatusForPerson, refreshPayProfilesForNewPeople } = loadWithFakeFirestore<typeof import('../pay/payProfileOverlay.ts')>('../pay/payProfileOverlay.ts')
const { installMemberLineManagers } = loadWithFakeFirestore<typeof import('../staff/memberLineManagersLive.ts')>('../staff/memberLineManagersLive.ts')
const { rateHistoryPlanKey } = loadWithFakeFirestore<typeof import('../timesheets/dayRateHistoryStorage.ts')>('../timesheets/dayRateHistoryStorage.ts')
const { typeNotChosen } = loadWithFakeFirestore<typeof import('../pay/organizationPayUser.ts')>('../pay/organizationPayUser.ts')
const { collectTimesheetPayroll, timesheetHoursRateLine } = loadWithFakeFirestore<typeof import('../timesheets/timesheetPayrollCollector.ts')>('../timesheets/timesheetPayrollCollector.ts')

const account = (id: string, organizationId: string | null, over: Data = {}): Data => ({
  email: `${id}@x.test`, firstName: id, surname: 'Lee', role: 'manager', manager: true, permissions: { manager: true, operatives: true }, isActive: true, passwordSet: true,
  createdAt: new FakeTimestamp(Date.UTC(2026, 0, 5)), updatedAt: new FakeTimestamp(Date.UTC(2026, 0, 5)),
  employmentType: 'self_employed', payBasis: 'day', dayRate: 250, ...(organizationId ? { organizationId } : {}), ...over,
})
const ANN = { id: 'ann', email: 'ann@x.test', firstName: 'Ann', surname: 'Roe', role: 'admin', isSuperAdmin: true, isActive: true, passwordSet: true, organizationId: 'org-b', permissions: { adminAccess: true }, formerUserIds: [] } as unknown as User
const listed = (id: string) => useOrgUserStore.getState().users.find((row) => row.id === id) as User
const levelOf = (id: string) => permissionLevelOf(listed(id) as never)
/** The live listener of `users/{id}` hears the document as it is stored now. */
const hears = (id: string) =>
  listeners.get(`users/${id}`)!({ id, exists: () => true, data: () => store.get(`users/${id}`), metadata: { fromCache: false, hasPendingWrites: false } })

let round = 0
let ORG = 'org-b'
beforeEach(() => {
  // A company of its own each time: the stores keep what they read per company.
  round += 1
  ORG = `org-b${round}`
  ;(globalThis as Data).window = globalThis
  signInAs('ann')
  switches.setSecuritySwitchConfigForTests({ privatePay: false })
  useAuthStore.setState({ user: { ...ANN, organizationId: ORG }, organization: { id: ORG, name: 'B' } as never })
  useOrganizationDocumentStore.setState({ organizationId: '', data: null })
  resetFirestore({
    [`organizations/${ORG}`]: { creatorUserId: 'ann', members: { ann: 'admin', sam: 'operative', nia: 'operative', max: 'manager' } },
    'users/ann': account('ann', ORG, { role: 'admin', isSuperAdmin: true, adminAccess: true, permissions: { adminAccess: true } }),
    'users/sam': account('sam', 'org-a'),
    // An account that names no company: this company's list says what they are here.
    'users/nia': account('nia', null),
    'users/max': account('max', 'org-a', { role: 'operative', manager: false, operativeMode: true, permissions: { operativeMode: true } }),
    'users/kim': account('kim', ORG, { dayRate: 180 }),
  })
})

/** The mobile number on the account changes, and the live listener hears it. */
const changesLive = (id: string) => {
  store.set(`users/${id}`, { ...store.get(`users/${id}`), mobileNumber: '07700 900123' })
  hears(id)
  assert.equal(listed(id).mobileNumber, '07700 900123')
}
const openCompanyDocument = (members: Data) => useOrganizationDocumentStore.setState({ organizationId: ORG, data: { creatorUserId: 'ann', members } })

test('a live change never turns an operative here into the manager they are in their own company', async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  assert.deepEqual(['sam', 'max', 'kim'].map(levelOf), ['operative', 'manager', 'manager'])
  for (const id of ['sam', 'max']) changesLive(id)
  assert.deepEqual(['sam', 'max'].map(levelOf), ['operative', 'manager'])
  // Made a manager here meanwhile: the company's document as it is now counts, not the one the list was loaded with.
  openCompanyDocument({ sam: 'manager' })
  hears('sam')
  assert.equal(levelOf('sam'), 'manager')
})

test("point 97: an account that names no company has the level on this company's own list", async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  assert.equal(levelOf('nia'), 'operative')
  changesLive('nia')
  assert.equal(levelOf('nia'), 'operative')
  // Their profile page reads the same list.
  openCompanyDocument({ nia: 'operative' })
  assert.equal(permissionLevelOf((await useUserStore.getState().getUser('nia')) as never), 'operative')
})

test('a person saved from Edit user keeps the level they have here on the list', async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  const opened = (await useUserStore.getState().getUser('sam', { payEditor: true })) as User
  assert.equal(opened.dayRate, undefined)
  useOrgUserStore.getState().patchListedUser({ ...opened, payBasis: 'day', dayRate: 200 })
  assert.deepEqual([levelOf('sam'), listed('sam').dayRate, useOrgUserStore.getState().rosterLoadedOrgId], ['operative', 200, ORG])
})

test('the type of a person of another company is "Not set" until this company chooses one; the figures are the same', async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  await whenPayProfilesSettled(ORG, 3000)
  const chosen = () => ['sam', 'max', 'nia', 'kim'].map((id) => !typeNotChosen(ORG, listed(id)))
  assert.deepEqual(chosen(), [false, false, true, true])
  hears('sam')
  assert.deepEqual(chosen(), [false, false, true, true], 'after a live change too')
  assert.equal(listed('sam').accountEmployment?.employmentType, 'self_employed', 'leave still follows the account')

  store.set(`organizations/${ORG}/payProfiles/sam`, { userId: 'sam', employmentType: 'self_employed' })
  await useOrgUserStore.getState().loadUsers(ORG, { force: true })
  for (let wait = 0; wait < 100 && !listed('sam').employmentType; wait += 1) await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual([chosen()[0], listed('sam').employmentType], [true, 'self_employed'])
})

const DAY = Date.UTC(2026, 11, 7)
/** Two booked days of a person, worked out as the timesheet, the Snapshot, the invoice and the exports work them out. */
const sheetOf = (id: string) => {
  const { lineItems, workAmount } = collectTimesheetPayroll({
    user: listed(id),
    bookings: [0, 1].map((day) => ({ id: `b${day}`, organizationId: ORG, operativeId: id, projectId: 'p1', date: new Date(DAY + day * 86400000), timeSlot: 'FULL DAY', status: 'Confirmed', createdAt: new Date(DAY), updatedAt: new Date(DAY) }) as unknown as Booking),
    managerSiteBookings: [], operatives: [], smallWorks: [],
    projects: [{ id: 'p1', jobNumber: 'J-1', siteName: 'Site', isLive: true } as unknown as Project],
    periodStart: new Date(DAY - 6 * 86400000), periodEnd: new Date(DAY + 8 * 86400000), timeZone: 'Europe/London',
  })
  return { total: workAmount, rates: lineItems.map((line) => line.hasRate), text: lineItems.map((line) => timesheetHoursRateLine(line, 'GBP')).join('; ') }
}

for (const privatePay of [false, true]) {
  test(`the timesheet of a person of another company has no rate until this company gives one (private pay ${privatePay ? 'on' : 'off'})`, async () => {
    switches.setSecuritySwitchConfigForTests({ privatePay })
    await useOrgUserStore.getState().loadUsers(ORG)
    assert.equal(await whenPayProfilesSettled(ORG, 3000), 'ready')
    const none = sheetOf('sam')
    assert.deepEqual([none.total, none.rates], [0, [false, false]])
    assert.match(none.text, /rate not set/i)
    assert.equal(JSON.stringify(useOrgUserStore.getState().users.filter((row) => row.id === 'sam')).includes('250'), false)
    assert.equal(sheetOf('kim').total, 360, 'a person of this company: as before')
    assert.equal(sheetOf('nia').total, 500, 'an account that names no company: as before')
    hears('sam')
    assert.equal(sheetOf('sam').total, 0, 'after a live change too')

    store.set(`organizations/${ORG}/payProfiles/sam`, { userId: 'sam', payBasis: 'day', dayRate: 200 })
    await useOrgUserStore.getState().loadUsers(ORG, { force: true })
    for (let wait = 0; wait < 100 && listed('sam').dayRate !== 200; wait += 1) await new Promise((resolve) => setTimeout(resolve, 20))
    assert.deepEqual([sheetOf('sam').total, sheetOf('kim').total], [400, 360])
  })
}

const until = async (done: () => boolean) => {
  for (let wait = 0; wait < 150 && !done(); wait += 1) await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(done(), true)
}
for (const privatePay of [false, true]) {
  test(`a line manager here who is no admin has the rate this company gave, and nothing reads as ready before that (private pay ${privatePay ? 'on' : 'off'})`, async () => {
    switches.setSecuritySwitchConfigForTests({ privatePay })
    // Sam's line manager in his own company is somebody there; here it is Lee, on this company's own record. Max has another one here.
    store.set('users/lee', account('lee', ORG, { permissions: { manager: true } }))
    store.set('users/sam', account('sam', 'org-a', { assignedManagerUserIds: ['boss-a'] }))
    store.set(`organizations/${ORG}/payProfiles/sam`, { userId: 'sam', payBasis: 'day', dayRate: 200 })
    store.set(`organizations/${ORG}/payProfiles/max`, { userId: 'max', payBasis: 'day', dayRate: 210 })
    signInAs('lee')
    useAuthStore.setState({ user: null, organization: null })
    installMemberLineManagers()
    useAuthStore.setState({ user: { ...ANN, id: 'lee', email: 'lee@x.test', role: 'manager', isSuperAdmin: false, organizationId: ORG, permissions: { manager: true } } as never, organization: { id: ORG, name: 'B' } as never })
    const payOf = (id: string) => [payProfilesStatusForPerson(ORG, listed(id)), listed(id).dayRate]

    await useOrgUserStore.getState().loadUsers(ORG)
    await whenPayProfilesSettled(ORG, 3000)
    await new Promise((resolve) => setTimeout(resolve, 60))
    assert.deepEqual(payOf('sam'), ['loading', undefined], 'who his line manager is here is not known yet')
    const planBefore = rateHistoryPlanKey(ORG)

    const record = { assignedManagerUserIds: ['lee'], assignedManagerUserId: 'lee', hasNoLineManager: false }
    listeners.get(`organizations/${ORG}/memberLineManagers`)!({ docs: [{ id: 'sam', data: () => record }] })
    await until(() => payOf('sam')[0] === 'ready')
    assert.deepEqual([payOf('sam'), sheetOf('sam').total], [['ready', 200], 400])
    assert.equal(rateHistoryPlanKey(ORG) !== planBefore, privatePay, 'his rate history is read with it')

    await useOrgUserStore.getState().loadUsers(ORG, { force: true })
    await whenPayProfilesSettled(ORG, 3000)
    await until(() => payOf('sam')[0] === 'ready')
    assert.deepEqual([payOf('sam'), sheetOf('sam').total], [['ready', 200], 400], 'after a second load too')

    // Not their line manager: the rate is not read for them, so it is not known; and it is not asked for again and again.
    assert.deepEqual(payOf('max'), ['loading', undefined])
    const again = await refreshPayProfilesForNewPeople(ORG, useAuthStore.getState().user as never, useOrgUserStore.getState().users as never, {
      readCollection: () => assert.fail('nobody new to read'),
      readDocument: () => assert.fail('nobody new to read'),
    })
    assert.equal(again, false)
  })
}
