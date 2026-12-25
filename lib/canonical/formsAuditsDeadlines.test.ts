/** Money fields, variation hours, a new task's person, a site audit photo's date, a deadline's people, the Generate Timesheet button. */
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DEADLINE_JOB,
  GENERATE_BUTTONS,
  MONEY_TYPED,
  WORKING_HOURS,
  formsAuditsDeadlinesCases,
} from './formsAuditsDeadlines.samples'
import {
  CURRENCY_OPTIONS,
  TIMESHEET_GENERATE_SIGN_AGAIN_TEXT,
  TYPED_MONEY_UNCLEAR_MESSAGE,
  deadlinePeopleForJob,
  expenseValidationError,
  newTaskAssignees,
  normalizeOrgComplianceCover,
  siteAuditPhotoStampText,
  timesheetEntryAmount,
  timesheetGenerateButton,
  timesheetGenerateLockedText,
  moneyFieldValue,
  typedMoney,
  variationCustomLineError,
  variationHourShortcuts,
  variationLineTotal,
  weekdayPaidHours,
} from './index'

test('every sample is plain JSON', () => {
  for (const sample of formsAuditsDeadlinesCases()) assert.deepEqual(JSON.parse(JSON.stringify(sample.args)), sample.args, `${sample.function}: ${sample.name}`)
})

// P778

test('P778: what is read, what is refused, and an empty field', () => {
  const read = (typed: unknown) => typedMoney(typed).amount
  for (const typed of ['1250', '1,250', '£1,250', '£ 1,250', '1,250.00', ' 1250 ', '1250£', '1,250 £']) assert.equal(read(typed), 1250, typed)
  assert.equal(read('1,250.50'), 1250.5)
  for (const typed of ['1,25', '1.250,50', '12,50', '1,2500', '0,250', '1 250', 'abc', '12abc', '£', '£5£', '5££', '-5', '1e3', 'Infinity', '1.250', '18.555', '1.005', '1,250.505', '.005'])
    assert.deepEqual(typedMoney(typed), { amount: null, error: TYPED_MONEY_UNCLEAR_MESSAGE }, typed)
  for (const typed of ['', '  ', null, undefined]) assert.deepEqual(typedMoney(typed), { amount: null, error: null })
  for (const { symbol } of CURRENCY_OPTIONS) assert.equal(read(`${symbol}1,250`), 1250, symbol)
  assert.ok(MONEY_TYPED.every((typed) => (typedMoney(typed).amount === null) === (typedMoney(typed).error !== null || !String(typed ?? '').trim())))
})

test('P778: an amount shown with thousands commas reads back as itself', () => {
  for (let i = 0; i < 5_000; i++) {
    const amount = Math.round((i * 7919.37) % 9_999_999 * 100) / 100
    assert.equal(typedMoney(amount.toLocaleString('en-GB', { maximumFractionDigits: 2 })).amount, amount)
    assert.equal(typedMoney(String(amount)).amount, amount)
  }
})

test('P778: a stored amount with parts of a penny is saved as it is while nobody edits it', () => {
  const saved = (typed: string, stored: number | null) => typedMoney(moneyFieldValue(typed, stored))
  assert.deepEqual(saved('18.375', 18.375), { amount: 18.375, error: null })
  assert.deepEqual(saved(' 18.375 ', 18.375), { amount: 18.375, error: null })
  assert.equal(saved('18.38', 18.375).amount, 18.38)
  assert.equal(saved('18.376', 18.375).error, TYPED_MONEY_UNCLEAR_MESSAGE)
  assert.equal(saved('18.375', null).error, TYPED_MONEY_UNCLEAR_MESSAGE)
  assert.deepEqual(saved('', 18.375), { amount: null, error: null }, 'an emptied field is empty')
  assert.equal(variationCustomLineError({ name: 'Skip', quantity: '1', cost: moneyFieldValue('12.345', 12.345) }), null)
  assert.equal(variationCustomLineError({ name: 'Skip', quantity: '1', cost: '12.345' }), TYPED_MONEY_UNCLEAR_MESSAGE)
})

test('P778: the money fields of the shared rules all read it', () => {
  assert.equal(timesheetEntryAmount('1,250.50'), 1250.5)
  assert.equal(timesheetEntryAmount('1,25'), null)
  assert.equal(variationLineTotal({ quantity: '2', cost: '1,250' }), 2500)
  assert.equal(normalizeOrgComplianceCover('5,000,000'), normalizeOrgComplianceCover('5000000'))
  const claimError = (amount: unknown) => expenseValidationError({ title: 'Fuel', date: '2026-12-21', amount, evidence: [] } as never)
  assert.equal(claimError('1,25'), TYPED_MONEY_UNCLEAR_MESSAGE)
  for (const amount of ['1,250', '£1,250.50', 1250]) assert.equal(claimError(amount), claimError('5'), String(amount))
})

// P592

