/**
 * Rulebook 1.195.0 §11: what an invitation says of somebody of another company is filled in on Edit user and is saved by
 * Save alone. Every way to press on or leave the page, with web's own stores and the page's own two copies
 * (`editUserCopies`) on the in-memory Firestore; and the level of somebody whose membership here names none.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import type { User } from '../../types/index.ts'
import { COMPANY_DETAILS_UNREAD_MESSAGE, MEMBER_DETAILS_NOT_LOADED_MESSAGE } from '../canonical/index.ts'
import { FakeTimestamp, loadWithFakeFirestore, refused, resetFirestore, signInAs, store, unreadable, writes } from '../testing/firestoreFake.ts'

type Data = Record<string, unknown>
const { useOrgUserStore } = loadWithFakeFirestore<typeof import('./siteAuditStore.ts')>('../stores/siteAuditStore.ts')
const { useOrganizationDocumentStore } = loadWithFakeFirestore<typeof import('./organizationDocumentStore.ts')>('../stores/organizationDocumentStore.ts')
const { useAuthStore } = loadWithFakeFirestore<typeof import('./authStore.ts')>('../stores/authStore.ts')
const { useUserStore } = loadWithFakeFirestore<typeof import('./userStore.ts')>('../stores/userStore.ts')
const { invitationDetailsHere, setHereSinceOpened } = loadWithFakeFirestore<typeof import('../staff/invitationDetailsHere.ts')>('../staff/invitationDetailsHere.ts')
const { onBothCopies, untouchedFromInvitation } = loadWithFakeFirestore<typeof import('../staff/editUserCopies.ts')>('../staff/editUserCopies.ts')
const { applyAccountTypeChange } = loadWithFakeFirestore<typeof import('../staff/accountTypeChange.ts')>('../staff/accountTypeChange.ts')
const { applyDeviceOrgMembership } = loadWithFakeFirestore<typeof import('../orgMembership/webActiveOrg.ts')>('../orgMembership/webActiveOrg.ts')
const switches = loadWithFakeFirestore<typeof import('../access/securitySwitches.ts')>('../access/securitySwitches.ts')

const ORG = 'org-b'
const RECORD = `organizations/${ORG}/memberDetails/sam`
const MEMBERSHIP = `users/sam/orgMemberships/${ORG}`
const ENTRY = `organizations/${ORG}/operatives/op`
const TYPED = { mobileNumber: 'TYPED-1', tradeTypePreset: 'Roofer', annualLeaveEnabled: false, annualLeaveDaysPerYear: 18, annualLeaveYearStartMonth: 2, annualLeaveYearEndMonth: 1, timesheetsEnabled: false }
const TOGGLES = { operativeMode: true, materials: true }

beforeEach(() => {
  signInAs('ann')
  switches.setSecuritySwitchConfigForTests({ privatePay: false })
  const at = new FakeTimestamp(Date.UTC(2026, 0, 5))
  const account = (id: string, organizationId: string, over: Data): Data => ({ email: `${id}@x.test`, firstName: id, surname: 'Lee', isActive: true, passwordSet: true, createdAt: at, updatedAt: at, organizationId, ...over })
  resetFirestore({
    [`organizations/${ORG}`]: { creatorUserId: 'ann', members: { ann: 'admin', sam: 'operative' } },
    'users/ann': account('ann', ORG, { role: 'admin', isSuperAdmin: true, adminAccess: true, permissions: { adminAccess: true } }),
    'users/sam': account('sam', 'org-a', { role: 'operative', ...TOGGLES, permissions: TOGGLES, mobileNumber: 'HOME-1', employmentType: 'self_employed' }),
    [MEMBERSHIP]: { organizationId: ORG, role: 'operative', accountActive: true, permissions: TOGGLES, invitationId: 'i-1' },
    'invitations/i-1': { organizationId: ORG, email: 'sam@x.test', role: 'operative', isUsed: true, ...TYPED },
    [ENTRY]: { linkedUserId: 'sam', email: 'sam@x.test', firstName: 'sam', lastName: 'Lee', name: 'sam Lee', phone: 'NEWER-9', isActive: true },
    [`organizations/${ORG}/operativeProfiles/sam`]: { userId: 'sam' },
  })
  // As the open company's document says it, so its list is at hand.
  useOrganizationDocumentStore.setState({ organizationId: ORG, data: store.get(`organizations/${ORG}`) as never })
  useAuthStore.setState({
    user: { id: 'ann', email: 'ann@x.test', firstName: 'Ann', surname: 'Roe', role: 'admin', isSuperAdmin: true, isActive: true, passwordSet: true, organizationId: ORG, permissions: { adminAccess: true }, formerUserIds: [] } as unknown as User,
    organization: { id: ORG, name: 'B' } as never,
  })
})

const users = () => useUserStore.getState()
const list = (role: string) => {
  const data = { creatorUserId: 'ann', members: { ann: 'admin', sam: role } }
  store.set(`organizations/${ORG}`, data)
  useOrganizationDocumentStore.setState({ organizationId: ORG, data: data as never })
}

/** Edit user without its screen: what each button does with the two copies, as `EditUserProfile` does it. */
async function openPage() {
  const stored = (await users().getUser('sam', { payEditor: true })) as User
  let filledIn = await invitationDetailsHere(ORG, stored)
  let copies = { form: { ...stored, ...filledIn } as User, stored }
  const operatives = [{ id: 'op', linkedUserId: 'sam', email: 'sam@x.test', isActive: true }] as never
  await useOrgUserStore.getState().loadUsers(ORG, { force: true })
  const roster = useOrgUserStore.getState().rosterDocuments
  const copyToEntry = (user: User, more: Data) => users().syncLinkedOperative(ORG, user, operatives, { actor: 'staff', roster, previousEmail: copies.stored.email, ...more })
  return {
    get form() { return copies.form },
    get note() { return Object.keys(untouchedFromInvitation(filledIn, copies.form)).length > 0 },
    type(change: Partial<User>) { copies = { ...copies, form: { ...copies.form, ...change } } },
    async setActive(isActive: boolean) {
      const both = onBothCopies(copies, (user) => ({ ...user, isActive }))
      await users().setUserActive('sam', isActive, ORG, roster)
      await copyToEntry(both.stored, { activeHere: isActive })
      copies = both
    },
    async makeAdmin() {
      const both = onBothCopies(copies, (user) => applyAccountTypeChange(user, 'admin'))
      const plan = await users().prepareChangeAccountType(copies.stored, 'admin', ORG, roster, both.stored.permissions)
      await plan.commit()
      await users().saveUser(both.stored, ORG, copies.stored.email, { baseline: both.stored })
      copies = both
    },
    async save(accountType?: 'manager' | 'admin') {
      if (accountType) {
        const typed = onBothCopies(copies, (user) => applyAccountTypeChange(user, accountType))
        const plan = await users().prepareChangeAccountType(copies.form, accountType, ORG, roster, typed.form.permissions)
        await plan.commit()
        copies = typed
      }
      const since = await setHereSinceOpened(ORG, filledIn, copies)
      const form = { ...copies.form, ...since.form }
      await users().saveUser(form, ORG, copies.stored.email, { baseline: { ...copies.stored, ...since.stored } })
      await copyToEntry(form, { previousMobile: copies.stored.mobileNumber })
      copies = { form, stored: form }
      filledIn = null
    },
  }
}
type Page = Awaited<ReturnType<typeof openPage>>
/** The record without who wrote it and when. */
const onRecord = () => {
  const { updatedAt: _at, updatedBy: _by, updatedFrom: _from, ...details } = store.get(RECORD) ?? {}
  return details
}
const nothingSaved = (page: Page, way: string) => {
  assert.equal(store.has(RECORD), false, `${way}: nothing on the record`)
  assert.doesNotMatch(JSON.stringify([store.get(ENTRY), store.get('users/sam'), writes]), /TYPED-1|Roofer/, `${way}: nothing of the invitation is written`)
  assert.equal((store.get(ENTRY) as Data).phone, 'NEWER-9', way)
  assert.equal(page.note, true, `${way}: the note stays`)
  assert.equal(page.form.mobileNumber, 'TYPED-1', `${way}: the form stays filled in`)
}

