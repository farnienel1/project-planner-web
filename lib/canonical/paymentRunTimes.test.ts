import assert from 'node:assert/strict'
import test from 'node:test'
import * as rules from '.'
import { eachDayKey } from './dayKeys'
import { after, FIVE_DAYS, HALF_MONTHS, paymentRunTimesCases, THIRDS, WEEKS } from './paymentRunTimes.samples'

const list = (current: typeof HALF_MONTHS | typeof WEEKS | typeof THIRDS, historicalWindows: ReturnType<typeof after>, referenceDayKey: string, lookbackCount = 120, stored: string[] = []) =>
  rules.selectableTimesheetPaymentRunPeriods({
    current,
    historicalWindows,
    observedPeriods: stored.map((key) => ({ startDayKey: key.split('|')[0], endDayKey: key.split('|')[1] })),
    referenceDayKey,
    lookbackCount,
    timeZone: 'Europe/London',
  })
const keys = (rows: ReturnType<typeof list>) => rows.map((row) => `${row.startDayKey}|${row.endDayKey}`)

test('1.201.0: the runs of an earlier setting stop when it was changed', () => {
  const rows = keys(list(WEEKS, after(HALF_MONTHS, WEEKS, '2026-02-10'), '2026-06-16'))
  assert.ok(rows.includes('2026-01-16|2026-01-31'), 'the last half month that had ended')
  assert.ok(!rows.includes('2026-02-01|2026-02-15'), 'the half month that was running is weeks now')
  assert.ok(!rows.includes('2026-05-16|2026-05-31'), 'no half months after the change')
  assert.ok(rows.includes('2026-02-01|2026-02-01'), 'the first week, from the first day no ended run held')
  assert.ok(!rows.includes('2026-01-19|2026-01-25'), 'no weeks before it')
})

test('1.201.0: no day is on no run, whatever was changed and when', () => {
  const settings = [HALF_MONTHS, WEEKS, THIRDS]
  const at = (days: number) => new Date(Date.UTC(2026, 0, 5) + days * 864e5).toISOString().slice(0, 10)
  let seed = 7
  const next = (below: number) => (seed = (seed * 48271) % 2147483647) % below
  for (let round = 0; round < 120; round += 1) {
    let day = 0
    let current = settings[next(3)]
    let history: ReturnType<typeof after> = []
    for (let change = next(5); change > 0; change -= 1) {
      day += next(40)
      const to = settings[next(3)]
      history = after(current, to, at(day), history)
      current = to
    }
    const today = at(day + next(60))
    const held = new Set(list(current, history, today).flatMap((run) => eachDayKey(run.startDayKey, run.endDayKey, 'Europe/London')))
    for (const key of eachDayKey('2026-01-01', today, 'Europe/London')) assert.ok(held.has(key), `${key} ${JSON.stringify(history)}`)
  }
})

test('1.201.0: a setting that was only tried leaves no run whose days stand on others', () => {
  const tried = after(WEEKS, HALF_MONTHS, '2026-02-12', after(HALF_MONTHS, WEEKS, '2026-02-10'))
  const halfMonths = ['2026-02-16|2026-02-28', '2026-02-01|2026-02-15', '2026-01-16|2026-01-31', '2026-01-01|2026-01-15']
  assert.deepEqual(keys(list(HALF_MONTHS, tried, '2026-02-20', 2)), halfMonths, 'the weeks of 26 January and 2 February are gone')
  const stored = keys(list(HALF_MONTHS, tried, '2026-02-20', 2, ['2026-02-02|2026-02-08']))
  assert.deepEqual(stored, [halfMonths[0], '2026-02-09|2026-02-15', '2026-02-02|2026-02-08', '2026-02-01|2026-02-01', ...halfMonths.slice(2)], 'one with a stored sheet stays, with the days around it on runs of their own')
  const kept = keys(list(WEEKS, after(HALF_MONTHS, WEEKS, '2026-02-10'), '2026-02-20', 3))
  assert.ok(kept.includes('2026-02-01|2026-02-01') && kept.includes('2026-02-02|2026-02-08'), 'days that stand on no other run keep theirs')
})

