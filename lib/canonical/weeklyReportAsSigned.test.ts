/**
 * Rulebook 1.192.0 §7: the Weekly report's own pay of a sheet somebody of another company signed at another rate is what
 * they signed, as its timesheet check line and the timesheet page already say. Everybody else's report is as it was.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { organizationPayPerson } from './payProfile.ts'
import { counterSignedAtB, PAID_AT_A, payRowsAtB, RATE_OF_B, reportAtB, sheetAtB, signedAtB } from './ownCompany.samples.ts'
import { signedTimesheetBookingRecord } from './timesheetBookingChanges.ts'
import { timesheetBookingDocuments, timesheetPayrollLines, timesheetSignedLiveLines } from './timesheetPayrollLines.ts'
import { weeklyReportPayRows, type WeeklyReportPaySheet } from './weeklyReportPay.ts'

type Row = Record<string, unknown>
type Booking = Row & { id: string; date: string }
const AT_180 = { payBasis: 'day', dayRate: 180 }
const SIGNED = signedAtB(PAID_AT_A)
const TWO_DAYS = sheetAtB().bookings as unknown as Booking[]
/** `person`'s signature over `bookings`, at that person's pay. */
const signs = (person: object, bookings: Booking[], managerSiteBookings: Booking[] = []) => {
  const live = { ...sheetAtB({ person: person as Row }), otherCompanyPerson: null, bookings, managerSiteBookings } as unknown as ReturnType<typeof sheetAtB>
  return { ...signedAtB(person as Row), operativeSignedBookings: signedTimesheetBookingRecord(timesheetSignedLiveLines(timesheetPayrollLines(live).lines), timesheetBookingDocuments(live.bookings, live.managerSiteBookings, live.timeZone)) }
}

type Over = { sheet?: object | null; user?: object; pay?: object; history?: object[]; bookings?: Booking[]; managerSiteBookings?: Booking[]; sheets?: (rows: WeeklyReportPaySheet[]) => WeeklyReportPaySheet[] | undefined; ids?: string[]; everyBookingHeld?: boolean }
/** The report of the run as every app builds it: `weeklyReportTimesheetInputs`, then `weeklyReportPayRows`. */
function report({ sheet = SIGNED, user = { otherCompanyPerson: true }, pay = AT_180, history = [], bookings = TWO_DAYS, managerSiteBookings = [], sheets = (rows) => rows, ids = ['SAM'], everyBookingHeld = true }: Over = {}) {
  const base = reportAtB(sheet ?? {}, { ...pay, ...user })
  const input = { ...base, ...(sheet ? {} : { storedSheets: [] }), bookings, managerSiteBookings, payRateHistory: history, bookingsCoverFromDayKey: everyBookingHeld ? '' : null } as unknown as typeof base
  const asked = JSON.parse(JSON.stringify(payRowsAtB(input, ids))) as ReturnType<typeof payRowsAtB>
  return weeklyReportPayRows({ ...asked, sheets: sheets(asked.sheets as WeeklyReportPaySheet[]) })
}
type Report = ReturnType<typeof report>
const rowsOf = (result: Report) => result.people[0].lines.map((row) => [row.line, row.days, row.rateText, row.pay])
const checkOf = (result: Report) => result.people[0].check?.label
/** The report without the timesheets: what it says when it prices every booking itself. */
const itself = (over: Over) => report({ ...over, sheets: () => undefined })
const asBefore = (over: Over, total: number) => {
  const { check: _check, ...person } = report(over).people[0]
  const { check: _none, ...before } = itself(over).people[0]
  assert.deepEqual(person, before)
  assert.equal(report(over).grandTotal, total)
  assert.deepEqual(report(over).paidDays, itself(over).paidDays)
}

test('1.192.0: signed at £250 a day, £180 here by now, not signed off yet: the report pays what was signed and the check line agrees', () => {
  const result = report()
  assert.deepEqual(rowsOf(result), [['Weekday standard', 2, '£250.00/day', 500]])
  assert.equal(result.people[0].personTotal, 500)
  assert.equal(result.grandTotal, 500)
  assert.equal(checkOf(result), 'Timesheet: Submitted · Timesheet £500.00 ✓')
  assert.deepEqual(result.paidDays, itself({}).paidDays, 'hours and days are not pay: the job tables are as they were')
  // Signed off, it already read so.
  const signedOff = report({ sheet: counterSignedAtB(PAID_AT_A) })
  assert.equal(signedOff.grandTotal, 500)
  assert.equal(checkOf(signedOff), 'Timesheet: Signed · Timesheet £500.00 ✓')
})

test('1.192.0: signed at a rate, none here: the signed pay, never "Rate not set"', () => {
  const result = report({ pay: {} })
  assert.deepEqual(rowsOf(result), [['Weekday standard', 2, '£250.00/day', 500]])
  assert.match(checkOf(result)!, /£500\.00 ✓$/)
})

