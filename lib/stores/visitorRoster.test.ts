/**
 * Somebody whose own company is another one, on this company's people list (web's own store on the in-memory Firestore):
 * their level here is the one on this company's list, on the first load and after a live change; and their pay here is
 * this company's own, never the rate or the employment type of their other company (owner, 26 Dec).
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import type { Booking, Project, User } from '../../types/index.ts'
import { FakeTimestamp, hidden, listeners, loadWithFakeFirestore, refused, resetFirestore, signInAs, store, writes } from '../testing/firestoreFake.ts'

type Data = Record<string, unknown>
const { rosterKnowsEverybody, useOrgUserStore, worksElsewhereOnly } = loadWithFakeFirestore<typeof import('./siteAuditStore.ts')>('../stores/siteAuditStore.ts')
const { useOperativeStore } = loadWithFakeFirestore<typeof import('./operativeStore.ts')>('../stores/operativeStore.ts')
const { useOrganizationDocumentStore } = loadWithFakeFirestore<typeof import('./organizationDocumentStore.ts')>('../stores/organizationDocumentStore.ts')
const { useAuthStore } = loadWithFakeFirestore<typeof import('./authStore.ts')>('../stores/authStore.ts')
const { companyListNeedsRoster } = loadWithFakeFirestore<typeof import('../staff/rosterLevel.ts')>('../staff/rosterLevel.ts')
const { useUserStore } = loadWithFakeFirestore<typeof import('./userStore.ts')>('../stores/userStore.ts')
const { permissionLevelOf, superAdminPromotable, superAdminSuccessors } = loadWithFakeFirestore<typeof import('../canonical/index.ts')>('../canonical/index.ts')
const switches = loadWithFakeFirestore<typeof import('../access/securitySwitches.ts')>('../access/securitySwitches.ts')
const { whenPayProfilesSettled, payProfilesStatusForPerson, refreshPayProfiles, refreshPayProfilesForNewPeople } = loadWithFakeFirestore<typeof import('../pay/payProfileOverlay.ts')>('../pay/payProfileOverlay.ts')
const { followSecuritySwitches } = loadWithFakeFirestore<typeof import('../access/readPlanSync.ts')>('../access/readPlanSync.ts')
const { installMemberLineManagers } = loadWithFakeFirestore<typeof import('../staff/memberLineManagersLive.ts')>('../staff/memberLineManagersLive.ts')
const { rateHistoryPlanKey } = loadWithFakeFirestore<typeof import('../timesheets/dayRateHistoryStorage.ts')>('../timesheets/dayRateHistoryStorage.ts')
const { deliverTimesheetRemindersForViewer } = loadWithFakeFirestore<typeof import('../timesheets/deliverTimesheetSubmissionReminders.ts')>('../timesheets/deliverTimesheetSubmissionReminders.ts')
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
  // The person of the test before has signed out: with somebody signed in, the list of the open company loads by itself.
  useAuthStore.setState({ user: null, organization: null })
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

/** The account changes, and the live listener hears it: `lastSeenAt` shows for everybody, the mobile number of their own company's people only. */
const changesLive = (id: string) => {
  const seen = new FakeTimestamp(Date.UTC(2026, 5, 1))
  store.set(`users/${id}`, { ...store.get(`users/${id}`), mobileNumber: '07700 900123', lastSeenAt: seen })
  hears(id)
  const elsewhere = store.get(`users/${id}`)?.organizationId === 'org-a'
  assert.deepEqual([listed(id).mobileNumber, listed(id).lastSeenAt?.getTime()], [elsewhere ? undefined : '07700 900123', Date.UTC(2026, 5, 1)])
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

test('P950: Super Admin is not offered to somebody whose account names no company, and nothing is written when asked', async () => {
  // Ola is not on this company's list: an Operatives entry brings her in. Her account names no company either.
  store.set('users/ola', account('ola', null))
  store.set(`organizations/${ORG}/operatives/row-1`, { userId: 'ola', email: 'ola@x.test', name: 'Ola', isActive: true })
  store.set(`organizations/${ORG}`, { ...store.get(`organizations/${ORG}`), members: { ann: 'admin', nia: 'admin', cat: 'admin', kim: 'manager' } })
  store.set('users/cat', account('cat', ORG, { role: 'admin', adminAccess: true, permissions: { adminAccess: true } }))
  await useOrgUserStore.getState().loadUsers(ORG)
  const offered = () => {
    const { users } = useOrgUserStore.getState()
    return [superAdminSuccessors(users, 'ann', { organizationId: ORG }), superAdminPromotable(users, 'ann', { organizationId: ORG })].map((rows) => rows.map((row) => row.id))
  }
  assert.deepEqual([levelOf('nia'), listed('nia').organizationId, Boolean(listed('ola'))], ['admin', ORG, true])
  assert.deepEqual(offered(), [['cat'], ['kim']])
  hears('nia')
  assert.deepEqual(offered(), [['cat'], ['kim']], 'after a live change too')
  assert.deepEqual(await Promise.all(['nia', 'cat'].map(async (id) => (await useUserStore.getState().getUser(id))?.accountNamesNoCompany)), [true, undefined])

  const passOn = (id: string) => useUserStore.getState().transferSuperAdmin(ORG, 'ann', id, useOrgUserStore.getState().rosterDocuments)
  writes.length = 0
  await assert.rejects(passOn('nia'), /Could not change super admin/)
  assert.deepEqual(writes, [])

  // Her account names this company from now on: offered at once, and it can be passed on to her.
  store.set('users/nia', account('nia', ORG, { role: 'admin', adminAccess: true, permissions: { adminAccess: true } }))
  hears('nia')
  assert.deepEqual(offered(), [['cat', 'nia'], ['kim']])
  await passOn('nia')
  assert.equal(store.get(`organizations/${ORG}`)?.creatorUserId, 'nia')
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
  assert.equal(JSON.stringify(listed('sam')).includes('self_employed'), false, 'the type on the account is nowhere on the row')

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

for (const privatePay of [false, true]) {
  test(`somebody who turns out to be an admin here after the first pay read gets everybody's pay without Retry (private pay ${privatePay ? 'on' : 'off'})`, async () => {
    switches.setSecuritySwitchConfigForTests({ privatePay })
    // Their account says manager in their own company; this company's list, which answers later, says admin.
    store.set('users/dee', account('dee', 'org-a', { permissions: { manager: true } }))
    store.set(`organizations/${ORG}`, { creatorUserId: 'ann', members: { ann: 'admin', dee: 'admin', sam: 'operative', max: 'manager' } })
    store.set(`organizations/${ORG}/payProfiles/sam`, { userId: 'sam', payBasis: 'day', dayRate: 200 })
    if (privatePay) {
      store.set(`organizations/${ORG}/payProfiles/kim`, { userId: 'kim', payBasis: 'day', dayRate: 180 })
      store.set('users/kim', account('kim', ORG, { payBasis: null, dayRate: null }))
    }
    signInAs('dee')
    const dee = { ...ANN, id: 'dee', email: 'dee@x.test', role: 'manager', isSuperAdmin: false, organizationId: ORG, homeOrganizationId: 'org-a', permissions: { manager: true } }
    useAuthStore.setState({ user: dee as never, organization: { id: ORG, name: 'B' } as never })
    await useOrgUserStore.getState().loadUsers(ORG)
    await whenPayProfilesSettled(ORG, 3000)
    await new Promise((resolve) => setTimeout(resolve, 60))
    assert.deepEqual([payProfilesStatusForPerson(ORG, listed('sam')), listed('sam').dayRate], ['loading', undefined])

    useAuthStore.setState({ user: { ...dee, role: 'admin', permissions: { adminAccess: true } } as never })
    const known = (id: string, rate: number) => payProfilesStatusForPerson(ORG, listed(id)) === 'ready' && listed(id).dayRate === rate
    // Never ready on a record without its pay.
    for (const [id, rate] of [['sam', 200], ['kim', 180]] as const) assert.equal(payProfilesStatusForPerson(ORG, listed(id)) === 'ready' && listed(id).dayRate !== rate, false, id)
    await until(() => known('sam', 200) && known('kim', 180))
    assert.equal(useAuthStore.getState().user?.id, 'dee')
  })
}

test('somebody who is an admin in their own company and a manager here: the refused read of everybody is asked again for their own people', async () => {
  switches.setSecuritySwitchConfigForTests({ privatePay: true })
  store.set('users/dee', account('dee', 'org-a', { role: 'admin', permissions: { adminAccess: true } }))
  store.set('users/kim', account('kim', ORG, { assignedManagerUserIds: ['dee'], payBasis: null, dayRate: null }))
  store.set(`organizations/${ORG}`, { creatorUserId: 'ann', members: { ann: 'admin', dee: 'manager', sam: 'operative' } })
  store.set(`organizations/${ORG}/payProfiles/kim`, { userId: 'kim', payBasis: 'day', dayRate: 180 })
  signInAs('dee')
  const dee = { ...ANN, id: 'dee', email: 'dee@x.test', role: 'admin', isSuperAdmin: false, organizationId: ORG, homeOrganizationId: 'org-a', permissions: { adminAccess: true } }
  useAuthStore.setState({ user: dee as never, organization: { id: ORG, name: 'B' } as never })
  refused.add(`organizations/${ORG}/payProfiles`)
  await useOrgUserStore.getState().loadUsers(ORG)
  await until(() => payProfilesStatusForPerson(ORG, listed('kim')) === 'failed')
  useAuthStore.setState({ user: { ...dee, role: 'manager', permissions: { manager: true } } as never })
  await until(() => payProfilesStatusForPerson(ORG, listed('kim')) === 'ready' && listed('kim').dayRate === 180)
})

const someTime = () => new Promise((resolve) => setTimeout(resolve, 60))
/** A pay read of `organizationId` that is under way until `answer` is called. */
const slowRead = (organizationId: string, viewer: unknown) => {
  let answer = () => {}
  const slow = new Promise<void>((resolve) => (answer = resolve))
  const read = async (id: string) => {
    await slow
    const data = store.get(`organizations/${organizationId}/payProfiles/${id}`)
    return data ? { id, data } : null
  }
  const readCollection = async () => (await Promise.all(['sam', 'kim'].map(read))).flatMap((row) => (row ? [row] : []))
  const done = refreshPayProfiles(organizationId, viewer as never, useOrgUserStore.getState().users as never, { readCollection, readDocument: (_org, id) => read(id) })
  return { answer, done }
}
/** Somebody whose level here is `manager` so far, with this company's rate for Sam, whom they do not manage. */
const visitingManager = () => {
  switches.setSecuritySwitchConfigForTests({ privatePay: true })
  store.set('users/dee', account('dee', 'org-a', { permissions: { manager: true } }))
  store.set(`organizations/${ORG}`, { creatorUserId: 'ann', members: { ann: 'admin', dee: 'admin', sam: 'operative' } })
  store.set(`organizations/${ORG}/payProfiles/sam`, { userId: 'sam', payBasis: 'day', dayRate: 200 })
  signInAs('dee')
  const manager = { ...ANN, id: 'dee', email: 'dee@x.test', role: 'manager', isSuperAdmin: false, organizationId: ORG, homeOrganizationId: 'org-a', permissions: { manager: true } }
  useAuthStore.setState({ user: manager as never, organization: { id: ORG, name: 'B' } as never })
  return { manager, admin: { ...manager, role: 'admin', permissions: { adminAccess: true } } }
}

test('a first pay read that waited behind another company is made for the person as they are by then', async () => {
  const { manager, admin } = visitingManager()
  const other = slowRead('org-other', manager)
  await useOrgUserStore.getState().loadUsers(ORG)
  await someTime()
  useAuthStore.setState({ user: admin as never })
  other.answer()
  await until(() => payProfilesStatusForPerson(ORG, listed('sam')) === 'ready' && listed('sam').dayRate === 200)
})

test('an admin for a moment only, during one read: "Rate not set" is not claimed of somebody whose pay they may not see', async () => {
  const { manager, admin } = visitingManager()
  store.delete(`organizations/${ORG}/payProfiles/sam`)
  await useOrgUserStore.getState().loadUsers(ORG)
  await whenPayProfilesSettled(ORG, 3000)
  await someTime()
  const own = slowRead(ORG, manager)
  useAuthStore.setState({ user: admin as never })
  useAuthStore.setState({ user: { ...manager } as never })
  own.answer()
  await own.done
  await new Promise((resolve) => setTimeout(resolve, 400))
  assert.deepEqual([payProfilesStatusForPerson(ORG, listed('sam')), listed('sam').dayRate], ['loading', undefined])
})

test('the reminders of a new admin wait for the pay read that is under way', async () => {
  const { manager, admin } = visitingManager()
  await useOrgUserStore.getState().loadUsers(ORG)
  assert.equal(await whenPayProfilesSettled(ORG, 3000), 'ready')
  await someTime()
  const people = useOrgUserStore.getState().users
  const read = slowRead(ORG, admin)
  useAuthStore.setState({ user: admin as never })
  let sent = false
  const sending = deliverTimesheetRemindersForViewer(ORG, people).then(() => (sent = true))
  await new Promise((resolve) => setTimeout(resolve, 300))
  assert.equal(sent, false)
  read.answer()
  await sending
  assert.equal(listed('sam').dayRate, 200, 'sent from the list with the pay on it')
  assert.equal(manager.id, 'dee')
})

test('the next person in the same tab never gets the people list, or the pay on it, of the last one', async () => {
  const tab = Object.create({
    getItem(this: Data, key: string) { return this[key] ?? null },
    setItem(this: Data, key: string, value: string) { this[key] = value },
    removeItem(this: Data, key: string) { delete this[key] },
  }) as Data & Storage
  ;(globalThis as Data).sessionStorage = tab
  try {
    const lists = () => Object.keys(tab).filter((key) => key.startsWith('pp.roster'))
    const lee = { ...ANN, id: 'lee', email: 'lee@x.test', role: 'manager', isSuperAdmin: false, organizationId: ORG, permissions: { manager: true } }
    await useOrgUserStore.getState().loadUsers(ORG)
    await someTime()
    assert.equal(listed('kim').dayRate, 180)
    const [annsKey] = lists()
    const annsList = String(tab[annsKey])
    assert.match(annsList, /180/)

    // Signed out: gone from the tab and from the screen's list.
    useAuthStore.setState({ user: null, organization: null })
    assert.deepEqual([lists(), useOrgUserStore.getState().users], [[], []])

    // The tab closed without signing out, and a list stored before it was kept per person: neither is Lee's.
    tab[annsKey] = annsList
    tab[`pp.roster:${ORG}`] = annsList
    signInAs('lee')
    useAuthStore.setState({ user: lee as never, organization: { id: ORG, name: 'B' } as never })
    let loading = useOrgUserStore.getState().loadUsers(ORG)
    assert.deepEqual(useOrgUserStore.getState().users, [])
    await loading
    await someTime()

    // Somebody else signed in with no sign-out seen.
    signInAs('ann')
    useAuthStore.setState({ user: { ...ANN, organizationId: ORG } })
    assert.deepEqual(useOrgUserStore.getState().users, [])
    // Their own list is still there at once after a reload of the page.
    tab[annsKey] = annsList
    loading = useOrgUserStore.getState().loadUsers(ORG)
    assert.equal(listed('kim').dayRate, 180)
    await loading
  } finally {
    delete (globalThis as Data).sessionStorage
  }
})

const leeHere = () => ({ ...ANN, id: 'lee', email: 'lee@x.test', role: 'manager', isSuperAdmin: false, organizationId: ORG, permissions: { manager: true } })
const ids = () => useOrgUserStore.getState().users.map((row) => row.id)

test('somebody else takes the place of the signed-in person from another tab, in the same company: the lists fill again by themselves', async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  const rows = `organizations/${ORG}/operatives`
  const operativesHeard = async () => {
    await until(() => listeners.has(rows))
    const docs = [{ id: 'row-1', data: () => ({ firstName: 'Oz', lastName: 'Tull', email: 'oz@x.test', isActive: true, payBasis: 'day', dayRate: 190 }), metadata: { hasPendingWrites: false } }]
    listeners.get(rows)!({ docs, docChanges: () => docs, metadata: { fromCache: false, hasPendingWrites: false } })
    listeners.delete(rows)
  }
  const rates = () => useOperativeStore.getState().operatives.map((row) => row.dayRate)
  const loading = useOperativeStore.getState().loadOperatives(ORG)
  await operativesHeard()
  await loading
  assert.deepEqual([ids().includes('kim'), rates()], [true, [190]])

  signInAs('lee')
  useAuthStore.setState({ user: leeHere() as never, organization: { id: ORG, name: 'B' } as never })
  assert.deepEqual([ids(), rates()], [[], []], 'nothing of the last person')
  await until(() => ids().includes('kim'))
  await operativesHeard()
  assert.deepEqual(rates(), [190])

  // Signed out: gone, and nothing is held for whoever opens the list next.
  useAuthStore.setState({ user: null, organization: null })
  assert.deepEqual([ids(), rates()], [[], []])
  const next = useOperativeStore.getState().loadOperatives(ORG)
  assert.deepEqual(rates(), [])
  await operativesHeard()
  await next
  assert.deepEqual(rates(), [190])
})

test('the person changes twice in one moment, before the lists have started to listen: they still fill again', async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  const paths = [`organizations/${ORG}/operatives`, `organizations/${ORG}/managers`]
  const load = [useOperativeStore.getState().loadOperatives(ORG), useOperativeStore.getState().loadManagers(ORG)]
  const heard = async () => {
    for (const path of paths) {
      await until(() => listeners.has(path))
      const docs = [{ id: 'row-1', data: () => ({ firstName: 'Oz', lastName: 'Tull', name: 'Oz Tull', email: 'oz@x.test', isActive: true, payBasis: 'day', dayRate: 190 }), metadata: { hasPendingWrites: false } }]
      listeners.get(path)!({ docs, docChanges: () => docs, metadata: { fromCache: false, hasPendingWrites: false } })
      listeners.delete(path)
    }
  }
  await heard()
  await Promise.all(load)
  const takeOver = (id: string, user: unknown) => {
    signInAs(id)
    useAuthStore.setState({ user: user as never, organization: { id: ORG, name: 'B' } as never })
  }
  takeOver('lee', leeHere())
  takeOver('ann', { ...ANN, organizationId: ORG })
  assert.deepEqual(useOperativeStore.getState().operatives, [])
  await heard()
  await until(() => useOperativeStore.getState().operatives.length === 1 && useOperativeStore.getState().allManagerRows.length === 1)
  useAuthStore.setState({ user: null, organization: null })
})

test('private pay is switched while somebody signs out, at any moment: nothing of the company they left comes back', async () => {
  followSecuritySwitches()
  for (let turns = 0; turns < 40; turns += 1) {
    signInAs('ann')
    useAuthStore.setState({ user: { ...ANN, organizationId: ORG }, organization: { id: ORG, name: 'B' } as never })
    await useOrgUserStore.getState().loadUsers(ORG)
    await until(() => ids().includes('kim'))
    switches.setSecuritySwitchConfigForTests({ privatePay: turns % 2 === 0 })
    for (let turn = 0; turn < turns; turn += 1) await Promise.resolve()
    useAuthStore.setState({ user: null, organization: null })
    listeners.clear()
    await someTime()
    assert.deepEqual([ids(), useOperativeStore.getState().operatives.length, [...listeners.keys()]], [[], 0, []], `signed out after ${turns} turns`)
  }
})

test('a sign-out at any moment while the list loads: whoever signs in next without a page reload has their list', async () => {
  for (let turns = 0; turns < 60; turns += 1) {
    signInAs('ann')
    useAuthStore.setState({ user: { ...ANN, organizationId: ORG }, organization: { id: ORG, name: 'B' } as never })
    const before = useOrgUserStore.getState().loadUsers(ORG)
    for (let turn = 0; turn < turns; turn += 1) await Promise.resolve()
    useAuthStore.setState({ user: null, organization: null })
    signInAs('lee')
    useAuthStore.setState({ user: leeHere() as never, organization: { id: ORG, name: 'B' } as never })
    await useOrgUserStore.getState().loadUsers(ORG)
    await before
    assert.equal(ids().includes('kim'), true, `signed out after ${turns} turns`)
    await until(() => !useOrgUserStore.getState().loading)
    useAuthStore.setState({ user: null, organization: null })
  }
})

test('somebody added while the first pay read is under way has their pay once it is known', async () => {
  switches.setSecuritySwitchConfigForTests({ privatePay: true })
  const other = slowRead('org-other', ANN)
  await useOrgUserStore.getState().loadUsers(ORG)
  const first = slowRead(ORG, ANN)
  other.answer()
  await someTime()
  store.set(`organizations/${ORG}/payProfiles/new`, { userId: 'new', payBasis: 'day', dayRate: 170 })
  const doc = { id: 'new', data: () => account('new', ORG, { payBasis: null, dayRate: null }) }
  listeners.get('users')!({ docChanges: () => [{ type: 'added', doc }], docs: [doc], metadata: { fromCache: false, hasPendingWrites: false } })
  assert.equal(ids().includes('new'), true)
  await someTime()
  first.answer()
  store.set('users/new', account('new', ORG, { payBasis: null, dayRate: null }))
  await until(() => payProfilesStatusForPerson(ORG, listed('new')) === 'ready' && listed('new').dayRate === 170)
})

test("a pay read that never answers: a new admin's own reminder still goes, and nobody else's", async () => {
  const { admin } = visitingManager()
  // Payday in two days: the reminder's day was yesterday and the deadline is tomorrow, at whatever hour this runs.
  const payday = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'Europe/London' })
    .format(new Date(Date.now() + 2 * 24 * 60 * 60 * 1000))
    .toLowerCase()
  store.set(`organizations/${ORG}`, { ...store.get(`organizations/${ORG}`), invoicing: { paymentRunMode: 'recurring_timeframe', recurringPaymentDay: payday } })
  store.set(`organizations/${ORG}/payProfiles/dee`, { userId: 'dee', employmentType: 'self_employed', payBasis: 'day', dayRate: 220 })
  await useOrgUserStore.getState().loadUsers(ORG)
  assert.equal(await whenPayProfilesSettled(ORG, 3000), 'ready')
  await someTime()
  slowRead(ORG, admin)
  useAuthStore.setState({ user: admin as never, currentUserDocument: store.get('users/dee') as never })
  const sent = await Promise.race([
    deliverTimesheetRemindersForViewer(ORG, useOrgUserStore.getState().users, 100),
    new Promise((resolve) => setTimeout(() => resolve('waits'), 2000)),
  ])
  assert.equal(sent, 1)
  assert.deepEqual(writes.filter(({ path }) => path.includes('/notifications/')).map(({ data }) => data.userId), ['dee'])
})

