import assert from 'node:assert/strict'
import test from 'node:test'
import { deadlineDependants, deadlineHistoryLines, deadlineMovedNote, deadlineShortDayText, deadlineStampText, dueDayKey } from './index'
import { deadlineSample } from './deadlinesAndTasks.samples'
import { parseDeadlineItem, type DeadlineChangeDocument } from './workDocumentReaders'

// P634: the words of a deadline's history and of the deadlines that wait on it, as web wrote them.

const LONDON = 'Europe/London'
const AT = Date.UTC(2026, 6, 1, 23, 5)
const change = (over: Partial<DeadlineChangeDocument> & { type: string }): DeadlineChangeDocument => ({
  id: 'H1', atMs: AT, author: 'Pat Lee', dueMs: null, fromMs: null, toMs: null, reason: null, progress: null, status: null, note: null,
  completedOnMs: null, assignedTo: null, name: null, ...over,
})
const lines = (changes: DeadlineChangeDocument[], timeZone = LONDON) => deadlineHistoryLines(deadlineSample({ history: changes }), timeZone)

/** Web `historyLine` and `formatStamp` before this rule, on the row as web read it (`deadlineChangeFromDocument`). */
function before(row: DeadlineChangeDocument, timeZone: string) {
  const at = new Date(row.atMs!)
  const when = (ms: number | null) => (ms != null ? new Date(ms) : at)
  const formatDay = (date: Date) => deadlineShortDayText(dueDayKey(date, timeZone))
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at)
  const labels: Record<string, string> = { notStarted: 'Not started', inProgress: 'In progress', blocked: 'Blocked', complete: 'Complete' }
  const text = () => {
    switch (row.type) {
      case 'created': return row.dueMs != null ? `Created, due ${formatDay(new Date(row.dueMs))}` : 'Created'
      case 'rescheduled': {
        const note = deadlineMovedNote(row.fromMs != null ? new Date(row.fromMs) : null, when(row.toMs), timeZone)
        return `${note || 'Moved'} → ${formatDay(when(row.toMs))} · ${row.reason ?? ''}`
      }
      case 'progress': return `Progress updated to ${row.progress ?? 0}%`
      case 'status': return `Marked ${(labels[row.status ?? ''] ?? 'Not started').toLowerCase()}`
      case 'completed': return `Completed on ${formatDay(when(row.completedOnMs))}`
      case 'assigned': return `Assigned to ${row.assignedTo ?? ''}`
      case 'fileAttached': return `Attached file · ${row.name ?? 'File'}`
      case 'siteAuditAttached': return `Attached site audit · ${row.name ?? 'Site audit'}`
      default: return row.note ?? ''
    }
  }
  return { id: row.id, text: text(), stamp: `${row.author} · ${formatDay(at)}, ${clock}` }
}

test('P634: every kind of line reads as web wrote it, in every month and three zones', () => {
  let compared = 0
  for (const timeZone of [LONDON, 'America/New_York', 'Australia/Sydney']) {
    for (let month = 0; month < 12; month += 1) {
      const atMs = Date.UTC(2026, month, 1, 0, 5)
      const [from, to] = [Date.UTC(2026, month, 3, 23), Date.UTC(2026, month, 9, 23)]
      const rows = [
        change({ type: 'created', atMs, dueMs: to }), change({ type: 'created', atMs }),
        change({ type: 'rescheduled', atMs, fromMs: from, toMs: to, reason: 'Weather — road closed' }),
        change({ type: 'rescheduled', atMs, fromMs: to, toMs: from, reason: 'Labour' }),
        change({ type: 'rescheduled', atMs, toMs: to, reason: 'Access' }), change({ type: 'rescheduled', atMs, fromMs: from }),
        change({ type: 'rescheduled', atMs, fromMs: from, toMs: from, reason: 'Access' }),
        change({ type: 'progress', atMs, progress: 75 }), change({ type: 'progress', atMs }),
        change({ type: 'status', atMs, status: 'inProgress' }), change({ type: 'status', atMs }), change({ type: 'status', atMs, status: 'other' as never }),
        change({ type: 'note', atMs, note: 'Reopened at 50%' }), change({ type: 'unknown', atMs }),
        change({ type: 'completed', atMs, completedOnMs: to }), change({ type: 'completed', atMs }),
        change({ type: 'assigned', atMs, assignedTo: 'Sam Lee, Al Fox' }), change({ type: 'fileAttached', atMs, name: 'plan.pdf' }),
        change({ type: 'fileAttached', atMs }), change({ type: 'siteAuditAttached', atMs, name: 'Snagging' }), change({ type: 'siteAuditAttached', atMs, author: '' }),
      ]
      assert.deepEqual(lines(rows, timeZone), rows.map((row) => before(row, timeZone)))
      compared += rows.length
    }
  }
  assert.equal(compared, 3 * 12 * 21)
})

test('P634: what happened, who and when, on the organisation clock', () => {
  assert.deepEqual(lines([change({ type: 'rescheduled', fromMs: Date.UTC(2026, 10, 27), toMs: Date.UTC(2026, 10, 30), reason: 'Weather' })]), [
    { id: 'H1', text: 'Moved 3 days from 27 Nov → 30 Nov · Weather', stamp: 'Pat Lee · 2 Jul, 00:05' },
  ])
  assert.equal(deadlineStampText(AT, 'America/New_York'), '1 Jul, 19:05')
  assert.deepEqual([deadlineStampText(null), deadlineHistoryLines(null)], ['', []])
})

test('P634: a deadline as stored gives its lines, newest first', () => {
  const at = (iso: string) => ({ seconds: Date.parse(iso) / 1000, nanoseconds: 0 })
  const item = parseDeadlineItem({ id: 'D1', title: 'First fix', history: [{ id: 'b', type: 'completed', at: at('2026-12-02T09:00:00Z'), author: 'Al Fox' }, { id: 'a', type: 'created', at: at('2026-12-01T09:00:00Z'), author: 'Pat Lee' }] })
  assert.deepEqual(deadlineHistoryLines(item, LONDON).map((line) => line.text), ['Completed on 2 Dec', 'Created'])
})

test('P634: the deadlines that wait on one, and the words above and below them', () => {
  const items = [
    deadlineSample({ id: 'A', title: 'First fix' }),
    deadlineSample({ id: 'B', title: 'Second fix', dependsOn: ['A'], dueMs: Date.UTC(2026, 10, 27) }),
    deadlineSample({ id: 'C', title: 'Testing', dependsOn: ['X', 'a'], dueMs: null }),
  ]
  assert.deepEqual(deadlineDependants(items, 'A', LONDON), {
    heading: '2 deadlines depend on this',
    rows: [{ id: 'B', text: '· Second fix — currently due 27 Nov' }, { id: 'C', text: '· Testing — no due date' }],
    note: 'They are not moved automatically. Review them after saving.',
  })
  assert.equal(deadlineDependants(items.slice(0, 2), 'A', LONDON).heading, '1 deadline depends on this')
  for (const none of [deadlineDependants(items, 'B', LONDON), deadlineDependants(null, 'A'), deadlineDependants(items, ' ')]) assert.deepEqual(none, { heading: '', rows: [], note: '' })
})
