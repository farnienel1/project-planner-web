/**
 * The deadline list rules (`deadlineList.ts`), moved from the website's `lib/deadlines/logic.ts`.
 * `deadline-list-samples.json` holds what the website's own list answered just before the move, but for the trades:
 * "electrical" and "Electrical" are one since 1.187.0 (owner, 26 Dec), so their lines were written down again.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  DEADLINE_ALL_LOCATIONS,
  DEADLINE_ALL_TRADES,
  DEADLINE_EVERYONE,
  DEADLINE_GROUPINGS,
  DEADLINE_LIST_COPY,
  DEADLINE_NO_FILTERS,
  DEADLINE_SORTS,
  deadlineCard,
  deadlineEmptyText,
  deadlineFiltersActive,
  deadlineFloors,
  deadlineFormTrades,
  deadlineItemDisplay,
  deadlineList,
  deadlineLocationOptions,
  deadlineResponsibleOptions,
  deadlineShortDayText,
  deadlineTimeline,
  deadlineTradeOptions,
  filterDeadlines,
  groupDeadlines,
  sortDeadlines,
  type DeadlineListInput,
  type DeadlineListItem,
} from './deadlineList'
import { dueDayKey } from './dueDates'
import {
  DEADLINE_LIST_CASES,
  DEADLINE_LIST_INPUTS,
  deadlineListGroupsLine,
  deadlineListRowLines,
  deadlineListSample,
  deadlineListTimelineLines,
  deadlineWithNoDueDate,
  type DeadlineListSampleInput,
} from './deadlineList.samples'

type Golden = {
  options: { trades: string[]; locations: string[]; responsible: string[] }
  cases: Record<string, { tabs: string; summary: string; rows: string[]; timeline: string[]; lists: string[] }>
  emptyTabs: string[]
  emptyList: { summary: string; timeline: string[] }
}

const GOLDEN = JSON.parse(readFileSync(new URL('./deadline-list-samples.json', import.meta.url), 'utf8')) as Golden
const LONDON = 'Europe/London'
const NOW = Date.parse('2026-06-11T11:00:00Z')
const day = (iso: string) => Date.parse(`${iso}T11:00:00Z`)

function item(id: string, dueMs: number | null, over: Partial<DeadlineListItem> = {}): DeadlineListItem {
  return { id, title: id.toUpperCase(), dueMs, status: 'notStarted', progress: 0, ...over }
}

/** Through JSON both ways, as a phone calls it. */
function overJson(input: DeadlineListSampleInput & Omit<DeadlineListInput, keyof DeadlineListSampleInput>) {
  return JSON.parse(JSON.stringify(deadlineList(JSON.parse(JSON.stringify(input)) as DeadlineListInput))) as ReturnType<typeof deadlineList>
}

const ids = (items: ReadonlyArray<{ id: string }>) => items.map((row) => row.id)

/**
 * The same lines, except that deadlines on the same day may have changed places: since 1.164.0 (owner, 24 Dec) they go
 * A to Z by title, where the record has them as they were stored.
 */
function sameButWithinADay(actual: string[], recorded: string[], dayOf: (id: string) => string | number, message?: string) {
  const day = (line: string) => dayOf(line.split(' | ')[0])
  assert.deepEqual([...actual].sort(), [...recorded].sort(), message)
  assert.deepEqual(actual.map(day), recorded.map(day), message)
}

/** "overdue=Overdue [red,floors] cn" as its heading and its rows; the sample's ids are one letter each. */
const sectionsOf = (line: string) =>
  line.startsWith('empty: ') ? [{ heading: line, ids: [] }] : line.split(' / ').map((text) => {
    const cut = text.lastIndexOf(' ')
    return { heading: text.slice(0, cut), ids: [...text.slice(cut + 1)] }
  })

