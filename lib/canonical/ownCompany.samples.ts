/**
 * Contract fixtures for a person whose own company is another one (1.179.0, Android P796): their pay, mobile number and
 * photo, Delete user, what a save copies onto their Operatives entry or starts it with, and who may be chosen as Super
 * Admin; (Android P811) the rate a pay page of this company starts from, and who has none here; and (owner, 26 Dec) their
 * timesheet here, before and after it is signed. 1.191.0: who is Super Admin and who is active in the open company, and
 * what a change of level writes.
 * Plain JSON in; the expected answers are the rulebook's.
 */
import { linkedRosterRowProfileFields, ownStaffRows, staffRowsActiveWrites } from './linkedRosterRow'
import { ownCompanyIsAnother } from './orgLineManagers'
import { DEFAULT_INVOICING, DEFAULT_PAYROLL_POLICY } from './organizationSettings'
import { homeCompanyEditRefusal } from './orgSession'
import { organizationPayPerson, organizationUsersMissingPayRate, parsePayProfileDocument, payEditorStartingValues, payKeptInCompanyProfile } from './payProfile'
import { employmentTypeNotChosen, payRateChangeWrites, payRateRequiredError } from './payRate'
import { isActiveHere, isSuperAdminHere } from './orgRoster'
import { accountTypeChangeWrites } from './permissionLevels'
import { qualificationRowCreateDocument } from './qualificationLibrary'
import { canChangeSuperAdmin, superAdminSuccessors } from './superAdminChange'
import { signedTimesheetBookingRecord, timesheetLinesAsSigned } from './timesheetBookingChanges'
import { timesheetRateMissingNote } from './timesheetLines'
import { signedTimesheetChangeForPeriod, timesheetBookingDocuments, timesheetPayrollLines, timesheetSignedLiveLines, timesheetSignedSnapshot, type TimesheetPayrollLinesInput } from './timesheetPayrollLines'
import { userDeleteRefusal, userDeleteRefusalText } from './userDelete'
import { editUserAccess } from './userForms'
import { weeklyReportPayRows } from './weeklyReportPay'
import { weeklyReportTimesheetInputs } from './weeklyReportTimesheets'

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
  'the name': edit(['firstName', 'surname', 'updatedAt'], { privatePay: false }),
  'the name and email': edit(['firstName', 'surname', 'email', 'updatedAt'], { privatePay: false }),
  'the email, by the person themselves': edit(['email'], { isSelf: true }),
  'the email in their own company': edit(['email'], AT_HOME),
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

/** P811: Sam earns £250 a day at A; B is open. */
export const PAID_AT_A = { id: 'SAM', organizationId: 'organizations/A', firstName: 'Sam', employmentType: 'self_employed', payBasis: 'day', dayRate: 250 }
const recordOfB = (fields: Record<string, unknown>) => parsePayProfileDocument('SAM', { userId: 'SAM', ...fields })
export const RECORD_200 = recordOfB({ payBasis: 'day', dayRate: 200 })
const TYPE_ONLY = recordOfB({ employmentType: 'paye' })
type PayArgs = Parameters<typeof payEditorStartingValues>
const inCompany = (organizationId: string, privatePay: boolean) => ({ privatePay, organizationId })
export const OTHER_COMPANY_PAY: Record<string, PayArgs> = {
  'another company, no record here, privatePay on': [PAID_AT_A, null, inCompany('B', true)],
  'another company, a record of 200, privatePay on': [PAID_AT_A, RECORD_200, inCompany('B', true)],
  'another company, a record with the employment type only, privatePay on': [PAID_AT_A, TYPE_ONLY, inCompany('B', true)],
  'another company, no record here, privatePay off': [PAID_AT_A, null, inCompany('B', false)],
  'another company, a record of 200, privatePay off': [PAID_AT_A, RECORD_200, inCompany('B', false)],
  'another company, a record with the employment type only, privatePay off': [PAID_AT_A, TYPE_ONLY, inCompany('B', false)],
  'PAYE at another company, no record here': [{ ...PAID_AT_A, employmentType: 'paye' }, null, inCompany('B', false)],
  'their own company, privatePay on': [PAID_AT_A, null, inCompany('A', true)],
  'their own company in another letter case, privatePay off': [PAID_AT_A, null, inCompany('a', false)],
  'an account that names no company': [{ ...PAID_AT_A, organizationId: null }, null, inCompany('B', false)],
  'the open company not given, as before': [PAID_AT_A, null, { privatePay: false }],
}

