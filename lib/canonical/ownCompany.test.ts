import assert from 'node:assert/strict'
import test from 'node:test'
import { ADMINS, COMPANIES, MISSING_RATES, OTHER_COMPANY_PAY, OWN_COMPANY_COPIES, OWN_COMPANY_DELETES, OWN_COMPANY_EDITS, OWN_COMPANY_ENTRIES, PAID_AT_A, PAY_KEPT_HERE, RATE_NOTES, RATE_OF_B, RATE_WITH_TYPE, SIGNED_AT_B, TYPES_HERE, counterSignedAtB, ratedLater, sheetAtB, signedAtB } from './ownCompany.samples'
import { timesheetHoursRateLine } from './timesheetPayLineText'
import {
  EMPLOYMENT_TYPE_REQUIRED_MESSAGE,
  PAY_PROFILE_FIELDS,
  PAY_RATE_REQUIRED_MESSAGE,
  employmentTypeNotChosen,
  payRateRequiredError,
  USER_DELETE_REFUSAL_MESSAGES,
  canDeleteUser,
  homeCompanyEditRefusal,
  linkedRosterRowProfileFields,
  organizationPayPerson,
  organizationUsersMissingPayRate,
  overlayPayProfile,
  ownCompanyIsAnother,
  payEditorStartingValues,
  payKeptInCompanyProfile,
  qualificationRowCreateDocument,
  signedTimesheetBookingRecord,
  signedTimesheetChangeForPeriod,
  superAdminSuccessors,
  timesheetLinesAsSigned,
  timesheetPayrollLines,
  timesheetRateMissingNote,
  timesheetSignedLiveLines,
  timesheetSignedSnapshot,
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
    // 26 Dec: with no mobile number in this company its own entry keeps its phone.
    const phone = user.mobileNumber ? [] : ['phone', 'mobileNumber']
    for (const key of phone) delete kept[key]
    assert.deepEqual(now, { set: kept, remove: before.remove.filter((key) => !phone.includes(key) && (base.actor === 'self' || !pay.includes(key))) }, JSON.stringify(base))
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
    assert.deepEqual(now, superAdminSuccessors(roster.filter((row) => row.id === me || !IN_A(row.organizationId)), me))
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
    'another company, a record of 200, privatePay off': 200,
    'another company, a record with the employment type only, privatePay off': null,
    'PAYE at another company, no record here': null,
    'their own company, privatePay on': 250,
    'their own company in another letter case, privatePay off': 250,
    'an account that names no company': 250,
    'the open company not given, as before': 250,
  })
  // Nor their employment type: only one this company stores counts (owner, 26 Dec).
  for (const name of ['another company, no record here, privatePay off', 'another company, no record here, privatePay on', 'PAYE at another company, no record here']) assert.equal(start(name).employmentType, null, name)
  for (const on of ['on', 'off']) assert.equal(start(`another company, a record with the employment type only, privatePay ${on}`).employmentType, 'paye')
  assert.ok(!JSON.stringify(start('another company, no record here, privatePay off')).includes('250'))
  assert.equal(start('their own company in another letter case, privatePay off').record, PAID_AT_A)
})

test('P811: who has no rate here: a rate at another company is none', () => {
  assert.deepEqual(answers(MISSING_RATES, organizationUsersMissingPayRate), {
    'privatePay off, an app that does not read pay profiles then: Sam is not listed': ['BEN'],
    'privatePay off, his pay here read: Sam has none here': ['SAM', 'BEN'],
    'privatePay off, his pay here read: B gave Sam a rate': ['BEN'],
    'privatePay on: Sam has a rate at A and none here': ['SAM', 'BEN'],
    'privatePay on: B gave Sam a rate': ['BEN'],
    'in A, where the rate is': [],
  })
})

test('26 Dec: pay is kept on the pay profile for everybody while privatePay is on, and always for a person of another company', () => {
  assert.deepEqual(answers(PAY_KEPT_HERE, payKeptInCompanyProfile), {
    'another company, privatePay off': true,
    'another company, privatePay on': true,
    'their own company, privatePay off': false,
    'their own company, privatePay on': true,
    'an account that names no company, privatePay off': false,
  })
})

