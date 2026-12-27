/**
 * The company a page has open and what the signed-in person may do in it. Web's own sign-in store runs here on the
 * in-memory Firestore, with a stand-in for the browser window and for the sign-in events.
 */
import assert from 'node:assert/strict'
import Module from 'node:module'
import { beforeEach, mock, test } from 'node:test'
import { FakeTimestamp, hidden, listened, listenerRefusals, listeners, loadWithFakeFirestore, resetFirestore, store, unreadable } from '../testing/firestoreFake.ts'

type Data = Record<string, unknown>
type Signed = { uid: string; email: string; getIdToken: () => Promise<string>; getIdTokenResult: () => Promise<unknown> }

const kept = new Map<string, string>()
const storage = { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) }
const location = { pathname: '/dashboard', href: 'https://app.test/dashboard', replace: () => undefined, assign: () => undefined }
Object.assign(globalThis, {
  window: { location, history: { state: null, replaceState: () => undefined }, localStorage: storage, sessionStorage: storage, setTimeout: (go: () => void, ms: number) => setTimeout(go, ms), addEventListener: () => undefined, dispatchEvent: () => true },
  sessionStorage: storage, localStorage: storage,
  fetch: async () => new Response(JSON.stringify({ pending: false, verified: true, next: '' }), { status: 200 }),
})
process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'a-key-for-tests-only'

let tell: (person: Signed | null) => Promise<void> = async () => undefined
const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown }
const real = loader._load
loader._load = function (request: string, ...rest: unknown[]) {
  if (request === 'firebase/auth') return { ...(real.call(this, request, ...rest) as object), onAuthStateChanged: (_auth: unknown, told: typeof tell) => { tell = told; return () => undefined }, signOut: async () => { auth.currentUser = null } }
  return real.call(this, request, ...rest)
}
const { auth } = loadWithFakeFirestore<{ auth: { currentUser: Signed | null; authStateReady: () => Promise<void> } }>('@/lib/firebase/config')
auth.authStateReady = async () => undefined
const { useAuthStore } = loadWithFakeFirestore<typeof import('./authStore.ts')>('../stores/authStore.ts')
const canonical = loadWithFakeFirestore<typeof import('../canonical/index.ts')>('../canonical/index.ts')
const { forgetOrganizationDocument } = loadWithFakeFirestore<typeof import('../firebase/orgDocumentCache.ts')>('../firebase/orgDocumentCache.ts')
// Read by the sign-in store when it needs them.
for (const later of ['../analytics/trackEvent.ts', '../stores/notificationStore.ts', '../stores/refreshOrgData.ts']) loadWithFakeFirestore(later)
const service = loadWithFakeFirestore<typeof import('../orgMembership/membershipService.ts')>('../orgMembership/membershipService.ts')
loader._load = real

