import assert from 'node:assert/strict'
import test from 'node:test'
import { dayKeyInZone } from '../orgTime/zoneTime'
import { DEADLINE_FORM_DELETED_MESSAGE, deadlineFloors, deadlineFormOverNewer, deadlineFormValues, type DeadlineFormValues } from './index'
import { deadlineSample } from './deadlinesAndTasks.samples'
import type { DeadlineItemDocument } from './workDocumentReaders'

// P636: the deadline form when somebody else saved the deadline meanwhile, as web decided it (`lib/deadlines/editForm.ts`).

const LONDON = 'Europe/London'
const FIELD_NAMES: Record<keyof DeadlineFormValues, string> = {
  title: 'title', detail: 'details', locations: 'floors', trade: 'trade', start: 'start date', due: 'due date', people: 'people',
  critical: 'critical path', reminder: 'reminder', auditId: 'site audit',
}

/** Web's own code before this rule. */
function oldValues(item: DeadlineItemDocument, timeZone: string): DeadlineFormValues {
  const day = (ms: number) => dayKeyInZone(new Date(ms), timeZone)
  return {
    title: item.title || '', detail: item.detail || '', locations: deadlineFloors(item), trade: item.trade || 'General',
    start: item.startMs != null ? day(item.startMs) : null, due: item.dueMs != null ? day(item.dueMs) : '', people: item.assigneeUserIds || [],
    critical: item.isCritical || false, reminder: item.reminderDaysBefore != null, auditId: item.siteAuditId || '',
  }
}
function oldOverNewer(opened: DeadlineItemDocument | null, typed: DeadlineFormValues, newer: DeadlineItemDocument, timeZone: string) {
  const same = (field: string, a: unknown, b: unknown) => {
    const text = (value: unknown) => JSON.stringify(field === 'people' && Array.isArray(value) ? [...value].sort() : value)
    return text(a) === text(b)
  }
  const was = opened ? oldValues(opened, timeZone) : null
  const now = oldValues(newer, timeZone)
  const values: Record<string, unknown> = { ...typed }
  const both: string[] = []
  for (const field of Object.keys(FIELD_NAMES) as (keyof DeadlineFormValues)[]) {
    if (was && same(field, typed[field], was[field])) values[field] = now[field]
    else if (!same(field, typed[field], now[field]) && (!was || !same(field, was[field], now[field]))) both.push(FIELD_NAMES[field])
  }
  const clash = both.length > 0 ? ` You both changed: ${both.join(', ')}. Yours is shown, and saving again replaces theirs.` : ''
  return {
    form: values,
    both,
    message: `Not saved yet: somebody else changed this deadline while you had it open. The form now shows their changes and keeps yours.${clash} Check it, then save again.`,
  }
}

const base = deadlineSample({ location: 'Ground', locations: ['Ground', 'Roof'], assigneeUserIds: ['u-sam', 'u-al'], siteAuditId: null })
const day = (text: string) => Date.parse(`${text}T00:00:00Z`)
/** One other value per field, stored; two sides picking the same one or different ones. */
const STORED: Array<Partial<DeadlineItemDocument>> = [
  { title: 'Theirs' }, { detail: 'Risers only' }, { locations: ['Roof', 'Ground'], location: 'Roof' }, { trade: 'Electrical' }, { startMs: day('2026-12-02') }, { startMs: null },
  { dueMs: day('2027-01-08') }, { dueMs: null }, { assigneeUserIds: ['u-al', 'u-sam'] }, { assigneeUserIds: ['u-ann'] }, { isCritical: !base.isCritical },
  { reminderDaysBefore: base.reminderDaysBefore == null ? 2 : null }, { siteAuditId: 'SA-1' },
]
const TYPED: Array<Partial<DeadlineFormValues>> = [
  {}, { title: 'Mine' }, { title: 'Theirs' }, { detail: 'All floors' }, { locations: ['Roof', 'Ground'] }, { locations: [] }, { trade: 'Plumbing & Gas' }, { trade: 'Electrical' },
  { start: null }, { start: '2026-12-02' }, { due: '2027-01-09' }, { due: '2027-01-08' }, { people: ['u-ann'] }, { people: ['u-al', 'u-sam', 'u-ann'] }, { critical: !base.isCritical },
  { reminder: base.reminderDaysBefore == null }, { auditId: 'SA-2' }, { auditId: 'SA-1' },
]

test('P636: the same form, fields and words as web’s own code, for every pair of changes', () => {
  let compared = 0
  for (const timeZone of [LONDON, 'America/New_York']) {
    for (const first of STORED) {
      for (const second of STORED) {
        const newer = { ...base, ...first, ...second }
        for (const mine of TYPED) {
          for (const more of [{}, { title: 'Mine too', critical: true }]) {
            for (const opened of [base, null]) {
              const typed = { ...oldValues(base, timeZone), ...mine, ...more }
              assert.deepEqual(deadlineFormOverNewer({ opened, typed, newer, timeZone }), oldOverNewer(opened, typed, newer, timeZone))
              compared += 1
            }
          }
        }
      }
    }
  }
  assert.equal(compared, 2 * STORED.length ** 2 * TYPED.length * 2 * 2)
})

test('P636: an untouched field takes theirs, a typed one stays, and only a real clash is named', () => {
  const opened = deadlineFormValues(base, { nowMs: 0, timeZone: LONDON })
  const newer = { ...base, title: 'Theirs', detail: 'Risers only', assigneeUserIds: ['u-al', 'u-sam', 'u-ann'] }
  const result = deadlineFormOverNewer({ opened: base, typed: { ...opened, title: 'Mine', people: ['u-ann', 'u-sam', 'u-al'] }, newer, timeZone: LONDON })
  assert.deepEqual(result.form, { ...opened, title: 'Mine', detail: 'Risers only', people: ['u-ann', 'u-sam', 'u-al'] })
  assert.deepEqual(result.both, ['title'])
  assert.match(result.message, /You both changed: title\. Yours is shown/)
})

test('P636: a field an app leaves out of its JSON is an empty one, not a change', () => {
  const opened = deadlineFormValues({ ...base, startMs: null }, { nowMs: 0, timeZone: LONDON })
  const { start, ...typed } = opened
  assert.equal(start, null)
  const newer = { ...base, startMs: Date.UTC(2026, 10, 20, 12) }
  const result = deadlineFormOverNewer({ opened: { ...base, startMs: null }, typed: { ...typed, title: 'Mine' } as never, newer, timeZone: LONDON })
  assert.equal(result.form.start, '2026-11-20')
  assert.deepEqual(result.both, [])
})

test('P636: deleted meanwhile: what was typed stays and the form says it cannot be saved', () => {
  const typed = { ...deadlineFormValues(base, { nowMs: 0, timeZone: LONDON }), title: 'Mine' }
  assert.deepEqual(deadlineFormOverNewer({ opened: base, typed, newer: null, timeZone: LONDON }), { form: typed, both: [], message: DEADLINE_FORM_DELETED_MESSAGE })
})

test('a new deadline opens on today, the organisation’s day, with the reminder on', () => {
  const values = deadlineFormValues(null, { nowMs: Date.UTC(2026, 6, 1, 23, 30), timeZone: LONDON })
  assert.deepEqual(values, { title: '', detail: '', locations: [], trade: 'General', start: '2026-07-02', due: '2026-07-02', people: [], critical: false, reminder: true, auditId: '' })
})
