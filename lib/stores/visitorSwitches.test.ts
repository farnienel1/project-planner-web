/**
 * Somebody whose own company is another one, on this company's people list (web's own store on the in-memory Firestore):
 * their switches here are the ones of this company (their membership here), on the first load and live, and never the ones
 * of the other company. Timesheet self-sign on here: the finished sheet waits for nobody, for colleagues too.
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import type { User } from '../../types/index.ts'
import { FakeTimestamp, listeners, loadWithFakeFirestore, resetFirestore, signInAs, store } from '../testing/firestoreFake.ts'

type Data = Record<string, unknown>
const { useOrgUserStore } = loadWithFakeFirestore<typeof import('./siteAuditStore.ts')>('../stores/siteAuditStore.ts')
const { useAuthStore } = loadWithFakeFirestore<typeof import('./authStore.ts')>('../stores/authStore.ts')
const { useUserStore } = loadWithFakeFirestore<typeof import('./userStore.ts')>('../stores/userStore.ts')
const { useOrganizationDocumentStore } = loadWithFakeFirestore<typeof import('./organizationDocumentStore.ts')>('../stores/organizationDocumentStore.ts')
const { permissionLevelOf } = loadWithFakeFirestore<typeof import('../canonical/index.ts')>('../canonical/index.ts')
const { userTimesheetQueueRows } = loadWithFakeFirestore<typeof import('../timesheets/timesheetQueue.ts')>('../timesheets/timesheetQueue.ts')
const { emptyTimesheetDraft } = loadWithFakeFirestore<typeof import('../timesheets/timesheetDraft.ts')>('../timesheets/timesheetDraft.ts')
const { DEFAULT_INVOICING } = loadWithFakeFirestore<typeof import('../settings/organizationSettings.ts')>('../settings/organizationSettings.ts')

const day = new FakeTimestamp(Date.UTC(2026, 0, 5))
const account = (id: string, organizationId: string, permissions: Data): Data => ({
  email: `${id}@x.test`, firstName: id, surname: 'Lee', role: 'admin', isActive: true, passwordSet: true, createdAt: day, updatedAt: day,
  employmentType: 'self_employed', organizationId, permissions, ...permissions,
})
const admin = (selfSign: boolean): Data => ({ adminAccess: true, timesheetSelfSign: selfSign, annualLeaveSelfBook: selfSign })
const membership = (selfSign: boolean): Data => ({ role: 'admin', status: 'active', permissions: admin(selfSign) })

let round = 0
let ORG = ''
const membershipOf = (id: string) => `users/${id}/orgMemberships/${ORG}`
const listed = (id: string) => useOrgUserStore.getState().users.find((row) => row.id === id) as User
const switchesOf = (id: string) => [listed(id).permissions.timesheetSelfSign, listed(id).permissions.annualLeaveSelfBook]
const hears = (path: string) =>
  listeners.get(path)!({ id: path.split('/').pop(), exists: () => store.has(path), data: () => store.get(path), metadata: { fromCache: false, hasPendingWrites: false } })
/** What another admin sees: the bucket of each finished (signed, not counter-signed) sheet. */
const buckets = (ids: string[]) => {
  const users = useOrgUserStore.getState().users
  const sheets = ids.map((id) => ({
    userId: id, documentId: `${id}-1`, weekStart: new Date('2026-11-01T00:00:00Z'), endDayKey: '2026-11-15',
    draft: { ...emptyTimesheetDraft(), operativeSignedAt: new Date('2026-11-15T09:00:00Z'), operativeSignedByName: id, operativeSignatureImageBase64: 'x' },
  }))
  const rows = userTimesheetQueueRows({ viewer: listed('ann'), users, sheets: sheets as never, invoicing: DEFAULT_INVOICING, timeZone: 'Europe/London' })
  return Object.fromEntries(rows.map((row) => [row.member.id, row.bucket]))
}

