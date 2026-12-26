import assert from 'node:assert/strict'
import test from 'node:test'
import {
  choiceIdForRoster,
  projectManagerChoiceSelected,
  projectManagerChoices,
  projectManagerIdsWith,
  projectManagerIdsWithout,
  projectManagerSelectedEntries,
  projectManagerSelectionIds,
  stableManagerDocumentId,
} from './projectManagerChoices.ts'

const org = 'org-1'

function account(partial: {
  id: string
  firstName: string
  surname: string
  email: string
  isActive?: boolean
  passwordSet?: boolean
  status?: string
  organizationId?: string
  role?: string
  isSuperAdmin?: boolean
  permissions?: { manager?: boolean; adminAccess?: boolean; operativeMode?: boolean }
}) {
  return {
    isActive: true,
    passwordSet: true,
    organizationId: org,
    permissions: { manager: true, adminAccess: false, operativeMode: false },
    ...partial,
  }
}

const admin = account({
  id: 'admin-id',
  firstName: 'Test',
  surname: 'Admin',
  email: 'admin@raccord.test',
  permissions: { manager: true, adminAccess: true, operativeMode: false },
})
const manager = account({
  id: 'mgr-auth',
  firstName: 'Test',
  surname: 'Manager',
  email: 'manager@raccord.test',
})
const inactive = account({
  id: 'pn-user',
  firstName: 'P',
  surname: 'N',
  email: 'pn@raccord.test',
  isActive: false,
})
const pending = account({
  id: 'pending-id',
  firstName: 'Pat',
  surname: 'Pending',
  email: 'pat@raccord.test',
  passwordSet: false,
  status: 'pending',
})
const operative = account({
  id: 'op-id',
  firstName: 'Olivia',
  surname: 'Operative',
  email: 'olivia@raccord.test',
  permissions: { manager: false, operativeMode: true },
})
/** Their own company is another one; a manager of this one too, as its people list has them. */
const visitor = account({
  id: 'other-id',
  firstName: 'Oscar',
  surname: 'Other',
  email: 'oscar@elsewhere.test',
  organizationId: 'org-2',
})

const roster = [
  { id: 'admin-id', firstName: 'Test', lastName: 'Admin', email: 'admin@raccord.test', isActive: true, organizationId: org },
  { id: 'mgr-user', firstName: 'Test', lastName: 'Manager', email: 'manager@raccord.test', isActive: true, organizationId: org },
  { id: 'pn-user', firstName: 'P', lastName: 'N', email: 'pn@raccord.test', isActive: true, organizationId: org },
  { id: 'pending-id', firstName: 'Pat', lastName: 'Pending', email: 'pat@raccord.test', isActive: true, organizationId: org },
  { id: 'op-id', firstName: 'Olivia', lastName: 'Operative', email: 'olivia@raccord.test', isActive: true, organizationId: org },
  { id: 'other-id', firstName: 'Oscar', lastName: 'Other', email: 'oscar@elsewhere.test', isActive: true, organizationId: org },
  { id: 'old-id', firstName: 'Ex', lastName: 'Employee', email: 'ex@raccord.test', isActive: false, organizationId: org },
  { id: 'C24730B1-1D6D-4AB4-BB24-946917F3918D', firstName: 'P', lastName: 'N', email: 'p@ekecteic.con', isActive: true, organizationId: org },
]

const users = [admin, manager, inactive, pending, operative]

test('stable manager ids match iOS for UUID documents and hashed user ids', () => {
  assert.equal(stableManagerDocumentId('a1b2c3d4-e5f6-7890-abcd-ef1234567890'), 'A1B2C3D4-E5F6-7890-ABCD-EF1234567890')
  assert.equal(stableManagerDocumentId('pn-user'), 'DD8C7C5F-2767-5C04-BDD7-CE2F83530CCE')
})

test("the project manager picker omits inactive, pending and operative people, and who is not on this company's list", () => {
  const labels = projectManagerChoices(roster, users).map((choice) => choice.label)
  assert.deepEqual(labels, ['Test Admin', 'Test Manager'])
})

test('somebody of this company whose own company is another one is offered, named and kept like everybody else', () => {
  const withVisitor = [...users, visitor]
  assert.deepEqual(projectManagerChoices(roster, withVisitor).map((choice) => choice.label), ['Oscar Other', 'Test Admin', 'Test Manager'])
  // In a second company of one's own, one is the only person there is to choose.
  assert.deepEqual(projectManagerChoices([], [{ ...visitor, permissions: { adminAccess: true } }]).map(({ id, level }) => [id, level]), [['user:other-id', 'admin']])
  const ids = [choiceIdForRoster('mgr-user'), choiceIdForRoster('other-id')]
  assert.deepEqual(projectManagerSelectedEntries(ids, roster, withVisitor).map(({ label, state, note }) => [label, state, note]), [['Test Manager', 'current', null], ['Oscar Other', 'current', null]])
  assert.deepEqual(projectManagerSelectionIds({ managerIds: ids }, roster, withVisitor), ids, 'a save keeps them on the job')
  // An operative here, or switched off here, is not offered: their level and status here count (`withLevelHere`).
  for (const here of [{ permissions: { operativeMode: true } }, { isActive: false }]) {
    assert.deepEqual(projectManagerChoices(roster, [...users, { ...visitor, ...here }]).map((choice) => choice.label), ['Test Admin', 'Test Manager'])
  }
})

