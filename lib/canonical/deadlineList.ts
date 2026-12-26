/**
 * Rulebook §23: a job's deadline list — its search, filters, sorts, groupings, counts, empty words and six-week
 * timeline. Moved from web `lib/deadlines/logic.ts` and `ProjectDeadlinesSection.tsx`, so web, iPhone and Android draw
 * the same rows in the same order. `deadlineList` is the whole list in one call; the smaller functions are its parts.
 *
 * Deadlines are given as `parseDeadlineItem` returns them (epoch milliseconds), already narrowed to the ones the person
 * sees (`scopedDeadlines`), in any order; a null row (`parseDeadlineItem` of one with no id) is left out. Every day is the organisation's (`timeZone`), never the phone's or the browser's. The status, colour, tabs and
 * date group of one deadline stay `deadlineDisplay`, the counts `deadlineTabCounts`, the summary `deadlineSummaryLine`
 * and the floor section `deadlineFloorGroup`.
 *
 * Pure, JSON in / JSON out. Name order uses `localeCompare`, as the website's lists do (§1).
 */

import {
  DEADLINE_GROUPS,
  DEADLINE_TABS,
  deadlineDayText,
  deadlineDisplay,
  deadlineMovedNote,
  deadlineSummaryLine,
  deadlineTabCounts,
  type DeadlineDisplay,
  type DeadlineDisplayInput,
  type DeadlineTabKey,
} from './deadlineDisplay'
import { deadlineCreatedAt, type DeadlineHistoryEntry } from './deadlineScope'
import { addCalendarDayKeys, calendarDaysBetween, deadlineUrgency, dueDayKey, type DeadlineUrgency } from './dueDates'
import { ENGLISH_SHORT_MONTH_NAMES, calendarDayOfDayKey } from './englishText'
import { compareNameThenId } from './nameOrder'
import { personIdSet, type PersonRosterRow } from './personIds'
import { STAFF_TRADE_VALUES } from './staffTrade'
import { DEADLINE_MULTIPLE_FLOORS_GROUP, deadlineFloorGroup, deadlineOnLocation } from './workDocumentReaders'

// MARK: - Words and choices

export const DEADLINE_ALL_TRADES = 'All trades'
export const DEADLINE_ALL_LOCATIONS = 'All locations'
export const DEADLINE_EVERYONE = 'Everyone'

export type DeadlineGrouping = 'date' | 'location' | 'trade' | 'assignee'

export const DEADLINE_GROUPINGS: ReadonlyArray<{ key: DeadlineGrouping; label: string }> = [
  { key: 'date', label: 'Due date' },
  { key: 'location', label: 'Floor / area' },
  { key: 'trade', label: 'Trade' },
  { key: 'assignee', label: 'Who' },
]

export type DeadlineSort = 'due' | 'critical' | 'leastProgress' | 'trade' | 'responsible'

export const DEADLINE_SORTS: ReadonlyArray<{ key: DeadlineSort; label: string }> = [
  { key: 'due', label: 'Due date' },
  { key: 'critical', label: 'Critical first' },
  { key: 'leastProgress', label: 'Least progress first' },
  { key: 'trade', label: 'Trade' },
  { key: 'responsible', label: 'Responsible' },
]

export const DEADLINE_LIST_COPY = {
  searchPlaceholder: 'Search deadlines, floors, trades',
  criticalOnly: 'Critical path only',
  criticalPath: 'Critical path',
  addDeadline: 'Add deadline',
  clearFilters: 'Clear filters',
  moved: 'Moved',
  noMatchTitle: 'No deadlines match these filters',
  noMatchMessage: 'Change or clear the filters to see more.',
  hideCompleted: 'Hide',
  showCompleted: 'Show',
  noFloor: 'Unassigned area',
  noTrade: 'No trade',
  nobodyResponsible: 'Unassigned',
  timelineEmptyTitle: 'Nothing to plot',
  timelineEmptyMessage: 'Deadlines with a due date appear here as bars.',
  timelineToday: 'Today',
  timelineNote:
    'Bars run start to due: the solid part is progress, the pale part is still to do, and ◆ is the due date. The teal line is today.',
} as const

