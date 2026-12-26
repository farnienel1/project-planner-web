/**
 * Contract fixtures for the details a company keeps of a person whose own company is another one (`memberDetails.ts`).
 * Sam's own company is A; B is open. Plain JSON in; the expected answers are the rulebook's.
 */
import { annualLeaveEmploymentInput } from './annualLeaveBalance'
import { linkedRosterRowProfileFields } from './linkedRosterRow'
import { detailsKeptHere, memberDetailText, memberDetailsFromInvitation, memberDetailsPath, memberDetailsWrites, memberLeaveCarriesOver, organizationDetailsPerson, parseMemberDetails, type MemberDetailsRead } from './memberDetails'
import { canViewPersonPay } from './payProfile'

const AT_B = { organizationId: 'B', homeOrganizationId: 'A' }

/** Every detail on Sam's account, which is A's, under each name it has had. */
export const SAM = {
  id: 'SAM',
  organizationId: 'A',
  firstName: 'Sam',
  email: 'sam@x.test',
  operativeMode: true,
  mobileNumber: '07000 000001',
  mobile: '07000 000001',
  phone: '07000 000001',
  phoneNumber: '07000 000001',
  profilePhotoURL: 'https://x.test/a.jpg',
  photoURL: 'https://x.test/a.jpg',
  profilePhotoUpdatedAt: '2026-01-05T09:00:00.000Z',
  tradeTypePreset: 'electrician',
  tradeTypeCustom: 'A trade',
  employmentStartDate: '2020-02-03',
  annualLeaveEnabled: false,
  annualLeaveDaysPerYear: 31,
  annualLeaveYearStartMonth: 4,
  annualLeaveYearEndMonth: 3,
  annualLeaveCarriesOver: true,
  annualLeaveYearAllowance: 29,
  annualLeaveYearAllowanceKey: '2026-04-01',
  timesheetsEnabled: false,
}
/** Every detail B keeps of him. */
export const RECORD = {
  mobileNumber: ' 07000 000002 ',
  profilePhotoURL: 'https://x.test/b.jpg',
  profilePhotoUpdatedAt: '2026-03-02T09:00:00.000Z',
  tradeTypePreset: 'plumber',
  tradeTypeCustom: 'B trade',
  employmentStartDate: '2026-03-02',
  annualLeaveEnabled: true,
  annualLeaveDaysPerYear: 22,
  annualLeaveYearStartMonth: 1,
  annualLeaveYearEndMonth: 12,
  annualLeaveCarriesOver: false,
  annualLeaveYearAllowance: 18,
  annualLeaveYearAllowanceKey: '2026-01-01',
  timesheetsEnabled: true,
  updatedAt: '2026-03-02T09:00:00.000Z',
  updatedBy: 'ANN',
  updatedFrom: 'web',
}

type PersonInput = Parameters<typeof organizationDetailsPerson>[0]
const person = (over: Partial<PersonInput> = {}): PersonInput => ({ organizationId: 'B', person: SAM, record: RECORD, read: 'loaded', ...over })
export const PEOPLE: Record<string, PersonInput> = {
  'another company, its record': person(),
  'another company, no record': person({ record: null }),
  'another company, a record with the trade only': person({ record: { tradeTypePreset: 'plumber', updatedBy: 'ANN' } }),
  'another company, a field in another type, and one that is no detail': person({ record: { mobileNumber: 7, timesheetsEnabled: 'yes', annualLeaveDaysPerYear: '22', dayRate: 250, role: 'admin' } }),
  'another company, on its way': person({ read: 'loading' }),
  'another company, could not be read': person({ record: null, read: 'failed' }),
  'the signed-in person, whose organisation is the open one': person({ person: { ...SAM, organizationId: 'B' }, homeOrganizationId: 'organizations/A' }),
  'their own company': person({ organizationId: 'A' }),
  'their own company, not read': person({ organizationId: 'a', record: null, read: 'failed' }),
  'an account that names no company': person({ person: { ...SAM, organizationId: null } }),
}

