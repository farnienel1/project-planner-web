/**
 * Contract fixtures for the qualification reminders above a person's own tasks (P791), the remembered task filters that are
 * no longer offered (P154) and a file two people attached to one deadline (P793).
 * Plain JSON in; the expected answers are the rulebook's.
 */
import { deadlineFormOverNewer, deadlineFormValues } from './deadlineFormOverNewer'
import { deadlineSample } from './deadlinesAndTasks.samples'
import { ownQualificationReminders } from './ownQualificationReminders'
import { TASK_NO_FILTERS, pruneTaskFilters, type TaskFilters } from './taskViewing'

const zone = 'Europe/London'

const expiry = (qualificationId: string, name: string, day: string) => ({ qualificationId, name, expiryIso: `${day}T12:00:00.000Z` })
const row = (id: string, expiries: ReturnType<typeof expiry>[], isActive = true) => ({ id, isActive, name: 'Olly Operative', email: 'olly@example.com', expiries })
/** 16 September 2026: the last day counted is 16 October. */
export const OWN_QUALIFICATIONS = {
  referenceIso: '2026-09-16T09:00:00.000Z',
  timeZone: zone,
  operatives: [
    row('op-1', [
      expiry('Q-12', 'CSCS card', '2026-09-28'),
      expiry('Q-0', 'IPAF', '2026-09-16'),
      expiry('Q-late', 'Asbestos awareness', '2026-10-17'),
      expiry('Q-1', 'PASMA', '2026-09-17'),
      expiry('Q-ago1', 'First aid', '2026-09-15'),
      expiry('Q-ago3', 'Manual handling', '2026-09-13'),
    ]),
    row('op-1-old', [expiry('Q-same', 'Abrasive wheels', '2026-09-28')]),
    row('op-1-left', [expiry('Q-inactive', 'Harness', '2026-09-20')], false),
  ],
}

export const LOCATIONS = [
  { id: 'JOB-1', kind: 'project', code: 'J1', name: 'Mill Lane' },
  { id: 'SW-1', kind: 'smallWorks', code: 'S1', name: 'High Street' },
] as const
export const CREATORS = [{ value: 'account:u-pat', label: 'Pat Lee', count: 2 }, { value: 'name:al reed', label: 'Al Reed', count: 1 }]
export const PERSON_KEYS = { 'u-pat': 'account:u-pat', 'op-olly': 'account:u-olly' }
export const REMEMBERED: Required<TaskFilters> = {
  projectId: 'JOB-1', smallWorksId: 'SW-1', creatorKey: 'name:al reed', assigneeKey: 'account:u-olly', priority: 'High', due: 'week',
}
const offered = { loaded: true, locations: LOCATIONS, creators: CREATORS, personKeys: PERSON_KEYS }

