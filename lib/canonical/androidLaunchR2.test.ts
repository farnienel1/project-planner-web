/** Rulebook 1.141.0 (Android launch P35, P111 b, P36, P301): team count, logo path and write, Clients and Job types, Home device keys. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { companyDetailsWriteFields } from './companyDetails.ts'
import { companyLogoStoragePath, companyLogoWriteFields } from './companyLogo.ts'
import {
  homeQuickActionEligible,
  homeQuickActionHintStorageKey,
  homeQuickActionOrderStorageKey,
} from './homeQuickActions.ts'
import { canOpenClients, canOpenJobTypes } from './navigationPages.ts'
import { onboardingChecklist, onboardingTeamCount } from './onboardingChecklist.ts'
import { fileDeletePermission, storedFileKind } from './storedFiles.ts'

test('1.141.0 P35: the creator is never their own team, under any of their ids', () => {
  const sam = { id: 'UID-SAM', email: 'sam@x.test' }
  const count = (creatorRow: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    onboardingTeamCount({ roster: [creatorRow, sam], creatorUserId: 'UID-PAT', ...extra })
  assert.equal(count({ id: 'UID-PAT' }), 1)
  assert.equal(count({ id: 'uid-pat' }), 1, 'letter case')
  assert.equal(count({ id: 'UID-PAT-2', formerUserIds: ['UID-PAT'] }), 1, 'a former id')
  assert.equal(count({ id: 'UID-PAT-2', sameEmailUserIds: ['uid-pat'] }), 1, 'a same-email id')
  assert.equal(count({ id: 'UID-PAT-2' }, { userIdAliases: { 'UID-PAT': 'UID-PAT-2' } }), 1, 'the roster fold')
  assert.equal(
    onboardingTeamCount({ roster: [{ id: 'UID-PAT', email: 'pat@x.test' }, { id: 'UID-PAT-2', email: 'Pat@x.test' }], creatorUserId: 'UID-PAT' }),
    0,
    'two rows on one email are both the creator'
  )
  assert.equal(count({ id: 'UID-JO', formerUserIds: ['UID-OLD'] }), 2, 'someone else')
})

test('1.141.0 P35: not loaded is null, and no stored creator counts everyone', () => {
  assert.equal(onboardingTeamCount({ roster: null, creatorUserId: 'U' }), null)
  assert.equal(onboardingTeamCount({ creatorUserId: 'U' }), null)
  assert.equal(onboardingTeamCount({ roster: [], creatorUserId: 'U' }), 0)
  assert.equal(onboardingTeamCount({ roster: [{ id: 'A' }, { id: ' ' }, { id: 'B', formerUserIds: [null] }], creatorUserId: '' }), 2)
  const team = (people: number | null) =>
    onboardingChecklist({ name: 'Acme' }, { people, pendingInvites: 0, jobs: 0, complianceDocuments: 0 })
  assert.equal(team(null).ready, false)
  assert.equal(team(1).items.find((item) => item.key === 'team')?.done, true)
  assert.equal(team(0).items.find((item) => item.key === 'team')?.done, false)
})

test('1.141.0 P111 b: a logo is a new object the file rules recognise', () => {
  const path = companyLogoStoragePath({ organizationId: 'ORG', uid: 'UID1', fileName: 'Our Logo.PNG', nowMs: 1766361600000 })
  assert.equal(path, 'organizations/ORG/branding/company_logo/UID1_1766361600000.png')
  assert.equal(storedFileKind(path).kind, 'company_logo')
  assert.equal(
    fileDeletePermission({ storagePath: path, organizationId: 'ORG', viewerUserId: 'UID1', viewerRole: 'manager', nowMs: 1766361600000 } as never).allowed,
    false,
    'admins only'
  )
  assert.equal(companyLogoStoragePath({ organizationId: ' ', uid: 'UID1', nowMs: 1 }), '')
  assert.equal(companyLogoStoragePath({ organizationId: 'ORG', uid: '', nowMs: 1766361600000 }), '')
  assert.equal(companyLogoStoragePath({ organizationId: 'ORG/x', uid: 'UID1', nowMs: 1766361600000 }), '')
  // 1.142.0: an id that is a folder step, not a name.
  for (const id of ['.', '..', ' .. ']) assert.equal(companyLogoStoragePath({ organizationId: id, uid: 'UID1', nowMs: 1766361600000 }), '')
  for (const uid of ['.', '..', 'a/b']) assert.equal(companyLogoStoragePath({ organizationId: 'ORG', uid, nowMs: 1766361600000 }), '')
  assert.equal(companyLogoStoragePath({ organizationId: 'ORG', uid: 'UID1', fileName: '..', nowMs: 1766361600000 }), 'organizations/ORG/branding/company_logo/UID1_1766361600000')
})

test('1.141.0 P111 b: the logo write, alone and in a Company details save', () => {
  assert.deepEqual(companyLogoWriteFields(' https://x/logo.png '), {
    set: { companyLogoURL: 'https://x/logo.png' },
    remove: [],
    serverTimeFields: ['updatedAt'],
    withWriteMetadata: true,
  })
  assert.deepEqual(companyLogoWriteFields('').remove, ['companyLogoURL'])
  const details = companyDetailsWriteFields({ name: 'Acme', companyLogoURL: ' https://x/logo.png ' } as never)
  assert.equal(details.set.companyLogoURL, 'https://x/logo.png')
  assert.ok(companyDetailsWriteFields({ name: 'Acme', companyLogoURL: '' } as never).remove.includes('companyLogoURL'))
})

test('1.141.0 P36: Clients is everyone above operative, Job types admins; the Home tiles agree', () => {
  const people: [string, Record<string, unknown>, boolean, boolean][] = [
    ['super admin', { isSuperAdmin: true }, true, true],
    ['admin', { adminAccess: true }, true, true],
    ['admin by role', { role: 'admin' }, true, true],
    ['admin with a stray operative mode', { adminAccess: true, operativeMode: true }, true, true],
    ['manager', { manager: true, role: 'manager' }, true, false],
    ['no level', { firstName: 'Lee' }, true, false],
    ['operative', { role: 'operative', operativeMode: true }, false, false],
    ['operative by role', { role: 'operative' }, false, false],
  ]
  for (const [name, user, clients, jobTypes] of people) {
    assert.equal(canOpenClients(user), clients, name)
    assert.equal(canOpenJobTypes(user), jobTypes, name)
    assert.equal(homeQuickActionEligible('staff-clients', user), clients, name)
    assert.equal(homeQuickActionEligible('staff-job-types', user), jobTypes, name)
  }
  assert.equal(canOpenClients(null), true)
  assert.equal(canOpenJobTypes(null), false)
  assert.equal(canOpenJobTypes({ adminAccess: true }, { profileLoading: true }), false)
})

test('1.141.0 P301: the keys both apps already saved under', () => {
  assert.equal(homeQuickActionOrderStorageKey('U1'), 'homeQuickActionOrder.U1')
  assert.equal(homeQuickActionHintStorageKey('U1'), 'homeQuickActionCustomizeHint.U1')
  assert.equal(homeQuickActionOrderStorageKey(''), 'homeQuickActionOrder.anonymous')
})