const HOME = 'org-a'
const VISITED = 'org-b'
const ACCOUNT = 'users/sam'
const MEMBERSHIP = `${ACCOUNT}/orgMemberships/${VISITED}`
const at = (ms = Date.UTC(2026, 0, 5)) => new FakeTimestamp(ms)
const toggles = (on: boolean): Data => ({ operatives: on, projects: on, smallWorks: on, materials: on, siteAudit: on, dailyOverview: on, qualifications: on, subContractors: on, weeklyReports: on, wholesalersOrderHistory: on })
const LEVELS: Record<string, Data> = {
  superAdmin: { role: 'admin', isSuperAdmin: true, adminAccess: true, manager: true, ...toggles(true) },
  admin: { role: 'admin', adminAccess: true, manager: true, ...toggles(true) },
  operative: { role: 'operative', operativeMode: true, ...toggles(false) },
}
const membershipOf = (level: string, over: Data = {}): Data => {
  const { role, isSuperAdmin: _mark, ...permissions } = LEVELS[level]
  return { organizationId: VISITED, role, status: 'active', accountActive: true, permissions, ...over }
}
/** Sam's account, made in `HOME`, and a page of this browser that last had `VISITED` open. */
function world(home: string, visited: Data | null, over: { account?: Data; listed?: Data; remembered?: string } = {}) {
  kept.clear()
  kept.set('pp.webActiveOrg:sam', over.remembered ?? VISITED)
  for (const id of [HOME, VISITED]) forgetOrganizationDocument(id)
  resetFirestore({
    [ACCOUNT]: { email: 'sam@x.test', firstName: 'Sam', surname: 'Lee', isActive: true, passwordSet: true, accountConfirmed: true, organizationId: HOME, createdAt: at(), updatedAt: at(), ...LEVELS[home], ...over.account },
    [`organizations/${HOME}`]: { name: 'A', creatorUserId: 'sam', members: { sam: String(LEVELS[home].role) } },
    [`organizations/${VISITED}`]: { name: 'B', creatorUserId: 'olly', members: { olly: 'admin', ...over.listed } },
    ...(visited ? { [MEMBERSHIP]: visited } : {}),
  })
}
/** Lets everything that can answer now answer. */
const settled = async () => { for (let turn = 0; turn < 50; turn += 1) await new Promise((resolve) => setImmediate(resolve)) }
async function opens() {
  auth.currentUser = { uid: 'sam', email: 'sam@x.test', getIdToken: async () => 'token', getIdTokenResult: async () => ({ claims: {} }) }
  await tell(auth.currentUser)
  await settled()
}
const snapshot = (path: string, fromCache = false) => ({ id: path.split('/').pop(), exists: () => store.has(path), data: () => store.get(path), metadata: { fromCache, hasPendingWrites: false } })
/** The account is written again, as every open page does each few minutes. */
const accountChanges = (change: Data) => {
  store.set(ACCOUNT, { ...store.get(ACCOUNT), ...change })
  listeners.get(ACCOUNT)!(snapshot(ACCOUNT))
}
const membershipChanges = (stored: Data | null) => {
  if (stored) store.set(MEMBERSHIP, stored)
  else store.delete(MEMBERSHIP)
  listeners.get(MEMBERSHIP)!(snapshot(MEMBERSHIP))
}
const session = () => {
  const { user, organization } = useAuthStore.getState()
  return { company: user?.organizationId, named: organization?.id, open: canonical.currentOrganizationId(), role: user?.role, operatives: user?.permissions.operatives, superAdmin: user?.isSuperAdmin === true, active: user?.isActive }
}

beforeEach(async () => {
  mock.timers.reset()
  auth.currentUser = null
  await tell(null)
  useAuthStore.setState({ user: null, firebaseUser: null, organization: null, currentUserDocument: null, loading: true, error: null, mfaPending: false, mfaVerified: false, mfaStatusKnown: false })
})

for (const [opened, chosenElsewhere, role] of [[HOME, VISITED, 'admin'], [VISITED, HOME, 'operative']] as const) {
  test(`another tab changes the company from ${opened} to ${chosenElsewhere}: this page stays where it is, with its own rights`, async () => {
    world('superAdmin', membershipOf('operative'), { remembered: opened })
    await opens()
    const before = session()
    assert.deepEqual([before.company, before.named, before.open, before.role, before.operatives], [opened, opened, opened, role, opened === HOME])
    kept.set('pp.webActiveOrg:sam', chosenElsewhere)
    accountChanges({ lastSeenAt: at(Date.now()) })
    assert.deepEqual(session(), before)
    accountChanges({ firstName: 'Samuel', updatedAt: at(Date.now()) })
    assert.deepEqual(session(), before)
    assert.equal(useAuthStore.getState().user?.firstName, 'Samuel', 'their own change still arrives')
  })
}

test('one failed read of the own account: it is asked again, and a changed role still arrives without a reload', async () => {
  world('superAdmin', null, { remembered: HOME })
  await opens()
  const asked = () => listened.filter((entry) => entry.path === ACCOUNT).length
  const before = asked()
  mock.timers.enable({ apis: ['setTimeout'] })
  listenerRefusals.get(ACCOUNT)!(new Error('unavailable'))
  mock.timers.tick(2_000)
  assert.equal(asked(), before + 1)
  accountChanges({ firstName: 'Samuel' })
  assert.equal(useAuthStore.getState().user?.firstName, 'Samuel')
  listenerRefusals.get(ACCOUNT)!(new Error('unavailable'))
  auth.currentUser = null
  await tell(null)
  mock.timers.tick(200_000)
  assert.equal(asked(), before + 1, 'nobody signed in: the account is not asked for again')
})

