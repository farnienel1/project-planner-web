/**
 * Cross-platform contract cases for 1.194.2 §25: the overtime's own times on a report (one row before the working day,
 * one after it), whether a saved report still matches the bookings, and the question before a report of a period that is
 * still running. `ruleCallCases` adds them; iOS and Android run each through the packed script.
 */
import {
  overtimeBookingFingerprint,
  overtimeLineDetailText,
  overtimePartLines,
  overtimeReportCheck,
  overtimeReportEarlyWarning,
  overtimeReportRows,
  overtimeReportSnapshot,
  overtimeRequestLineFields,
  overtimeRequestPartLines,
  payeOvertimeLines,
  payrollHoursResult,
  payrollOvertimeParts,
  type OvertimeBookingInput,
  type OvertimeReportReads,
  type OvertimeReportSnapshot,
  type OvertimeReviewDecision,
} from '.'
import { effectivePayrollTimePolicy } from './payrollPolicySchedule'

type Case = { function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }

export const REPORT_TIMES_ZONE = 'Europe/London'
export const REPORT_TIMES_RANGE = { start: '2026-10-26', end: '2026-11-25' }

/** Working day 07:00–16:00 at × 1.5, Saturday's window 07:00–13:00, every Sunday hour × 2 with an unpaid break. */
export const reportTimesOrganization = (standardDayStart = '07:00', standardDayEnd = '16:00') => ({
  countryCode: 'GB',
  payrollTimePolicy: {
    standardDayStart,
    standardDayEnd,
    unpaidBreakMinutes: 30,
    breakWindowStart: '12:00',
    breakWindowEnd: '12:30',
    weekdayOutsideStandardMultiplier: 1.5,
    saturday: { allHoursAtMultiplierMode: false, definedWindowStart: '07:00', definedWindowEnd: '13:00', countsAsStandardHours: 8, outsideWindowMultiplier: 1.5 },
    sunday: { allHoursAtMultiplierMode: true, allHoursMultiplier: 2, sameAsSaturday: false, breakPaid: false },
  },
})

export const reportTimesBooking = (id: string, dayKey: string, start: string, end: string, extra: Partial<OvertimeBookingInput> = {}): OvertimeBookingInput => ({
  id,
  collection: 'bookings',
  personId: 'sam',
  dayKey,
  timeSlot: 'CUSTOM_HOURS',
  workStartTime: start,
  workEndTime: end,
  status: 'Confirmed',
  jobId: 'job-1',
  jobNumber: 'J-1042',
  jobName: 'Riverside Flats',
  ...extra,
})

/** 6 November 2026 is a Friday, 7 a Saturday, 8 a Sunday. */
export const REPORT_TIMES_BOOKINGS: ReadonlyArray<readonly [name: string, booking: OvertimeBookingInput]> = [
  ['before the working day', reportTimesBooking('B1', '2026-11-06', '06:15', '16:00')],
  ['after the working day', reportTimesBooking('B2', '2026-11-06', '07:00', '20:00')],
  ['before and after it', reportTimesBooking('B3', '2026-11-06', '06:15', '20:00')],
  ['0.25h and 0.75h: the last part takes the rest of the rounding', reportTimesBooking('B4', '2026-11-06', '06:45', '16:45')],
  ['a Saturday past its window', reportTimesBooking('B5', '2026-11-07', '06:00', '15:00')],
  ['a Sunday, every hour, with the unpaid break', reportTimesBooking('B6', '2026-11-08', '08:00', '14:00')],
  ['a Sunday with the break removed', reportTimesBooking('B7', '2026-11-08', '08:00', '14:00', { isBreakRemoved: true })],
  ['its own rate', reportTimesBooking('B8', '2026-11-06', '06:00', '18:00', { otMultiplierOverride: 2 })],
  ['past midnight', reportTimesBooking('B9', '2026-11-06', '18:00', '02:00')],
  ['until midnight', reportTimesBooking('B12', '2026-11-06', '07:00', '00:00')],
  ['until a minute before midnight', reportTimesBooking('B13', '2026-11-06', '07:00', '23:59')],
  ['a Sunday until midnight, with the unpaid break', reportTimesBooking('B14', '2026-11-08', '10:00', '00:00')],
  ['inside the working day', reportTimesBooking('B10', '2026-11-06', '08:00', '15:00')],
  ['a full day', { ...reportTimesBooking('B11', '2026-11-06', '', ''), timeSlot: 'FULL DAY' }],
]

