/**
 * 1.191.0: one company never changes the other (points 89, 90 and 97 of the owner's list, 26 December). Who is Super Admin
 * and who is active in the open company, and what a change of level writes, for somebody whose own company is another one,
 * for an account that names no company, and for everybody else exactly as before.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as R from './index'
import { isSuperAdminAccount } from './leaveRequests'

const account = (id: string, organizationId: unknown, over: object = {}) => ({
  id, email: `${id.toLowerCase()}@x.test`, organizationId, role: 'admin', adminAccess: true, permissions: { adminAccess: true }, isActive: true, passwordSet: true, ...over,
})
const ANN = account('ANN', 'B', { isSuperAdmin: true })
const SAM = account('SAM', 'A', { isSuperAdmin: true })
const HERE = { organizationId: 'B', creatorUserId: 'ANN' }

test("89: the Super Admin mark on an account counts in that person's own company only; the creator always counts", () => {
  const here = (person: object | null, over: object = {}) => R.isSuperAdminHere({ ...HERE, person: person as never, ...over })
  assert.equal(here(ANN), true)
  assert.equal(here(SAM), false, 'the mark is the one of company A')
  assert.equal(here(SAM, { organizationId: 'A' }), true)
  assert.equal(here(SAM, { creatorUserId: 'SAM' }), true, 'he made this company and still has it')
  assert.equal(here({ ...SAM, isSuperAdmin: false }, { creatorUserId: 'sam' }), true, 'no mark stored, another letter case')
  assert.equal(here({ ...SAM, organizationId: 'B', homeOrganizationId: 'A' }), false, 'the row says the open company, their own is A')
  assert.equal(here({ ...SAM, organizationId: undefined }), true, 'an account that names no company: as before')
  assert.equal(here(SAM, { organizationId: null }), true, 'no company open: as before')
  // Not known (yet) who made this company: nobody marked Super Admin is opened up by that.
  for (const creatorUserId of [null, undefined, ' ']) assert.equal(here(SAM, { creatorUserId }), true, 'the mark counts until the creator is known')
  assert.equal(here(null), false)
})

test('89: after Sam passed B on, and for a Super Admin of A who was invited to B: an admin of B may edit them there', () => {
  const access = R.editUserAccess(ANN, SAM, HERE)
  assert.deepEqual([access.canEdit, access.targetIsSuperAdmin, access.sections.activeAction, access.sections.changeUserType, access.sections.permissions], [true, false, true, true, true])
  // His own page in B: an admin's own page.
  const own = R.editUserAccess({ ...SAM, organizationId: 'B', homeOrganizationId: 'A', isSuperAdmin: false }, SAM, HERE)
  assert.deepEqual([own.canEdit, own.targetIsSuperAdmin, own.sections.activeAction], [true, false, false])
  assert.equal(R.canChangeSuperAdmin(SAM, SAM, HERE), false, 'B is no longer his to pass on')
  assert.equal(R.canChangeSuperAdmin(SAM, SAM, { organizationId: 'B', creatorUserId: 'SAM' }), true)
  // Still nobody's to edit in his own company.
  assert.equal(R.editUserAccess(account('EVE', 'A'), SAM, { organizationId: 'A', creatorUserId: 'X' }).canEdit, false)
})

test('89: a next change of Super Admin leaves somebody of another company as they are here', () => {
  // Sam is an operative in B by now; the list lays the open company over him.
  for (const sam of [account('SAM', 'A', { isSuperAdmin: true }), account('SAM', 'B', { homeOrganizationId: 'A', isSuperAdmin: true })]) {
    const writes = R.superAdminTransferWrites({ organizationId: 'B', fromUserId: 'ANN', toUserId: 'BEN', previousCreatorUserId: 'ANN', roster: [sam, ANN, account('BEN', 'B')] as never })!
    assert.deepEqual(writes.filter((write) => write.path.includes('SAM')), [])
  }
})

test('90: active here is what this company said; the account answers for its own company only', () => {
  const active = (over: object) => R.isActiveHere({ organizationId: 'B', person: SAM, ...over })
  assert.equal(active({ membership: { role: 'admin', accountActive: false } }), false, 'turned off here')
  assert.equal(active({ person: { ...SAM, isActive: false }, membership: { role: 'admin', accountActive: true } }), true, 'turned off in A only')
  assert.equal(active({ person: { ...SAM, isActive: false }, membership: { role: 'admin' } }), true, 'an older membership says nothing: active')
  assert.equal(active({ membership: { role: 'admin', isActive: false } }), false, 'the older field')
  // The membership cannot be read (a manager who is no admin): this company's own entry for them, else active.
  assert.equal(active({ membership: null, staffRows: [{ isActive: false }] }), false)
  assert.equal(active({ membership: null, staffRows: [{ isActive: false }, { isActive: true }] }), true, 'one of their entries is on')
  assert.equal(active({ membership: null, staffRows: [] }), true)
  assert.equal(active({ membership: { accountActive: true }, staffRows: [{ isActive: false }] }), true, 'the membership first')
  assert.equal(active({ person: { ...SAM, isActive: false }, membership: null }), true)
  // Their own company, and an account that names none: the account, as before.
  for (const organizationId of ['B', 'organizations/b', null]) {
    assert.equal(active({ person: { ...SAM, organizationId, isActive: false }, membership: { accountActive: true }, staffRows: [{ isActive: true }] }), false)
    assert.equal(active({ person: { ...SAM, organizationId }, membership: { accountActive: false }, staffRows: [{ isActive: false }] }), true)
  }
})

const entry = (collection: 'operatives' | 'managers', id: string, data: object) => ({ id, collection, data: { email: 'sam@x.test', isActive: true, ...data } })
const own = (rows: object[], over: object = {}) => R.ownStaffRows({ organizationId: 'B', user: { id: 'SAM', data: { ...SAM, organizationId: 'B', homeOrganizationId: 'A' } }, rows: rows as never, ...over }).map((row) => row.id)

test('90: which Operatives and Managers entries are theirs, the one that is on first', () => {
  assert.deepEqual(own([entry('operatives', 'old', { isActive: false }), entry('operatives', 'kept', { userId: 'SAM' })]), ['kept', 'old'])
  assert.deepEqual(own([entry('operatives', 'old', { isActive: false }), entry('managers', 'SAM', { userId: 'SAM' })]), ['SAM', 'old'])
  assert.deepEqual(own([entry('operatives', 'x', { isActive: false, userId: 'EVE' })]), [], 'linked to another account')
  assert.deepEqual(own([entry('operatives', 'x', { isActive: false })], { emailClaims: { 'sam@x.test': 'EVE' } }), [], 'this company gave the email to another account')
  assert.deepEqual(own([entry('operatives', 'x', { isActive: false, email: 'was@x.test' })], { emailClaims: { 'was@x.test': 'SAM' } }), ['x'])
  assert.deepEqual(own([entry('operatives', 'x', {})], { users: [{ id: 'EVE', data: account('EVE', 'B', { email: 'sam@x.test' }) }] }), [], 'two accounts of this company on the email: nobody’s for certain')
  assert.deepEqual(own([entry('operatives', 'x', { email: 'eve@x.test' })]), [])
})

test('1.192.0: their entries are the same whichever company the account an app holds still names', () => {
  const rows = [entry('managers', 'linked', { email: '', linkedUserId: 'SAM' }), entry('operatives', 'claimed', { email: 'was@x.test' }), entry('operatives', 'eve', { userId: 'EVE' }), entry('operatives', 'other', { email: 'eve@x.test' })]
  for (const organizationId of ['B', 'A', '', null, undefined]) {
    const user = { id: 'SAM', data: { ...SAM, organizationId } }
    const input = { user, emailClaims: { 'was@x.test': 'SAM' } }
    assert.deepEqual(own(rows, input).sort(), ['claimed', 'linked'], String(organizationId))
    assert.deepEqual(statusWrites(rows, false, input).entries.map((write) => write.id).sort(), ['claimed', 'linked'], String(organizationId))
  }
  assert.deepEqual(own(rows, { user: { id: 'SAM', data: { ...SAM, organizationId: 'A', email: '', firstName: 'Deleted', surname: 'user' } } }), [], 'a deleted account has none')
})

type Entry = ReturnType<typeof entry>
const statusWrites = (rows: Entry[], isActive: boolean, over: object = {}) =>
  R.staffRowsActiveWrites({
    organizationId: 'B', homeOrganizationId: 'A', user: { id: 'SAM', data: { ...SAM, organizationId: 'B' } }, rows: rows as never, membership: { role: 'manager' }, isActive, level: 'manager', ...over,
  })
/** What is stored after the writes: the entries, and the membership here. */
const after = (rows: Entry[], membership: Record<string, unknown> | null, plan: ReturnType<typeof statusWrites>) => {
  const next: Record<string, unknown> | null = membership && { ...membership, ...plan.membership.set }
  for (const key of plan.membership.remove) delete next![key]
  return { rows: rows.map((row) => ({ ...row, data: { ...row.data, isActive: plan.entries.find((write) => write.collection === row.collection && write.id === row.id)?.isActive ?? row.data.isActive } })), membership: next }
}
const onIn = (rows: Entry[]) => rows.filter((row) => row.data.isActive).map((row) => row.id)
const CSCS = { qualifications: [{ id: 'cscs', name: 'CSCS' }], qualificationExpiryDates: { cscs: '2026-12-30' } }