test('1.192.0: overtime, a Saturday, an hourly rate and a manager site booking are paid as signed too', () => {
  const day = (id: string, date: string, start: string, end: string, over: object = {}) =>
    ({ id, operativeId: 'SAM', projectId: 'JOB', date: `${date}T00:00:00.000Z`, timeSlot: 'CUSTOM HOURS', workStartTime: start, workEndTime: end, status: 'Confirmed', ...over }) as Booking
  const bookings = [day('A1', '2026-12-07', '07:30', '18:00'), day('A2', '2026-12-08', '07:30', '16:00'), day('A3', '2026-12-12', '08:00', '12:00')]
  const site = [day('A1', '2026-12-09', '07:30', '16:00', { userId: 'SAM', locationType: 'project', locationId: 'JOB' })]
  for (const [then, now] of [[PAID_AT_A, AT_180], [{ ...PAID_AT_A, payBasis: 'hourly', hourlyRate: 30, dayRate: null }, { payBasis: 'hourly', hourlyRate: 20 }]]) {
    const over = { sheet: signs(then, bookings, site), pay: now, bookings, managerSiteBookings: site }
    const signed = report(over)
    const atHome = itself({ ...over, pay: then })
    assert.deepEqual(rowsOf(signed), rowsOf(atHome), 'the very rows of the rate they signed at')
    assert.ok(rowsOf(signed).length >= 3)
    assert.equal(signed.grandTotal, atHome.grandTotal)
    assert.notEqual(signed.grandTotal, itself(over).grandTotal)
    assert.match(checkOf(signed)!, / ✓$/)
  }
})

test('1.192.0: a booking added since they signed is paid at the rate here, on a row of its own', () => {
  const result = report({ bookings: [...TWO_DAYS, { ...TWO_DAYS[0], id: 'BK-9', date: '2026-12-09T00:00:00.000Z' }] })
  assert.deepEqual(rowsOf(result), [['Weekday standard', 2, '£250.00/day', 500], ['Weekday standard', 1, '£180.00/day', 180]])
  assert.equal(result.grandTotal, 680)
  assert.match(checkOf(result)!, /£680\.00 ✓$/)
})

test('1.192.0: as before for everybody and everything else', () => {
  // Somebody of this company, and an app that does not say whose company it is.
  for (const user of [{}, { otherCompanyPerson: false }, { otherCompanyPerson: null }]) asBefore({ user }, 360)
  // Not signed: no sheet at all, and one with entries only.
  asBefore({ sheet: null }, 360)
  asBefore({ sheet: { priceWorkEntries: [], expenseEntries: [] } }, 360)
  // A rate of this company covers the days now: that rate, as on the timesheet.
  asBefore({ history: [{ ...RATE_OF_B, dayRate: 180 }] }, 360)
  // Back with the person to sign again: one of the two days was taken off.
  asBefore({ bookings: TWO_DAYS.slice(0, 1) }, 180)
  // Signed at the very rate of this company: the same row, not one of its own.
  asBefore({ sheet: signedAtB(organizationPayPerson({ organizationId: 'B', person: { ...PAID_AT_A, ...AT_180, organizationId: 'B' } }) as Row) }, 360)
  // Signed when there was no rate at all.
  asBefore({ sheet: signedAtB(), pay: {} }, 0)
  // A sheet from before 1.192.0 has no `pricedAsSigned` on its lines.
  const older = (rows: WeeklyReportPaySheet[]) => rows.map((row) => ({ ...row, payrollLines: row.payrollLines!.map(({ pricedAsSigned: _mark, ...line }) => line) }))
  assert.deepEqual(report({ sheets: older }).people[0].lines, itself({}).people[0].lines)
  // No timesheets given.
  assert.equal(itself({}).grandTotal, 360)
  assert.deepEqual(report({ sheets: () => [] }).people[0].lines, itself({}).people[0].lines)
})

test('1.192.0: a booking whose times changed since they signed is at the rate here, on both sides', () => {
  const bookings = [TWO_DAYS[0], { ...TWO_DAYS[1], timeSlot: 'CUSTOM HOURS', workStartTime: '07:30', workEndTime: '11:45' }]
  // The sheet is back with them: nothing is taken from what they signed.
  asBefore({ bookings }, 275.63)
  asBefore({ bookings, sheet: counterSignedAtB(PAID_AT_A) }, 275.63)
  // An app that does not hold every booking cannot say so: the changed booking alone is at the rate here.
  const result = report({ bookings, everyBookingHeld: false })
  assert.deepEqual(rowsOf(result).map(([, , rate, pay]) => [rate, pay]), [['£250.00/day', 250], ['£180.00/day', 95.63]])
  assert.match(checkOf(result)!, /£345\.63 ✓$/)
})

test('1.192.0: the sheet the check line reads is the sheet the pay is read from', () => {
  // A second account of the person with a signed sheet at £999 for the same run: their own sheet counts, on both sides.
  const second = (rows: WeeklyReportPaySheet[]) => [
    { ...rows[0], personId: 'SAM-OLD', payrollLines: rows[0].payrollLines!.map((line) => ({ ...line, amount: 999, dayRate: 999 })) },
    ...rows,
  ]
  const result = report({ sheets: second, ids: ['sam', 'SAM-OLD'] })
  assert.equal(result.grandTotal, 500)
  assert.match(checkOf(result)!, /£500\.00 ✓$/)
})
