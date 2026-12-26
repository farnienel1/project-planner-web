/**
 * Contract fixtures for P241 and P242 (deadline changes and saves), P238 (task files), P239 (task and deadline
 * notices), P240 and P113 (what stays online only, and the annual leave defaults and schedule options saves) and P13
 * (trial companies). Plain JSON in; the expected answers are
 * the rulebook's.
 */

import * as deadlineWrites from './deadlineWrites'
import { healthSafetyFileStoragePath, taskFileStoragePath } from './jobFilePaths'
import { offlineAvailability } from './offlinePolicy'
import { annualLeaveDefaultsWriteFields } from './organizationSettings'
import { scheduleOptionsWriteFields } from './scheduleOptions'
import { deadlineAssignedNotices, taskAssigneeAccountIds, taskCompletedNotices, taskCreatedNotices } from './taskNotices'
import { taskAttachmentFields, taskProofFields } from './taskRules'
import { trialAccessBlocked, trialLoginBlockMessage } from './trialAccess'
import type { DeadlineItemDocument } from './workDocumentReaders'

const LONDON = 'Europe/London'
const at = (iso: string) => Date.parse(iso)
const NOW = at('2026-12-23T14:05:00Z')

export const DEADLINE_BY = { author: 'Pat Lee', atMs: NOW, newIds: ['H-1', 'H-2', 'H-3'] }

/** A deadline as `parseDeadlineItem` gives it: first fix, due Fri 18 Dec 2026, at 40%, given to Olly. */
export function deadlineSample(over: Partial<DeadlineItemDocument> = {}): DeadlineItemDocument {
  const line = { dueMs: null, fromMs: null, toMs: null, reason: null, progress: null, status: null, note: null, completedOnMs: null, assignedTo: null, name: null }
  return {
    id: 'DL-1',
    title: 'First fix',
    location: 'Ground',
    locations: ['Ground', 'First'],
    trade: 'Electrical',
    detail: null,
    startMs: at('2026-12-01T00:00:00Z'),
    startDayKey: '2026-12-01',
    dueMs: at('2026-12-18T00:00:00Z'),
    dueDayKey: '2026-12-18',
    completedAtMs: null,
    assignees: ['Olly Operative'],
    assigneeUserIds: ['u-olly'],
    company: null,
    status: 'inProgress',
    progress: 0.4,
    isCritical: true,
    dependsOn: [],
    blockedReason: null,
    reminderDaysBefore: 2,
    originalDueMs: null,
    history: [
      { ...line, id: 'P-2', atMs: at('2026-12-10T09:00:00Z'), author: 'Olly Operative', type: 'progress', progress: 40 },
      { ...line, id: 'P-1', atMs: at('2026-11-30T09:00:00Z'), author: 'Pat Lee', type: 'created', dueMs: at('2026-12-18T00:00:00Z') },
    ],
    contextKind: 'Project',
    projectId: 'JOB-1',
    createdByUserId: 'u-pat',
    fileURL: null,
    fileName: null,
    siteAuditId: null,
    siteAuditTitle: null,
    ...over,
  } as DeadlineItemDocument
}

export const DEADLINE_FORM = {
  title: ' Second fix ',
  locations: ['First', 'first', 'Roof'],
  trade: 'Plumbing',
  detail: '',
  dueDayKey: '2026-03-30',
  startDayKey: '2026-03-27',
  isCritical: false,
  reminder: true,
  assignees: [{ id: 'u-ann', name: 'Ann Admin' }],
  siteAudit: { id: 'SA-1', title: 'Snagging' },
}
const CONTEXT = { id: 'DL-NEW', projectId: 'JOB-1', contextKind: 'Project', userId: 'u-pat' }

const stored = (over: Partial<DeadlineItemDocument> = {}) => deadlineWrites.deadlineItemWriteFields(deadlineSample(over)).item