test('90: off and on again here gives back exactly the entries that were on, whatever their level', () => {
  const eve = entry('managers', 'eve', { email: 'eve@x.test' })
  const cases: Record<string, Entry[]> = {
    'both lists on': [entry('managers', 'man', {}), entry('operatives', 'op', CSCS), eve],
    'one retired by "Keep one row"': [entry('managers', 'man', {}), entry('operatives', 'kept', CSCS), entry('operatives', 'retired', { ...CSCS, isActive: false }), eve],
    'an old Operatives entry off beside a live Managers entry': [entry('managers', 'man', {}), entry('operatives', 'old', { ...CSCS, isActive: false }), eve],
    'an old Managers entry off beside a live Operatives entry': [entry('managers', 'old', { isActive: false }), entry('operatives', 'op', {}), eve],
    'two Operatives entries on': [entry('operatives', 'a', {}), entry('operatives', 'b', CSCS), eve],
  }
  for (const [name, rows] of Object.entries(cases)) for (const level of ['manager', 'operative', 'admin']) {
    const off = after(rows, { role: level }, statusWrites(rows, false, { level, membership: { role: level } }))
    assert.deepEqual(onIn(off.rows), ['eve'], `${name}: all of theirs off`)
    // Pressed once more, or after a phone turned them on without the entries: what is noted stays.
    const twice = after(off.rows, off.membership, statusWrites(off.rows, false, { level, membership: off.membership }))
    assert.deepEqual(twice, off, name)
    const back = after(off.rows, off.membership, statusWrites(off.rows, true, { level, membership: off.membership }))
    assert.deepEqual([onIn(back.rows), back.membership], [onIn(rows), { role: level }], `${name}, ${level}`)
  }
})

