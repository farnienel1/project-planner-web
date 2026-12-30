/**
 * Rulebook 1.201.0 §7: the Weekly report and the Payrun Snapshot after a change of the payment run setting. The report
 * worked out every run from the setting of today, so a sheet stored for other days was left out without a word, and the
 * Snapshot waited for a run nobody could sign.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { parsePayrunSnapshotSheet, payRunsOverlapping, payrunSnapshotRows, weeklyReportFigures, weeklyReportTimesheetInputs, type WeeklyReportTimesheetInputsInput } from './index.ts'
import { after, HALF_MONTHS, JO_FIRST, JO_POLICY, JO_REST, joReportInput, stored, THIRDS, WEEKS, type JoSheet } from './paymentRunTimes.samples.ts'

const FEBRUARY = { startDayKey: '2026-02-01', endDayKey: '2026-02-15' }
/** 1–10 and 11–31, made 1–15 and 16–31 on 12 February. */
const longer = stored(HALF_MONTHS, after(THIRDS, HALF_MONTHS, '2026-02-12'))
/** Half months, made weeks on 10 February. */
const weekly = stored(WEEKS, after(HALF_MONTHS, WEEKS, '2026-02-10'))
const [first, rest] = [JO_FIRST, JO_REST]
const half: JoSheet = { days: ['2026-02-01', '2026-02-15'], bookings: ['2026-02-02', '2026-02-10', '2026-02-12'], expense: 10 }
const week: JoSheet = { days: ['2026-02-09', '2026-02-15'], bookings: ['2026-02-10', '2026-02-12'], expense: 25 }

function report(sheets: JoSheet[], invoicing: Record<string, unknown>, range = FEBRUARY) {
  const input = joReportInput(sheets, invoicing, range)
  const feed = weeklyReportTimesheetInputs(input as unknown as WeeklyReportTimesheetInputsInput)
  const figures = weeklyReportFigures({
    organizationName: 'Raccord', ...range, bookings: input.bookings, managerSiteBookings: [], subcontractorBookings: [], subcontractors: [], operatives: [],
    users: input.users, projects: input.jobs, smallWorks: [], holidays: [],
    organization: { countryCode: 'GB', invoicing, payrollTimePolicy: JO_POLICY }, timesheetWeeks: feed.weeks, timesheetSheets: feed.sheets, showAllPay: true,
  } as never)
  const jo = figures.paySummary[0]
  return { feed, figures, total: figures.grandTotal, expenses: figures.expenseTotal, check: jo?.check as NonNullable<typeof jo.check>, days: figures.projectGroups.reduce((sum, group) => sum + group.projectTotal, 0) }
}

test('sheets stored for 1 to 10 and 11 to 15 February beside a present run of 1 to 15: the report has both', () => {
  for (const invoicing of [longer, stored(HALF_MONTHS, [])]) {
    const { total, expenses, check, days } = report([first, rest], invoicing)
    assert.deepEqual([total, expenses, days], [3 * 200 + 35, 35, 3])
    assert.equal(check.stateLabel, 'Timesheet: Signed · 2 of 2 signed')
    assert.deepEqual([check.invoiceTotal, check.reportTotal, check.tone], [635, 635, 'good'])
  }
  const alone = report([first], longer)
  assert.deepEqual([alone.total, alone.days, alone.check.stateLabel], [610, 3, 'Timesheet: Not started · 1 of 2 signed'], 'the day after the 10th is paid from its booking')
})

test('two sheets that hold the same days: every booking counts once, the expenses of both', () => {
  for (const sheets of [[half, week], [week, half]]) {
    const { total, expenses, check, days } = report(sheets, weekly)
    assert.deepEqual([total, expenses, days], [635, 35, 3])
    assert.deepEqual([check.invoiceTotal, check.reportTotal, check.tone, check.stateLabel], [635, 635, 'good', 'Timesheet: Signed · 2 of 2 signed'])
  }
  const waiting = report([half, { ...week, submitted: true }], weekly)
  assert.deepEqual([waiting.total, waiting.check.invoiceTotal, waiting.check.reportTotal, waiting.check.awaitingClaims], [610, 610, 610, 25], 'the second sheet is not signed off')
  const both = report([{ ...half, submitted: true }, { ...week, submitted: true }], weekly)
  assert.deepEqual([both.total, both.check.invoiceTotal, both.check.reportTotal, both.check.awaitingClaims], [600, 600, 600, 35])
  const signedLater = report([{ ...half, submitted: true }, week], weekly)
  assert.deepEqual([signedLater.total, signedLater.check.invoiceTotal, signedLater.check.reportTotal, signedLater.check.awaitingClaims], [625, 625, 625, 10], 'the signed sheet has the shared days')
})