const paid = (id: string, over: object = {}) => ({ id, email: `${id.toLowerCase()}@x.test`, isActive: true, organizationId: 'B', employmentType: 'self_employed', firstName: id, ...over })
const ROSTER_OF_B = [
  { ...PAID_AT_A, email: 'sam@x.test', isActive: true },
  paid('ANN', { payBasis: 'day', dayRate: 180 }),
  paid('BEN'),
  paid('CY', { employmentType: 'paye' }),
]
type MissingInput = Parameters<typeof organizationUsersMissingPayRate>[0]
export const MISSING_RATES: Record<string, MissingInput> = {
  'privatePay off, an app that does not read pay profiles then: Sam is not listed': { organizationId: 'B', privatePay: false, roster: ROSTER_OF_B },
  'privatePay off, his pay here read: Sam has none here': { organizationId: 'B', privatePay: false, otherCompanyPayRead: true, roster: ROSTER_OF_B, payProfiles: [] },
  'privatePay off, his pay here read: B gave Sam a rate': { organizationId: 'B', privatePay: false, otherCompanyPayRead: true, roster: ROSTER_OF_B, payProfiles: [RECORD_200] },
  'privatePay on: Sam has a rate at A and none here': { organizationId: 'B', privatePay: true, roster: ROSTER_OF_B, payProfiles: [] },
  'privatePay on: B gave Sam a rate': { organizationId: 'B', privatePay: true, roster: ROSTER_OF_B, payProfiles: [RECORD_200] },
  'in A, where the rate is': { organizationId: 'A', privatePay: false, roster: ROSTER_OF_B.slice(0, 1) },
}

type KeptInput = Parameters<typeof payKeptInCompanyProfile>[0]
export const PAY_KEPT_HERE: Record<string, KeptInput> = {
  'another company, privatePay off': HERE,
  'another company, privatePay on': { ...HERE, privatePay: true },
  'their own company, privatePay off': { ...AT_HOME, privatePay: false },
  'their own company, privatePay on': { ...AT_HOME, privatePay: true },
  'an account that names no company, privatePay off': NOT_KNOWN,
}

