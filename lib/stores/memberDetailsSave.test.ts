/**
 * Owner decision 26 Dec: every detail of a person but their email belongs to a company (`memberDetails`, rulebook §11).
 * What Edit user, the people list and My profile read and save for somebody whose own company is another one, and that a
 * person of the open company is read and saved as before (web's own stores on the in-memory Firestore).
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { User } from '../../types/index.ts'
import { FakeTimestamp, listened, listenerRefusals, listeners, loadWithFakeFirestore, refused, resetFirestore, signInAs, store, unreadable, writes } from '../testing/firestoreFake.ts'
import { displayTradeType, tradeTextOf } from '../staff/staffTradeTypes.ts'
import { MEMBER_DETAIL_FIELDS, MEMBER_DETAILS_NOT_LOADED_MESSAGE, memberDetailText } from '../canonical/index.ts'

type Data = Record<string, unknown>
const { useOrgUserStore } = loadWithFakeFirestore<typeof import('./siteAuditStore.ts')>('../stores/siteAuditStore.ts')
const { useOrganizationDocumentStore } = loadWithFakeFirestore<typeof import('./organizationDocumentStore.ts')>('../stores/organizationDocumentStore.ts')
const { sessionUserAfterDocument, useAuthStore } = loadWithFakeFirestore<typeof import('./authStore.ts')>('../stores/authStore.ts')
const { useUserStore } = loadWithFakeFirestore<typeof import('./userStore.ts')>('../stores/userStore.ts')
const { installMemberDetails } = loadWithFakeFirestore<typeof import('../staff/memberDetailsLive.ts')>('../staff/memberDetailsLive.ts')
const { saveOwnDetails } = loadWithFakeFirestore<typeof import('../staff/ownDetailsSave.ts')>('../staff/ownDetailsSave.ts')
const { invitationDetailsHere } = loadWithFakeFirestore<typeof import('../staff/invitationDetailsHere.ts')>('../staff/invitationDetailsHere.ts')
const { applyDeviceOrgMembership, writeWebActiveOrg } = loadWithFakeFirestore<typeof import('../orgMembership/webActiveOrg.ts')>('../orgMembership/webActiveOrg.ts')
const switches = loadWithFakeFirestore<typeof import('../access/securitySwitches.ts')>('../access/securitySwitches.ts')

/** The details on the account: what the person's own company set. */
const OF_ACCOUNT = {
  mobileNumber: '07700 900001', profilePhotoURL: 'https://f.test/a.jpg', profilePhotoUpdatedAt: new FakeTimestamp(Date.UTC(2026, 1, 1)),
  tradeTypePreset: 'Electrician', tradeTypeCustom: 'Alarms', employmentStartDate: '2020-01-06', annualLeaveEnabled: true, annualLeaveDaysPerYear: 33,
  annualLeaveYearStartMonth: 4, annualLeaveYearEndMonth: 3, annualLeaveCarriesOver: true, annualLeaveYearAllowance: 31, annualLeaveYearAllowanceKey: '2026-04', timesheetsEnabled: true,
}
/** What this company set. */
const OF_RECORD = {
  mobileNumber: '07700 900002', profilePhotoURL: 'https://f.test/b.jpg', profilePhotoUpdatedAt: new FakeTimestamp(Date.UTC(2026, 6, 1)),
  tradeTypePreset: 'Plumber', tradeTypeCustom: 'Boilers', employmentStartDate: '2026-09-01', annualLeaveEnabled: false, annualLeaveDaysPerYear: 12,
  annualLeaveYearStartMonth: 1, annualLeaveYearEndMonth: 12, annualLeaveCarriesOver: false, annualLeaveYearAllowance: 9, annualLeaveYearAllowanceKey: '2026-01', timesheetsEnabled: false,
}
const OF_A_THIRD = { mobileNumber: '07700 900003', tradeTypePreset: 'Painter', annualLeaveDaysPerYear: 3 }
const EDITS: Record<string, unknown> = {
  mobileNumber: '07700 900009', tradeTypePreset: 'Carpenter', tradeTypeCustom: 'Doors', employmentStartDate: '2026-10-05', annualLeaveEnabled: true, annualLeaveDaysPerYear: 21,
  annualLeaveYearStartMonth: 6, annualLeaveYearEndMonth: 5, annualLeaveCarriesOver: true, timesheetsEnabled: true,
}
const account = (id: string, organizationId: string, over: Data = {}): Data => ({
  email: `${id}@x.test`, firstName: id, surname: 'Lee', role: 'operative', operativeMode: true, materials: true, permissions: { operativeMode: true, materials: true }, isActive: true,
  passwordSet: true, createdAt: new FakeTimestamp(Date.UTC(2026, 0, 5)), updatedAt: new FakeTimestamp(Date.UTC(2026, 0, 5)), employmentType: 'self_employed', organizationId, ...over,
})
const asSaved = (value: unknown) => JSON.parse(JSON.stringify(value)) as Data
/** What a save wrote, but for the email claim, which every save of a person writes again. */
const written = () => writes.filter((write) => !write.path.includes('/userEmails/')).map((write) => `${write.op} ${write.path}`)
const listed = (id: string) => useOrgUserStore.getState().users.find((row) => row.id === id) as User
/** The details of a person as a screen holds them, times as numbers. */
const detailsOf = (user: User) => Object.fromEntries(MEMBER_DETAIL_FIELDS.map((field) => {
  const value = (user as unknown as Data)[field]
  return [field, value instanceof Date ? value.getTime() : value]
}))
const expected = (values: Data) => Object.fromEntries(MEMBER_DETAIL_FIELDS.map((field) => {
  const value = values[field]
  return [field, value instanceof FakeTimestamp ? value.toDate().getTime() : value]
}))
const NONE = expected({})

