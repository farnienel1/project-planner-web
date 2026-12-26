/**
 * Points 89, 90 and 97: what a save in the open company writes for somebody whose own company is another one, and for an
 * account that names no company (web's own store on the in-memory Firestore). One company never changes the other.
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { User } from '../../types/index.ts'
import { FakeTimestamp, hidden, listeners, loadWithFakeFirestore, refused, resetFirestore, signInAs, store, writes } from '../testing/firestoreFake.ts'

type Data = Record<string, unknown>
const { useOrgUserStore } = loadWithFakeFirestore<typeof import('./siteAuditStore.ts')>('../stores/siteAuditStore.ts')
const { useOrganizationDocumentStore } = loadWithFakeFirestore<typeof import('./organizationDocumentStore.ts')>('../stores/organizationDocumentStore.ts')
const { useAuthStore } = loadWithFakeFirestore<typeof import('./authStore.ts')>('../stores/authStore.ts')
const { useUserStore } = loadWithFakeFirestore<typeof import('./userStore.ts')>('../stores/userStore.ts')
const { setActiveOrganizationIdentity } = loadWithFakeFirestore<typeof import('../staff/activeOrganizationIdentity.ts')>('../staff/activeOrganizationIdentity.ts')
const switches = loadWithFakeFirestore<typeof import('../access/securitySwitches.ts')>('../access/securitySwitches.ts')

const account = (id: string, organizationId: string | null, over: Data = {}): Data => ({
  email: `${id}@x.test`, firstName: id, surname: 'Lee', role: 'admin', adminAccess: true, permissions: { adminAccess: true }, isActive: true, passwordSet: true,
  createdAt: new FakeTimestamp(Date.UTC(2026, 0, 5)), updatedAt: new FakeTimestamp(Date.UTC(2026, 0, 5)),
  employmentType: 'self_employed', ...(organizationId ? { organizationId } : {}), ...over,
})
const session = (id: string, organizationId: string, over: Data = {}) =>
  ({ id, email: `${id}@x.test`, firstName: id, surname: 'Lee', role: 'admin', isSuperAdmin: false, isActive: true, passwordSet: true, organizationId, permissions: { adminAccess: true }, formerUserIds: [], ...over }) as unknown as User

let round = 0
let ORG = ''
const listed = (id: string) => useOrgUserStore.getState().users.find((row) => row.id === id) as User
const membership = (id: string) => `users/${id}/orgMemberships/${ORG}`
const written = () => writes.map((write) => `${write.op} ${write.path}`)
const fieldsOf = (path: string) => writes.filter((write) => write.path === path).map((write) => write.data as Data)
const opens = (creatorUserId: string, members: Data) => {
  setActiveOrganizationIdentity({ organizationId: ORG, creatorUserId })
  useOrganizationDocumentStore.setState({ organizationId: ORG, data: { creatorUserId, members } })
}
const signedIn = (user: User) => {
  signInAs(user.id)
  useAuthStore.setState({ user, organization: { id: ORG, name: 'B' } as never })
}
const MEMBERS = { ann: 'admin', sam: 'admin', max: 'operative', nia: 'operative', kim: 'admin' }

beforeEach(() => {
  round += 1
  ORG = `org-b${round}`
  ;(globalThis as Data).window = globalThis
  switches.setSecuritySwitchConfigForTests({ privatePay: false })
  resetFirestore({
    [`organizations/${ORG}`]: { creatorUserId: 'ann', members: MEMBERS },
    'users/ann': account('ann', ORG, { isSuperAdmin: true }),
    'users/kim': account('kim', ORG),
    // Super Admin of company A, and an admin here.
    'users/sam': account('sam', 'org-a', { isSuperAdmin: true }),
    [membership('sam')]: { organizationId: ORG, role: 'admin', accountActive: true, permissions: { adminAccess: true } },
    // Turned off in company A, still working here.
    'users/max': account('max', 'org-a', { role: 'operative', adminAccess: false, operativeMode: true, permissions: { operativeMode: true }, isActive: false }),
    [membership('max')]: { organizationId: ORG, role: 'operative', permissions: { operativeMode: true } },
    // An account that names no company: Super Admin by its own mark, an operative on this company's list.
    'users/nia': account('nia', null, { isSuperAdmin: true }),
  })
  opens('ann', MEMBERS)
  signedIn(session('ann', ORG, { isSuperAdmin: true }))
})

test('89: Sam, whose own company is A, passes B on: only B is written, also when the list does not hold him', async () => {
  store.set(`organizations/${ORG}`, { creatorUserId: 'sam', members: MEMBERS })
  opens('sam', MEMBERS)
  signedIn(session('sam', ORG, { homeOrganizationId: 'org-a', isSuperAdmin: true }))
  const before = JSON.stringify(store.get('users/sam'))
  await useUserStore.getState().transferSuperAdmin(ORG, 'sam', 'ann', [session('ann', ORG), session('kim', ORG)])
  assert.deepEqual(written(), [`update organizations/${ORG}`, 'update users/ann', `merge ${membership('ann')}`, `merge ${membership('sam')}`])
  assert.equal(JSON.stringify(store.get('users/sam')), before)
  assert.equal(fieldsOf(membership('sam'))[0].isSuperAdmin, false)
})

test('P950: who made the company before has an account that names no company: it is left alone, and the change is made', async () => {
  store.set(`organizations/${ORG}`, { creatorUserId: 'nia', members: { ...MEMBERS, nia: 'admin' } })
  await useOrgUserStore.getState().loadUsers(ORG)
  const before = JSON.stringify(store.get('users/nia'))
  await useUserStore.getState().transferSuperAdmin(ORG, 'ann', 'kim', useOrgUserStore.getState().rosterDocuments)
  assert.deepEqual(written().sort(), [`update organizations/${ORG}`, 'update users/ann', 'update users/kim', ...['ann', 'kim', 'nia'].map((id) => `merge ${membership(id)}`)].sort())
  assert.equal(JSON.stringify(store.get('users/nia')), before)
  assert.deepEqual([fieldsOf(membership('nia'))[0].isSuperAdmin, store.get(`organizations/${ORG}`)?.creatorUserId], [false, 'kim'])
})

test('1.196.0: a ghost is made neither an administrator nor the Super Admin; nothing is written and it is said', async () => {
  store.set('users/gus', { ...account('gus', ORG, { role: 'operative', adminAccess: false, operativeMode: true, permissions: { operativeMode: true } }), ghost: true, passwordSet: false })
  const gus = session('gus', ORG, { ghost: true })
  const roster = [session('ann', ORG, { isSuperAdmin: true }), gus]
  await assert.rejects(useUserStore.getState().changeAccountType(gus, 'admin', ORG, roster), /no app login/)
  await assert.rejects(useUserStore.getState().transferSuperAdmin(ORG, 'ann', 'gus', roster), /Could not change super admin/)
  assert.deepEqual(written(), [])
})

test('90: the list, the profile and Edit user show whether somebody is active here, not in their own company', async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  assert.deepEqual(['sam', 'max', 'kim'].map((id) => listed(id).isActive), [true, true, true])
  assert.equal((await useUserStore.getState().getUser('max'))?.isActive, true)

  // Turned off here: only the membership here is written, and every page says so.
  useOrgUserStore.getState().setListedUserActive('sam', false)
  await useUserStore.getState().setUserActive('sam', false, ORG, useOrgUserStore.getState().rosterDocuments)
  assert.deepEqual(written(), [`update ${membership('sam')}`])
  assert.equal(store.get('users/sam')?.isActive, true, 'company A is as it was')
  const seen = new FakeTimestamp(Date.UTC(2026, 5, 1))
  store.set('users/sam', { ...store.get('users/sam'), lastSeenAt: seen, mobileNumber: '07700 900123' })
  listeners.get('users/sam')!({ id: 'sam', exists: () => true, data: () => store.get('users/sam'), metadata: { fromCache: false, hasPendingWrites: false } })
  assert.deepEqual([listed('sam').lastSeenAt?.getTime(), listed('sam').mobileNumber, listed('sam').isActive], [Date.UTC(2026, 5, 1), undefined, false], 'after a live change of the account too')
  await useOrgUserStore.getState().loadUsers(ORG, { force: true })
  assert.equal(listed('sam').isActive, false, 'after a new load too')
  const opened = (await useUserStore.getState().getUser('sam', { payEditor: true })) as User
  assert.equal(opened.isActive, false)

  // Another save of the page never carries the status onto the account of company A.
  writes.length = 0
  await useUserStore.getState().saveUser({ ...opened, firstName: 'Samuel' }, ORG)
  assert.ok(writes.length > 0)
  assert.equal(written().some((line) => line === 'update users/sam'), false, written().join(', '))

  await useUserStore.getState().setUserActive('sam', true, ORG, useOrgUserStore.getState().rosterDocuments)
  assert.equal((await useUserStore.getState().getUser('sam'))?.isActive, true)
})

test('90: another admin turns them off here while the list is open', async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  listeners.get(membership('sam'))!({ exists: () => true, data: () => ({ role: 'admin', accountActive: false }), metadata: { fromCache: false } })
  assert.deepEqual([listed('sam').isActive, useOrgUserStore.getState().rosterDocuments.find((row) => row.id === 'sam')?.isActive], [false, false])
})

test("90: a manager, who may not read a membership, sees the status on this company's own entry for them", async () => {
  hidden.add(membership('sam'))
  hidden.add(membership('max'))
  store.set(`organizations/${ORG}/operatives/row-1`, { email: 'max@x.test', name: 'Max', isActive: false })
  signedIn(session('kim', ORG, { role: 'manager', permissions: { manager: true, operatives: true } }))
  await useOrgUserStore.getState().loadUsers(ORG)
  assert.deepEqual([listed('max').isActive, listed('sam').isActive], [false, true])
  await assert.rejects(useUserStore.getState().setUserActive('sam', false, ORG, useOrgUserStore.getState().rosterDocuments), /another company/)
})

/** A manager with the Operatives permission, who may read nobody's membership. */
const asManager = async () => {
  for (const id of ['sam', 'max']) hidden.add(membership(id))
  signedIn(session('kim', ORG, { role: 'manager', permissions: { manager: true, operatives: true } }))
  await useOrgUserStore.getState().loadUsers(ORG, { force: true })
}
const entry = (path: string, data: Data) => store.set(`organizations/${ORG}/${path}`, { isActive: true, ...data })
const MAX = { email: 'max@x.test', name: 'Max' }

