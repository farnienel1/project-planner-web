import assert from 'node:assert/strict'
import test from 'node:test'
import { ADMINS, COMPANIES, MISSING_RATES, OTHER_COMPANY_PAY, OWN_COMPANY_COPIES, OWN_COMPANY_DELETES, OWN_COMPANY_EDITS, OWN_COMPANY_ENTRIES, PAID_AT_A } from './ownCompany.samples'
import {
  PAY_PROFILE_FIELDS,
  USER_DELETE_REFUSAL_MESSAGES,
  canDeleteUser,
  homeCompanyEditRefusal,
  linkedRosterRowProfileFields,
  organizationUsersMissingPayRate,
  ownCompanyIsAnother,
  payEditorStartingValues,
  qualificationRowCreateDocument,
  superAdminSuccessors,
  userDeleteRefusal,
  userDeleteRefusalText,
  type UserDeleteRefusal,
} from './index'

let seed = 109
/** A repeatable 0 to n - 1 (the high digits of the generator: its low ones go round in circles). */
const next = (n: number) => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return Math.floor((seed / 2147483648) * n)
}
const pick = <T>(rows: ReadonlyArray<T>): T => rows[next(rows.length)]
const answers = <T, R>(rows: Record<string, T>, run: (input: T) => R) => Object.fromEntries(Object.entries(rows).map(([name, input]) => [name, run(input)]))

const HOMES: ReadonlyArray<unknown> = ['A', 'a', ' A ', 'organizations/A', '/organizations/a', { path: 'organizations/A' }, 'B', 'b', 'organizations/B', { path: 'organizations/b' }, '', '  ', null, undefined, 7]
const IN_B = (home: unknown) => ['B', 'b', 'organizations/B'].includes(home as string) || (home as { path?: string } | null)?.path === 'organizations/b'
const IN_A = (home: unknown) => (typeof home === 'string' && /a\s*$/i.test(home)) || (home as { path?: string } | null)?.path === 'organizations/A'

test('P796: whose own company is another one; not known is nobody', () => {
  assert.deepEqual(answers(COMPANIES, ownCompanyIsAnother), {
    'another company': true,
    'stored as a path': true,
    'their own company, in another letter case': false,
    'an account that names no company': false,
    'a blank one': false,
    'no company open': false,
  })
  for (const home of HOMES) assert.equal(ownCompanyIsAnother({ organizationId: 'B', homeOrganizationId: home }), IN_A(home), JSON.stringify(home))
})

test('P796 1, 4: pay while privatePay is off, the photo, the mobile number and the email are changed in the own company only', () => {
  const sam = "Change this in Sam's own company."
  assert.deepEqual(answers(OWN_COMPANY_EDITS, homeCompanyEditRefusal), {
    'a day rate, privatePay off': sam,
    'a day rate, privatePay not said': sam,
    'a day rate, privatePay on': null,
    'the employment type only, privatePay off': sam,
    'the employment type and Timesheets, privatePay on': sam,
    'a day rate in their own company': null,
    'a day rate, an account that names no company': null,
    'the mobile number': sam,
    'the photo': "Change this in this person's own company.",
    'the mobile number, by the person themselves': null,
    'the photo, by the person themselves': null,
    'the trade, by the person themselves': sam,
    'the mobile number in their own company': null,
    'the name': null,
    'the name and email': sam,
    'the email, by the person themselves': null,
    'the email in their own company': null,
  })
})

const CONTACT = ['email', 'mobileNumber', 'profilePhotoURL', 'profilePhotoUpdatedAt']
const ALWAYS = ['materials', 'permissions.siteAudit', 'permissions', 'tradeTypePreset', 'annualLeaveEnabled', 'timesheetsEnabled', 'employmentStartDate']
const NEVER = ['firstName', 'role', 'isActive', 'hasNoLineManager', 'updatedAt']

test('P796 1, 4: any mix of fields: refused exactly when one of them is the own company’s', () => {
  let refused = 0
  for (let n = 0; n < 20000; n += 1) {
    const changedFields = [...PAY_PROFILE_FIELDS, ...CONTACT, ...ALWAYS, ...NEVER].filter(() => next(12) === 0)
    const input = { organizationId: 'B', homeOrganizationId: pick(HOMES), changedFields, firstName: 'Sam', privatePay: pick([true, false, null, undefined]), isSelf: pick([true, false, null, undefined]) }
    const has = (keys: readonly string[]) => changedFields.some((field) => keys.includes(field))
    const expected = IN_A(input.homeOrganizationId) &&
      (has(ALWAYS) || (input.privatePay !== true && has(PAY_PROFILE_FIELDS)) || (input.isSelf !== true && has(CONTACT)))
    assert.equal(homeCompanyEditRefusal(input) !== null, expected, JSON.stringify(input))
    refused += expected ? 1 : 0
  }
  assert.ok(refused > 3000 && refused < 12000, String(refused))
})