const WAYS: Record<string, (page: Page) => Promise<void>> = {
  'left at once': async () => undefined,
  Deactivate: (page) => page.setActive(false),
  Reactivate: async (page) => {
    await page.setActive(false)
    await page.setActive(true)
  },
  'Make admin': (page) => page.makeAdmin(),
  'Make admin, then Deactivate': async (page) => {
    await page.makeAdmin()
    await page.setActive(false)
  },
  'a refused Save': async (page) => {
    refused.add(RECORD)
    await assert.rejects(page.save(), /refused/)
    refused.clear()
  },
  'a Save while the record could not be read': async (page) => {
    unreadable.add(RECORD)
    await assert.rejects(page.save(), { message: MEMBER_DETAILS_NOT_LOADED_MESSAGE })
    unreadable.clear()
  },
}
for (const [way, press] of Object.entries(WAYS)) {
  test(`filled in from the invitation, ${way}: nothing of it is saved and the note stays, until Save saves all of it`, async () => {
    const page = await openPage()
    assert.equal(page.note, true)
    writes.length = 0
    await press(page)
    nothingSaved(page, way)
    // Opened again it is filled in again; and Save, on the page as it was left, saves it.
    assert.equal((await openPage()).note, true, `${way}: opened again`)
    await page.save()
    assert.deepEqual(onRecord(), TYPED, way)
    assert.equal(page.note, false, `${way}: the note is gone`)
    assert.equal((store.get(ENTRY) as Data).phone, 'TYPED-1', way)
    assert.equal((await openPage()).note, false)
  })
}

