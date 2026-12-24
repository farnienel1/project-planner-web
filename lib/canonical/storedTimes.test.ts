/** Rulebook 1.166.0: a stored plain day is that day in every zone, and a stored time keeps its part of a second. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { dateFromDayKeyInZone, dayKeyInZone } from '../orgTime/zoneTime.ts'
import * as rules from './index.ts'

const EARLY_ZONES = ['Pacific/Auckland', 'Pacific/Fiji', 'Pacific/Chatham', 'Pacific/Kiritimati']
const OTHER_ZONES = ['Europe/London', 'America/New_York', 'Australia/Sydney', 'Pacific/Honolulu']

test('a plain day is that day in every zone; an instant is the day it falls on there', () => {
  for (const zone of [...EARLY_ZONES, ...OTHER_ZONES]) {
    assert.equal(rules.documentDayKey('2026-10-12', zone), '2026-10-12', zone)
    const midnight = dateFromDayKeyInZone('2026-10-12', zone)!
    for (const raw of [midnight, midnight.getTime(), midnight.toISOString(), { seconds: midnight.getTime() / 1000, nanoseconds: 0 }])
      assert.equal(rules.documentDayKey(raw, zone), '2026-10-12', zone)
  }
  assert.equal(rules.documentDayKey(' 2026-10-12 ', 'Pacific/Auckland'), '2026-10-12')
  assert.deepEqual([null, '', 'soon', '2026-13-01'].map((raw) => rules.documentDayKey(raw, 'Pacific/Auckland')), [null, null, null, null])
})

test('1.168.0: a plain day is read the same on every engine: as Chrome read it, days no calendar has included', () => {
  const two = (value: number) => String(value).padStart(2, '0')
  for (const year of ['0000', '0099', '1999', '2000', '2026', '2028', '2100', '9999']) {
    for (let month = 0; month <= 13; month += 1) {
      for (let day = 0; day <= 33; day += 1) {
        const plain = `${year}-${two(month)}-${two(day)}`
        const chrome = Date.parse(`${plain}T12:00:00Z`) // Node is Chrome's engine
        assert.equal(rules.documentInstantMs(plain), Number.isNaN(chrome) ? null : chrome, plain)
      }
    }
  }
  // Never by asking the engine about the day itself: Safari and the iPhone answer "no date".
  const parse = Date.parse
  Date.parse = (text: string) => (/-(30|31)T/.test(text) ? NaN : parse(text))
  try {
    assert.equal(rules.documentDayKey('2026-02-30', 'Europe/London'), '2026-03-02')
  } finally {
    Date.parse = parse
  }
})

test('the day read before 1.166.0 and now: the same from Honolulu to Sydney, and only plain days move further east', () => {
  const before = (raw: unknown, zone: string) => {
    const ms = rules.documentInstantMs(raw)
    return ms == null ? null : dayKeyInZone(new Date(ms), zone)
  }
  const plain: string[] = []
  const instants: unknown[] = [null, '', 'soon', 0, -5, '2026-02-30', '2026-13-01']
  for (let day = 0; day < 730; day += 1) {
    const ms = Date.UTC(2026, 0, 1) + day * 86_400_000
    plain.push(new Date(ms).toISOString().slice(0, 10))
    for (let hour = 0; hour < 24; hour += 6) {
      const at = ms + hour * 3_600_000 + 12_345
      instants.push([at, new Date(at), new Date(at).toISOString(), { seconds: Math.floor(at / 1000), nanoseconds: 345_000_000 }][(day + hour / 6) % 4])
    }
  }
  for (const zone of [...OTHER_ZONES, ...EARLY_ZONES]) {
    for (const raw of instants) assert.equal(rules.documentDayKey(raw, zone), before(raw, zone), `${zone} ${String(raw)}`)
    const moved = plain.filter((raw) => rules.documentDayKey(raw, zone) !== before(raw, zone)).length
    // Fiji is exactly 12 hours ahead, so midday UTC is its midnight: every day moves there as in New Zealand.
    assert.equal(moved, EARLY_ZONES.includes(zone) ? plain.length : 0, zone)
  }
})

test('the Weekly report of a New Zealand company pays the whole signed week', () => {
  const days = ['2026-10-12', '2026-10-13', '2026-10-14', '2026-10-15', '2026-10-16']
  for (const zone of [...EARLY_ZONES, ...OTHER_ZONES]) {
    const at = (dayKey: string) => dateFromDayKeyInZone(dayKey, zone)!
    const result = rules.weeklyReportPayRows({
      people: [{ id: 'u1', name: 'Sam', ids: ['u1'], user: { id: 'u1', payBasis: 'day', dayRate: 200, employmentType: 'self_employed' }, hasLineManager: true }],
      bookings: [],
      timesheetWeeks: [{
        userId: 'u1',
        weekStart: at(days[0]),
        weekEnd: at(days[4]),
        override: { lines: days.map((day) => ({ id: `L-${day}`, date: at(day), days: 1, amount: 200 })), priceWork: [], expenses: [] },
      }],
      organization: null,
      payRateHistory: [],
      range: { start: days[0], end: days[4] },
      timeZone: zone,
      currency: 'NZD',
      showAllPay: true,
    } as never)
    assert.equal(result.grandTotal, 1000, zone)
  }
})

test('the other readers of a stored day keep a plain day in New Zealand', () => {
  const zone = 'Pacific/Auckland'
  const day = '2026-10-12'
  assert.equal(rules.parseUserDocument('u1', { email: 'a@x.test', employmentStartDate: day }, { timeZone: zone })?.employmentStartDayKey, day)
  assert.equal(rules.timesheetFeedCovers([{ userId: 'u1', weekStart: day, weekEnd: day, override: { lines: [], priceWork: [], expenses: [] } }], 'u1', day, zone), true)
  const job = rules.parseJobDocument('j1', { startDate: day, endDate: day, siteName: 'S' }, { collection: 'projects', timeZone: zone } as never) as { startDayKey?: string; endDayKey?: string } | null
  assert.deepEqual([job?.startDayKey, job?.endDayKey], [day, day])
})

test('a stored time keeps its part of a second, in either spelling', () => {
  assert.equal(rules.timesheetTimestampMs({ seconds: 1_794_819_610, nanoseconds: 900_999_999 }), 1_794_819_610_900)
  assert.equal(rules.timesheetTimestampMs({ _seconds: 1_794_819_610, _nanoseconds: 100_000_000 }), 1_794_819_610_100)
  assert.equal(rules.timesheetTimestampMs({ seconds: 1_794_819_610 }), 1_794_819_610_000)
  for (const nanoseconds of [0, 1, 123_456_789, 999_999_999])
    assert.equal(rules.timesheetTimestampMs({ seconds: 1_794_819_610, nanoseconds }), rules.documentInstantMs({ seconds: 1_794_819_610, nanoseconds }))
})

test('signed again in the same second as the counter-signature: the pay change waits for the person', () => {
  const at = (nanoseconds: number) => ({ seconds: 1_794_819_610, nanoseconds })
  const marker = { forSignedAtMs: 1_794_819_610_900, forManagerSignedAtMs: 0, dayKeys: ['2026-11-03'], source: 'payRate', sourceId: 'h1' }
  const sheet = { userId: 'u1', operativeSignedAt: at(900_000_000), managerSignedAt: at(100_000_000), payChangeMarker: marker }
  assert.equal(rules.timesheetPayChangeMarker(sheet)?.waitingFor, 'person')
  // Counter-signed in the same second after all: the marker of the older signature is over.
  assert.equal(rules.timesheetPayChangeMarker({ ...sheet, managerSignedAt: at(950_000_000) }), null)
})

test('who manages deadlines: not in operative mode, and admin or manager level, are one answer for every person', () => {
  const flags = [undefined, true, false]
  for (const role of [undefined, null, '', 'basic', 'viewer', 'operative', 'manager', 'admin', 'super_admin', 'Admin', 'Operative'])
    for (const isSuperAdmin of flags)
      for (const adminAccess of flags)
        for (const operativeMode of flags)
          for (const manager of flags)
            for (const permissions of [undefined, { adminAccess: true }, { operativeMode: true }, { adminAccess: true, operativeMode: true }, { manager: true }, { isSuperAdmin: true }]) {
              const document = { email: 'a@x.test', role, isSuperAdmin, adminAccess, operativeMode, manager, permissions }
              const level = rules.permissionLevelOf(document)
              const person = rules.parseUserDocument('u1', document)!
              const answers = [
                level === 'admin' || level === 'manager',
                rules.permissionLevelOf(person) !== 'operative',
                // iPhone `!isOperativeMode()`: admin access first, then the operative flag or role.
                person.isSuperAdmin || person.permissions.adminAccess || person.role === 'admin' || !(person.operativeMode || person.role === 'operative'),
                rules.canManageDeadlines(person),
                rules.canManageDeadlines(document),
              ]
              assert.ok(answers.every((answer) => answer === answers[0]), JSON.stringify(document))
            }
})

test('a pay rate typed as a plain day starts on that day, in every zone; a stored instant is unchanged', () => {
  const rateOn = (effectiveAt: unknown, zone: string, dayKey: string) => {
    const history = rules.parsePayRateHistoryDocuments([{ id: 'h1', data: { userId: 'u1', dayRate: 200, payBasis: 'day', effectiveAt } }], zone)
    const pay = rules.payRateOnDay({ dayKey, timeZone: zone, user: { id: 'u1', employmentType: 'self_employed', payBasis: 'day', dayRate: 150 }, history } as never)
    return [history[0].effectiveDayKey, pay.rate]
  }
  for (const zone of [...EARLY_ZONES, ...OTHER_ZONES]) {
    const midnight = dateFromDayKeyInZone('2026-10-12', zone)!
    for (const effectiveAt of ['2026-10-12', midnight, { seconds: midnight.getTime() / 1000, nanoseconds: 0 }]) {
      assert.deepEqual(rateOn(effectiveAt, zone, '2026-10-12'), ['2026-10-12', 200], zone)
      assert.deepEqual(rateOn(effectiveAt, zone, '2026-10-11'), ['2026-10-12', 150], zone)
    }
    const stored = midnight.getTime() + 7 * 3_600_000 + 123
    assert.equal(rules.parsePayRateHistoryDocument('h1', { userId: 'u1', dayRate: 200, effectiveAt: stored }, zone)?.effectiveAt, stored)
  }
})

test('a pay run start typed as a plain day is that day; a stored instant reads as before', () => {
  for (const zone of [...EARLY_ZONES, ...OTHER_ZONES]) {
    assert.equal(rules.timesheetStoredStartDayKey('2026-10-12', zone), '2026-10-12', zone)
    const midnight = dateFromDayKeyInZone('2026-10-12', zone)!
    for (const raw of [midnight, midnight.getTime(), midnight.toISOString(), { seconds: midnight.getTime() / 1000, nanoseconds: 0 }])
      assert.equal(rules.timesheetStoredStartDayKey(raw, zone), dayKeyInZone(midnight, zone), zone)
  }
})

test('a day no calendar has stays as typed where it was kept so before', () => {
  const zone = 'Europe/London'
  const typed = '2026-02-30'
  assert.equal(rules.parseTaskDocument('t1', { projectId: 'j1', title: 'T', dueDate: typed }, { timeZone: zone } as never)?.dueDayKey, typed)
  assert.equal(rules.parseUserDocument('u1', { email: 'a@x.test', employmentStartDate: typed }, { timeZone: zone })?.employmentStartDayKey, typed)
  assert.equal(rules.parseOperativeDocument('o1', { name: 'Sam', startDate: typed }, { timeZone: zone } as never)?.startDayKey, typed)
  // The place that never kept it: an ISO instant's day, as before.
  assert.equal(rules.documentDayKey(typed, zone), '2026-03-02')
})
