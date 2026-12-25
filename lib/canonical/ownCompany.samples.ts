/**
 * Contract fixtures for a person whose own company is another one (1.179.0, Android P796): their pay, mobile number and
 * photo, Delete user, what a save copies onto their Operatives entry or starts it with, and who may be chosen as Super Admin.
 * Plain JSON in; the expected answers are the rulebook's.
 */
import { linkedRosterRowProfileFields } from './linkedRosterRow'
import { ownCompanyIsAnother } from './orgLineManagers'
import { homeCompanyEditRefusal } from './orgSession'
import { qualificationRowCreateDocument } from './qualificationLibrary'
import { superAdminSuccessors } from './superAdminChange'
import { userDeleteRefusal, userDeleteRefusalText } from './userDelete'

/** Sam's own company is A; B is open. */
const HERE = { organizationId: 'B', homeOrganizationId: 'A' }
const AT_HOME = { organizationId: 'A', homeOrganizationId: 'A' }
const NOT_KNOWN = { organizationId: 'B', homeOrganizationId: null }

export const COMPANIES: Record<string, Parameters<typeof ownCompanyIsAnother>[0]> = {
  'another company': HERE,
  'stored as a path': { organizationId: 'B', homeOrganizationId: 'organizations/A' },
  'their own company, in another letter case': { organizationId: 'a', homeOrganizationId: 'organizations/A' },
  'an account that names no company': NOT_KNOWN,
  'a blank one': { organizationId: 'B', homeOrganizationId: '  ' },
  'no company open': { organizationId: '', homeOrganizationId: 'A' },
}

const edit = (changedFields: string[], over: object = {}) => ({ ...HERE, changedFields, firstName: 'Sam', ...over })
export const OWN_COMPANY_EDITS: Record<string, Parameters<typeof homeCompanyEditRefusal>[0]> = {
  'a day rate, privatePay off': edit(['dayRate', 'updatedAt'], { privatePay: false }),
  'a day rate, privatePay not said': edit(['dayRate']),
  'a day rate, privatePay on': edit(['dayRate', 'updatedAt'], { privatePay: true }),
  'the employment type only, privatePay off': edit(['employmentType'], { privatePay: false }),
  'the employment type and Timesheets, privatePay on': edit(['employmentType', 'timesheetsEnabled'], { privatePay: true }),
  'a day rate in their own company': edit(['dayRate'], { ...AT_HOME, privatePay: false }),
  'a day rate, an account that names no company': edit(['dayRate'], { ...NOT_KNOWN, privatePay: false }),
  'the mobile number': edit(['mobileNumber'], { privatePay: true }),
  'the photo': edit(['profilePhotoURL', 'profilePhotoUpdatedAt'], { privatePay: true, firstName: '' }),
  'the mobile number, by the person themselves': edit(['mobileNumber'], { privatePay: true, isSelf: true }),
  'the photo, by the person themselves': edit(['profilePhotoURL', 'profilePhotoUpdatedAt'], { isSelf: true }),
  'the trade, by the person themselves': edit(['tradeTypePreset', 'mobileNumber'], { isSelf: true }),
  'the mobile number in their own company': edit(['mobileNumber'], AT_HOME),
  'the name and email': edit(['firstName', 'surname', 'email', 'updatedAt'], { privatePay: false }),
}

type Level = 'superAdmin' | 'admin' | 'manager' | 'operative'
const person = (id: string, level: Level, over: object = {}) => ({
  id, email: `${id.toLowerCase()}@x.test`, formerUserIds: [], ...over,
  role: { isSuperAdmin: level === 'superAdmin', isAdmin: level === 'admin' || level === 'superAdmin', isManager: level === 'manager', isOperativeMode: level === 'operative' },
})
const sam = (level: Level, homeOrganizationId: unknown = 'A') => person('SAM', level, { homeOrganizationId })
type DeleteArgs = Parameters<typeof userDeleteRefusal>
const inB = { creatorUserId: 'ANN', organizationId: 'B' }
export const OWN_COMPANY_DELETES: Record<string, DeleteArgs> = {
  'an operative of another company': [person('ANN', 'superAdmin'), sam('operative'), inB],
  'an admin of another company, by an admin': [person('BEN', 'admin'), sam('admin'), inB],
  'an operative of another company, by an Operatives manager': [person('MIA', 'manager'), sam('operative'), { ...inB, actorManagesOperatives: true }],
  'a manager of another company, by an Operatives manager': [person('MIA', 'manager'), sam('manager'), { ...inB, actorManagesOperatives: true }],
  'by somebody who may not delete anybody': [person('MIA', 'manager'), sam('operative'), inB],
  'themselves': [sam('admin'), sam('admin'), inB],
  'the company owner, whose own company is another one': [person('BEN', 'superAdmin'), sam('admin'), { ...inB, creatorUserId: 'SAM' }],
  'in their own company': [person('ANN', 'superAdmin'), sam('operative', 'organizations/b'), inB],
  'an account that names no company': [person('ANN', 'superAdmin'), sam('operative', null), inB],
  'the open company not given, as before': [person('ANN', 'superAdmin'), sam('operative'), { creatorUserId: 'ANN' }],
}