for (const { name, timeZone, now } of DEADLINE_LIST_CASES) {
  test(`the list is the website's list before the move, but for two on one day: ${name}`, () => {
    const nowMs = Date.parse(now)
    const items = deadlineListSample(nowMs)
    const golden = GOLDEN.cases[name]
    const list = overJson({ items, nowMs, timeZone, canManage: true, contextKind: 'Project' })
    assert.equal(list.tabs.map((tab) => `${tab.key} ${tab.count}`).join(', '), golden.tabs)
    assert.equal(list.summary, golden.summary)
    // The moved tag (column 9) is the one card text that changed with the move: `deadlineMovedNote`, not "+3d slip".
    const withoutMoved = (rows: string[]) => rows.map((row) => row.split(' | ').filter((_, column) => column !== 8).join(' | '))
    const byId = new Map(items.map((row) => [row.id, row]))
    const dayKey = (ms: number | null | undefined) => dueDayKey(ms == null ? null : new Date(ms), timeZone)
    const dueDay = (id: string) => dayKey(byId.get(id)?.dueMs)
    const firstDay = (id: string) => dayKey(byId.get(id)?.startMs ?? byId.get(id)?.dueMs)
    sameButWithinADay(withoutMoved(deadlineListRowLines(list)), withoutMoved(golden.rows), dueDay)
    const timeline = deadlineListTimelineLines(list)
    assert.equal(timeline[0], golden.timeline[0])
    sameButWithinADay(timeline.slice(1), golden.timeline.slice(1), firstDay)
    const titleOf = (id: string) => String(byId.get(id)?.title).toLowerCase()
    for (const rows of list.groups.map((group) => ids(group.rows))) {
      rows.slice(1).forEach((id, index) => {
        if (dueDay(id) === dueDay(rows[index])) assert.ok(titleOf(rows[index]) < titleOf(id), `${titleOf(rows[index])}, ${titleOf(id)}`)
      })
    }
    assert.ok(golden.lists.length >= 16)
    golden.lists.forEach((line, index) => {
      const input = DEADLINE_LIST_INPUTS[index]
      const narrowed = overJson({ items, nowMs, timeZone, canManage: true, contextKind: 'Project', ...input })
      const [now, before] = [sectionsOf(deadlineListGroupsLine(narrowed)), sectionsOf(line)]
      assert.deepEqual(now.map((section) => section.heading), before.map((section) => section.heading), JSON.stringify(input))
      now.forEach((section, at) => sameButWithinADay(section.ids, before[at].ids, dueDay, JSON.stringify(input)))
      // The tabs, the summary and the choices never follow a filter.
      assert.deepEqual([narrowed.tabs, narrowed.summary], [list.tabs, list.summary])
      assert.deepEqual(
        [narrowed.tradeOptions, narrowed.locationOptions, narrowed.responsibleOptions],
        [list.tradeOptions, list.locationOptions, list.responsibleOptions]
      )
    })
  })
}

test('every sample input is in the written-down answers', () => {
  assert.equal(GOLDEN.cases[DEADLINE_LIST_CASES[0].name].lists.length, DEADLINE_LIST_INPUTS.length)
  assert.deepEqual(Object.keys(GOLDEN.cases), DEADLINE_LIST_CASES.map((row) => row.name))
})

test('the trade, location and responsible choices are the website\'s', () => {
  const items = deadlineListSample(Date.parse(DEADLINE_LIST_CASES[0].now))
  assert.deepEqual(deadlineTradeOptions(items), GOLDEN.options.trades)
  assert.deepEqual(deadlineLocationOptions(items), GOLDEN.options.locations)
  assert.deepEqual(deadlineResponsibleOptions(items).map((row) => `${row.value}=${row.label}`), GOLDEN.options.responsible)
  assert.deepEqual([deadlineTradeOptions([]), deadlineLocationOptions([])], [[DEADLINE_ALL_TRADES], [DEADLINE_ALL_LOCATIONS]])
  assert.deepEqual(deadlineResponsibleOptions([]), [{ value: DEADLINE_EVERYONE, label: DEADLINE_EVERYONE }])
})

test('the words on an empty tab are the website\'s, for a manager and an operative', () => {
  const lines: string[] = []
  for (const tab of ['all', 'overdue', 'thisWeek', 'behindPace', 'completed'] as const) {
    for (const canManage of [true, false]) {
      for (const contextKind of ['Project', 'Small Work']) {
        const list = deadlineList({ items: [], tab, canManage, contextKind, nowMs: NOW, timeZone: LONDON })
        lines.push(`${tab}, ${canManage ? 'manager' : 'operative'}, ${contextKind}: ${deadlineListGroupsLine(list)}`)
      }
    }
  }
  assert.deepEqual(lines, GOLDEN.emptyTabs)
  const now = Date.parse(DEADLINE_LIST_CASES[0].now)
  const none = deadlineList({ items: null, nowMs: now, timeZone: LONDON })
  assert.equal(none.summary, GOLDEN.emptyList.summary)
  assert.deepEqual(deadlineListTimelineLines(none), GOLDEN.emptyList.timeline)
})

test('a filter that matches nothing says so and offers Clear filters, on every tab', () => {
  for (const tab of ['all', 'overdue', 'completed'] as const) {
    assert.deepEqual(deadlineEmptyText({ tab, filtersActive: true, canManage: true, contextKind: 'Project' }), {
      title: 'No deadlines match these filters',
      message: 'Change or clear the filters to see more.',
      action: 'clearFilters',
      actionLabel: 'Clear filters',
    })
  }
  const adding = deadlineEmptyText({ tab: 'all', filtersActive: false, canManage: true, contextKind: 'Project' })
  assert.deepEqual([adding.action, adding.actionLabel], ['add', 'Add deadline'])
  assert.equal(deadlineEmptyText({ tab: 'overdue', filtersActive: false, canManage: true, contextKind: 'Project' }).action, null)
})