/** The timeline shows six weeks. */
export const DEADLINE_TIMELINE_DAYS = 42

export type DeadlineFilters = {
  search?: string | null
  /** A trade of `deadlineTradeOptions`; `DEADLINE_ALL_TRADES` for all. */
  trade?: string | null
  /** A floor of `deadlineLocationOptions`; `DEADLINE_ALL_LOCATIONS` for all. */
  location?: string | null
  /** A `value` of `deadlineResponsibleOptions`; `DEADLINE_EVERYONE` for all. */
  responsible?: string | null
  criticalOnly?: boolean | null
}

/** The filters as they open, and as Clear filters leaves them (it keeps the grouping and the sort). */
export const DEADLINE_NO_FILTERS = {
  search: '',
  trade: DEADLINE_ALL_TRADES,
  location: DEADLINE_ALL_LOCATIONS,
  responsible: DEADLINE_EVERYONE,
  criticalOnly: false,
} as const

/** The part of a `parseDeadlineItem` deadline the list reads. */
export type DeadlineListItem = {
  id: string
  title: string
  location?: string | null
  locations?: ReadonlyArray<string> | null
  trade?: string | null
  company?: string | null
  assignees?: ReadonlyArray<string> | null
  assigneeUserIds?: ReadonlyArray<string> | null
  status?: string | null
  progress?: number | null
  isCritical?: boolean | null
  blockedReason?: string | null
  startMs?: number | null
  dueMs?: number | null
  completedAtMs?: number | null
  originalDueMs?: number | null
  history?: ReadonlyArray<DeadlineHistoryEntry> | null
}

// MARK: - Rows

/** A list as an app holds it; `parseDeadlineItem` gives null for a stored row with no id. */
type Rows<T> = ReadonlyArray<T | null | undefined> | null | undefined

function rowsOf<T>(items: Rows<T>): T[] {
  return (Array.isArray(items) ? items : []).filter((row): row is T => Boolean(row) && typeof row === 'object' && !Array.isArray(row))
}

// MARK: - One deadline

function at(ms: number | null | undefined): Date | null {
  return typeof ms === 'number' && Number.isFinite(ms) ? new Date(ms) : null
}

function dayKeyOf(ms: number | null | undefined, timeZone?: string | null): string {
  return dueDayKey(at(ms), timeZone)
}

function displayInput(item: DeadlineListItem): DeadlineDisplayInput & { title: string } {
  return {
    title: item.title,
    status: item.status,
    progress: item.progress,
    due: at(item.dueMs),
    start: at(item.startMs),
    createdAt: deadlineCreatedAt(item.history),
    completedAt: at(item.completedAtMs),
  }
}

/** `deadlineDisplay` of a stored deadline: its start is the start date, else the day it was added. */
export function deadlineItemDisplay(item: DeadlineListItem, nowMs: number, timeZone?: string | null): DeadlineDisplay {
  return deadlineDisplay(displayInput(item), nowMs, timeZone)
}

/** Every floor / area the deadline is on; an older one is on its one `location`. */
export function deadlineFloors(item: Pick<DeadlineListItem, 'location' | 'locations'>): string[] {
  if (item.locations && item.locations.length > 0) return [...item.locations]
  return item.location ? [item.location] : []
}

/** A day key as "27 Nov" ("15 Sept"); '' for none. */
export function deadlineShortDayText(dayKey: string | null | undefined): string {
  const day = calendarDayOfDayKey(dayKey ?? '')
  return day ? `${day.d} ${ENGLISH_SHORT_MONTH_NAMES[day.m - 1]}` : ''
}

/**
 * "Moved 3 days from 27 Nov" (`deadlineMovedNote`) for a rescheduled deadline, or "Moved" when there is no first due
 * date to count from; null when it never moved or is back on its first due date.
 */
function movedText(item: DeadlineListItem, timeZone?: string | null): string | null {
  const moves = (item.history ?? []).filter((change) => (change?.type ?? change?.kind?.type) === 'rescheduled')
  if (moves.length === 0) return null
  const [first, due] = [at(item.originalDueMs), at(item.dueMs)]
  return first && due ? deadlineMovedNote(first, due, timeZone) || null : DEADLINE_LIST_COPY.moved
}