test('P796 2: a person of another company is never deleted here, and the words', () => {
  assert.deepEqual(answers(OWN_COMPANY_DELETES, (args) => userDeleteRefusal(...args)), {
    'an operative of another company': 'other_company',
    'an admin of another company, by an admin': 'other_company',
    'an operative of another company, by an Operatives manager': 'other_company',
    'a manager of another company, by an Operatives manager': 'operatives_only',
    'by somebody who may not delete anybody': 'not_admin',
    'themselves': 'self',
    'the company owner, whose own company is another one': 'creator',
    'in their own company': null,
    'an account that names no company': null,
    'the open company not given, as before': null,
  })
  assert.equal(userDeleteRefusalText('other_company', ' Sam '), "Sam's account belongs to another company, so it can only be deleted there.")
  assert.equal(userDeleteRefusalText('other_company'), "This person's account belongs to another company, so it can only be deleted there.")
  assert.equal(userDeleteRefusalText('other_company', '$& Lee'), "$& Lee's account belongs to another company, so it can only be deleted there.")
  for (const [refusal, message] of Object.entries(USER_DELETE_REFUSAL_MESSAGES)) {
    if (refusal !== 'other_company') assert.equal(userDeleteRefusalText(refusal as UserDeleteRefusal, 'Sam'), message)
  }
})

test('P796 2: whoever asks, about anybody: as before for a person of this company, never yes for one of another', () => {
  const role = () => ({ isSuperAdmin: next(4) === 0, isAdmin: next(3) === 0, isManager: next(2) === 0, isOperativeMode: next(3) === 0 })
  const someone = () => ({ id: pick(['u1', 'u2', 'U2', 'u3']), email: pick(['one@x.test', 'two@x.test', '']), role: role(), formerUserIds: pick([[], ['u3']]) })
  const seen = new Set<string>()
  for (let n = 0; n < 20000; n += 1) {
    const [actor, target, home] = [someone(), someone(), pick(HOMES)]
    const options = { creatorUserId: pick(['u1', 'u9', null]), actorManagesOperatives: next(2) === 0 }
    const before = userDeleteRefusal(actor, target, options)
    const asked = [actor, { ...target, homeOrganizationId: home }, { ...options, organizationId: 'B' }] as const
    const now = userDeleteRefusal(...asked)
    assert.equal(now, IN_A(home) && (before === null || before === 'admin_needs_super_admin') ? 'other_company' : before)
    if (IN_A(home)) assert.equal(canDeleteUser(...asked), false)
    seen.add(`${before} ${now}`)
  }
  assert.ok(seen.has('null null') && seen.has('null other_company') && seen.has('admin_needs_super_admin other_company'), [...seen].join('; '))
})

test('P796 5: of a person of another company their account’s status and pay are never copied', () => {
  const name = { firstName: 'Sam', lastName: 'Lee', name: 'Sam Lee' }
  const all = { set: { ...name, isActive: true, payBasis: 'day', dayRate: 200 }, remove: ['hourlyRate'] }
  assert.deepEqual(answers(OWN_COMPANY_COPIES, linkedRosterRowProfileFields), {
    'another company: the name, never their status or pay': { set: name, remove: [] },
    'another company, turned on here': { set: { ...name, isActive: true }, remove: [] },
    'another company, turned off here': { set: { ...name, isActive: false }, remove: [] },
    'another company, privatePay on': { set: name, remove: [] },
    'their own company': all,
    'an account that names no company': all,
    'the companies not given, as before': all,
    'by the person themselves': { set: name, remove: [] },
  })
})

test('P796 5: the entry a first qualification makes here takes neither their account’s pay nor its status', () => {
  const made = answers(OWN_COMPANY_ENTRIES, (input) => {
    const row = qualificationRowCreateDocument(input)
    return row.ok && [row.set.firstName, row.set.isActive, row.set.payBasis, row.set.dayRate, row.set.hourlyRate]
  })
  const taken = ['Sam', false, 'day', 200, 0]
  assert.deepEqual(made, {
    'another company: no pay, and active': ['Sam', true, undefined, 0, 0],
    'another company, privatePay on': ['Sam', true, undefined, undefined, undefined],
    'their own company': taken,
    'an account that names no company': taken,
  })
})

