import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deadlineFormChangedMessage, deadlineFormOverNewer, deadlineFormValues } from './editForm.ts'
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
  const { values, both } = deadlineFormOverNewer(base, typed, newer)
  assert.deepEqual(values, { ...typed, title: 'Mine', detail: 'Risers only', locations: ['Roof', 'Ground'], due: '2026-07-09', people: ['u-sam', 'u-ann'], critical: true })
  // Both picked the same people, in another order: no clash.
  assert.deepEqual(both, ['title'])
})

test('a new deadline already on the list keeps everything typed', () => {
  const typed: DeadlineFormValues = { ...deadlineFormValues(base), title: 'Mine' }
  assert.deepEqual(deadlineFormOverNewer(null, typed, base), { values: typed, both: ['title'] })
})

test('the message says what happened and names what both changed', () => {
  assert.match(deadlineFormChangedMessage([]), /^Not saved yet: somebody else changed this deadline.*then save again\.$/)
  assert.doesNotMatch(deadlineFormChangedMessage([]), /both/)
  assert.match(deadlineFormChangedMessage(['title', 'due date']), /You both changed: title, due date\. Yours is shown, and saving again replaces theirs\./)
})