test('what one of the two sheets declined counts on the one that approved it: days, expenses and price work', () => {
  const [plainHalf, plainWeek] = [{ ...half, expense: 0 }, { ...week, expense: 0 }]
  const no = { declined: ['2026-02-10', '2026-02-12'] }
  const goodAt = (sheets: JoSheet[], total: number, counts: string, name: string) => {
    const { total: paid, check } = report(sheets, weekly)
    assert.deepEqual([paid, check.invoiceTotal, check.reportTotal, check.tone, check.stateLabel], [total, total, total, 'good', `Timesheet: Signed · ${counts}`], name)
  }
  for (const [name, sheets, total] of [
    ['declined on the half month', [{ ...half, ...no }, week], 635],
    ['declined on the week', [half, { ...week, ...no }], 635],
    ['declined on both', [{ ...half, ...no }, { ...week, ...no }], 235],
    ['one day on each', [{ ...half, declined: ['2026-02-10'] }, { ...week, declined: ['2026-02-12'] }], 635],
  ] as Array<[string, JoSheet[], number]>) {
    goodAt(sheets, total, '2 of 2 signed', name)
    goodAt([...sheets].reverse(), total, '2 of 2 signed', name)
  }
  for (const kind of ['expense', 'work'] as const) {
    const same = (declinedOnHalf: boolean, declinedOnWeek: boolean): JoSheet[] => [
      { ...plainHalf, [kind]: 40, entryId: 'same', declined: declinedOnHalf ? [kind] : [] },
      { ...plainWeek, [kind]: 40, entryId: 'same', declined: declinedOnWeek ? [kind] : [] },
    ]
    for (const [onHalf, onWeek, total] of [[false, false, 640], [true, false, 640], [false, true, 640], [true, true, 600]] as const) goodAt(same(onHalf, onWeek), total, '2 of 2 signed', `${kind} ${onHalf} ${onWeek}`)
  }
  // Two accounts whose sheets begin on one day are one week in the report.
  const [short, long] = [{ ...first, expense: 40, entryId: 'same' }, { ...plainHalf, expense: 40, entryId: 'same', userId: 'jo-2' }]
  for (const declined of [['2026-02-02', '2026-02-10', 'expense'], ['2026-02-10'], ['expense']]) {
    goodAt([{ ...short, declined }, long], 640, '2 of 2 signed', `declined on 1 to 10: ${declined}`)
    goodAt([short, { ...long, declined }], 640, '2 of 2 signed', `declined on 1 to 15: ${declined}`)
  }
})

test('overtime is a part of its own: declined on one sheet, or on the later sheet only, it is paid once', () => {
  const day = '2026-02-10'
  const ot = (sheet: JoSheet, declined: string[] = []): JoSheet => ({ ...sheet, overtime: [day], declined })
  for (const [name, sheets, total] of [
    ['on both', [ot(half), ot(week)], 710],
    ['declined on one', [ot(half, [`${day}-ot`]), ot(week)], 710],
    ['declined on both', [ot(half, [`${day}-ot`]), ot(week, [`${day}-ot`])], 635],
    ['on one sheet only', [half, ot(week)], 710],
    ['the hours declined on one, the overtime on the other', [ot(half, [day]), ot(week, [`${day}-ot`])], 710],
    // Two accounts whose sheets begin on one day.
    ['on one account only', [first, { ...ot(half), expense: 25, userId: 'jo-2' }], 710],
    ['declined on one account', [ot(first, [`${day}-ot`]), { ...ot(half), expense: 25, userId: 'jo-2' }], 710],
  ] as Array<[string, JoSheet[], number]>) {
    for (const order of [sheets, [...sheets].reverse()]) {
      const { total: paid, check } = report(order, weekly)
      assert.deepEqual([paid, check.invoiceTotal, check.reportTotal], [total, total, total], name)
    }
  }
})

test('days declined on the signed sheet are not paid from a sheet that is not signed off', () => {
  const no = { expense: 0, declined: ['2026-02-10', '2026-02-12'] }
  for (const sheets of [[{ ...half, ...no }, { ...week, expense: 0, submitted: true }], [{ ...half, expense: 0, submitted: true }, { ...week, ...no }]]) {
    const { total, check } = report(sheets, weekly)
    assert.deepEqual([total, check.invoiceTotal, check.reportTotal, check.tone], [200, 200, 200, 'good'])
  }
})

