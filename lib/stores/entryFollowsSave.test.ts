/**
 * After a save on Edit user the person's Operatives entry follows it: with what the page changed, and with what is stored now
 * of everything else. The page may have been open while a colleague saved a new phone or trade, and the entry has it already.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { beforeEach, test } from 'node:test'
import type { User } from '../../types/index.ts'
import { FakeTimestamp, loadWithFakeFirestore, resetFirestore, signInAs, store } from '../testing/firestoreFake.ts'

type Data = Record<string, unknown>
const { useOrgUserStore } = loadWithFakeFirestore<typeof import('./siteAuditStore.ts')>('../stores/siteAuditStore.ts')
const { useOrganizationDocumentStore } = loadWithFakeFirestore<typeof import('./organizationDocumentStore.ts')>('../stores/organizationDocumentStore.ts')
const { useAuthStore } = loadWithFakeFirestore<typeof import('./authStore.ts')>('../stores/authStore.ts')
const { useUserStore } = loadWithFakeFirestore<typeof import('./userStore.ts')>('../stores/userStore.ts')
const switches = loadWithFakeFirestore<typeof import('../access/securitySwitches.ts')>('../access/securitySwitches.ts')

const ORG = 'org-b'
const ENTRY = `organizations/${ORG}/operatives/op`
const users = () => useUserStore.getState()

beforeEach(() => {
  signInAs('ann')
  switches.setSecuritySwitchConfigForTests({ privatePay: false })
  const at = new FakeTimestamp(Date.UTC(2026, 0, 5))
  const account = (id: string, over: Data): Data => ({ email: `${id}@x.test`, firstName: id, surname: 'Lee', isActive: true, passwordSet: true, createdAt: at, updatedAt: at, organizationId: ORG, ...over })
  resetFirestore({
    [`organizations/${ORG}`]: { creatorUserId: 'ann', members: { ann: 'admin', sam: 'operative' } },
    'users/ann': account('ann', { role: 'admin', isSuperAdmin: true, adminAccess: true, permissions: { adminAccess: true } }),
    'users/sam': account('sam', { role: 'operative', operativeMode: true, permissions: { operativeMode: true }, mobileNumber: '111', tradeTypePreset: 'Plumber', payBasis: 'day', dayRate: 200 }),
    [ENTRY]: { linkedUserId: 'sam', email: 'sam@x.test', firstName: 'sam', lastName: 'Lee', name: 'sam Lee', phone: '111', tradeTypePreset: 'Plumber', payBasis: 'day', dayRate: 200, isActive: true },
  })
  useOrganizationDocumentStore.setState({ organizationId: ORG, data: store.get(`organizations/${ORG}`) as never })
  useAuthStore.setState({
    user: { id: 'ann', email: 'ann@x.test', firstName: 'Ann', surname: 'Roe', role: 'admin', isSuperAdmin: true, isActive: true, passwordSet: true, organizationId: ORG, permissions: { adminAccess: true }, formerUserIds: [] } as unknown as User,
    organization: { id: ORG, name: 'B' } as never,
  })
})

/** The page is opened, a colleague saves `meanwhile` on another device (account and entry), then Save is pressed here. */
async function save(change: Partial<User>, meanwhile: { account: Data; entry: Data }) {
  const opened = (await users().getUser('sam', { payEditor: true })) as User
  store.set('users/sam', { ...(store.get('users/sam') as Data), ...meanwhile.account })
  store.set(ENTRY, { ...(store.get(ENTRY) as Data), ...meanwhile.entry })
  const page = { ...opened, ...change } as User
  await useOrgUserStore.getState().loadUsers(ORG, { force: true })
  await users().saveUser(page, ORG, opened.email, { baseline: opened })
  await users().syncLinkedOperative(ORG, page, [{ id: 'op', linkedUserId: 'sam', email: 'sam@x.test', isActive: true }] as never, {
    actor: 'staff', roster: useOrgUserStore.getState().rosterDocuments, previousEmail: opened.email, previousMobile: opened.mobileNumber, opened,
  })
  return { account: store.get('users/sam') as Data, entry: store.get(ENTRY) as Data }
}

test('the entry keeps what a colleague saved while the page was open', async () => {
  const theirs = { mobileNumber: '222', tradeTypePreset: 'Electrician', isActive: false, dayRate: 250 }
  const { account, entry } = await save({ firstName: 'Samuel' }, { account: theirs, entry: { phone: '222', tradeTypePreset: 'Electrician', isActive: false, dayRate: 250 } })
  assert.deepEqual([account.firstName, account.mobileNumber, account.tradeTypePreset, account.isActive, account.dayRate], ['Samuel', '222', 'Electrician', false, 250])
  assert.deepEqual([entry.firstName, entry.phone, entry.tradeTypePreset, entry.isActive, entry.dayRate], ['Samuel', '222', 'Electrician', false, 250])
})

test('what the page changed goes on the entry, and an entry left behind is put right', async () => {
  const { entry } = await save({ mobileNumber: '333', dayRate: 300 }, { account: { mobileNumber: '222', surname: 'Hill' }, entry: {} })
  assert.deepEqual([entry.phone, entry.dayRate, entry.lastName], ['333', 300, 'Hill'])
})

test('a box changed and changed back is not sent', async () => {
  const { account, entry } = await save({ mobileNumber: '333', ...{ mobileNumber: '111' }, surname: 'Hill' }, { account: { mobileNumber: '222' }, entry: { phone: '222' } })
  assert.deepEqual([account.mobileNumber, entry.phone, entry.lastName], ['222', '222', 'Hill'])
})

test('Edit user gives the copy it was opened with, on Save and on Deactivate', () => {
  const source = readFileSync(new URL('../../components/users/EditUserProfile.tsx', import.meta.url), 'utf8')
  const calls = source.split('\n').filter((line) => line.includes('syncLinkedOperative(') && line.includes("actor: 'staff'"))
  assert.equal(calls.length, 2)
  for (const call of calls) assert.match(call, /opened: storedBefore/)
})