/** Sam's sheet at B for two booked days: `person` is what `organizationPayPerson` answers for him there. */
const POLICY = { ...DEFAULT_PAYROLL_POLICY, standardDayStart: '07:30', standardDayEnd: '16:00', unpaidBreakMinutes: 30, breakWindowStart: '12:00', breakWindowEnd: '12:30', weekdayOutsideStandardMultiplier: 1.5, paidHoursDerived: true }
const SIGNED_AT = '2026-12-11T17:00:00.000Z'
export function sheetAtB(over: { person?: Record<string, unknown>; history?: object[] } = {}): TimesheetPayrollLinesInput {
  return {
    person: { email: 'sam@x.test', ...(over.person ?? organizationPayPerson({ organizationId: 'B', person: PAID_AT_A })), id: 'SAM' },
    otherCompanyPerson: true,
    aliasUserIds: [],
    bookings: [7, 8].map((day) => ({ id: `BK-${day}`, operativeId: 'SAM', projectId: 'JOB', date: `2026-12-0${day}T00:00:00.000Z`, timeSlot: 'FULL DAY', status: 'Confirmed' })),
    managerSiteBookings: [], operatives: [], jobs: [{ id: 'JOB', jobNumber: 'J-1', siteName: 'Station Rd' }],
    payRateHistory: (over.history ?? []) as never,
    policyState: { current: POLICY, prior: null, effectiveFrom: null, scheduled: null },
    period: { startDayKey: '2026-12-01', endDayKey: '2026-12-15' },
    timeZone: 'Europe/London',
  }
}
/** That sheet as Sam signed it while his lines still read `person`'s pay. */
export function signedAtB(person?: Record<string, unknown>) {
  const input = { ...sheetAtB(person ? { person } : {}), otherCompanyPerson: null }
  const record = signedTimesheetBookingRecord(timesheetSignedLiveLines(timesheetPayrollLines(input).lines), timesheetBookingDocuments(input.bookings, [], input.timeZone))
  return { operativeSignedAt: SIGNED_AT, operativeSignedByName: 'Sam Lee', operativeSignedBookings: record, operativeSignedBookingsAt: SIGNED_AT, operativeSignedBookingsSignedAt: SIGNED_AT, payrollLineReviews: {}, extraEntryReviews: {}, priceWorkEntries: [], expenseEntries: [] }
}
/** £200 a day, set by B from 1 December. */
export const RATE_OF_B = { id: 'H-1', userId: 'SAM', dayRate: 200, payBasis: 'day', effectiveAt: '2026-12-01T00:00:00.000Z', createdAt: '2026-12-12T09:00:00.000Z' }
type ChangeInput = Parameters<typeof signedTimesheetChangeForPeriod>[0]
const change = (sheet: object, live: TimesheetPayrollLinesInput): ChangeInput => ({ ...live, sheet: sheet as never, liveLoaded: true, payLoaded: true, selfSigned: false })
/** The same rate, set on 12 December, after the two days: every day before the first change of this company reads it. */
export const RATE_LATER = { ...RATE_OF_B, effectiveAt: '2026-12-12T00:00:00.000Z' }
const ratedSam = organizationPayPerson({ organizationId: 'B', person: PAID_AT_A, payProfile: RECORD_200 })
/** B's rate, set after the two days were signed. */
export const ratedLater = () => sheetAtB({ person: ratedSam, history: [RATE_LATER] })
/** `sheet` counter-signed the next day: the signed copy holds the lines as the line manager saw them. */
export function counterSignedAtB(person?: Record<string, unknown>) {
  const input = { ...sheetAtB(person ? { person } : {}), otherCompanyPerson: null }
  const sheet = { ...signedAtB(person), managerSignedAt: '2026-12-12T09:00:00.000Z', managerSignedByName: 'Lee Fox', managerSignedByUserId: 'LEE' }
  const copy = timesheetSignedSnapshot({ sheet, lines: timesheetPayrollLines(input).lines, approver: { userId: 'LEE', name: 'Lee Fox' }, person: { id: 'SAM', name: 'Sam Lee' }, approvedAtMs: Date.UTC(2026, 11, 12, 9), selfSigned: false, policyState: input.policyState, timeZone: input.timeZone })!
  return { ...sheet, weeklyReportOverride: { ...copy.override, approvedAt: '2026-12-12T09:00:00.000Z' } }
}
export const SIGNED_AT_B: Record<string, ChangeInput> = {
  "signed while A's £250 was read, no rate here: not sent back": change(signedAtB(PAID_AT_A), sheetAtB()),
  'signed with no rate, still none': change(signedAtB(), sheetAtB()),
  'signed with no rate, then B sets one: back with Sam': change(signedAtB(), sheetAtB({ history: [RATE_OF_B] })),
  'signed with no rate, then B sets one dated after the days: back with Sam': change(signedAtB(), ratedLater()),
  'signed off with no rate, then B sets one: back with the line manager': change(counterSignedAtB(), ratedLater()),
  "signed at A's £250, then B sets £200 dated after the days: not sent back": change(signedAtB(PAID_AT_A), ratedLater()),
  "signed off at A's £250, then B sets £200 dated after the days: not sent back": change(counterSignedAtB(PAID_AT_A), ratedLater()),
}
/** The Weekly report of the run with that sheet. */
export const reportAtB = (sheet: object, user: object = { otherCompanyPerson: true }) => {
  const { person, policyState, bookings, managerSiteBookings, operatives, jobs, payRateHistory, period, timeZone } = sheetAtB()
  const run = { weekStart: '2026-12-01T00:00:00.000Z', weekEnd: '2026-12-15T00:00:00.000Z', weekStartKey: '2026-12-01', weekEndKey: '2026-12-15' }
  return {
    users: [{ role: 'operative', operativeMode: true, passwordSet: true, isActive: true, firstName: 'Sam', surname: 'Lee', ...person, ...user }],
    storedSheets: [{ id: `timesheet_SAM_${Date.UTC(2026, 11, 1) / 1000}`, data: { userId: 'SAM', ...run, ...sheet } }],
    operatives, bookings, managerSiteBookings, jobs, payRateHistory, policyState, invoicing: DEFAULT_INVOICING, range: period, timeZone, bookingsCoverFromDayKey: '', nowMs: Date.UTC(2026, 11, 14),
  } as unknown as Parameters<typeof weeklyReportTimesheetInputs>[0]
}
/** The report's own pay of that run (`input`: `reportAtB`), as every app asks for it: the bookings, and the sheets it was given back. */
export function payRowsAtB(input: ReturnType<typeof reportAtB>, ids: string[] = ['SAM']) {
  const read = weeklyReportTimesheetInputs(input)
  const booked = (rows: unknown, collection: string, person: string) =>
    (rows as Array<Record<string, unknown>>).map((row) => ({ jobId: 'JOB', jobNumber: 'J-1', jobName: 'Station Rd', locationKind: 'project', ...row, collection, personId: String(row[person]), dayKey: String(row.date).slice(0, 10) }))
  return {
    people: [{ id: 'SAM', name: 'Sam Lee', role: 'Operative', ids, user: input.users[0], hasLineManager: true }],
    bookings: [...booked(input.bookings, 'bookings', 'operativeId'), ...booked(input.managerSiteBookings, 'managerSiteBookings', 'userId')],
    timesheetWeeks: read.weeks, sheets: read.sheets, organization: input.policyState, payRateHistory: input.payRateHistory,
    range: { start: '2026-12-01', end: '2026-12-15' }, timeZone: 'Europe/London', currency: 'GBP', showAllPay: true,
  } as unknown as Parameters<typeof weeklyReportPayRows>[0]
}
type AsSignedInput = Parameters<typeof timesheetLinesAsSigned>[0]
const asSigned = (sheet: object, live: TimesheetPayrollLinesInput, waitingFor: 'person' | null = null): AsSignedInput => ({ sheet: sheet as never, lines: timesheetPayrollLines(live).lines, change: { waitingFor } })
export const LINES_AS_SIGNED: Record<string, AsSignedInput> = {
  "signed at A's £250, no rate here: kept": asSigned(signedAtB(PAID_AT_A), sheetAtB()),
  "signed off at A's £250, B's rate dated after the days: kept": asSigned(counterSignedAtB(PAID_AT_A), ratedLater()),
  "signed at A's £250, back with Sam: today's": asSigned(signedAtB(PAID_AT_A), ratedLater(), 'person'),
  "signed at A's £250, B's rate on the days: today's": asSigned(signedAtB(PAID_AT_A), sheetAtB({ history: [RATE_OF_B] })),
  "signed with no rate: today's": asSigned(signedAtB(), sheetAtB()),
}
type RateNoteLines = Parameters<typeof timesheetRateMissingNote>[0]
export const RATE_NOTES: Record<string, RateNoteLines> = {
  'one day, its overtime line too': [{ dayKey: '2026-12-07', rateMissing: true }, { dayKey: '2026-12-07', rateMissing: true }, { dayKey: '2026-12-08' }],
  'two days': [{ dayKey: '2026-12-07', rateMissing: true }, { dayKey: '2026-12-08', rateMissing: true }],
  'every day has a rate': [{ dayKey: '2026-12-07' }],
  'no lines': [],
}