test('a filter is on when anything is typed or chosen; the grouping and sort are not filters', () => {
  assert.equal(deadlineFiltersActive({}), false)
  assert.equal(deadlineFiltersActive(DEADLINE_NO_FILTERS), false)
  assert.equal(deadlineFiltersActive({ ...DEADLINE_NO_FILTERS, search: '   ' }), false)
  for (const one of [{ search: 'x' }, { trade: 'General' }, { location: 'Roof' }, { responsible: 'id:u1' }, { criticalOnly: true }]) {
    assert.equal(deadlineFiltersActive({ ...DEADLINE_NO_FILTERS, ...one }), true, JSON.stringify(one))
  }
  const list = deadlineList({ items: [item('a', NOW)], grouping: 'trade', sort: 'critical', nowMs: NOW, timeZone: LONDON })
  assert.equal(list.filtersActive, false)
})

test('the words of the groupings, sorts and filters', () => {
  assert.deepEqual(DEADLINE_GROUPINGS.map((row) => row.label), ['Due date', 'Floor / area', 'Trade', 'Who'])
  assert.deepEqual(DEADLINE_SORTS.map((row) => row.label), ['Due date', 'Critical first', 'Least progress first', 'Trade', 'Responsible'])
  assert.deepEqual([DEADLINE_ALL_TRADES, DEADLINE_ALL_LOCATIONS, DEADLINE_EVERYONE], ['All trades', 'All locations', 'Everyone'])
  assert.equal(DEADLINE_LIST_COPY.searchPlaceholder, 'Search deadlines, floors, trades')
  assert.equal(DEADLINE_LIST_COPY.criticalOnly, 'Critical path only')
})

test('1.94.0: date groups follow DEADLINE_GROUPS and drop empty ones; All is every deadline', () => {
  const items = [
    item('past', day('2026-05-01')),
    item('late', day('2026-06-08'), { status: 'inProgress' }),
    item('soon', day('2026-06-13')),
    item('later', day('2026-09-01')),
    item('done', day('2026-06-12'), { status: 'complete' }),
  ]
  const groups = groupDeadlines(items, 'date', 'due', NOW, LONDON)
  assert.deepEqual(groups.map((group) => [group.title, group.tone, ids(group.items)]), [
    ['Overdue', 'red', ['past', 'late']],
    ['This week', 'amber', ['soon']],
    ['Later', null, ['later']],
    ['Completed', 'green', ['done']],
  ])
  assert.deepEqual(ids(filterDeadlines(items, { tab: 'all' }, NOW, LONDON)), ids(items))
  assert.deepEqual(ids(filterDeadlines(items, { tab: 'thisWeek' }, NOW, LONDON)), ['soon'])
  assert.deepEqual(ids(filterDeadlines(items, { tab: 'completed' }, NOW, LONDON)), ['done'])
})

test('1.93.0: a deadline on several floors is one card under Multiple floors, found by any of them', () => {
  const items = [
    item('f', day('2026-06-20'), { location: 'Ground Floor', locations: ['Ground Floor', '2nd Floor'] }),
    item('g', day('2026-06-21'), { location: 'Ground Floor', locations: ['Ground Floor'] }),
    // An older deadline stores only its one floor; the next has none.
    item('h', day('2026-06-22'), { location: 'Roof', locations: null }),
    item('i', day('2026-06-23')),
  ]
  const list = deadlineList({ items, grouping: 'location', nowMs: NOW, timeZone: LONDON })
  assert.deepEqual(list.groups.map((group) => [group.title, group.showFloors, ids(group.rows)]), [
    ['Ground Floor', false, ['g']],
    ['Multiple floors', true, ['f']],
    ['Roof', false, ['h']],
    ['Unassigned area', false, ['i']],
  ])
  assert.deepEqual(items.map(deadlineFloors), [['Ground Floor', '2nd Floor'], ['Ground Floor'], ['Roof'], []])
  assert.deepEqual(ids(filterDeadlines(items, { search: '2nd floor' }, NOW, LONDON)), ['f'])
  assert.deepEqual(ids(filterDeadlines(items, { location: '2nd Floor' }, NOW, LONDON)), ['f'])
  assert.deepEqual(ids(filterDeadlines(items, { location: 'ground floor' }, NOW, LONDON)), ['f', 'g'])
  assert.deepEqual(ids(filterDeadlines(items, { location: DEADLINE_ALL_LOCATIONS }, NOW, LONDON)), ['f', 'g', 'h', 'i'])
  assert.deepEqual(deadlineLocationOptions([...items, item('j', NOW, { location: 'ground floor' })]), ['All locations', '2nd Floor', 'Ground Floor', 'Roof'])
})