/** The first letters of the first two words of a name: "SL", "A". */
function assigneeInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('')
}

export type DeadlineCard = {
  id: string
  title: string
  /** `deadlineDisplay`: status, words, colour, progress. */
  view: DeadlineDisplay
  /** The colour of the card's edge: red when overdue, amber when `view.tone` is amber. */
  edge: 'red' | 'amber' | null
  /** Completed: drawn struck through, with no Update button. */
  done: boolean
  critical: boolean
  floors: string[]
  trade: string | null
  /** Beside `view.dueText`: the due day with its year, or the day a completed one was finished, without. */
  dayText: string
  movedText: string | null
  /** Shown whenever the stored status is blocked, an overdue one included. */
  blockedReason: string | null
  /** At most the first three people. */
  initials: string[]
}

/** One card of the list. */
export function deadlineCard(item: DeadlineListItem, nowMs: number, timeZone?: string | null): DeadlineCard {
  const view = deadlineItemDisplay(item, nowMs, timeZone)
  const done = view.group === 'completed'
  const finished = done ? dayKeyOf(item.completedAtMs, timeZone) : ''
  return {
    id: item.id,
    title: item.title,
    view,
    edge: view.status === 'overdue' ? 'red' : view.tone === 'amber' ? 'amber' : null,
    done,
    critical: Boolean(item.isCritical),
    floors: deadlineFloors(item),
    trade: item.trade || null,
    dayText: finished ? deadlineDayText(finished) : deadlineDayText(dayKeyOf(item.dueMs, timeZone), true),
    movedText: movedText(item, timeZone),
    blockedReason: item.status === 'blocked' && item.blockedReason ? item.blockedReason : null,
    initials: (item.assignees ?? []).slice(0, 3).map(assigneeInitials),
  }
}

// MARK: - Filter choices

/** One trade whatever its capitals: "Electrical" and "electrical" are the same (1.187.0). */
const tradeKey = (trade: string | null | undefined): string => (trade ?? '').trim().toLowerCase()

/** "All trades", then every trade in use, once each ignoring case (as the first one is spelled), by name. */
export function deadlineTradeOptions(items: Rows<Pick<DeadlineListItem, 'trade'>>): string[] {
  const seen = new Map<string, string>()
  for (const { trade } of rowsOf(items)) if (tradeKey(trade) && !seen.has(tradeKey(trade))) seen.set(tradeKey(trade), String(trade).trim())
  return [DEADLINE_ALL_TRADES, ...[...seen.values()].sort((a, b) => a.localeCompare(b))]
}

/** The trade a new deadline opens with, first on the form's list. */
export const DEADLINE_GENERAL_TRADE = 'General'

/**
 * The trades the New / Edit deadline form offers (1.187.0): "General", then the trades staff are given
 * (`STAFF_TRADE_VALUES`). The deadline's own trade, when it is spelled like none of them, comes first, so saving
 * something else never changes it.
 */
export function deadlineFormTrades(current?: string | null): string[] {
  const offered: string[] = [DEADLINE_GENERAL_TRADE, ...STAFF_TRADE_VALUES]
  const own = typeof current === 'string' && current.trim() ? current : null
  return own && !offered.includes(own) ? [own, ...offered] : offered
}

/** "All locations", then every floor / area in use, once each ignoring case (as the first one is spelled), by name. */
export function deadlineLocationOptions(items: Rows<Pick<DeadlineListItem, 'location' | 'locations'>>): string[] {
  const seen = new Map<string, string>()
  for (const item of rowsOf(items)) {
    for (const floor of deadlineFloors(item)) {
      const name = floor.trim()
      if (name && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name)
    }
  }
  return [DEADLINE_ALL_LOCATIONS, ...[...seen.values()].sort((a, b) => a.localeCompare(b))]
}

export type DeadlineResponsibleOption = { value: string; label: string }

/** The company's users documents, so a person filed under two ids is one person. */
export type DeadlinePeopleRoster = ReadonlyArray<PersonRosterRow> | null

