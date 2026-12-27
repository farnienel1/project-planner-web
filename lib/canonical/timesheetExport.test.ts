/** Rulebook 1.142.0 (Android launch P235): exporting signed timesheets by email, and the timesheet PDF as rows and words. */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'
import { englishInstantDayText } from './englishText.ts'
import { DEFAULT_PAYROLL_POLICY, weekdayPaidHours } from './organizationSettings.ts'
import { payrollTimePolicyForDayFromState, type PayrollTimePolicyState } from './payrollPolicySchedule.ts'
import { timesheetDocument, timesheetDocumentLines, timesheetDocumentTotal, timesheetRateChangeNotes, timesheetSignatureNotes } from './timesheetDocument.ts'
import {
  TIMESHEET_EXPORT_FILE_NAME_MAX,
  TIMESHEET_EXPORT_MAX_ATTACHMENTS,
  TIMESHEET_EXPORT_MAX_ATTACHMENT_BYTES,
  timesheetExportEmailData,
  timesheetExportFileName,
  timesheetExportRecipientCheck,
  timesheetExportRunGroups,
  timesheetExportStampDecision,
  timesheetGeneratedFileName,
  timesheetPaymentRunStamp,
} from './timesheetExport.ts'
import { payForHours, roundPennies } from './payRate.ts'
import { signedTimesheetLineDetails, timesheetHoursRateLine, timesheetLabourDetails } from './timesheetPayLineText.ts'
import { timesheetSignedSnapshot } from './timesheetPayrollLines.ts'
import { fileNameWithin, timesheetExportStoragePath } from './timesheetPeriod.ts'
import { fileReportFileName } from './fileReports.ts'
import { orgComplianceFileName, orgComplianceZipEntryNames } from './orgCompliance.ts'

const signedCopy = { lines: [], priceWork: [], expenses: [] }
const signed = { userId: 'u1', operativeSignedAt: '2026-10-01T09:00:00Z', managerSignedAt: '2026-10-02T09:00:00Z' }

test('1.142.0 P235: what the export stamp does to one stored sheet', () => {
  const decide = (input: Record<string, unknown>) => timesheetExportStampDecision({ stored: signed, weeklyReportOverride: signedCopy, ...input } as never)
  assert.equal(decide({}), 'stamped')
  assert.equal(decide({ stored: null }), 'missing')
  assert.equal(decide({ weeklyReportOverride: null }), 'missing', 'no signed copy is never stamped')
  for (const exportedAt of ['2026-10-05T08:00:00Z', 1_791_187_200_000, { seconds: 1_791_187_200, nanoseconds: 0 }])
    assert.equal(decide({ stored: { ...signed, exportedAt } }), 'already-exported')
  assert.equal(decide({ stored: { ...signed, exportedAt: null } }), 'stamped')
  assert.equal(decide({ nextVersionExists: true }), 'superseded')
  assert.equal(decide({ nextVersionExists: true, stored: { ...signed, exportedAt: 1_791_187_200_000 } }), 'already-exported', 'exported wins')
  const lateExtras = [{ kind: 'expense', id: 'late1', title: 'Taxi', details: '', jobNumber: 'J-1', date: '2026-09-20T00:00:00Z', amount: 20 }]
  assert.equal(decide({ stored: { ...signed, lateExtras } }), 'late-extras-waiting')
  // A signed copy holding a late extra nobody approved is out of step with the stored sheet.
  assert.equal(decide({ weeklyReportOverride: { ...signedCopy, expenses: [{ id: 'late1', amount: 20, lateExtra: true }] } }), 'late-extras-waiting')
})

test('1.142.0 P235: pay runs in the order they are sent, with their stamp', () => {
  assert.deepEqual(
    timesheetExportRunGroups([
      { startDayKey: '2026-12-16', endDayKey: '2027-01-15' },
      { startDayKey: '2026-12-01', endDayKey: '2026-12-15' },
    ]).map((group) => [group.periodText, group.paymentRunStamp, group.indexes]),
    [
      ['1 – 15 December 2026', '01.12.26 15.12.26', [1]],
      ['16 December 2026 – 15 January 2027', '16.12.26 15.01.27', [0]],
    ]
  )
  assert.deepEqual(timesheetExportRunGroups([]), [])
  assert.equal(timesheetPaymentRunStamp('junk', '2026-12-15'), '')
})

