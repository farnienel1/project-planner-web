/**
 * Rulebook 1.194.2 §25 (owner, 26 Dec): an overtime report shows the overtime's own start and finish, before and after
 * the working day as two rows; a saved report whose bookings changed since says so; and a report of a period that is
 * still running asks first. No hours figure changes.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createContext, runInContext } from 'node:vm'
import { dayKeyInZone } from '../orgTime/zoneTime.ts'
import {
  overtimeForBooking,
  overtimeLineDetailText,
  overtimePartLines,
  overtimeRequestPartLines,
  overtimeReportCheck,
  overtimeReportEarlyWarning,
  overtimeReportOutOfDate,
  overtimeReportRows,
  overtimeReportSnapshot,
  OVERTIME_MIN_MINUTES,
  OVERTIME_REPORT_OUT_OF_DATE_NOTE,
  parseOvertimeReportDocument,
  payeOvertimeLines,
  payrollLineClockRanges,
  payrollMultipliedHours,
  payrollOvertimeParts,
  type OvertimeBookingInput,
} from './index.ts'
import {
  ALL_READ,
  OWNER_CASE_NOW,
  OWNER_CASE_THEN,
  overtimeReportTimesCases,
  REPORT_TIMES_BOOKINGS,
  REPORT_TIMES_RANGE,
  REPORT_TIMES_REQUESTS,
  REPORT_TIMES_ZONE,
  reportTimesBooking,
  reportTimesCheck,
  reportTimesLines,
  reportTimesOrganization,
  reportTimesResult,
  reportTimesReview,
  reportTimesSnapshot,
} from './overtimeReportTimes.samples.ts'

const ORG = reportTimesOrganization()
const options = { timeZone: REPORT_TIMES_ZONE, organization: ORG }
const round2 = (value: number) => Math.round(value * 100) / 100
const booking = (name: string) => REPORT_TIMES_BOOKINGS.find(([own]) => own === name)![1]
const parts = (name: string) => payrollOvertimeParts(reportTimesResult(booking(name))).map((part) => `${part.start}–${part.end} ${part.text}`)
const printed = (content: ReturnType<typeof overtimeReportRows>) => content.table.map((row) => `${row.time} | ${row.overtime}`)

test('the parts of a booking\'s overtime: before, after, both, weekends, the break, an own rate, past midnight', () => {
  assert.deepEqual(parts('before the working day'), ['06:15–07:00 0.75h × 1.5 = 1.13h'])
  assert.deepEqual(parts('after the working day'), ['16:00–20:00 4h × 1.5 = 6h'])
  assert.deepEqual(parts('before and after it'), ['06:15–07:00 0.75h × 1.5 = 1.13h', '16:00–20:00 4h × 1.5 = 6h'])
  // 0.25h and 0.75h at × 1.5 round to 0.38 and 1.13, together 1.51 against the booking's 1.5.
  assert.deepEqual(parts('0.25h and 0.75h: the last part takes the rest of the rounding'), ['06:45–07:00 0.25h × 1.5 = 0.38h', '16:00–16:45 0.75h × 1.5 = 1.12h'])
  assert.deepEqual(parts('a Saturday past its window'), ['06:00–07:00 1h × 1.5 = 1.5h', '13:00–15:00 2h × 1.5 = 3h'])
  assert.deepEqual(parts('a Sunday, every hour, with the unpaid break'), ['08:00–14:00 6h × 2 − 0.5h break = 11.5h'])
  assert.deepEqual(parts('a Sunday with the break removed'), ['08:00–14:00 6h × 2 = 12h'])
  assert.deepEqual(parts('its own rate'), ['06:00–07:00 1h × 2 = 2h', '16:00–18:00 2h × 2 = 4h'])
  assert.deepEqual(parts('past midnight'), ['18:00–02:00 8h × 1.5 = 12h'])
  // Midnight is where the booking ends, not a minute before it (a timesheet line keeps the words it was signed with).
  assert.deepEqual(parts('until midnight'), ['16:00–00:00 8h × 1.5 = 12h'])
  assert.deepEqual(payrollLineClockRanges(reportTimesResult(booking('until midnight'))).overtime, ['16:00–23:59'])
  assert.deepEqual(parts('until a minute before midnight'), ['16:00–23:59 7.98h × 1.5 = 11.98h'])
  assert.deepEqual(parts('a Sunday until midnight, with the unpaid break'), ['10:00–00:00 14h × 2 − 0.5h break = 27.5h'])
  assert.deepEqual(parts('inside the working day'), [])
  assert.deepEqual(parts('a full day'), [])
  assert.deepEqual(payrollOvertimeParts(null), [])
})

test('over 5,000 bookings the parts add up to the booking and carry the timesheet\'s overtime times', () => {
  let seed = 20261226
  const next = (below: number) => {
    seed = (seed * 48271) % 2147483647
    return Math.floor((seed / 2147483647) * below)
  }
  const clock = (quarter: number) => `${String(Math.floor(quarter / 4)).padStart(2, '0')}:${String((quarter % 4) * 15).padStart(2, '0')}`
  let two = 0
  const all: OvertimeBookingInput[] = []
  for (let i = 0; i < 5000; i++) {
    const one = reportTimesBooking(`R${i}`, `2026-11-${String(1 + next(28)).padStart(2, '0')}`, clock(next(96)), [clock(next(96)), clock(next(96)), clock(next(96)), '00:00', '23:59'][next(5)], {
      isBreakRemoved: next(3) === 0,
      otMultiplierOverride: [null, null, 1.25, 1.75, 2, 3][next(6)],
    })
    const result = reportTimesResult(one)
    const own = payrollOvertimeParts(result)
    const figures = overtimeForBooking({ booking: one, ...options })
    const why = `${one.dayKey} ${one.workStartTime}–${one.workEndTime}`
    const midnight = one.workEndTime === '00:00'
    assert.deepEqual(own.map((part) => `${part.start}–${part.end}`), payrollLineClockRanges(result).overtime.map((range) => (midnight ? range.replace('–23:59', '–00:00') : range)), why)
    assert.equal(round2(own.reduce((sum, part) => sum + part.overtimeHours, 0)), round2(payrollMultipliedHours(result)?.paidHours ?? 0), why)
    assert.equal(round2(own.reduce((sum, part) => sum + part.clockHours, 0)), round2(payrollMultipliedHours(result)?.clockHours ?? 0), why)
    assert.ok(own.every((part) => part.overtimeHours >= 0 && part.text.endsWith(` = ${part.overtimeHours}h`)), why)
    // The booking's own figures come from the pay rule alone, never from the parts.
    const anyHours = payrollMultipliedHours(result)
    const whole = anyHours && Math.round(anyHours.clockHours * 60) >= OVERTIME_MIN_MINUTES ? anyHours : null
    assert.deepEqual(figures && [figures.clockHours, figures.breakHours, figures.overtimeHours, figures.text, figures.parts], whole && [round2(whole.clockHours), round2(whole.breakHours), round2(whole.paidHours), whole.text, own], why)
    if (own.length > 1) two += 1
    all.push(one)
  }
  assert.ok(two > 500, `${two} bookings with two parts`)
  // The report: one saved line per booking, and the same totals whether its rows are split or not.
  const saved = reportTimesSnapshot(all)
  const [split, asBefore] = [overtimeReportRows(saved, options), overtimeReportRows(saved, { timeZone: REPORT_TIMES_ZONE })]
  assert.equal(saved.totals.lineCount, saved.lines.length)
  assert.equal(asBefore.table.length, saved.lines.length)
  assert.equal(split.totalValue, asBefore.totalValue)
  assert.ok(split.table.length > asBefore.table.length && !split.table.some((row) => row.time.startsWith('Booked')))
})

test('the report: overtime before and after the working day is two rows, every row with its day and job; totals as saved', () => {
  const saved = reportTimesSnapshot([OWNER_CASE_NOW])
  const content = overtimeReportRows(saved, options)
  assert.deepEqual(content.rows, [
    'Fri 6 Nov · J-1042 Riverside Flats · 06:15–07:00 · 0.75h × 1.5 = 1.13h',
    'Fri 6 Nov · J-1042 Riverside Flats · 16:00–20:00 · 4h × 1.5 = 6h',
  ])
  assert.deepEqual(content.table.map((row) => row.bookingId), ['B3', 'B3'])
  assert.equal(content.totalValue, '7.13h')
  assert.equal(saved.totals.lineCount, 1)
  assert.equal(content.outOfDate, false)
  // Without the working hours (not read yet, or an older app): one row, exactly as before 1.194.2.
  const before = overtimeReportRows(saved, { timeZone: REPORT_TIMES_ZONE })
  assert.deepEqual(before.rows, ['Fri 6 Nov · J-1042 Riverside Flats · 06:15–20:00 · 4.75h × 1.5 = 7.13h'])
  assert.deepEqual({ ...content, table: 0, rows: 0 }, { ...before, table: 0, rows: 0 })
})

test('a report without fingerprints splits by its saved times; one whose hours no longer come out stays "Booked"', () => {
  const saved = reportTimesSnapshot([OWNER_CASE_NOW])
  const old = { ...saved, lines: saved.lines.map((line) => ({ ...line, fingerprint: '' })) }
  assert.deepEqual(printed(overtimeReportRows(old, options)), ['06:15–07:00 | 0.75h × 1.5 = 1.13h', '16:00–20:00 | 4h × 1.5 = 6h'])
  const putRight = overtimeReportRows(saved, { ...options, organization: reportTimesOrganization('07:30') })
  assert.deepEqual(printed(putRight), ['Booked 06:15–20:00 | 4.75h × 1.5 = 7.13h'])
  assert.equal(putRight.totalValue, '7.13h')
  // The limit, said in §25: other working hours that give the very same figures cannot be told from the ones it was made with.
  const sameFigures = overtimeReportRows(saved, { ...options, organization: reportTimesOrganization('07:30', '16:30') })
  assert.deepEqual(printed(sameFigures), ['06:15–07:30 | 1.25h × 1.5 = 1.88h', '16:30–20:00 | 3.5h × 1.5 = 5.25h'])
  assert.equal(sameFigures.totalValue, '7.13h')
  // A line with no times keeps none.
  const noTimes = { ...saved, lines: saved.lines.map((line) => ({ ...line, fingerprint: '', start: '', end: '' })) }
  assert.deepEqual(printed(overtimeReportRows(noTimes, options)), [' | 4.75h × 1.5 = 7.13h'])
  // An unreadable fingerprint is not guessed at.
  const broken = { ...saved, lines: saved.lines.map((line) => ({ ...line, fingerprint: 'x' })) }
  assert.deepEqual(printed(overtimeReportRows(broken, options)), ['Booked 06:15–20:00 | 4.75h × 1.5 = 7.13h'])
})

test('a declined or removed line keeps no hours to check its times against: one row, "Booked", at 0h', () => {
  const report = (bookings: Array<typeof OWNER_CASE_NOW>, review: ReturnType<typeof reportTimesReview>) =>
    overtimeReportSnapshot({
      userId: 'sam', userName: 'Sam Smith', companyName: 'Acme Ltd', rangeStart: REPORT_TIMES_RANGE.start, rangeEnd: REPORT_TIMES_RANGE.end, generatedBy: 'sam',
      lines: payeOvertimeLines({ personIds: ['sam'], bookings, organization: ORG, timeZone: REPORT_TIMES_ZONE, range: REPORT_TIMES_RANGE, reviews: [review] as never, requests: [] }),
    })
  const declined = overtimeReportRows(report([OWNER_CASE_NOW], reportTimesReview(OWNER_CASE_NOW, 'declined', 'REQ1')), options)
  assert.deepEqual(printed(declined), ['Booked 06:15–20:00 | 0h'])
  assert.ok(declined.table.every((row) => row.declined && row.note === 'Declined'))
  assert.equal(declined.totalValue, '0h')
  const saved = report([], reportTimesReview(OWNER_CASE_NOW, 'deleted', 'REQ1'))
  const removed = overtimeReportRows(saved, options)
  assert.deepEqual(printed(removed), ['Booked 06:15–20:00 | Booking removed — not worked · 0h'])
  assert.deepEqual([removed.totalValue, saved.totals.lineCount], ['0h', 1])
})

test("the owner's case: saved at 07:00–20:00, changed to 06:15–20:00 since: the saved figures, and the note", () => {
  const saved = parseOvertimeReportDocument('REP1', { ...reportTimesSnapshot([OWNER_CASE_THEN]), generatedAt: Date.UTC(2026, 10, 6, 17) } as never)
  const check = overtimeReportCheck({ ...reportTimesCheck([OWNER_CASE_NOW]), report: saved } as never)
  assert.equal(check, 'outOfDate')
  const content = overtimeReportRows(saved, { ...options, outOfDate: check === 'outOfDate' })
  assert.deepEqual(printed(content), ['16:00–20:00 | 4h × 1.5 = 6h'])
  assert.equal(content.totalValue, '6h')
  assert.equal(content.outOfDate, true)
  assert.equal(content.outOfDateNote, OVERTIME_REPORT_OUT_OF_DATE_NOTE)
  // Before 1.194.2 the PDF had only the stored mark, which nobody writes: no note, and the booking's whole times.
  const before = overtimeReportRows(saved, { timeZone: REPORT_TIMES_ZONE })
  assert.deepEqual([before.outOfDate, ...printed(before)], [false, '07:00–20:00 | 4h × 1.5 = 6h'])
  // The replacement report has both parts.
  assert.deepEqual(printed(overtimeReportRows(reportTimesSnapshot([OWNER_CASE_NOW]), options)), ['06:15–07:00 | 0.75h × 1.5 = 1.13h', '16:00–20:00 | 4h × 1.5 = 6h'])
})

test('overtimeReportCheck: a list that is not here yet, or could not be read, is never "out of date" nor "up to date"', () => {
  assert.equal(overtimeReportCheck(reportTimesCheck([OWNER_CASE_THEN])), 'upToDate')
  assert.equal(overtimeReportCheck(reportTimesCheck([OWNER_CASE_NOW])), 'outOfDate')
  assert.equal(overtimeReportCheck(reportTimesCheck([])), 'outOfDate')
  // The trap: no lines at all reads as out of date.
  assert.equal(overtimeReportOutOfDate({ report: reportTimesSnapshot([OWNER_CASE_THEN]), lines: [] }), true)
  for (const list of Object.keys(ALL_READ)) {
    for (const bookings of [[], [OWNER_CASE_THEN], [OWNER_CASE_NOW]]) {
      assert.equal(overtimeReportCheck(reportTimesCheck(bookings, { [list]: 'reading' })), 'checking', list)
      assert.equal(overtimeReportCheck(reportTimesCheck(bookings, { [list]: 'failed' })), 'unread', list)
      assert.equal(overtimeReportCheck(reportTimesCheck(bookings, { [list]: undefined })), 'checking', list)
    }
  }
  assert.equal(overtimeReportCheck(reportTimesCheck([], { bookings: 'reading' }, { outOfDate: true })), 'outOfDate')
  assert.equal(overtimeReportCheck(reportTimesCheck([OWNER_CASE_THEN], {}, { rangeEnd: '2026' })), 'unread')
  // Only the report's own days count: overtime outside them changes nothing.
  assert.equal(overtimeReportCheck(reportTimesCheck([OWNER_CASE_THEN, reportTimesBooking('B99', '2026-11-26', '07:00', '20:00')])), 'upToDate')
  assert.equal(overtimeReportCheck(reportTimesCheck([OWNER_CASE_THEN, reportTimesBooking('B99', '2026-11-25', '07:00', '20:00')])), 'outOfDate')
})

test('the line on the Overtime page: the overtime times first, then the booking, what was asked and the working day', () => {
  const [line] = reportTimesLines([OWNER_CASE_NOW])
  assert.equal(overtimeLineDetailText(line, 'Custom hours'), 'Fri 6 Nov · overtime 06:15–07:00 + 16:00–20:00 · booked 06:15–20:00 · day 07:00–16:00')
  const asked = { action: 'edit' as const, proposedStart: '07:00', proposedEnd: '20:00' }
  assert.equal(overtimeLineDetailText({ ...line, requestLine: asked }, 'Custom hours'), 'Fri 6 Nov · overtime 06:15–07:00 + 16:00–20:00 · booked 06:15–20:00 (asked 07:00–20:00) · day 07:00–16:00')
  assert.equal(overtimeLineDetailText({ ...line, figures: null }, 'Custom hours'), 'Fri 6 Nov · 06:15–20:00')
  // An older app's figures have no parts: the words as they were.
  assert.equal(overtimeLineDetailText({ ...line, figures: { dayWindow: '07:00–16:00' } }, 'Custom hours'), 'Fri 6 Nov · 06:15–20:00 · day 07:00–16:00')
  const [sunday] = reportTimesLines([booking('a Sunday, every hour, with the unpaid break')])
  assert.equal(overtimeLineDetailText(sunday, 'Custom hours'), 'Sun 8 Nov · overtime 08:00–14:00 · booked 08:00–14:00')
})

test('overtime before and after the working day is two lines in the card, and in what the line manager is asked', () => {
  const lines = (name: string) => overtimePartLines(reportTimesLines([booking(name)])[0].figures)
  assert.deepEqual(lines('before and after it'), ['06:15–07:00 · 0.75h × 1.5 = 1.13h', '16:00–20:00 · 4h × 1.5 = 6h'])
  assert.deepEqual(lines('after the working day'), [])
  assert.deepEqual(overtimePartLines(null), [])
  const asked = Object.fromEntries(REPORT_TIMES_REQUESTS.map(([name, input]) => [name, overtimeRequestPartLines(input)]))
  assert.deepEqual(asked, {
    'confirmed as booked': ['06:15–07:00 · 0.75h × 1.5 = 1.13h', '16:00–20:00 · 4h × 1.5 = 6h'],
    'another finish and rate': ['06:15–07:00 · 0.75h × 2 = 1.5h', '16:00–18:00 · 2h × 2 = 4h'],
    'only the evening is left': [],
    'not worked': [],
    'the booking changed since': [],
    'the working hours changed since': [],
    'no booking': [],
  })
})

test('a report made before its period has ended asks first: up to and on the last day, never after it', () => {
  const words = {
    title: "This period hasn't ended yet",
    message: "It runs to Wed 25 Nov. Overtime worked or changed after now won't be in this report.",
    confirm: 'Generate anyway',
    cancel: 'Cancel',
  }
  assert.deepEqual(overtimeReportEarlyWarning({ rangeEnd: '2026-11-25', todayKey: '2026-11-24' }), words)
  assert.deepEqual(overtimeReportEarlyWarning({ rangeEnd: '2026-11-25', todayKey: '2026-11-25' }), words)
  assert.equal(overtimeReportEarlyWarning({ rangeEnd: '2026-11-25', todayKey: '2026-11-26' }), null)
  for (const unreadable of ['', null, undefined, '25/11/2026', '2026-11-31']) {
    assert.equal(overtimeReportEarlyWarning({ rangeEnd: unreadable, todayKey: '2026-11-24' }), null)
    assert.equal(overtimeReportEarlyWarning({ rangeEnd: '2026-11-25', todayKey: unreadable }), null)
  }
  // The company's own day: noon in London on the 25th is already the 26th in Auckland; 05:00 on the 26th is still the 25th in Los Angeles.
  const at = (instant: number, zone: string) => overtimeReportEarlyWarning({ rangeEnd: '2026-11-25', todayKey: dayKeyInZone(new Date(instant), zone) })
  assert.ok(at(Date.UTC(2026, 10, 25, 12), 'Europe/London'))
  assert.equal(at(Date.UTC(2026, 10, 25, 12), 'Pacific/Auckland'), null)
  assert.equal(at(Date.UTC(2026, 10, 26, 5), 'Europe/London'), null)
  assert.ok(at(Date.UTC(2026, 10, 26, 5), 'America/Los_Angeles'))
})

test('the packed script answers every sample the same', () => {
  const sandbox: { ProjectPlannerCanonical?: Record<string, (...args: unknown[]) => unknown> } = {}
  runInContext(readFileSync(new URL('./dist/canonical-business.js', import.meta.url), 'utf8'), createContext(sandbox))
  for (const entry of overtimeReportTimesCases()) {
    const result = sandbox.ProjectPlannerCanonical![entry.function](...(entry.args ?? [entry.input]))
    assert.deepEqual(JSON.parse(JSON.stringify(result ?? null)), entry.expected, `${entry.function}: ${entry.name}`)
  }
})