export const DEADLINE_SAVE_CASES = (() => {
  const mine = deadlineSample()
  const theirs = deadlineSample({ id: 'DL-2', title: 'Theirs', assigneeUserIds: ['u-ann'], assignees: ['Ann Admin'] })
  const edited = deadlineSample({ title: 'First fix, both floors' })
  const base = { projectId: 'job-1' }
  return [
    { name: 'a new deadline on an empty list', input: { ...base, stored: [], base: [], next: [mine] } },
    { name: "an edit keeps somebody else's new deadline", input: { ...base, stored: [stored(), deadlineWrites.deadlineItemWriteFields(theirs).item], base: [mine], next: [edited] } },
    { name: 'the same deadline changed on another device is not saved over', input: { ...base, stored: [stored({ title: 'Changed meanwhile' })], base: [mine], next: [edited] } },
    { name: 'a deadline deleted on another device never comes back', input: { ...base, stored: [], base: [mine], next: [edited] } },
    { name: 'a deleted deadline leaves the list', input: { ...base, stored: [stored()], base: [mine], next: [] } },
    { name: 'deleting one that somebody changed meanwhile is refused', input: { ...base, stored: [stored({ title: 'Changed meanwhile' })], base: [mine], next: [] } },
    { name: 'nothing changed writes nothing', input: { ...base, stored: [stored()], base: [mine], next: [mine] } },
    { name: 'saved already on a try whose answer was lost', input: { ...base, stored: [deadlineWrites.deadlineItemWriteFields(edited).item], base: [mine], next: [edited] } },
    { name: 'a queued list with no loaded copy only adds', input: { ...base, stored: [stored()], base: null, next: [edited, deadlineSample({ id: 'DL-3', title: 'Added offline' })], addOnly: true } },
    { name: 'ids in another letter case are the same deadline', input: { ...base, stored: [stored()], base: [deadlineSample({ id: 'dl-1' })], next: [deadlineSample({ id: 'dl-1', title: 'Renamed' })] } },
  ]
})()

const person = (id: string, email: string, over: Record<string, unknown> = {}) => ({ id, email, isActive: true, passwordSet: true, ...over })
export const TASK_NOTICE_ORGANISATION = {
  roster: [
    person('u-pat', 'pat@site.test', { firstName: 'Pat', surname: 'Lee', role: 'manager' }),
    person('u-olly', 'Olly@site.test', { firstName: 'Olly', surname: 'Operative', role: 'operative' }),
    person('u-max', 'max@site.test', { firstName: 'Max', surname: 'Manager', role: 'manager' }),
    person('u-ian', 'ian@site.test', { firstName: 'Ian', surname: 'Inactive', role: 'operative', isActive: false }),
  ],
  operatives: [
    { id: 'OP-OLLY', email: 'olly@site.test' },
    { id: 'OP-IAN', email: 'ian@site.test' },
    { id: 'OP-MAX', email: 'max@site.test' },
  ],
  managers: [{ id: 'MG-PAT', email: 'pat@site.test' }],
}