/** One key per person: with the roster the smallest of every id they go by (`personIdSet`), else the id itself. */
function personKeyReader(roster?: DeadlinePeopleRoster): (id: string) => string {
  const known = new Map<string, string>()
  return (id) => {
    const key = id.trim().toLowerCase()
    if (!key || !roster?.length) return key
    if (!known.has(key)) known.set(key, personIdSet({ id: key }, roster).map((one) => one.toLowerCase()).sort()[0] ?? key)
    return known.get(key) as string
  }
}

/** Who a deadline names, in order: `id:` when it stores an id for every name, else `name:` (both without case). */
function responsiblePeople(
  item: Pick<DeadlineListItem, 'assignees' | 'assigneeUserIds'>,
  personKey: (id: string) => string
): DeadlineResponsibleOption[] {
  const names = item.assignees ?? []
  const ids = item.assigneeUserIds ?? []
  const paired = ids.length === names.length
  return names.flatMap((name, index) => {
    const label = name.trim()
    if (!label) return []
    const id = paired ? personKey(ids[index] ?? '') : ''
    return [{ value: id ? `id:${id}` : `name:${label.toLowerCase()}`, label }]
  })
}

/** "Everyone", then each person responsible once, by name. */
export function deadlineResponsibleOptions(
  items: Rows<Pick<DeadlineListItem, 'assignees' | 'assigneeUserIds'>>,
  roster?: DeadlinePeopleRoster
): DeadlineResponsibleOption[] {
  const seen = new Map<string, string>()
  const personKey = personKeyReader(roster)
  for (const item of rowsOf(items)) {
    for (const { value, label } of responsiblePeople(item, personKey)) if (!seen.has(value)) seen.set(value, label)
  }
  const people = [...seen.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label))
  return [{ value: DEADLINE_EVERYONE, label: DEADLINE_EVERYONE }, ...people]
}

/**
 * The choice that stands for a pick now. Someone filed under two ids can be picked before the users documents have
 * loaded; once they have, their one choice may go by another of their ids.
 */
function pickedResponsible(pick: string, personKey: (id: string) => string): string {
  return pick.startsWith('id:') ? `id:${personKey(pick.slice(3))}` : pick
}

// MARK: - Filters

/** Any filter on (the tab is not one). */
export function deadlineFiltersActive(filters: DeadlineFilters | null | undefined): boolean {
  const f = given(filters)
  return (
    f.search.trim() !== '' ||
    f.trade !== DEADLINE_ALL_TRADES ||
    f.location !== DEADLINE_ALL_LOCATIONS ||
    f.responsible !== DEADLINE_EVERYONE ||
    f.criticalOnly
  )
}

/** The filters given; one left out, null or blank is off. */
function given(filters: DeadlineFilters | null | undefined) {
  return {
    search: filters?.search || DEADLINE_NO_FILTERS.search,
    trade: filters?.trade || DEADLINE_NO_FILTERS.trade,
    location: filters?.location || DEADLINE_NO_FILTERS.location,
    responsible: filters?.responsible || DEADLINE_NO_FILTERS.responsible,
    criticalOnly: Boolean(filters?.criticalOnly),
  }
}

function hasResponsible(item: DeadlineListItem, value: string, personKey: (id: string) => string): boolean {
  if (value.startsWith('id:')) {
    const want = personKey(value.slice(3))
    return (item.assigneeUserIds ?? []).some((id) => personKey(id) === want)
  }
  if (value.startsWith('name:')) return (item.assignees ?? []).some((name) => name.trim().toLowerCase() === value.slice(5))
  return true
}

/**
 * The deadlines on a tab that every filter keeps, in the order given. The search looks in the title, floors, trade,
 * company and names, ignoring case and the spaces around it. A trade matches ignoring case; so does a floor, any of the
 * deadline's floors (`deadlineOnLocation`); a person by every id they go by (with the roster), or by name.
 */