test('90: what is noted: the entries this Deactivate turned off, on their membership here', () => {
  const rows = [entry('operatives', 'old', { isActive: false }), entry('operatives', 'op', {}), entry('managers', 'man', {})]
  assert.deepEqual(statusWrites(rows, false), {
    entries: [{ collection: 'managers', id: 'man', isActive: false }, { collection: 'operatives', id: 'op', isActive: false }],
    membership: { set: { entriesTurnedOff: ['managers/man', 'operatives/op'] }, remove: [] },
  })
  // No membership, or one the person who saves may not read: the entries only.
  assert.deepEqual(statusWrites(rows, false, { membership: null }).membership, { set: {}, remove: [] })
  assert.deepEqual(statusWrites([], false), { entries: [], membership: { set: {}, remove: [] } })
  // Off, then on from a phone, which turns on the Operatives entry only and leaves the note, then off and on again here.
  const both = [entry('managers', 'man', {}), entry('operatives', 'op', {}), entry('operatives', 'old', { isActive: false })]
  const off1 = after(both, { role: 'operative' }, statusWrites(both, false, { level: 'operative', membership: { role: 'operative' } }))
  const phone = off1.rows.map((row) => (row.id === 'op' ? { ...row, data: { ...row.data, isActive: true } } : row))
  const off2 = after(phone, off1.membership, statusWrites(phone, false, { level: 'operative', membership: off1.membership }))
  assert.deepEqual((off2.membership!.entriesTurnedOff as string[]).slice().sort(), ['managers/man', 'operatives/op'])
  assert.deepEqual(onIn(after(off2.rows, off2.membership, statusWrites(off2.rows, true, { level: 'operative', membership: off2.membership })).rows), ['man', 'op'])
  // A noted entry that is another account's by now is dropped from the note.
  assert.deepEqual(statusWrites(rows, false, { membership: { entriesTurnedOff: ['operatives/eve'] } }).membership.set, { entriesTurnedOff: ['managers/man', 'operatives/op'] })
  // An entry that is another account's by now is not turned on; with none left of those noted it is as if nothing was noted.
  const off = rows.map((row) => ({ ...row, data: { ...row.data, isActive: false } }))
  const eves = off.map((row) => (row.id === 'man' ? { ...row, data: { ...row.data, userId: 'EVE' } } : row))
  assert.deepEqual(statusWrites(eves, true, { membership: { entriesTurnedOff: ['managers/man', 'operatives/op'] } }), {
    entries: [{ collection: 'operatives', id: 'op', isActive: true }], membership: { set: {}, remove: ['entriesTurnedOff'] },
  })
  assert.equal(statusWrites(eves, true, { membership: { entriesTurnedOff: ['managers/man'] } }).entries.length, 1)
  for (const note of ['managers/man', {}, [7, null], []]) assert.equal(statusWrites(off, true, { membership: { entriesTurnedOff: note } }).entries.length, 2, JSON.stringify(note))
  // In their own company, and an account that names none: the account says it, nothing is written.
  for (const homeOrganizationId of ['B', 'organizations/b', null]) assert.deepEqual(statusWrites(rows, false, { homeOrganizationId }), { entries: [], membership: { set: {}, remove: [] } })
})