test('90: an old entry that is off never makes somebody inactive beside one that is on', async () => {
  entry('operatives/a-old', { ...MAX, isActive: false })
  entry('operatives/b-kept', { ...MAX, userId: 'max' })
  entry('operatives/c-old', { email: 'sam@x.test', name: 'Sam', isActive: false })
  entry('managers/sam', { email: 'sam@x.test', name: 'Sam', userId: 'sam' })
  await asManager()
  assert.deepEqual([listed('max').isActive, listed('sam').isActive], [true, true])
  // An admin whose read of the membership failed, too.
  signedIn(session('ann', ORG, { isSuperAdmin: true }))
  await useOrgUserStore.getState().loadUsers(ORG, { force: true })
  assert.equal(listed('max').isActive, true)
})

test("90: another account's entry on the same email says nothing about them", async () => {
  entry('operatives/x', { ...MAX, isActive: false, userId: 'other' })
  await asManager()
  assert.equal(listed('max').isActive, true)
  store.delete(`organizations/${ORG}/operatives/x`)
  entry('operatives/y', { ...MAX, isActive: false })
  store.set(`organizations/${ORG}/userEmails/max@x.test`, { userId: 'other' })
  await asManager()
  assert.equal(listed('max').isActive, true)
})

test('90: Deactivate here reaches their Managers entry too, and only theirs, so a manager sees it', async () => {
  const members = { ...MEMBERS, max: 'manager' }
  store.set(`organizations/${ORG}`, { creatorUserId: 'ann', members })
  store.set(membership('max'), { organizationId: ORG, role: 'manager', permissions: { manager: true } })
  opens('ann', members)
  entry('managers/max', { ...MAX, userId: 'max' })
  entry('managers/eve', { email: 'eve@x.test', name: 'Eve' })
  entry('operatives/max-old', { ...MAX, isActive: false })
  await useOrgUserStore.getState().loadUsers(ORG)
  const roster = useOrgUserStore.getState().rosterDocuments
  const change = async (isActive: boolean) => {
    writes.length = 0
    await useUserStore.getState().setUserActive('max', isActive, ORG, roster)
    await useUserStore.getState().syncLinkedOperative(ORG, { ...listed('max'), isActive }, [], { actor: 'staff', roster, activeHere: isActive })
    return written()
  }
  assert.deepEqual(await change(false), [`update ${membership('max')}`, `update organizations/${ORG}/managers/max`, `update ${membership('max')}`])
  assert.deepEqual(Object.keys(fieldsOf(`organizations/${ORG}/managers/max`)[0]).sort(), ['isActive', 'updatedAt', 'updatedBy', 'updatedFrom'])
  await asManager()
  assert.equal(listed('max').isActive, false)
  signedIn(session('ann', ORG, { isSuperAdmin: true }))
  hidden.clear()
  // Somebody else signed in: their own list.
  await useOrgUserStore.getState().loadUsers(ORG)
  assert.deepEqual(store.get(membership('max'))!.entriesTurnedOff, ['managers/max'])
  assert.deepEqual(await change(true), [`update ${membership('max')}`, `update organizations/${ORG}/managers/max`, `update ${membership('max')}`], 'the old Operatives entry stays off')
  assert.equal('entriesTurnedOff' in store.get(membership('max'))!, false)
  await asManager()
  assert.equal(listed('max').isActive, true)
  // A manager may not read the membership: the entries only, no note.
  writes.length = 0
  await useUserStore.getState().syncLinkedOperative(ORG, listed('max'), [], { actor: 'staff', roster, activeHere: false })
  assert.deepEqual(written(), [`update organizations/${ORG}/managers/max`])
  // A save that leaves the status alone writes no entry; and somebody of this company is as before.
  signedIn(session('ann', ORG, { isSuperAdmin: true }))
  await useOrgUserStore.getState().loadUsers(ORG)
  entry('managers/kim', { email: 'kim@x.test', name: 'Kim', userId: 'kim' })
  writes.length = 0
  await useUserStore.getState().syncLinkedOperative(ORG, listed('max'), [], { actor: 'staff', roster })
  await useUserStore.getState().syncLinkedOperative(ORG, { ...listed('kim'), isActive: false }, [], { actor: 'staff', roster, activeHere: false })
  assert.deepEqual(writes, [])
})