let round = 0
let ORG = ''
const record = () => `organizations/${ORG}/memberDetails/sam`
const membership = () => `users/sam/orgMemberships/${ORG}`
const open = (id: string) => useUserStore.getState().getUser(id, { payEditor: true }) as Promise<User>
const saveChange = async (opened: User, change: Data) => {
  writes.length = 0
  await useUserStore.getState().saveUser({ ...opened, ...change } as User, ORG, opened.email, { baseline: opened })
}

(globalThis as Data).window = globalThis
installMemberDetails()
beforeEach(() => {
  round += 1
  ORG = `org-b${round}`
  signInAs('ann')
  switches.setSecuritySwitchConfigForTests({ privatePay: false })
  useOrganizationDocumentStore.setState({ organizationId: '', data: null })
  resetFirestore({
    [`organizations/${ORG}`]: { creatorUserId: 'ann', members: { ann: 'admin', sam: 'operative', kim: 'operative' } },
    'users/ann': account('ann', ORG, { role: 'admin', isSuperAdmin: true, operativeMode: false, adminAccess: true, permissions: { adminAccess: true } }),
    'users/sam': account('sam', 'org-a', OF_ACCOUNT),
    [membership()]: { organizationId: ORG, role: 'operative', accountActive: true, operativeMode: true, materials: true, permissions: { operativeMode: true, materials: true } },
    [record()]: OF_RECORD,
    'organizations/org-c/memberDetails/sam': OF_A_THIRD,
    'organizations/org-a/memberDetails/sam': OF_A_THIRD,
    'users/kim': account('kim', ORG, OF_ACCOUNT),
    // Already there, so that no save has to add it.
    ...Object.fromEntries(['sam', 'kim'].map((id) => [`organizations/${ORG}/operativeProfiles/${id}`, { userId: id }])),
    // Left from a time when somebody else's company was theirs: never read for a person of this company.
    [`organizations/${ORG}/memberDetails/kim`]: OF_A_THIRD,
  })
  useAuthStore.setState({
    user: { id: 'ann', email: 'ann@x.test', firstName: 'Ann', surname: 'Roe', role: 'admin', isSuperAdmin: true, isActive: true, passwordSet: true, organizationId: ORG, permissions: { adminAccess: true }, formerUserIds: [] } as unknown as User,
    organization: { id: ORG, name: 'B' } as never,
  })
})

test('reading: this company’s own values for every detail, never those of the account or of any other company', async () => {
  const opened = await open('sam')
  assert.equal(opened.detailsHere, 'loaded')
  assert.deepEqual(detailsOf(opened), expected(OF_RECORD))
  // Nothing set here: every one of them is empty, except the timesheets switch, whose default goes by the employment type here.
  store.delete(record())
  const empty = await open('sam')
  assert.deepEqual({ ...detailsOf(empty), annualLeaveEnabled: undefined, timesheetsEnabled: undefined }, NONE)
  assert.equal(memberDetailText(empty.mobileNumber, empty.detailsHere!), 'Not set')
  assert.equal(tradeTextOf(empty), 'Not set')
})

