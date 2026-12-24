/**
 * Cross-platform contract cases for the words moved from web for Android (P664, P634, P636, P586, P153). `ruleCallCases`
 * adds them; iOS and Android run each through the packed script.
 */
import {
  deadlineDependants,
  deadlineFormOverNewer,
  deadlineFormValues,
  deadlineHistoryLines,
  deadlineStampText,
  deadlineStatusLabel,
  leaveDecisionPeerNotices,
  paymentRunGlanceLines,
  paymentRunScheduleRows,
  taskSearch,
} from '.'
import { deadlineSample } from './deadlinesAndTasks.samples'

type Case = { function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }

export function leaveDeadlineTaskWordsCases(): Case[] {
  const out: Case[] = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const call = (fn: string, name: string, args: unknown[], rule: (...args: never[]) => unknown) => {
    const plain = json(args) as unknown[]
    out.push({ function: fn, name, ...(plain.length === 1 ? { input: plain[0] } : { input: null, args: plain }), expected: json(rule(...(plain as never[])) ?? null) })
  }
  const London = 'Europe/London'

  // P664 §13: the person's other line managers after a leave decision.
  const manager = (id: string, isActive = true) => ({ id, email: `${id}@x.test`, isActive, passwordSet: true, role: 'manager', manager: true })
  const jo = { id: 'u-jo', email: 'jo@x.test', isActive: true, passwordSet: true, role: 'operative', operativeMode: true, assignedManagerUserIds: ['m-pat', 'm-kim', 'm-gone'] }
  const leave = {
    kind: 'approved', holidayId: 'H-1', subject: { id: 'u-jo' }, subjectName: 'Jo Smith', decider: { id: 'm-pat' }, decidedByName: 'Pat Lee',
    startDayKey: '2026-09-08', endDayKey: '2026-09-08', timeSlot: 'FULL DAY', roster: [jo, manager('m-pat'), manager('m-kim'), manager('m-gone', false)],
  }
  for (const [name, over] of [
    ['approved, one whole day in September', {}],
    ['declined, several days', { kind: 'declined', startDayKey: '2026-12-21', endDayKey: '2027-01-04' }],
    ['a cancellation accepted, a morning', { kind: 'cancellationApproved', timeSlot: 'AM' }],
    ['a cancellation refused', { kind: 'cancellationDeclined' }],
    ['decided by an admin: both line managers', { decider: { id: 'a-ann' }, decidedByName: 'Ann Admin' }],
    ['no name for the decider', { decidedByName: '' }],
    ['no day: nobody', { startDayKey: '' }],
  ] as const) call('leaveDecisionPeerNotices', name, [{ ...leave, ...over }], leaveDecisionPeerNotices)

  // P634 §23: a deadline's history and what waits on it.
  const blank = { dueMs: null, fromMs: null, toMs: null, reason: null, progress: null, status: null, note: null, completedOnMs: null, assignedTo: null, name: null }
  const change = (id: string, type: string, over: Record<string, unknown> = {}) => ({ ...blank, id, type, atMs: Date.UTC(2026, 8, 1, 23, 5), author: 'Pat Lee', ...over }) as never
  const [first, next] = [Date.UTC(2026, 10, 27), Date.UTC(2026, 10, 30)]
  const history = [
    change('H-9', 'siteAuditAttached', { name: 'Snagging' }), change('H-8', 'fileAttached', { name: 'plan.pdf' }), change('H-7', 'note', { note: 'Reopened at 50%' }),
    change('H-6', 'completed', { completedOnMs: next }), change('H-5', 'status', { status: 'inProgress' }), change('H-4', 'progress', { progress: 50 }),
    change('H-3', 'rescheduled', { fromMs: first, toMs: next, reason: 'Weather' }), change('H-3b', 'rescheduled', { toMs: next, reason: 'Access' }),
    change('H-2', 'assigned', { assignedTo: 'Sam Lee, Al Fox' }), change('H-1', 'created', { dueMs: first }), change('H-0', 'created'),
  ]
  call('deadlineHistoryLines', 'every kind of line', [{ history }, London], deadlineHistoryLines)
  call('deadlineHistoryLines', 'the company’s day and clock', [{ history: history.slice(3, 4) }, 'America/New_York'], deadlineHistoryLines)
  call('deadlineHistoryLines', 'no history', [{ history: [] }, London], deadlineHistoryLines)
  call('deadlineStampText', 'a stamp', [Date.UTC(2026, 6, 1, 23, 5), London], deadlineStampText)
  for (const status of ['blocked', 'something else']) call('deadlineStatusLabel', status, [status], deadlineStatusLabel)
  const waiting = [deadlineSample({ id: 'B', title: 'Second fix', dependsOn: ['A'], dueMs: first }), deadlineSample({ id: 'C', title: 'Testing', dependsOn: ['a'], dueMs: null })]
  call('deadlineDependants', 'two wait on it, one with no due date', [waiting, 'A', London], deadlineDependants)
  call('deadlineDependants', 'one', [waiting.slice(0, 1), 'A', London], deadlineDependants)
  call('deadlineDependants', 'none', [waiting, 'B', London], deadlineDependants)

  // P636 §23: the deadline form when somebody else saved it meanwhile.
  const opened = deadlineSample()
  const typed = { ...deadlineFormValues(opened, { nowMs: 0, timeZone: London }), title: 'Mine' }
  const newer = { ...opened, title: 'Theirs', dueMs: next, dueDayKey: '2026-11-30' }
  call('deadlineFormValues', 'a stored deadline', [opened, { nowMs: first, timeZone: London }], deadlineFormValues)
  call('deadlineFormValues', 'a new one opens on the company’s today', [null, { nowMs: Date.UTC(2026, 6, 1, 23, 30), timeZone: London }], deadlineFormValues)
  for (const [name, over] of [
    ['both changed the title, only they moved the date', {}],
    ['nothing in common', { newer: { ...opened, detail: 'Risers only' } }],
    ['a new deadline already saved', { opened: null }],
    ['deleted meanwhile', { newer: null }],
  ] as const) call('deadlineFormOverNewer', name, [{ opened, typed, newer, timeZone: London, ...over }], deadlineFormOverNewer)

  // P586 §4: "At a glance" on the payment run settings.
  const runs = {
    paymentRunMode: 'date_ranges', paymentDateMode: 'specific_dates', recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday', recurringPaymentDay: 'friday',
    paymentRunDateRanges: [{ startDay: 1, endDay: 15 }, { startDay: 16, endDay: 31 }], paymentDates: ['20', '5'],
  }
  for (const [name, over] of [
    ['two runs a month', {}],
    ['the second not set', { paymentRunDateRanges: [{ startDay: 1, endDay: 15 }, { startDay: 0, endDay: 0 }], paymentDates: ['20'] }],
    ['weekly, paid on a weekday', { paymentRunMode: 'recurring_timeframe', paymentDateMode: 'recurring_date' }],
    ['weekly, paid on dates', { paymentRunMode: 'recurring_timeframe' }],
    ['weekly, no dates', { paymentRunMode: 'recurring_timeframe', paymentDates: [] }],
    ['a run into the next month', { paymentRunDateRanges: [{ startDay: 1, endDay: 25 }, { startDay: 26, endDay: 2 }] }],
  ] as const) {
    call('paymentRunGlanceLines', name, [{ ...runs, ...over }], paymentRunGlanceLines)
    call('paymentRunScheduleRows', name, [{ ...runs, ...over }], paymentRunScheduleRows)
  }

  // P153 §34: the task list's search box.
  const tasks = [
    { id: 'T1', title: 'Fit sockets', details: 'Second floor', jobNumber: 'C123', siteName: 'Station Rd', assigneeNames: ['Pat Lee'] },
    { id: 'T2', title: 'Ring Pat', details: null, jobNumber: 'S9', siteName: 'Mill Lane', assigneeNames: [] },
    { id: 'T3', title: 'Order cable' },
  ]
  for (const [name, query] of [['a title or a person', ' PAT '], ['the job’s number', 'c12'], ['the site', 'mill'], ['the details', 'floor'], ['nothing typed', ' '], ['nothing found', 'zz']] as const) call('taskSearch', name, [tasks, query], taskSearch)
  return out
}
