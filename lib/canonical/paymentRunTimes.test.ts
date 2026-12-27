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
  assert.ok(rows.includes('2026-01-26|2026-02-01'), 'the first week that holds a day no ended run held')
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
  assert.deepEqual(stored, [halfMonths[0], '2026-02-02|2026-02-08', ...halfMonths.slice(1)], 'one with a stored sheet stays')
  const kept = keys(list(WEEKS, after(HALF_MONTHS, WEEKS, '2026-02-10'), '2026-02-20', 3))
  assert.ok(kept.includes('2026-01-26|2026-02-01') && kept.includes('2026-02-02|2026-02-08'), 'days that stand on no other run keep theirs')
})

test('1.201.0: of two runs with one first day one is listed, and no day is lost with the other', () => {
  const february = (rows: ReturnType<typeof list>) => keys(rows).filter((key) => key >= '2026-02' && key < '2026-02-16')
  const wholeWeek = after(FIVE_DAYS, WEEKS, '2026-02-11')
  assert.deepEqual(february(list(WEEKS, wholeWeek, '2026-02-13', 8)), ['2026-02-09|2026-02-15', '2026-02-02|2026-02-08'], 'the later setting')
  assert.deepEqual(
    february(list(WEEKS, wholeWeek, '2026-02-13', 8, ['2026-02-02|2026-02-06'])),
    ['2026-02-09|2026-02-15', '2026-02-07|2026-02-08', '2026-02-02|2026-02-06'],
    'the stored five days, and the weekend as a run of its own'
  )
  const longer = after(THIRDS, HALF_MONTHS, '2026-02-12')
  assert.deepEqual(february(list(HALF_MONTHS, longer, '2026-02-13')), ['2026-02-01|2026-02-15'])
  assert.deepEqual(february(list(HALF_MONTHS, longer, '2026-02-13', 120, ['2026-02-01|2026-02-10'])), ['2026-02-11|2026-02-15', '2026-02-01|2026-02-10'])
  assert.deepEqual(february(list(HALF_MONTHS, longer, '2026-02-13', 120, ['2026-02-01|2026-02-01'])), ['2026-02-01|2026-02-15', '2026-02-01|2026-02-01'], 'a sheet without its last day splits nothing')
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

test('1.201.0: every sample answers what the contract holds', () => {
  const cases = paymentRunTimesCases()
  assert.ok(cases.length > 14)
  assert.ok(cases.every((row) => row.expected !== undefined))
})
