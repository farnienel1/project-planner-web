import assert from 'node:assert/strict'
import test from 'node:test'
import { SUPER_ADMIN_SUCCESSOR_EMPTY, canChangeSuperAdmin, editUserAccess, superAdminChangeQuestion, superAdminSuccessors, type SuperAdminSuccessorRow } from './index'

// P695: who may pass Super Admin on, and to whom, as web decided it (`superAdminTransfer.ts`, `EditUserProfile.tsx`).

type Row = { id: string; email: string; role: string; isActive?: boolean; passwordSet?: boolean; permissions: { adminAccess: boolean; operativeMode: boolean } }

/** Web's own code before this rule. */
function before(users: readonly Row[], currentUserId: string): Row[] {
  const may = (user: Row) => {
    if (!user.id || user.id === currentUserId) return false
    if (user.permissions.operativeMode) return false
    if (!(user.permissions.adminAccess || user.role === 'admin')) return false
    if (user.passwordSet === false) return false
    if (user.isActive === false) return false
    return true
  }
  const seen = new Set<string>()
  const rows: Row[] = []
  for (const user of users) {
    const email = user.email.trim().toLowerCase()
    const key = email || `id:${user.id}`
    if (seen.has(key) || seen.has(user.id)) continue
    if (!may(user)) continue
    seen.add(key)
    seen.add(user.id)
    rows.push(user)
  }
  return rows.sort((a, b) => a.email.localeCompare(b.email))
}

/** 1.188.0: the order is by name now, so only who is listed is compared. */
const byId = (rows: readonly Row[]) => rows.map((row) => `${row.id} ${row.email}`).sort()

/** A people list: every email and every id once, the signed-in person's own row first (`rosterPeople`). */
const listOf = (rows: readonly Row[], me: string): Row[] => {
  const seen = new Set<string>()
  return [...rows.filter((row) => row.id === me), ...rows].filter((row) => {
    const key = row.email.trim().toLowerCase() || `id:${row.id}`
    if (!row.id || seen.has(key) || seen.has(row.id)) return false
    seen.add(key).add(row.id)
    return true
  })
}

test('P695: the same people as web’s own code, for a people list (every email once)', () => {
  const pick = <T>(values: readonly T[], seed: number, step: number): T => values[Math.floor(seed / step) % values.length]
  const people: Row[] = []
  for (let n = 0; n < 384; n += 1) {
    people.push({
      id: pick(['u-1', 'u-2', 'U-2', 'me', ''], n, 1),
      email: pick(['ann@x.test', ' Ann@x.test ', 'Zed@x.test', 'ömer@x.test', ''], n * 7, 3),
      role: pick(['admin', 'manager', 'operative'], n, 2),
      isActive: pick([true, false, undefined], n, 5),
      passwordSet: pick([true, true, false, undefined], n, 11),
      permissions: { adminAccess: pick([true, false], n, 1), operativeMode: pick([false, false, true], n, 7) },
    })
  }
  let listed = 0
  for (let start = 0; start < people.length; start += 1) {
    for (const me of ['me', 'u-1', '']) {
      const roster = listOf(people.slice(start, start + 9), me)
      const rows = superAdminSuccessors(roster, me)
      assert.deepEqual(byId(rows), byId(before(roster, me)))
      listed += rows.length
    }
  }
  assert.ok(listed > 500)
})

test('P695: another active, signed up administrator; nobody gives the sentence', () => {
  const admin = (id: string, over: Partial<SuperAdminSuccessorRow> = {}): SuperAdminSuccessorRow => ({ id, email: `${id}@x.test`, role: 'admin', isActive: true, passwordSet: true, permissions: { adminAccess: true, operativeMode: false }, ...over })
  const roster = [
    admin('me'), admin('zed'), admin('ann'), admin('new', { passwordSet: false }), admin('off', { isActive: false }),
    admin('op', { permissions: { adminAccess: true, operativeMode: true } }), admin('man', { role: 'manager', permissions: null }),
  ]
  assert.deepEqual(superAdminSuccessors(roster, 'me').map((row) => row.id), ['ann', 'zed'])
  assert.deepEqual([superAdminSuccessors([admin('me')], 'me'), superAdminSuccessors(null, 'me')], [[], []])
  assert.deepEqual(superAdminSuccessors([{ id: 'x', role: 'admin' }], 'me').map((row) => row.id), ['x'])
  assert.equal(SUPER_ADMIN_SUCCESSOR_EMPTY, 'You need another administrator first.')
})

test('point 129: by name as the iPhone, not by email; the email stands in for somebody without a name', () => {
  const admin = (id: string, firstName: string, surname: string, email: string): SuperAdminSuccessorRow => ({ id, firstName, surname, email, role: 'admin', isActive: true, passwordSet: true })
  const roster = [admin('1', 'Zoe', 'Gray', 'a@x.test'), admin('2', 'adam', 'Hill', 'z@x.test'), admin('3', '', '', 'bob@x.test'), admin('5', 'Adam', 'Hill', 'y@x.test')]
  assert.deepEqual(superAdminSuccessors(roster, 'me').map((row) => row.id), ['2', '5', '3', '1'])
})

test('point 130: the question before Super Admin is passed on', () => {
  assert.deepEqual(superAdminChangeQuestion({ firstName: 'Ann', surname: 'Hill', email: 'ann@x.test' }), {
    title: 'Change Super Admin?',
    message: 'Ann Hill will become the Super Admin. You will stay an administrator. Other permission toggles stay as they are.',
    cancel: 'Cancel',
    confirm: 'Change Super Admin',
  })
  assert.equal(superAdminChangeQuestion({ email: 'ann@x.test' }, { makeAdmin: true }).message, 'ann@x.test will become an administrator and the Super Admin. You will stay an administrator.')
  assert.match(superAdminChangeQuestion(null).message, /^This administrator will/)
})

test('P695: the button shows to the same people as web’s own code', () => {
  /** Web's own code before this rule: `viewerIsSuperAdmin && currentUser && target.id === currentUser.id`. */
  const webBefore = (viewer: Record<string, unknown> | null, target: Record<string, unknown> | null, creatorUserId?: string) => {
    const viewerIsSuperAdmin = editUserAccess(viewer && { ...viewer }, viewer && { ...viewer }, { creatorUserId }).targetIsSuperAdmin
    return Boolean(viewerIsSuperAdmin && viewer && target && target.id === viewer.id)
  }
  const people = [
    null,
    { id: 'u-sup', role: 'admin', isSuperAdmin: true }, { id: 'U-FOUNDER', role: 'admin', isSuperAdmin: false }, { id: 'u-adm', role: 'admin', permissions: { adminAccess: true } },
    { id: 'u-man', role: 'manager' }, { id: 'u-op', role: 'operative', permissions: { operativeMode: true } }, { id: 'u-role', role: 'super_admin' },
  ]
  for (const viewer of people) for (const target of people) for (const creator of [undefined, '', 'u-sup', 'u-founder', 'U-FOUNDER', 'u-gone']) {
    assert.equal(canChangeSuperAdmin(viewer, target, { creatorUserId: creator }), webBefore(viewer, target, creator), JSON.stringify([viewer, target, creator]))
  }
  assert.equal(canChangeSuperAdmin(people[2], people[2], { creatorUserId: 'u-founder' }), true)
  assert.equal(canChangeSuperAdmin(people[1], people[3], { creatorUserId: 'u-sup' }), false)
  assert.equal(canChangeSuperAdmin({}, {}), false)
})