test('90: off and on again here gives back exactly what was on, from the store', async () => {
  const card = { qualifications: [{ id: 'cscs', name: 'CSCS' }], qualificationExpiryDates: { cscs: '2026-12-30' } }
  const man = { ...MAX, userId: 'max' }
  const cases: Record<string, { entries: Record<string, Data>; byPhone?: boolean; back?: string[] }> = {
    'both lists on': { entries: { 'managers/max': man, 'operatives/op': { ...MAX, ...card } } },
    'one retired': { entries: { 'managers/max': man, 'operatives/a-retired': { ...MAX, ...card, isActive: false }, 'operatives/b-kept': { ...MAX, ...card } } },
    'an old Operatives entry off beside a live Managers entry': { entries: { 'managers/max': man, 'operatives/old': { ...MAX, ...card, isActive: false } } },
    'turned off by a phone': { entries: { 'managers/max': man, 'operatives/op': { ...MAX, ...card } }, byPhone: true },
  }
  for (const role of ['manager', 'operative']) for (const [name, { entries, byPhone }] of Object.entries(cases)) {
    for (const path of [...store.keys()]) if (/\/(operatives|managers)\//.test(path)) store.delete(path)
    const members = { ...MEMBERS, max: role }
    store.set(`organizations/${ORG}`, { creatorUserId: 'ann', members })
    store.set(membership('max'), { organizationId: ORG, role, permissions: {} })
    opens('ann', members)
    for (const [path, data] of Object.entries(entries)) entry(path, data)
    const on = () => Object.keys(entries).filter((path) => store.get(`organizations/${ORG}/${path}`)!.isActive === true)
    const was = on()
    await useOrgUserStore.getState().loadUsers(ORG, { force: true })
    const roster = useOrgUserStore.getState().rosterDocuments
    // As Edit user does: the status, then his entries.
    const operatives = () => Object.keys(entries).filter((path) => path.startsWith('operatives/')).map((path) => ({ id: path.slice(11), ...store.get(`organizations/${ORG}/${path}`) })) as never
    const sync = (isActive: boolean) => useUserStore.getState().syncLinkedOperative(ORG, { ...listed('max'), isActive }, operatives(), { actor: 'staff', roster, activeHere: isActive })
    if (byPhone) store.set(membership('max'), { ...store.get(membership('max')), accountActive: false })
    else {
      await useUserStore.getState().setUserActive('max', false, ORG, roster)
      await sync(false)
      assert.deepEqual(on(), [], name)
    }
    await useUserStore.getState().setUserActive('max', true, ORG, roster)
    await sync(true)
    assert.deepEqual(on(), was, `${name}, ${role}`)
    // Reactivate pressed before the entries of Deactivate were written.
    await Promise.all([sync(false), sync(true)])
    assert.deepEqual(on(), was, `${name}, ${role}, one straight after the other`)
  }
})

test('89: before the creator is known an admin cannot turn off or demote the one who made this company', async () => {
  const sam = session('sam', 'org-a', { isSuperAdmin: true })
  store.set(`organizations/${ORG}`, { creatorUserId: 'sam', members: MEMBERS })
  const unknown = () => {
    setActiveOrganizationIdentity(null)
    useOrganizationDocumentStore.setState({ organizationId: ORG, data: null })
  }
  // His account is Super Admin of A, or of nothing: this company's document is read either way.
  for (const isSuperAdmin of [true, false]) {
    store.set('users/sam', account('sam', 'org-a', { isSuperAdmin }))
    unknown()
    await assert.rejects(useUserStore.getState().prepareChangeAccountType(sam, 'manager', ORG, []), /super admin/i)
    await assert.rejects(useUserStore.getState().setUserActive('sam', false, ORG, [sam]), /super admin cannot be deactivated/i)
    // The document cannot be read: refused with words, nothing stored.
    hidden.add(`organizations/${ORG}`)
    await assert.rejects(useUserStore.getState().prepareChangeAccountType(sam, 'manager', ORG, []), /could not be read/)
    await assert.rejects(useUserStore.getState().setUserActive('sam', false, ORG, [sam]), /could not be read/)
    hidden.delete(`organizations/${ORG}`)
  }
  assert.deepEqual(writes, [])
  // Ann made it: Sam is hers to turn off, once that is read.
  store.set(`organizations/${ORG}`, { creatorUserId: 'ann', members: MEMBERS })
  await useUserStore.getState().setUserActive('sam', false, ORG, [sam])
  assert.deepEqual(written(), [`update ${membership('sam')}`])
})

test('97: the level and something kept on the account in one save: both or neither', async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  refused.add('users/nia')
  const roster = useOrgUserStore.getState().rosterDocuments
  const opened = (await useUserStore.getState().getUser('nia')) as User
  const save = async (over: Partial<User>) => {
    const type = await useUserStore.getState().prepareChangeAccountType(opened, 'manager', ORG, roster)
    assert.ok(type.alongside, 'goes in the batch of the profile')
    const typed = useUserStore.getState().applyAccountType({ ...opened }, 'manager')
    const profile = await useUserStore.getState().prepareSaveUser({ ...typed, ...over }, ORG, undefined, { baseline: typed, alongside: type.alongside })
    assert.deepEqual(writes, [])
    await profile.commit()
  }
  await assert.rejects(save({ mobileNumber: '07700 900456' }))
  assert.deepEqual(writes, [])
  assert.equal((store.get(`organizations/${ORG}`)?.members as Data).nia, 'operative')
  await save({ firstName: 'Nina' })
  assert.equal(written().includes(`merge ${membership('nia')}`) && written().includes(`set organizations/${ORG}/memberNames/nia`), true)
  assert.equal(written().some((line) => line.endsWith(' users/nia')), false)
  // Everybody else's level is its own batch first, as before.
  const kim = (await useUserStore.getState().getUser('kim')) as User
  assert.equal((await useUserStore.getState().prepareChangeAccountType(kim, 'manager', ORG, roster)).alongside, undefined)
  const sam = (await useUserStore.getState().getUser('sam')) as User
  assert.equal((await useUserStore.getState().prepareChangeAccountType(sam, 'manager', ORG, roster)).alongside, undefined)
})

