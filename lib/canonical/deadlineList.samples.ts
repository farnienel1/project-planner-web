/**
 * Fixtures for the deadline list rules (`deadlineList.ts`): deadlines as `parseDeadlineItem` gives them, placed around
 * a "now" so the same set can be read in several zones and on clock-change days.
 */

import {
  deadlineCard,
  deadlineEmptyText,
  deadlineFiltersActive,
  deadlineFloors,
  deadlineItemDisplay,
  deadlineList,
  deadlineLocationOptions,
  deadlineResponsibleOptions,
  deadlineShortDayText,
  deadlineTimeline,
  deadlineFormTrades,
  deadlineTradeOptions,
  filterDeadlines,
  groupDeadlines,
  sortDeadlines,
} from './deadlineList'
import type { DeadlineChangeDocument, DeadlineItemDocument } from './workDocumentReaders'

const HOUR = 3_600_000
const DAY = 24 * HOUR

const NO_CHANGE = {
  dueMs: null,
  fromMs: null,
  toMs: null,
  reason: null,
  progress: null,
  status: null,
  note: null,
  completedOnMs: null,
  assignedTo: null,
  name: null,
}

function change(id: string, type: string, atMs: number, over: Partial<DeadlineChangeDocument> = {}): DeadlineChangeDocument {
  return { ...NO_CHANGE, id, atMs, author: 'Pat Jones', type, ...over } as DeadlineChangeDocument
}

function item(id: string, title: string, dueMs: number | null, over: Partial<DeadlineItemDocument> = {}): DeadlineItemDocument {
  return {
    id,
    title,
    location: null,
    locations: [],
    trade: null,
    detail: null,
    startMs: null,
    startDayKey: null,
    dueMs,
    dueDayKey: null,
    completedAtMs: null,
    assignees: [],
    assigneeUserIds: [],
    company: null,
    status: 'notStarted',
    progress: 0,
    isCritical: false,
    dependsOn: [],
    blockedReason: null,
    reminderDaysBefore: null,
    originalDueMs: null,
    history: [],
    contextKind: 'Project',
    projectId: 'job-1',
    createdByUserId: 'u-pat',
    fileURL: null,
    fileName: null,
    siteAuditId: null,
    siteAuditTitle: null,
    ...over,
  } as DeadlineItemDocument
}