type WriteInput = Parameters<typeof memberDetailsWrites>[0]
const ADMIN = { userId: 'ANN', isAdmin: true, platform: 'web' }
const OWN = { userId: 'SAM', isAdmin: false, platform: 'android' }
const write = (over: Partial<WriteInput> = {}): WriteInput => ({ ...AT_B, userId: 'SAM', writer: ADMIN, ...over })
export const WRITES: Record<string, WriteInput> = {
  'an admin, every detail': write({
    set: { ...Object.fromEntries(Object.entries(RECORD).filter(([key]) => key !== 'profilePhotoUpdatedAt' && !key.startsWith('updated'))), updatedBy: 'ANN', updatedFrom: 'web' },
    serverTimeFields: ['profilePhotoUpdatedAt', 'updatedAt'],
  }),
  'an admin, the trade and a name': write({ set: { tradeTypePreset: 'plumber', firstName: 'Sammy' }, remove: ['tradeTypeCustom', 'lineManager'], serverTimeFields: ['updatedAt'] }),
  'an admin, the mobile number under an older name': write({ set: { phone: '07000 000002' }, remove: ['mobile', 'photoURL'] }),
  'an admin, nothing of the record': write({ set: { firstName: 'Sammy', updatedBy: 'ANN' }, serverTimeFields: ['updatedAt'] }),
  'the person, their mobile number and photo': write({ writer: OWN, set: { mobileNumber: '07000 000003', profilePhotoURL: 'https://x.test/c.jpg' }, serverTimeFields: ['profilePhotoUpdatedAt', 'updatedAt'] }),
  'the person, their mobile number taken off': write({ writer: OWN, remove: ['mobileNumber'] }),
  'the person, their trade': write({ writer: OWN, set: { mobileNumber: '07000 000003', tradeTypePreset: 'plumber' } }),
  'somebody else': write({ writer: { userId: 'MAX', platform: 'web' }, set: { mobileNumber: '07000 000003' } }),
  'their own company': write({ organizationId: 'A', set: { tradeTypePreset: 'plumber', phone: '1', updatedBy: 'ANN' }, remove: ['tradeTypeCustom'], serverTimeFields: ['updatedAt'] }),
  'an account that names no company': write({ homeOrganizationId: null, set: { tradeTypePreset: 'plumber' } }),
}

export const TEXTS: Record<string, [unknown, MemberDetailsRead]> = {
  'a value': ['Plumber', 'loaded'],
  'a number': [22, 'loaded'],
  'nothing set': ['  ', 'loaded'],
  'on its way': ['Plumber', 'loading'],
  'could not be read': [null, 'failed'],
}

export const CARRIES_OVER = {
  'kept here, on': { keptHere: true, stored: true, companyDefault: false },
  'kept here, off': { keptHere: true, stored: false, companyDefault: true },
  'kept here, not set': { keptHere: true, stored: null, companyDefault: true },
  'their own company, not set': { keptHere: false, stored: null, companyDefault: true },
}

/**
 * Whose pay a manager of B with the Operatives toggle sees: the server gives an operative's to one whose own company B is,
 * never to one whose account names A. A line manager's timesheet review and one's own pay do not ask it.
 */
const OPS = { id: 'OPS', email: 'ops@x.test', isActive: true, role: 'manager', manager: true, operatives: true, permissions: { manager: true, operatives: true } }
const PAID = { id: 'PAT', email: 'pat@x.test', isActive: true, role: 'operative', operativeMode: true, assignedManagerUserIds: ['LINE'] }
const LINE = { id: 'LINE', email: 'line@x.test', isActive: true, role: 'manager', manager: true, permissions: { manager: true } }
const ROW = { id: 'row-1', email: null, catalogueOperative: true }
const PAY_ROSTER = [OPS, PAID, LINE]
const FROM_A = { organizationId: 'B', viewerHomeOrganizationId: 'A' }
export const PAY_SEEN: Record<string, Parameters<typeof canViewPersonPay>> = {
  'an Operatives manager, neither company given: as before': [OPS, PAID, PAY_ROSTER],
  'an Operatives manager of this company': [OPS, PAID, PAY_ROSTER, { organizationId: 'B', viewerHomeOrganizationId: 'b' }],
  'an Operatives manager whose account names no company': [OPS, PAID, PAY_ROSTER, { organizationId: 'B', viewerHomeOrganizationId: null }],
  'an Operatives manager whose own company is another one': [OPS, PAID, PAY_ROSTER, FROM_A],
  'the same, an operative with no login': [OPS, ROW, PAY_ROSTER, FROM_A],
  'the same, their own pay': [OPS, OPS, PAY_ROSTER, FROM_A],
  'the same, on a timesheet they do not review': [OPS, PAID, PAY_ROSTER, { ...FROM_A, context: 'timesheetReview' }],
  'a line manager whose own company is another one, on the timesheet they review': [LINE, PAID, PAY_ROSTER, { ...FROM_A, context: 'timesheetReview' }],
  'an administrator here whose own company is another one': [{ id: 'ADM', isActive: true, role: 'admin', adminAccess: true }, PAID, PAY_ROSTER, FROM_A],
}

