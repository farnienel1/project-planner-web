/**
 * Contract cases (1.201.0 §4.5, §7, §26): the payment runs of an earlier setting stop when it was changed, a weekly run
 * covers a whole week, and price work counts in the payrun its last day is in.
 */
import * as rules from '.'
import type { PaymentRunHistoryWindow } from './timesheetPeriod'

type Case = { function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }

export const HALF_MONTHS = { paymentRunMode: 'date_ranges' as const, ranges: [{ startDay: 1, endDay: 15 }, { startDay: 16, endDay: 31 }] }
export const WEEKS = { paymentRunMode: 'recurring_timeframe' as const, recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday' }
export const THIRDS = { paymentRunMode: 'date_ranges' as const, ranges: [{ startDay: 1, endDay: 10 }, { startDay: 11, endDay: 31 }] }
export const FIVE_DAYS = { ...WEEKS, recurringRunEndDay: 'friday' }
export const after = (previous: typeof HALF_MONTHS | typeof WEEKS | typeof THIRDS, next: typeof previous, recordedAtDayKey: string, existingHistory: PaymentRunHistoryWindow[] = []) =>
  rules.paymentRunHistoryAfterChange({ previous, next, existingHistory, recordedAtDayKey })

const range = { start: '2026-10-26', end: '2026-11-25' }
const priceWork = (id: string, title: string, startDate: string, endDate: string) => ({ kind: 'priceWork', id, title, amount: 300, currency: 'GBP', startDate, endDate, evidence: [] })
export const PRICE_WORK = [
  priceWork('P1', 'Tiling', '2026-11-24', '2026-11-27'),
  priceWork('P2', 'Painting', '2026-11-02', '2026-11-06'),
  priceWork('P3', 'Roof', '2026-10-20', '2026-10-28'),
]

/**
 * One stored timesheet of Jo Lee's for `days`: signed by them, and signed off with its signed copy unless `submitted`; a
 * `draft` was only opened. `overtime`: the booking days with £75 of overtime on its signed copy. `declined`: the booking
 * days, `{day}-ot`, `expense` or `work` the line manager declined on it. `entryId`: the id of its expense and price work,
 * where another sheet holds the same.
 */
export type JoSheet = { days: [string, string]; bookings: string[]; expense?: number; work?: number; entryId?: string; overtime?: string[]; declined?: string[]; submitted?: boolean; draft?: boolean; userId?: string }
/** The bookings a report of Jo's holds: £200 for each day. */
export const JO_BOOKINGS = ['2026-02-02', '2026-02-10', '2026-02-12', '2026-02-18']
export const JO_POLICY = { standardDayStart: '07:30', standardDayEnd: '16:00', unpaidBreakMinutes: 30, breakWindowStart: '12:00', breakWindowEnd: '12:30', standardPaidHours: 8, weekdayOvertimeMultiplier: 1.5 }

/** What `weeklyReportTimesheetInputs` is given for Jo's stored sheets after a change of the payment run setting. */
export function joReportInput(sheets: JoSheet[], invoicing: Record<string, unknown>, range: { startDayKey: string; endDayKey: string }) {
  // A signed copy keeps what was declined on it, at nothing.
  const line = (day: string, declined?: string[]) => ({
    id: `op-b${day}-normal`, bookingId: `b${day}`, bookingCollection: 'bookings', date: `${day}T00:00:00.000Z`, projectName: 'Station Rd', jobNumber: 'J-1', details: 'FULL DAY',
    days: 1, paidHours: 8, amount: 200, isPayeDay: false, isLeave: false, isOvertimeLine: false, otMultiplier: 1,
    ...(declined?.includes(day) ? { decision: 'declined', amount: 0, days: 0 } : {}),
  })
  const overtimeLine = (day: string, declined?: string[]) => ({
    ...line(day), id: `op-b${day}-ot`, days: 0, paidHours: 2, isOvertime: true, isOvertimeLine: true, otMultiplier: 1.5,
    ...(declined?.includes(`${day}-ot`) ? { decision: 'declined', amount: 0 } : { amount: 75 }),
  })
  return {
    users: ['jo', 'jo-2'].filter((id) => id === 'jo' || sheets.some((sheet) => sheet.userId === id)).map((id) => ({
      id, firstName: 'Jo', surname: 'Lee', email: 'jo@site.test', role: 'operative', operativeMode: true, passwordSet: id === 'jo', isActive: true,
      employmentType: 'self_employed', payBasis: 'day', dayRate: 200, timesheetSelfSigned: false,
    })),
    operatives: [],
    storedSheets: sheets.map(({ days: [weekStartKey, weekEndKey], bookings, expense, work, entryId = `${weekStartKey}-${weekEndKey}`, overtime, declined, submitted, draft, userId = 'jo' }) => {
      const date = `${weekEndKey}T00:00:00.000Z`
      const entry = (id: string, title: string, kind: string, amount: number) => ({ id: `${id}-${entryId}`, title, details: '', jobNumber: 'J-1', amount, ...(declined?.includes(kind) ? { declined: true } : {}) })
      const stored = <T extends object>(field: string, rows: Array<T & { declined?: boolean }>) => rows.map(({ declined: no, ...row }) => ({ ...row, ...(no ? { [field]: 'declined' } : {}) }))
      const copied = (rows: Array<{ declined?: boolean; amount: number }>) => stored('decision', rows).map((row, at) => (rows[at].declined ? { ...row, amount: 0 } : row))
      const expenses = expense ? [{ ...entry('e', 'Parking', 'expense', expense), date }] : []
      const priceWork = work ? [entry('w', 'Tiling', 'work', work)] : []
      return {
        id: `timesheet_${userId}_${Date.parse(weekStartKey) / 1000}`,
        data: {
          userId, weekStart: `${weekStartKey}T00:00:00.000Z`, weekEnd: `${weekEndKey}T00:00:00.000Z`, weekStartKey, weekEndKey,
          ...(draft ? {} : { operativeSignedAt: '2026-02-20T18:00:00.000Z', operativeSignedByName: 'Jo Lee', operativeSignatureImageBase64: 'c2ln' }),
          expenseEntries: stored('managerDecision', expenses),
          ...(declined ? { extraEntryReviews: Object.fromEntries([...expenses, ...priceWork].filter((row) => row.declined).map((row) => [row.id, { decision: 'declined', revisedAmount: null, reviewedAmount: row.amount, reviewedByUserId: 'mgr', reviewedAtMs: Date.UTC(2026, 1, 21, 8) }])) } : {}),
          ...(work ? { priceWorkEntries: stored('managerDecision', priceWork.map((row) => ({ ...row, startDate: date, endDate: date }))) } : {}),
          ...(submitted || draft ? {} : {
            managerSignedAt: '2026-02-21T09:00:00.000Z', managerSignedByName: 'Pat Hall', managerSignedByUserId: 'mgr', managerSignatureImageBase64: 'bWdy',
            weeklyReportOverride: { approvedAt: '2026-02-21T09:00:00.000Z', approvedByName: 'Pat Hall', approvedByUserId: 'mgr', lines: bookings.flatMap((day) => (overtime?.includes(day) ? [line(day, declined), overtimeLine(day, declined)] : [line(day, declined)])), priceWork: copied(priceWork.map((row) => ({ ...row, date }))), expenses: copied(expenses) },
          }),
        },
      }
    }),
    bookings: JO_BOOKINGS.map((day) => ({
      id: `b${day}`, operativeId: 'jo', projectId: 'job-1', date: `${day}T00:00:00.000Z`, timeSlot: 'FULL DAY', status: 'Confirmed',
      createdAt: '2026-01-20T09:00:00.000Z', updatedAt: '2026-01-20T09:00:00.000Z',
    })),
    managerSiteBookings: [],
    jobs: [{ id: 'job-1', jobNumber: 'J-1', siteName: 'Station Rd' }],
    payRateHistory: [],
    policyState: { current: JO_POLICY, prior: null, effectiveFrom: null, scheduled: null },
    invoicing,
    range,
    timeZone: 'Europe/London',
    bookingsCoverFromDayKey: '',
    nowMs: Date.UTC(2026, 1, 25, 12),
  }
}
/** Sheets of 1–10 and 11–15 February, from before and after 1–10 was made 1–15. */
export const JO_FIRST: JoSheet = { days: ['2026-02-01', '2026-02-10'], bookings: ['2026-02-02', '2026-02-10'], expense: 10 }
export const JO_REST: JoSheet = { days: ['2026-02-11', '2026-02-15'], bookings: ['2026-02-12'], expense: 25 }
export const stored = (setting: Record<string, unknown>, history: PaymentRunHistoryWindow[]) => ({ ...setting, paymentRunDateRanges: setting.ranges, paymentRunHistory: history })

export function paymentRunTimesCases(): Case[] {
  const out: Case[] = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value ?? null))
  const call = (fn: keyof typeof rules, name: string, ...args: unknown[]) => {
    const plain = json(args) as unknown[]
    out.push({ function: fn, name, input: plain[0], ...(plain.length > 1 ? { args: plain } : {}), expected: json((rules[fn] as (...given: unknown[]) => unknown)(...plain)) })
  }
  const weekly = after(HALF_MONTHS, WEEKS, '2026-02-10')
  const runs = (name: string, input: Record<string, unknown>) => call('selectableTimesheetPaymentRunPeriods', name, { timeZone: 'Europe/London', ...input })
  runs('half months changed to weeks on 10 February, seen in June', { current: WEEKS, historicalWindows: weekly, referenceDayKey: '2026-06-16', lookbackCount: 24 })
  runs('a sheet stored for an old run stays', {
    current: WEEKS, historicalWindows: weekly, referenceDayKey: '2026-06-16', lookbackCount: 4, observedPeriods: [{ startDayKey: '2026-03-01', endDayKey: '2026-03-15' }],
  })
  runs('changed twice', { current: THIRDS, historicalWindows: after(WEEKS, THIRDS, '2026-04-22', weekly), referenceDayKey: '2026-05-05', lookbackCount: 12 })
  runs('there and back on one day', {
    current: HALF_MONTHS, historicalWindows: after(WEEKS, HALF_MONTHS, '2026-12-27', after(HALF_MONTHS, WEEKS, '2026-12-27')), referenceDayKey: '2026-12-28', lookbackCount: 4,
  })
  runs('an old change stored without its day', { current: WEEKS, historicalWindows: weekly.map((row) => ({ ...row, recordedAtDayKey: null })), referenceDayKey: '2026-06-16', lookbackCount: 4 })
  runs('a stored weekly run of five days', { current: { ...WEEKS, recurringRunEndDay: 'friday' }, historicalWindows: [], referenceDayKey: '2026-06-16', lookbackCount: 4 })
  const tried = after(WEEKS, HALF_MONTHS, '2026-02-12', weekly)
  const run = (startDayKey: string, endDayKey: string) => ({ startDayKey, endDayKey })
  runs('weeks tried for two days in February', { current: HALF_MONTHS, historicalWindows: tried, referenceDayKey: '2026-03-20', lookbackCount: 12 })
  runs('weeks tried for two days, one of them stored', { current: HALF_MONTHS, historicalWindows: tried, referenceDayKey: '2026-03-20', lookbackCount: 12, observedPeriods: [run('2026-02-02', '2026-02-08')] })
  const wholeWeek = after(FIVE_DAYS, WEEKS, '2026-02-11')
  runs('five days made seven', { current: WEEKS, historicalWindows: wholeWeek, referenceDayKey: '2026-03-04', lookbackCount: 8 })
  runs('five days made seven, a sheet stored for the five days', { current: WEEKS, historicalWindows: wholeWeek, referenceDayKey: '2026-03-04', lookbackCount: 8, observedPeriods: [run('2026-02-02', '2026-02-06')] })
  const longer = after(THIRDS, HALF_MONTHS, '2026-02-12')
  runs('1 to 10 made 1 to 15', { current: HALF_MONTHS, historicalWindows: longer, referenceDayKey: '2026-02-20', lookbackCount: 4 })
  runs('1 to 10 made 1 to 15, a sheet stored for 1 to 10', { current: HALF_MONTHS, historicalWindows: longer, referenceDayKey: '2026-02-20', lookbackCount: 4, observedPeriods: [run('2026-02-01', '2026-02-10')], timeZone: 'Australia/Sydney' })
  runs('a sheet stored without its last day', { current: HALF_MONTHS, historicalWindows: [], referenceDayKey: '2026-02-20', lookbackCount: 2, observedPeriods: [run('2026-02-01', '2026-02-01')], timeZone: 'America/New_York' })
  // 1.204.0: a day stands on one run only.
  const toHalves = after(WEEKS, HALF_MONTHS, '2026-02-10')
  runs('weeks made half months on 10 February', { current: HALF_MONTHS, historicalWindows: toHalves, referenceDayKey: '2026-02-20', lookbackCount: 5 })
  runs('a sheet begun for the half month that was going on', { current: WEEKS, historicalWindows: weekly, referenceDayKey: '2026-02-18', lookbackCount: 6, observedPeriods: [run('2026-02-01', '2026-02-15')], timeZone: 'America/Toronto' })
  runs('a week signed before 1.204.0 beside the half month before it', { current: WEEKS, historicalWindows: weekly, referenceDayKey: '2026-02-18', lookbackCount: 6, observedPeriods: [run('2026-01-26', '2026-02-01')] })
  const holding = (name: string, dayKey: string, setting: Record<string, unknown>, history: PaymentRunHistoryWindow[], storedRuns?: Array<ReturnType<typeof run>>) =>
    call('paymentRunHoldingDay', name, { dayKey, invoicing: stored(setting, history), timeZone: 'Europe/London', ...(storedRuns ? { storedRuns } : {}) })
  holding('on the day weeks were made half months', '2026-02-10', HALF_MONTHS, toHalves)
  holding('the next whole half month', '2026-02-16', HALF_MONTHS, toHalves)
  holding('a day of the setting before', '2026-01-28', WEEKS, weekly)
  holding('the one day left between', '2026-02-01', WEEKS, weekly)
  holding('a past day that ends a week and is in a half month too', '2026-02-22', HALF_MONTHS, after(WEEKS, HALF_MONTHS, '2026-03-15'))
  holding('somebody who had begun the half month', '2026-02-10', WEEKS, weekly, [run('2026-02-01', '2026-02-15')])
  holding('never changed', '2026-02-10', WEEKS, [])
  holding('a day between two date ranges', '2026-02-10', { paymentRunMode: 'date_ranges', ranges: [{ startDay: 1, endDay: 7 }, { startDay: 15, endDay: 22 }] }, [])
  call('payrunSnapshotPeriods', 'the payment run after weeks were made half months', { organization: { invoicing: { ...stored(HALF_MONTHS, toHalves), paymentDateMode: 'specific_dates', paymentDates: ['20', '5'] } }, todayKey: '2026-02-12', timeZone: 'Europe/London' })
  call('paymentRunHistoryAfterChange', 'a setting used twice is kept twice', { previous: HALF_MONTHS, next: THIRDS, existingHistory: after(WEEKS, HALF_MONTHS, '2026-03-20', weekly), recordedAtDayKey: '2026-05-04' })
  // 1.201.0 §7: the Weekly report, the Payrun Snapshot and the sign-off reminder after a change.
  const february = { startDayKey: '2026-02-01', endDayKey: '2026-02-15' }
  const halves = stored(HALF_MONTHS, longer)
  const two = [JO_FIRST, JO_REST]
  const shared: JoSheet[] = [{ days: ['2026-02-01', '2026-02-15'], bookings: ['2026-02-02', '2026-02-10', '2026-02-12'], expense: 10 }, { days: ['2026-02-09', '2026-02-15'], bookings: ['2026-02-10', '2026-02-12'], expense: 25 }]
  call('payRunsOverlapping', 'the runs of the setting before the change and after it', { range: { startDayKey: '2026-01-10', endDayKey: '2026-02-20' }, invoicing: stored(WEEKS, weekly), timeZone: 'America/New_York' })
  call('payRunsOverlapping', 'one person with sheets stored for 1 to 10 and 11 to 15', { range: february, invoicing: halves, timeZone: 'Europe/London', storedRuns: two.map(({ days }) => run(...days)) })
  call('payRunsOverlapping', 'date ranges with days between them', { range: { startDayKey: '2026-01-10', endDayKey: '2026-02-20' }, invoicing: { paymentRunMode: 'date_ranges', paymentRunDateRanges: [{ startDay: 1, endDay: 7 }, { startDay: 15, endDay: 22 }] }, timeZone: 'Europe/London' })
  call('weeklyReportTimesheetInputs', 'sheets stored for 1 to 10 and 11 to 15 beside a run of 1 to 15', joReportInput(two, halves, february))
  const sharedInput = joReportInput(shared, stored(WEEKS, weekly), february)
  call('weeklyReportTimesheetInputs', 'two sheets that hold the same days', sharedInput)
  const feed = rules.weeklyReportTimesheetInputs(sharedInput as never)
  call('weeklyReportPayRows', 'two sheets that hold the same days count once', {
    people: [{ id: 'jo', name: 'Jo Lee', ids: ['jo'], user: sharedInput.users[0], hasLineManager: true }], bookings: [], timesheetWeeks: feed.weeks, sheets: feed.sheets,
    organization: JO_POLICY, payRateHistory: [], range: { start: february.startDayKey, end: february.endDayKey }, timeZone: 'Europe/London', currency: 'GBP', showAllPay: true,
  })
  const declined = [{ ...shared[0], declined: ['2026-02-10', '2026-02-12', 'expense'], entryId: 'same' }, { ...shared[1], work: 40, entryId: 'same' }]
  call('weeklyReportTimesheetInputs', 'what one sheet declined counts on the one that approved it', joReportInput(declined, stored(WEEKS, weekly), february))
  const [draft, weeks] = [{ ...shared[0], expense: 0, draft: true }, [run('2026-01-26', '2026-02-01'), run('2026-02-02', '2026-02-08'), run('2026-02-09', '2026-02-15')]]
  const drafted = (days: typeof weeks) => joReportInput([draft, ...days.map((week): JoSheet => ({ days: [week.startDayKey, week.endDayKey], bookings: [] }))], stored(WEEKS, weekly), february)
  for (const [name, days] of [['an empty sheet is not waited for where signed sheets hold its days', weeks], ['an empty sheet with a day on no signed sheet is waited for', weeks.slice(1)]] as const) {
    const input = drafted(days)
    call('payrunSnapshotRows', name, {
      roster: input.users, organization: { invoicing: stored(WEEKS, weekly) }, period: { start: february.startDayKey, end: february.endDayKey }, timeZone: 'Europe/London',
      sheets: input.storedSheets.map((sheet) => rules.parsePayrunSnapshotSheet(sheet.id, sheet.data, 'Europe/London')),
    })
  }
  call('weeklyReportTimesheetInputs', 'an empty sheet is not waited for where signed sheets hold its days', drafted(weeks))
  const joSheets = joReportInput(two, halves, february)
  call('payrunSnapshotRows', 'no run is waited for that a stored sheet took the place of', {
    roster: joSheets.users, organization: { invoicing: halves }, period: { start: february.startDayKey, end: february.endDayKey }, timeZone: 'Europe/London',
    sheets: joSheets.storedSheets.map((sheet) => rules.parsePayrunSnapshotSheet(sheet.id, sheet.data, 'Europe/London')),
  })
  const waiting = joReportInput(two.map((sheet) => ({ ...sheet, submitted: true })), halves, february)
  call('timesheetSignOffReminderRecipients', 'the sheets that end in the run', {
    payRun: february, timeZone: 'Europe/London', sheets: waiting.storedSheets.map((sheet) => ({ documentId: sheet.id, data: sheet.data })),
    roster: [
      ['jo', { firstName: 'Jo', surname: 'Lee', email: 'jo@site.test', role: 'operative', operativeMode: true, assignedManagerUserIds: ['pat'] }],
      ['pat', { firstName: 'Pat', surname: 'Hall', email: 'pat@site.test', manager: true }],
    ].map(([id, data]) => rules.timesheetSignOffReminderRosterMember(id as string, { ...(data as object), organizationId: 'org', passwordSet: true }, { organizationId: 'org', creatorUserId: 'ann' })),
  })
  call('recurringRunIsWholeWeek', 'Monday to Sunday', 'monday', 'sunday')
  call('recurringRunIsWholeWeek', 'Thursday to Wednesday', 'thursday', 'wednesday')
  call('recurringRunIsWholeWeek', 'Monday to Friday', 'monday', 'friday')
  call('recurringRunIsWholeWeek', 'a day name that is not known', 'mon', 'sunday')
  call('payeClaimsInRange', 'price work counts in the payrun of its last day', PRICE_WORK, range)
  call('payeClaimsInRange', 'the next payrun', PRICE_WORK, { start: '2026-11-26', end: '2026-12-25' })
  call('payeClaimsLaterText', 'one item ends later', PRICE_WORK, range)
  call('payeClaimsLaterText', 'two items end later', [...PRICE_WORK, priceWork('P4', 'Doors', '2026-11-20', '2026-12-04')], range)
  call('payeClaimsLaterText', 'none', PRICE_WORK, { start: '2026-11-26', end: '2026-12-25' })
  return out
}