export const TYPES_HERE: Record<string, Parameters<typeof employmentTypeNotChosen>[0]> = {
  'another company, none stored here': { ...HERE, employmentType: null },
  'another company, a blank one': { ...HERE, employmentType: ' ' },
  'another company, self-employed here': { ...HERE, employmentType: 'self_employed' },
  'another company, PAYE here': { ...HERE, employmentType: 'paye' },
  'their own company, none stored': { ...AT_HOME, employmentType: null },
  'an account that names no company, none stored': { ...NOT_KNOWN, employmentType: null },
}

const savedInB = (person: object, opened: object = {}): Parameters<typeof payRateRequiredError> => [person, { ...HERE, opened }]
const DAY_RATE = { payBasis: 'day', dayRate: 200 }
/** What Edit user in B asks for: the first rate goes with a type somebody chose; a type may go alone. */
export const RATE_WITH_TYPE: Record<string, Parameters<typeof payRateRequiredError>> = {
  'a rate, no type chosen': savedInB(DAY_RATE),
  'a rate of 0, no type chosen': savedInB({ payBasis: 'day', dayRate: 0 }),
  'a rate and self-employed': savedInB({ ...DAY_RATE, employmentType: 'self_employed' }),
  'a rate and PAYE': savedInB({ ...DAY_RATE, employmentType: 'paye' }),
  'self-employed, no rate': savedInB({ employmentType: 'self_employed' }),
  'self-employed, a rate typed and taken out again': savedInB({ employmentType: 'self_employed', payBasis: 'day', dayRate: null }),
  'PAYE, no rate': savedInB({ employmentType: 'paye' }),
  'neither, only the name changed': savedInB({}),
  'a rate stored here without a type, only the name changed': savedInB(DAY_RATE, DAY_RATE),
  'a rate stored here without a type, changed': savedInB({ ...DAY_RATE, dayRate: 220 }, DAY_RATE),
  'a rate stored here without a type, taken out': savedInB({ payBasis: 'day', dayRate: null, employmentType: 'self_employed' }, DAY_RATE),
  'a type stored here, its rate taken out': savedInB({ employmentType: 'self_employed' }, { ...DAY_RATE, employmentType: 'self_employed' }),
  'their own company, self-employed, no rate': [{ employmentType: 'self_employed' }, { ...AT_HOME, opened: {} }],
  'their own company, a rate and no type': [DAY_RATE, { ...AT_HOME, opened: {} }],
}