test('reading: a record that could not be read says so, and shows nothing of the account', async () => {
  unreadable.add(record())
  const opened = await open('sam')
  assert.equal(opened.detailsHere, 'failed')
  assert.deepEqual(detailsOf(opened), NONE)
  assert.equal(tradeTextOf(opened), 'Not loaded')
  await assert.rejects(saveChange(opened, { mobileNumber: '07700 900009' }), { message: MEMBER_DETAILS_NOT_LOADED_MESSAGE })
  assert.deepEqual(writes, [])
})

test('saving: each detail goes on this company’s record alone, and the account keeps every value', async () => {
  const before = JSON.stringify(store.get('users/sam'))
  for (const [field, value] of Object.entries(EDITS)) {
    store.set(record(), { ...OF_RECORD })
    await saveChange(await open('sam'), { [field]: value })
    assert.deepEqual(written(), [`merge ${record()}`], field)
    const saved = store.get(record()) as Data
    assert.deepEqual({ ...asSaved(saved), updatedAt: undefined, updatedBy: undefined, updatedFrom: undefined }, { ...asSaved({ ...OF_RECORD, [field]: value }), updatedAt: undefined, updatedBy: undefined, updatedFrom: undefined }, field)
    assert.deepEqual([saved.updatedBy, saved.updatedFrom], ['ann', 'web'], field)
    assert.equal(detailsOf(await open('sam'))[field], value, `${field} when it is opened again`)
  }
  assert.equal(JSON.stringify(store.get('users/sam')), before)
  assert.deepEqual(store.get('organizations/org-a/memberDetails/sam'), OF_A_THIRD)
})

test('saving: the first detail makes the record, with nothing in it that nobody chose; an emptied one is "Not set" again', async () => {
  store.delete(record())
  await saveChange(await open('sam'), { mobileNumber: '07700 900009' })
  assert.deepEqual(Object.keys(store.get(record()) as Data).sort(), ['mobileNumber', 'updatedAt', 'updatedBy', 'updatedFrom'])
  await saveChange(await open('sam'), { mobileNumber: '', annualLeaveDaysPerYear: 20 })
  assert.equal((await open('sam')).mobileNumber, undefined)
  assert.equal(JSON.stringify(store.get('users/sam')).includes('07700 900001'), true)
})

test('saving: a toggle goes on the membership of this company, with the details in one save, and shows when opened again', async () => {
  const opened = await open('sam')
  assert.equal(opened.permissions.materials, true)
  const before = JSON.stringify(store.get('users/sam'))
  await saveChange(opened, { permissions: { ...opened.permissions, materials: false, siteAudit: true }, tradeTypePreset: 'Carpenter' })
  assert.deepEqual(written().sort(), [`merge ${record()}`, `update ${membership()}`].sort())
  const { materials, siteAudit } = (await open('sam')).permissions
  assert.deepEqual([materials, siteAudit], [false, true])
  assert.equal(JSON.stringify(store.get('users/sam')), before)
})

test('saving: one toggle on a membership with a role and nothing else keeps everything the role gave', async () => {
  const sessionOf = async () =>
    applyDeviceOrgMembership({ id: 'sam', email: 'sam@x.test', organizationId: 'org-a', role: 'operative', permissions: {} } as unknown as User, 'org-a', ORG, store.get(membership()) as Data, 'admin').permissions as unknown as Data
  store.set(membership(), { role: 'admin', status: 'active' })
  const before = await sessionOf()
  assert.equal(before.adminAccess, true)
  const opened = await open('sam')
  await saveChange(opened, { permissions: { ...opened.permissions, timesheetSelfSign: true } })
  assert.deepEqual(written(), [`update ${membership()}`])
  const after = await sessionOf()
  assert.deepEqual(Object.keys(before).filter((key) => before[key] === true && after[key] !== true), [])
  assert.equal(after.timesheetSelfSign, true)
  // From then on it holds toggles, and the next change writes that one alone.
  const again = await open('sam')
  await saveChange(again, { permissions: { ...again.permissions, timesheetSelfSign: false } })
  assert.deepEqual(Object.keys(writes[0].data as Data).filter((key) => key.startsWith('permissions')), ['permissions.timesheetSelfSign'])
})