test('responsible is the id stored beside the name, without case, else the name', () => {
  const items = [
    item('a', NOW, { assignees: ['Sam Jones'], assigneeUserIds: ['U1'], isCritical: true }),
    item('b', NOW, { assignees: ['Sam Jones', 'Pat Lee'], assigneeUserIds: ['u1', 'u2'] }),
    item('c', NOW, { assignees: ['Old Name'], assigneeUserIds: [] }),
  ]
  assert.deepEqual(deadlineResponsibleOptions(items), [
    { value: 'Everyone', label: 'Everyone' },
    { value: 'name:old name', label: 'Old Name' },
    { value: 'id:u2', label: 'Pat Lee' },
    { value: 'id:u1', label: 'Sam Jones' },
  ])
  const run = (filters: Parameters<typeof filterDeadlines>[1]) => ids(filterDeadlines(items, filters, NOW, LONDON))
  assert.deepEqual(run({ responsible: 'id:u1' }), ['a', 'b'])
  assert.deepEqual(run({ responsible: 'name:old name' }), ['c'])
  assert.deepEqual(run({ responsible: DEADLINE_EVERYONE, criticalOnly: true }), ['a'])
})

test('one person under two ids is one choice once the roster is given, and finds both', () => {
  const items = [
    item('new', NOW, { assignees: ['Sam Jones'], assigneeUserIds: ['u-new'] }),
    item('old', NOW, { assignees: ['Samuel Jones'], assigneeUserIds: ['Ghost-1'] }),
    item('mail', NOW, { assignees: ['Sam'], assigneeUserIds: ['u-second'] }),
    item('gone', NOW, { assignees: ['Bo Ash'], assigneeUserIds: ['u-left'] }),
  ]
  const roster = [
    { id: 'U-NEW', email: 'sam@site.test', formerUserIds: ['ghost-1'] },
    { id: 'u-second', email: 'SAM@site.test' },
    { id: 'u-pat', email: 'pat@site.test' },
  ]
  const choices = deadlineResponsibleOptions(items, roster).slice(1)
  assert.deepEqual(choices, [
    { value: 'id:u-left', label: 'Bo Ash' },
    { value: 'id:ghost-1', label: 'Sam Jones' },
  ])
  const run = (responsible: string) => ids(filterDeadlines(items, { responsible }, NOW, LONDON, roster))
  assert.deepEqual([run('id:ghost-1'), run('id:u-new'), run('id:u-left')], [['new', 'old', 'mail'], ['new', 'old', 'mail'], ['gone']])
  // Without the roster an id is a person, and a name is every deadline with that name.
  assert.equal(deadlineResponsibleOptions(items).length, 5)
  assert.deepEqual(ids(filterDeadlines(items, { responsible: 'id:u-new' }, NOW, LONDON)), ['new'])
  assert.deepEqual(ids(filterDeadlines([...items, item('named', NOW, { assignees: ['Sam Jones'] })], { responsible: 'name:sam jones' }, NOW, LONDON, roster)), ['new', 'named'])
})

test('a pick made before the users documents load stays chosen and finds the same person afterwards', () => {
  const items = [
    item('old', NOW, { assignees: ['Sam Jones'], assigneeUserIds: ['Ghost-1'] }),
    item('new', NOW, { assignees: ['Sam Jones'], assigneeUserIds: ['u-sam'] }),
    item('named', NOW, { assignees: ['Pat Lee'] }),
  ]
  const roster = [{ id: 'u-sam', email: 'sam@site.test', formerUserIds: ['ghost-1'] }]
  const read = (responsible: string, people?: typeof roster) => {
    const list = overJson({ items, responsible, roster: people, nowMs: NOW, timeZone: LONDON })
    assert.ok(list.responsibleOptions.some((option) => option.value === list.responsibleValue), `${responsible} is one of the choices`)
    return [list.responsibleValue, ids(list.groups.flatMap((group) => group.rows)).sort()]
  }
  assert.deepEqual(read('id:u-sam'), ['id:u-sam', ['new']])
  assert.deepEqual(read('id:u-sam', roster), ['id:ghost-1', ['new', 'old']])
  assert.deepEqual(read('id:ghost-1', roster), ['id:ghost-1', ['new', 'old']])
  assert.deepEqual(read('name:pat lee', roster), ['name:pat lee', ['named']])
  assert.deepEqual(read(DEADLINE_EVERYONE, roster)[0], DEADLINE_EVERYONE)
  assert.equal(deadlineList({ items, nowMs: NOW }).responsibleValue, DEADLINE_EVERYONE)
})