const PAYE_HERE = { fields: { employmentType: 'paye' } }
const ACCOUNT_TYPE = { ...AT_B, person: { employmentType: 'self_employed' }, privatePay: false, payProfileRead: true }
export const LEAVE_EMPLOYMENT: Record<string, Parameters<typeof annualLeaveEmploymentInput>[0]> = {
  'another company, the type here': { ...ACCOUNT_TYPE, payProfile: PAYE_HERE },
  'another company, no type here': { ...ACCOUNT_TYPE, payProfile: { fields: { dayRate: 200 } } },
  'another company, no pay here': { ...ACCOUNT_TYPE, payProfile: null },
  'another company, pay not read': { ...ACCOUNT_TYPE, payProfileRead: false },
  'their own company, pay on the account': { ...ACCOUNT_TYPE, organizationId: 'A', payProfile: PAYE_HERE },
}

const ROW_COPY = { ...AT_B, user: { firstName: 'Sam', surname: 'Lee' }, row: { firstName: 'Sam', lastName: 'Lee', name: 'Sam Lee', phone: '07000 000002' }, actor: 'self' as const, privatePay: false }
export const ROW_PHONES: Record<string, Parameters<typeof linkedRosterRowProfileFields>[0]> = {
  'another company, a mobile number here': { ...ROW_COPY, user: { ...ROW_COPY.user, mobileNumber: '07000 000003' } },
  'another company, no mobile number here: the row keeps its phone': ROW_COPY,
  'another company, the mobile number just taken off': { ...ROW_COPY, previousMobile: '07000 000002' },
  'another company, another number taken off': { ...ROW_COPY, previousMobile: '07000 000009' },
  'their own company, no mobile number: as before': { ...ROW_COPY, organizationId: 'A' },
}

/** What an admin typed when Sam was invited to B: filled in on Edit user when it is opened, and asked again at Save. */
const INVITED = { organizationId: 'B', email: 'sam@x.test', role: 'operative', mobileNumber: '07000 000004', tradeTypePreset: 'roofer', annualLeaveDaysPerYear: 18, timesheetsEnabled: false }
export const INVITATIONS: Record<string, { organizationId: string; invitation: unknown; record?: unknown }> = {
  'nothing kept here yet': { organizationId: 'B', invitation: INVITED, record: null },
  'only a mobile number, set by the person: theirs stays': { organizationId: 'B', invitation: INVITED, record: { mobileNumber: '07000 000005' } },
  'an admin has set a detail here': { organizationId: 'B', invitation: INVITED, record: { mobileNumber: '07000 000005', annualLeaveDaysPerYear: 20 } },
  'the invitation of another company': { organizationId: 'B', invitation: { ...INVITED, organizationId: 'C' }, record: null },
  'no invitation': { organizationId: 'B', invitation: null, record: null },
}

export function memberDetailsCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...(args as never[])) ?? null }))
  push('detailsKeptHere', 'another company', [AT_B], detailsKeptHere as never)
  push('detailsKeptHere', 'their own company', [{ organizationId: 'a', homeOrganizationId: 'organizations/A' }], detailsKeptHere as never)
  push('detailsKeptHere', 'an account that names no company', [{ organizationId: 'B', homeOrganizationId: '' }], detailsKeptHere as never)
  push('memberDetailsPath', 'a path', ['B', ' SAM '], memberDetailsPath as never)
  push('memberDetailsPath', 'an id with a slash', ['B', 'SAM/x'], memberDetailsPath as never)
  push('parseMemberDetails', 'the record', [RECORD], parseMemberDetails as never)
  for (const [name, input] of Object.entries(PEOPLE)) push('organizationDetailsPerson', name, [input], organizationDetailsPerson as never)
  for (const [name, input] of Object.entries(INVITATIONS)) push('memberDetailsFromInvitation', name, [input], memberDetailsFromInvitation as never)
  for (const [name, input] of Object.entries(WRITES)) push('memberDetailsWrites', name, [input], memberDetailsWrites as never)
  for (const [name, args] of Object.entries(TEXTS)) push('memberDetailText', name, args, memberDetailText as never)
  for (const [name, input] of Object.entries(CARRIES_OVER)) push('memberLeaveCarriesOver', name, [input], memberLeaveCarriesOver as never)
  for (const [name, input] of Object.entries(LEAVE_EMPLOYMENT)) push('annualLeaveEmploymentInput', name, [input], annualLeaveEmploymentInput as never)
  for (const [name, args] of Object.entries(PAY_SEEN)) push('canViewPersonPay', name, args as unknown[], canViewPersonPay as never)
  for (const [name, input] of Object.entries(ROW_PHONES)) push('linkedRosterRowProfileFields', name, [input], linkedRosterRowProfileFields as never)
  return out
}