test('90: nothing noted (turned off before this version, or by a phone): one entry in each list, never a retired one', () => {
  const at = (updatedAt: string, over: object = {}) => ({ isActive: false, updatedAt, ...over })
  const on = (rows: Entry[], over: object = {}) => onIn(after(rows, null, statusWrites(rows, true, { membership: null, ...over })).rows)
  // The kept entry holds all of the retired one, and was turned off after it.
  const rows = [
    entry('operatives', 'a-retired', at('2026-12-01T09:00:00Z', CSCS)), entry('operatives', 'b-kept', at('2026-12-20T09:00:00Z', CSCS)),
    entry('managers', 'man', at('2026-12-20T09:00:00Z')),
  ]
  for (const level of ['manager', 'operative']) assert.deepEqual(on(rows, { level }), ['b-kept', 'man'])
  assert.deepEqual(on([rows[1]]), ['b-kept'], 'the only one they have')
  // A phone turns off the membership, not the entries: what is on stays on, and an old entry of a manager stays off.
  const live = [entry('managers', 'man', {}), entry('operatives', 'old', { isActive: false })]
  assert.deepEqual(on(live), ['man'])
  // Before this version (and from Edit user on the iPhone) an operative's Operatives entry was turned off, and that only.
  assert.deepEqual(on(live, { level: 'operative' }), ['man', 'old'])
  assert.deepEqual(on(live, { user: { id: 'SAM', data: { ...SAM, organizationId: 'B', permissions: { operativeMode: true } } } }), ['man', 'old'], 'an operative by their account')
  assert.deepEqual(on([entry('managers', 'old', { isActive: false }), entry('operatives', 'op', {})], { level: 'operative' }), ['op'])
})

const typeChange = (person: object, over: object = {}) =>
  R.accountTypeChangeWrites({ person: person as never, kind: 'manager', organizationId: 'B', members: { ANN: 'admin', SAM: 'admin', NIA: 'operative' }, creatorUserId: 'ANN', ...over })