test('26 Dec: anybody whose own company is this one, or not known, starts from the pay they had before; so does a person B gave its own pay', () => {
  const before = (person: Record<string, unknown>, profile: ReturnType<typeof record> | null, privatePay: boolean) => (privatePay && profile ? overlayPayProfile(person, profile) : person)
  const record = (fields: Record<string, unknown>) => ({ subjectId: 'SAM', fields })
  let [here, visiting] = [0, 0]
  for (let n = 0; n < 20000; n += 1) {
    const home = pick(HOMES)
    const pay = () => ({ payBasis: pick(['day', 'hourly', undefined, null]), dayRate: pick([250, 0, '250', undefined, null]), hourlyRate: pick([21, undefined]), employmentType: pick(['paye', 'self_employed', undefined]) })
    const person: Record<string, unknown> = { id: 'SAM', firstName: 'Sam', organizationId: home, ...pay() }
    const profile = pick([null, record({}), record(pay()), record({ dayRate: 200 })])
    const privatePay = next(2) === 0
    const now = payEditorStartingValues(person, profile, { privatePay, organizationId: 'B' })
    if (!IN_A(home)) {
      here += 1
      assert.deepEqual(now.record, before(person, profile, privatePay))
      if (!(privatePay && profile)) assert.equal(now.record, person)
      continue
    }
    if (!profile || !('payBasis' in profile.fields)) continue
    visiting += 1
    // B stores the whole pay of theirs: exactly what it was with privatePay on, and now also with it off.
    const { pay: paid, employmentType } = payEditorStartingValues(before(person, profile, true), null, null)
    assert.deepEqual([now.pay, now.employmentType], [paid, employmentType])
  }
  assert.ok(here > 5000 && visiting > 500)
})

test("26 Dec: the lines of a person of another company with no rate here have none; the days are not priced with A's £250", () => {
  const { lines, baseAmount } = timesheetPayrollLines(sheetAtB())
  assert.deepEqual([lines.length, baseAmount, lines.map((line) => [line.hasRate, line.amount])], [2, 0, [[false, 0], [false, 0]]])
  assert.deepEqual(lines.map((line) => timesheetHoursRateLine(line, 'GBP')), ['1.00 day · Rate not set', '1.00 day · Rate not set'])
  // Anybody else with no rate reads as before.
  assert.equal(timesheetHoursRateLine(timesheetPayrollLines({ ...sheetAtB(), otherCompanyPerson: null }).lines[0], 'GBP'), '1.00 day = £0.00')
  assert.equal(timesheetPayrollLines(sheetAtB({ history: [RATE_OF_B] })).baseAmount, 400)
  assert.equal(timesheetPayrollLines({ ...sheetAtB({ person: PAID_AT_A }), otherCompanyPerson: null }).baseAmount, 500)
  // Said only of a person of another company: everybody else's lines hold the same keys as before.
  assert.equal(/payNotCompared|rateMissing/.test(JSON.stringify(timesheetPayrollLines({ ...sheetAtB(), otherCompanyPerson: false }))), false)
})

