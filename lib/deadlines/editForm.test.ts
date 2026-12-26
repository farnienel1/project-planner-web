import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deadlineFormChange, deadlineFormKept, deadlineFormOverNewer, deadlineFormValues } from './editForm.ts'
import type { DeadlineFormValues } from './editForm.ts'
import type { Deadline } from './types.ts'

const base: Deadline = {
  id: 'D1', title: 'First fix', location: 'Ground', locations: ['Ground', 'Roof'], trade: 'General', detail: null, start: null,
  due: new Date('2026-07-01T23:00:00Z'), completedAt: null, assignees: ['Sam Lee'], assigneeUserIds: ['u-sam'], company: null,
  status: 'inProgress', progress: 0.25, isCritical: false, dependsOn: [], blockedReason: null, reminderDaysBefore: 2, originalDue: null,
  history: [], contextKind: 'Project', projectId: 'JOB-1', createdByUserId: 'user-1', fileURL: null, fileName: null, siteAuditId: null,
  siteAuditTitle: null,
}

test('the form opens with the deadline, or empty from today with the reminder on', () => {
  assert.deepEqual(deadlineFormValues(base), {
    title: 'First fix', detail: '', locations: ['Ground', 'Roof'], trade: 'General', start: null, due: '2026-07-02', people: ['u-sam'],
    critical: false, reminder: true, auditId: '',
  })
  const empty = deadlineFormValues(null)
  assert.equal(empty.start, empty.due)
  assert.deepEqual([empty.title, empty.trade, empty.reminder, empty.people], ['', 'General', true, []])
})

test('a field not touched takes the newer value, a field typed in stays, and only a real clash is named', () => {
  const typed: DeadlineFormValues = { ...deadlineFormValues(base), title: 'Mine', critical: true, people: ['u-sam', 'u-ann'] }
  const newer: Deadline = {
    ...base, title: 'Theirs', detail: 'Risers only', locations: ['Roof', 'Ground'], due: new Date('2026-07-08T23:00:00Z'),
    assigneeUserIds: ['u-ann', 'u-sam'], isCritical: false,
  }
  const { form, both } = deadlineFormOverNewer(base, typed, newer)
  assert.deepEqual(form, { ...typed, title: 'Mine', detail: 'Risers only', locations: ['Roof', 'Ground'], due: '2026-07-09', people: ['u-sam', 'u-ann'], critical: true })
  // Both picked the same people, in another order: no clash.
  assert.deepEqual(both, ['title'])
})

test('a new deadline already on the list keeps everything typed', () => {
  const typed: DeadlineFormValues = { ...deadlineFormValues(base), title: 'Mine' }
  const { form, both, message } = deadlineFormOverNewer(null, typed, base)
  assert.deepEqual([form, both], [typed, ['title']])
  assert.match(message, /You both changed: title\. Yours is shown/)
})

test('P793: the page passes the picked file, so one they attached meanwhile is not replaced without a word', () => {
  const typed = deadlineFormValues(base)
  const newer: Deadline = { ...base, fileName: 'theirs.pdf', fileURL: 'orgs/o/deadlines/theirs.pdf' }
  assert.match(deadlineFormOverNewer(base, typed, newer, { name: 'mine.pdf', url: 'orgs/o/deadlines/mine.pdf' }).message, /You both changed: file\. Yours is shown, and saving again replaces theirs\./)
  assert.doesNotMatch(deadlineFormOverNewer(base, typed, newer, null).message, /You both changed/)
})

test('39, 40: an edit keeps a person who was deactivated and a site audit that cannot be found, until they are taken off', () => {
  // Kim is no longer offered; the audit is not in the list this person sees. Sam's id is stored in capitals.
  const stored: Deadline = {
    ...base, assignees: ['Sam Lee', 'Kim Ash'], assigneeUserIds: ['U-SAM', 'u-kim'], siteAuditId: 'A-9', siteAuditTitle: 'Weekly audit',
  }
  const people = [{ id: 'u-ann', name: 'Ann Fox' }, { id: 'u-sam', name: 'Sam Lee' }]
  const edit = (over: Partial<DeadlineFormValues>, newer: Deadline = stored) =>
    deadlineFormChange({
      id: 'D1', opened: stored, values: { ...deadlineFormValues(stored), ...over }, people, audits: [], contextKind: 'Project',
      pickedFileName: null, by: { author: 'Ann', atMs: 0, newIds: ['1', '2', '3'] },
    })(newer)
  const titled = edit({ title: 'Second fix' })
  assert.deepEqual([titled.assigneeUserIds, titled.assignees], [['U-SAM', 'u-kim'], ['Sam Lee', 'Kim Ash']])
  assert.deepEqual([titled.siteAuditId, titled.siteAuditTitle], ['A-9', 'Weekly audit'])
  assert.deepEqual(titled.history, [])
  const off = edit({ people: ['U-SAM'], auditId: '' })
  assert.deepEqual([off.assigneeUserIds, off.siteAuditId], [['U-SAM'], null])
  // A colleague has put somebody else on it meanwhile, who is not offered here either.
  const theirs = { ...stored, assignees: [...stored.assignees, 'Jo Reed'], assigneeUserIds: [...stored.assigneeUserIds, 'u-jo'] }
  assert.deepEqual(edit({ title: 'Second fix' }, theirs).assignees, ['Sam Lee', 'Kim Ash', 'Jo Reed'])
  assert.deepEqual(deadlineFormKept(stored, people, []), {
    people: [{ id: 'u-kim', name: 'Kim Ash', subtitle: 'Already on this deadline', isLive: false }],
    audit: { id: 'A-9', title: 'Weekly audit' },
  })
})