test('a sheet somebody only opened is not waited for where signed sheets hold all its days', () => {
  // Filed under their other account: one account has one sheet for one first day.
  const opened: JoSheet = { ...first, expense: 0, draft: true, userId: 'jo-2' }
  const states = (sheets: JoSheet[], invoicing = longer) => {
    const { check, total } = report(sheets, invoicing)
    const label = snapshotCell(sheets, invoicing)[0]
    assert.equal(check.stateLabel, `Timesheet: ${label}`, 'the report and the Snapshot say the same')
    return [label, total]
  }
  assert.deepEqual(states([opened, half]), ['Signed', 610])
  assert.deepEqual(states([half, opened]), ['Signed', 610])
  const weeks: JoSheet[] = [{ days: ['2026-01-26', '2026-02-01'], bookings: [] }, { days: ['2026-02-02', '2026-02-08'], bookings: ['2026-02-02'] }, { ...week, expense: 0 }]
  const oldDraft: JoSheet = { ...half, expense: 0, draft: true }
  assert.deepEqual(states([oldDraft, ...weeks], weekly), ['Signed · 3 of 3 signed', 600])
  // Something of its own on it, a day no signed sheet holds, a signature: still waited for.
  assert.deepEqual(states([{ ...opened, expense: 10 }, half]), ['Not started · 1 of 2 signed', 610])
  assert.deepEqual(states([{ ...opened, work: 10 }, half]), ['Not started · 1 of 2 signed', 610])
  assert.deepEqual(states([oldDraft, ...weeks.slice(1)], weekly), ['Not started · 2 of 3 signed', 600], '1 February is on no signed sheet')
  assert.match(String(states([oldDraft, weeks[0], { ...weeks[1], draft: true }, weeks[2]], weekly)[0]), / · 2 of 4 signed$/, 'a week that is not signed')
  assert.deepEqual(states([{ ...opened, draft: false, submitted: true }, half]), ['Signed · 2 of 2 signed', 610], 'signed by them')
  assert.deepEqual(states([opened]), ['Not started · 0 of 2 signed', 600], 'nothing signed at all')
  // With a line manager, their signature counts.
  const viewer = { id: 'pat', email: 'pat@site.test', firstName: 'Pat', surname: 'Hall', role: 'admin', adminAccess: true, passwordSet: true, isActive: true, employmentType: 'paye' }
  for (const [submitted, runs, label] of [[true, 4, 'Not started · 2 of 4 signed'], [false, 3, 'Signed · 3 of 3 signed']] as const) {
    const input = joReportInput([oldDraft, weeks[0], { ...weeks[1], submitted }, weeks[2]], weekly, FEBRUARY)
    const users = [{ ...input.users[0], assignedManagerUserIds: ['pat'] }, viewer]
    const feed = weeklyReportTimesheetInputs({ ...input, users } as unknown as WeeklyReportTimesheetInputsInput)
    assert.equal(feed.sheets.length, runs)
    const [row] = payrunSnapshotRows({
      roster: users, organization: { invoicing: weekly }, period: { start: '2026-02-01', end: '2026-02-15' }, timeZone: 'Europe/London', viewer,
      sheets: input.storedSheets.map((sheet) => parsePayrunSnapshotSheet(sheet.id, sheet.data, 'Europe/London')!),
    } as never)
    assert.equal(row.cells.timesheet.label, label)
  }
})

test('a stored sheet has nothing of its own on it only without a note, a late extra, a decision or a revision', () => {
  const parsed = (extra: object, id = 'timesheet_jo_1769904000') => parsePayrunSnapshotSheet(id, { userId: 'jo', weekStartKey: '2026-02-01', weekEndKey: '2026-02-10', ...extra }, 'Europe/London')?.emptyDraft
  for (const nothing of [{}, { expenseEntries: [], priceWorkEntries: [], lateExtras: [], extraEntryReviews: {}, payrollLineReviews: {}, managerNote: '', operativeSignedAt: null }]) assert.equal(parsed(nothing), true)
  for (const something of [
    { managerNote: 'Late on Monday' }, { lateExtras: [{ id: 'l' }] }, { expenseEntries: [{ id: 'e' }] }, { priceWorkEntries: [{ id: 'w' }] }, { operativeSignedAt: '2026-02-11T09:00:00.000Z' },
    { approvedAt: '2026-02-11T09:00:00.000Z' }, { payrollLineReviews: { b1: { decision: 'declined' } } }, { extraEntryReviews: { e: { decision: 'approved' } } }, { revisionDraft: true },
  ]) assert.equal(parsed(something), undefined, JSON.stringify(something))
  assert.equal(parsed({}, 'timesheet_jo_1769904000_rev1'), undefined)
})