test('89: the level here of a Super Admin of another company can be changed, and their account is left alone', () => {
  const plan = typeChange(SAM)
  assert.ok(plan.ok)
  assert.deepEqual(plan.writes.map((write) => write.path), ['organizations/B', 'users/SAM/orgMemberships/B'])
  assert.equal(typeChange(SAM, { creatorUserId: 'SAM' }).ok, false, 'he made this company and still has it')
  assert.equal(typeChange(ANN).ok, false)
  assert.equal(typeChange(SAM, { creatorUserId: null }).ok, false, 'the creator is not known: refused, as before')
})

test("97: the level of an account that names no company is saved on this company's own list only", () => {
  const NIA = account('NIA', undefined, { isSuperAdmin: true })
  const plan = typeChange(NIA)
  assert.ok(plan.ok, 'the mark on the account does not refuse it')
  assert.deepEqual(plan.writes.map((write) => write.path), ['organizations/B', 'users/NIA/orgMemberships/B'])
  assert.deepEqual([(plan.writes[0] as { fields: object }).fields, (plan.writes[1] as { role: string }).role], [{ 'members.NIA': 'manager' }, 'manager'])
  assert.equal(R.organizationLevelFor({ organizationId: 'B', userId: 'NIA', user: NIA, membersRole: 'manager' }).level, 'manager', 'read back the same way')
  // Not on the list (or the list not given): as before.
  for (const members of [{ ANN: 'admin' }, null, undefined]) {
    const before = typeChange({ ...NIA, isSuperAdmin: false }, { members })
    assert.ok(before.ok && before.writes.some((write) => write.path === 'users/NIA'), JSON.stringify(members))
  }
})

test('everybody whose own company is this one, and a call that does not say which company is open: exactly as before', () => {
  let seed = 191
  const next = (n: number) => Math.floor(((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * n)
  const pick = <T,>(values: readonly T[]): T => values[next(values.length)]
  const flag = () => pick([undefined, true, false, 1, 0, 'true'])
  const person = (id: string) => ({
    id, email: pick([`${id}@x.test`, 'one@x.test', '']), role: pick(['admin', 'manager', 'operative', 'super_admin', 'user', undefined]),
    isSuperAdmin: flag(), adminAccess: flag(), manager: flag(), operativeMode: flag(), operatives: flag(), isActive: flag(), ghost: pick([undefined, true]),
    organizationId: pick(['B', 'b', 'organizations/B', undefined, '']), homeOrganizationId: pick([undefined, 'B']),
    permissions: { adminAccess: flag(), manager: flag(), operativeMode: flag(), operatives: flag(), isSuperAdmin: flag() },
  })
  for (let round = 0; round < 6000; round += 1) {
    const viewer = person(pick(['U1', 'U2']))
    const target = person(pick(['U1', 'U3']))
    const creatorUserId = pick(['U1', 'U2', 'U3', '', null])
    const mark = (creatorUserId !== null && creatorUserId !== '' && creatorUserId === target.id) || isSuperAdminAccount(target as never)
    assert.equal(R.isSuperAdminHere({ organizationId: 'B', creatorUserId, person: target }), mark)
    assert.equal(R.isActiveHere({ organizationId: 'B', person: target as never, membership: pick([null, { accountActive: false }]), staffRows: pick([null, [{ isActive: false }]]) }), target.isActive !== false)
    const [said, unsaid] = [{ creatorUserId, organizationId: 'B' }, { creatorUserId }].map((options) => R.editUserAccess(viewer, target, options))
    assert.deepEqual([said.canEdit, said.targetIsSuperAdmin, said.sections], [unsaid.canEdit, unsaid.targetIsSuperAdmin, unsaid.sections])
    // Another company's person, when the caller does not say which company is open: the mark counts, as before.
    assert.equal(R.editUserAccess(viewer, { ...target, organizationId: 'A', homeOrganizationId: undefined }, { creatorUserId }).targetIsSuperAdmin, mark)
    if (target.organizationId) {
      const stored = { ...target, organizationId: target.organizationId }
      const kind = pick(['admin', 'manager', 'operative'] as const)
      const members = pick([null, {}, { U1: 'admin', U3: 'operative' }])
      assert.deepEqual(
        R.accountTypeChangeWrites({ person: stored, kind, organizationId: 'B', members, creatorUserId }),
        R.accountTypeChangeWrites({ person: stored, kind, organizationId: 'B', members })
      )
    }
  }
})
