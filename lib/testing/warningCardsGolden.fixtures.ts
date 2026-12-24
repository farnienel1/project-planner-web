/**
 * P63 / P64: web's Warnings cards, Dismiss requests, admin notice and qualification dismissal, run through web's own
 * functions and its rendered screen. `warningCardsGolden.json` was recorded at 1.147.0, before the rules moved into
 * `lib/canonical/warningCards.ts`; `warningCardsGolden.test.ts` runs the same cases again and compares.
 * Three things about that recording. The notices (`dismiss`) were recorded again for one change, "an" before a vowel; with
 * "a" put back, every case still equalled the first recording. And at 1.147.0 the page passed
 * `dismissQualificationWarning` a `dismissKey`; the function now works it out. `qualification` is what the 1.147.0
 * function wrote when given `qual|O|q1|2026-11-01`, the key that row carried. And 1.163.0 changed one sentence on an
 * expired qualification's card ("for everyone" was "on web and iOS"): `screenRecord` puts the old sentence back before
 * it compares, so the recording still proves the rest of the screen.
 */
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { organizationTimeZone, mergeMinuteIntervals, leaveCoverageRows, qualificationExpiryRows, unverifiedOperativeRows } from '../canonical/index'
import { dateFromDayKey, dayKey } from '../ios-parity/londonTime'
import { setActiveOrganizationTimeZone } from '../orgTime/activeOrganizationZone'
import { analyse, clashMinutesFor, displayTitle, formatDuration, FULL_DAY_WINDOW, placeWord, timeText, type ClashTimelineEntry } from '../warnings/clashTimeline'
import { groupUnbookedWarningsByDay, type UnbookedLabourWarning } from '../warnings/unbookedLabourWarnings'
import {
  leaveDismissRequest,
  managerClashDismissRequest,
  materialsDismissRequest,
  operativeClashDismissRequest,
  unbookedDayDismissRequest,
  unverifiedDismissRequest,
  warningRemovedNotice,
} from '../warnings/warningDismissRequest'
import { loadWithFakeFirestore, resetFirestore, writes } from './firestoreFake'

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value ?? null))
const sha = (value: unknown) => createHash('sha256').update(typeof value === 'string' ? value : JSON.stringify(plain(value))).digest('hex')

/** A small seeded generator, so the random cases are the same on every run. */
function random(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (max: number) => Math.floor(next() * max)
  return { next, int, pick: <T>(list: readonly T[]) => list[int(list.length)] }
}
type Random = ReturnType<typeof random>

const NAMES = ['Ann Lee', 'bob Smith', 'Bob Smith', 'Zoë Kay', "Pat O'Neil", 'Łukasz Nowak', 'Dave Jones', '']
const DAYS = ['2026-01-01', '2026-03-29', '2026-05-04', '2026-09-02', '2026-10-25', '2026-11-17', '2026-12-31', '2027-02-28']
const LONDON = organizationTimeZone('GB')
const ZONES = [LONDON, 'America/New_York', 'Pacific/Auckland']

function entry(r: Random, index: number): ClashTimelineEntry {
  const start = r.int(96) * 15
  const span = r.pick([0, 15, 45, 60, 150, 480, 1380, 1440])
  const job = r.pick([undefined, 'J-1042', 'C646'])
  return {
    bookingId: `B${index}`,
    jobNumber: job,
    siteName: r.pick([undefined, 'Station Road', 'The & "Old" Mill']),
    locationLabel: r.pick(['Office', 'Working from home', 'J-1042 Station Road']),
    timeLabel: r.pick(['07:30–16:00', 'Full day', 'All day', 'AM']),
    startMinutes: start,
    endMinutes: Math.min(start + span, 1800),
    hoursLabel: r.pick(['8h', 'Full day', '4h']),
  }
}

function leaveRows(day: string, slot: string, bookings: Array<{ id: string; start: string; end: string }>) {
  return leaveCoverageRows({
    timeZone: LONDON, startDayKey: day, endDayKey: day, includeWeekends: true,
    day: { standardDayStart: '07:30', standardDayEnd: '16:00', breakWindowStart: '12:00', breakWindowEnd: '12:30' },
    people: [{ personKey: 'U-SAM', name: 'Sam Site', userId: 'U-SAM', operativeIds: ['O-SAM'] }],
    leave: [{ id: 'L1', userId: 'U-SAM', startDayKey: day, endDayKey: day, timeSlot: slot, approved: true }],
    bookings: bookings.map((b) => ({ id: b.id, operativeId: 'O-SAM', dayKey: day, timeSlot: 'CUSTOM_HOURS', workStartTime: b.start, workEndTime: b.end, label: `J-${b.id}` })),
  } as never)
}