test('26 Dec: what a person of another company signed is what is shown and signed off, until the sheet is back with them or the booking changes', () => {
  type Sheet = Parameters<typeof timesheetLinesAsSigned>[0]['sheet']
  const shown = (sheet: object | null, live = sheetAtB(), change: { waitingFor: 'person' | 'lineManager' | null } | null = null) => {
    const { lines } = timesheetPayrollLines(live)
    const now = timesheetLinesAsSigned({ lines, sheet: sheet as Sheet, change })
    return { lines, now, amounts: now.map((line) => line.amount), text: now.map((line) => timesheetHoursRateLine(line, 'GBP')) }
  }
  const at250 = ['1.00 day × £250.00/day = £250.00', '1.00 day × £250.00/day = £250.00']
  for (const sheet of [signedAtB(PAID_AT_A), counterSignedAtB(PAID_AT_A)]) {
    for (const live of [sheetAtB(), ratedLater()]) {
      assert.deepEqual([shown(sheet, live).amounts, shown(sheet, live).text], [[250, 250], at250])
      assert.equal(timesheetRateMissingNote(shown(sheet, live).now), null)
    }
    // Back with Sam, or a rate of B's own on the days: today's figures.
    assert.deepEqual(shown(sheet, ratedLater(), { waitingFor: 'person' }).amounts, [200, 200])
    assert.deepEqual(shown(sheet, sheetAtB({ history: [RATE_OF_B] })).amounts, [200, 200])
    assert.deepEqual(shown(sheet, sheetAtB(), { waitingFor: 'lineManager' }).amounts, [250, 250])
  }
  // Nothing to keep: not signed, signed with no rate, or a person of this company (the same lines, not a copy).
  const unsigned = { ...counterSignedAtB(PAID_AT_A), operativeSignedAt: null, managerSignedAt: null }
  for (const { lines, now } of [shown(null), shown({}), shown(unsigned), shown(signedAtB()), shown(counterSignedAtB()), shown(signedAtB(PAID_AT_A), { ...sheetAtB(), otherCompanyPerson: false })]) assert.equal(now, lines)

  // Only the booking whose times changed is priced as today.
  const longer = sheetAtB()
  longer.bookings = longer.bookings.map((row, at) => (at === 0 ? { ...row, timeSlot: 'CUSTOM', workStartTime: '07:30', workEndTime: '12:30' } : row))
  assert.deepEqual(shown(signedAtB(PAID_AT_A), longer).amounts, [0, 250])
  assert.deepEqual(shown(counterSignedAtB(PAID_AT_A), longer).amounts, [0, 250])

  // A day with overtime: both lines add up to what was signed, to the penny, at any rate.
  for (const dayRate of [250, 187.33, 199.99]) {
    const late = (over: object = {}) => ({ ...sheetAtB(over), bookings: [{ ...sheetAtB().bookings[0], timeSlot: 'CUSTOM', workStartTime: '07:30', workEndTime: '18:20' }] })
    const signed = timesheetPayrollLines({ ...late({ person: { ...PAID_AT_A, dayRate } }), otherCompanyPerson: null }).lines
    const record = signedTimesheetBookingRecord(timesheetSignedLiveLines(signed))
    const now = shown({ ...signedAtB(PAID_AT_A), operativeSignedBookings: record }, late())
    assert.deepEqual(now.text, signed.map((line) => timesheetHoursRateLine(line, 'GBP')))
    assert.equal(signed.length, 2)
  }
  // What the line manager signs off is what Sam signed.
  const { lines, now } = shown(signedAtB(PAID_AT_A), ratedLater())
  const saved = (rows: typeof lines) => {
    const sheet = { ...signedAtB(PAID_AT_A), managerSignedAt: '2026-12-13T09:00:00.000Z', managerSignedByName: 'Lee Fox', managerSignedByUserId: 'LEE' }
    const copy = timesheetSignedSnapshot({ sheet, lines: rows, approver: null, person: { id: 'SAM', name: 'Sam Lee' }, approvedAtMs: 1, selfSigned: false, policyState: sheetAtB().policyState, timeZone: 'Europe/London' })
    return copy!.signedCopy.lines.map((line) => [line.amount, line.days])
  }
  assert.deepEqual([saved(now), saved(lines)], [[[250, 1], [250, 1]], [[200, 1], [200, 1]]])
})

test("26 Dec: a sheet signed while A's rate was read is never sent back for it; a rate B sets after the signature sends it back, as for anybody", () => {
  const reopened = answers(SIGNED_AT_B, (input) => {
    const change = signedTimesheetChangeForPeriod(input)
    return [change?.payChangedBookingIds?.length ?? 0, change?.waitingFor ?? null]
  })
  assert.deepEqual(reopened, {
    "signed while A's £250 was read, no rate here: not sent back": [0, null],
    'signed with no rate, still none': [0, null],
    'signed with no rate, then B sets one: back with Sam': [2, 'person'],
    'signed with no rate, then B sets one dated after the days: back with Sam': [2, 'person'],
    'signed off with no rate, then B sets one: back with the line manager': [2, 'lineManager'],
    "signed at A's £250, then B sets £200 dated after the days: not sent back": [0, null],
    "signed off at A's £250, then B sets £200 dated after the days: not sent back": [0, null],
  })
  // B clears a rate it had set: that is B's own change, so the sheet goes back.
  const cleared = { ...RATE_OF_B, id: 'H-2', dayRate: null, payBasis: null, effectiveAt: '2026-12-08T00:00:00.000Z' }
  const signed = { ...signedAtB(PAID_AT_A), operativeSignedBookings: signedAtB({ ...PAID_AT_A, dayRate: 200 }).operativeSignedBookings }
  const input = { sheet: signed as never, liveLoaded: true, payLoaded: true, selfSigned: false }
  assert.deepEqual(signedTimesheetChangeForPeriod({ ...sheetAtB({ history: [RATE_OF_B, cleared] }), ...input })?.payChangedBookingIds, ['BK-8'])
  // In their own company nothing is left out: a rate that went still sends the sheet back.
  assert.equal(signedTimesheetChangeForPeriod({ ...sheetAtB(), ...input, otherCompanyPerson: false })?.payChangedBookingIds?.length, 2)
})

