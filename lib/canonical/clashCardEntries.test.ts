/** P544: from the stored booking documents to a clash's card and its Dismiss question, with nothing worked out by an app. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEFAULT_PAYROLL_POLICY,
  clashCardEntry,
  managerClashCards,
  managerClashRows,
  operativeClashCards,
  operativeClashRows,
  parseBookingDocument,
  parseManagerSiteBookingDocument,
  parseProjectDocument,
  parseSmallWorkDocument,
  warningCard,
  warningDismissRequest,
} from './index'

const LONDON = 'Europe/London'
const stamp = (iso: string) => ({ seconds: Date.parse(iso) / 1000, nanoseconds: 0 })
const labour = (id: string, over: Record<string, unknown> = {}) => {
  const read = parseBookingDocument(
    id,
    { operativeId: 'OP-1', projectId: 'P1', date: stamp('2026-11-17T00:00:00Z'), timeSlot: 'FULL DAY', status: 'Confirmed', bookedBy: 'Ann', ...over },
    { timeZone: LONDON }
  )
  assert.ok(read.ok)
  return read.booking
}
const place = (id: string, over: Record<string, unknown> = {}) => {
  const read = parseManagerSiteBookingDocument(
    id,
    { userId: 'U-1', date: stamp('2026-11-17T00:00:00Z'), timeSlot: 'FULL_DAY', locationType: 'office', ...over },
    { timeZone: LONDON }
  )
  assert.ok(read.ok)
  return read.booking
}
const jobs = [
  parseProjectDocument('P1', { jobNumber: 'C123', siteName: 'Station Rd' }, { timeZone: LONDON })!,
  parseSmallWorkDocument('S1', { jobNumber: 'S9', siteName: 'Mill Lane' }, { timeZone: LONDON })!,
]
const users = [
  { id: 'OP-1', firstName: 'Pat', surname: 'Lee', role: 'operative', isActive: true, permissions: { operativeMode: true } },
  { id: 'U-1', firstName: 'Mo', surname: 'Khan', role: 'manager', isActive: true, permissions: { manager: true } },
]
const shared = { operatives: [], users, jobs, day: DEFAULT_PAYROLL_POLICY, timeZone: LONDON }

test('An operative clash goes from the stored documents to the card and the Dismiss question', () => {
  const input = {
    ...shared,
    bookings: [labour('B1'), labour('B2', { projectId: 'S1', timeSlot: 'CUSTOM_HOURS', workStartTime: '13:00', workEndTime: '18:00' })],
  }
  const [clash, ...rest] = operativeClashCards(input)
  assert.equal(rest.length, 0)
  assert.deepEqual(clash.entries, [
    { bookingId: 'B1', jobNumber: 'C123', siteName: 'Station Rd', isSmallWorks: false, locationLabel: 'C123 Station Rd', timeLabel: 'FULL DAY', startMinutes: 450, endMinutes: 960, hoursLabel: '8h' },
    { bookingId: 'B2', jobNumber: 'S9', siteName: 'Mill Lane', isSmallWorks: true, locationLabel: 'S9 Mill Lane', timeLabel: '13:00–18:00', startMinutes: 780, endMinutes: 1080, hoursLabel: '6h' },
  ])
  assert.equal(clash.card.title, 'Operative booking clash')
  assert.equal(clash.card.sentenceText, 'Pat Lee is booked in two places on Tue 17 Nov.')
  assert.deepEqual(clash.card.overlap, { text: '3h overlap', window: '13:00–16:00', peak: null })
  assert.deepEqual(clash.card.entries.map((entry) => [entry.jobNumber, entry.title, entry.time]), [['C123', 'Station Rd', 'All day'], ['S9', 'Mill Lane', '13:00–18:00']])
  assert.equal(clash.dismiss.detail, 'Pat Lee on Tue 17 Nov 2026: Operative booking clash. C123 (Station Rd) · S9 (Mill Lane). 3h overlap.')
  // The card and the question are exactly what the two shared functions give for these rows.
  const [row] = operativeClashRows(input)
  const facts = { kind: 'operativeClash' as const, personName: row.name, dayKey: row.dayKey, entries: clash.entries }
  assert.deepEqual(clash.card, warningCard(facts))
  assert.deepEqual(clash.dismiss, warningDismissRequest({ ...facts, resolutionKey: row.group.resolutionKey, pairs: row.group.pairs }))
  assert.deepEqual({ ...clash, entries: undefined, card: undefined, dismiss: undefined }, { ...row, entries: undefined, card: undefined, dismiss: undefined })
})

test('A manager clash of a labour booking, a custom place and a job that is gone', () => {
  const input = {
    ...shared,
    bookings: [labour('B1', { operativeId: 'u-1', timeSlot: 'AM' })],
    managerBookings: [
      place('M1', { locationType: 'custom', customLocationName: 'Yard', timeSlot: 'CUSTOM_HOURS', workStartTime: '09:00', workEndTime: '11:00' }),
      place('M2', { locationType: 'project', locationId: 'GONE' }),
    ],
  }
  const [clash, ...rest] = managerClashCards(input)
  assert.equal(rest.length, 0)
  const byId = new Map(clash.entries.map((entry) => [entry.bookingId, entry]))
  assert.deepEqual([...byId.keys()].sort(), ['B1', 'M1', 'M2'])
  assert.equal(byId.get('M1')!.locationLabel, 'Yard')
  assert.equal(byId.get('M1')!.managerBookingId, 'M1')
  assert.equal(byId.get('M2')!.locationLabel, 'Project')
  assert.equal(byId.get('M2')!.jobNumber, undefined)
  assert.equal(byId.get('B1')!.managerBookingId, undefined)
  assert.equal(clash.personLevel, 'manager')
  assert.equal(clash.card.title, 'Manager booking clash')
  assert.equal(clash.card.overlap!.peak, 'up to 3 at once')
  assert.deepEqual(clash.dismiss.keys, [managerClashRows(input)[0].group.resolutionKey])
})

test('A booking gives the same row whether the day comes as the instant, `dateMs` or the day key', () => {
  const { dateMs, ...rest } = labour('B1')
  const options = { kind: 'operative' as const, job: jobs[0], day: DEFAULT_PAYROLL_POLICY, timeZone: LONDON }
  const row = clashCardEntry({ ...rest, dateMs }, options)
  assert.deepEqual(clashCardEntry({ ...rest, date: new Date(dateMs) }, options), row)
  assert.deepEqual(clashCardEntry({ ...rest, date: new Date(dateMs).toISOString() }, options), row)
  assert.deepEqual(clashCardEntry({ ...rest, dayKey: '2026-11-17' }, options), row)
  assert.deepEqual(clashCardEntry(rest, { ...options, dayKey: '2026-11-17' }), row)
  const pair = [labour('B1'), labour('B2')]
  const asDates = pair.map(({ dateMs: ms, ...booking }) => ({ ...booking, date: new Date(ms) }))
  assert.deepEqual(operativeClashCards({ ...shared, bookings: asDates }), operativeClashCards({ ...shared, bookings: pair }))
})

test('A booking with no day that can be read is in no clash, and its row never throws', () => {
  const [one, two] = [labour('B1'), labour('B2')]
  assert.deepEqual(operativeClashCards({ ...shared, bookings: [one, { ...two, dateMs: null }] }), [])
  assert.deepEqual(operativeClashCards({ ...shared, bookings: [one, { ...two, date: 'rubbish' }] }), [])
  const row = clashCardEntry({ id: 'X' }, { kind: 'operative' })
  assert.deepEqual([row.locationLabel, row.startMinutes, row.endMinutes], ['Project', 450, 960])
})

test('Each booking is read under the working hours in effect on its own day', () => {
  const later = { ...DEFAULT_PAYROLL_POLICY, standardDayStart: '06:00', standardDayEnd: '14:30' }
  const state = { current: DEFAULT_PAYROLL_POLICY, prior: null, effectiveFrom: null, scheduled: { policy: later, effectiveFrom: '2026-11-18' } }
  const at = (iso: string) => clashCardEntry(labour('B1', { date: stamp(iso) }), { kind: 'operative', job: jobs[0], day: state, timeZone: LONDON })
  assert.deepEqual([at('2026-11-17T00:00:00Z').startMinutes, at('2026-11-18T00:00:00Z').startMinutes], [450, 360])
})

test('Plain JSON in and out', () => {
  const input = { ...shared, bookings: [labour('B1'), labour('B2')], managerBookings: [place('M1'), place('M2', { locationType: 'workFromHome' })] }
  const plain = JSON.parse(JSON.stringify(input))
  assert.deepEqual(operativeClashCards(plain), operativeClashCards(input))
  assert.deepEqual(JSON.parse(JSON.stringify(managerClashCards(plain))), managerClashCards(input))
})

test('An erased person has no double-booking row or card; everyone else keeps theirs (P598)', () => {
  const bookings = [labour('B1'), labour('B2', { projectId: 'S1' }), labour('B3', { operativeId: 'OP-9' }), labour('B4', { operativeId: 'OP-9', projectId: 'S1' })]
  const managerBookings = [place('M1'), place('M2', { locationType: 'workingFromHome' }), place('M3', { userId: 'U-9' }), place('M4', { userId: 'U-9' })]
  const erased = [
    { id: 'OP-9', email: '', firstName: 'Deleted', surname: 'user', role: 'operative', isActive: false },
    { id: 'U-9', email: '', firstName: 'Deleted user', surname: '', role: 'manager', isActive: true, permissions: { manager: true } },
  ]
  const input = { ...shared, users: [...users, ...erased], bookings, managerBookings }
  const labourOf = (row: { group: { bookingIds: string[] } }) => row.group.bookingIds
  assert.deepEqual(operativeClashRows(input).map(labourOf), [['B1', 'B2']])
  assert.deepEqual(operativeClashCards(input).map(labourOf), [['B1', 'B2']])
  assert.deepEqual(managerClashRows(input).map((row) => row.group.userId), ['U-1'])
  assert.deepEqual(managerClashCards(input).map((row) => row.group.userId), ['U-1'])
  // The same bookings with nobody erased: both people are listed.
  const live = { ...input, users: [...users, { ...erased[0], firstName: 'Ada', surname: 'Orr' }, { ...erased[1], firstName: 'Bo', surname: 'Fox' }] }
  assert.equal(operativeClashRows(live).length, 2)
  assert.equal(managerClashRows(live).length, 2)
})

test("A Full day on a Saturday without stored times is measured with Saturday's own hours", () => {
  const date = stamp('2026-11-21T00:00:00Z') // a Saturday: 07:30 to 13:00 in the default working hours
  const [clash] = operativeClashCards({
    ...shared,
    bookings: [labour('B1', { date }), labour('B2', { date, projectId: 'S1', timeSlot: 'CUSTOM_HOURS', workStartTime: '09:30', workEndTime: '13:30' })],
  })
  const full = clash.entries.find((entry) => entry.bookingId === 'B1')!
  assert.deepEqual([full.startMinutes, full.endMinutes], [450, 780])
  assert.match(JSON.stringify(clash.card), /3\.5/)
  // The same booking on a weekday keeps the weekday's own hours.
  const weekday = clashCardEntry(labour('B1'), { kind: 'operative', job: jobs[0], day: DEFAULT_PAYROLL_POLICY, timeZone: LONDON })
  assert.deepEqual([weekday.startMinutes, weekday.endMinutes], [450, 960])
})
