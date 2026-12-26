/**
 * Rulebook §7 (Android launch P542): whose timesheets the Weekly report reads, what they add to it, and when a report
 * must not be built. The old web loader's answers are locked in `lib/weekly-report/p542Golden.test.ts`.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { weeklyReportTimesheetSample } from './crossPlatformContract.samples.ts'
import { DEFAULT_INVOICING } from './organizationSettings.ts'
import { counterSignedAtB, PAID_AT_A, reportAtB, sheetAtB, signedAtB } from './ownCompany.samples.ts'
import { timesheetLinesAsSigned } from './timesheetBookingChanges.ts'
import { timesheetLoadedSheet } from './timesheetLoadedSheet.ts'
import { signedTimesheetChangeForPeriod, timesheetPayrollLines } from './timesheetPayrollLines.ts'
import { reportReadsCheck } from './weeklyReportSections.ts'
import { payRunsOverlapping, weeklyReportTimesheetInputs, weeklyReportTimesheetReads, type WeeklyReportTimesheetInputsInput } from './weeklyReportTimesheets.ts'

type Sample = ReturnType<typeof weeklyReportTimesheetSample>
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const inputs = (change: (sample: Sample) => Partial<Sample> = () => ({})) => {
  const sample = weeklyReportTimesheetSample()
  return weeklyReportTimesheetInputs({ ...sample, ...change(sample) } as unknown as WeeklyReportTimesheetInputsInput)
}
const sheetOf = (result: ReturnType<typeof inputs>, personId: string) => result.sheets.find((row) => row.personId === personId)!
const linesOf = (result: ReturnType<typeof inputs>, userId: string) =>
  result.weeks.find((week) => week.userId === userId)?.override.lines.map((line) => (line as { bookingId: string }).bookingId)

test('P542: the timesheets read are those of people with a timesheet in the period, each with a list of ids', () => {
  const { users, range, invoicing, timeZone } = weeklyReportTimesheetSample()
  const reads = weeklyReportTimesheetReads({ users, range, invoicing, timeZone } as never)
  assert.deepEqual(reads, ['sam', 'jo', 'al'].map((id) => ({ personId: id, userIds: [id], limit: 80 })))
})

test('P542: an original and its REV 1 count once, as REV 1, in any order', () => {
  for (const order of [(rows: Sample['storedSheets']) => rows, (rows: Sample['storedSheets']) => [...rows].reverse()]) {
    const result = inputs((sample) => ({ storedSheets: order(sample.storedSheets) }))
    assert.equal(result.sheets.filter((row) => row.personId === 'sam').length, 1)
    assert.equal(sheetOf(result, 'sam').revision, 1)
    assert.equal(result.weeks.filter((week) => week.userId === 'sam').length, 1)
    assert.deepEqual(linesOf(result, 'sam'), ['b1', 'b2'], "REV 1's signed bookings, never the original's")
  }
})

test('P542: REV 10 is later than REV 2, whatever order their ids sort in', () => {
  const result = inputs((sample) => {
    const [rev1, original] = sample.storedSheets
    const revision = (n: number, lines: unknown[]) => ({
      id: `${original.id}_rev${n}`,
      data: { ...rev1.data, revision: n, weeklyReportOverride: { ...(rev1.data as unknown as { weeklyReportOverride: object }).weeklyReportOverride, lines } },
    })
    const lines = (rev1.data as unknown as { weeklyReportOverride: { lines: unknown[] } }).weeklyReportOverride.lines
    return { storedSheets: [original, revision(10, lines), revision(2, lines.slice(0, 1))] as Sample['storedSheets'] }
  })
  assert.equal(sheetOf(result, 'sam').revision, 10)
  assert.deepEqual(linesOf(result, 'sam'), ['b1', 'b2'])
})

test('P542: a revision nobody has signed off leaves the run on its live bookings', () => {
  const result = inputs((sample) => ({
    storedSheets: sample.storedSheets.map((row) =>
      row.id.endsWith('_rev1') ? { ...row, data: { ...row.data, managerSignedAt: null, managerSignedByName: '', managerSignatureImageBase64: '' } } : row
    ) as Sample['storedSheets'],
  }))
  assert.equal(linesOf(result, 'sam'), undefined)
  assert.equal(sheetOf(result, 'sam').revision, 1)
  assert.equal(sheetOf(result, 'sam').payrollLines!.length, 2)
})

test('P542: a signed-off sheet with no signed copy gets one for the report only', () => {
  const sample = weeklyReportTimesheetSample()
  const before = plain(sample)
  const result = weeklyReportTimesheetInputs(sample as unknown as WeeklyReportTimesheetInputsInput)
  const week = result.weeks.find((row) => row.userId === 'jo')!
  assert.deepEqual(week.override.lines.map((line) => (line as { amount: number }).amount), [200])
  assert.equal(week.override.expenses.length, 1)
  assert.equal(sheetOf(result, 'jo').sheet!.weeklyReportOverride, null, 'the stored sheet still has none')
  assert.deepEqual(plain(sample), before, 'nothing passed in is changed')
})

test('P542: a person with no stored sheet has a row and their live lines, and is not left out', () => {
  const row = sheetOf(inputs(), 'al')
  assert.deepEqual([row.sheet, row.status, row.change, row.revision], [null, null, null, 0])
  assert.equal(row.payrollLines!.length, 1)
})

test('P542: a changed booking takes the run back to its live bookings only when its bookings are all held', () => {
  const removed = (sample: Sample) => sample.bookings.filter((booking) => booking.id !== 'b2')
  const signedRecord = (sample: Sample) => sample.storedSheets.map((row) => row.id.endsWith('_rev1')
    ? { ...row, data: { ...row.data, operativeSignedBookings: ['b1', 'b2'].map((bookingId) => ({ bookingId, collection: 'bookings', fingerprint: '', personId: 'sam', place: 'job-1' })), operativeSignedBookingsSignedAt: (row.data as { operativeSignedAt: string }).operativeSignedAt, operativeSignedBookingsAt: (row.data as { operativeSignedAt: string }).operativeSignedAt } }
    : row) as Sample['storedSheets']
  const held = inputs((sample) => ({ bookings: removed(sample), storedSheets: signedRecord(sample) }))
  assert.deepEqual(sheetOf(held, 'sam').change?.removedBookingIds, ['b2'])
  assert.equal(linesOf(held, 'sam'), undefined)
  for (const from of [null, '2026-11-17'] as Array<string | null>) {
    const partly = inputs((sample) => ({ bookings: removed(sample), storedSheets: signedRecord(sample), bookingsCoverFromDayKey: from as string }))
    assert.deepEqual(linesOf(partly, 'sam'), ['b1', 'b2'], 'an unread booking is never read as deleted')
  }
})

test('P542: the order of object fields never changes the answer, and the answer is plain JSON', () => {
  const reversed = (value: unknown): unknown =>
    Array.isArray(value) ? value.map(reversed)
      : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).reverse().map(([key, entry]) => [key, reversed(entry)]))
        : value
  const normal = inputs()
  assert.deepEqual(plain(weeklyReportTimesheetInputs(reversed(plain(weeklyReportTimesheetSample())) as WeeklyReportTimesheetInputsInput)), plain(normal))
  assert.deepEqual(plain(normal), JSON.parse(JSON.stringify(normal)))
})

test('P542: pay runs overlapping a midweek report stay on that pay run', () => {
  const weekly = { ...DEFAULT_INVOICING, paymentRunMode: 'recurring_timeframe' as const, recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday' }
  const one = payRunsOverlapping({ range: { startDayKey: '2026-10-28', endDayKey: '2026-10-29' }, invoicing: weekly, timeZone: 'Europe/London' })
  assert.deepEqual(one, [{ startDayKey: '2026-10-26', endDayKey: '2026-11-01' }])
  const across = payRunsOverlapping({ range: { startDayKey: '2026-10-28', endDayKey: '2026-11-02' }, invoicing: weekly, timeZone: 'Pacific/Auckland' })
  assert.deepEqual(across.map((run) => run.startDayKey), ['2026-10-26', '2026-11-02'])
})

test('Owner 23 Dec: a report is built only from complete reads; nothing to read is not a failure', () => {
  assert.deepEqual(reportReadsCheck({ timesheetsFailedNames: [] }), { ready: true, failedNames: [], message: null })
  assert.deepEqual(reportReadsCheck({ timesheetsFailedNames: ['Jo Smith', 'Al Day'] }), {
    ready: false,
    failedNames: ['Jo Smith', 'Al Day'],
    message: 'Could not load timesheets for Jo Smith, Al Day, so this report cannot be built yet. Try again.',
  })
  // 1.166.0: bookings or jobs only from the phone's own copy, named first.
  assert.equal(reportReadsCheck({ bookingsFailed: true }).message, 'Could not load bookings and jobs, so this report cannot be built yet. Try again.')
  assert.equal(
    reportReadsCheck({ bookingsFailed: true, timesheetsFailedNames: ['Jo Smith'] }).message,
    'Could not load bookings and jobs and timesheets for Jo Smith, so this report cannot be built yet. Try again.'
  )
  assert.equal(reportReadsCheck({ bookingsFailed: false }).ready, true)
  assert.equal(reportReadsCheck({ payRateHistoryFailed: true }).message, 'Could not load pay-rate history, so this report cannot be built yet. Try again.')
  assert.equal(
    reportReadsCheck({ payRateHistoryFailed: true, clashApprovalsFailed: true, timesheetsFailedNames: ['Jo Smith'] }).message,
    'Could not load pay-rate history, approved clashes and timesheets for Jo Smith, so this report cannot be built yet. Try again.'
  )
})

test('annual leave, the bank holidays and a person who could not be read stop the report too, each named', () => {
  const says = (input: Parameters<typeof reportReadsCheck>[0]) => reportReadsCheck(input).message
  assert.equal(says({ leaveFailed: true }), 'Could not load annual leave, so this report cannot be built yet. Try again.')
  assert.equal(says({ bankHolidaysFailed: true }), 'Could not load bank holidays, so this report cannot be built yet. Try again.')
  assert.equal(says({ payFailedNames: ['Jo Smith', 'Al Day'] }), 'Could not load pay details for Jo Smith, Al Day, so this report cannot be built yet. Try again.')
  assert.deepEqual(reportReadsCheck({ bookingsFailed: true, leaveFailed: true, bankHolidaysFailed: true, payFailedNames: ['Jo Smith'], timesheetsFailedNames: ['Jo Smith', 'Al Day'] }), {
    ready: false,
    failedNames: ['Jo Smith', 'Al Day'],
    message: 'Could not load bookings and jobs, annual leave, bank holidays, pay details for Jo Smith and timesheets for Jo Smith, Al Day, so this report cannot be built yet. Try again.',
  })
  assert.deepEqual(reportReadsCheck({ leaveFailed: false, bankHolidaysFailed: null, payFailedNames: [] }), { ready: true, failedNames: [], message: null })
})

test('company settings, the operatives list and the sub contractor names stop the report too, after the bookings', () => {
  const says = (input: Parameters<typeof reportReadsCheck>[0]) => reportReadsCheck(input).message
  assert.equal(says({ settingsFailed: true }), 'Could not load company settings, so this report cannot be built yet. Try again.')
  assert.equal(says({ operativesFailed: true }), 'Could not load the operatives list, so this report cannot be built yet. Try again.')
  assert.equal(says({ subcontractorsFailed: true }), 'Could not load sub contractor names, so this report cannot be built yet. Try again.')
  assert.equal(
    says({ leaveFailed: true, subcontractorsFailed: true, operativesFailed: true, settingsFailed: true, bookingsFailed: true }),
    'Could not load bookings and jobs, company settings, the operatives list, sub contractor names and annual leave, so this report cannot be built yet. Try again.'
  )
  // A list that loaded and is empty is not missing.
  assert.equal(reportReadsCheck({ settingsFailed: false, operativesFailed: false, subcontractorsFailed: null }).ready, true)
})

test('P542: a stored date reads the same as a Timestamp, a { seconds, nanoseconds } map, a Date or ISO text', () => {
  const ms = Date.UTC(2026, 10, 22, 18, 4, 5, 678)
  const map = { seconds: Math.floor(ms / 1000), nanoseconds: 678_000_000 }
  const forms = [new Date(ms).toISOString(), new Date(ms), ms, map, { ...map, toDate: () => new Date(ms), toMillis: () => ms }]
  const read = (when: unknown) => {
    const row = { id: 'x', date: when, amount: 1, bookingId: 'b1' }
    return timesheetLoadedSheet(
      {
        operativeSignedBookings: [{ bookingId: 'b1', collection: 'bookings', fingerprint: 'f', personId: 'sam' }],
        operativeSignedBookingsAt: when,
        operativeSignedBookingsSignedAt: when,
        reviewerBookingEdits: { bookings__b1: { bookingId: 'b1', forSignedAtMs: when } },
        expenseEntries: [{ id: 'e1', title: 'Parking', amount: 1, date: when }],
        weeklyReportOverride: { approvedAt: when, lines: [row], priceWork: [row], expenses: [row] },
      },
      { documentId: 'timesheet_sam_1', timeZone: 'Europe/London', nowMs: 0 }
    )
  }
  const expected = read(forms[0])
  assert.equal(expected.operativeSignedBookingsAt, new Date(ms).toISOString())
  assert.equal((expected.reviewerBookingEdits!.bookings__b1 as { forSignedAtMs: number }).forSignedAtMs, ms)
  assert.equal(expected.weeklyReportOverride!.lines[0].date, new Date(ms).toISOString())
  for (const form of forms) assert.deepEqual(read(form), expected)
})

test('P542: the report is the same whether the stored dates arrive as text or as { seconds, nanoseconds }', () => {
  const asMaps = (value: unknown): unknown =>
    typeof value === 'string' && /^\d{4}-\d\d-\d\dT.*Z$/.test(value)
      ? { seconds: Date.parse(value) / 1000, nanoseconds: 0 }
      : Array.isArray(value)
        ? value.map(asMaps)
        : value && typeof value === 'object'
          ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, asMaps(entry)]))
          : value
  // Sam signed b1 at 07:00; it now runs from 08:00, so the record of what was signed is what reopens the sheet.
  const signedThen = (sample: Sample) =>
    sample.storedSheets
      .filter((row) => !row.id.endsWith('_rev1'))
      .map((row) => {
        const { exportedAt, weeklyReportOverride, ...data } = row.data as Record<string, unknown>
        const signedAt = data.operativeSignedAt
        return {
          id: row.id,
          data: {
            ...data,
            operativeSignedBookings: [{ bookingId: 'b1', collection: 'bookings', fingerprint: '2026-11-16|CUSTOM HOURS|07:00|16:00|||Confirmed', personId: 'sam' }],
            operativeSignedBookingsAt: signedAt,
            operativeSignedBookingsSignedAt: signedAt,
          },
        }
      }) as unknown as Sample['storedSheets']
  const text = inputs((sample) => ({ storedSheets: signedThen(sample) }))
  assert.equal(sheetOf(text, 'sam').change?.reopened, true)
  assert.deepEqual(inputs((sample) => ({ storedSheets: asMaps(signedThen(sample)) as Sample['storedSheets'] })), text)
})

test('1.191.0: a sheet of somebody of another company, signed at another rate: the report says what the timesheet page says', () => {
  const live = sheetAtB()
  const counterSigned = counterSignedAtB(PAID_AT_A)
  const report = (signed: object, user: object = {}) => weeklyReportTimesheetInputs(reportAtB(signed, user))
  /** The timesheet page: the lines, whether they changed since they were signed, then the lines as signed. */
  const page = (signed: object, otherCompanyPerson: boolean) => {
    const change = signedTimesheetChangeForPeriod({ ...live, otherCompanyPerson, sheet: signed as never, liveLoaded: true, payLoaded: true, selfSigned: false })
    const lines = timesheetLinesAsSigned({ lines: timesheetPayrollLines({ ...live, otherCompanyPerson }).lines, sheet: signed as never, change })
    return { changed: change?.changed ?? false, amounts: lines.map((line) => line.amount) }
  }
  const said = (result: ReturnType<typeof report>) => ({ changed: result.sheets[0].change?.changed ?? false, amounts: result.sheets[0].payrollLines!.map((line) => line.amount) })
  const weekOf = (result: ReturnType<typeof report>) => result.weeks.flatMap((week) => week.override.lines.map((line) => (line as { amount: number }).amount))
  const theirs = { otherCompanyPerson: true }
  // Signed by them, signed off, and signed off by an app that stored no signed copy: £250 a day, as they signed it.
  for (const signed of [signedAtB(PAID_AT_A), counterSigned, { ...counterSigned, weeklyReportOverride: null }]) {
    assert.deepEqual(said(report(signed, theirs)), { changed: false, amounts: [250, 250] })
    assert.deepEqual(said(report(signed, theirs)), page(signed, true))
  }
  assert.deepEqual(weekOf(report(counterSigned, theirs)), [250, 250])
  assert.deepEqual(weekOf(report({ ...counterSigned, weeklyReportOverride: null }, theirs)), [250, 250])
  // Somebody of this company, and an app that does not give it: today's lines, as before.
  for (const user of [{}, { otherCompanyPerson: false }, { otherCompanyPerson: null }]) {
    assert.deepEqual(said(report(counterSigned, user)).amounts, timesheetPayrollLines({ ...live, otherCompanyPerson: null }).lines.map((line) => line.amount))
    assert.equal(report(counterSigned, user).sheets[0].payrollLines!.some((line) => 'payNotCompared' in line || 'rateMissing' in line), false)
  }
})
