/**
 * Point 89: in a company that is not the one on their account the signed-in person is Super Admin only as its creator,
 * whatever their account says (`withSuperAdminHere`, rulebook 1.191.0 `isSuperAdminHere`).
 */
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { applyDeviceOrgMembership, sessionUserForOrganizationProbe, withSuperAdminHere } from './webActiveOrg'
import { setActiveOrganizationIdentity } from '../staff/activeOrganizationIdentity'
import { canEditTargetUser, roleLabel, setupSectionTitle } from '../staff/userEditPermissions'
import { SUPER_ADMIN_PROFILE_READ_ONLY_NOTE, editUserAnnualLeaveSection } from '../staff/editUserSections'
import { parseOrgUser } from '../firebase/parseUser'

const account = (id: string, organizationId: string, over: object = {}) =>
  parseOrgUser(id, { firstName: id, surname: 'Lee', email: `${id.toLowerCase()}@x.test`, organizationId, role: 'admin', adminAccess: true, permissions: { adminAccess: true }, isActive: true, passwordSet: true, ...over })!
const SAM = account('SAM', 'A', { isSuperAdmin: true })
const opens = (creatorUserId: string | null) => setActiveOrganizationIdentity({ organizationId: 'B', creatorUserId })
afterEach(() => setActiveOrganizationIdentity(null))

const ADMIN = { adminAccess: true }
/** Every way the membership of B can read for Sam, an admin there. */
const READS: Array<[string, Record<string, unknown> | null, string | null]> = [
  ['passed on, or invited', { role: 'admin', isSuperAdmin: false, permissions: ADMIN }, null],
  ['an older membership without the mark', { role: 'admin', permissions: ADMIN }, null],
  ['a role and nothing else', { role: 'admin' }, null],
  ['the membership read missed, an admin on the list', null, 'admin'],
  ['neither read yet', null, null],
]

test('89: an admin of B whose account is Super Admin of A is not the Super Admin of B, however the membership reads', () => {
  for (const [name, membership, listed] of READS) {
    opens('ANN')
    const inB = applyDeviceOrgMembership(SAM, 'A', 'B', membership, listed)
    assert.deepEqual([inB.isSuperAdmin, inB.permissions.adminAccess, inB.role, inB.homeOrganizationId], [false, true, 'admin', 'A'], name)
    // His own company made him this company's creator: he is.
    opens('SAM')
    assert.equal(applyDeviceOrgMembership(SAM, 'A', 'B', membership, listed).isSuperAdmin, true, `${name}: the creator`)
    // Read before the creator is known: an admin here, the mark of his own company does not count yet; asked again when
    // they are. With nothing read yet his rights stay as they are, and the page of B is not shown (`companyOpening` wait).
    opens(null)
    const early = applyDeviceOrgMembership(SAM, 'A', 'B', membership, listed)
    assert.equal(early.isSuperAdmin, name === 'neither read yet', `${name}: not known yet`)
    assert.equal(withSuperAdminHere(early, null), early)
    assert.equal(withSuperAdminHere(early, 'ANN').isSuperAdmin, false, name)
    assert.equal(withSuperAdminHere(withSuperAdminHere(early, 'ANN'), 'SAM').isSuperAdmin, true, `${name}: passed back to him`)
  }
  opens('ANN')
  const probe = { organizationId: 'B', membership: null, probe: 'unknown' as const }
  assert.equal(sessionUserForOrganizationProbe(SAM, 'A', probe).isSuperAdmin, false)
})

test('89: a creator with no mark stored anywhere, and an operative', () => {
  opens('EVE')
  const eve = account('EVE', 'A')
  assert.equal(applyDeviceOrgMembership(eve, 'A', 'B', { role: 'admin', isSuperAdmin: false, permissions: ADMIN }).isSuperAdmin, true)
  opens('ANN')
  const op = applyDeviceOrgMembership(SAM, 'A', 'B', { role: 'operative', permissions: { operativeMode: true, adminAccess: false } })
  assert.deepEqual([op.isSuperAdmin, op.role], [false, 'operative'])
})