export function deadlinesAndTasksCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const call = <F extends (...args: never[]) => unknown>(fn: string, name: string, args: unknown[], run: F) => {
    const plain = json(args) as unknown[]
    out.push(json({ function: fn, name, ...(plain.length === 1 ? { input: plain[0] } : { input: null, args: plain }), expected: run(...(plain as never[])) ?? null }))
  }
  const w = deadlineWrites
  const item = deadlineSample()

  call('deadlineItemWriteFields', 'every field', [item], w.deadlineItemWriteFields)
  call('deadlineItemWriteFields', 'no dates, floors or people', [deadlineSample({ locations: [], location: null, startMs: null, dueMs: null, assignees: [], assigneeUserIds: [], history: [], reminderDaysBefore: null })], w.deadlineItemWriteFields)
  for (const [name, to, zone] of [
    ['a later day', { dueDayKey: '2027-01-08', reason: 'Weather', note: 'Road closed' }, LONDON],
    ['the day clocks go forward, London', { dueDayKey: '2026-03-29', reason: 'Labour' }, LONDON],
    ['another company zone', { dueDayKey: '2026-07-01', reason: 'Labour' }, 'America/New_York'],
    ['the same day is refused', { dueDayKey: '2026-12-18', reason: 'Weather' }, LONDON],
    ['no reason is refused', { dueDayKey: '2027-01-08', reason: '' }, LONDON],
    ['Other needs a note', { dueDayKey: '2027-01-08', reason: 'Other' }, LONDON],
    ['no day is refused', { dueDayKey: '', reason: 'Weather' }, LONDON],
  ] as const) call('deadlineRescheduled', name, [item, to, DEADLINE_BY, zone], w.deadlineRescheduled)
  call('deadlineProgressed', '75%', [item, 75, DEADLINE_BY], w.deadlineProgressed)
  call('deadlineProgressed', 'progress starts a deadline not started', [deadlineSample({ status: 'notStarted', progress: 0 }), 10, DEADLINE_BY], w.deadlineProgressed)
  call('deadlineCompleted', 'complete now', [item, DEADLINE_BY], w.deadlineCompleted)
  const done = w.deadlineCompleted(item, { ...DEADLINE_BY, newIds: ['H-0'] })
  call('deadlineReopened', 'back to the last progress', [done, DEADLINE_BY], w.deadlineReopened)
  call('deadlineReopened', 'with the status line', [done, DEADLINE_BY, { statusLine: true }], w.deadlineReopened)
  call('deadlineFileAttached', 'a file', [item, { name: 'plan.pdf', url: 'https://files.test/plan.pdf' }, DEADLINE_BY], w.deadlineFileAttached)
  call('deadlineSiteAuditTitle', 'its own title', [{ customTitle: ' Snagging ', type: 'Quality' }], w.deadlineSiteAuditTitle)
  call('deadlineSiteAuditTitle', 'its type', [{ customTitle: '', type: 'Quality' }], w.deadlineSiteAuditTitle)
  call('deadlineCreatedHistory', 'created and assigned', [item, DEADLINE_BY], w.deadlineCreatedHistory)
  call('deadlineEditedHistory', 'new people and a site audit', [item, deadlineSample({ assigneeUserIds: ['u-ann'], assignees: ['Ann Admin'], siteAuditId: 'SA-1', siteAuditTitle: 'Snagging' }), DEADLINE_BY], w.deadlineEditedHistory)
  for (const [name, over] of [
    ['a new deadline', {}],
    ['a new deadline with the site audit line', { siteAuditLineOnCreate: true }],
    ['an edit', { existing: item }],
    ['no title', { form: { ...DEADLINE_FORM, title: ' ' } }],
    ['no due day', { form: { ...DEADLINE_FORM, dueDayKey: '' } }],
    ['a start day that is not a day', { form: { ...DEADLINE_FORM, startDayKey: '2026-02-30' } }],
    ['due before start is refused', { form: { ...DEADLINE_FORM, startDayKey: '2026-04-02' } }],
    ['due before start, allowed', { form: { ...DEADLINE_FORM, startDayKey: '2026-04-02' }, allowDueBeforeStart: true }],
  ] as const) call('deadlineFormSave', name, [{ existing: null, form: DEADLINE_FORM, context: CONTEXT, by: DEADLINE_BY, timeZone: LONDON, ...over }], w.deadlineFormSave)
  call(
    'deadlineFormSave',
    'one stored with no due date stays without',
    [{ existing: deadlineSample({ dueMs: null, dueDayKey: null }), form: { ...DEADLINE_FORM, dueDayKey: '' }, context: CONTEXT, by: DEADLINE_BY, timeZone: LONDON }],
    w.deadlineFormSave
  )
  call('deadlineNotAppliedMessage', 'two', [[{ title: 'First fix' }, { title: 'Second fix' }]], w.deadlineNotAppliedMessage)
  call('deadlineNotAppliedMessage', 'none', [[]], w.deadlineNotAppliedMessage)
  for (const { name, input } of DEADLINE_SAVE_CASES) call('deadlineListSavePlan', name, [input], w.deadlineListSavePlan)

  const file = { organizationId: 'ORG-1', uid: 'AuthUid1', nowMs: NOW }
  call('healthSafetyFileStoragePath', 'a deadline file', [{ ...file, jobId: 'JOB-1', category: 'deadlines', fileName: 'Plan A.PDF' }], healthSafetyFileStoragePath)
  call('healthSafetyFileStoragePath', 'a job id that is not one folder', [{ ...file, jobId: '../x', category: 'deadlines', fileName: 'a.pdf' }], healthSafetyFileStoragePath)
  call('taskFileStoragePath', 'the website folder', [{ ...file, taskId: 'TASK-1', fileName: 'photo.jpg' }], taskFileStoragePath)
  call('taskFileStoragePath', 'the iPhone image folder', [{ ...file, taskId: 'TASK-1', fileName: 'photo.jpg', kind: 'image' }], taskFileStoragePath)
  call('taskFileStoragePath', 'the iPhone file folder', [{ ...file, taskId: 'TASK-1', fileName: 'spec.pdf', kind: 'file' }], taskFileStoragePath)

  for (const [name, input] of [
    ['new photos and a document over the old one', { imageURLs: ['https://f.test/1.jpg'], file: { url: 'https://f.test/old.pdf', name: 'old.pdf' }, siteAudit: { id: 'SA-1', title: 'Snagging' }, uploaded: { images: ['https://f.test/2.jpg'], document: { url: 'https://f.test/new.pdf', name: 'new.pdf' } } }],
    ['everything removed', { imageURLs: [], file: null, siteAudit: null, uploaded: { images: [], document: null } }],
  ] as const) call('taskAttachmentFields', name, [input], taskAttachmentFields)
  for (const [name, input] of [
    ['proof is added to what is stored', { task: { completionImages: ['https://f.test/1.jpg'], completionFiles: ['https://f.test/a.pdf'] }, uploaded: { images: ['https://f.test/2.jpg'], documents: ['https://f.test/b.pdf'] }, notes: ' Done ', completedItemIds: ['i1', 'i2'] }],
    ['nothing yet', { task: {}, uploaded: null, notes: '  ', completedItemIds: [] }],
  ] as const) call('taskProofFields', name, [input], taskProofFields)

  const { roster, operatives, managers } = TASK_NOTICE_ORGANISATION
  const task = { id: 'TASK-1', title: 'Fit sockets', createdBy: 'Pat Lee', createdByUserId: 'u-pat', assignedOperativeIds: ['op-olly', 'OP-IAN', 'OP-MAX'], assignedManagerIds: ['MG-PAT'] }
  const pat = { id: 'u-pat', email: 'pat@site.test' }
  const olly = { id: 'u-olly', email: 'olly@site.test' }
  call('taskAssigneeAccountIds', 'rows by email, an inactive account left out', [{ task, users: roster, operatives, managers }], taskAssigneeAccountIds)
  call('taskCreatedNotices', 'never the person who created it', [{ task, actor: pat, roster, operatives, managers }], taskCreatedNotices)
  call('taskCompletedNotices', 'the creator is told', [{ task: { ...task, completedBy: 'Olly Operative' }, actor: olly, actorName: roster[1], roster }], taskCompletedNotices)
  call('taskCompletedNotices', 'no name stored', [{ task: { ...task, completedBy: '' }, actor: olly, actorName: roster[1], roster }], taskCompletedNotices)
  call('taskCompletedNotices', 'the creator completed it', [{ task: { ...task, completedBy: 'Pat Lee' }, actor: pat, roster }], taskCompletedNotices)
  call('deadlineAssignedNotices', 'only the people added', [{ deadline: { id: 'DL-1', title: 'First fix', assigneeUserIds: ['u-olly', 'u-max', 'u-pat'] }, previousAssigneeIds: ['u-olly'], projectName: 'C123 Station Rd', createdBy: 'Pat Lee', actor: pat, roster }], deadlineAssignedNotices)

  for (const id of ONLINE_ONLY_IDS) call('offlineAvailability', id, [id], offlineAvailability)

  for (const [name, args] of ANNUAL_LEAVE_SAVE_CASES) call('annualLeaveDefaultsWriteFields', name, [...args], annualLeaveDefaultsWriteFields)
  for (const [name, options] of [
    ['a name typed twice is one item, and an item switched off stays off', { showOffice: true, showWorkingFromHome: false, showSiteSurvey: true, customItems: [' Yard ', 'yard', 'Training'], customItemEnabled: { Training: false } }],
    ['nothing set', {}],
  ] as const) call('scheduleOptionsWriteFields', name, [options], scheduleOptionsWriteFields)

  const trial = (organizationId: string, createdAt: unknown) => ({ organizationId, isTrial: true, createdAt })
  call('trialAccessBlocked', "the company's own words", [{ trialAccessBlocked: true, trialAccessBlockedMessage: ' Call us. ' }], trialAccessBlocked)
  call('trialAccessBlocked', 'no words stored', [{ accessBlocked: true }], trialAccessBlocked)
  call('trialAccessBlocked', 'not locked', [{ isTrial: true }], trialAccessBlocked)
  const memberships = [trial('T2', '2026-12-02T00:00:00Z'), trial('T1', at('2026-12-01T00:00:00Z')), { organizationId: 'PAID', isTrial: false, createdAt: null }]
  for (const [name, input] of [
    ['the first trial opens', { organizationId: 'T1', orgData: { isTrial: true }, memberships }],
    ['a second trial is refused', { organizationId: 'T2', orgData: { isTrial: true }, memberships }],
    ['a paid company opens', { organizationId: 'PAID', orgData: { isTrial: false }, memberships }],
    ['companies not all read', { organizationId: 'T2', orgData: { isTrial: true }, memberships, membershipsComplete: false }],
    ['locked, companies not all read', { organizationId: 'T1', orgData: { isTrial: true, trialAccessBlocked: true }, memberships, membershipsComplete: false }],
    ['no dates: by id', { organizationId: 'B', orgData: { isTrial: true }, memberships: [trial('B', null), trial('A', null)] }],
  ] as const) call('trialLoginBlockMessage', name, [input], trialLoginBlockMessage)
  return out
}

