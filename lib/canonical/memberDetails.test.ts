import assert from 'node:assert/strict'
import test from 'node:test'
import * as bundle from './bundleEntry'
import { CARRIES_OVER, INVITATIONS, LEAVE_EMPLOYMENT, PAY_SEEN, PEOPLE, RECORD, ROW_PHONES, SAM, TEXTS, WRITES } from './memberDetails.samples'
import {
  linkedRosterRowProfileFields,
  MEMBER_DETAIL_FIELDS,
  MEMBER_DETAIL_OWN_FIELDS,
  OPERATIONAL_COLLECTION_PATHS,
  annualLeaveEmploymentInput,
  canViewPersonPay,
  detailsKeptHere,
  memberDetailText,
  memberDetailsFromInvitation,
  memberDetailsPath,
  memberDetailsWrites,
  memberLeaveCarriesOver,
  organizationDetailsPerson,
  organizationPayPerson,
  parseMemberDetails,
  parseUserDocument,
  screenMustListen,
  userDeleteWrites,
  type MemberDetailField,
} from './index'

const HOMES = ['A', 'a', ' organizations/A ', { path: 'organizations/A' }]
const NOT_VISITING = ['B', 'b', 'organizations/B', '', '  ', null, undefined, 7]
/** What nobody stores anywhere: what the reader gives an account without the field. */
const EMPTY = { id: 'SAM', organizationId: 'A', firstName: 'Sam', email: 'sam@x.test', operativeMode: true }
const DETAILS = { ...SAM } as Record<string, unknown>
for (const key of Object.keys(EMPTY)) delete DETAILS[key]
const ACCOUNT_VALUES = Object.values(DETAILS).filter((value) => typeof value !== 'boolean')

test('the record or the account: only somebody whose own company is another one', () => {
  for (const homeOrganizationId of HOMES) assert.equal(detailsKeptHere({ organizationId: 'B', homeOrganizationId }), true)
  for (const homeOrganizationId of NOT_VISITING) assert.equal(detailsKeptHere({ organizationId: 'B', homeOrganizationId }), false, String(homeOrganizationId))
})

test('in their own company nothing changes, for any field, record or no record, read or not: the very same person', () => {
  for (const organizationId of NOT_VISITING)
    for (const read of ['loading', 'loaded', 'failed'] as const)
      for (const record of [null, RECORD]) {
        const person = { ...SAM, organizationId }
        assert.equal(organizationDetailsPerson({ organizationId: 'B', person, record, read }), person)
        assert.equal(organizationDetailsPerson({ organizationId: 'B', person: SAM, homeOrganizationId: organizationId ?? null, record, read }), SAM)
      }
})

test('in another company every field is the record\'s', () => {
  const here = organizationDetailsPerson(PEOPLE['another company, its record']) as Record<string, unknown>
  for (const field of MEMBER_DETAIL_FIELDS) assert.equal(here[field], field === 'mobileNumber' ? '07000 000002' : RECORD[field], field)
  assert.deepEqual(Object.keys(here).sort(), [...Object.keys(EMPTY), ...MEMBER_DETAIL_FIELDS].sort(), 'nothing else of the record, no older name of the account')
  for (const [name, value] of Object.entries(EMPTY)) assert.equal(here[name], value)
})

test('one field on the record: that one, and nothing of the account for the others', () => {
  for (const field of MEMBER_DETAIL_FIELDS) {
    const here = organizationDetailsPerson({ organizationId: 'B', person: SAM, record: { [field]: RECORD[field] }, read: 'loaded' }) as Record<string, unknown>
    assert.deepEqual(here, { ...EMPTY, [field]: field === 'mobileNumber' ? '07000 000002' : RECORD[field] }, field)
  }
})

test('no record, on its way, not read: never a value of the account', () => {
  for (const name of ['another company, no record', 'another company, on its way', 'another company, could not be read', 'another company, a field in another type, and one that is no detail']) {
    const here = organizationDetailsPerson(PEOPLE[name])
    assert.deepEqual(here, EMPTY, name)
    for (const value of ACCOUNT_VALUES) assert.ok(!JSON.stringify(here).includes(JSON.stringify(value)), `${name}: ${value}`)
  }
  assert.ok(ACCOUNT_VALUES.length > 10)
})