/** Twenty-one deadlines with a due date: every group, tab, floor shape and way of naming who is responsible. */
export function deadlineListSample(nowMs: number): DeadlineItemDocument[] {
  const at = (days: number, hours = 0) => nowMs + days * DAY + hours * HOUR
  const moved = (id: string, days: number) => change(id, 'rescheduled', at(-1), { fromMs: at(days), toMs: at(days + 1), reason: 'Access' })
  return [
    item('a', 'Fit-out', at(1, 10), { location: 'Ground Floor', locations: ['Ground Floor'], trade: 'Electrical', startMs: at(-10), assignees: ['Sam Lee', 'Pat Jones'], assigneeUserIds: ['U-SAM', 'u-pat'], company: 'Volt Ltd', status: 'inProgress', progress: 0.25, isCritical: true }),
    // Sam again, under an older id.
    item('b', 'First fix', at(5), { location: '1st Floor', locations: ['1st Floor', 'Roof'], trade: 'Plumbing & Gas', assignees: ['Sam Lee'], assigneeUserIds: ['u-sam-old'], status: 'inProgress', progress: 0.9 }),
    item('c', 'Steel frame', at(-2), { location: 'ground floor ', locations: ['ground floor ', '  '], trade: 'Steel Fixing', assignees: ['pat jones'], assigneeUserIds: ['U-PAT'], status: 'blocked', blockedReason: 'Crane down', progress: 0.5, originalDueMs: at(-5), history: [change('c0', 'created', at(-30), { dueMs: at(-5) }), moved('c1', -5), moved('c2', -4)] }),
    item('d', 'Handover', at(9)),
    item('e', 'Demolition', at(-3), { location: 'Basement', locations: ['Basement'], trade: 'Demolition', assignees: ['Ada North'], assigneeUserIds: ['u-ada'], status: 'complete', progress: 1, completedAtMs: at(-3, -1) }),
    item('f', 'Groundworks', at(-8), { location: 'External', locations: ['External'], trade: 'Groundworks', assignees: ['Ada North'], assigneeUserIds: ['u-ada'], status: 'complete', progress: 1, completedAtMs: at(-5) }),
    item('g', 'Lift shaft', at(3), { location: 'Risers', locations: ['Risers'], trade: 'General', assignees: ['Jo Ng'], assigneeUserIds: ['u-jo'], status: 'blocked', blockedReason: 'Waiting on drawings', progress: 0.1, startMs: at(-4) }),
    item('h', 'Fire stopping', at(12, 5), { location: 'Multiple Floors', locations: ['Multiple Floors'], trade: 'General', progress: 0.4 }),
    item('i', 'Roof covering', at(20), { location: 'Roof', locations: ['Roof', 'roof', 'Basement'], trade: 'Roofing', assignees: ['Bo Roof', 'Cy Slate', 'Di Tile', 'Ed Lead'], assigneeUserIds: ['u-bo', 'u-cy', 'u-di', 'u-ed'], progress: 0.05 }),
    // Fewer ids than names, so everyone on it is known by name.
    item('j', 'Inspection', at(0, 2), { location: '1st Floor', locations: ['1st Floor'], trade: 'General', assignees: ['Sam Lee', 'Jo Ng'], assigneeUserIds: ['u-sam'], isCritical: true, status: 'inProgress', progress: 0.6 }),
    item('k', 'Snagging', at(7, 1), { location: 'Kitchen', locations: ['Kitchen'], trade: 'Joinery', assignees: [' ', '  Zoë  Ash '], assigneeUserIds: ['u-x', ' '], progress: 0.2, startMs: at(-1) }),
    item('l', 'Landscaping', at(60), { location: 'External', locations: ['External'], trade: 'Groundworks', startMs: at(40), assignees: ['Ada North'], assigneeUserIds: ['u-ada'] }),
    item('m', 'Whole programme', at(45), { trade: 'General', startMs: at(-20), progress: 0.3, isCritical: true, company: 'Main Contractor' }),
    item('n', 'Survey', at(-12), { location: 'Roof', locations: ['Roof'], assignees: ['Bo Roof'], assigneeUserIds: ['u-bo'], startMs: at(-15), progress: 0.8 }),
    // The same moment as `a`; the trade in another letter case.
    item('o', 'Second fix', at(1, 10), { location: 'ground floor', locations: ['ground floor'], trade: 'electrical', assignees: ['Pat Jones'], assigneeUserIds: ['u-pat'] }),
    item('p', 'Client walk', at(2), { location: 'Kitchen', locations: [], trade: 'General', originalDueMs: at(6), assignees: ['Ada'], assigneeUserIds: ['u-ada2'], progress: 0.5, history: [change('p0', 'created', at(-6), { dueMs: at(6) }), moved('p1', 6)] }),
    item('q', 'Site set-up', at(-20), { trade: 'Plant', status: 'complete', progress: 0.9 }),
    // Behind pace, counted from the day it was added.
    item('r', 'Painting', at(10), { location: '2nd Floor', locations: ['2nd Floor'], trade: 'Painting', progress: 0.1, history: [change('r0', 'created', at(-10), { dueMs: at(10) }), change('r1', 'created', at(-1), { dueMs: at(10) })] }),
    item('s', 'Commissioning', at(1), { location: '2nd Floor', locations: ['2nd Floor'], trade: 'Electrical', assignees: ['Jo Ng'], assigneeUserIds: ['U-JO'], status: 'inProgress', progress: 0.95 }),
    item('t', 'Scaffold strike', at(4, 13), { location: 'External', locations: ['External', 'Roof'], trade: 'Scaffolding', assignees: ['Cy Slate'], assigneeUserIds: ['u-cy'], isCritical: true, originalDueMs: at(1, 13), history: [moved('t1', 1)] }),
    // Its start date is after its due date.
    item('u', 'Lift handover', at(6), { trade: 'General', startMs: at(8), progress: 0.5 }),
  ]
}