export const reportTimesResult = (booking: OvertimeBookingInput) =>
  payrollHoursResult({
    booking,
    dayKey: booking.dayKey,
    policy: effectivePayrollTimePolicy(reportTimesOrganization(), booking.dayKey, REPORT_TIMES_ZONE),
    timeZone: REPORT_TIMES_ZONE,
  })

/** Their own ✓ on the booking as it is; with `requestId` what the line manager returned. */
export const reportTimesReview = (booking: OvertimeBookingInput, decision: OvertimeReviewDecision = 'approved', requestId: string | null = null) => ({
  id: `sam_${booking.id}`,
  userId: 'sam',
  bookingId: booking.id,
  collection: booking.collection,
  dayKey: booking.dayKey,
  decision,
  fingerprint: overtimeBookingFingerprint(booking),
  requestId,
  reviewedBy: 'lee',
  reviewedAtMs: 1,
})

export const reportTimesLines = (bookings: ReadonlyArray<OvertimeBookingInput>, organization: unknown = reportTimesOrganization()) =>
  payeOvertimeLines({
    personIds: ['sam'],
    bookings,
    organization: organization as never,
    timeZone: REPORT_TIMES_ZONE,
    range: REPORT_TIMES_RANGE,
    reviews: bookings.map((booking) => reportTimesReview(booking)) as never,
    requests: [],
  })

export const reportTimesSnapshot = (bookings: ReadonlyArray<OvertimeBookingInput>): OvertimeReportSnapshot =>
  overtimeReportSnapshot({
    userId: 'sam',
    userName: 'Sam Smith',
    companyName: 'Acme Ltd',
    rangeStart: REPORT_TIMES_RANGE.start,
    rangeEnd: REPORT_TIMES_RANGE.end,
    lines: reportTimesLines(bookings),
    generatedBy: 'sam',
  })

export const ALL_READ: OvertimeReportReads = { workingHours: 'read', people: 'read', bookings: 'read', managerSiteBookings: 'read', requests: 'read', reviews: 'read' }

/** The owner's case: saved when the booking was 07:00–20:00, changed to 06:15–20:00 afterwards. */
export const OWNER_CASE_THEN = reportTimesBooking('B3', '2026-11-06', '07:00', '20:00')
export const OWNER_CASE_NOW = reportTimesBooking('B3', '2026-11-06', '06:15', '20:00')

export const reportTimesCheck = (bookings: ReadonlyArray<OvertimeBookingInput>, reads: Partial<OvertimeReportReads> = {}, report: Record<string, unknown> = {}) => ({
  report: { ...reportTimesSnapshot([OWNER_CASE_THEN]), ...report },
  reads: { ...ALL_READ, ...reads },
  personIds: ['sam'],
  bookings,
  reviews: bookings.map((booking) => reportTimesReview(booking)) as never,
  requests: [],
  organization: reportTimesOrganization(),
  timeZone: REPORT_TIMES_ZONE,
})

/** What a line manager is asked about the booking 06:15–20:00. */
const request = (proposal: Parameters<typeof overtimeRequestLineFields>[0]['proposal'], over: Record<string, unknown> = {}) => ({
  line: { ...overtimeRequestLineFields({ booking: OWNER_CASE_NOW, organization: reportTimesOrganization(), timeZone: REPORT_TIMES_ZONE, proposal })!, ...over },
  booking: OWNER_CASE_NOW,
  organization: reportTimesOrganization(),
  timeZone: REPORT_TIMES_ZONE,
})
export const REPORT_TIMES_REQUESTS = [
  ['confirmed as booked', request({ action: 'keep' })],
  ['another finish and rate', request({ action: 'edit', start: '06:15', end: '18:00', multiplier: 2 })],
  ['only the evening is left', request({ action: 'edit', start: '07:00', end: '20:00', multiplier: null })],
  ['not worked', request({ action: 'strike' })],
  ['the booking changed since', { ...request({ action: 'keep' }), booking: OWNER_CASE_THEN }],
  ['the working hours changed since', { ...request({ action: 'keep' }), organization: reportTimesOrganization('06:00') }],
  ['no booking', { ...request({ action: 'keep' }), booking: null }],
] as const