beforeEach(() => {
  round += 1
  ORG = `org-sw${round}`
  ;(globalThis as Data).window = globalThis
  useAuthStore.setState({ user: null, organization: null })
  signInAs('ann')
  useAuthStore.setState({ user: { id: 'ann', email: 'ann@x.test', firstName: 'Ann', surname: 'Roe', role: 'admin', isSuperAdmin: true, isActive: true, passwordSet: true, organizationId: ORG, permissions: { adminAccess: true } } as never, organization: { id: ORG, name: 'B' } as never })
  useOrganizationDocumentStore.setState({ organizationId: '', data: null })
  resetFirestore({
    [`organizations/${ORG}`]: { creatorUserId: 'ann', members: { ann: 'admin', her: 'admin', his: 'admin', new: 'admin', kim: 'admin' } },
    'users/ann': { ...account('ann', ORG, admin(false)), isSuperAdmin: true },
    // On here and off in her own company; off here and on in his own; on in their own and no switch chosen here.
    'users/her': account('her', 'org-a', admin(false)),
    [membershipOf('her')]: membership(true),
    'users/his': account('his', 'org-a', admin(true)),
    [membershipOf('his')]: membership(false),
    'users/new': account('new', 'org-a', admin(true)),
    // On an Operatives entry only, not on this company's list, with no membership.
    'users/zed': account('zed', 'org-a', admin(true)),
    [`organizations/${ORG}/operatives/row-zed`]: { userId: 'zed', email: 'zed@x.test', name: 'Zed', isActive: true },
    // One company: the account says it.
    'users/kim': account('kim', ORG, admin(true)),
    'users/lou': account('lou', ORG, admin(false)),
  })
})

test('the list has the switches of this company, and a finished sheet waits only for who is counter-signed here', async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  assert.deepEqual(['her', 'his', 'new', 'zed', 'kim', 'lou'].map(switchesOf), [[true, true], [false, false], [false, false], [false, false], [true, true], [false, false]])
  assert.deepEqual(buckets(['her', 'his', 'new', 'kim', 'lou']), { her: 'signed', his: 'awaiting', new: 'awaiting', kim: 'signed', lou: 'awaiting' })
})

test('a switch changed here is on the list at once; a change on their account changes nothing here', async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  store.set(membershipOf('his'), membership(true))
  hears(membershipOf('his'))
  store.set(membershipOf('her'), membership(false))
  hears(membershipOf('her'))
  assert.deepEqual(['her', 'his'].map(switchesOf), [[false, false], [true, true]])
  assert.deepEqual(buckets(['her', 'his']), { her: 'awaiting', his: 'signed' })
  store.set('users/her', { ...store.get('users/her'), ...account('her', 'org-a', admin(true)) })
  hears('users/her')
  store.set('users/his', { ...store.get('users/his'), ...account('his', 'org-a', admin(false)) })
  hears('users/his')
  assert.deepEqual(['her', 'his'].map(switchesOf), [[false, false], [true, true]])
  // Edit user hands the person back to the list.
  useOrgUserStore.getState().patchListedUser((await useUserStore.getState().getUser('his')) as User)
  assert.deepEqual(switchesOf('his'), [true, true])
  // Made an operative here: the level of the membership, as Edit user and their own session read it.
  store.set(membershipOf('his'), { role: 'operative', status: 'active', permissions: { operativeMode: true } })
  hears(membershipOf('his'))
  assert.deepEqual([permissionLevelOf(listed('his') as never), ...switchesOf('his')], ['operative', false, false])
})

test('with one company nothing changes: the account counts, whatever a membership of it says', async () => {
  store.set(membershipOf('kim'), membership(false))
  store.set(membershipOf('lou'), membership(true))
  await useOrgUserStore.getState().loadUsers(ORG)
  hears(`users/her`)
  assert.deepEqual(['kim', 'lou'].map(switchesOf), [[true, true], [false, false]])
  assert.deepEqual(buckets(['kim', 'lou']), { kim: 'signed', lou: 'awaiting' })
})

test('a change of user type keeps the switches of this company where its page does not show them', async () => {
  await useOrgUserStore.getState().loadUsers(ORG)
  const all = { operatives: true, weeklyReports: true }
  store.set('users/his', { ...store.get('users/his'), ...account('his', 'org-a', { ...admin(true), ...all }) })
  store.set(membershipOf('his'), { role: 'admin', status: 'active', permissions: { ...admin(false), projects: true } })
  const change = async (id: string) => {
    const { commit } = await useUserStore.getState().prepareChangeAccountType(listed(id), 'manager', ORG, [], { operatives: false, projects: true })
    await commit()
    return store.get(membershipOf(id))!.permissions as Data
  }
  const written = await change('his')
  assert.deepEqual(['timesheetSelfSign', 'annualLeaveSelfBook', 'operatives', 'weeklyReports'].filter((key) => written[key] === true), [])
  assert.deepEqual([written.manager, written.adminAccess, written.projects], [true, false, true])
  assert.equal((store.get('users/his') as Data).timesheetSelfSign, true, 'their account is left alone')
  // One company: the switches on the account stay, as before.
  const own = await change('kim')
  assert.deepEqual([own.timesheetSelfSign, own.annualLeaveSelfBook, own.manager], [true, true, true])
})
