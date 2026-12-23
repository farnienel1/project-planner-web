/**
 * Rulebook §10 (Android P430): My Schedule's "Add this week to Calendar". The `.ics` is read back here by a small parser
 * of its own (below), never by the code under test.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_PAYROLL_POLICY } from './organizationSettings.ts'
import { slotInterval } from './engine.ts'
import { bookingStandardDayOn, type PayrollTimePolicyState } from './payrollPolicySchedule.ts'
import {
  SCHEDULE_CALENDAR_COPY,
  scheduleCalendarEvents,
  scheduleCalendarFileMessage,
  scheduleCalendarFileName,
  scheduleCalendarIcs,
  scheduleCalendarLeftOutMessage,
  scheduleCalendarName,
  scheduleCalendarPackedEvent,
  scheduleCalendarResultMessage,
  type ScheduleCalendarLabourBooking,
  type ScheduleCalendarManagerBooking,
} from './scheduleCalendar.ts'

const LONDON = 'Europe/London'
const NEW_YORK = 'America/New_York'
const STAMP = '2026-12-20T09:15:30.123Z'
const POLICY = { ...DEFAULT_PAYROLL_POLICY, standardDayStart: '07:30', standardDayEnd: '16:00', breakWindowStart: '12:00', breakWindowEnd: '12:30' }
const PLACES = [{ id: 'J-ONE', jobNumber: 'C123', siteName: 'Station Rd' }]

const labour = (row: Partial<ScheduleCalendarLabourBooking> & { id: string; dayKey: string }): ScheduleCalendarLabourBooking => ({
  projectId: 'j-one',
  timeSlot: 'FULL_DAY',
  status: 'Confirmed',
  ...row,
})
const manager = (row: Partial<ScheduleCalendarManagerBooking> & { id: string; dayKey: string }): ScheduleCalendarManagerBooking => ({
  locationType: 'office',
  timeSlot: 'FULL_DAY',
  ...row,
})
const run = (input: Partial<Parameters<typeof scheduleCalendarEvents>[0]>) =>
  scheduleCalendarEvents({ places: PLACES, policyState: POLICY, timeZone: LONDON, ...input })
const one = (input: Partial<Parameters<typeof scheduleCalendarEvents>[0]>) => {
  const { events, leftOut } = run(input)
  assert.equal(events.length, 1, JSON.stringify(leftOut))
  return events[0]
}
const times = (event: { startLocal: string; endLocal: string; startIso: string; endIso: string }) => [
  event.startLocal,
  event.endLocal,
  event.startIso,
  event.endIso,
]

// MARK: - A parser of our own (RFC 5545)

type IcsProperty = { name: string; params: string; value: string }
type IcsBlock = { name: string; properties: IcsProperty[]; children: IcsBlock[] }

function parseIcs(file: string): IcsBlock {
  assert.ok(file.endsWith('\r\n'), 'ends with CRLF')
  assert.equal(file.replace(/\r\n/g, '').search(/[\r\n]/), -1, 'every line break is CRLF')
  const physical = file.slice(0, -2).split('\r\n')
  for (const line of physical) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `line over 75 octets: ${line}`)
    assert.ok(!Buffer.from(line, 'utf8').toString('utf8').includes('\uFFFD'), `split character: ${line}`)
  }
  const logical: string[] = []
  for (const line of physical) {
    if (line.startsWith(' ')) logical[logical.length - 1] += line.slice(1)
    else logical.push(line)
  }
  const root: IcsBlock = { name: '', properties: [], children: [] }
  const stack = [root]
  for (const line of logical) {
    const match = /^([A-Z-]+)((?:;[^:]*)?):(.*)$/s.exec(line)
    assert.ok(match, `not a property: ${line}`)
    const [, name, params, value] = match
    if (name === 'BEGIN') {
      const block = { name: value, properties: [], children: [] }
      stack[stack.length - 1].children.push(block)
      stack.push(block)
    } else if (name === 'END') {
      assert.equal(stack.pop()?.name, value)
    } else {
      stack[stack.length - 1].properties.push({ name, params, value })
    }
  }
  assert.equal(stack.length, 1, 'every block closed')
  assert.equal(root.children.length, 1)
  return root.children[0]
}

function unescapeText(value: string): string {
  let out = ''
  for (let i = 0; i < value.length; i += 1) {
    if (value[i] !== '\\') {
      assert.ok(value[i] !== ',' && value[i] !== ';', `unescaped ${value[i]}`)
      out += value[i]
      continue
    }
    i += 1
    assert.ok('\\;,nN'.includes(value[i]), `bad escape \\${value[i]}`)
    out += value[i] === 'n' || value[i] === 'N' ? '\n' : value[i]
  }
  return out
}

const property = (block: IcsBlock, name: string): string => {
  const found = block.properties.filter((row) => row.name === name)
  assert.equal(found.length, 1, `${block.name} has one ${name}`)
  return found[0].value
}

const utcMs = (value: string): number => {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value)
  assert.ok(match, `not a UTC time: ${value}`)
  const [y, m, d, h, min, s] = match.slice(1).map(Number)
  return Date.UTC(y, m - 1, d, h, min, s)
}

// MARK: - Which hours

test('P430 labour full day, AM, PM and custom: the slot’s hours, the iPhone’s titles', () => {
  const { events, leftOut, leftOutMessage } = run({
    labour: [
      labour({ id: 'full', dayKey: '2026-12-21' }),
      labour({ id: 'am', dayKey: '2026-12-22', timeSlot: 'AM' }),
      labour({ id: 'pm', dayKey: '2026-12-22', timeSlot: 'PM' }),
      labour({ id: 'custom', dayKey: '2026-12-23', timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '17:15' }),
      labour({ id: 'nobreak', dayKey: '2026-12-24', timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '17:15', isBreakRemoved: true }),
    ],
  })
  assert.deepEqual(events.map((event) => [event.id, event.title, event.startLocal, event.endLocal]), [
    ['full', 'C123 Station Rd – FULL DAY', '2026-12-21T07:30', '2026-12-21T16:00'],
    ['am', 'C123 Station Rd – 07:30–12:00', '2026-12-22T07:30', '2026-12-22T12:00'],
    ['pm', 'C123 Station Rd – 12:30–16:00', '2026-12-22T12:30', '2026-12-22T16:00'],
    ['custom', 'C123 Station Rd – 08:00–17:15', '2026-12-23T08:00', '2026-12-23T17:15'],
    ['nobreak', 'C123 Station Rd – 08:00–17:15 · no break', '2026-12-24T08:00', '2026-12-24T17:15'],
  ])
  assert.ok(events.every((event) => event.collection === 'bookings' && event.timeZone === LONDON))
  assert.deepEqual([leftOut, leftOutMessage], [[], ''])
})

test('P430 labour and manager schedule bookings together, earliest first; each place in the iPhone’s words', () => {
  const { events } = run({
    managerSchedule: [
      manager({ id: 'site', dayKey: '2026-12-25', locationType: 'project', locationId: 'J-ONE', timeSlot: 'PM' }),
      manager({ id: 'gone', dayKey: '2026-12-25', locationType: 'small_works', locationId: 'missing' }),
      manager({ id: 'custom', dayKey: '2026-12-24', locationType: 'custom', customLocationName: 'Merchant' }),
      manager({ id: 'wfh', dayKey: '2026-12-22', locationType: 'working_from_home', timeSlot: 'AM' }),
      manager({ id: 'office', dayKey: '2026-12-21' }),
    ],
    labour: [labour({ id: 'lab', dayKey: '2026-12-23' })],
  })
  assert.deepEqual(events.map((event) => [event.id, event.collection, event.title]), [
    ['office', 'managerSiteBookings', 'Office – FULL DAY'],
    ['wfh', 'managerSiteBookings', 'Working From Home – AM'],
    ['lab', 'bookings', 'C123 Station Rd – FULL DAY'],
    ['custom', 'managerSiteBookings', 'Merchant – FULL DAY'],
    ['gone', 'managerSiteBookings', 'Site – FULL DAY'],
    ['site', 'managerSiteBookings', 'C123 Station Rd – PM'],
  ])
})

test('P430 a job this device has not loaded is still exported', () => {
  assert.equal(one({ labour: [labour({ id: 'x', dayKey: '2026-12-21', projectId: 'not-loaded' })] }).title, 'Scheduled work – FULL DAY')
  assert.equal(one({ labour: [labour({ id: 'x', dayKey: '2026-12-21', projectId: null })], places: null }).title, 'Scheduled work – FULL DAY')
})

test('P430 a finish past midnight is on the next day, in either collection and over a month end', () => {
  const night = { timeSlot: 'CUSTOM_HOURS', workStartTime: '22:00', workEndTime: '06:00' }
  assert.deepEqual(times(one({ labour: [labour({ id: 'n', dayKey: '2026-12-24', ...night })] })), [
    '2026-12-24T22:00', '2026-12-25T06:00', '2026-12-24T22:00:00.000Z', '2026-12-25T06:00:00.000Z',
  ])
  assert.deepEqual(times(one({ managerSchedule: [manager({ id: 'n', dayKey: '2026-12-31', ...night })] })), [
    '2026-12-31T22:00', '2027-01-01T06:00', '2026-12-31T22:00:00.000Z', '2027-01-01T06:00:00.000Z',
  ])
})

test('P430 clock-change Sundays, London and New York: the wall-clock time booked, whatever the device zone', () => {
  const custom = { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '16:00' }
  const cases: Array<[string, string, string, string, string, string]> = [
    // zone, day, start, end → UTC start, UTC end
    [LONDON, '2026-03-29', '07:30', '16:00', '2026-03-29T06:30:00.000Z', '2026-03-29T15:00:00.000Z'],
    [LONDON, '2026-10-25', '07:30', '16:00', '2026-10-25T07:30:00.000Z', '2026-10-25T16:00:00.000Z'],
    [LONDON, '2026-10-24', '22:00', '06:00', '2026-10-24T21:00:00.000Z', '2026-10-25T06:00:00.000Z'],
    [LONDON, '2026-03-28', '22:00', '06:00', '2026-03-28T22:00:00.000Z', '2026-03-29T05:00:00.000Z'],
    [NEW_YORK, '2026-03-08', '07:30', '16:00', '2026-03-08T11:30:00.000Z', '2026-03-08T20:00:00.000Z'],
    [NEW_YORK, '2026-11-01', '07:30', '16:00', '2026-11-01T12:30:00.000Z', '2026-11-01T21:00:00.000Z'],
    [NEW_YORK, '2026-10-31', '22:00', '06:00', '2026-11-01T02:00:00.000Z', '2026-11-01T11:00:00.000Z'],
  ]
  const before = process.env.TZ
  try {
    for (const device of ['UTC', 'Pacific/Auckland', NEW_YORK]) {
      process.env.TZ = device
      for (const [timeZone, dayKey, start, end, startIso, endIso] of cases) {
        const event = one({ timeZone, labour: [labour({ id: 'c', dayKey, ...custom, workStartTime: start, workEndTime: end })] })
        assert.deepEqual([event.startIso, event.endIso], [startIso, endIso], `${device} ${timeZone} ${dayKey}`)
        assert.deepEqual([event.startLocal.slice(11), event.endLocal.slice(11)], [start, end])
      }
    }
  } finally {
    if (before === undefined) delete process.env.TZ
    else process.env.TZ = before
  }
})

test('P430 a start inside the skipped hour lands after it and never ends before it starts', () => {
  const event = one({ labour: [labour({ id: 's', dayKey: '2026-03-29', timeSlot: 'CUSTOM_HOURS', workStartTime: '01:15', workEndTime: '02:00' })] })
  assert.ok(Date.parse(event.endIso) > Date.parse(event.startIso))
  assert.ok(event.startLocal >= '2026-03-29T02:00')
})

test('P430 the day of a stored instant is the organisation’s, not UTC’s', () => {
  // Midnight on 22 June in London is 23:00 UTC the day before.
  const row = { ...labour({ id: 'd', dayKey: '' }), dayKey: undefined, dateMs: Date.parse('2026-06-21T23:00:00.000Z') }
  assert.equal(one({ labour: [row] }).dayKey, '2026-06-22')
  assert.equal(one({ labour: [{ ...row, dateMs: undefined, date: '2026-06-21T23:00:00.000Z' }] }).startLocal, '2026-06-22T07:30')
})

test('P430 a booking with no usable times is left out and named, never given hours', () => {
  // Overtime starts four hours after the working day. This one ends at 22:00, so there is no such time (`slotInterval`).
  const late = { ...POLICY, standardDayStart: '14:00', standardDayEnd: '22:00' }
  const overtime = labour({ id: 'EVE', dayKey: '2026-12-22', timeSlot: 'OVERTIME' })
  assert.equal(slotInterval(overtime, bookingStandardDayOn(late, '2026-12-22')), null, 'the case under test')
  const result = run({ policyState: late, labour: [overtime, labour({ id: 'ok', dayKey: '2026-12-21' })] })
  assert.deepEqual(result.events.map((event) => event.id), ['ok'])
  assert.deepEqual(result.leftOut, [{ id: 'EVE', collection: 'bookings', dayKey: '2026-12-22', place: 'C123 Station Rd' }])
  assert.equal(result.leftOutMessage, '1 booking was left out because its day or times cannot be used: Tue 22 Dec, C123 Station Rd.')
  assert.equal(
    scheduleCalendarLeftOutMessage([...result.leftOut, { dayKey: '2026-12-23', place: 'Office' }]),
    '2 bookings were left out because their days or times cannot be used: Tue 22 Dec, C123 Station Rd; Wed 23 Dec, Office.'
  )
  assert.equal(scheduleCalendarLeftOutMessage(null), '')
})

test('P430 a booking whose day cannot be read is left out and named, also in a chosen week', () => {
  const row = labour({ id: 'bad', dayKey: '2026-02-30' })
  for (const weekDayKey of [null, '2026-12-21']) {
    assert.deepEqual(run({ labour: [row], weekDayKey }), {
      events: [],
      leftOut: [{ id: 'bad', collection: 'bookings', dayKey: '', place: 'C123 Station Rd' }],
      leftOutMessage: '1 booking was left out because its day or times cannot be used: C123 Station Rd.',
    })
  }
})

test('P430 two clocks that make no hours: left out and named, never the whole working day', () => {
  for (const [workStartTime, workEndTime] of [['08:00', '08:00'], ['00:00', '00:00'], ['8am', 'noon'], ['08:00', '25:00']]) {
    const row = { id: 'same', dayKey: '2026-12-22', timeSlot: 'CUSTOM_HOURS', workStartTime, workEndTime }
    for (const input of [{ labour: [labour(row)] }, { managerSchedule: [manager(row)] }]) {
      const { events, leftOut } = run(input)
      assert.deepEqual([events, leftOut.map((left) => left.id)], [[], ['same']], `${workStartTime} ${workEndTime}`)
    }
  }
})

test('P430 custom hours with a clock missing are the whole working day, as everywhere in the rulebook', () => {
  for (const clocks of [{}, { workStartTime: '', workEndTime: '' }, { workStartTime: '08:00', workEndTime: null }]) {
    const event = one({ labour: [labour({ id: 'c', dayKey: '2026-12-22', timeSlot: 'CUSTOM_HOURS', ...clocks })] })
    assert.deepEqual([event.startLocal, event.endLocal], ['2026-12-22T07:30', '2026-12-22T16:00'])
  }
})

test('P430 the hours are the booking’s own day’s: a working-hours change mid-week', () => {
  const state: PayrollTimePolicyState = {
    current: { ...POLICY, standardDayStart: '06:00', standardDayEnd: '14:00' },
    prior: POLICY,
    effectiveFrom: '2026-12-23',
    scheduled: null,
    history: [],
  }
  const { events } = run({
    policyState: state,
    labour: ['2026-12-22', '2026-12-23'].map((dayKey) => labour({ id: dayKey, dayKey })),
  })
  assert.deepEqual(events.map((event) => [event.startLocal, event.endLocal]), [
    ['2026-12-22T07:30', '2026-12-22T16:00'],
    ['2026-12-23T06:00', '2026-12-23T14:00'],
  ])
})

test('P430 every event is slotInterval’s own hours, for every slot in both collections', () => {
  for (const timeSlot of ['FULL_DAY', 'AM', 'PM', 'EVENING', 'OVERTIME', 'CUSTOM_HOURS', '']) {
    for (const dayKey of ['2026-12-21', '2026-12-26', '2026-12-27']) {
      const interval = slotInterval({ timeSlot }, bookingStandardDayOn(POLICY, dayKey))
      const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
      for (const input of [{ labour: [labour({ id: 'a', dayKey, timeSlot })] }, { managerSchedule: [manager({ id: 'a', dayKey, timeSlot })] }]) {
        const { events } = run(input)
        if (!interval) assert.equal(events.length, 0)
        else if (interval.end < 1440) assert.deepEqual([events[0].startLocal, events[0].endLocal], [`${dayKey}T${clock(interval.start)}`, `${dayKey}T${clock(interval.end)}`], `${timeSlot} ${dayKey}`)
      }
    }
  }
})

test('P430 only the chosen Monday–Sunday week; cancelled never; Completed and no status count; an id once', () => {
  const rows = [
    labour({ id: 'before', dayKey: '2026-12-20' }),
    labour({ id: 'monday', dayKey: '2026-12-21', status: 'Completed' }),
    labour({ id: 'MONDAY', dayKey: '2026-12-21' }),
    labour({ id: 'cancelled', dayKey: '2026-12-22', status: 'Cancelled' }),
    labour({ id: 'sunday', dayKey: '2026-12-27', status: null }),
    labour({ id: 'after', dayKey: '2026-12-28' }),
  ]
  for (const weekDayKey of ['2026-12-21', '2026-12-24', '2026-12-27']) {
    assert.deepEqual(run({ labour: rows, weekDayKey }).events.map((event) => event.id), ['monday', 'sunday'])
  }
})

test('P430 an empty week', () => {
  const empty = run({ labour: [], managerSchedule: null, weekDayKey: '2026-12-21' })
  assert.deepEqual(empty, { events: [], leftOut: [], leftOutMessage: '' })
  // A calendar with nothing in it is not a valid file, so there is none.
  for (const events of [empty.events, null, [{ id: 'x', title: 'X', startIso: '', endIso: '' }]]) assert.equal(scheduleCalendarIcs({ events, stampIso: STAMP }), '')
  assert.equal(scheduleCalendarPackedEvent({ events: [] }), null)
  assert.equal(SCHEDULE_CALENDAR_COPY.noBookings, 'No bookings this week to add.')
})

// MARK: - The file

test('P430 .ics: read back by an independent parser, times, UIDs in their stored case and awkward site names survive', () => {
  const siteName = 'Unit 2, "The Yard"; Back\\slash\nRear gate \u{1F3D7}\u{FE0F} Café — a very long site name that has to be folded across lines \u{1F477}\u{1F3FD}'
  const { events } = run({
    places: [{ id: 'j-one', jobNumber: 'C1,2', siteName }],
    labour: [
      labour({ id: 'AbC-9f', dayKey: '2026-12-21' }),
      labour({ id: 'night', dayKey: '2026-06-24', timeSlot: 'CUSTOM_HOURS', workStartTime: '22:00', workEndTime: '06:00' }),
    ],
    managerSchedule: [manager({ id: 'M1', dayKey: '2026-12-22' })],
  })
  const file = scheduleCalendarIcs({ events, calendarName: scheduleCalendarName('Smith, Jones; Co'), stampIso: STAMP })
  const calendar = parseIcs(file)
  assert.equal(calendar.name, 'VCALENDAR')
  assert.deepEqual(['VERSION', 'CALSCALE', 'METHOD'].map((name) => property(calendar, name)), ['2.0', 'GREGORIAN', 'PUBLISH'])
  assert.ok(property(calendar, 'PRODID'))
  assert.equal(unescapeText(property(calendar, 'X-WR-CALNAME')), 'Smith, Jones; Co – My Schedule')
  assert.equal(calendar.children.length, 3)
  calendar.children.forEach((block, index) => {
    assert.equal(block.name, 'VEVENT')
    assert.deepEqual(block.properties.map((row) => row.name), ['UID', 'DTSTAMP', 'DTSTART', 'DTEND', 'SUMMARY'])
    const suffix = events[index].collection === 'managerSiteBookings' ? '-manager' : ''
    assert.equal(property(block, 'UID'), `pp-booking-${events[index].id}${suffix}@projectplanner`)
    assert.equal(property(block, 'DTSTAMP'), '20261220T091530Z')
    assert.equal(utcMs(property(block, 'DTSTART')), Date.parse(events[index].startIso))
    assert.equal(utcMs(property(block, 'DTEND')), Date.parse(events[index].endIso))
    assert.equal(unescapeText(property(block, 'SUMMARY')), events[index].title)
  })
  assert.ok(events[1].title.includes('\n') && events[1].title.includes('\u{1F3D7}'))
  assert.ok(/\r\n /.test(file), 'the long name was folded')
})

test('P430 .ics: a labour and a manager schedule booking with one id are two events; the labour UID is as before', () => {
  const { events } = run({ labour: [labour({ id: 'Same', dayKey: '2026-12-21' })], managerSchedule: [manager({ id: 'Same', dayKey: '2026-12-22' })] })
  const uids = parseIcs(scheduleCalendarIcs({ events, stampIso: STAMP })).children.map((block) => property(block, 'UID'))
  assert.deepEqual(uids, ['pp-booking-Same@projectplanner', 'pp-booking-Same-manager@projectplanner'])
})

test('P430 .ics: a stray control character or half an emoji never breaks the file; no clock is read', () => {
  const event = { id: 'x', title: 'A\u0000B\r\nC\uD83D', startIso: '2026-12-21T07:30:00.000Z', endIso: '2026-12-21T16:00:00.000Z' }
  const [block] = [scheduleCalendarIcs({ events: [event] })].map((file) => {
    assert.ok(!file.includes('\u0000'))
    return file.split('\r\n')
  })
  assert.ok(block.includes('SUMMARY:AB\\nC\uFFFD'))
  assert.ok(block.includes('DTSTAMP:20261221T073000Z'), 'no stamp given: the event’s own start')
  assert.equal(scheduleCalendarIcs({ events: [event] }), scheduleCalendarIcs({ events: [event] }))
})

test('P430 a booking’s notes never reach the events, the file or the packed event', () => {
  const secret = 'Gate code 1234'
  const extra = { notes: secret, displayTitle: secret, description: secret }
  const { events, ...rest } = run({
    labour: [{ ...labour({ id: 'a', dayKey: '2026-12-21' }), ...extra } as never],
    managerSchedule: [{ ...manager({ id: 'b', dayKey: '2026-12-22' }), ...extra } as never],
  })
  const all = JSON.stringify([events, rest, scheduleCalendarPackedEvent({ events })]) + scheduleCalendarIcs({ events, stampIso: STAMP })
  assert.ok(!all.includes('1234'))
})

test('P430 file name and calendar name', () => {
  assert.equal(scheduleCalendarFileName('2026-12-24'), 'my-schedule-2026-12-21.ics')
  assert.equal(scheduleCalendarFileName(''), 'my-schedule.ics')
  assert.equal(scheduleCalendarName('Acme'), 'Acme – My Schedule')
  assert.equal(scheduleCalendarName(' '), 'My Schedule')
})

// MARK: - The iPhone's one event

test('P430 packed event: one booking as it is; several list every booking under the first one’s time', () => {
  const { events } = run({
    timeZone: NEW_YORK,
    managerSchedule: [manager({ id: 'b', dayKey: '2026-09-24' })],
    labour: [labour({ id: 'a', dayKey: '2026-09-21', timeSlot: 'CUSTOM_HOURS', workStartTime: '22:00', workEndTime: '06:00' })],
  })
  const single = scheduleCalendarPackedEvent({ events: events.slice(1) })
  assert.deepEqual([single?.title, single?.details, single?.startLocal, single?.timeZone], ['Office – FULL DAY', '', '2026-09-24T07:30', NEW_YORK])
  const packed = scheduleCalendarPackedEvent({ events: [...events].reverse() })
  assert.deepEqual(packed, {
    title: 'Project Planner — 21 Sept–24 Sept',
    details: [
      'This week’s Project Planner bookings:',
      '',
      'Mon 21 Sept  22:00–06:00  C123 Station Rd – 22:00–06:00',
      'Thu 24 Sept  07:30–16:00  Office – FULL DAY',
    ].join('\n'),
    startIso: '2026-09-22T02:00:00.000Z',
    endIso: '2026-09-22T10:00:00.000Z',
    startLocal: '2026-09-21T22:00',
    endLocal: '2026-09-22T06:00',
    timeZone: NEW_YORK,
  })
})

test('P430 result messages: the iPhone’s, and web’s for the file', () => {
  assert.ok(!JSON.stringify(SCHEDULE_CALENDAR_COPY.web).includes('Gmail'), 'web opens the Google site, never Gmail')
  assert.equal(scheduleCalendarResultMessage({ destination: 'apple', savedCount: 2 }), 'Added 2 event(s) to Apple Calendar.')
  assert.equal(scheduleCalendarResultMessage({ destination: 'apple', savedCount: 0 }), 'Could not add events to Apple Calendar.')
  assert.equal(scheduleCalendarResultMessage({ destination: 'google', savedCount: 1, opened: true }), 'Added 1 event(s) and opened Google Calendar.')
  assert.equal(scheduleCalendarResultMessage({ destination: 'google', savedCount: 1, opened: false }), 'Added 1 event(s) to Google Calendar. Open Google Calendar to see them.')
  assert.equal(scheduleCalendarResultMessage({ destination: 'outlook', opened: true }), 'Opened Outlook with this week’s bookings. Save the event to add it.')
  assert.equal(scheduleCalendarResultMessage({ destination: 'outlook', opened: false }), 'Could not open Outlook. Install the app, or add the account in iOS Settings > Calendar.')
  assert.equal(scheduleCalendarFileMessage({ destination: 'apple', count: 0 }), SCHEDULE_CALENDAR_COPY.noBookings)
  assert.ok(scheduleCalendarFileMessage({ destination: 'google', count: 3 }).includes('Import & export'))
  assert.ok(scheduleCalendarFileMessage({ destination: 'outlook', count: 1 }).startsWith('Calendar file downloaded —'))
})