test('a row that is null or not a deadline is left out of every list, count and choice', () => {
  const good = [
    item('a', day('2026-06-08'), { trade: 'Roofing', location: 'Roof', assignees: ['Sam Jones'], assigneeUserIds: ['u-sam'] }),
    item('b', day('2026-06-13')),
  ]
  const rows = [null, good[0], undefined, 'text', 7, [], good[1]] as unknown as DeadlineListItem[]
  const json = JSON.parse(JSON.stringify(rows)) as DeadlineListItem[]
  for (const given of [rows, json]) {
    assert.deepEqual(deadlineList({ items: given, nowMs: NOW, timeZone: LONDON }), deadlineList({ items: good, nowMs: NOW, timeZone: LONDON }))
    assert.deepEqual(deadlineTradeOptions(given), deadlineTradeOptions(good))
    assert.deepEqual(deadlineLocationOptions(given), deadlineLocationOptions(good))
    assert.deepEqual(deadlineResponsibleOptions(given), deadlineResponsibleOptions(good))
    assert.deepEqual(filterDeadlines(given, {}, NOW, LONDON), good)
    for (const { id } of DEADLINE_SORTS) assert.deepEqual(sortDeadlines(given, id), sortDeadlines(good, id), id)
    for (const { id } of DEADLINE_GROUPINGS) assert.deepEqual(groupDeadlines(given, id, 'due', NOW, LONDON), groupDeadlines(good, id, 'due', NOW, LONDON), id)
    assert.deepEqual(deadlineTimeline(given, NOW, LONDON), deadlineTimeline(good, NOW, LONDON))
  }
  // Only rows like that, or no list at all, is an empty list.
  for (const none of [[null], [], null, undefined]) {
    const list = deadlineList({ items: none, nowMs: NOW, timeZone: LONDON })
    assert.deepEqual([list.tabs[0].count, list.empty?.title, list.timeline.empty?.title], [0, 'No deadlines yet', 'Nothing to plot'])
    assert.deepEqual([deadlineTradeOptions(none).length, sortDeadlines(none, 'due').length, groupDeadlines(none, 'date', 'due', NOW).length], [1, 0, 0])
  }
})

test('1.164.0: two due the same day go A to Z by title, whatever order the list is given in', () => {
  const same = day('2026-06-20')
  const stored = [
    item('late', day('2026-06-25'), { location: 'ROOF', startMs: NOW }),
    item('y', same, { location: 'Roof', title: 'beams' }),
    item('none', null, { location: 'roof' }),
    // Later that day, in another letter case and with an accent.
    item('x', same + 5 * 3_600_000, { location: 'Basement', title: 'Álamo' }),
    item('w', same - 3_600_000, { title: 'Beams' }),
    item('first', day('2026-06-12'), { location: 'basement', startMs: NOW }),
  ]
  const read = (items: DeadlineListItem[]) => overJson({ items, nowMs: NOW, timeZone: LONDON })
  const list = read(stored)
  // By title, then by id when the titles are the same; the hour never counts. Started the same day: the one due first.
  assert.deepEqual(list.groups.map((group) => [group.id, ids(group.rows)]), [['thisWeek', ['first']], ['nextWeek', ['x', 'w', 'y']], ['later', ['late', 'none']]])
  assert.deepEqual(ids(list.timeline.rows), ['first', 'late', 'x', 'w', 'y'])
  // A floor reads as the deadline due first spells it.
  assert.deepEqual(list.locationOptions, ['All locations', 'basement', 'Roof'])
  assert.deepEqual(read([...stored].reverse()), list)
  assert.deepEqual(read([...stored].sort((a, b) => (a.id < b.id ? -1 : 1))), list)
  assert.deepEqual(ids(stored), ['late', 'y', 'none', 'x', 'w', 'first'], 'the list given is not reordered')
  // The day is the company's: at 23:30 in London it is already the next day in Auckland.
  const night = Date.parse('2026-06-20T22:30:00Z')
  const pair = [item('a', night, { title: 'A' }), item('b', night - 12 * 3_600_000, { title: 'B' })]
  const order = (timeZone: string) => deadlineList({ items: pair, nowMs: NOW, timeZone }).groups.flatMap((group) => ids(group.rows))
  assert.deepEqual([order(LONDON), order('Pacific/Auckland')], [['a', 'b'], ['b', 'a']])
})