test("a role and nothing else on the membership is the level here, not the one in their own company", () => {
  for (const role of ['operative', 'manager'] as const) {
    for (const creator of ['ANN', null]) {
      opens(creator)
      const here = applyDeviceOrgMembership(SAM, 'A', 'B', { role, status: 'active' }, role)
      const plain = applyDeviceOrgMembership(account('KIM', 'A', { role, adminAccess: false, permissions: {} }), 'A', 'B', { role, status: 'active' }, role)
      assert.deepEqual([here.role, here.isSuperAdmin, here.permissions], [role, false, plain.permissions], `${role}, creator ${creator}`)
    }
    // A membership that names no level: the list here decides, and with nothing there the lowest level, never the own one.
    for (const person of [SAM, account('KIM', 'A')]) {
      const none = applyDeviceOrgMembership(person, 'A', 'B', { status: 'active' }, null)
      assert.deepEqual([none.role, none.isSuperAdmin, none.permissions.adminAccess], ['basic', false, false])
    }
    // The role is on the list only.
    assert.equal(applyDeviceOrgMembership(SAM, 'A', 'B', { status: 'active' }, role).role, role)
    assert.equal(applyDeviceOrgMembership(SAM, 'A', 'B', { role: 'member' }, role).role, role)
    // The creator stays an admin whatever a stub says, also before the creator is known (this company lists them as admin);
    // Super Admin as soon as they are.
    opens('SAM')
    assert.deepEqual([applyDeviceOrgMembership(SAM, 'A', 'B', { role }, null).role, applyDeviceOrgMembership(SAM, 'A', 'B', { role }, null).isSuperAdmin], ['admin', true])
    opens(null)
    assert.deepEqual([applyDeviceOrgMembership(SAM, 'A', 'B', { role }, 'admin').role, applyDeviceOrgMembership(SAM, 'A', 'B', { role }, 'admin').isSuperAdmin], ['admin', false])
    // A mark on a membership never counts (§14): only who made the company.
    assert.equal(applyDeviceOrgMembership(SAM, 'A', 'B', { role: 'admin', isSuperAdmin: true }, 'admin').isSuperAdmin, false)
  }
})

test('89: an account that stores its company as a path is in its own company there', () => {
  setActiveOrganizationIdentity({ organizationId: 'Org1', creatorUserId: 'ANN' })
  const zed = account('ZED', 'organizations/Org1', { isSuperAdmin: true })
  assert.equal(applyDeviceOrgMembership(zed, 'organizations/Org1', 'Org1', { role: 'admin', permissions: ADMIN }, 'admin').isSuperAdmin, true)
  const stub = applyDeviceOrgMembership(zed, 'organizations/Org1', 'Org1', { role: 'operative' }, 'operative')
  assert.deepEqual([stub.role, stub.isSuperAdmin], ['admin', true])
})

test('89: Sam made B and still has it, his own company is A: his page there says so, and why it is locked', () => {
  const kim = account('KIM', 'B')
  // The creator known; and not known yet, when his mark counts, as before.
  for (const creator of ['SAM', null]) {
    opens(creator)
    assert.deepEqual([roleLabel(SAM), setupSectionTitle(SAM), canEditTargetUser(kim, SAM), editUserAnnualLeaveSection(kim, SAM)],
      ['Super Admin', 'Super Admin setup', false, { shown: true, editable: false, note: SUPER_ADMIN_PROFILE_READ_ONLY_NOTE }], String(creator))
  }
  // Made B without being anybody's Super Admin by a mark.
  opens('EVE')
  assert.deepEqual([roleLabel(account('EVE', 'A')), editUserAnnualLeaveSection(kim, account('EVE', 'A')).note], ['Super Admin', SUPER_ADMIN_PROFILE_READ_ONLY_NOTE])
})

test('89: in the company on the account, and for an account that names none, nothing changes', () => {
  opens('ANN')
  assert.equal(applyDeviceOrgMembership(SAM, 'A', 'A', null), SAM)
  assert.equal(withSuperAdminHere(SAM, 'ANN'), SAM)
  const noCompany = { ...SAM, organizationId: '' }
  assert.equal(applyDeviceOrgMembership(noCompany, '', 'B', { role: 'admin', permissions: ADMIN }).isSuperAdmin, true)
})

test('89: Ann may edit Sam in B, he may edit his own page there, and the words say administrator', () => {
  opens('ANN')
  const ann = account('ANN', 'B', { isSuperAdmin: true })
  const eve = account('EVE', 'B')
  const samInB = applyDeviceOrgMembership(SAM, 'A', 'B', READS[0][1], null)
  assert.deepEqual([canEditTargetUser(ann, SAM), canEditTargetUser(eve, SAM), canEditTargetUser(samInB, SAM)], [true, true, true])
  assert.deepEqual([roleLabel(SAM), editUserAnnualLeaveSection(samInB, SAM).note, editUserAnnualLeaveSection(eve, SAM).note], ['Administrator', null, null])
  // Ann is still nobody's to edit but her own.
  assert.deepEqual([canEditTargetUser(eve, ann), canEditTargetUser(ann, ann), roleLabel(ann)], [false, true, 'Super Admin'])
  // In A he is what he was.
  setActiveOrganizationIdentity({ organizationId: 'A', creatorUserId: 'SAM' })
  assert.deepEqual([canEditTargetUser(account('KIM', 'A'), SAM), roleLabel(SAM)], [false, 'Super Admin'])
})