test('a deactivated assignment is dropped and every other assignment is kept', () => {
  const ids = projectManagerSelectionIds(
    {
      managerId: 'admin-id',
      managerIds: ['admin-id', 'pn-user', stableManagerDocumentId('mgr-user'), 'not-loaded-yet'],
    },
    roster,
    users
  )
  assert.equal(ids.includes('pn-user'), false)
  assert.equal(ids.includes(choiceIdForRoster('admin-id')), true)
  assert.equal(ids.includes(stableManagerDocumentId('mgr-user')), true)
  assert.equal(ids.includes('not-loaded-yet'), true)
})

// Rulebook 1.30.3 (owner bug 4 Nov): a manager hidden on web, listed on iOS, after repeated Change user type saves.
test('a live manager is offered even when a stale admin invite copy shares their email', () => {
  const live = account({ id: 'sam-live', firstName: 'Sam', surname: 'Lee', email: 'sam@raccord.test' })
  const stale = account({
    id: 'sam-old',
    firstName: 'Sam',
    surname: 'Lee',
    email: 'Sam@raccord.test',
    passwordSet: false,
    role: 'admin',
    permissions: { manager: true, adminAccess: true, operativeMode: false },
  })
  const choices = projectManagerChoices([], [stale, live])
  assert.deepEqual(choices.map((choice) => [choice.label, choice.userId, choice.levelLabel]), [['Sam Lee', 'sam-live', 'Manager']])
  assert.equal(choices[0].id, 'user:sam-live')
})

test('the picker badges admins and managers and stores a catalogue row id when there is one', () => {
  const choices = projectManagerChoices(roster, users)
  assert.deepEqual(choices.map((choice) => [choice.label, choice.levelLabel, choice.id]), [
    ['Test Admin', 'Admin', choiceIdForRoster('admin-id')],
    ['Test Manager', 'Manager', choiceIdForRoster('mgr-user')],
  ])
})

test('assigned managers who are no longer candidates are shown with a note, then left out on save', () => {
  const demoted = account({
    id: 'dee',
    firstName: 'Dee',
    surname: 'Demoted',
    email: 'dee@raccord.test',
    role: 'operative',
    permissions: { manager: false, adminAccess: false, operativeMode: true },
  })
  const ids = ['admin-id', 'user:dee', 'pn-user', 'not-loaded-yet']
  const entries = projectManagerSelectedEntries(ids, roster, [...users, demoted])
  assert.deepEqual(entries.map((entry) => [entry.id, entry.state, entry.note]), [
    ['admin-id', 'current', null],
    ['user:dee', 'former', 'Former manager — no longer a manager'],
    ['pn-user', 'former', 'Former manager — inactive'],
    ['not-loaded-yet', 'unknown', null],
  ])
  assert.deepEqual(projectManagerSelectionIds({ managerIds: ids }, roster, [...users, demoted]), [
    choiceIdForRoster('admin-id'),
    'not-loaded-yet',
  ])
  const adminChoice = projectManagerChoices(roster, users)[0]
  assert.equal(projectManagerChoiceSelected(adminChoice, entries, roster, users), true)
})

test('1.42.0 a job takes several managers: each pick is added, the same person twice is not, removing one keeps the rest', () => {
  const [adminChoice, managerChoice] = projectManagerChoices(roster, users)
  let ids: string[] = []
  ids = projectManagerIdsWith(ids, adminChoice, roster, users)
  ids = projectManagerIdsWith(ids, managerChoice, roster, users)
  assert.deepEqual(ids, [adminChoice.id, managerChoice.id])
  assert.deepEqual(projectManagerIdsWith(ids, adminChoice, roster, users), ids, 'the same person is never added twice')
  assert.equal(projectManagerSelectedEntries(ids, roster, users).length, 2)
  // Edit: an id stored for the same person in another form still counts as picked.
  assert.deepEqual(projectManagerIdsWith(['user:mgr-auth'], managerChoice, roster, users), ['user:mgr-auth'])
  assert.deepEqual(projectManagerIdsWithout(ids, adminChoice.id, roster, users), [managerChoice.id])
  assert.deepEqual(projectManagerSelectionIds({ managerIds: ids }, roster, users), ids)
})
