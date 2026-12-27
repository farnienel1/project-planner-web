/** Contract cases (1.201.1 §11): a manager with Operatives whose own company is another one, and what they may change of a person. */
import * as rules from '.'

type Row = Record<string, unknown>
type Case = { function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }

/** The open company is `ORG`; Ann manages operatives there and her account names `OWN`. */
export const ANN: Row = { id: 'ann', role: 'manager', permissions: { manager: true, operatives: true, operativeMode: false, adminAccess: false }, isSuperAdmin: false, homeOrganizationId: 'OWN' }
export const JO: Row = { id: 'jo', role: 'operative', permissions: { operativeMode: true }, homeOrganizationId: 'ORG' }
export const OPEN = { organizationId: 'ORG', creatorUserId: 'cat' }

const without = (row: Row, key: string): Row => Object.fromEntries(Object.entries(row).filter(([name]) => name !== key))

/** name, viewer, person, options: what `visitingOperativesManagerAccess` is asked. */
export const ACCESS: Array<[string, unknown, unknown, unknown]> = [
  ['an operative of this company: name and qualifications', ANN, JO, OPEN],
  ['an operative whose own company is a third one: the same', ANN, { ...JO, homeOrganizationId: 'THIRD' }, OPEN],
  ['an account that names no company, read with the open one: name and qualifications', ANN, { ...without(JO, 'homeOrganizationId'), organizationId: 'ORG' }, OPEN],
  ['the same without the open one: nothing', ANN, without(JO, 'homeOrganizationId'), OPEN],
  ['no person: only whether the viewer is one', ANN, null, OPEN],
  ['ids in other letters and as a path', { ...ANN, homeOrganizationId: 'organizations/OWN' }, { ...JO, homeOrganizationId: 'organizations/org' }, OPEN],
  ['a stored users document, its own company as organizationId', { id: 'ann', manager: true, operatives: 1, organizationId: 'OWN' }, { id: 'jo', operativeMode: 1, organizationId: 'ORG' }, OPEN],
  ['a ghost operative', ANN, { ...JO, ghost: true, email: '' }, OPEN],
  ['another manager: nothing', ANN, { id: 'bob', role: 'manager', permissions: { manager: true }, homeOrganizationId: 'ORG' }, OPEN],
  ['an operative of this company stored with a manager flag: nothing', ANN, { ...JO, storedRole: 'operative', storedPrivilegeFlags: { operativeMode: true, manager: true } }, OPEN],
  ['the same flag on an account of another company: name and qualifications', ANN, { ...JO, homeOrganizationId: 'THIRD', storedPrivilegeFlags: { operativeMode: true, manager: true } }, OPEN],
  ['the creator of this company: nothing', ANN, { ...JO, id: 'cat', homeOrganizationId: 'THIRD' }, OPEN],
  ['Super Admin of another company, an operative here: name and qualifications', ANN, { ...JO, isSuperAdmin: true, homeOrganizationId: 'THIRD' }, OPEN],
  ['the same while the creator is not known: nothing', ANN, { ...JO, isSuperAdmin: true, homeOrganizationId: 'THIRD' }, { organizationId: 'ORG' }],
  ['a manager in their own company is not one', { ...ANN, homeOrganizationId: 'org' }, JO, OPEN],
  ['own company not known: not one', without(ANN, 'homeOrganizationId'), JO, OPEN],
  ['a manager without Operatives is not one', { ...ANN, permissions: { manager: true, operatives: false } }, JO, OPEN],
  ['an admin is not one', { ...ANN, role: 'admin', permissions: { adminAccess: true, operatives: true } }, JO, OPEN],
  ['the Super Admin of this company is not one', { ...ANN, organizationSuperAdmin: true }, JO, OPEN],
  ['an operative with the Operatives switch is not one', { ...JO, permissions: { operativeMode: true, operatives: true }, homeOrganizationId: 'OWN' }, JO, OPEN],
  ['no open company: nothing', ANN, JO, {}],
  ['nothing given: nothing', null, null, null],
]

/** name, person, open company: what `manageableOperative` is asked. */
export const MANAGEABLE: Array<[string, unknown, unknown]> = [
  ['an operative of this company', JO, 'ORG'],
  ['the operative flag at the top level only', { operativeMode: 1, organizationId: 'organizations/org' }, 'ORG'],
  ['an account of another company', { ...JO, homeOrganizationId: 'THIRD' }, 'ORG'],
  ['a manager flag in the permissions', { ...JO, permissions: { operativeMode: true, manager: 1 } }, 'ORG'],
  ['a parsed operative stored with a manager flag', { ...JO, storedPrivilegeFlags: { operativeMode: true, manager: true } }, 'ORG'],
  ['the role manager with the operative flag', { ...JO, role: 'manager' }, 'ORG'],
  ['no role and no flag', { organizationId: 'ORG' }, 'ORG'],
  ['a Super Admin mark beside stored flags without one', { ...JO, isSuperAdmin: true, storedPrivilegeFlags: { operativeMode: true } }, 'ORG'],
  ['no open company', JO, ''],
  ['no open company, and an account that names none', { operativeMode: true }, null],
]

export function visitingOperativesManagerCases(): Case[] {
  return [
    ...ACCESS.map(([name, viewer, person, options]) => ({
      function: 'visitingOperativesManagerAccess',
      name: `1.201.1 ${name}`,
      input: viewer,
      args: [viewer, person, options],
      expected: rules.visitingOperativesManagerAccess(viewer, person, options as never),
    })),
    ...MANAGEABLE.map(([name, person, organizationId]) => ({
      function: 'manageableOperative',
      name: `1.201.1 ${name}`,
      input: person,
      args: [person, organizationId],
      expected: rules.manageableOperative(person, organizationId),
    })),
  ]
}