test('1.142.0 P235: one run’s email, and its attachment or link limits', () => {
  const run = { periodText: 'P', paymentRunStamp: 'S' }
  const files = (count: number, byteLength: number, linked: (index: number) => boolean) =>
    Array.from({ length: count }, (_, index) => ({ fileName: `${index}.pdf`, byteLength, downloadUrl: linked(index) ? `u${index}` : null }))
  const delivery = (list: ReturnType<typeof files>) => timesheetExportEmailData({ run, files: list })?.delivery
  assert.equal(timesheetExportEmailData({ run, files: [] }), null)
  assert.equal(timesheetExportEmailData({ run, files: [null] }), null)
  assert.equal(delivery(files(TIMESHEET_EXPORT_MAX_ATTACHMENTS, 1, () => false)), 'attach')
  assert.equal(delivery(files(TIMESHEET_EXPORT_MAX_ATTACHMENTS + 1, 1, () => true)), 'linksOnly')
  assert.equal(delivery(files(1, TIMESHEET_EXPORT_MAX_ATTACHMENT_BYTES, () => false)), 'attach', 'exactly at the limit')
  assert.equal(delivery(files(2, TIMESHEET_EXPORT_MAX_ATTACHMENT_BYTES, () => true)), 'linksOnly')
  assert.equal(delivery(files(2, TIMESHEET_EXPORT_MAX_ATTACHMENT_BYTES, (index) => index === 0)), 'tooLarge')
  const data = timesheetExportEmailData({ run, files: [null, { fileName: 'a.pdf' }, { fileName: 'b.pdf', downloadUrl: 'u' }] })
  assert.deepEqual(data, { weekTitle: 'P', paymentRunStamp: 'S', timesheetCount: 2, attachmentNames: ['a.pdf', 'b.pdf'], downloadLinks: [{ fileName: 'b.pdf', url: 'u' }], fileIndexes: [1, 2], delivery: 'attach' })
})

test('1.142.0 P235: the export goes to the exporter’s own sign-in email only', () => {
  assert.deepEqual(timesheetExportRecipientCheck({ requested: '', callerEmail: ' Pat@Site.test ' }), { allowed: true, recipient: 'pat@site.test' })
  assert.equal(timesheetExportRecipientCheck({ requested: 'a@site.test, pat@site.test', callerEmail: 'pat@site.test' }).allowed, false)
  assert.equal(timesheetExportRecipientCheck({ requested: 'pat@site.test', callerEmail: '' }).allowed, false)
})

test('1.142.0 P235: a row’s date is web’s old text, every day of five years in four zones', () => {
  for (const timeZone of ['Europe/London', 'America/New_York', 'Asia/Kolkata', 'Pacific/Auckland']) {
    const intl = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone })
    for (let ms = Date.UTC(2025, 0, 1, 11, 30); ms < Date.UTC(2030, 0, 1); ms += 86_400_000) {
      const at = new Date(ms)
      assert.equal(englishInstantDayText(at, timeZone, 'shortWeekdayDayShortMonth'), intl.format(at).replace(',', ''), `${timeZone} ${at.toISOString()}`)
    }
  }
})

const early = { ...DEFAULT_PAYROLL_POLICY, standardDayStart: '06:00', standardDayEnd: '14:30', unpaidBreakMinutes: 30, breakWindowStart: '10:00', breakWindowEnd: '10:30' }
const late = { ...early, standardDayStart: '08:00', standardDayEnd: '17:00' }
const policyState: PayrollTimePolicyState = {
  current: late,
  prior: early,
  effectiveFrom: '2026-09-23',
  scheduled: null,
  history: [{ effectiveFrom: '1970-01-01', policy: early }, { effectiveFrom: '2026-09-23', policy: late }],
} as never
const live = (id: string, day: string, partial: Record<string, unknown> = {}) => ({
  id, bookingId: id, dateMs: Date.parse(`${day}T00:00:00Z`), dayKey: day, jobNumber: 'J-1', projectName: 'Site One', details: 'FULL DAY', paidHours: 8, payrollBasis: 'dayRate' as const,
  dayRate: 240, standardDayHours: 8, amount: 240, isPayeDay: false, isOvertimeLine: false, hasRate: true, ...partial,
})
const lines = [live('op-1', '2026-09-16'), live('op-2', '2026-09-24'), live('op-3', '2026-09-25', { isPayeDay: true, amount: 0 })]
const shared = { sheet: { userId: 'u1' }, lines, timeZone: 'Europe/London', extrasMode: 'raw' as const, currency: 'GBP' }

