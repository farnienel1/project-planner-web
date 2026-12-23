import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEADLINE_ASSIGNED_NOTICE_TITLE,
  DEADLINE_RESCHEDULE_SAME_DAY_MESSAGE,
  OFFLINE_ACTIONS,
  TASK_ATTACHMENT_RULES,
  TRIAL_BLOCKED_LOGIN_MESSAGE,
  annualLeaveDefaultsWriteFields,
  deadlineAssignedNotices,
  deadlineCompleted,
  deadlineFileAttached,
  deadlineFormSave,
  deadlineItemWriteFields,
  deadlineListSavePlan,
  deadlineProgressed,
  deadlineReopened,
  deadlineRescheduled,
  healthSafetyFileStoragePath,
  offlineAvailability,
  parseDeadlineItem,
  storedFileKind,
  storedFileUploader,
  taskAssigneeAccountIds,
  taskAttachmentFields,
  taskCompletedNotices,
  taskCreatedNotices,
  taskFileStoragePath,
  taskProofFields,
  trialAccessBlocked,
  trialLoginBlockMessage,
} from './index'
import { dateFromDayKeyInZone } from '../orgTime/zoneTime'
import { ANNUAL_LEAVE_SAVE_CASES, DEADLINE_BY, DEADLINE_FORM, DEADLINE_SAVE_CASES, ONLINE_ONLY_IDS, TASK_NOTICE_ORGANISATION, deadlineSample } from './deadlinesAndTasks.samples'

const LONDON = 'Europe/London'
const planOf = (name: string) => {
  const found = DEADLINE_SAVE_CASES.find((entry) => entry.name === name)
  assert.ok(found, name)
  const plan = deadlineListSavePlan(found.input as never)
  const titles = plan.rows.map((row) => (row.source === 'stored' ? (found.input.stored[row.index] as { title: string }).title : row.item.title))
  return { ...plan, titles }
}

test('P241: a deadline written and read back is the same deadline', () => {
  const item = deadlineSample()
  const write = deadlineItemWriteFields(item)
  assert.deepEqual(parseDeadlineItem(write.item, { projectId: 'JOB-1', timeZone: LONDON }), item)
  for (const path of write.timestampFields) {
    const value = path.split('.').reduce<unknown>((at, key) => (at as Record<string, unknown>)[key], write.item)
    assert.equal(typeof value, 'number', path)
  }
  assert.deepEqual(write.timestampFields.slice(0, 3), ['start', 'due', 'history.0.at'])
})

test('P241: a new due day is midnight in the company zone and keeps the first due day', () => {
  const moved = deadlineRescheduled(deadlineSample(), { dueDayKey: '2026-03-30', reason: 'Weather' }, DEADLINE_BY, LONDON)
  assert.ok(moved.ok)
  assert.equal(moved.item.dueMs, dateFromDayKeyInZone('2026-03-30', LONDON).getTime())
  assert.equal(moved.item.originalDueMs, deadlineSample().dueMs)
  assert.deepEqual([moved.item.history[0].id, moved.item.history[0].type, moved.item.history[0].reason], ['H-1', 'rescheduled', 'Weather'])
  const again = deadlineRescheduled(moved.item, { dueDayKey: '2026-04-06', reason: 'Labour' }, DEADLINE_BY, LONDON)
  assert.equal(again.item?.originalDueMs, deadlineSample().dueMs)
  assert.equal(deadlineRescheduled(deadlineSample(), { dueDayKey: '2026-12-18', reason: 'Weather' }, DEADLINE_BY, LONDON).message, DEADLINE_RESCHEDULE_SAME_DAY_MESSAGE)
})

test('P241: progress, complete and reopen', () => {
  const fresh = deadlineSample({ status: 'notStarted', progress: 0 })
  assert.deepEqual([deadlineProgressed(fresh, 0, DEADLINE_BY).status, deadlineProgressed(fresh, 25, DEADLINE_BY).status], ['notStarted', 'inProgress'])
  assert.equal(deadlineProgressed(fresh, 100, DEADLINE_BY).status, 'inProgress')
  const done = deadlineCompleted(deadlineSample(), DEADLINE_BY)
  assert.deepEqual([done.status, done.progress, done.completedAtMs], ['complete', 1, DEADLINE_BY.atMs])
  const open = deadlineReopened(done, DEADLINE_BY)
  assert.deepEqual([open.status, open.progress, open.completedAtMs, open.history[0].note], ['inProgress', 0.4, null, 'Reopened at 40%'])
  assert.equal(open.history.length, done.history.length + 1)
  assert.deepEqual(deadlineReopened(done, DEADLINE_BY, { statusLine: true }).history.slice(0, 2).map((line) => line.type), ['note', 'status'])
})