test('a booking added after the first of the two sheets was signed is on the second one', () => {
  const { total, days } = report([{ ...half, bookings: ['2026-02-02', '2026-02-10'] }, week], weekly)
  assert.deepEqual([total, days], [635, 3])
})

test('the sheets of two accounts of one person count as one person', () => {
  for (const sheets of [[first, { ...rest, userId: 'jo-2' }], [half, { ...week, userId: 'jo-2' }], [first, { ...half, expense: 25, userId: 'jo-2' }]]) {
    const { total, figures, check } = report(sheets, longer)
    assert.deepEqual([total, figures.paySummary.length, check.invoiceTotal, check.reportTotal], [635, 1, 635, 635])
  }
})

test('the runs before the change are those of the earlier setting, with the period the report names', () => {
  const january = report([], weekly, { startDayKey: '2026-01-01', endDayKey: '2026-02-20' })
  assert.deepEqual(january.feed.sheets.map((row) => `${row.startDayKey}|${row.endDayKey}`), [
    '2026-01-01|2026-01-15', '2026-01-16|2026-01-31', '2026-02-01|2026-02-01', '2026-02-02|2026-02-08', '2026-02-09|2026-02-15', '2026-02-16|2026-02-22',
  ])
  assert.match(report([], weekly, { startDayKey: '2026-01-16', endDayKey: '2026-01-20' }).figures.invoicingPeriodLabel, /16 .*31 Jan/, 'the run of the setting in use then')
  assert.deepEqual(payRunsOverlapping({ range: { startDayKey: '2026-01-20', endDayKey: '2026-01-20' }, invoicing: weekly as never, timeZone: 'Europe/London' }), [{ startDayKey: '2026-01-16', endDayKey: '2026-01-31' }])
})

test('sheets of the present setting, and one without its last day, read as before', () => {
  const sheets: JoSheet[] = [half, { days: ['2026-02-16', '2026-02-28'], bookings: ['2026-02-18'] }]
  const range = { startDayKey: '2026-02-01', endDayKey: '2026-02-28' }
  const input = joReportInput(sheets, stored(HALF_MONTHS, []), range)
  const expected = weeklyReportTimesheetInputs(input as unknown as WeeklyReportTimesheetInputsInput)
  assert.deepEqual(expected.sheets.map((row) => [row.startDayKey, row.endDayKey, Boolean(row.sheet)]), [['2026-02-01', '2026-02-15', true], ['2026-02-16', '2026-02-28', true]])
  for (const weekEnd of [null, '2026-02-01T00:00:00.000Z']) {
    const undated = input.storedSheets.map((row, at) => (at === 0 ? { ...row, data: { ...row.data, weekEnd, weekEndKey: undefined } } : row))
    assert.deepEqual(weeklyReportTimesheetInputs({ ...input, storedSheets: undated } as unknown as WeeklyReportTimesheetInputsInput), expected)
  }
})

test('1.204.0: a signed sheet of one day is that day, and the days after it are paid too', () => {
  // Half months, weeks from 10 February, half months again from the 12th: 1 February was signed alone in between.
  const back = stored(HALF_MONTHS, after(WEEKS, HALF_MONTHS, '2026-02-12', after(HALF_MONTHS, WEEKS, '2026-02-10')))
  const oneDay: JoSheet = { days: ['2026-02-01', '2026-02-01'], bookings: [], expense: 10 }
  const alone = report([oneDay], back)
  assert.deepEqual([alone.total, alone.days, alone.check.stateLabel], [3 * 200 + 10, 3, 'Timesheet: Not started · 1 of 2 signed'])
  assert.deepEqual(alone.feed.sheets.map((row) => `${row.startDayKey}|${row.endDayKey}`), ['2026-02-01|2026-02-01', '2026-02-02|2026-02-15'])
  const both = report([oneDay, { days: ['2026-02-02', '2026-02-15'], bookings: half.bookings, expense: 25 }], back)
  assert.deepEqual([both.total, both.check.stateLabel, both.check.tone], [635, 'Timesheet: Signed · 2 of 2 signed', 'good'])
})