test('1.142.0 P235: each row reads the working hours of its own day, from the state or from web’s callbacks', () => {
  const fromState = timesheetDocumentLines({ ...shared, policyState } as never)
  assert.deepEqual(fromState.map((row) => row.details.split(' · ')[0]), ['Full day 06:00–14:30', 'Full day 08:00–17:00'], 'the PAYE day has no row')
  const fromCallbacks = timesheetDocumentLines({ ...shared, standardDayHours: weekdayPaidHours(late) } as never, {
    policyOn: (day) => payrollTimePolicyForDayFromState(policyState, day),
    standardDayHoursOn: (day) => weekdayPaidHours(payrollTimePolicyForDayFromState(policyState, day)),
  })
  assert.deepEqual(fromCallbacks, fromState)
  assert.deepEqual(timesheetDocumentLines(JSON.parse(JSON.stringify({ ...shared, policyState }))), fromState, 'plain JSON in')
  assert.equal(timesheetDocumentTotal(fromState), 480)
})

test('1.142.0 P235: the page’s words', () => {
  const page = timesheetDocument({ organizationName: 'Raccord', personName: 'Ada', startDayKey: '2026-09-16', endDayKey: '2026-09-30', timeZone: 'Europe/London', generatedAtMs: Date.UTC(2026, 9, 5, 8, 7), lines: [], amount: null, utrNumber: '1' })
  assert.deepEqual(page.metaRows, [
    [{ label: 'Company', value: 'Raccord' }, { label: 'Name', value: 'Ada' }],
    [{ label: 'Generated', value: '5 Oct 2026, 09:07' }, { label: 'TIMESHEET PERIOD', value: '16 – 30 September 2026' }],
    [null, { label: 'UTR number', value: '1' }],
  ])
  assert.equal(page.totalText, 'Rate not set')
  assert.deepEqual(timesheetSignatureNotes({ ...signed, operativeSignedByName: '', managerSignedByName: 'Pat' }, 'Europe/London'), ['Line manager counter-signed by Pat on 2 Oct 2026, 10:00.'])
  // Only this person's rates, by the day they count from.
  const row = (partial: Record<string, unknown>) => ({ id: 'h', userId: 'u1', operativeId: null, dayRate: 260, payBasis: 'day', effectiveAtMs: Date.UTC(2026, 8, 20, 23), ...partial })
  const notes = (history: unknown[]) => timesheetRateChangeNotes({ history, person: { id: 'U1' }, operatives: [], startDayKey: '2026-09-21', endDayKey: '2026-09-30', timeZone: 'Europe/London', currency: 'GBP' } as never)
  assert.deepEqual(notes([row({}), row({ userId: 'u2' }), row({ effectiveAtMs: Date.UTC(2026, 8, 20, 22, 59) })]), ['Rate updated to £260.00/day from Mon 21 Sept.'])
})