test('1.164.0: a job with no deadlines says so, even with a filter on; one with some offers Clear filters', () => {
  const read = (items: DeadlineListItem[], over: Partial<DeadlineListInput> = {}) =>
    deadlineList({ items, nowMs: NOW, timeZone: LONDON, canManage: true, contextKind: 'Project', search: 'volt', ...over })
  assert.deepEqual([read([]).empty?.title, read([]).empty?.action, read([]).filtersActive], ['No deadlines yet', 'add', true])
  assert.deepEqual(read([]).empty, read([], { search: '' }).empty)
  assert.equal(read([], { tab: 'overdue', criticalOnly: true }).empty?.title, 'Nothing overdue')
  assert.equal(read([], { canManage: false }).empty?.message, 'Deadlines assigned to you on this project will show here.')
  const empty = read([item('a', NOW)]).empty
  assert.deepEqual([empty?.title, empty?.action], ['No deadlines match these filters', 'clearFilters'])
})

test('a rescheduled deadline with no first due date still says it moved', () => {
  const moved = item('a', NOW, { history: [{ type: 'created' }, { type: 'rescheduled' }] })
  assert.equal(deadlineCard(moved, NOW, LONDON).movedText, 'Moved')
  assert.equal(deadlineCard({ ...moved, originalDueMs: day('2026-06-01'), dueMs: null }, NOW, LONDON).movedText, 'Moved')
  assert.equal(deadlineCard({ ...moved, history: [{ type: 'created' }] }, NOW, LONDON).movedText, null)
})

test('a deadline moved and put back on its first day has no moved tag', () => {
  const back = item('a', NOW, { originalDueMs: NOW, history: [{ type: 'rescheduled' }, { type: 'rescheduled' }] })
  assert.equal(deadlineCard(back, NOW, LONDON).movedText, null)
  // Changed on the edit form, never rescheduled.
  assert.equal(deadlineCard(item('b', NOW, { originalDueMs: day('2026-06-01') }), NOW, LONDON).movedText, null)
})

test('a sort is stable, ties go by due date, blanks last; Due date leaves the order as it is', () => {
  const items = [
    item('a', day('2026-06-12'), { progress: 0.5, trade: 'Electrical', assignees: ['Zed'] }),
    item('b', day('2026-06-14'), { isCritical: true }),
    item('c', day('2026-06-13'), { trade: 'Carpentry', assignees: ['Amy'] }),
    item('d', null, { trade: 'Electrical', assignees: ['Zed'] }),
  ]
  assert.deepEqual(ids(sortDeadlines(items, 'due')), ['a', 'b', 'c', 'd'])
  assert.deepEqual(ids(sortDeadlines(items, 'critical')), ['b', 'a', 'c', 'd'])
  assert.deepEqual(ids(sortDeadlines(items, 'leastProgress')), ['c', 'b', 'd', 'a'])
  assert.deepEqual(ids(sortDeadlines(items, 'trade')), ['c', 'a', 'd', 'b'])
  assert.deepEqual(ids(sortDeadlines(items, 'responsible')), ['c', 'a', 'd', 'b'])
  assert.deepEqual(ids(items), ['a', 'b', 'c', 'd'], 'the list given is not reordered')
  // Inside a section, never across sections.
  const groups = groupDeadlines([...items, item('late', day('2026-06-01'))], 'date', 'critical', NOW, LONDON)
  assert.deepEqual(groups.map((group) => ids(group.items)), [['late'], ['b', 'a', 'c'], ['d']])
})

test('a deadline with no due date: No due date, under Later and last, off the timeline, never overdue', () => {
  const open = deadlineWithNoDueDate({ startMs: day('2026-06-01') })
  const items = [open, item('far', day('2026-09-01'), { trade: 'General' }), item('late', day('2026-06-08'), { trade: 'General' })]
  const list = overJson({ items, nowMs: NOW, timeZone: LONDON })
  assert.deepEqual(list.groups.map((group) => [group.id, ids(group.rows)]), [['overdue', ['late']], ['later', ['far', 'z']]])
  const card = list.groups[1].rows[1]
  assert.deepEqual([card.view.dueText, card.dayText, card.edge, card.done], ['No due date', '', null, false])
  assert.deepEqual(ids(list.timeline.rows), ['late', 'far'])
  assert.deepEqual(list.tabs.map((tab) => tab.count), [3, 1, 0, 0, 0])
  for (const grouping of ['location', 'trade', 'assignee'] as const) {
    assert.deepEqual(groupDeadlines(items, grouping, 'due', NOW, LONDON).flatMap((group) => ids(group.items)), ['late', 'far', 'z'], grouping)
  }
  const alone = deadlineList({ items: [open], nowMs: NOW, timeZone: LONDON })
  assert.deepEqual([alone.empty, alone.timeline.empty?.title], [null, 'Nothing to plot'])
  const done = deadlineWithNoDueDate({ status: 'complete', completedAtMs: day('2026-06-10') })
  assert.equal(deadlineCard(done, NOW, LONDON).done, true)
})