export function dismissRecord() {
  const r = random(52)
  const out: Record<string, unknown> = {}
  const many: unknown[] = []
  for (const zone of ZONES) {
    setActiveOrganizationTimeZone(zone)
    for (let i = 0; i < 400; i += 1) {
      const day = r.pick(DAYS)
      const date = dateFromDayKey(day, zone)
      const entries = Array.from({ length: 1 + r.int(4) }, (_, n) => entry(r, n))
      const pairs = Array.from({ length: r.int(4) }, () => ({ bookingAId: r.pick(['b1', 'B2', 'b3']), bookingBId: r.pick(['b4', 'B1', 'b2']) }))
      const operative = operativeClashDismissRequest({ resolutionKey: r.pick(['b1|b2', 'B1|b2', ' ', 'b2|b4']), pairs, operativeName: r.pick(NAMES), date, entries } as never, zone)
      const manager = managerClashDismissRequest({ resolutionKey: `mgr-clash-M-${day}-0`, personName: r.pick(NAMES), date, entries }, zone)
      const people = Array.from({ length: r.int(5) }, (_, n) => ({ id: r.pick([`unbooked-${n}`, 'UNBOOKED-0']), operativeName: r.pick(NAMES) }))
      const unbooked = unbookedDayDismissRequest(date, people, zone)
      const missing = Array.from({ length: r.int(3) }, () => { const start = r.int(90) * 15; return { start, end: start + 15 + r.int(20) * 15 } })
      const leave = leaveDismissRequest({ id: `leave-${i}`, title: 'Half-day unbooked', personName: r.pick(NAMES), date, message: 'The PM is not booked.', missing, missingHours: Math.round(r.next() * 900) / 100 }, zone)
      const materials = materialsDismissRequest({ id: `materials-j-${day}`, title: 'Material order not placed', projectLabel: r.pick(['J-1 Mill', '']), message: 'No materials.' })
      const unverified = unverifiedDismissRequest({ id: `unverified-${i}`, message: 'Sam has not verified their account' })
      const sent = [operative, manager, unbooked, leave, materials, unverified]
      // The fields web had when this was recorded; the rulebook also names the clash (`label`) and the row's id and key.
      const requests = sent.map(({ kind, keys, title, detail }) => ({ kind, keys, title, detail }))
      const notices = sent.map((request) => {
        const { title, message } = warningRemovedNotice({ actorName: r.pick(['Pat Lee', ' ', 'jo@x.test']), request })
        return { title, message }
      })
      if (i < 4) out[`${zone} ${i}`] = plain({ requests, notices })
      many.push({ requests, notices })
    }
  }
  setActiveOrganizationTimeZone(null)
  out.sha256 = sha(many)
  return out
}

function unbookedWarnings(r: Random, zone: string, count: number): UnbookedLabourWarning[] {
  return Array.from({ length: count }, (_, i) => {
    const day = r.pick(DAYS)
    const name = r.pick(NAMES)
    return { id: `unbooked-${i}-${day}`, operativeId: `O${i}`, operativeName: name, userId: r.pick([`U${i}`, undefined]), date: dateFromDayKey(day, zone), missingHours: r.pick([8, 7.5, 3.25, 0.5]), message: `${name} is missing 8h.` } as UnbookedLabourWarning
  })
}

export function groupRecord() {
  const r = random(64)
  const all: unknown[] = []
  let first: unknown = null
  for (const zone of ZONES) {
    setActiveOrganizationTimeZone(zone)
    for (let i = 0; i < 150; i += 1) {
      const groups = groupUnbookedWarningsByDay(unbookedWarnings(r, zone, r.int(12))).map((group) => ({ ...group, day: dayKey(group.date) }))
      first ??= groups.length > 2 ? plain(groups) : null
      all.push(groups)
    }
  }
  setActiveOrganizationTimeZone(null)
  return { first, sha256: sha(all) }
}

export function timelineRecord() {
  const r = random(7)
  const all: unknown[] = []
  for (let i = 0; i < 2000; i += 1) {
    const entries = Array.from({ length: 1 + r.int(5) }, (_, n) => entry(r, n))
    const analysis = analyse(entries, FULL_DAY_WINDOW)
    all.push({
      analysis, words: formatDuration(analysis.minutes), places: placeWord(entries.length),
      rows: entries.map((e) => [displayTitle(e), timeText(e), formatDuration(clashMinutesFor(e, FULL_DAY_WINDOW, analysis))]),
      merged: mergeMinuteIntervals(entries.map((e) => ({ start: e.startMinutes, end: e.endMinutes }))).length,
    })
  }
  return { first: plain(all.slice(0, 3)), sha256: sha(all) }
}

/** The whole Warnings list as web renders it, for an admin who may dismiss and for a viewer who may not. */
const DISMISS_NOTE = 'Dismissing hides this for everyone until a new expiry date is saved.'
const DISMISS_NOTE_RECORDED = 'Dismissing hides this on web and iOS until a new expiry date is saved.'