test('1.166.0 P652: every person’s name gives an attachment name the email function takes', () => {
  // The function itself: one name it refuses stops the whole pay run's email.
  const { parseAttachments } = createRequire(import.meta.url)('../../functions/email/attachments.js') as {
    parseAttachments: (raw: unknown, kinds: string[]) => { filename: string }[]
  }
  const stamp = '16.09.26 30.09.26'
  const file = (name: string) => {
    const fileName = timesheetExportFileName(name, stamp)
    assert.equal(parseAttachments([{ filename: fileName, content: 'QUJD' }], ['pdf'])[0].filename, fileName.trim(), name)
    assert.ok(fileName.endsWith(` timesheet for payment run date ${stamp}.pdf`), 'the pay run is always whole')
    return fileName
  }
  assert.equal(file('A/B Fox \\ Sons'), `A-B Fox - Sons timesheet for payment run date ${stamp}.pdf`)
  assert.equal(file('Ada "Ace" Booked'), `Ada -Ace- Booked timesheet for payment run date ${stamp}.pdf`)
  assert.equal(file('Ada\nBooked'), `Ada Booked timesheet for payment run date ${stamp}.pdf`)
  const long = file('Ada Booked '.repeat(30))
  assert.ok(long.length <= TIMESHEET_EXPORT_FILE_NAME_MAX && long.startsWith('Ada Booked Ada Booked'))
  assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])/.test(file(`x${'\u{1F600}'.repeat(150)}`)), 'an emoji is never cut in half')
  // Exactly today's name for everybody else, spaces and accents included.
  for (const name of ['Ada Booked', 'Zoë  O’Brien-Løv', 'Jr. Sam (Lee) & Co', '', ' Ada '])
    assert.equal(file(name), `${name} timesheet for payment run date ${stamp}.pdf`)
  assert.equal(timesheetGeneratedFileName(' A/B: D ', 1_791_187_620_000), 'Timesheet-_A-B-_D_-1791187620.pdf')
  assert.equal(timesheetExportStoragePath('org', 'A/B "C".pdf', 5, 'u1'), 'organizations/org/timesheetExports/u1_5_A-B_-C-.pdf')
})

test('a long file name is cut before its ending; a stored one never holds two dots in a row', () => {
  const long = 'Ada Booked '.repeat(40)
  const own = timesheetGeneratedFileName(long, 1_791_187_620_000)
  assert.ok(own.length <= TIMESHEET_EXPORT_FILE_NAME_MAX && own.endsWith('-1791187620.pdf') && own.startsWith('Timesheet-Ada_Booked_Ada'))
  assert.equal(fileNameWithin('PL.pdf', 200), 'PL.pdf')
  assert.equal(fileNameWithin(`${'x'.repeat(300)}.pdf`, 200), `${'x'.repeat(196)}.pdf`)
  assert.equal(fileNameWithin('x'.repeat(300), 200).length, 200)
  assert.equal(fileNameWithin(`${'\u{1F600}'.repeat(150)}.pdf`, 201), `${'\u{1F600}'.repeat(98)}.pdf`, 'an emoji is never cut in half')
  assert.equal(fileNameWithin(`J. ${'Smith and Sons '.repeat(20)}`, 50).length <= 50, true, 'a dot in a sentence is no ending')
  assert.ok(orgComplianceFileName(`${'Insurance '.repeat(30)}.pdf`, 'organizations/o/compliance/u_1.pdf').endsWith('.pdf'))
  assert.ok(fileReportFileName(`organizations/o/files/${'a'.repeat(300)}.jpg`).endsWith('.jpg'))
  const zip = orgComplianceZipEntryNames([{ fileName: `${'a'.repeat(300)}.pdf` }, { fileName: `${'a'.repeat(300)}.pdf` }])
  assert.deepEqual(zip.map((name) => name.slice(-8)), ['aaaa.pdf', ' (2).pdf'])
  assert.equal(timesheetExportStoragePath('org', 'Ada B.. timesheet.pdf', 5, 'u1'), 'organizations/org/timesheetExports/u1_5_Ada_B._timesheet.pdf')
  assert.equal(timesheetExportStoragePath('org', ' ', 5, 'u1'), 'organizations/org/timesheetExports/u1_5_timesheet.pdf')
})