test('90: a refused Deactivate stores nothing and the status stays', async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  refused.add(membership('sam'))
  await assert.rejects(useUserStore.getState().setUserActive('sam', false, ORG, useOrgUserStore.getState().rosterDocuments))
  assert.deepEqual(writes, [])
  assert.equal((await useUserStore.getState().getUser('sam'))?.isActive, true)
})

test('89: a Super Admin of A who is an admin here can be turned off here; this company’s own cannot', async () => {
  const roster = [session('ann', ORG, { isSuperAdmin: true }), session('sam', 'org-a', { isSuperAdmin: true })]
  await useUserStore.getState().setUserActive('sam', false, ORG, roster)
  assert.deepEqual(written(), [`update ${membership('sam')}`])
  await assert.rejects(useUserStore.getState().setUserActive('ann', false, ORG, roster), /super admin cannot be deactivated/i)
  opens('sam', MEMBERS)
  await assert.rejects(useUserStore.getState().setUserActive('sam', false, ORG, roster), /super admin cannot be deactivated/i)
})

test("97: a change of level for an account that names no company goes on this company's list, never on the account", async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  const nia = (await useUserStore.getState().getUser('nia')) as User
  assert.deepEqual([nia.role, nia.isSuperAdmin], ['operative', false])
  const { commit, note } = await useUserStore.getState().prepareChangeAccountType(nia, 'manager', ORG, useOrgUserStore.getState().rosterDocuments)
  assert.deepEqual(writes, [])
  await commit()
  assert.deepEqual([written(), note], [[`update organizations/${ORG}`, `merge ${membership('nia')}`], null])
  assert.deepEqual([(fieldsOf(membership('nia'))[0]).role, store.get('users/nia')?.role], ['manager', 'admin'])
})