export function overtimeReportTimesCases(): Case[] {
  const out: Case[] = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const call = (fn: string, name: string, args: unknown[], rule: (...args: never[]) => unknown) => {
    const plain = json(args) as unknown[]
    out.push({ function: fn, name, ...(plain.length === 1 ? { input: plain[0] } : { input: null, args: plain }), expected: json(rule(...(plain as never[])) ?? null) })
  }

  for (const [name, booking] of REPORT_TIMES_BOOKINGS) call('payrollOvertimeParts', name, [reportTimesResult(booking)], payrollOvertimeParts)
  call('payrollOvertimeParts', 'no pay result', [null], payrollOvertimeParts)

  const all = REPORT_TIMES_BOOKINGS.map(([, booking]) => booking)
  const saved = reportTimesSnapshot(all)
  const both = reportTimesSnapshot([OWNER_CASE_NOW])
  const [line] = both.lines
  const options = { timeZone: REPORT_TIMES_ZONE, organization: reportTimesOrganization(), nowMs: Date.UTC(2026, 10, 26, 9) }
  for (const [name, snapshot, opts] of [
    ['every kind of booking, with the working hours', saved, options],
    ['the same without the working hours: the times as booked', saved, { timeZone: REPORT_TIMES_ZONE, nowMs: options.nowMs }],
    ['the working hours were put right since', both, { ...options, organization: reportTimesOrganization('07:30', '16:00') }],
    ['a line without a fingerprint', { ...both, lines: [{ ...line, fingerprint: '' }] }, options],
    ['a declined line', { ...both, lines: [{ ...line, clockHours: 0, overtimeHours: 0, state: 'returnedDeclined', declined: true, declinedByName: 'Lee Manager' }], totals: { overtimeHours: 0, clockHours: 0, lineCount: 1 } }, options],
    ['a removed booking', { ...both, lines: [{ ...line, clockHours: 0, multiplier: 1, overtimeHours: 0, state: 'deleted', text: 'Booking removed — not worked · 0h' }], totals: { overtimeHours: 0, clockHours: 0, lineCount: 1 } }, options],
    ['out of date', both, { ...options, outOfDate: true }],
    ['nothing in it', { ...both, lines: [], totals: { overtimeHours: 0, clockHours: 0, lineCount: 0 } }, options],
  ] as const) call('overtimeReportRows', name, [snapshot, opts], overtimeReportRows as never)

  for (const [name, input] of [
    ['the booking as it was', reportTimesCheck([OWNER_CASE_THEN])],
    ['the booking changed since', reportTimesCheck([OWNER_CASE_NOW])],
    ['the booking is gone', reportTimesCheck([])],
    ['the bookings are not here yet', reportTimesCheck([], { bookings: 'reading' })],
    ['the bookings could not be read', reportTimesCheck([], { bookings: 'failed' })],
    ['the lists with the ids of the person are not here yet', reportTimesCheck([], { people: 'reading' })],
    ['the lists with the ids of the person could not be read', reportTimesCheck([], { people: 'failed' })],
    ['one failed, one still being read', reportTimesCheck([], { requests: 'failed', reviews: 'reading' })],
    ['the working hours are not here yet', reportTimesCheck([OWNER_CASE_THEN], { workingHours: 'reading' })],
    ['a stored mark needs no reading', reportTimesCheck([], { bookings: 'failed' }, { outOfDate: true })],
    ['a report without its days', reportTimesCheck([OWNER_CASE_THEN], {}, { rangeStart: '' })],
  ] as const) call('overtimeReportCheck', name, [input], overtimeReportCheck as never)

  for (const [name, rangeEnd, todayKey] of [
    ['the day before the last day', '2026-11-25', '2026-11-24'],
    ['the last day', '2026-11-25', '2026-11-25'],
    ['the day after', '2026-11-25', '2026-11-26'],
    ['a year later', '2026-11-25', '2027-11-25'],
    ['no last day', '', '2026-11-24'],
    ['a last day on no calendar', '2026-11-31', '2026-11-24'],
    ['no today', '2026-11-25', null],
  ] as const) call('overtimeReportEarlyWarning', name, [{ rangeEnd, todayKey }], overtimeReportEarlyWarning)

  for (const [name, booking] of REPORT_TIMES_BOOKINGS.slice(0, 3)) {
    const [line] = reportTimesLines([booking])
    call('overtimeLineDetailText', `the overtime ${name}`, [line, 'Custom hours'], overtimeLineDetailText)
    call('overtimePartLines', name, [line.figures], overtimePartLines)
  }
  call('overtimePartLines', 'no figures', [null], overtimePartLines)
  for (const [name, input] of REPORT_TIMES_REQUESTS) call('overtimeRequestPartLines', name, [input], overtimeRequestPartLines as never)
  return out
}