/** A deadline with no due date: the website's own copy cannot hold one, the stored list can. */
export function deadlineWithNoDueDate(over: Partial<DeadlineItemDocument> = {}): DeadlineItemDocument {
  return item('z', 'To be agreed', null, { trade: 'General', ...over })
}

/** Ordinary days, both clock-change days in each zone, and a window that crosses a clock change. */
export const DEADLINE_LIST_CASES: ReadonlyArray<{ name: string; timeZone: string; now: string }> = [
  { name: 'London, a Wednesday', timeZone: 'Europe/London', now: '2026-11-25T10:00:00.000Z' },
  { name: 'London, clocks go forward', timeZone: 'Europe/London', now: '2026-03-29T00:30:00.000Z' },
  { name: 'London, clocks go back', timeZone: 'Europe/London', now: '2026-10-25T23:30:00.000Z' },
  { name: 'Auckland, clocks go back', timeZone: 'Pacific/Auckland', now: '2026-04-04T11:30:00.000Z' },
  { name: 'Auckland, clocks go forward', timeZone: 'Pacific/Auckland', now: '2026-09-26T20:00:00.000Z' },
  { name: 'New York, clocks go forward', timeZone: 'America/New_York', now: '2026-03-08T12:00:00.000Z' },
  { name: 'New York, clocks go back', timeZone: 'America/New_York', now: '2026-11-02T03:30:00.000Z' },
]

export type DeadlineListSampleInput = {
  tab?: string
  search?: string
  trade?: string
  location?: string
  responsible?: string
  criticalOnly?: boolean
  sort?: string
  grouping?: string
}

/** Every tab, grouping and sort, and each filter on its own, together, and matching nothing. */
export const DEADLINE_LIST_INPUTS: ReadonlyArray<DeadlineListSampleInput> = [
  ...['date', 'location', 'trade', 'assignee'].map((grouping) => ({ grouping })),
  ...['critical', 'leastProgress', 'trade', 'responsible'].flatMap((sort) => [{ sort }, { sort, grouping: 'location' }]),
  ...['overdue', 'thisWeek', 'behindPace', 'completed'].map((tab) => ({ tab })),
  { search: '  ROOF ' },
  { search: 'fix' },
  { search: 'volt' },
  { search: 'pat jones' },
  { search: 'nothing like this' },
  { trade: 'Electrical' },
  { trade: 'General', grouping: 'assignee', sort: 'critical' },
  { location: 'Roof' },
  { location: 'Ground Floor', grouping: 'trade' },
  { responsible: 'id:u-sam' },
  { responsible: 'id:u-pat', sort: 'leastProgress' },
  { responsible: 'name:sam lee' },
  { responsible: 'name:zoë  ash' },
  { criticalOnly: true, grouping: 'location' },
  { tab: 'behindPace', search: 'first', trade: 'General', location: '1st Floor', responsible: 'name:jo ng', criticalOnly: true },
]

/** What the lines below read: `deadlineList`'s answer, and the website's own list before it moved here. */
export type DeadlineListLike = {
  tabs: ReadonlyArray<{ key: string; count: number }>
  summary: string
  groups: ReadonlyArray<{
    id: string
    title: string
    tone: string | null
    showFloors: boolean
    canCollapse: boolean
    rows: ReadonlyArray<{
      id: string
      view: { status: string; tone: string; dueText: string; paceText: string | null }
      edge: string | null
      done: boolean
      floors: ReadonlyArray<string>
      dayText: string
      movedText: string | null
      blockedReason: string | null
      initials: ReadonlyArray<string>
    }>
  }>
  timeline: {
    todayAt: number
    weeks: ReadonlyArray<string>
    rows: ReadonlyArray<{ id: string; whenText: string; bar: { from: number; days: number } | null; dueAt: number | null }>
    empty: { title: string; message: string } | null
  }
  empty: { title: string; message: string; actionLabel: string | null } | null
}