export function filterDeadlines<T extends DeadlineListItem>(
  items: Rows<T>,
  filters: (DeadlineFilters & { tab?: DeadlineTabKey | null }) | null | undefined,
  nowMs: number,
  timeZone?: string | null,
  roster?: DeadlinePeopleRoster
): T[] {
  const { search, trade, location, responsible, criticalOnly } = given(filters)
  const personKey = personKeyReader(roster)
  const tab = filters?.tab || 'all'
  const query = search.trim().toLowerCase()
  return rowsOf(items).filter((item) => {
    if (criticalOnly && !item.isCritical) return false
    if (trade !== DEADLINE_ALL_TRADES && tradeKey(item.trade) !== tradeKey(trade)) return false
    if (location !== DEADLINE_ALL_LOCATIONS && !deadlineOnLocation(item, location)) return false
    if (responsible !== DEADLINE_EVERYONE && !hasResponsible(item, responsible, personKey)) return false
    if (query) {
      const words = [item.title, deadlineFloors(item).join(' '), item.trade || '', item.company || '', (item.assignees ?? []).join(' ')]
      if (!words.join(' ').toLowerCase().includes(query)) return false
    }
    return tab === 'all' || deadlineItemDisplay(item, nowMs, timeZone).tabs.includes(tab)
  })
}

// MARK: - Order and groups

/**
 * By due day in the company's zone, then A to Z by title, then by id (`compareNameThenId`), so the order never depends
 * on how the list is stored (1.164.0). One with no due date goes last.
 */
function dueOrder(timeZone?: string | null): (a: DeadlineListItem, b: DeadlineListItem) => number {
  const days = new Map<DeadlineListItem, string>()
  const dayOf = (item: DeadlineListItem) => {
    if (!days.has(item)) days.set(item, dayKeyOf(item.dueMs, timeZone))
    return days.get(item) as string
  }
  return (a, b) => {
    const [x, y] = [dayOf(a), dayOf(b)]
    if (x !== y) return !x ? 1 : !y ? -1 : x < y ? -1 : 1
    return compareNameThenId({ name: a.title, id: a.id }, { name: b.title, id: b.id })
  }
}

/**
 * The order of the cards inside a section. "Due date" keeps the order the grouping gives; the others go by their own
 * value, then the due day and the title. A deadline with no trade, or nobody responsible, goes last.
 */
export function sortDeadlines<T extends DeadlineListItem>(
  items: Rows<T>,
  sort: DeadlineSort | null | undefined,
  timeZone?: string | null
): T[] {
  const words = (value: string | null | undefined) => (value || '').trim().toLowerCase()
  const lastIfBlank = (a: string, b: string) => (a === b ? 0 : !a ? 1 : !b ? -1 : a.localeCompare(b))
  const compare: Partial<Record<DeadlineSort, (a: T, b: T) => number>> = {
    critical: (a, b) => Number(Boolean(b.isCritical)) - Number(Boolean(a.isCritical)),
    leastProgress: (a, b) => (a.progress ?? 0) - (b.progress ?? 0),
    trade: (a, b) => lastIfBlank(tradeKey(a.trade), tradeKey(b.trade)),
    responsible: (a, b) => lastIfBlank(words(a.assignees?.[0]), words(b.assignees?.[0])),
  }
  const by = sort ? compare[sort] : undefined
  const rows = rowsOf(items)
  const byDue = dueOrder(timeZone)
  return by ? rows.sort((a, b) => by(a, b) || byDue(a, b)) : rows
}

const URGENCY_ORDER: ReadonlyArray<DeadlineUrgency['kind']> = ['overdue', 'today', 'tomorrow', 'soon', 'thisWeek', 'blocked', 'later', 'complete']

export type DeadlineSection<T> = {
  id: string
  title: string
  /** The heading's colour. */
  tone: 'red' | 'amber' | 'green' | null
  items: T[]
}

const DATE_SECTION_TONES: Record<string, DeadlineSection<unknown>['tone']> = { overdue: 'red', thisWeek: 'amber', completed: 'green' }

/**
 * The sections of the list, empty ones left out.
 * - `date`: overdue, this week, next week, later, completed (`DEADLINE_GROUPS`), each by due day, then title.
 * - `location`: `deadlineFloorGroup`, so a deadline on two or more floors is once under "Multiple floors"; `trade`, one
 *   section ignoring case, headed as its first deadline spells it; and
 *   `assignee`, the first name. The most urgent first (overdue, today, tomorrow, soon, this week, blocked, later,
 *   completed), then by due day and title; sections go by their first deadline, then by name.
 */