test('nothing set here reads as nothing set: this company\'s leave settings, and Timesheets by the employment type here', () => {
  const read = (operativeMode: boolean, employmentType?: string, record: object = {}) =>
    parseUserDocument('SAM', organizationDetailsPerson({ organizationId: 'B', person: { ...SAM, operativeMode, employmentType }, record, read: 'loaded' }), {
      annualLeaveDefaults: { daysPerYear: 20, startMonth: 9, endMonth: 8, carriesOver: true },
    })!
  const nothing = read(true)
  assert.deepEqual(
    [nothing.annualLeaveEnabled, nothing.annualLeaveDaysPerYear, nothing.annualLeaveYearStartMonth, nothing.annualLeaveYearEndMonth, nothing.annualLeaveCarriesOver, nothing.annualLeaveYearAllowance, nothing.employmentStartDayKey],
    [true, 20, 9, 8, true, null, null]
  )
  assert.deepEqual([nothing.mobileNumber, nothing.profilePhotoURL, nothing.profilePhotoUpdatedAtMs, nothing.tradeTypePreset, nothing.tradeTypeCustom], [null, null, null, null, null])
  assert.equal(nothing.timesheetsEnabled, true, 'an operative; the account says off')
  assert.equal(read(false, 'paye').timesheetsEnabled, false)
  assert.equal(read(false, 'self_employed').timesheetsEnabled, true)
  assert.equal(read(false, 'paye', { timesheetsEnabled: true }).timesheetsEnabled, true)
  // With the pay of this company, in either order.
  const payProfile = { subjectId: 'SAM', fields: { employmentType: 'paye' } }
  const pay = (person: Record<string, unknown>) => organizationPayPerson({ organizationId: 'B', person, payProfile })
  const details = (person: Record<string, unknown>) => organizationDetailsPerson({ organizationId: 'B', person, record: RECORD, read: 'loaded' })
  assert.deepEqual(pay(details({ ...SAM })), details(pay({ ...SAM })))
})

test('a record: the known fields in their own type', () => {
  for (const nothing of [null, undefined, [], 'x', {}, { updatedBy: 'ANN' }]) assert.deepEqual(parseMemberDetails(nothing), {})
  assert.deepEqual(Object.keys(parseMemberDetails(RECORD)).sort(), [...MEMBER_DETAIL_FIELDS].sort())
  const wrong: Record<MemberDetailField, unknown> = {
    mobileNumber: 7, profilePhotoURL: '  ', profilePhotoUpdatedAt: null, tradeTypePreset: {}, tradeTypeCustom: null, employmentStartDate: 5,
    annualLeaveEnabled: 'true', annualLeaveDaysPerYear: '22', annualLeaveYearStartMonth: Number.NaN, annualLeaveYearEndMonth: null,
    annualLeaveCarriesOver: 1, annualLeaveYearAllowance: Infinity, annualLeaveYearAllowanceKey: 2026, timesheetsEnabled: null,
  }
  assert.deepEqual(parseMemberDetails(wrong), {})
})

test('a save in their own company is the save as it was given, for any field and writer', () => {
  const given = { set: { ...SAM, dayRate: 250, updatedBy: 'ANN' }, remove: ['tradeTypeCustom', 'phone', 'vatNumber'], serverTimeFields: ['profilePhotoUpdatedAt', 'updatedAt'] }
  for (const homeOrganizationId of NOT_VISITING)
    for (const isAdmin of [true, false])
      assert.deepEqual(memberDetailsWrites({ organizationId: 'B', homeOrganizationId, userId: 'SAM', ...given, writer: { userId: 'MAX', isAdmin } }), { account: given, record: null, refused: [] })
})