test('P241: the form says what is wrong, and an edit keeps what the form does not show', () => {
  const existing = deadlineSample({ company: 'Steele', dependsOn: ['DL-9'], blockedReason: 'Access' })
  const context = { id: 'unused', projectId: 'JOB-1', contextKind: 'Project', userId: 'u-max' }
  const saved = deadlineFormSave({ existing, form: DEADLINE_FORM, context, by: DEADLINE_BY, timeZone: LONDON })
  assert.ok(saved.ok)
  assert.deepEqual([saved.item.id, saved.item.company, saved.item.dependsOn, saved.item.blockedReason, saved.item.createdByUserId], ['DL-1', 'Steele', ['DL-9'], 'Access', 'u-pat'])
  assert.deepEqual([saved.item.title, saved.item.locations, saved.item.location, saved.item.progress], ['Second fix', ['First', 'Roof'], 'First', 0.4])
  const late = { ...DEADLINE_FORM, startDayKey: '2026-04-02' }
  assert.equal(deadlineFormSave({ existing: null, form: late, context, by: DEADLINE_BY, timeZone: LONDON }).ok, false)
  assert.equal(deadlineFormSave({ existing: null, form: late, context, by: DEADLINE_BY, timeZone: LONDON, allowDueBeforeStart: true }).ok, true)
})

test('P242: a file on a deadline replaces the one before it and says so in the history', () => {
  const item = deadlineFileAttached(deadlineSample({ fileName: 'old.pdf', fileURL: 'https://f.test/old.pdf' }), { name: 'plan.pdf', url: 'https://f.test/plan.pdf' }, DEADLINE_BY)
  assert.deepEqual([item.fileName, item.fileURL, item.history[0].type, item.history[0].name], ['plan.pdf', 'https://f.test/plan.pdf', 'fileAttached', 'plan.pdf'])
})

test("P241, owner 20 Dec row 18: a save keeps other people's changes and never brings a deleted deadline back", () => {
  assert.deepEqual(planOf("an edit keeps somebody else's new deadline").titles, ['First fix, both floors', 'Theirs'])
  assert.deepEqual(planOf("an edit keeps somebody else's new deadline").assignments?.value, ['u-ann', 'u-olly'])
  const changed = planOf('the same deadline changed on another device is not saved over')
  assert.deepEqual([changed.changed, changed.titles, changed.notApplied.length], [false, ['Changed meanwhile'], 1])
  const deleted = planOf('a deadline deleted on another device never comes back')
  assert.deepEqual([deleted.changed, deleted.titles], [false, []])
  assert.equal(deleted.message, 'Not saved — changed or deleted on another device: First fix, both floors. Check it and try again.')
  assert.deepEqual(planOf('a deleted deadline leaves the list').rows, [])
  assert.equal(planOf('nothing changed writes nothing').changed, false)
  assert.deepEqual([planOf('saved already on a try whose answer was lost').changed, planOf('saved already on a try whose answer was lost').message], [false, null])
  assert.deepEqual(planOf('a queued list with no loaded copy only adds').titles, ['First fix', 'Added offline'])
})

test('P241: an id in another letter case is the same deadline and keeps its stored case', () => {
  const plan = planOf('ids in another letter case are the same deadline')
  assert.deepEqual([plan.changed, plan.titles, plan.message], [true, ['Renamed'], null])
  assert.ok(plan.rows[0].source === 'next' && plan.rows[0].item.id === 'DL-1')
})

test('P238, P242: files go where the security rules know them, named by who and when', () => {
  const file = { organizationId: 'ORG-1', uid: 'AuthUid1', nowMs: DEADLINE_BY.atMs, fileName: 'Plan.PDF' }
  const deadline = healthSafetyFileStoragePath({ ...file, jobId: 'JOB-1', category: 'deadlines' })
  assert.equal(storedFileKind(deadline)?.kind, 'health_safety')
  for (const kind of [null, 'image', 'file'] as const) {
    const path = taskFileStoragePath({ ...file, taskId: 'TASK-1', kind })
    assert.equal(storedFileKind(path)?.kind, 'task_attachment', path)
    assert.deepEqual(storedFileUploader(path), { uploaderUserId: 'AuthUid1', uploadedAtMs: DEADLINE_BY.atMs })
  }
  assert.equal(taskFileStoragePath({ ...file, taskId: '' }), '')
})

test('P238: attachments and proof never lose what is stored', () => {
  const kept = taskAttachmentFields({ imageURLs: ['a'], file: { url: 'old', name: 'old.pdf' }, siteAudit: null, uploaded: { images: ['b'], document: null } })
  assert.deepEqual([kept.attachedImageURLs, kept.attachedFileURL, kept.attachedSiteAuditId], [['a', 'b'], 'old', null])
  assert.deepEqual(taskProofFields({ task: { completionImages: ['a'], completionFiles: ['f'] }, uploaded: {}, notes: ' ', completedItemIds: ['i'] }), {
    completionImages: ['a'],
    completionFiles: ['f'],
    completionNotes: null,
    completedItemIds: ['i'],
  })
  assert.equal(TASK_ATTACHMENT_RULES.maxFiles, 10)
})