test("a change on the company's own list is seen here at once, for whoever the live query on people never returns", async () => {
  const members = { ann: 'admin', sam: 'operative', nia: 'operative', max: 'manager', kim: 'manager' }
  const list = (organizationId: string, next: Data, creatorUserId = 'ann') => ({ organizationId, members: next, creatorUserId })
  const own = new Set(['ann', 'kim'])
  const needs = (after: ReturnType<typeof list>) => companyListNeedsRoster(list(ORG, members), after, own)
  assert.equal(needs(list(ORG, { ...members })), false, 'something else on the company document')
  assert.equal(needs(list(ORG, { ...members, kim: 'operative' })), false, 'their own account says it')
  assert.equal(needs(list(ORG, { ...members, nia: 'manager' })), true, 'an account that names no company')
  assert.equal(needs(list(ORG, { ...members, zoe: 'operative' })), true, 'somebody joined')
  assert.equal(needs(list(ORG, members, 'kim')), true, 'Super Admin was passed on')
  assert.equal(needs(list('org-other', { sam: 'admin' })), false, 'another company was opened')

  await useOrgUserStore.getState().loadUsers(ORG)
  assert.equal(levelOf('sam'), 'operative')
  // On another device sam is made a manager here: only the company's own document changes.
  store.set(`organizations/${ORG}`, { ...store.get(`organizations/${ORG}`), members: { ann: 'admin', sam: 'manager', nia: 'operative', max: 'manager' } })
  useOrganizationDocumentStore.setState({ organizationId: ORG, data: store.get(`organizations/${ORG}`) as never })
  await new Promise((resolve) => setTimeout(resolve, 1700))
  assert.equal(levelOf('sam'), 'manager')
})