test('saving: a refused record fails the save, and nothing is written, the account neither', async () => {
  const opened = await open('sam')
  refused.add(record())
  await assert.rejects(saveChange(opened, { mobileNumber: '07700 900009', firstName: 'Samuel' }), /refused/)
  assert.deepEqual(writes, [])
  assert.deepEqual(store.get(record()), OF_RECORD)
})

test('a person of this company: read from the account and saved on it alone, whatever a record says', async () => {
  const opened = await open('kim')
  assert.equal(opened.detailsHere, undefined)
  assert.deepEqual(detailsOf(opened), expected(OF_ACCOUNT))
  assert.equal(tradeTextOf(opened), displayTradeType(OF_ACCOUNT.tradeTypePreset, OF_ACCOUNT.tradeTypeCustom))
  unreadable.add(`organizations/${ORG}/memberDetails/kim`)
  refused.add(`organizations/${ORG}/memberDetails/kim`)
  assert.deepEqual(detailsOf(await open('kim')), expected(OF_ACCOUNT))
  for (const [field, value] of Object.entries({ ...EDITS, annualLeaveEnabled: false, annualLeaveCarriesOver: false, timesheetsEnabled: false })) {
    const now = await open('kim')
    await saveChange(now, { [field]: value })
    assert.deepEqual(written(), ['update users/kim'], field)
    const { updatedAt, updatedBy, updatedFrom, ...rest } = writes[0].data as Data
    assert.deepEqual([rest, updatedBy, updatedFrom, Boolean(updatedAt)], [{ [field]: value }, 'ann', 'web', true], field)
  }
})

test('the people list and the signed-in person: nothing until the records are heard, then this company’s own', async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  assert.equal(listed('sam').detailsHere, 'loading')
  assert.deepEqual(detailsOf(listed('sam')), NONE)
  assert.deepEqual([listed('kim').detailsHere, listed('kim').mobileNumber], [undefined, OF_ACCOUNT.mobileNumber])
  const heard = listeners.get(`organizations/${ORG}/memberDetails`)!
  const answer = (ids: string[], fromCache: boolean) => {
    const docs = ids.map((id) => ({ id, data: () => store.get(`organizations/${ORG}/memberDetails/${id}`) }))
    heard({ docs, docChanges: () => docs, metadata: { fromCache, hasPendingWrites: false } })
  }
  // What this browser kept is no answer: it can lack the record.
  answer([], true)
  assert.equal(listed('sam').detailsHere, 'loading')
  answer(['sam', 'kim'], false)
  assert.deepEqual(detailsOf(listed('sam')), expected(OF_RECORD))
  assert.deepEqual(detailsOf(listed('kim')), expected(OF_ACCOUNT))
  store.set(record(), { ...OF_RECORD, mobileNumber: '07700 900009' })
  answer(['sam'], false)
  assert.equal(listed('sam').mobileNumber, '07700 900009')
  // Signed in as the visitor: the same record.
  const { user } = useAuthStore.getState()
  useAuthStore.setState({ user: { ...user, id: 'sam', organizationId: ORG, homeOrganizationId: 'org-a', mobileNumber: OF_ACCOUNT.mobileNumber } as User })
  assert.equal(useAuthStore.getState().user?.mobileNumber, '07700 900009')
})

test('My profile: the own mobile number and photo go on the record in another company, on the account in the own one', async () => {
  const mine = (organizationId: string, homeOrganizationId: string) => ({ userId: 'sam', organizationId, homeOrganizationId })
  const before = JSON.stringify(store.get('users/sam'))
  await saveOwnDetails({ ...mine(ORG, 'org-a'), set: { mobileNumber: '07700 900009' } })
  await saveOwnDetails({ ...mine(ORG, 'org-a'), set: { profilePhotoURL: 'https://f.test/c.jpg' }, serverTimeFields: ['profilePhotoUpdatedAt'] })
  assert.deepEqual(writes.map(({ op, path, data }) => [op, path, Object.keys(data as Data).sort()]), [
    ['merge', record(), ['mobileNumber', 'updatedAt', 'updatedBy', 'updatedFrom']],
    ['merge', record(), ['profilePhotoURL', 'profilePhotoUpdatedAt', 'updatedAt', 'updatedBy', 'updatedFrom']],
  ])
  assert.equal(JSON.stringify(store.get('users/sam')), before)

  writes.length = 0
  await saveOwnDetails({ ...mine('org-a', 'org-a'), set: { mobileNumber: '07700 900009', firstName: 'Sam', surname: 'Lee' } })
  await saveOwnDetails({ ...mine('org-a', 'org-a'), set: { profilePhotoURL: 'https://f.test/c.jpg' }, serverTimeFields: ['profilePhotoUpdatedAt'] })
  assert.deepEqual(writes.map(({ op, path, data }) => [op, path, Object.keys(data as Data).sort()]), [
    ['update', 'users/sam', ['firstName', 'mobileNumber', 'surname', 'updatedAt', 'updatedBy', 'updatedFrom']],
    ['update', 'users/sam', ['profilePhotoURL', 'profilePhotoUpdatedAt', 'updatedAt', 'updatedBy', 'updatedFrom']],
  ])
})

