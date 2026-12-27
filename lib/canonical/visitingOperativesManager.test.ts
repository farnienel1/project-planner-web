/** Rulebook 1.201.1 §11: a manager with Operatives whose own company is another one (Android P968). */
import assert from 'node:assert/strict'
import test from 'node:test'
import { canManageOperatives, manageableOperative, ownCompanyIsAnother, permissionLevelOf, visitingOperativesManagerAccess } from '.'
import * as packed from './bundleEntry'
import { ACCESS, ANN, JO, MANAGEABLE, OPEN, visitingOperativesManagerCases } from './visitingOperativesManager.samples'

const NOTHING = { visiting: false, editsName: false, editsQualifications: false }
const ONLY_VISITING = { ...NOTHING, visiting: true }
const BOTH = { visiting: true, editsName: true, editsQualifications: true }

test('who is one, and whose name and qualifications they may change', () => {
  const expected: Record<string, unknown> = {
    'an operative of this company: name and qualifications': BOTH,
    'an operative whose own company is a third one: the same': BOTH,
    'an account that names no company, read with the open one: name and qualifications': BOTH,
    'the same without the open one: nothing': ONLY_VISITING,
    'no person: only whether the viewer is one': ONLY_VISITING,
    'ids in other letters and as a path': BOTH,
    'a stored users document, its own company as organizationId': BOTH,
    'a ghost operative': BOTH,
    'another manager: nothing': ONLY_VISITING,
    'an operative of this company stored with a manager flag: nothing': ONLY_VISITING,
    'the same flag on an account of another company: name and qualifications': BOTH,
    'the creator of this company: nothing': ONLY_VISITING,
    'Super Admin of another company, an operative here: name and qualifications': BOTH,
    'the same while the creator is not known: nothing': ONLY_VISITING,
  }
  for (const [name, viewer, person, options] of ACCESS) {
    assert.deepEqual(visitingOperativesManagerAccess(viewer, person, options as never), expected[name] ?? NOTHING, name)
  }
  assert.ok(Object.keys(expected).every((name) => ACCESS.some((row) => row[0] === name)))
})

test('the account side of the security rules', () => {
  const yes = ['an operative of this company', 'the operative flag at the top level only']
  for (const [name, person, organizationId] of MANAGEABLE) assert.equal(manageableOperative(person, organizationId), yes.includes(name), name)
  for (const flag of ['isSuperAdmin', 'adminAccess', 'manager']) {
    for (const on of [true, 1]) {
      assert.equal(manageableOperative({ ...JO, [flag]: on }, 'ORG'), false, `${flag} at the top level`)
      assert.equal(manageableOperative({ ...JO, permissions: { operativeMode: true, [flag]: on } }, 'ORG'), false, `${flag} in permissions`)
    }
  }
})

test('missing and odd input answers no, and never fails', () => {
  const odd: unknown[] = [undefined, null, '', 'ann', 7, NaN, true, [], [ANN], {}, { permissions: 'x' }, { permissions: null, role: 3, homeOrganizationId: {} }, () => 1]
  for (const value of odd) {
    assert.deepEqual(visitingOperativesManagerAccess(value, JO, OPEN), NOTHING)
    assert.deepEqual(visitingOperativesManagerAccess(ANN, value, OPEN), ONLY_VISITING)
    assert.deepEqual(visitingOperativesManagerAccess(ANN, JO, value as never), NOTHING)
    assert.equal(manageableOperative(value, 'ORG'), false)
    assert.equal(manageableOperative(JO, value), false)
  }
})

test('made-up people: only ever a manager with Operatives of another company, and only an operative', () => {
  let seed = 20261227
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const pick = <T,>(list: T[]): T => list[next(list.length)]
  const flags = () => Object.fromEntries(['manager', 'operatives', 'operativeMode', 'adminAccess', 'isSuperAdmin'].filter(() => next(3) === 0).map((key) => [key, pick([true, 1, false, 0, 'yes', null])]))
  const somebody = () => ({ id: pick(['ann', 'JO', 'cat']), role: pick(['manager', 'operative', 'admin', 'Operative', 'super_admin', '', undefined]), ...flags(), permissions: pick([flags(), flags(), undefined, null]), homeOrganizationId: pick(['ORG', 'org', 'OWN', 'organizations/ORG', 'organizations/THIRD', '', undefined]), organizationId: pick(['ORG', 'OWN', undefined]) })
  let visiting = 0
  let edits = 0
  for (let round = 0; round < 20000; round += 1) {
    // Half of them close to what the rule is about, the rest anybody.
    const viewer = next(2) ? somebody() : { ...somebody(), role: 'manager', operatives: true, operativeMode: false, adminAccess: false, isSuperAdmin: false }
    const person = next(2) ? somebody() : { ...somebody(), role: 'operative', adminAccess: false }
    const creatorUserId = pick(['cat', 'jo', null])
    const access = visitingOperativesManagerAccess(viewer, person, { organizationId: 'ORG', creatorUserId })
    const ownCompany = (row: typeof viewer) => ({ organizationId: 'ORG', homeOrganizationId: row.homeOrganizationId || row.organizationId })
    assert.equal(access.visiting, permissionLevelOf(viewer) === 'manager' && canManageOperatives(viewer) && ownCompanyIsAnother(ownCompany(viewer)))
    if (access.visiting) visiting += 1
    if (!access.editsName) continue
    edits += 1
    assert.ok(access.visiting && access.editsQualifications)
    assert.equal(permissionLevelOf({ ...person, isSuperAdmin: false }), 'operative')
    assert.notEqual(person.id.toLowerCase(), creatorUserId)
    assert.ok(ownCompanyIsAnother(ownCompany(person)) || manageableOperative(person, 'ORG'))
  }
  assert.ok(visiting > 500 && edits > 100, `${visiting} ${edits}`)
})

test('both are in the packed rulebook, and every sample holds an answer', () => {
  assert.equal(packed.visitingOperativesManagerAccess, visitingOperativesManagerAccess)
  assert.equal(packed.manageableOperative, manageableOperative)
  const cases = visitingOperativesManagerCases()
  assert.equal(new Set(cases.map((row) => row.name + row.function)).size, cases.length)
  assert.ok(cases.every((row) => row.expected !== undefined))
})