const PLAN = { fileName: 'plan.pdf', fileURL: 'orgs/o/deadlines/plan.pdf' }
const THEIRS = { fileName: 'theirs.pdf', fileURL: 'orgs/o/deadlines/theirs.pdf' }
const MINE = { fileName: 'mine.pdf', fileURL: 'orgs/o/deadlines/mine.pdf' }
const deadline = deadlineSample({ ...PLAN })
const typed = deadlineFormValues(deadline, { nowMs: 0, timeZone: zone })
const form = { opened: deadline, typed, newer: { ...deadline, ...THEIRS }, pickedFileName: 'mine.pdf', timeZone: zone }
/** What is given to `deadlineFormOverNewer`, and whether "file" is named. */
export const FILES_ATTACHED: ReadonlyArray<[name: string, input: Parameters<typeof deadlineFormOverNewer>[0], named: boolean]> = [
  ['both attached a file', form, true],
  ['both attached a file with one name', { ...form, pickedFileName: 'theirs.pdf' }, true],
  ['theirs has the name of the file before', { ...form, newer: { ...deadline, fileURL: 'orgs/o/deadlines/plan-2.pdf' } }, true],
  ['both attached the first file', { ...form, opened: deadlineSample({ fileName: null, fileURL: null }) }, true],
  ['both changed the title and the file', { ...form, typed: { ...typed, title: 'Mine' }, newer: { ...form.newer, title: 'Theirs' } }, true],
  ['files stored by name only', { ...form, opened: { ...deadline, fileURL: null }, newer: { ...form.newer, fileURL: null } }, true],
  ['only they attached one', { ...form, pickedFileName: null }, false],
  ['only the person at the form picked one', { ...form, newer: { ...deadline, detail: 'Risers only' } }, false],
  ['they left it without a file', { ...form, newer: { ...deadline, fileName: null, fileURL: null } }, false],
  ['a new deadline already on the list with the file uploaded here', { ...form, opened: null, pickedFileName: 'theirs.pdf', pickedFileURL: THEIRS.fileURL }, false],
  ['a new deadline already on the list, the upload not given: the name alone is no proof', { ...form, opened: null, pickedFileName: 'theirs.pdf' }, true],
  ['my save went through without an answer, then they changed the title', { ...form, newer: { ...deadline, ...MINE, title: 'Theirs' }, pickedFileURL: MINE.fileURL }, false],
  ['my save went through without an answer, then they attached another file', { ...form, pickedFileURL: MINE.fileURL }, true],
  ['theirs has the name of mine', { ...form, newer: { ...deadline, ...THEIRS, fileName: MINE.fileName }, pickedFileURL: MINE.fileURL }, true],
  ['a new deadline already on the list, then another file', { ...form, opened: null }, true],
  ['an app that does not give the picked file', { opened: deadline, typed, newer: form.newer, timeZone: zone }, false],
  ['deleted meanwhile', { ...form, newer: null }, false],
]

export function ownReminderAndFilterCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...(args as never[])) ?? null }))

  push('ownQualificationReminders', 'expired 3 days and 1 day ago, today, tomorrow, and two in 12 days by name', [OWN_QUALIFICATIONS], ownQualificationReminders as never)
  push('ownQualificationReminders', 'New York is still on the day before', [{ ...OWN_QUALIFICATIONS, referenceIso: '2026-09-17T02:00:00.000Z', timeZone: 'America/New_York' }], ownQualificationReminders as never)
  push('ownQualificationReminders', 'nothing within a month', [{ ...OWN_QUALIFICATIONS, operatives: [row('op-1', [expiry('Q-late', 'IPAF', '2027-01-01')])] }], ownQualificationReminders as never)

  const prune = (name: string, filters: Partial<TaskFilters>, lists: object = {}) =>
    push('pruneTaskFilters', name, [{ ...TASK_NO_FILTERS, ...filters }, { ...offered, ...lists }], pruneTaskFilters as never)
  prune('everything is still offered', REMEMBERED)
  prune('nothing is offered any more', REMEMBERED, { locations: [], creators: [], personKeys: {} })
  prune('not everything has loaded yet', REMEMBERED, { loaded: false, locations: [], creators: [], personKeys: {} })
  prune('a deleted project', { ...REMEMBERED, projectId: 'JOB-9' })
  prune('a small work remembered as a project', { projectId: 'SW-1', smallWorksId: 'JOB-1' })
  prune('a job id in other letter case', { projectId: 'job-1' })
  prune('a person whose key changed', { ...REMEMBERED, creatorKey: 'account:u-gone', assigneeKey: 'account:u-gone' })
  prune('the assignee is not judged without the person keys', { ...REMEMBERED, assigneeKey: 'account:u-gone' }, { personKeys: null })
  prune('an assignee none of the lists knows', { assigneeKey: 'id:op-gone' })

  for (const [name, input] of FILES_ATTACHED) push('deadlineFormOverNewer', `P793: ${name}`, [input], deadlineFormOverNewer as never)
  return out
}
