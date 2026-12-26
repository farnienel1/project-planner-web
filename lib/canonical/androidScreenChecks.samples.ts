/**
 * Contract fixtures for four small rules the last Android pages needed (P60, P97, P655, P678): the days of leave a year
 * a company types, a job type typed twice or deleted (1.197.0), and a person's overtime requests still waiting. (P60 is two sentences, tested
 * in `androidScreenChecks.test.ts`.) Plain JSON in; the expected answers are the rulebook's.
 */
import { annualLeaveDaysPerYearCheck } from './annualLeaveBalance'
import { jobTypeDeleteRefusal, jobTypeNameRefusal } from './operationsDocuments'
import { overtimePendingRequests } from './payeOvertime'

/** What somebody can type in "Days per year". */
export const LEAVE_DAYS_TYPED: ReadonlyArray<unknown> = [
  '25', ' 27.5 ', '27,5', '0.5', '365', 28, '', '   ', null, '0', 0, '-3', '365.5', '366', '400', 'twenty', '1,234', '1,2,3', '25 days', 'Infinity', 'NaN', true,
]

export const JOB_TYPES_SHOWN = ['CAT A', 'CAT B', 'Heritage', 'Maintenance']
export const JOB_TYPES_TYPED: ReadonlyArray<string | null> = ['Heritage', '  CAT A ', 'cat a', 'Fit out', '', '   ', null]
/** Point 132: deleting a job type, with the names still on the jobs. */
export const JOB_TYPES_ON_JOBS = ['CAT A', 'Heritage']
export const JOB_TYPES_DELETED: ReadonlyArray<string | null> = ['CAT A', 'small_works', 'Decarbonisation', 'Heritage', 'HERITAGE', 'Fit out', '', null]

const request = (id: string, status: string, rangeStart: string, rangeEnd: string, createdAtMs: number | null) => ({ id, userId: 'u-1', status, rangeStart, rangeEnd, createdAtMs })
export const OVERTIME_REQUESTS = [
  request('old', 'pending', '2026-11-01', '2026-11-15', 1_000),
  request('touches the first day', 'pending', '2026-11-16', '2026-12-01', 2_000),
  request('inside', 'pending', '2026-12-05', '2026-12-06', 5_000),
  request('no time stored', 'pending', '2026-12-10', '2026-12-31', null),
  request('approved', 'approved', '2026-12-01', '2026-12-15', 9_000),
  request('withdrawn', 'withdrawn', '2026-12-01', '2026-12-15', 9_500),
  request('no days stored', 'pending', '', '', 4_000),
  request('starts the day after', 'pending', '2026-12-16', '2026-12-31', 6_000),
]
export const OVERTIME_RANGES = [undefined, { start: '2026-12-01', end: '2026-12-15' }, { start: '2027-01-01', end: '2027-01-15' }]

export function androidScreenCheckCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...(args as never[])) ?? null }))

  for (const typed of LEAVE_DAYS_TYPED) push('annualLeaveDaysPerYearCheck', `typed ${JSON.stringify(typed)}`, [typed], annualLeaveDaysPerYearCheck as never)
  for (const typed of JOB_TYPES_TYPED) push('jobTypeNameRefusal', `typed ${JSON.stringify(typed)}`, [typed, JOB_TYPES_SHOWN], jobTypeNameRefusal as never)
  for (const name of JOB_TYPES_DELETED) push('jobTypeDeleteRefusal', `delete ${JSON.stringify(name)}`, [name, JOB_TYPES_ON_JOBS], jobTypeDeleteRefusal as never)
  push('jobTypeDeleteRefusal', 'no job has it', ['Heritage', []], jobTypeDeleteRefusal as never)
  for (const range of OVERTIME_RANGES) push('overtimePendingRequests', range ? `${range.start} to ${range.end}` : 'every range', range ? [OVERTIME_REQUESTS, range] : [OVERTIME_REQUESTS], overtimePendingRequests as never)
  return out
}