test('Save with one toggle, one detail typed over or another user type saves the rest of the invitation with it', async () => {
  const changes: Array<[string, Partial<User>, Data, 'manager'?]> = [
    ['one toggle', { permissions: { ...TOGGLES, siteAudit: true } as never }, TYPED],
    ['one detail typed over', { mobileNumber: 'ADMIN-1' }, { ...TYPED, mobileNumber: 'ADMIN-1' }],
    ['another user type', {}, TYPED, 'manager'],
  ]
  for (const [name, change, saved, accountType] of changes) {
    store.delete(RECORD)
    const page = await openPage()
    page.type(change)
    assert.equal(page.note, true, name)
    await page.save(accountType)
    assert.deepEqual([onRecord(), page.note], [saved, false], name)
  }
})

test('Save leaves what somebody else saved here since the page was opened, but for what the admin typed', async () => {
  const COLLEAGUE = { mobileNumber: 'NEWER-9', tradeTypePreset: 'Joiner', annualLeaveDaysPerYear: 20, timesheetsEnabled: false }
  const page = await openPage()
  store.set(RECORD, COLLEAGUE)
  // On, as it was when the page was opened with nothing set here: still what the admin chose, over the other save.
  page.type({ timesheetsEnabled: true })
  await page.save()
  assert.deepEqual(onRecord(), { ...COLLEAGUE, timesheetsEnabled: true })
  assert.deepEqual([page.form.mobileNumber, page.form.tradeTypePreset, page.form.annualLeaveDaysPerYear, page.form.annualLeaveYearStartMonth, page.note], ['NEWER-9', 'Joiner', 20, undefined, false], 'and the page shows it')
  assert.equal((store.get(ENTRY) as Data).phone, 'NEWER-9')

  store.delete(RECORD)
  const typing = await openPage()
  store.set(RECORD, COLLEAGUE)
  typing.type({ mobileNumber: 'ADMIN-1' })
  await typing.save()
  assert.deepEqual(onRecord(), { ...COLLEAGUE, mobileNumber: 'ADMIN-1' })

  // Their own number, set by themselves in the meantime, stays theirs; the rest of the invitation still counts.
  store.delete(RECORD)
  const own = await openPage()
  store.set(RECORD, { mobileNumber: 'OWN-1' })
  await own.save()
  assert.deepEqual(onRecord(), { ...TYPED, mobileNumber: 'OWN-1' })
})