export function groupDeadlines<T extends DeadlineListItem>(
  items: Rows<T>,
  grouping: DeadlineGrouping,
  sort: DeadlineSort | null | undefined,
  nowMs: number,
  timeZone?: string | null
): DeadlineSection<T>[] {
  const rows = rowsOf(items)
  const sections = grouping === 'date' ? dateSections(rows, nowMs, timeZone) : keyedSections(rows, grouping, nowMs, timeZone)
  return sections.map((section) => ({ ...section, items: sortDeadlines(section.items, sort, timeZone) }))
}

function dateSections<T extends DeadlineListItem>(items: ReadonlyArray<T>, nowMs: number, timeZone?: string | null): DeadlineSection<T>[] {
  const byDue = dueOrder(timeZone)
  const placed = items.map((item) => ({ item, group: deadlineItemDisplay(item, nowMs, timeZone).group }))
  return DEADLINE_GROUPS.map(({ key, label }) => ({
    id: key,
    title: label,
    tone: DATE_SECTION_TONES[key] ?? null,
    items: placed
      .filter((row) => row.group === key)
      .map((row) => row.item)
      .sort(byDue),
  })).filter((section) => section.items.length > 0)
}

function keyedSections<T extends DeadlineListItem>(
  items: ReadonlyArray<T>,
  grouping: Exclude<DeadlineGrouping, 'date'>,
  nowMs: number,
  timeZone?: string | null
): DeadlineSection<T>[] {
  const tradeNames = new Map<string, string>()
  for (const { trade } of items) if (tradeKey(trade) && !tradeNames.has(tradeKey(trade))) tradeNames.set(tradeKey(trade), String(trade).trim())
  const nameOf = (item: T): string => {
    if (grouping === 'location') return deadlineFloorGroup(item) ?? DEADLINE_LIST_COPY.noFloor
    if (grouping === 'trade') return tradeNames.get(tradeKey(item.trade)) ?? DEADLINE_LIST_COPY.noTrade
    return item.assignees?.[0] || DEADLINE_LIST_COPY.nobodyResponsible
  }
  const rank = (item: T) => URGENCY_ORDER.indexOf(deadlineUrgency({ status: item.status, due: at(item.dueMs) }, nowMs, timeZone).kind)
  const byDue = dueOrder(timeZone)
  const sections = new Map<string, { item: T; rank: number }[]>()
  for (const item of items) {
    const name = nameOf(item)
    const rows = sections.get(name) ?? []
    rows.push({ item, rank: rank(item) })
    sections.set(name, rows)
  }
  return [...sections.entries()]
    .map(([title, rows]) => ({ title, rows: rows.sort((a, b) => a.rank - b.rank || byDue(a.item, b.item)) }))
    .sort((a, b) => a.rows[0].rank - b.rows[0].rank || a.title.localeCompare(b.title))
    .map(({ title, rows }) => ({ id: title, title, tone: null, items: rows.map((row) => row.item) }))
}

// MARK: - Empty words

export type DeadlineEmptyText = {
  title: string
  message: string
  action: 'add' | 'clearFilters' | null
  actionLabel: string | null
}

/**
 * What an empty list says, and its button: Clear filters, or Add deadline on All for someone who may add one. A job with
 * no deadlines at all says so even with a filter on, because clearing it would show nothing more (1.164.0).
 */
export function deadlineEmptyText(input: {
  tab?: DeadlineTabKey | null
  filtersActive?: boolean | null
  /** The person has no deadlines on this job at all, whatever the tab or filters. */
  noDeadlines?: boolean | null
  /** Admins and managers; an operative reads that theirs will show here. */
  canManage?: boolean | null
  /** "Project" or "Small Work". */
  contextKind?: string | null
}): DeadlineEmptyText {
  if (input.filtersActive && !input.noDeadlines) {
    return {
      title: DEADLINE_LIST_COPY.noMatchTitle,
      message: DEADLINE_LIST_COPY.noMatchMessage,
      action: 'clearFilters',
      actionLabel: DEADLINE_LIST_COPY.clearFilters,
    }
  }
  const tabTitles: Partial<Record<DeadlineTabKey, string>> = {
    overdue: 'Nothing overdue',
    behindPace: 'Everything on pace',
    thisWeek: 'Nothing due this week',
    completed: 'Nothing completed yet',
  }
  const title = tabTitles[input.tab || 'all']
  if (title) {
    return { title, message: 'Nothing matches this filter right now. Switch back to All to see the full programme.', action: null, actionLabel: null }
  }
  const kind = (input.contextKind || 'Project').toLowerCase()
  return {
    title: 'No deadlines yet',
    message: input.canManage
      ? `Add the key dates for this ${kind} — first fix, sign-offs, handovers — and they will show here in order of urgency.`
      : `Deadlines assigned to you on this ${kind} will show here.`,
    action: input.canManage ? 'add' : null,
    actionLabel: input.canManage ? DEADLINE_LIST_COPY.addDeadline : null,
  }
}