test('a list with somebody of a third company, whose account may not be read here, is finished without them', async () => {
  // Ann works here beside her own company, and so does Tom, whose own company is neither: his account is refused to her.
  store.set(`organizations/${ORG}`, { creatorUserId: 'kim', members: { ann: 'operative', sam: 'operative', tom: 'operative' } })
  store.set('users/tom', account('tom', 'org-c'))
  hidden.add('users/tom')
  await useOrgUserStore.getState().loadUsers(ORG)
  assert.equal(useOrgUserStore.getState().rosterServerOrgId, ORG, 'the pages that wait for the whole list (Tasks, Timesheets) go on')
  assert.ok(listed('sam') && listed('kim') && !listed('tom'))
  // He is hidden, not gone: nothing here may call him a removed user or offer to remove his entry.
  assert.deepEqual(useOrgUserStore.getState().rosterHiddenIds, ['tom'])
  assert.equal(rosterKnowsEverybody(useOrgUserStore.getState(), ORG), false)

  // Sam was read, and is hidden at the next load (his own company's subscription lapsed): he stays in every list.
  hidden.add('users/sam')
  await useOrgUserStore.getState().loadUsers(ORG, { force: true })
  assert.ok(listed('sam'))
  assert.ok(useOrgUserStore.getState().rosterDocuments.some((row) => row.id === 'sam'))

  hidden.clear()
  await useOrgUserStore.getState().loadUsers(ORG, { force: true })
  assert.ok(listed('tom'))
  assert.equal(rosterKnowsEverybody(useOrgUserStore.getState(), ORG), true)
  assert.equal(rosterKnowsEverybody(useOrgUserStore.getState(), 'org-x'), false)
})