test('P592: the hours buttons follow the working hours', () => {
  for (const policy of Object.values(WORKING_HOURS)) {
    const full = weekdayPaidHours(policy)
    assert.deepEqual(variationHourShortcuts({ policy }).map((row) => row.hours), [full / 2, full, full + 2])
  }
  assert.deepEqual(variationHourShortcuts({ policy: WORKING_HOURS['07:30 to 15:00 with no break'] }).map((row) => row.hours), [3.75, 7.5, 9.5])
  assert.deepEqual(variationHourShortcuts({ policy: null }), [])
})

test('P592: working hours that change tomorrow are not used today', () => {
  const [now, later] = Object.values(WORKING_HOURS)
  const state = { current: now, prior: null, effectiveFrom: null, scheduled: { policy: later, effectiveFrom: '2026-12-22' }, history: [] }
  assert.equal(variationHourShortcuts({ policy: state, dayKey: '2026-12-21' })[1].hours, 8)
  assert.equal(variationHourShortcuts({ policy: state, dayKey: '2026-12-22' })[1].hours, 7.5)
})

// P767

test('P767: a new task starts with one row of the person who makes it, never somebody else', () => {
  const rows = { managers: [{ id: 'm-1', email: 'sam@site.example' }], operatives: [{ id: 'o-1', email: 'sam@site.example' }, { id: 'o-2', email: '' }] }
  assert.deepEqual(newTaskAssignees({ email: ' Sam@Site.example ', ...rows }), { managerIds: ['m-1'], operativeIds: [] })
  assert.deepEqual(newTaskAssignees({ email: 'sam@site.example', managers: [], operatives: rows.operatives }), { managerIds: [], operativeIds: ['o-1'] })
  for (const email of ['', null, undefined, 'jo@site.example']) assert.deepEqual(newTaskAssignees({ email, ...rows }), { managerIds: [], operativeIds: [] })
})

// P700

test('P700: the date on a site audit photo is the company\'s day and clock', () => {
  const taken = Date.UTC(2026, 11, 21, 14, 5)
  assert.equal(siteAuditPhotoStampText(taken, 'Europe/London'), '21 Dec 2026, 14:05')
  assert.equal(siteAuditPhotoStampText(taken, 'Australia/Sydney'), '22 Dec 2026, 01:05')
  assert.equal(siteAuditPhotoStampText(Date.UTC(2026, 6, 1, 23, 30), 'Europe/London'), '2 Jul 2026, 00:30')
})

// P631, P632

test('P631, P632: everybody active, people who have not joined yet included, those on the job first', () => {
  const rows = deadlinePeopleForJob(DEADLINE_JOB)
  assert.deepEqual(rows.map((row) => row.id), ['u-ann', 'u-cat', 'u-zed', 'u-bob', 'u-kim', 'u-new'])
  assert.deepEqual(rows.filter((row) => row.isLive).map((row) => row.id), ['u-ann', 'u-cat', 'u-zed'])
  assert.equal(rows.find((row) => row.id === 'u-zed')?.subtitle, 'On this job · Electrician')
  // A leftover invite is listed while the claims are not known (`listedRosterUsers`), never hidden on a failed read.
  assert.ok(deadlinePeopleForJob({ ...DEADLINE_JOB, claimedEmails: null }).some((row) => row.id === 'u-left'))
})

test('P632: a cancelled booking and another job never count; a job id in capitals is the same job', () => {
  const live = (over: Partial<typeof DEADLINE_JOB>) =>
    deadlinePeopleForJob({ ...DEADLINE_JOB, bookings: [], managerSiteBookings: [], tasks: [], ...over }).filter((row) => row.isLive).map((row) => row.id)
  const booking = { operativeId: 'U-KIM', projectId: 'JOB-1', status: 'Confirmed' }
  assert.deepEqual(live({ bookings: [booking] }), ['u-kim'])
  assert.deepEqual(live({ bookings: [{ ...booking, status: 'Cancelled' }, { ...booking, projectId: 'job-2' }] }), [])
  assert.deepEqual(live({ tasks: [{ projectId: 'job-1', assignedOperativeId: 'op-zed', assignedManagerId: 'mg-ann' }] }), ['u-ann', 'u-zed'])
  assert.deepEqual(live({ managerSiteBookings: [{ userId: 'u-cat', locationId: 'job-1', locationType: 'office' }] }), [])
  assert.deepEqual(live({ jobId: '', bookings: [{ ...booking, projectId: '' }] }), [])
})

// P765

test('P765: a grey button always says why, and one that can be pressed says nothing', () => {
  for (const [name, input] of Object.entries(GENERATE_BUTTONS)) {
    const button = timesheetGenerateButton(input)
    assert.equal(button.enabled, name === 'signed off', name)
    assert.equal(Boolean(button.reason), !button.enabled, name)
  }
  assert.equal(timesheetGenerateButton(GENERATE_BUTTONS['bookings changed, the person signs again']).reason, TIMESHEET_GENERATE_SIGN_AGAIN_TEXT)
  for (const signed of [true, false])
    for (const lineManagerSigns of [true, false])
      assert.equal(timesheetGenerateButton({ signed, lineManagerSigns, signedOff: false }).reason, timesheetGenerateLockedText({ signed, lineManagerSigns }))
})