test('a row of the PDF prints its sum only when quantity × rate comes to its amount', () => {
  const words = (line: object, sheet: object = {}) =>
    timesheetDocumentLines({ ...shared, lines: [line], sheet: { userId: 'u1', ...sheet }, extrasMode: 'decided', policyState } as never).map((row) => [row.details, row.amount])
  const day = live('op-1', '2026-09-16', { details: '06:00–14:30', dayRate: 225, amount: 225 })
  const edited = (revisedAmount: number) => ({ payrollLineReviews: { 'op-1': { decision: 'edited', revisedAmount } } })
  assert.deepEqual(words(day), [['06:00–14:30 · 1.00 day × £225.00/day = £225.00', 225]])
  // An old sheet with an edited review: the edited amount, never as a sum (the iPhone's testAnEditedAmountIsNeverPrintedAsAFalseSum).
  assert.deepEqual(words(day, edited(200)), [['06:00–14:30 · 1.00 day · £225.00/day', 200]])
  assert.deepEqual(words(day, edited(225)), [['06:00–14:30 · 1.00 day × £225.00/day = £225.00', 225]])
  assert.deepEqual(words(live('op-1', '2026-09-16', { payrollBasis: 'hourly', hourlyRate: 20, amount: 160 }), edited(150)), [['Full day 06:00–14:30 · 8.00 hours · £20.00/hr', 150]])
  const overtime = { details: '15:00–21:30 · OT 6.5h × 2 − 0.5h break = 12.5h', isOvertimeLine: true, otMultiplier: 2, otClockHours: 6.5, otBreakHours: 0.5, paidHours: 6.25 }
  const hourlyOvertime = live('op-1', '2026-09-16', { ...overtime, payrollBasis: 'hourly', hourlyRate: 40, amount: 250 })
  assert.deepEqual(words(hourlyOvertime), [['15:00–21:30 · 6.5h × 2 − 0.5h break = 12.5h × £20.00/hr = £250.00', 250]])
  assert.deepEqual(words(hourlyOvertime, edited(240)), [['15:00–21:30 · 6.5h × 2 − 0.5h break = 12.5h · £20.00/hr', 240]])

  // A signed row with and without its live line reads the same. Edit hours stores its own hours and pay: its sum is true.
  const signedRow = (partial: object) => ({ weeklyReportOverride: { lines: [{ id: 'op-1', date: '2026-09-16T00:00:00Z', details: '06:00–14:30', paidHours: 8, days: 1, amount: 225, isOvertime: false, payBasis: 'day', ...partial }], priceWork: [], expenses: [] } })
  const both = (line: object, partial: object) => {
    const rows = words(line, signedRow(partial))
    assert.deepEqual(timesheetDocumentLines({ ...shared, lines: [], sheet: { userId: 'u1', ...signedRow(partial) }, extrasMode: 'decided', policyState } as never).map((row) => [row.details, row.amount]), rows)
    return rows[0]
  }
  assert.deepEqual(both(day, {}), ['06:00–14:30 · 1.00 day × £225.00/day = £225.00', 225])
  const editHours = { decision: 'edited', amount: 112.5, paidHours: 4, days: 0.5, appliedReviewKey: 'edited|112.5|4|0||||' }
  assert.deepEqual(both(day, editHours), ['06:00–14:30 · 0.50 days × £225.00/day = £112.50', 112.5])
  assert.deepEqual(both(day, { ...editHours, appliedReviewKey: undefined, reviewPartOf: 'op-1' }), ['06:00–14:30 · 0.50 days × £225.00/day = £112.50', 112.5])
  // An amount changed at signing: the days were scaled to it (0.97), and are never printed; nor is a sum.
  assert.deepEqual(both(day, { decision: 'edited', amount: 218, days: 218 / 225, appliedReviewKey: 'edited|218||||||' }), ['06:00–14:30 · 1.00 day · £225.00/day', 218])
  assert.deepEqual(both(live('op-1', '2026-09-16', { details: '06:00–14:30', payrollBasis: 'hourly', hourlyRate: 20, amount: 160 }), { payBasis: 'hourly', decision: 'edited', amount: 150, days: 150 / 160, appliedReviewKey: 'edited|150||||||' }), ['06:00–14:30 · 8.00 hours · £20.00/hr', 150])
  // The booking or the rate changed since: as it was signed, still with no sum, also when the booking now makes the amount.
  const cut = { decision: 'edited', amount: 200, days: 200 / 225, appliedReviewKey: 'edited|200||||||' }
  for (const now of [{ dayRate: 250, amount: 250 }, { paidHours: 4, amount: 112.5 }, { dayRate: 400, paidHours: 4, amount: 200 }, { isPayeDay: true, amount: 0 }])
    assert.deepEqual(both({ ...day, ...now }, cut), ['06:00–14:30 · 1.00 day · £225.00/day', 200], JSON.stringify(now))
  // No rate at signing, days cut to pennies, or an old copy that does not say how it was changed: what the booking says,
  // or the hours alone.
  for (const unsure of [{ appliedReviewKey: undefined }, { days: 1 }, { days: 0.89 }, { days: 0 }, { payBasis: undefined, days: 200 / 225 }]) {
    assert.deepEqual(words(day, signedRow({ ...cut, ...unsure })), [['06:00–14:30 · 1.00 day · £225.00/day', 200]])
    assert.deepEqual(words({ ...day, paidHours: 4, amount: 112.5 }, signedRow({ ...cut, ...unsure })), [['06:00–14:30 · 8.00 hours', 200]])
  }
  // Signed, then the rate or the employment type changed: as it was signed.
  assert.deepEqual(both({ ...day, dayRate: 250, amount: 250 }, {}), ['06:00–14:30 · 1.00 day × £225.00/day = £225.00', 225])
  assert.deepEqual(both({ ...day, isPayeDay: true, amount: 0 }, {}), ['06:00–14:30 · 1.00 day × £225.00/day = £225.00', 225])
  // Pay for no hours has neither a quantity nor a rate. A signed line with no pay basis stored: one is never guessed.
  const hourly = live('op-1', '2026-09-16', { details: '06:00–09:00', payrollBasis: 'hourly', hourlyRate: 20, paidHours: 3, amount: 60 })
  assert.deepEqual(words(hourly, signedRow({ payBasis: 'hourly', paidHours: 3, decision: 'edited', amount: 100 })), [['06:00–09:00 · 3.00 hours · £20.00/hr', 100]])
  assert.deepEqual(words({ ...day, paidHours: 0, amount: 0 }, signedRow({ paidHours: 0, days: 0, decision: 'edited', amount: 55.5 })), [['06:00–14:30', 55.5]])
  assert.deepEqual(words({ ...day, isPayeDay: true, amount: 0 }, signedRow({ payBasis: undefined })), [['06:00–14:30 · 8.00 hours', 225]])
  assert.deepEqual(words(day, signedRow({ payBasis: undefined, amount: 200 })), [['06:00–14:30 · 1.00 day · £225.00/day', 200]])
  // £100 for 3 hours is no hourly rate in pennies; 3 hours at £18.75 × 1.5 is (£84.375 pays £84.38).
  const hours = (partial: object) => timesheetDocumentLines({ ...shared, lines: [], sheet: signedRow({ payBasis: 'hourly', paidHours: 3, details: '', ...partial }), extrasMode: 'decided', policyState } as never)[0].details
  assert.equal(hours({ amount: 100 }), '3.00 hours · £33.33/hr')
  assert.equal(hours({ decision: 'edited', amount: 100 }), '3.00 hours')
  assert.equal(hours({ amount: 84.38, isOvertime: true, otMultiplier: 1.5 }), '3.00 hours × £28.13/hr = £84.38')
})

