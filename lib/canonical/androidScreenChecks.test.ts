import assert from 'node:assert/strict'
import test from 'node:test'
import { parseBoundedNumber } from '../security/boundedValue'
import {
  JOB_TYPES_ON_JOBS,
  JOB_TYPES_SHOWN,
  LEAVE_DAYS_TYPED,
  OVERTIME_REQUESTS,
  androidScreenCheckCases,
} from './androidScreenChecks.samples'
import {
  LEAVE_DAYS_PER_YEAR_MAX,
  LEAVE_DAYS_PER_YEAR_MESSAGE,
  OFFLINE_REPLACE_OF_UNSENT_REPLACE_MESSAGE,
  OFFLINE_REPLACE_WHILE_SENDING_MESSAGE,
  annualLeaveDaysPerYearCheck,
  annualLeaveDefaultsWriteFields,
  jobTypeDeleteRefusal,
  jobTypeNameRefusal,
  mergeJobTypeCatalogues,
  overtimePendingRequests,
} from './index'

test('P678: a company allowance is more than 0 and at most 365; blank is refused, never read as 25', () => {
  for (const [typed, days] of [['25', 25], [' 27.5 ', 27.5], ['27,5', 27.5], ['0.5', 0.5], ['365', 365], [28, 28]] as const)
    assert.deepEqual(annualLeaveDaysPerYearCheck(typed), { days, message: null }, String(typed))
  for (const typed of ['', '   ', null, undefined, '0', 0, '-3', '365.5', '366', '400', 'twenty', '25 days', 'Infinity', true, {}])
    assert.deepEqual(annualLeaveDaysPerYearCheck(typed), { days: null, message: LEAVE_DAYS_PER_YEAR_MESSAGE }, String(typed))
  assert.equal(LEAVE_DAYS_PER_YEAR_MAX, 365)
  assert.equal(LEAVE_DAYS_PER_YEAR_MESSAGE, 'Enter a valid annual leave allowance (a positive number of days, up to 365).')
})

test('P678: the same answers as the settings page gave before the rule moved', () => {
  const before = (typed: string) => parseBoundedNumber(typed.replace(',', '.').trim(), { min: Number.MIN_VALUE, max: 365 })
  const typed = LEAVE_DAYS_TYPED.filter((value): value is string => typeof value === 'string')
  const pieces = ['', ' ', '0', '3', '6', '5', '9', '.', ',', '-', '+', 'e', 'x', 'a', '\t']
  let seed = 7
  const next = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  for (let i = 0; i < 20_000; i++) typed.push(Array.from({ length: 1 + next(6) }, () => pieces[next(pieces.length)]).join(''))
  for (const value of typed) assert.equal(annualLeaveDaysPerYearCheck(value).days, before(value), JSON.stringify(value))
})

test('P678: the save itself is unchanged, so the 366 an iPhone sends is not refused by it', () => {
  assert.equal(annualLeaveDefaultsWriteFields({ daysPerYear: 366, startMonth: 1, endMonth: 12, carriesOver: false, maxCarryOverDays: null }, null).ok, true)
})

test('P655: a name already shown is refused with the words both apps use', () => {
  assert.equal(jobTypeNameRefusal('Heritage', JOB_TYPES_SHOWN), 'This job type already exists')
  assert.equal(jobTypeNameRefusal('  CAT A ', JOB_TYPES_SHOWN), 'This job type already exists')
  assert.equal(jobTypeNameRefusal('cat a', JOB_TYPES_SHOWN), null)
  assert.equal(jobTypeNameRefusal('Fit out', JOB_TYPES_SHOWN), null)
  for (const empty of ['', '  ', null, undefined]) assert.equal(jobTypeNameRefusal(empty, JOB_TYPES_SHOWN), 'Job type name cannot be empty')
  assert.equal(jobTypeNameRefusal('Fit out', null), null)
})

test('point 132: a job type that would come back is not deleted, in the words the iPhone has', () => {
  const standard = 'This is a standard job type. It always stays in the list.'
  const onAJob = 'A project or small works job still has this job type. Give that job another job type first, then delete this one.'
  // A standard one, spelled either way, also when a job has it too.
  assert.deepEqual(jobTypeDeleteRefusal('CAT A', JOB_TYPES_ON_JOBS), { reason: 'standard', title: '"CAT A" was not deleted', message: standard })
  assert.deepEqual(jobTypeDeleteRefusal('small_works', []), { reason: 'standard', title: '"small_works" was not deleted', message: standard })
  assert.deepEqual(jobTypeDeleteRefusal('HERITAGE', JOB_TYPES_ON_JOBS), { reason: 'onAJob', title: '"HERITAGE" was not deleted', message: onAJob })
  for (const free of [['Heritage', []], ['Heritage', null], ['Fit out', JOB_TYPES_ON_JOBS], ['', JOB_TYPES_ON_JOBS], [null, null]] as const) assert.equal(jobTypeDeleteRefusal(free[0], free[1]), null)
  // Refused exactly when the list puts the name back.
  for (const name of [...JOB_TYPES_SHOWN, 'Decarbonization', 'Fit out', 'heritage'])
    for (const jobs of [[], JOB_TYPES_ON_JOBS, ['fit out']])
      assert.equal(jobTypeDeleteRefusal(name, jobs) !== null, mergeJobTypeCatalogues([], [...jobs]).length === mergeJobTypeCatalogues([name], [...jobs]).length, `${name} / ${jobs}`)
})

test('P97: requests still waiting, newest first; with a range, only those that share a day with it', () => {
  const ids = (range?: { start: string; end: string }) => overtimePendingRequests(OVERTIME_REQUESTS as never, range).map((row: { id: string }) => row.id)
  assert.deepEqual(ids(), ['starts the day after', 'inside', 'no days stored', 'touches the first day', 'old', 'no time stored'])
  assert.deepEqual(ids({ start: '2026-12-01', end: '2026-12-15' }), ['inside', 'touches the first day', 'no time stored'])
  assert.deepEqual(ids({ start: '2027-01-01', end: '2027-01-15' }), [])
  assert.deepEqual(overtimePendingRequests(null), [])
  const given = [...OVERTIME_REQUESTS]
  overtimePendingRequests(given as never)
  assert.deepEqual(given, OVERTIME_REQUESTS)
})

test('P60: the two offline Replace refusals, in the words of the iPhone', () => {
  assert.equal(OFFLINE_REPLACE_OF_UNSENT_REPLACE_MESSAGE, 'That booking is still waiting to sync from an earlier Replace. Connect to the internet, or undo the earlier Replace, then try again.')
  assert.equal(OFFLINE_REPLACE_WHILE_SENDING_MESSAGE, 'That booking is being sent right now. Try Replace again in a moment.')
})

test('every sample is plain JSON', () => {
  for (const sample of androidScreenCheckCases()) assert.deepEqual(JSON.parse(JSON.stringify(sample)), sample)
})