/** 1.191.0. SAM is Super Admin of company A and an admin of B, which ANN made. */
const standing = (id: string, organizationId: unknown, over: object = {}) => ({ id, email: `${id.toLowerCase()}@x.test`, organizationId, role: 'admin', adminAccess: true, permissions: { adminAccess: true }, isActive: true, ...over })
const SAM = standing('SAM', 'A', { isSuperAdmin: true })
const AT_B = { organizationId: 'B', creatorUserId: 'ANN' }
export const SUPER_ADMINS: Record<string, Parameters<typeof isSuperAdminHere>[0]> = {
  'the mark is their own company’s': { ...AT_B, person: SAM },
  'the row names the open company, homeOrganizationId theirs': { ...AT_B, person: { ...SAM, organizationId: 'B', homeOrganizationId: 'A' } },
  'the creator, whose own company is another one': { ...AT_B, creatorUserId: 'SAM', person: { ...SAM, isSuperAdmin: false } },
  'in their own company': { organizationId: 'A', creatorUserId: 'X', person: SAM },
  'an account that names no company': { ...AT_B, person: { ...SAM, organizationId: null } },
  'who made the company is not known yet: the mark counts': { organizationId: 'B', creatorUserId: null, person: SAM },
  'no company given': { creatorUserId: 'ANN', person: SAM },
}
export const ACTIVE_HERE: Record<string, Parameters<typeof isActiveHere>[0]> = {
  'turned off here': { organizationId: 'B', person: SAM, membership: { role: 'admin', accountActive: false } },
  'turned off in their own company only': { organizationId: 'B', person: { ...SAM, isActive: false }, membership: { role: 'admin', accountActive: true } },
  'a membership that says nothing': { organizationId: 'B', person: { ...SAM, isActive: false }, membership: { role: 'admin' } },
  'the membership may not be read, turned off on the entry here': { organizationId: 'B', person: SAM, membership: null, staffRows: [{ isActive: false }] },
  'the membership may not be read, an old entry off and one on': { organizationId: 'B', person: SAM, membership: null, staffRows: [{ isActive: false }, { isActive: true }] },
  'neither': { organizationId: 'B', person: { ...SAM, isActive: false } },
  'their own company: the account': { organizationId: 'A', person: { ...SAM, isActive: false }, membership: { accountActive: true } },
  'an account that names no company: the account': { organizationId: 'B', person: { ...SAM, organizationId: null }, membership: { accountActive: false } },
}
const ENTRIES = [
  { collection: 'operatives', id: 'old', data: { email: 'sam@x.test', isActive: false } },
  { collection: 'managers', id: 'SAM', data: { email: 'sam@x.test', userId: 'SAM', isActive: true } },
  { collection: 'operatives', id: 'eve', data: { email: 'sam@x.test', linkedUserId: 'EVE', isActive: true } },
]
const entries = (over: object = {}) =>
  ({ organizationId: 'B', homeOrganizationId: 'A', user: { id: 'SAM', data: { ...SAM, organizationId: 'B', homeOrganizationId: 'A' } }, rows: ENTRIES, users: [], emailClaims: { 'sam@x.test': 'SAM' }, isActive: false, level: 'manager', ...over }) as unknown as Parameters<typeof staffRowsActiveWrites>[0]