test('the day is the organisation\'s day: the same moment in London, Auckland and New York', () => {
  // 11 June 23:30 in London, 12 June 10:30 in Auckland, 11 June 18:30 in New York.
  const due = item('a', Date.parse('2026-06-11T22:30:00Z'))
  const read = (now: string, timeZone: string) => {
    const card = deadlineCard(due, Date.parse(now), timeZone)
    return [card.view.dueText, card.dayText]
  }
  assert.deepEqual(read('2026-06-11T09:00:00Z', LONDON), ['Due today', 'Thu 11 Jun 2026'])
  assert.deepEqual(read('2026-06-11T09:00:00Z', 'Pacific/Auckland'), ['Due tomorrow', 'Fri 12 Jun 2026'])
  assert.deepEqual(read('2026-06-12T03:30:00Z', 'America/New_York'), ['Due today', 'Thu 11 Jun 2026'])
  assert.deepEqual(read('2026-06-12T03:30:00Z', LONDON), ['1 day overdue', 'Thu 11 Jun 2026'])
})

test('a day is a day when the clocks change: counts, slip and the timeline', () => {
  const cases: [string, string, string, string][] = [
    // zone, now, due (local midnight two days on, across the change), first due date (two days before it)
    [LONDON, '2026-03-28T12:00:00Z', '2026-03-29T23:00:00Z', '2026-03-28T00:00:00Z'],
    [LONDON, '2026-10-24T12:00:00Z', '2026-10-26T00:00:00Z', '2026-10-23T23:00:00Z'],
    ['Pacific/Auckland', '2026-04-04T00:00:00Z', '2026-04-05T12:00:00Z', '2026-04-03T11:00:00Z'],
    ['Pacific/Auckland', '2026-09-26T00:00:00Z', '2026-09-27T11:00:00Z', '2026-09-25T12:00:00Z'],
    ['America/New_York', '2026-03-07T17:00:00Z', '2026-03-09T04:00:00Z', '2026-03-07T05:00:00Z'],
    ['America/New_York', '2026-10-31T16:00:00Z', '2026-11-02T05:00:00Z', '2026-10-31T04:00:00Z'],
  ]
  for (const [timeZone, now, due, first] of cases) {
    const nowMs = Date.parse(now)
    const moved = item('a', Date.parse(due), {
      startMs: Date.parse(first),
      originalDueMs: Date.parse(first),
      history: [{ type: 'rescheduled', atMs: nowMs }],
    })
    const card = deadlineCard(moved, nowMs, timeZone)
    assert.deepEqual([card.view.daysRemaining, card.movedText?.split(' from ')[0]], [2, 'Moved 2 days'], `${timeZone} ${now}`)
    const row = deadlineTimeline([moved], nowMs, timeZone).rows[0]
    assert.equal(row.bar && row.dueAt != null && row.dueAt - row.bar.from, 2.5, `${timeZone} ${now}`)
  }
})

test('the timeline: six weeks, oldest start first, completed ones kept, nothing drawn outside it', () => {
  const now = Date.parse('2026-11-25T10:00:00Z')
  const items = [
    item('open', Date.parse('2026-12-04T10:00:00Z'), { startMs: Date.parse('2026-11-25T10:00:00Z') }),
    item('done', Date.parse('2026-11-20T10:00:00Z'), { status: 'complete' }),
    item('old', Date.parse('2026-10-01T10:00:00Z')),
    item('wide', Date.parse('2027-02-01T10:00:00Z'), { startMs: Date.parse('2026-09-01T10:00:00Z') }),
  ]
  const timeline = deadlineTimeline(items, now, LONDON)
  assert.deepEqual([timeline.days, timeline.startDayKey, timeline.todayAt], [42, '2026-11-18', 7.5])
  assert.deepEqual(timeline.weeks, ['w/c 18 Nov', 'w/c 25 Nov', 'w/c 2 Dec', 'w/c 9 Dec', 'w/c 16 Dec', 'w/c 23 Dec'])
  assert.deepEqual(timeline.rows.map((row) => [row.id, row.bar, row.dueAt]), [
    ['wide', { from: 0, days: 42 }, null],
    ['old', null, null],
    ['done', { from: 2, days: 1 }, 2.5],
    ['open', { from: 7, days: 10 }, 16.5],
  ])
  assert.equal(timeline.empty, null)
})