/** Settings → Annual leave defaults (P113): what is passed, and the region picked. */
export const ANNUAL_LEAVE_SAVE_CASES = [
  ['no cap', [{ daysPerYear: 25, startMonth: 1, endMonth: 12, carriesOver: false, maxCarryOverDays: null }, 'GB-ENG-WLS']],
  ['a cap on days carried over', [{ daysPerYear: 27.5, startMonth: 1, endMonth: 12, carriesOver: true, maxCarryOverDays: 5 }, 'GB']],
  ['an April year, spaces round the region', [{ daysPerYear: 28, startMonth: 4, endMonth: 3, carriesOver: true, maxCarryOverDays: 0 }, '  IE ']],
  ['no region: the stored one is left alone', [{ daysPerYear: 25, startMonth: 1, endMonth: 12, carriesOver: false, maxCarryOverDays: null }, '   ']],
  ['nine months is not a leave year', [{ daysPerYear: 25, startMonth: 4, endMonth: 12, carriesOver: false, maxCarryOverDays: null }, 'GB-ENG-WLS']],
  ['no start month', [{ daysPerYear: 25, startMonth: 0, endMonth: 12, carriesOver: false, maxCarryOverDays: null }, 'GB-ENG-WLS']],
] as const

/** Named for P240 and P113; each was online only before it was named. */
export const ONLINE_ONLY_IDS = [
  'tasks.save',
  'tasks.delete',
  'deadlines.save',
  'settings.annual_leave',
  'users.edit_profile',
  'users.ghost_create',
  'users.delete',
  'users.super_admin',
  'qualifications.save',
  'qualifications.library',
  'subcontractors.save',
  'subcontractors.documents',
  'clients.save',
  'settings.job_types',
  'jobs.visibility',
  'compliance.save',
  'compliance.share',
  'compliance.zip',
] as const