test('the page of somebody who does not work here, opened from an old address, finds nobody', async () => {
  store.set(`organizations/${ORG}`, { creatorUserId: 'kim', members: { ann: 'operative', sam: 'operative', tom: 'operative' } })
  store.set('users/tom', account('tom', 'org-c'))
  hidden.add('users/tom')
  const elsewhere = (id: string, home: string) =>
    worksElsewhereOnly(useOrgUserStore.getState(), ORG, { id, organizationId: home } as never)
  assert.equal(elsewhere('zoe', 'org-c'), false, 'nothing is said before the list is read')
  await useOrgUserStore.getState().loadUsers(ORG)
  assert.equal(elsewhere('zoe', 'org-c'), true)
  assert.equal(elsewhere('zoe', ORG), false, 'an account of this company, on the list or not, opens as before')
  assert.equal(elsewhere('sam', 'org-a'), false)
  assert.equal(elsewhere('tom', 'org-c'), false, 'hidden is not absent')
  assert.equal(worksElsewhereOnly(useOrgUserStore.getState(), ORG, null), false)
})

test('the sections of Data health that call somebody unknown, left over, alone on an email or without a line manager wait for everybody', () => {
  for (const section of ['BookingsNotLinkedToPerson', 'LeaveNotLinkedToPerson', 'CatalogueRowsWithoutPerson', 'DuplicateOperativeRows', 'UsersOnOneEmail', 'UsersMissingLineManager']) {
    assert.match(readFileSync(`components/dataHealth/${section}.tsx`, 'utf8'), /rosterKnowsEverybody\(state, organizationId\)/, section)
  }
  assert.match(readFileSync('components/tasks/upgrade/useTaskWorkspace.ts', 'utf8'), /usersLoaded = useOrgUserStore\(\(state\) => rosterKnowsEverybody\(/)
})

test('every page that opens one person by address asks it', () => {
  for (const page of ['EditUserProfile', 'UserProfileSummary', 'EditOperativeHere']) {
    assert.match(readFileSync(`components/users/${page}.tsx`, 'utf8'), /if \(!target \|\| elsewhereOnly\)/, page)
  }
})