test('P239: who is told about a task and a deadline, once each', () => {
  const { roster, operatives, managers } = TASK_NOTICE_ORGANISATION
  const task = { id: 'TASK-1', title: 'Fit sockets', createdBy: '', createdByUserId: 'u-pat', assignedOperativeIds: ['OP-OLLY', 'u-olly', 'OP-IAN'], assignedManagerId: 'mg-pat' }
  const pat = { id: 'u-pat', email: 'pat@site.test' }
  assert.deepEqual(taskAssigneeAccountIds({ task, users: roster, operatives, managers }), ['u-pat', 'u-olly'])
  const created = taskCreatedNotices({ task, actor: pat, roster, operatives, managers })
  assert.deepEqual(created.map((row) => [row.recipientUserId, row.message]), [['u-olly', 'Someone assigned you a new task: Fit sockets']])
  assert.equal(taskCreatedNotices({ task, actor: pat, roster, operatives, managers })[0].id, created[0].id)
  assert.deepEqual(taskCompletedNotices({ task: { ...task, completedBy: null }, actor: pat, roster }), [])
  const deadline = { id: 'DL-1', title: 'First fix', assigneeUserIds: ['u-olly', 'u-max'] }
  const rows = deadlineAssignedNotices({ deadline, previousAssigneeIds: ['u-olly'], projectName: 'C123 Station Rd', createdBy: 'Pat Lee', actor: pat, roster })
  assert.deepEqual(rows.map((row) => [row.recipientUserId, row.title]), [['u-max', DEADLINE_ASSIGNED_NOTICE_TITLE]])
})

test('P240, P113: naming an online-only action changes nothing', () => {
  assert.equal(offlineAvailability('an action nobody named'), 'onlineOnly')
  for (const id of ONLINE_ONLY_IDS) assert.equal((OFFLINE_ACTIONS as Record<string, string>)[id], 'onlineOnly', id)
})

// Recorded from the website's save before it moved here (its write metadata left out).
test('P113: the annual leave defaults and the bank holiday region are one write, exactly as the website wrote it', () => {
  const save = (index: number) => {
    const [name, [defaults, region]] = ANNUAL_LEAVE_SAVE_CASES[index]
    return { name, result: annualLeaveDefaultsWriteFields(defaults, region) }
  }
  const region = (id: string) => ({ bankHolidayRegionId: id, 'settings.bankHolidayRegionId': id })
  const noCap = { daysPerYear: 25, startMonth: 1, endMonth: 12, carriesOver: false, maxCarryOverDays: null }
  for (const [index, set] of [
    { annualLeaveDefaults: noCap, ...region('GB-ENG-WLS') },
    { annualLeaveDefaults: { daysPerYear: 27.5, startMonth: 1, endMonth: 12, carriesOver: true, maxCarryOverDays: 5 }, ...region('GB') },
    { annualLeaveDefaults: { daysPerYear: 28, startMonth: 4, endMonth: 3, carriesOver: true, maxCarryOverDays: 0 }, ...region('IE') },
    { annualLeaveDefaults: noCap },
  ].entries()) {
    const { name, result } = save(index)
    assert.deepEqual(result, { ok: true, set, message: null }, name)
  }
  assert.deepEqual(save(4).result, { ok: false, set: null, message: 'The leave year must be 12 months: it ends the month before it starts.' })
  assert.deepEqual(save(5).result, { ok: false, set: null, message: 'Choose the months the leave year starts and ends.' })
  // Not given: written as given, never as another value.
  const { maxCarryOverDays: _cap, ...older } = noCap
  assert.deepEqual(annualLeaveDefaultsWriteFields(older, null), { ok: true, set: { annualLeaveDefaults: older }, message: null })
})

test('P13: a locked company says why; a second trial company does not open', () => {
  assert.deepEqual(trialAccessBlocked(null), { blocked: false, message: null })
  assert.equal(trialAccessBlocked({ accessBlocked: true, accessBlockedMessage: 'Locked.' }).message, 'Locked.')
  const memberships = [
    { organizationId: 'NEW', isTrial: true, createdAt: '2026-12-02' },
    { organizationId: 'OLD', isTrial: true, createdAt: '2026-12-01' },
    { organizationId: 'UNDATED', isTrial: true, createdAt: null },
  ]
  const ask = (organizationId: string, orgData: Record<string, unknown> = { isTrial: true }) => trialLoginBlockMessage({ organizationId, orgData, memberships })
  assert.deepEqual([ask('OLD'), ask('NEW'), ask('UNDATED'), ask('NEW', { isTrial: false })], [null, TRIAL_BLOCKED_LOGIN_MESSAGE, TRIAL_BLOCKED_LOGIN_MESSAGE, null])
  assert.equal(trialLoginBlockMessage({ organizationId: 'NEW', orgData: { isTrial: true }, memberships, membershipsComplete: false }), null)
})