test('26 Dec: before a signature the page says how many days have no rate', () => {
  assert.deepEqual(answers(RATE_NOTES, timesheetRateMissingNote), {
    'one day, its overtime line too': 'Rate not set for 1 day, so the total does not include it.',
    'two days': 'Rate not set for 2 days, so the total does not include them.',
    'every day has a rate': null,
    'no lines': null,
  })
  assert.equal(timesheetRateMissingNote(timesheetPayrollLines(sheetAtB()).lines), 'Rate not set for 2 days, so the total does not include them.')
  // A PAYE day has no rate by rule, and anybody whose own company is this one reads what they did before.
  assert.equal(timesheetRateMissingNote(timesheetPayrollLines(sheetAtB({ person: { ...PAID_AT_A, dayRate: null, payBasis: null, employmentType: 'paye' } })).lines), null)
  assert.equal(timesheetRateMissingNote(timesheetPayrollLines({ ...sheetAtB(), otherCompanyPerson: null }).lines), null)
  assert.equal(timesheetRateMissingNote(null), null)
  assert.equal(organizationPayPerson({ organizationId: 'B', person: PAID_AT_A }).dayRate, undefined)
})

test('26 Dec: a type nobody has chosen here is said to be so, and only for a person of another company', () => {
  assert.deepEqual(answers(TYPES_HERE, employmentTypeNotChosen), {
    'another company, none stored here': true,
    'another company, a blank one': true,
    'another company, self-employed here': false,
    'another company, PAYE here': false,
    'their own company, none stored': false,
    'an account that names no company, none stored': false,
  })
  // As the pay functions answer it: A's type never counts as chosen here, one on this company's pay profile does.
  const typeOf = (fields: Record<string, unknown>) => payEditorStartingValues(PAID_AT_A, { subjectId: 'SAM', fields }, { organizationId: 'B' }).employmentType
  assert.deepEqual([typeOf({ dayRate: 200 }), typeOf({ employmentType: 'paye' })].map((employmentType) => employmentTypeNotChosen({ organizationId: 'B', homeOrganizationId: 'A', employmentType })), [true, false])
})

test('26 Dec: the first rate of a person of another company is saved with a type somebody chose; a type may be saved alone', () => {
  assert.deepEqual(answers(RATE_WITH_TYPE, (args) => payRateRequiredError(...args)), {
    'a rate, no type chosen': EMPLOYMENT_TYPE_REQUIRED_MESSAGE,
    'a rate of 0, no type chosen': EMPLOYMENT_TYPE_REQUIRED_MESSAGE,
    'a rate and self-employed': null,
    'a rate and PAYE': null,
    'self-employed, no rate': null,
    'self-employed, a rate typed and taken out again': null,
    'PAYE, no rate': null,
    'neither, only the name changed': null,
    'a rate stored here without a type, only the name changed': null,
    'a rate stored here without a type, changed': EMPLOYMENT_TYPE_REQUIRED_MESSAGE,
    'a rate stored here without a type, taken out': PAY_RATE_REQUIRED_MESSAGE,
    'a type stored here, its rate taken out': PAY_RATE_REQUIRED_MESSAGE,
    'their own company, self-employed, no rate': PAY_RATE_REQUIRED_MESSAGE,
    'their own company, a rate and no type': null,
  })
  // Anybody whose own company is this one, or not known: the same answer whatever the form opened with.
  for (let n = 0; n < 5000; n += 1) {
    const pay = () => ({ payBasis: pick(['day', 'hourly', undefined]), dayRate: pick([200, 0, undefined]), hourlyRate: pick([21, undefined]), employmentType: pick(['paye', 'self_employed', undefined]) })
    const home = pick(HOMES.filter((value) => !IN_A(value)))
    const person = pay()
    assert.equal(payRateRequiredError(person, { organizationId: 'B', homeOrganizationId: home, opened: pay() }), payRateRequiredError(person))
  }
})