test('another tab opens their own company: the signed-in person is the account’s own at once, nothing of this company stays', async () => {
  const kept = new Map<string, string>()
  const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value), removeItem: (key: string) => void kept.delete(key) } })
  try {
    const stored = { ...(store.get('users/sam') as Data), updatedAt: new FakeTimestamp(1_800_000_000_000) }
    const here = { ...(await open('sam')), organizationId: ORG, homeOrganizationId: 'org-a', updatedAt: new Date(1_800_000_000_000) } as User
    writeWebActiveOrg('sam', ORG)
    const same = sessionUserAfterDocument(here, stored)
    assert.deepEqual([same?.organizationId ?? ORG, detailsOf(same ?? here)], [ORG, expected(OF_RECORD)])
    writeWebActiveOrg('sam', 'org-a')
    const flipped = sessionUserAfterDocument(same ?? here, stored)!
    assert.equal(flipped.organizationId, 'org-a')
    assert.equal(flipped.detailsHere, undefined)
    assert.deepEqual(detailsOf(flipped), expected(OF_ACCOUNT))
  } finally {
    if (real) Object.defineProperty(globalThis, 'localStorage', real)
    else delete (globalThis as Data).localStorage
  }
})

test('a refused listener is started again by itself, later each time, and what it then hears is shown', async (t) => {
  await useOrgUserStore.getState().loadUsers(ORG)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const path = `organizations/${ORG}/memberDetails`
  const started = () => listened.filter((entry) => entry.path === path).length
  const refuse = () => listenerRefusals.get(path)!(new Error('Missing or insufficient permissions.'))
  assert.equal(started(), 1)
  refuse()
  assert.equal(listed('sam').detailsHere, 'failed')
  t.mock.timers.tick(1_999)
  assert.equal(started(), 1)
  t.mock.timers.tick(1)
  assert.equal(started(), 2)
  refuse()
  t.mock.timers.tick(2_000)
  assert.equal(started(), 2, 'twice as long the second time')
  t.mock.timers.tick(2_000)
  assert.equal(started(), 3)
  const docs = [{ id: 'sam', data: () => store.get(record()) }]
  listeners.get(path)!({ docs, docChanges: () => docs, metadata: { fromCache: false, hasPendingWrites: false } })
  assert.deepEqual([listed('sam').detailsHere, detailsOf(listed('sam'))], ['loaded', expected(OF_RECORD)])
  // Another company is opened while one is waiting: the old one is not asked again.
  refuse()
  useAuthStore.setState({ organization: { id: 'org-z', name: 'Z' } as never })
  t.mock.timers.tick(120_000)
  assert.equal(started(), 3)
})

test('what an admin typed about them on Add user is filled in on Edit user until an admin has saved details here', async () => {
  const TYPED = { mobileNumber: '07700 900004', tradeTypePreset: 'Roofer', annualLeaveEnabled: true, annualLeaveDaysPerYear: 18, annualLeaveYearStartMonth: 2, annualLeaveYearEndMonth: 1, timesheetsEnabled: true }
  const invite = (over: Data = {}) => {
    store.set('invitations/i-1', { organizationId: ORG, email: 'sam@x.test', firstName: 'Sam', role: 'operative', isUsed: true, ...TYPED, ...over })
    store.set(membership(), { ...store.get(membership()), invitationId: 'i-1' })
  }
  invite()
  const offered = async (id = 'sam') => invitationDetailsHere(ORG, await open(id))
  assert.equal(await offered(), null, 'this company has its own details already')
  assert.equal(await offered('kim'), null, 'nobody of this company')

  // Their own number, which they set here themselves, stays theirs.
  store.set(record(), { mobileNumber: '07700 900005', updatedBy: 'sam' })
  const { mobileNumber: _theirs, ...others } = TYPED
  const offer = await offered()
  assert.equal(offer && 'mobileNumber' in offer, false)
  assert.deepEqual({ ...offer, annualLeaveEnabled: true, timesheetsEnabled: true }, others)

  store.delete(record())
  const opened = await open('sam')
  const details = await invitationDetailsHere(ORG, opened)
  // What an account with nothing set reads as already is not offered again.
  assert.deepEqual({ ...details, annualLeaveEnabled: true, timesheetsEnabled: true }, TYPED)
  await saveChange(opened, details as Data)
  assert.deepEqual(written(), [`merge ${record()}`])
  assert.deepEqual(detailsOf(await open('sam')), expected(TYPED))
  assert.equal(await offered(), null)

  store.delete(record())
  invite({ organizationId: 'org-c' })
  assert.equal(await offered(), null, 'the invitation of another company')
  invite()
  unreadable.add(record())
  assert.equal(await offered(), null, 'not while the record could not be read')
})