test('a save in another company: every detail on its record, none on the account', () => {
  for (const field of MEMBER_DETAIL_FIELDS) {
    const plan = memberDetailsWrites({ organizationId: 'B', homeOrganizationId: 'A', userId: 'SAM', set: { [field]: RECORD[field], firstName: 'Sammy' }, writer: { userId: 'ANN', isAdmin: true, platform: 'web' } })
    assert.deepEqual(plan, {
      account: { set: { firstName: 'Sammy' }, remove: [], serverTimeFields: [] },
      record: { path: 'organizations/B/memberDetails/SAM', set: { [field]: RECORD[field], updatedBy: 'ANN', updatedFrom: 'web' }, remove: [], serverTimeFields: ['updatedAt'] },
      refused: [],
    })
    const taken = memberDetailsWrites({ organizationId: 'B', homeOrganizationId: 'A', userId: 'SAM', remove: [field], writer: { userId: 'ANN', isAdmin: true } })
    assert.deepEqual([taken.account.remove, taken.record?.remove], [[], [field]])
  }
  const all = memberDetailsWrites(WRITES['an admin, every detail'])
  assert.deepEqual(all.account, { set: {}, remove: [], serverTimeFields: [] }, 'its metadata alone is no save of the account')
  assert.deepEqual(all.record?.serverTimeFields, ['profilePhotoUpdatedAt', 'updatedAt'])
  const mixed = memberDetailsWrites(WRITES['an admin, the trade and a name'])
  assert.deepEqual(mixed.account, { set: { firstName: 'Sammy' }, remove: ['lineManager'], serverTimeFields: ['updatedAt'] })
  assert.deepEqual([mixed.record?.set.tradeTypePreset, mixed.record?.remove], ['plumber', ['tradeTypeCustom']])
  const older = memberDetailsWrites(WRITES['an admin, the mobile number under an older name'])
  assert.deepEqual([older.record?.set.mobileNumber, older.record?.remove, older.account.remove], ['07000 000002', ['profilePhotoURL'], []])
  assert.equal(memberDetailsWrites(WRITES['an admin, nothing of the record']).record, null)
})

test('the person writes their own mobile number and photo, nobody else but an admin any', () => {
  for (const field of MEMBER_DETAIL_FIELDS) {
    const own = memberDetailsWrites({ organizationId: 'B', homeOrganizationId: 'A', userId: 'SAM', set: { [field]: RECORD[field] }, writer: { userId: 'SAM' } })
    assert.deepEqual([own.record != null, own.refused], MEMBER_DETAIL_OWN_FIELDS.includes(field) ? [true, []] : [false, [field]], field)
    const other = memberDetailsWrites({ organizationId: 'B', homeOrganizationId: 'A', userId: 'SAM', set: { [field]: RECORD[field] }, writer: { userId: 'MAX' } })
    assert.deepEqual([other.record, other.refused, other.account.set], [null, [field], {}], field)
  }
  assert.deepEqual(memberDetailsWrites(WRITES['the person, their trade']).refused, ['tradeTypePreset'])
  assert.deepEqual(memberDetailsWrites({ organizationId: 'B', homeOrganizationId: 'A', userId: 'S/M', set: { mobileNumber: '1' }, writer: { userId: 'ANN', isAdmin: true } }).refused, ['mobileNumber'])
})

test('what a page shows', () => {
  assert.deepEqual(Object.values(TEXTS).map((args) => memberDetailText(...args)), ['Plumber', '22', 'Not set', '…', 'Not loaded'])
})