test('of two runs with one first day the one that ended first keeps its days, and no day is lost', () => {
  const february = (rows: ReturnType<typeof list>) => keys(rows).filter((key) => key >= '2026-02' && key < '2026-02-16')
  const wholeWeek = after(FIVE_DAYS, WEEKS, '2026-02-11')
  assert.deepEqual(february(list(WEEKS, wholeWeek, '2026-02-13', 8)), ['2026-02-09|2026-02-15', '2026-02-07|2026-02-08', '2026-02-02|2026-02-06'], 'five days, and the weekend as a run of its own')
  assert.deepEqual(
    february(list(WEEKS, wholeWeek, '2026-02-13', 8, ['2026-02-02|2026-02-06'])),
    ['2026-02-09|2026-02-15', '2026-02-07|2026-02-08', '2026-02-02|2026-02-06'],
    'the same with a stored sheet'
  )
  const longer = after(THIRDS, HALF_MONTHS, '2026-02-12')
  assert.deepEqual(february(list(HALF_MONTHS, longer, '2026-02-13')), ['2026-02-11|2026-02-15', '2026-02-01|2026-02-10'])
  assert.deepEqual(february(list(HALF_MONTHS, longer, '2026-02-13', 120, ['2026-02-01|2026-02-10'])), ['2026-02-11|2026-02-15', '2026-02-01|2026-02-10'])
  assert.deepEqual(february(list(HALF_MONTHS, longer, '2026-02-13', 120, ['2026-02-01|2026-02-01'])), ['2026-02-11|2026-02-15', '2026-02-01|2026-02-10', '2026-02-01|2026-02-01'], 'a sheet without its last day splits nothing')
  assert.deepEqual(
    february(list(HALF_MONTHS, longer, '2026-02-13', 120, ['2026-02-01|2026-02-10', '2026-02-01|2026-02-15'])),
    ['2026-02-01|2026-02-15', '2026-02-01|2026-02-10'],
    'stored runs of two people both stay'
  )
})