/** One answer as short text, so a whole set of answers can be written down and compared. */
export function deadlineListGroupsLine(list: DeadlineListLike): string {
  if (list.empty) return `empty: ${list.empty.title} | ${list.empty.message} | ${list.empty.actionLabel ?? '-'}`
  return list.groups
    .map((group) => {
      const notes = [group.tone, group.showFloors ? 'floors' : null, group.canCollapse ? 'hide' : null].filter(Boolean).join(',')
      const name = group.id === group.title ? group.id : `${group.id}=${group.title}`
      return `${name}${notes ? ` [${notes}]` : ''} ${group.rows.map((row) => row.id).join('')}`
    })
    .join(' / ')
}

export function deadlineListRowLines(list: DeadlineListLike): string[] {
  return list.groups.flatMap((group) =>
    group.rows.map((row) =>
      [row.id, row.view.status, row.view.tone, row.edge ?? '-', row.done ? 'done' : '-', row.view.dueText, row.dayText, row.floors.join(' + '), row.movedText ?? '-', row.blockedReason ?? '-', row.initials.join(' '), row.view.paceText ?? '-'].join(' | ')
    )
  )
}

export function deadlineListTimelineLines(list: DeadlineListLike): string[] {
  const { todayAt, weeks, rows, empty } = list.timeline
  return [
    `today ${todayAt} | ${weeks.join(', ')}`,
    ...rows.map((row) => `${row.id} | ${row.whenText} | ${row.bar ? `${row.bar.from}+${row.bar.days}` : '-'} | ${row.dueAt ?? '-'}`),
    ...(empty ? [`empty: ${empty.title} | ${empty.message}`] : []),
  ]
}

/** Sam under an old id and Pat in another letter case, as the users documents hold them. */
const DEADLINE_ROSTER = [
  { id: 'u-sam', email: 'sam@site.test', formerUserIds: ['u-sam-old'] },
  { id: 'u-pat', email: 'pat@site.test' },
  { id: 'u-ada', email: 'ada@site.test', sameEmailUserIds: ['u-ada2'] },
]