/** Sam's account as A keeps it, and his entry on the Operatives list of B. */
export const ACCOUNT = { firstName: 'Sam', surname: 'Lee', email: 'sam@x.test', mobileNumber: '07', isActive: true, tradeTypePreset: 'Electrician', payBasis: 'day', dayRate: 200 }
export const ENTRY = { firstName: 'S', lastName: 'Lee', name: 'S Lee', email: 'sam@x.test', phone: '07', isActive: false, tradeTypePreset: 'Electrician', payBasis: 'hourly', hourlyRate: 21 }
const copy = (over: object) => ({ user: ACCOUNT, row: ENTRY, actor: 'staff', privatePay: false, ...over }) as Parameters<typeof linkedRosterRowProfileFields>[0]
export const OWN_COMPANY_COPIES: Record<string, Parameters<typeof linkedRosterRowProfileFields>[0]> = {
  'another company: the name, never their status or pay': copy(HERE),
  'another company, turned on here': copy({ ...HERE, activeHere: true }),
  'another company, turned off here': copy({ ...HERE, activeHere: false, row: { ...ENTRY, isActive: true } }),
  'another company, privatePay on': copy({ ...HERE, privatePay: true }),
  'their own company': copy(AT_HOME),
  'an account that names no company': copy(NOT_KNOWN),
  'the companies not given, as before': copy({}),
  'by the person themselves': copy({ ...HERE, actor: 'self' }),
}

/** The entry Sam's first qualification makes in B. */
const entryFor = (organizationId: string, homeOrganizationId: unknown) => ({
  person: { id: 'SAM', email: 'sam@x.test', firstName: 'Sam', surname: 'Lee', payBasis: 'day', dayRate: 200, isActive: false, homeOrganizationId },
  organizationId, currencyCode: 'GBP', privatePay: false, nowMs: Date.UTC(2026, 11, 25, 9),
})
export const OWN_COMPANY_ENTRIES: Record<string, Parameters<typeof qualificationRowCreateDocument>[0]> = {
  'another company: no pay, and active': entryFor('B', 'organizations/A'),
  'another company, privatePay on': { ...entryFor('B', 'A'), privatePay: true },
  'their own company': entryFor('A', 'organizations/a'),
  'an account that names no company': entryFor('B', null),
}

const admin = (id: string, over: object = {}) => ({ id, email: `${id}@x.test`, role: 'admin', isActive: true, passwordSet: true, permissions: { adminAccess: true, operativeMode: false }, organizationId: 'B', ...over })
export const ADMINS = [admin('me'), admin('zed'), admin('sam', { organizationId: 'A' }), admin('cy', { homeOrganizationId: 'organizations/A' }), admin('ann', { organizationId: 'organizations/b' }), admin('new', { organizationId: null })]

export function ownCompanyCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...(args as never[])) ?? null }))

  for (const [name, input] of Object.entries(COMPANIES)) push('ownCompanyIsAnother', name, [input], ownCompanyIsAnother as never)
  for (const [name, input] of Object.entries(OWN_COMPANY_EDITS)) push('homeCompanyEditRefusal', `1.179.0: ${name}`, [input], homeCompanyEditRefusal as never)
  for (const [name, args] of Object.entries(OWN_COMPANY_DELETES)) push('userDeleteRefusal', name, args, userDeleteRefusal as never)
  for (const args of [['other_company', ' Sam '], ['other_company', ''], ['creator', 'Sam']]) push('userDeleteRefusalText', args.join(', '), args, userDeleteRefusalText as never)
  for (const [name, input] of Object.entries(OWN_COMPANY_COPIES)) push('linkedRosterRowProfileFields', name, [input], linkedRosterRowProfileFields as never)
  for (const [name, input] of Object.entries(OWN_COMPANY_ENTRIES)) push('qualificationRowCreateDocument', `1.179.0: ${name}`, [input], qualificationRowCreateDocument as never)
  push('superAdminSuccessors', '1.179.0: nobody whose own company is another one', [ADMINS, 'me', { organizationId: 'B' }], superAdminSuccessors as never)
  push('superAdminSuccessors', '1.179.0: the open company not given, as before', [ADMINS, 'me'], superAdminSuccessors as never)
  return out
}