test('the record is known to the lists of collections and to Delete user, and packed', () => {
  assert.equal(memberDetailsPath('B', 'SAM'), 'organizations/B/memberDetails/SAM')
  for (const [org, uid] of [['', 'SAM'], ['B', ' '], ['B/x', 'SAM'], ['B', 'a/b'], [null, undefined]]) assert.equal(memberDetailsPath(org, uid), null)
  assert.equal(OPERATIONAL_COLLECTION_PATHS.memberDetails, 'organizations/{orgId}/memberDetails')
  assert.equal(screenMustListen('memberDetails'), true)
  const paths = (actorManagesOperatives: boolean) =>
    userDeleteWrites({ orgId: 'B', user: { id: 'SAM', email: 'sam@x.test' }, actorManagesOperatives } as unknown as Parameters<typeof userDeleteWrites>[0])
      .flatMap((step) => step.writes)
      .filter((entry) => entry.path === 'organizations/B/memberDetails/SAM')
  assert.deepEqual(paths(false), [{ op: 'delete', path: 'organizations/B/memberDetails/SAM', optional: true }])
  assert.deepEqual(paths(true), [], 'only an admin may delete it')
  for (const name of ['detailsKeptHere', 'organizationDetailsPerson', 'memberDetailsWrites', 'memberDetailText', 'memberDetailsPath', 'parseMemberDetails', 'memberLeaveCarriesOver', 'memberDetailsFromInvitation']) assert.equal(typeof (bundle as Record<string, unknown>)[name], 'function', name)
})

test('leave here: carried over as this company has it, by the type this company gave them, never the account\'s', () => {
  assert.deepEqual(Object.values(CARRIES_OVER).map(memberLeaveCarriesOver), [true, false, true, false])
  assert.deepEqual(
    Object.values(LEAVE_EMPLOYMENT).map((input) => annualLeaveEmploymentInput(input)?.employmentType ?? null),
    ['paye', null, null, null, 'self_employed']
  )
  assert.equal(annualLeaveEmploymentInput(LEAVE_EMPLOYMENT['another company, no type here']), null, 'the whole year counts, by the settings here')
})

test('their own row here keeps its phone while they have no mobile number here, unless this save took it off', () => {
  assert.deepEqual(
    Object.values(ROW_PHONES).map((input) => {
      const { set, remove } = linkedRosterRowProfileFields(input)
      return remove.includes('phone') || set.phone === null ? 'cleared' : (set.phone ?? 'kept')
    }),
    ['07000 000003', 'kept', 'cleared', 'kept', 'cleared']
  )
})

test('an invitation’s details are offered until an admin has set one here, but for what the person set themselves', () => {
  const offered = Object.fromEntries(Object.entries(INVITATIONS).map(([name, input]) => [name, memberDetailsFromInvitation(input)]))
  const all = { mobileNumber: '07000 000004', tradeTypePreset: 'roofer', annualLeaveDaysPerYear: 18, timesheetsEnabled: false }
  assert.deepEqual(offered, {
    'nothing kept here yet': all,
    'only a mobile number, set by the person: theirs stays': { ...all, mobileNumber: '07000 000005' },
    'an admin has set a detail here': {},
    'the invitation of another company': {},
    'no invitation': {},
  })
})

test('an operative\'s pay is shown to an Operatives manager only where the server gives it to them', () => {
  const seen = Object.fromEntries(Object.entries(PAY_SEEN).map(([name, args]) => [name, canViewPersonPay(...args)]))
  assert.deepEqual(seen, {
    'an Operatives manager, neither company given: as before': true,
    'an Operatives manager of this company': true,
    'an Operatives manager whose account names no company': true,
    'an Operatives manager whose own company is another one': false,
    'the same, an operative with no login': false,
    'the same, their own pay': true,
    'the same, on a timesheet they do not review': false,
    'a line manager whose own company is another one, on the timesheet they review': true,
    'an administrator here whose own company is another one': true,
  })
  // With one company the two inputs never change an answer, wherever the toggles are stored.
  for (const viewer of [PAY_SEEN['an Operatives manager of this company'][0], { id: 'X', role: 'manager', permissions: { manager: true, operatives: true } }, { id: 'Y', role: 'manager', manager: true }]) {
    const [, subject, roster] = PAY_SEEN['an Operatives manager of this company']
    for (const context of ['profile', 'timesheetReview'] as const) {
      assert.equal(canViewPersonPay(viewer, subject, roster, { context, organizationId: 'B', viewerHomeOrganizationId: 'B' }), canViewPersonPay(viewer, subject, roster, { context }))
    }
  }
})