test('a staff save here reaches their own Operatives entry by its link or by an email this company gave them, with what this company keeps', async () => {
  const PAY = { payBasis: 'day', dayRate: 150 }
  const entries: Record<string, { row: Data; claim?: string; reached: boolean }> = {
    'linked to them, on another email': { row: { linkedUserId: 'sam', email: 'site@b.test' }, reached: true },
    'linked to them, with no email': { row: { linkedUserId: 'sam', email: '' }, reached: true },
    'on an email this company gave them': { row: { email: 'site@b.test' }, claim: 'sam', reached: true },
    'on the email of their account': { row: { email: 'sam@x.test' }, reached: true },
    'linked to them, on the email of their account': { row: { linkedUserId: 'sam', email: 'sam@x.test' }, reached: true },
    'linked to them, on an email that is somebody else’s here': { row: { linkedUserId: 'sam', email: 'kim@x.test' }, claim: 'kim', reached: false },
    'linked to somebody else, on their email': { row: { linkedUserId: 'kim', email: 'sam@x.test' }, reached: false },
    'nothing of theirs': { row: { email: 'site@b.test' }, reached: false },
  }
  const path = `organizations/${ORG}/operatives/op`
  const account = JSON.stringify(store.get('users/sam'))
  for (const [name, { row, claim, reached }] of Object.entries(entries)) {
    const before = { firstName: 'S', lastName: 'L', name: 'S L', phone: '1', isActive: true, ...PAY, ...row }
    store.set(path, before)
    const claimed = `organizations/${ORG}/userEmails/${String(row.email)}`
    if (claim) store.set(claimed, { userId: claim })
    await useOrgUserStore.getState().loadUsers(ORG, { force: true })
    const saved = async (user: User, actor: 'staff' | 'self') => {
      store.set(path, before)
      await useUserStore.getState().syncLinkedOperative(ORG, user, [{ id: 'op', ...row, isActive: true }] as never, { actor, roster: useOrgUserStore.getState().rosterDocuments })
      return store.get(path) as Data
    }
    const opened = await open('sam')
    const { firstName, phone, tradeTypePreset, tradeTypeCustom, email, payBasis, dayRate, isActive } = await saved(opened, 'staff')
    assert.deepEqual([firstName, phone, tradeTypePreset, tradeTypeCustom], reached ? ['sam', OF_RECORD.mobileNumber, OF_RECORD.tradeTypePreset, OF_RECORD.tradeTypeCustom] : ['S', '1', undefined, undefined], name)
    assert.deepEqual({ email, payBasis, dayRate, isActive }, { email: row.email || 'sam@x.test', ...PAY, isActive: true }, `${name}: its own email when it has one, its own pay and status`)
    // Given as their account says it: none of that goes on the entry.
    const { detailsHere: _read, ...asStored } = { ...opened, mobileNumber: OF_ACCOUNT.mobileNumber, tradeTypePreset: OF_ACCOUNT.tradeTypePreset, tradeTypeCustom: OF_ACCOUNT.tradeTypeCustom }
    assert.doesNotMatch(JSON.stringify(await saved(asStored as User, 'staff')), /900001|Electrician|Alarms/, name)
    // Their own save is not asked about as somebody of this company: as before, the security rules decide that one.
    signInAs('sam')
    assert.equal((await saved(opened, 'self')).firstName, 'S', `${name}: their own save`)
    signInAs('ann')
    if (claim) store.delete(claimed)
  }
  assert.equal(JSON.stringify(store.get('users/sam')), account)
})