const offNow = (rows: ReadonlyArray<{ data: object }>) => rows.map((row) => ({ ...row, data: { ...row.data, isActive: false } }))
/** In both lists, the Operatives entry holding a card; and one that "Keep one row" retired. */
const BOTH = [
  ENTRIES[1],
  { collection: 'operatives', id: 'kept', data: { email: 'sam@x.test', isActive: true, qualifications: [{ id: 'cscs', name: 'CSCS' }], updatedAt: '2026-12-20T09:00:00Z' } },
  { collection: 'operatives', id: 'a-retired', data: { email: 'sam@x.test', isActive: false, qualifications: [{ id: 'cscs', name: 'CSCS' }], updatedAt: '2026-12-01T09:00:00Z' } },
]
export const STAFF_ENTRIES: Record<string, Parameters<typeof staffRowsActiveWrites>[0]> = {
  'turned off here': entries(),
  'turned off here, noted on their membership': entries({ rows: BOTH, membership: { role: 'manager', accountActive: false } }),
  'turned off once more': entries({ rows: offNow(BOTH), membership: { role: 'manager', entriesTurnedOff: ['managers/SAM', 'operatives/kept'] } }),
  'turned off again, one of those noted turned on by a phone': entries({ rows: [offNow(BOTH)[0], ...BOTH.slice(1)], level: 'operative', membership: { role: 'operative', entriesTurnedOff: ['managers/SAM', 'operatives/kept'] } }),
  'turned on again, as noted': entries({ isActive: true, rows: offNow(BOTH), membership: { role: 'manager', entriesTurnedOff: ['managers/SAM', 'operatives/kept'] } }),
  'turned on again, an old entry that was off': entries({ isActive: true, rows: offNow(ENTRIES), membership: { role: 'manager', entriesTurnedOff: ['managers/SAM'] } }),
  'turned on again, none of those noted is theirs any more': entries({ isActive: true, rows: offNow(BOTH), membership: { entriesTurnedOff: ['operatives/eve'] } }),
  'turned on again, nothing noted': entries({ isActive: true, rows: offNow(BOTH), membership: { role: 'manager' } }),
  'turned on again after a phone turned them off': entries({ isActive: true, membership: { role: 'manager' } }),
  'turned on again, an operative whose Operatives entry alone was turned off': entries({ isActive: true, level: 'operative', membership: { role: 'operative' } }),
  'the email is given to another account': entries({ rows: [ENTRIES[0]], emailClaims: { 'sam@x.test': 'EVE' } }),
  // 1.192.0: the account as stored names their own company.
  'the account as stored, an entry linked to them and one on an email given to them': entries({
    user: { id: 'SAM', data: SAM },
    rows: [{ collection: 'managers', id: 'linked', data: { linkedUserId: 'SAM', isActive: true } }, { collection: 'operatives', id: 'claimed', data: { email: 'was@x.test', isActive: true } }, ENTRIES[2]],
    emailClaims: { 'was@x.test': 'SAM' },
    membership: { role: 'manager' },
  }),
  'their own company': entries({ homeOrganizationId: 'B', membership: { role: 'manager' } }),
}
const level = (person: object, over: object = {}) => ({ person, kind: 'manager', ...AT_B, members: { ANN: 'admin', SAM: 'admin', NIA: 'operative' }, ...over }) as unknown as Parameters<typeof accountTypeChangeWrites>[0]
const NIA = standing('NIA', null, { isSuperAdmin: true })
export const LEVELS: Record<string, Parameters<typeof accountTypeChangeWrites>[0]> = {
  'a Super Admin of another company, an admin here': level(SAM),
  'the creator, whose own company is another one': level(SAM, { creatorUserId: 'SAM' }),
  'a Super Admin of another company, the creator here not known': level(SAM, { creatorUserId: null }),
  'an account that names no company, on the list here': level(NIA),
  'an account that names no company, not on the list': level({ ...NIA, isSuperAdmin: false }, { members: { ANN: 'admin' } }),
}