test('the page saves the stored copy when it is not Save that is pressed', () => {
  const page = readFileSync(new URL('../../components/users/EditUserProfile.tsx', import.meta.url), 'utf8')
  const part = (from: string, to: string) => page.slice(page.indexOf(from), page.indexOf(to))
  const active = part('const handleToggleActive', 'const handleDelete')
  assert.match(active, /syncLinkedOperative\(orgId, nextStored,/)
  assert.deepEqual([...active.matchAll(/setBaseline\(profileSnapshot\((\w+),/g)].map((match) => match[1]), ['nextStored', 'storedBefore'])
  const type = part('const persistAccountType', 'if (loading) return')
  assert.match(type, /prepareChangeAccountType\(storedBefore, accountType, orgId, rosterDocs, nextStored\.permissions\)/)
  assert.match(type, /saveUser\(nextStored, orgId, storedBefore\.email, \{ baseline: nextStored \}\)/)
  assert.deepEqual([...type.matchAll(/setBaseline\(profileSnapshot\((\w+),/g)].map((match) => match[1]), ['storedBefore', 'nextStored'])
  assert.match(type, /savedUser\.current = nextStored/)
  const save = part('const handleSave', 'const handlePasswordReset')
  const [again, plan] = ['await setHereSinceOpened(organization.id, filledIn, { form: toSave,', 'await prepareSaveUser(toSave,'].map((call) => save.indexOf(call))
  assert.ok(again > 0 && again < plan)
  // Saved: nothing is left to save; refused, also later: what was filled in is unsaved again.
  assert.match(save, /const restoreBeforeSave = \(\) => \{[\s\S]*?setTarget\(previous\)\n\s+setFilledIn\(filledIn\)/)
  assert.match(save, /savedUser\.current = toSave\n[\s\S]*?setTarget\(toSave\)\n\s+setFilledIn\(null\)/)
})

const sessionOf = (listed: string) =>
  applyDeviceOrgMembership({ id: 'sam', email: 'sam@x.test', organizationId: 'org-a', role: 'operative', permissions: {} } as unknown as User, 'org-a', ORG, store.get(MEMBERSHIP) as Data, listed)

test('an admin on the company’s list whose membership names no level is one on Edit user, and stays one after one toggle', async () => {
  for (const role of [undefined, 'member']) {
    list('admin')
    store.set(MEMBERSHIP, { organizationId: ORG, status: 'active', accountActive: true, ...(role ? { role } : {}) })
    const opened = (await users().getUser('sam', { payEditor: true })) as User
    assert.deepEqual([opened.role, opened.permissions.adminAccess, sessionOf('admin').role], ['admin', true, 'admin'], String(role))
    await users().saveUser({ ...opened, permissions: { ...opened.permissions, timesheetSelfSign: true } }, ORG, opened.email, { baseline: opened })
    assert.equal((store.get(MEMBERSHIP) as Data).role, 'admin', String(role))
    const after = sessionOf('admin')
    const { adminAccess, projects, weeklyReports, timesheetSelfSign } = after.permissions
    assert.deepEqual([after.role, adminAccess, projects, weeklyReports, timesheetSelfSign], ['admin', true, true, true, true], String(role))
  }
})

test('a toggle is not saved from a page that shows another level than the list has by now', async () => {
  store.set(MEMBERSHIP, { organizationId: ORG, role: 'member', status: 'active' })
  const opened = (await users().getUser('sam', { payEditor: true })) as User
  assert.equal(opened.role, 'operative')
  list('admin')
  writes.length = 0
  await assert.rejects(users().saveUser({ ...opened, permissions: { ...opened.permissions, siteAudit: false } }, ORG, opened.email, { baseline: opened }), { message: COMPANY_DETAILS_UNREAD_MESSAGE })
  assert.deepEqual(writes, [])
})

test('a membership and a list that both name no level: one toggle writes that toggle alone', async () => {
  list('member')
  store.set(MEMBERSHIP, { organizationId: ORG, role: 'member', status: 'active' })
  const opened = (await users().getUser('sam', { payEditor: true })) as User
  await users().saveUser({ ...opened, permissions: { ...opened.permissions, projects: true } }, ORG, opened.email, { baseline: opened })
  const { role, permissions } = store.get(MEMBERSHIP) as Data
  assert.deepEqual([role, permissions], ['member', { projects: true }])
})

test('an admin with a role and nothing else keeps every right after Deactivate and Reactivate', async () => {
  list('admin')
  store.set(MEMBERSHIP, { organizationId: ORG, role: 'admin', status: 'active' })
  const before = sessionOf('admin').permissions
  assert.deepEqual([before.adminAccess, before.projects, before.weeklyReports], [true, true, true])
  const page = await openPage()
  await page.setActive(false)
  assert.equal(sessionOf('admin').isActive, false)
  await page.setActive(true)
  assert.equal((store.get(MEMBERSHIP) as Data).accountActive, true)
  assert.deepEqual([sessionOf('admin').isActive, sessionOf('admin').permissions], [true, before])
})