test('P796 5: any account over any entry: the same as before in the own company, less the two in another', () => {
  const pay = ['payBasis', 'dayRate', 'hourlyRate']
  let left = 0
  for (let n = 0; n < 20000; n += 1) {
    const user = {
      firstName: pick(['Sam', '']), surname: pick(['Lee', '']), email: pick(['sam@x.test', '']), mobileNumber: pick(['07', '08', '']), ghost: next(8) === 0,
      isActive: pick([true, false, undefined]), tradeTypePreset: pick(['Electrician', '']), payBasis: pick(['day', 'hourly', undefined]), dayRate: pick([200, undefined]), hourlyRate: pick([21, undefined]),
    }
    const row = pick([null, { firstName: 'S', lastName: 'Lee', name: 'S Lee', email: 'sam@x.test', phone: '07', mobileNumber: '07', isActive: next(2) === 0, payBasis: 'hourly', hourlyRate: 21 }, { payBasis: 'day', dayRate: 150 }])
    const base = { user, row, actor: pick(['staff', 'self'] as const), privatePay: next(3) === 0, kind: pick(['operatives', 'managers'] as const) }
    const before = linkedRosterRowProfileFields(base)
    const home = pick(HOMES)
    const now = linkedRosterRowProfileFields({ ...base, organizationId: 'B', homeOrganizationId: home })
    if (!IN_A(home)) {
      assert.deepEqual(now, before, JSON.stringify(base))
      if (IN_B(home)) assert.deepEqual(linkedRosterRowProfileFields({ ...base, organizationId: 'B', homeOrganizationId: home, activeHere: pick([true, false]) }), before)
      continue
    }
    const kept = { ...before.set }
    for (const key of base.actor === 'staff' ? ['isActive', ...pay] : []) delete kept[key]
    assert.deepEqual(now, { set: kept, remove: before.remove.filter((key) => base.actor === 'self' || !pay.includes(key)) }, JSON.stringify(base))
    left += Object.keys(before.set).length - Object.keys(kept).length
  }
  assert.ok(left > 1000)
})

test('P796 7: nobody whose own company is another one may be chosen as Super Admin; everybody else as before', () => {
  assert.deepEqual(superAdminSuccessors(ADMINS, 'me', { organizationId: 'B' }).map((row) => row.id), ['ann', 'new', 'zed'])
  for (let n = 0; n < 3000; n += 1) {
    const roster = Array.from({ length: next(7) }, (_, index) => ({
      id: `u${index}`, email: pick(['a@x.test', 'b@x.test', 'c@x.test', '']), role: pick(['admin', 'manager']), isActive: next(5) > 0, passwordSet: next(5) > 0,
      permissions: { adminAccess: next(2) === 0, operativeMode: next(6) === 0 }, organizationId: pick(HOMES),
    }))
    const me = pick(['u0', 'u1', 'nobody'])
    const now = superAdminSuccessors(roster, me, { organizationId: 'B' })
    assert.deepEqual(now, superAdminSuccessors(roster.filter((row) => !IN_A(row.organizationId)), me))
    assert.equal(now.some((row) => IN_A(row.organizationId)), false)
  }
})

test('P811: a company never starts from, or shows, the rate somebody has at another one, with private pay on or off', () => {
  const start = (name: string) => payEditorStartingValues(...OTHER_COMPANY_PAY[name])
  assert.deepEqual(answers(OTHER_COMPANY_PAY, (args) => payEditorStartingValues(...args).rate), {
    'another company, no record here, privatePay on': null,
    'another company, a record of 200, privatePay on': 200,
    'another company, a record with the employment type only, privatePay on': null,
    'another company, no record here, privatePay off': null,
    'another company, a record of 200, privatePay off': null,
    'another company, a record with the employment type only, privatePay off': null,
    'their own company, privatePay on': 250,
    'their own company in another letter case, privatePay off': 250,
    'an account that names no company': 250,
    'the open company not given, as before': 250,
  })
  // The employment type stays as read until this company stores one.
  assert.equal(start('another company, no record here, privatePay off').employmentType, 'self_employed')
  assert.equal(start('another company, a record with the employment type only, privatePay on').employmentType, 'paye')
  assert.ok(!JSON.stringify(start('another company, no record here, privatePay off')).includes('250'))
  assert.equal(start('their own company in another letter case, privatePay off').record, PAID_AT_A)
})

test('P811: who has no rate here: a rate at another company is none, and with private pay off it is not asked for', () => {
  assert.deepEqual(answers(MISSING_RATES, organizationUsersMissingPayRate), {
    "privatePay off: Sam's rate is changed at A only, so he is not listed": ['BEN'],
    'privatePay on: Sam has a rate at A and none here': ['SAM', 'BEN'],
    'privatePay on: B gave Sam a rate': ['BEN'],
    'in A, where the rate is': [],
  })
})