const { ORGANIZATION_NOT_MEMBER_MESSAGE, ORGANIZATION_OPEN_REFUSED_MESSAGE, WRITE_TIMINGS } = canonical
const opening = () => useAuthStore.getState().companyOpening
const OPEN = { decision: 'open', message: null }

/** Level at home, level in the open company, and what may be done there. */
const PEOPLE = [
  { who: 'Super Admin at home, operative here', home: 'superAdmin', here: 'operative', role: 'operative', operatives: false, active: true },
  { who: 'operative at home, administrator here', home: 'operative', here: 'admin', role: 'admin', operatives: true, active: true },
  { who: 'switched off at home, active here', home: 'operative', account: { isActive: false }, here: 'admin', role: 'admin', operatives: true, active: true },
] as const

for (const person of PEOPLE) {
  const { who } = person
  const account = 'account' in person ? person.account : undefined
  const rights = { role: person.role, operatives: person.operatives, superAdmin: false, active: person.active }
  const rightsNow = () => {
    const { role, operatives, superAdmin, active } = session()
    return { role, operatives, superAdmin, active }
  }

  test(`${who}: opens with the rights of this company, and nothing is shown before they are in`, async () => {
    world(person.home, membershipOf(person.here), { account })
    const seen: string[] = []
    const stop = useAuthStore.subscribe((state) => {
      if (state.user && state.companyOpening.decision === 'open') seen.push(`${state.user.role} ${state.user.isActive}`)
    })
    await opens()
    stop()
    assert.deepEqual([opening(), rightsNow()], [OPEN, rights])
    assert.deepEqual([...new Set(seen)], [`${person.role} ${person.active}`], 'never the rights of their own company')
  })

  test(`${who}: cannot be read here, so it is not opened; it opens by itself when it can`, async () => {
    world(person.home, membershipOf(person.here), { account })
    unreadable.add(MEMBERSHIP)
    unreadable.add(`organizations/${VISITED}`)
    mock.timers.enable({ apis: ['setTimeout'] })
    await opens()
    assert.equal(opening().decision, 'wait')
    mock.timers.tick(WRITE_TIMINGS.membershipReadSeconds * 1000)
    assert.deepEqual(opening(), { decision: 'refuse', message: ORGANIZATION_OPEN_REFUSED_MESSAGE })
    // Nothing of their account opens it either.
    accountChanges({ firstName: 'Samuel', updatedAt: at(Date.now()) })
    assert.equal(opening().decision, 'refuse')
    // The connection is back: the listener answers.
    membershipChanges(membershipOf(person.here))
    assert.deepEqual([opening(), rightsNow()], [OPEN, rights])
  })

  test(`${who}: the list of members of this company opens it as well`, async () => {
    world(person.home, membershipOf(person.here), { account, listed: { sam: person.role } })
    unreadable.add(MEMBERSHIP)
    await opens()
    assert.deepEqual([opening().decision, session().role, session().active, session().superAdmin], ['open', person.role, true, false])
  })
}

test('switched off here, or given another level or switch: the open page follows by itself', async () => {
  world('superAdmin', membershipOf('admin'))
  await opens()
  assert.equal(session().role, 'admin')
  membershipChanges(membershipOf('admin', { permissions: { ...LEVELS.admin, operatives: false } }))
  assert.equal(session().operatives, false)
  membershipChanges(membershipOf('operative'))
  assert.deepEqual([session().role, session().operatives], ['operative', false])
  const before = useAuthStore.getState().user
  membershipChanges(membershipOf('operative', { updatedAt: at() }))
  assert.equal(useAuthStore.getState().user, before, 'nothing changed: nothing is drawn again')
  membershipChanges(membershipOf('operative', { accountActive: false }))
  assert.deepEqual([session().active, opening()], [false, OPEN])
  membershipChanges(membershipOf('operative'))
  assert.equal(session().active, true)
})

