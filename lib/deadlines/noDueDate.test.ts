/** Rulebook 1.164.0 §23 (owner, 24 Dec): a deadline stored with no due date stays without one, on screen and in a save. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deadlineList, dueDayKey } from '@/lib/canonical'
import { parseDeadline, serializeDeadline } from './codec.ts'
import { deadlinesFromRows } from './deadlineSaver.ts'
import { deadlineToDocument } from './document.ts'
import { deadlineFormChange, deadlineFormValues } from './editForm.ts'
import { daysRemaining, deadlineView, historyLines, rescheduleDeadline, setDeadlineProgress } from './logic.ts'
import type { Deadline } from './types.ts'

const NOW = new Date('2026-06-11T11:00:00Z')
const BY = { author: 'Pat Lee', atMs: NOW.getTime(), newIds: ['H-1', 'H-2'] }

function loaded(row: Record<string, unknown> = {}): Deadline {
  const item = parseDeadline({ id: 'D-1', title: 'To be agreed', status: 'inProgress', progress: 0.2, ...row }, 'JOB-1')
  assert.ok(item)
  return item
}

test('it loads with no due date, whether the field is missing or null, and reads "No due date"', () => {
  for (const row of [{}, { due: null }]) {
    const item = loaded(row)
    assert.equal(item.due, null)
    assert.equal(deadlineView(item, NOW).dueText, 'No due date')
    assert.equal(daysRemaining(item, NOW), 0)
    const list = deadlineList({ items: [deadlineToDocument(item)], nowMs: NOW.getTime(), timeZone: 'Europe/London' })
    assert.deepEqual([list.groups[0].id, list.groups[0].rows[0].dayText, list.timeline.rows.length], ['later', '', 0])
  }
})

test('saving something else about it never writes a due date', () => {
  const item = loaded()
  assert.equal(serializeDeadline(item).due, null)
  assert.equal(serializeDeadline(setDeadlineProgress(item, 50, 'Pat Lee', NOW)).due, null)
})

test('the edit form is saved with the due date left empty (1.187.0), never as today; one that has a date still needs one', () => {
  const item = loaded()
  const values = deadlineFormValues(item)
  assert.equal(values.due, '')
  const change = (due: string, opened: Deadline | null = item) =>
    deadlineFormChange({ id: 'D-1', opened, values: { ...values, due }, people: [], audits: [], contextKind: 'Project', pickedFileName: null, by: BY })
  const kept = change('')(item)
  assert.deepEqual([kept.due, serializeDeadline(kept).due], [null, null])
  const dated = loaded({ due: new Date('2026-06-20T11:00:00Z') })
  assert.throws(() => change('', dated)(dated), /due date/i)
  assert.throws(() => change('', null)(null), /due date/i)
  assert.equal(dueDayKey(change('2026-06-20')(item).due, 'Europe/London'), '2026-06-20')
})

test('Reschedule sets a first due date, and its history line invents no earlier one', () => {
  const moved = rescheduleDeadline(loaded(), new Date('2026-06-20T11:00:00Z'), 'Access', 'Pat Lee', NOW)
  assert.ok(moved?.due)
  const line = moved.history[0]
  assert.deepEqual(line.kind.type === 'rescheduled' ? [line.kind.from, line.kind.reason] : null, [null, 'Access'])
  assert.equal(historyLines(moved)[0].text, 'Moved → 20 Jun · Access')
  const again = parseDeadline(serializeDeadline(moved), 'JOB-1')
  assert.equal(again && historyLines(again)[0].text, 'Moved → 20 Jun · Access')
})

test('a stored list puts it last', () => {
  const rows = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B', due: new Date('2026-07-01T11:00:00Z') }, { id: 'c', title: 'C', due: new Date('2026-06-20T11:00:00Z') }]
  assert.deepEqual(deadlinesFromRows(rows, 'JOB-1').map((row) => row.id), ['c', 'b', 'a'])
})