// MARK: - Timeline

export type DeadlineTimelineRow = {
  id: string
  title: string
  view: DeadlineDisplay
  critical: boolean
  /** Beside the title: `view.dueText` when overdue or completed, else the due day. */
  whenText: string
  dueDayText: string
  /** Where the bar starts and how long it is, in days from the left edge; null when none of it is in the six weeks. */
  bar: { from: number; days: number } | null
  /** Where the due date's ◆ goes, in days from the left edge; null outside the six weeks. */
  dueAt: number | null
}

export type DeadlineTimeline = {
  days: number
  /** The day at the left edge. */
  startDayKey: string
  /** Where the line for today goes, in days from the left edge. */
  todayAt: number
  /** "w/c 18 Nov", one for each week. */
  weeks: string[]
  rows: DeadlineTimelineRow[]
  empty: { title: string; message: string } | null
}

const DAY_MS = 86_400_000

/**
 * Six weeks from a week before today, earliest first by start (else due) day, then due day and title: every deadline given that has a due date,
 * completed ones included. The window is counted from noon UTC, as the website has always drawn it, so in a zone 12 or
 * more hours ahead of UTC (Auckland) it starts six days before today, not seven.
 */
export function deadlineTimeline(items: Rows<DeadlineListItem>, nowMs: number, timeZone?: string | null): DeadlineTimeline {
  const days = DEADLINE_TIMELINE_DAYS
  const today = dueDayKey(new Date(nowMs), timeZone)
  const startMs = Date.parse(`${addCalendarDayKeys(today, -7)}T12:00:00.000Z`)
  const startDayKey = dayKeyOf(startMs, timeZone)
  const offset = (ms: number) => calendarDaysBetween(startDayKey, dayKeyOf(ms, timeZone))
  const byDue = dueOrder(timeZone)
  const rows = rowsOf(items)
    .map((item) => ({ item, dueMs: at(item.dueMs)?.getTime(), fromMs: at(item.startMs)?.getTime() ?? at(item.dueMs)?.getTime() }))
    .filter((row): row is typeof row & { dueMs: number; fromMs: number } => row.dueMs != null)
    .map((row) => ({ ...row, fromDay: offset(row.fromMs) }))
    .sort((a, b) => a.fromDay - b.fromDay || byDue(a.item, b.item))
    .map(({ item, dueMs, fromDay }): DeadlineTimelineRow => {
      const view = deadlineItemDisplay(item, nowMs, timeZone)
      const from = Math.max(fromDay, 0)
      const to = Math.min(offset(dueMs) + 1, days)
      const dueAt = offset(dueMs) + 0.5
      const dueDayText = deadlineDayText(dayKeyOf(dueMs, timeZone))
      return {
        id: item.id,
        title: item.title,
        view,
        critical: Boolean(item.isCritical),
        whenText: view.status === 'overdue' || view.group === 'completed' ? view.dueText : dueDayText,
        dueDayText,
        bar: to > 0 && from < days ? { from, days: Math.max(to - from, 0.6) } : null,
        dueAt: dueAt >= 0 && dueAt <= days ? dueAt : null,
      }
    })
  return {
    days,
    startDayKey,
    todayAt: calendarDaysBetween(startDayKey, today) + 0.5,
    weeks: Array.from({ length: days / 7 }, (_, week) => `w/c ${deadlineShortDayText(dayKeyOf(startMs + week * 7 * DAY_MS, timeZone))}`),
    rows,
    empty: rows.length > 0 ? null : { title: DEADLINE_LIST_COPY.timelineEmptyTitle, message: DEADLINE_LIST_COPY.timelineEmptyMessage },
  }
}