test('every line nobody changed prints the sum it always did', () => {
  let checked = 0
  for (const payrollBasis of ['dayRate', 'hourly'] as const)
    for (const rate of [18.75, 21.37, 187.33, 225])
      for (const standardDayHours of [7.25, 8.5])
        for (const otMultiplier of [1, 1.5, 2])
          for (let paidHours = 0.25; paidHours <= 12; paidHours += 0.25) {
            const amount = payForHours({ payBasis: payrollBasis === 'hourly' ? 'hourly' : 'day', dayRate: rate, hourlyRate: rate, paidHours, standardDayHours, otMultiplier })
            const overtime = otMultiplier > 1
            const priced = rate * otMultiplier
            const line = live('op-1', '2026-09-16', { details: '', payrollBasis, dayRate: priced, hourlyRate: priced, standardDayHours, paidHours, amount, isOvertimeLine: overtime, otMultiplier: overtime ? otMultiplier : null })
            assert.equal(timesheetLabourDetails(line, 'GBP'), timesheetHoursRateLine(line, 'GBP'))
            const signedLine = { paidHours, days: paidHours / standardDayHours, amount, isOvertime: overtime, payBasis: payrollBasis === 'hourly' ? 'hourly' : 'day', otMultiplier: overtime ? otMultiplier : null, details: '' }
            assert.match(signedTimesheetLineDetails(signedLine, standardDayHours, 'GBP'), / × .* = /, JSON.stringify(signedLine))
            checked += 1
          }
  assert.equal(checked, 2 * 4 * 2 * 3 * 48)
})