test('1.204.0: one day left between two runs is a sheet of its own, signed or not', () => {
  // Weeks of Monday to Saturday made half months on 11 February, the week of the 9th begun before: Sunday 8 is left alone.
  const sixDays = { ...WEEKS, recurringRunEndDay: 'saturday' }
  const invoicing = stored(HALF_MONTHS, after(sixDays, HALF_MONTHS, '2026-02-11'))
  const range = { startDayKey: '2026-02-08', endDayKey: '2026-02-14' }
  const begun: JoSheet = { days: ['2026-02-09', '2026-02-14'], bookings: ['2026-02-10', '2026-02-12'] }
  const sunday: JoSheet = { days: ['2026-02-08', '2026-02-08'], bookings: [], expense: 30 }
  const both = report([sunday, begun], invoicing, range)
  assert.deepEqual([both.total, both.check.stateLabel], [430, 'Timesheet: Signed · 2 of 2 signed'])
  assert.equal(report([begun], invoicing, range).check.stateLabel, 'Timesheet: Not started · 1 of 2 signed')
  assert.deepEqual(snapshotCell([sunday, begun], invoicing, { start: '2026-02-08', end: '2026-02-14' })[0], 'Signed · 2 of 2 signed')
})

test('1.204.0: a one-day sheet begun under a setting changed again on the same day is that day only', () => {
  // Half months to weeks and back, all on 10 February.
  const back = stored(HALF_MONTHS, after(WEEKS, HALF_MONTHS, '2026-02-10', after(HALF_MONTHS, WEEKS, '2026-02-10')))
  const { total, check } = report([{ days: ['2026-02-01', '2026-02-01'], bookings: [], expense: 10 }, { days: ['2026-02-02', '2026-02-15'], bookings: half.bookings, expense: 25 }], back)
  assert.deepEqual([total, check.stateLabel, check.tone], [635, 'Timesheet: Signed · 2 of 2 signed', 'good'])
})

test('1.204.0: the Snapshot reads a sheet saved with its first day as its last as the report does', () => {
  const invoicing = stored(HALF_MONTHS, [])
  const input = joReportInput([half], invoicing, FEBRUARY)
  const old = input.storedSheets.map((row) => ({ ...row, data: { ...row.data, weekEnd: '2026-02-01T00:00:00.000Z', weekEndKey: '2026-02-01' } }))
  const viewer = { id: 'pat', email: 'pat@site.test', firstName: 'Pat', surname: 'Hall', role: 'admin', adminAccess: true, passwordSet: true, isActive: true, employmentType: 'paye' }
  const [row] = payrunSnapshotRows({
    roster: [...input.users, viewer], organization: { invoicing }, period: { start: '2026-02-01', end: '2026-02-15' }, timeZone: 'Europe/London', viewer, timesheetSubjectIds: ['jo'],
    sheets: old.map((sheet) => parsePayrunSnapshotSheet(sheet.id, sheet.data, 'Europe/London')!),
  } as never)
  assert.equal(row.cells.timesheet.label, 'Signed')
})

function snapshotCell(sheets: JoSheet[], invoicing: Record<string, unknown>, period = { start: '2026-02-01', end: '2026-02-15' }) {
  const { users, storedSheets } = joReportInput(sheets, invoicing, FEBRUARY)
  const viewer = { id: 'pat', email: 'pat@site.test', firstName: 'Pat', surname: 'Hall', role: 'admin', adminAccess: true, passwordSet: true, isActive: true, employmentType: 'paye' }
  const [row] = payrunSnapshotRows({
    roster: [...users, viewer], organization: { invoicing }, period, timeZone: 'Europe/London', viewer, timesheetSubjectIds: ['jo'],
    sheets: storedSheets.map((sheet) => parsePayrunSnapshotSheet(sheet.id, sheet.data, 'Europe/London')!),
  } as never)
  const { label, link } = row.cells.timesheet
  return [label, `${link?.start}|${link?.end}`]
}

test('the Snapshot does not wait for a run that a stored sheet took the place of, and links to the stored days', () => {
  const cell = snapshotCell
  assert.deepEqual(cell([first, rest], longer), ['Signed · 2 of 2 signed', '2026-02-01|2026-02-10'])
  assert.deepEqual(cell([first, rest], stored(HALF_MONTHS, [])), ['Signed · 2 of 2 signed', '2026-02-01|2026-02-10'], 'an earlier setting that was not kept')
  assert.deepEqual(cell([first], longer), ['Not started · 1 of 2 signed', '2026-02-11|2026-02-15'], 'the days left are still waited for')
  assert.deepEqual(cell([first], longer, { start: '2026-02-11', end: '2026-02-15' }), ['Not started', '2026-02-11|2026-02-15'])
  assert.deepEqual(cell([half], weekly), ['Signed', '2026-02-01|2026-02-15'], 'the weeks inside a stored half month are on it')
  assert.deepEqual(cell([], longer), ['Not started · 0 of 2 signed', '2026-02-01|2026-02-10'])
})