// MARK: - The whole list

export type DeadlineListInput = DeadlineFilters & {
  /**
   * The deadlines the person sees (`scopedDeadlines`), each row of the stored list through `parseDeadlineItem`, in any
   * order: the list puts them in its own. One stored with no due date has `dueMs` null, never today.
   */
  items: Rows<DeadlineListItem>
  tab?: DeadlineTabKey | null
  sort?: DeadlineSort | null
  grouping?: DeadlineGrouping | null
  canManage?: boolean | null
  contextKind?: string | null
  /** The company's users documents, so someone filed under two ids is one choice; without it an id is a person. */
  roster?: DeadlinePeopleRoster
  nowMs: number
  timeZone?: string | null
}

export type DeadlineList = {
  /** The tabs with their counts, and the summary line: over every deadline given, never narrowed by a filter. */
  tabs: { key: DeadlineTabKey; label: string; count: number }[]
  summary: string
  tradeOptions: string[]
  /** The one of `tradeOptions` to show as chosen: it can be spelled with other capitals than the one given. */
  tradeValue: string
  locationOptions: string[]
  responsibleOptions: DeadlineResponsibleOption[]
  /** The value of `responsibleOptions` to show as chosen; it can differ from the one given once the roster has loaded. */
  responsibleValue: string
  filtersActive: boolean
  groups: {
    id: string
    title: string
    tone: DeadlineSection<unknown>['tone']
    /** Floors are left off the cards of a section that is itself one floor. */
    showFloors: boolean
    /** The Completed section on All, by due date, has a Hide / Show button; it opens shown. */
    canCollapse: boolean
    rows: DeadlineCard[]
  }[]
  /** The timeline of the same tab and filters. */
  timeline: DeadlineTimeline
  /** Null when there is a section to show. */
  empty: DeadlineEmptyText | null
}

/**
 * A job's deadline list as every app draws it. The deadlines are first put in order of due day here, two on
 * the same day A to Z by title, so every app gets the same rows and choices whatever order it gives them in. The
 * smaller functions do not do this; they work from the order they are given.
 */
export function deadlineList(input: DeadlineListInput): DeadlineList {
  const { nowMs, timeZone } = input
  const items = rowsOf(input.items).sort(dueOrder(timeZone))
  const tab = input.tab || 'all'
  const grouping = input.grouping || 'date'
  const inputs = items.map(displayInput)
  const counts = deadlineTabCounts(inputs, nowMs, timeZone)
  const shown = filterDeadlines(items, input, nowMs, timeZone, input.roster)
  const groups = groupDeadlines(shown, grouping, input.sort, nowMs, timeZone).map((section) => ({
    id: section.id,
    title: section.title,
    tone: section.tone,
    showFloors: grouping !== 'location' || section.id === DEADLINE_MULTIPLE_FLOORS_GROUP,
    canCollapse: grouping === 'date' && section.id === 'completed' && tab === 'all',
    rows: section.items.map((item) => deadlineCard(item, nowMs, timeZone)),
  }))
  const filtersActive = deadlineFiltersActive(input)
  const tradeOptions = deadlineTradeOptions(items)
  const { trade } = given(input)
  return {
    tabs: DEADLINE_TABS.map(({ key, label }) => ({ key, label, count: counts[key] })),
    summary: deadlineSummaryLine(inputs, nowMs, timeZone),
    tradeOptions,
    tradeValue: tradeOptions.find((option) => tradeKey(option) === tradeKey(trade)) ?? trade,
    locationOptions: deadlineLocationOptions(items),
    responsibleOptions: deadlineResponsibleOptions(items, input.roster),
    responsibleValue: pickedResponsible(given(input).responsible, personKeyReader(input.roster)),
    filtersActive,
    groups,
    timeline: deadlineTimeline(shown, nowMs, timeZone),
    empty: groups.length > 0 ? null : deadlineEmptyText({ ...input, tab, filtersActive, noDeadlines: items.length === 0 }),
  }
}