test('a row whose amount was changed at signing prints the hours and rate it had, never the scaled ones', () => {
  const counted = { ...early, saturday: { ...early.saturday, countsAsStandardHours: 4 } }
  const state = { current: counted, prior: null, effectiveFrom: null, scheduled: null, history: [{ effectiveFrom: '1970-01-01', policy: counted }] } as never
  const print = (lines: object[], sheet: object) =>
    timesheetDocumentLines({ ...shared, lines, sheet: { userId: 'u1', ...sheet }, extrasMode: 'decided', policyState: state } as never)
  const sign = (line: object, payrollLineReviews: object) => {
    const sheet = { userId: 'u1', operativeSignedAt: '2026-10-01T09:00:00Z', operativeSignedByName: 'A', operativeSignatureImageBase64: 'x', managerSignedAt: '2026-10-02T09:00:00Z', managerSignedByName: 'B', managerSignedByUserId: 'm', managerSignatureImageBase64: 'y', payrollLineReviews }
    const signedNow = timesheetSignedSnapshot({ sheet, lines: [line], approver: { userId: 'm', name: 'B' }, person: { id: 'u1', name: 'A' }, approvedAtMs: 2, selfSigned: false, policyState: state, timeZone: 'Europe/London' } as never)
    assert.ok(signedNow, 'fully signed')
    return { ...sheet, weeklyReportOverride: signedNow.override }
  }
  let checked = 0
  for (const dayKey of ['2026-09-16', '2026-09-19'])
    for (const payrollBasis of ['dayRate', 'hourly'] as const)
      for (const rate of [18.75, 187.33, 225])
        for (const otMultiplier of [1, 1.5, 2])
          for (const paidHours of [1.25, 4, 7.5, 8]) {
            const overtime = otMultiplier > 1
            const standardDayHours = dayKey === '2026-09-19' && !overtime ? 4 : 8
            const priced = rate * otMultiplier
            const amount = payForHours({ payBasis: payrollBasis === 'hourly' ? 'hourly' : 'day', dayRate: rate, hourlyRate: rate, paidHours, standardDayHours, otMultiplier })
            const line = live('op-1', dayKey, { details: '07:30–16:00', payrollBasis, dayRate: priced, hourlyRate: priced, standardDayHours, paidHours, amount, isOvertimeLine: overtime, otMultiplier: overtime ? otMultiplier : null })
            const plain = print([], sign(line, {}))[0].details
            assert.match(plain, / × .* = /)
            for (const revisedAmount of [amount - 0.07, amount * 0.9, amount + 30.01]) {
              const sheet = sign(line, { 'op-1': { decision: 'edited', revisedAmount } })
              // The unchanged row's own quantity and rate, without its sum; with the booking there, the booking's.
              const [alone] = print([], sheet)
              assert.equal(alone.details, plain.replace(/ = .*$/, '').replace(' × ', ' · '), JSON.stringify(line))
              const [beside] = print([line], sheet)
              assert.equal(beside.details, timesheetLabourDetails({ ...line, amount: revisedAmount }, 'GBP'))
              assert.doesNotMatch(beside.details, /=/)
              assert.deepEqual([alone.amount, beside.amount], [roundPennies(revisedAmount), roundPennies(revisedAmount)])
              checked += 1
            }
          }
  assert.equal(checked, 2 * 2 * 3 * 3 * 4 * 3)
  // Pay for no hours: neither, in every place the row is worded.
  const none = { ...live('op-1', '2026-09-16', { details: 'FULL DAY', paidHours: 0, amount: 0 }) }
  const [row] = print([], sign(none, { 'op-1': { decision: 'edited', revisedAmount: 100 } }))
  assert.deepEqual([row.details, row.description, row.amount], ['', 'J-1 Site One', 100])
})