test('taken out of this company while it is open: it closes and says so, and their own company is not opened under them', async () => {
  world('superAdmin', membershipOf('operative'))
  await opens()
  membershipChanges(null)
  await settled()
  assert.deepEqual([opening(), session().company], [{ decision: 'refuse', message: ORGANIZATION_NOT_MEMBER_MESSAGE }, VISITED])
  await useAuthStore.getState().openCompanyAgain()
  await settled()
  assert.deepEqual([opening(), session().company, session().role], [OPEN, HOME, 'admin'], 'Try again opens their own')
})

// The rules refuse a company's document to somebody who is not in it.
for (const [how, account, link] of [
  ['this browser remembers a company they were taken out of', 'superAdmin', false],
  ['a link names a company they were never in', 'operative', true],
] as const) {
  test(`${how}: refused, and Try again opens their own`, async () => {
    world(account, null, link ? { remembered: HOME } : {})
    hidden.add(`organizations/${VISITED}`)
    const page = (globalThis as unknown as { window: { location: { href: string }; history: { replaceState: (a: unknown, b: unknown, url: string) => void } } }).window
    const [address, replaceState] = [page.location.href, page.history.replaceState]
    if (link) page.location.href = `https://app.test/dashboard?switchOrg=${VISITED}`
    page.history.replaceState = (_state, _title, url) => { page.location.href = `https://app.test${url}` }
    mock.timers.enable({ apis: ['setTimeout'] })
    try {
      await opens()
      listeners.get(MEMBERSHIP)!(snapshot(MEMBERSHIP))
      await settled()
      mock.timers.tick(WRITE_TIMINGS.membershipReadSeconds * 1000)
      assert.deepEqual(opening(), { decision: 'refuse', message: ORGANIZATION_NOT_MEMBER_MESSAGE })
      await useAuthStore.getState().openCompanyAgain()
      await settled()
      assert.deepEqual([opening(), session().company, session().role, page.location.href.includes('switchOrg')], [OPEN, HOME, String(LEVELS[account].role), false])
      // The next sign-in opens their own as well.
      auth.currentUser = null
      await tell(null)
      await opens()
      assert.deepEqual([opening(), session().company], [OPEN, HOME])
    } finally {
      mock.timers.reset()
      page.location.href = address
      page.history.replaceState = replaceState
    }
  })
}

test('the creator of a second company stays its Super Admin when their membership is heard again', async () => {
  for (const listed of ['admin', 'operative']) {
    world('operative', membershipOf('admin'))
    store.set(`organizations/${VISITED}`, { name: 'B', creatorUserId: 'sam', members: { sam: listed } })
    await opens()
    assert.deepEqual([opening(), session().role, session().superAdmin], [OPEN, 'admin', true], listed)
    membershipChanges(membershipOf('admin', { updatedAt: at(Date.now()) }))
    await settled()
    assert.deepEqual([session().role, session().superAdmin], ['admin', true], `${listed}: heard again`)
    auth.currentUser = null
    await tell(null)
  }
})

test('one company only: open at once, no membership is read or listened to, whatever cannot be reached', async () => {
  for (const level of ['superAdmin', 'admin', 'operative']) {
    world(level, null, { remembered: HOME })
    unreadable.add(`${ACCOUNT}/orgMemberships/${HOME}`)
    unreadable.add(`organizations/${HOME}`)
    const decisions = new Set<string>()
    const stop = useAuthStore.subscribe((state) => { if (state.user) decisions.add(state.companyOpening.decision) })
    await opens()
    stop()
    assert.deepEqual([[...decisions], session().company, session().role], [['open'], HOME, String(LEVELS[level].role)])
    assert.equal(listened.some(({ path }) => path.includes('orgMemberships')), false)
    auth.currentUser = null
    await tell(null)
  }
})