test('1.201.0: a weekly run of fewer than seven days is refused, and one stored before keeps its earlier runs', () => {
  const base = rules.parseInvoicing({ paymentRunMode: 'recurring_timeframe', paymentDateMode: 'recurring_date', recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday', recurringPaymentDay: 'friday' })
  assert.equal(rules.validateInvoicingSettings(base), null)
  assert.equal(rules.validateInvoicingSettings({ ...base, recurringRunEndDay: 'friday' }), rules.RECURRING_RUN_WHOLE_WEEK_MESSAGE)
  const short = rules.timesheetPaymentRunPeriodsFromWindow({ ...WEEKS, recurringRunEndDay: 'friday', referenceDayKey: '2026-06-16', lookbackCount: 2 })
  assert.deepEqual(short.map((run) => run.startDayKey), ['2026-06-15', '2026-06-08', '2026-06-01'])
})

const HISTORY = after(HALF_MONTHS, WEEKS, '2026-02-10')
const runOf = (dayKey: string, setting: typeof HALF_MONTHS | typeof WEEKS, history: ReturnType<typeof after>, stored: string[] = []) => {
  const run = rules.paymentRunHoldingDay({
    dayKey,
    invoicing: { ...setting, paymentRunDateRanges: (setting as typeof HALF_MONTHS).ranges, paymentRunHistory: history } as never,
    timeZone: 'Europe/London',
    storedRuns: stored.map((key) => ({ startDayKey: key.split('|')[0], endDayKey: key.split('|')[1] })),
  })
  return `${run.startDayKey}|${run.endDayKey}`
}

test('1.204.0: after a change the new runs begin on the first day no ended run holds', () => {
  assert.deepEqual(keys(list(WEEKS, HISTORY, '2026-02-10', 5)).slice(0, 4), ['2026-02-09|2026-02-15', '2026-02-02|2026-02-08', '2026-02-01|2026-02-01', '2026-01-16|2026-01-31'])
  const toHalves = after(WEEKS, HALF_MONTHS, '2026-02-10')
  assert.deepEqual(keys(list(HALF_MONTHS, toHalves, '2026-02-20', 5)).slice(0, 4), ['2026-02-16|2026-02-28', '2026-02-09|2026-02-15', '2026-02-02|2026-02-08', '2026-01-26|2026-02-01'])
  assert.equal(runOf('2026-02-10', HALF_MONTHS, toHalves), '2026-02-09|2026-02-15', 'the current run on the day of the change')
  assert.equal(runOf('2026-02-16', HALF_MONTHS, toHalves), '2026-02-16|2026-02-28', 'whole again from the next run on')
  assert.equal(runOf('2026-01-28', WEEKS, HISTORY), '2026-01-16|2026-01-31')
})

test('1.204.0: a day in the past is on the run it is on today, whatever range is asked for', () => {
  // Weeks made half months on 15 March: 22 February ends a week, and is in a half month too.
  const history = after(WEEKS, HALF_MONTHS, '2026-03-15')
  assert.ok(keys(list(HALF_MONTHS, history, '2026-03-15', 8)).includes('2026-02-16|2026-02-22'))
  assert.equal(runOf('2026-02-22', HALF_MONTHS, history), '2026-02-16|2026-02-22')
  assert.equal(runOf('2026-02-24', HALF_MONTHS, history), '2026-02-23|2026-03-01')
  const range = { startDayKey: '2026-02-16', endDayKey: '2026-02-22' }
  assert.deepEqual(rules.payRunsOverlapping({ range, invoicing: { ...HALF_MONTHS, paymentRunDateRanges: HALF_MONTHS.ranges, paymentRunHistory: history } as never, timeZone: 'Europe/London' }), [range])
})

test('1.204.0: a sheet that was begun keeps its days, and the new runs go round it', () => {
  const begun = keys(list(WEEKS, HISTORY, '2026-02-18', 6, ['2026-02-01|2026-02-15'])).filter((key) => key > '2026-01-16' && key < '2026-02-23')
  assert.deepEqual(begun, ['2026-02-16|2026-02-22', '2026-02-01|2026-02-15', '2026-01-16|2026-01-31'])
  assert.equal(runOf('2026-02-10', WEEKS, HISTORY, ['2026-02-01|2026-02-15']), '2026-02-01|2026-02-15')
  assert.equal(runOf('2026-02-10', WEEKS, HISTORY), '2026-02-09|2026-02-15', 'somebody without a sheet')
  const lastDays = keys(list(WEEKS, after(HALF_MONTHS, WEEKS, '2026-12-29'), '2026-12-30', 6, ['2026-12-16|2026-12-31'])).slice(0, 2)
  assert.deepEqual(lastDays, ['2026-12-16|2026-12-31', '2026-12-01|2026-12-15'], '1 to 3 January are not listed before they come')
  const week = keys(list(WEEKS, HISTORY, '2026-02-18', 6, ['2026-01-26|2026-02-01'])).filter((key) => key > '2026-01-16' && key < '2026-02-02')
  assert.deepEqual(week, ['2026-01-26|2026-02-01', '2026-01-16|2026-01-25'], 'a week signed before this version')
})

test('1.204.0: a setting stored without its day gives way to the others', () => {
  const undated = HISTORY.map((row) => ({ ...row, recordedAtDayKey: null }))
  const rows = list(WEEKS, undated as never, '2026-06-16', 4)
  assert.deepEqual(keys(rows).slice(0, 5), ['2026-06-15|2026-06-21', '2026-06-08|2026-06-14', '2026-06-01|2026-06-07', '2026-05-25|2026-05-31', '2026-05-18|2026-05-24'])
  assert.equal(new Set(rows.flatMap((run) => eachDayKey(run.startDayKey, run.endDayKey, 'Europe/London'))).size, rows.reduce((sum, run) => sum + eachDayKey(run.startDayKey, run.endDayKey, 'Europe/London').length, 0))
})

test('1.204.0: whatever is changed and whatever was begun or signed, a day is on one timesheet', () => {
  const settings = [HALF_MONTHS, WEEKS, THIRDS]
  const at = (days: number) => new Date(Date.UTC(2026, 0, 5) + days * 864e5).toISOString().slice(0, 10)
  const daysOf = (run: string) => eachDayKey(run.split('|')[0], run.split('|')[1], 'Europe/London')
  let seed = 11
  const next = (below: number) => (seed = (seed * 48271) % 2147483647) % below
  let changesWithSheets = 0
  for (let round = 0; round < 150; round += 1) {
    let day = 30
    let current = settings[next(3)]
    let history: ReturnType<typeof after> = []
    const sheets: string[] = []
    for (let step = 0; step < 14; step += 1) {
      day += next(12)
      if (next(4) === 0) {
        const to = settings[next(3)]
        if (sheets.length > 0 && to !== current) changesWithSheets += 1
        history = after(current, to, at(day), history)
        current = to
      }
      const offered = keys(list(current, history, at(day), 12, sheets))
      const free = offered.flatMap(daysOf)
      assert.equal(new Set(free).size, free.length, `a day on two runs: ${JSON.stringify({ sheets, history, day: at(day) })}`)
      for (const key of eachDayKey(at(day - 25), at(day), 'Europe/London')) assert.ok(free.includes(key), `${key} on no run`)
      assert.ok(offered.includes(runOf(at(day), current as never, history, sheets)), 'the current run is one of them')
      for (const back of [3, 11, 19, 27]) assert.ok(offered.includes(runOf(at(day - back), current as never, history, sheets)), 'a report on earlier days has the runs of the list')
      assert.ok(offered.every((run) => run.split('|')[0] <= at(day)), `a run that has not begun: ${offered[0]} on ${at(day)}`)
      // They begin or sign one of the runs they are offered, the current one too.
      const pick = offered[next(Math.min(4, offered.length))]
      if (next(3) > 0 && !sheets.includes(pick)) sheets.push(pick)
    }
  }
  assert.ok(changesWithSheets > 100, String(changesWithSheets))
})

test('1.201.0: every sample answers what the contract holds', () => {
  const cases = paymentRunTimesCases()
  assert.ok(cases.length > 14)
  assert.ok(cases.every((row) => row.expected !== undefined))
})
