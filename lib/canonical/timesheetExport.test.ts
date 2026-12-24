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
import { timesheetExportStoragePath } from './timesheetPeriod.ts'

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