/** `ruleCalls` for the cross-platform contract. */
export function deadlineListCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push(json({ function: fn, name, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...(args as never[])) ?? null }))

  /** Only the fields the list reads, and only the ones a deadline has. */
  const slim = (nowMs: number, keep: string) =>
    deadlineListSample(nowMs)
      .filter((row) => keep.includes(row.id))
      .map(({ id, title, location, locations, trade, company, assignees, assigneeUserIds, status, progress, isCritical, blockedReason, startMs, dueMs, completedAtMs, originalDueMs, history }) => ({
        id, title, location, locations, trade, company, assignees, assigneeUserIds, status, progress, isCritical, blockedReason, startMs, dueMs, completedAtMs, originalDueMs,
        history: history.map(({ type, atMs }) => ({ type, atMs })),
      }))

  const [london, , , , auckland, newYork] = DEADLINE_LIST_CASES
  const base = ({ timeZone, now }: { timeZone: string; now: string }, keep: string) => ({
    items: slim(Date.parse(now), keep),
    canManage: true,
    contextKind: 'Project',
    roster: DEADLINE_ROSTER,
    nowMs: Date.parse(now),
    timeZone,
  })
  const some = base(london, 'abcegjpt')
  push('deadlineList', 'every deadline of a job, by due date', [base(london, 'abcdefghijklmnopqrstu')], deadlineList as never)
  for (const [name, input] of [
    ['by floor: two floors once under Multiple floors', { grouping: 'location' }],
    ['by trade, critical first', { grouping: 'trade', sort: 'critical' }],
    ['by who, least progress first', { grouping: 'assignee', sort: 'leastProgress' }],
    ['the Overdue tab', { tab: 'overdue' }],
    ['the Completed tab, by trade', { tab: 'completed', sort: 'trade' }],
    ['a search', { search: '  ROOF ' }],
    ['a floor and a trade', { location: 'Ground Floor', trade: 'Electrical' }],
    ['someone filed under two ids', { responsible: 'id:u-sam' }],
    ['critical path only, by responsible', { criticalOnly: true, sort: 'responsible' }],
    ['filters that match nothing', { search: 'nothing like this' }],
  ] as const) push('deadlineList', name, [{ ...some, ...input }], deadlineList as never)
  push('deadlineList', 'the clocks go forward in Auckland', [base(auckland, 'acep')], deadlineList as never)
  push('deadlineList', 'the clocks go forward in New York', [base(newYork, 'acep')], deadlineList as never)
  push('deadlineList', 'no deadlines, an operative', [{ ...some, items: [], canManage: false, contextKind: 'Small Work' }], deadlineList as never)
  push('deadlineList', 'one with no due date', [{ ...some, items: [deadlineWithNoDueDate()] }], deadlineList as never)
  // `a` and `o` are due at the same moment: as stored, `o` first. The null is a stored row with no id.
  const [a, o, f] = ['a', 'o', 'f'].map((id) => slim(some.nowMs, id)[0])
  push('deadlineList', 'stored order, with a row that could not be read', [{ ...some, items: [f, o, null, a] }], deadlineList as never)
  push('deadlineList', 'someone picked under an older id', [{ ...some, items: slim(some.nowMs, 'ab'), responsible: 'id:u-sam' }], deadlineList as never)

  const [nowMs, zone] = [some.nowMs, some.timeZone]
  for (const row of some.items) push('deadlineCard', row.title, [row, nowMs, zone], deadlineCard as never)
  for (const row of some.items.slice(0, 3)) push('deadlineItemDisplay', row.title, [row, nowMs, zone], deadlineItemDisplay as never)
  push('deadlineCard', 'moved, with no first due date to count from', [{ ...a, history: [{ type: 'rescheduled', atMs: nowMs }] }, nowMs, zone], deadlineCard as never)
  push('deadlineTradeOptions', 'once each ignoring case, by name', [[a, o, f, null, a]], deadlineTradeOptions as never)
  for (const [name, trade] of [['a new deadline', null], ['a staff trade', 'Electrician'], ['a trade that is not on the list', 'Electrical']]) push('deadlineFormTrades', String(name), [trade], deadlineFormTrades as never)
  push('deadlineLocationOptions', 'once each ignoring case', [[a, o, f, null]], deadlineLocationOptions as never)
  for (const filters of [{}, { search: '   ', trade: 'All trades', responsible: 'Everyone' }, { trade: 'Electrical' }, { criticalOnly: true }]) push('deadlineFiltersActive', JSON.stringify(filters), [filters], deadlineFiltersActive as never)
  for (const row of some.items.slice(0, 3)) push('deadlineFloors', row.title, [row], deadlineFloors as never)
  push('deadlineResponsibleOptions', 'with the roster', [some.items, DEADLINE_ROSTER], deadlineResponsibleOptions as never)
  push('deadlineResponsibleOptions', 'without it an id is a person', [some.items], deadlineResponsibleOptions as never)
  push('filterDeadlines', 'by an older id', [some.items, { responsible: 'id:u-sam-old' }, nowMs, zone, DEADLINE_ROSTER], filterDeadlines as never)
  push('sortDeadlines', 'critical first', [some.items, 'critical', zone], sortDeadlines as never)
  const sameDay = [item('2', 'beams', nowMs + DAY), item('1', 'Beams', nowMs + DAY - HOUR), deadlineWithNoDueDate(), item('3', 'Alarm test', nowMs + DAY + 2 * HOUR)]
  push('deadlineList', 'two due the same day A to Z by title, one with no due date last', [{ items: sameDay, nowMs, timeZone: zone }], deadlineList as never)
  push('deadlineList', 'no deadlines at all, with a filter on', [{ items: [], search: 'volt', canManage: true, contextKind: 'Project', nowMs, timeZone: zone }], deadlineList as never)
  push('groupDeadlines', 'by floor', [some.items, 'location', 'due', nowMs, zone], groupDeadlines as never)
  push('deadlineTimeline', 'six weeks', [some.items, nowMs, zone], deadlineTimeline as never)
  for (const tab of ['all', 'overdue', 'thisWeek', 'behindPace', 'completed']) push('deadlineEmptyText', tab, [{ tab, canManage: true, contextKind: 'Project' }], deadlineEmptyText as never)
  for (const key of ['2026-11-27', '2026-09-05', '']) push('deadlineShortDayText', key || 'none', [key], deadlineShortDayText as never)
  return out
}