test("97: a saved name of such an account is this company's own; the level on the account is never sent back or changed", async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  refused.add('users/nia')
  const first = (await useUserStore.getState().getUser('nia')) as User
  await useUserStore.getState().saveUser({ ...first, firstName: 'Nina' }, ORG, undefined, { baseline: first })
  // Its name for them, and its own copies of the email and the rates, as for everybody.
  assert.ok(written().includes(`set organizations/${ORG}/memberNames/nia`))
  assert.deepEqual(written().filter((line) => !line.includes(` organizations/${ORG}/`)), [])
  // Without the copy the page opened: the level shown (this company's list) is no change to the one on the account.
  writes.length = 0
  await useUserStore.getState().saveUser((await useUserStore.getState().getUser('nia')) as User, ORG)
  assert.deepEqual(written().filter((line) => !line.includes(` organizations/${ORG}/`)), [])
  // What is kept on the account itself cannot be written by this company: refused whole, nothing half.
  writes.length = 0
  const opened = (await useUserStore.getState().getUser('nia')) as User
  await assert.rejects(useUserStore.getState().saveUser({ ...opened, firstName: 'Nora', mobileNumber: '07700 900456' }, ORG, undefined, { baseline: opened }))
  assert.deepEqual(writes, [])
  assert.equal(store.get(`organizations/${ORG}/memberNames/nia`)?.firstName, 'Nina')
})

test('somebody of this company is saved exactly as before', async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  const roster = useOrgUserStore.getState().rosterDocuments
  await useUserStore.getState().setUserActive('kim', false, ORG, roster)
  assert.deepEqual(written(), ['update users/kim', ...(store.has(membership('kim')) ? [`update ${membership('kim')}`] : [])])
  writes.length = 0
  const kim = (await useUserStore.getState().getUser('kim')) as User
  const { commit } = await useUserStore.getState().prepareChangeAccountType(kim, 'manager', ORG, roster)
  await commit()
  assert.deepEqual(written(), ['update users/kim', `update organizations/${ORG}`, `merge ${membership('kim')}`])
})