export async function screenRecord() {
  ;(createRequire(import.meta.url).extensions as Record<string, unknown>)['.css'] = () => {}
  const { WarningsScreen } = await import('../../components/warnings/WarningsScreen')
  const r = random(116)
  const out: Record<string, unknown> = {}
  const texts: string[] = []
  const admin = { id: 'A', firstName: 'Pat', surname: 'Lee', email: 'a@x.test', organizationId: 'org', role: 'admin', isActive: true, permissions: { adminAccess: true } }
  for (let i = 0; i < 40; i += 1) {
    const day = r.pick(DAYS)
    const date = dateFromDayKey(day, LONDON)
    const clash = (kind: string) => ({
      id: `${kind}-${i}`, resolutionKey: `${kind}-${i}`, bookingAId: 'B0', bookingBId: 'B1', operativeId: 'O', operativeName: r.pick(NAMES), personName: r.pick(NAMES), date,
      entries: Array.from({ length: 2 + r.int(3) }, (_, n) => entry(r, n)), pairs: [{ bookingAId: 'B0', bookingBId: 'B1' }],
    })
    const leave = [
      ...leaveRows(day, r.pick(['AM', 'PM']), r.pick([[], [{ id: '7', start: '13:00', end: '14:00' }]])),
      ...leaveRows(day, 'FULL DAY', [{ id: '9', start: '08:00', end: '11:15' }]),
    ].map((row) => ({ ...row, date }))
    const qualification = qualificationExpiryRows({
      referenceIso: `${day}T09:00:00Z`, timeZone: LONDON,
      operatives: [{ id: 'O', isActive: true, name: 'Dave Jones', expiries: [{ qualificationId: 'q1', name: 'CSCS', expiryIso: `${day.slice(0, 7)}-01T00:00:00Z` }, { qualificationId: 'q2', name: 'IPAF', expiryIso: `${day}T12:00:00Z` }] }],
    }).map((row) => ({ ...row, date }))
    const unverified = unverifiedOperativeRows({
      referenceIso: `${day}T09:00:00Z`, timeZone: LONDON,
      operatives: [{ id: 'O2', email: 'n@x.test', name: 'New Person' }], people: [{ email: 'n@x.test', passwordSet: false, createdAtIso: '2025-01-01T00:00:00Z', isOperativeMode: true }],
    })
    const props = {
      organizationName: 'Raccord', user: admin, users: [admin], operatives: [], smallWorkIds: new Set(['sw']), sortDirection: r.pick(['oldest', 'newest']), onSortDirectionChange: () => {},
      clashWarnings: [clash('clash')], managerClashWarnings: [clash('mgr')], unbookedWarnings: unbookedWarnings(r, LONDON, 1 + r.int(6)), leaveWarnings: leave,
      materialWarnings: [{ id: `materials-${i}`, type: 'missed_material_order', title: 'Material order not placed', projectId: r.pick(['sw', 'p']), projectLabel: 'J-1 Mill', date, unorderedCount: 1, message: 'One line is not ordered.' }],
      qualificationWarnings: qualification, unverifiedWarnings: unverified,
      onAcceptClash: async () => {}, onDeleteBooking: async () => {}, onDeleteManagerBooking: async () => {}, canRemoveClashEntry: () => true,
      ...(i % 2 ? { onDismissWarning: async () => {}, onDismissQualification: async () => {} } : {}),
    }
    const shown = renderToStaticMarkup(createElement(WarningsScreen as never, props))
    // Every screen here has one expired qualification, except on the first of a month.
    if (shown.includes(DISMISS_NOTE) !== !day.endsWith('-01') || shown.includes(DISMISS_NOTE_RECORDED)) throw new Error(`The Dismiss note is not on the ${day} screen as expected`)
    const html = shown.replaceAll(DISMISS_NOTE, DISMISS_NOTE_RECORDED)
    texts.push(html)
    // The visible words, so a failure says what changed.
    if (i < 3) out[`words ${i}`] = html.replace(/<path[^>]*>|<\/?[a-z][^>]*>/g, '|').replace(/\|+/g, '|')
  }
  out.sha256 = sha(texts)
  return out
}

export async function qualificationRecord() {
  const { dismissQualificationWarning } = loadWithFakeFirestore<typeof import('../warnings/dismissedWarningStorage')>('../warnings/dismissedWarningStorage.ts')
  resetFirestore()
  await dismissQualificationWarning({ organizationId: 'org', operativeId: 'O', qualificationId: 'q1', expiryDayKey: '2026-11-01', dismissedByUserId: 'A' })
  return plain(writes)
}

export async function goldenRecord() {
  return { dismiss: dismissRecord(), groups: groupRecord(), timeline: timelineRecord(), screen: await screenRecord(), qualification: await qualificationRecord() }
}