export function ownCompanyCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...(args as never[])) ?? null }))

  for (const [name, input] of Object.entries(COMPANIES)) push('ownCompanyIsAnother', name, [input], ownCompanyIsAnother as never)
  for (const [name, input] of Object.entries(SUPER_ADMINS)) push('isSuperAdminHere', name, [input], isSuperAdminHere as never)
  for (const [name, input] of Object.entries(ACTIVE_HERE)) push('isActiveHere', name, [input], isActiveHere as never)
  for (const [name, input] of Object.entries(STAFF_ENTRIES)) {
    push('staffRowsActiveWrites', name, [input], staffRowsActiveWrites as never)
    push('ownStaffRows', name, [input], ownStaffRows as never)
  }
  for (const [name, input] of Object.entries(LEVELS)) push('accountTypeChangeWrites', `1.191.0: ${name}`, [input], accountTypeChangeWrites as never)
  const ann = standing('ANN', 'B', { isSuperAdmin: true })
  push('editUserAccess', 'an admin, a Super Admin of another company', [ann, SAM, AT_B], editUserAccess as never)
  push('canChangeSuperAdmin', 'a Super Admin of another company', [SAM, SAM, AT_B], canChangeSuperAdmin as never)
  for (const [name, input] of Object.entries(OWN_COMPANY_EDITS)) push('homeCompanyEditRefusal', `1.179.0: ${name}`, [input], homeCompanyEditRefusal as never)
  for (const [name, args] of Object.entries(OWN_COMPANY_DELETES)) push('userDeleteRefusal', name, args, userDeleteRefusal as never)
  for (const args of [['other_company', ' Sam '], ['other_company', ''], ['creator', 'Sam']]) push('userDeleteRefusalText', args.join(', '), args, userDeleteRefusalText as never)
  for (const [name, input] of Object.entries(OWN_COMPANY_COPIES)) push('linkedRosterRowProfileFields', name, [input], linkedRosterRowProfileFields as never)
  for (const [name, input] of Object.entries(OWN_COMPANY_ENTRIES)) push('qualificationRowCreateDocument', `1.179.0: ${name}`, [input], qualificationRowCreateDocument as never)
  for (const [name, args] of Object.entries(OTHER_COMPANY_PAY)) push('payEditorStartingValues', name, args, payEditorStartingValues as never)
  for (const [name, input] of Object.entries(MISSING_RATES)) push('organizationUsersMissingPayRate', name, [input], organizationUsersMissingPayRate as never)
  for (const [name, input] of Object.entries(PAY_KEPT_HERE)) push('payKeptInCompanyProfile', name, [input], payKeptInCompanyProfile as never)
  push('timesheetPayrollLines', 'another company, no rate here', [sheetAtB()], timesheetPayrollLines as never)
  push('timesheetPayrollLines', 'another company, a rate this company set', [sheetAtB({ history: [RATE_OF_B] })], timesheetPayrollLines as never)
  for (const [name, input] of Object.entries(SIGNED_AT_B)) push('signedTimesheetChangeForPeriod', name, [input], signedTimesheetChangeForPeriod as never)
  for (const [name, input] of Object.entries(LINES_AS_SIGNED)) push('timesheetLinesAsSigned', name, [input], timesheetLinesAsSigned as never)
  push('weeklyReportTimesheetInputs', '1.191.0: another company, signed at another rate, not signed off yet', [reportAtB(signedAtB(PAID_AT_A))], weeklyReportTimesheetInputs as never)
  push('weeklyReportTimesheetInputs', '1.191.0: the same sheet, the app does not say it is another company', [reportAtB(signedAtB(PAID_AT_A), {})], weeklyReportTimesheetInputs as never)
  push('weeklyReportPayRows', '1.192.0: another company, signed at 250 and not signed off yet, 180 here: paid as signed', [payRowsAtB(reportAtB(signedAtB(PAID_AT_A), { otherCompanyPerson: true, payBasis: 'day', dayRate: 180 }))], weeklyReportPayRows as never)
  push('weeklyReportPayRows', '1.192.0: the same sheet of somebody of this company: the rate here', [payRowsAtB(reportAtB(signedAtB(PAID_AT_A), { payBasis: 'day', dayRate: 180 }))], weeklyReportPayRows as never)
  for (const [name, input] of Object.entries(TYPES_HERE)) push('employmentTypeNotChosen', name, [input], employmentTypeNotChosen as never)
  for (const [name, args] of Object.entries(RATE_WITH_TYPE)) push('payRateRequiredError', name, args, payRateRequiredError as never)
  for (const [name, input] of Object.entries(RATE_NOTES)) push('timesheetRateMissingNote', name, [input], timesheetRateMissingNote as never)
  push('payRateChangeWrites', 'P811: the first rate of somebody who had none here is one row', [{ previousProfile: { rate: null }, nextProfile: { rate: 200, payBasis: 'day' }, history: [], effectiveDayKey: '2026-12-25', seedEffective: '2026-01-05T09:00:00.000Z', timeZone: 'Europe/London', userId: 'SAM' }], payRateChangeWrites as never)
  push('superAdminSuccessors', '1.179.0: nobody whose own company is another one', [ADMINS, 'me', { organizationId: 'B' }], superAdminSuccessors as never)
  push('superAdminSuccessors', '1.179.0: the open company not given, as before', [ADMINS, 'me'], superAdminSuccessors as never)
  return out
}