test('the timeline starts seven days before today, six in a zone 12 or more hours ahead of UTC', () => {
  for (const [zone, now, start, todayAt] of [
    [LONDON, '2026-06-11T11:00:00Z', '2026-06-04', 7.5],
    ['America/New_York', '2026-06-11T11:00:00Z', '2026-06-04', 7.5],
    ['Australia/Sydney', '2026-06-11T01:00:00Z', '2026-06-04', 7.5],
    ['Pacific/Auckland', '2026-06-11T01:00:00Z', '2026-06-05', 6.5],
    ['Pacific/Auckland', '2026-12-11T01:00:00Z', '2026-12-05', 6.5],
    ['Pacific/Fiji', '2026-06-11T01:00:00Z', '2026-06-05', 6.5],
  ] as const) {
    const timeline = deadlineTimeline([], Date.parse(now), zone)
    assert.deepEqual([timeline.startDayKey, timeline.todayAt], [start, todayAt], `${zone} ${now}`)
  }
})

test('a card: initials of the first three, how far it moved, and why it is blocked', () => {
  const card = deadlineCard(
    item('a', day('2026-06-15'), {
      assignees: ['ada north', 'Bo', 'Cy de Slate', 'Di Tile'],
      status: 'blocked',
      blockedReason: 'Crane down',
      isCritical: true,
      originalDueMs: day('2026-06-18'),
      history: [{ type: 'rescheduled', atMs: NOW }],
    }),
    NOW,
    LONDON
  )
  assert.deepEqual([card.initials, card.movedText, card.blockedReason, card.critical], [['AN', 'B', 'CD'], 'Brought forward 3 days from 18 Jun', 'Crane down', true])
  // The reason is kept when a deadline is no longer blocked, and not shown.
  assert.equal(deadlineCard(item('b', NOW, { blockedReason: 'Crane down' }), NOW, LONDON).blockedReason, null)
})

test('short days read "27 Nov" and "15 Sept"; nothing for no day', () => {
  assert.deepEqual([deadlineShortDayText('2026-11-27'), deadlineShortDayText('2026-09-05')], ['27 Nov', '5 Sept'])
  assert.deepEqual([deadlineShortDayText(''), deadlineShortDayText(null), deadlineShortDayText('soon')], ['', '', ''])
})

test('a deadline starts on its start date, else the day it was added', () => {
  const added = item('a', day('2026-06-15'), { status: 'inProgress', progress: 0.45, history: [{ type: 'created', atMs: Date.parse('2026-06-01T00:00:00Z') }] })
  assert.equal(deadlineItemDisplay(added, NOW, LONDON).paceText, '45% · expected 71%')
  assert.equal(deadlineItemDisplay({ ...added, startMs: NOW }, NOW, LONDON).status, 'onTrack')
})

test('A trade is one choice, one filter and one section whatever its capitals', () => {
  const items = [
    item('a', NOW, { trade: 'Electrical' }),
    item('b', day('2026-06-12'), { trade: ' electrical ' }),
    item('c', day('2026-06-13'), { trade: 'attic' }),
    item('d', day('2026-06-14'), { trade: 'Zone' }),
    item('e', day('2026-06-15'), { trade: ' ' }),
  ]
  assert.deepEqual(deadlineTradeOptions(items), [DEADLINE_ALL_TRADES, 'attic', 'Electrical', 'Zone'])
  for (const trade of ['Electrical', 'ELECTRICAL']) assert.deepEqual(ids(filterDeadlines(items, { trade }, NOW, LONDON)), ['a', 'b'])
  const list = deadlineList({ items, trade: 'ELECTRICAL', grouping: 'trade', nowMs: NOW, timeZone: LONDON })
  assert.equal(list.tradeValue, 'Electrical')
  assert.deepEqual(list.groups.map((group) => [group.title, ids(group.rows)]), [['Electrical', ['a', 'b']]])
  const all = deadlineList({ items, grouping: 'trade', nowMs: NOW, timeZone: LONDON })
  assert.equal(all.tradeValue, DEADLINE_ALL_TRADES)
  assert.deepEqual(all.groups.map((group) => [group.title, group.rows.length]), [['Electrical', 2], ['attic', 1], ['Zone', 1], ['No trade', 1]])
})

test('The deadline form offers General and the staff trades, and keeps a trade that is not one of them', () => {
  const offered = deadlineFormTrades()
  assert.deepEqual([offered[0], offered[1], offered[offered.length - 1], offered.length], ['General', 'Electrician', 'Other', 26])
  for (const trade of [null, '', ' ', 'General', 'Plumber']) assert.deepEqual(deadlineFormTrades(trade), offered)
  assert.deepEqual(deadlineFormTrades('Plumbing & Gas'), ['Plumbing & Gas', ...offered])
})
