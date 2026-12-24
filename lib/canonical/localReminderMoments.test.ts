import assert from 'node:assert/strict'
import test from 'node:test'
import { wallTimeInZone } from '../orgTime/zoneTime'
import { addCalendarDayKeys } from './dueDates'
import { QUALIFICATION_REMINDER_WINDOWS, deadlineReminderNotices, materialCutOffReminderInstants, materialCutOffReminderPlan, orgComplianceReminderDayKey, qualificationExpiryReminders } from './index'

// P680, P681: when a phone's own reminders ring, and until when a missed one may still be shown.

const London = 'Europe/London'
const at = (iso: string) => new Date(iso).getTime()
const iso = (rows: Array<{ fireAtMs: number; endsAtMs: number }>) => rows.map((row) => [row.fireAtMs, row.endsAtMs].map((ms) => new Date(ms).toISOString().slice(0, 16)))
const plan = { hour: 16, minute: 0, isoWeekdays: [1, 2, 3, 4, 5] }
const instants = (nowIso: string, over: object = {}) => materialCutOffReminderInstants({ plan, nowMs: at(nowIso), timeZone: London, count: 3, ...over })

test('P680: a week across each London clock change stays at 16:00 there', () => {
  assert.deepEqual(iso(instants('2026-03-27T12:00Z')), [
    ['2026-03-27T16:00', '2026-03-28T00:00'], ['2026-03-30T15:00', '2026-03-30T23:00'], ['2026-03-31T15:00', '2026-03-31T23:00'],
  ])
  const sunday = { ...plan, isoWeekdays: [5, 7] }
  assert.deepEqual(iso(instants('2026-10-23T12:00Z', { plan: sunday })), [
    ['2026-10-23T15:00', '2026-10-23T23:00'], ['2026-10-25T16:00', '2026-10-26T00:00'], ['2026-10-30T16:00', '2026-10-31T00:00'],
  ])
})

test('P680: Saturday added, Saturday only, New York, and a moment that is now', () => {
  assert.deepEqual(iso(instants('2026-12-11T17:00Z', { plan: { ...plan, isoWeekdays: [1, 2, 3, 4, 5, 6] }, count: 2 })).map(([fire]) => fire), ['2026-12-12T16:00', '2026-12-14T16:00'])
  assert.deepEqual(iso(instants('2026-12-12T16:00Z', { plan: { ...plan, isoWeekdays: [6] } })).map(([fire]) => fire), ['2026-12-19T16:00', '2026-12-26T16:00', '2027-01-02T16:00'])
  // 01:00 UTC on Saturday is still Friday evening in New York; its clocks go back on Sunday.
  assert.deepEqual(iso(instants('2026-10-31T01:00Z', { timeZone: 'America/New_York', count: 1 })), [['2026-11-02T21:00', '2026-11-03T05:00']])
  assert.deepEqual(iso(instants('2026-12-14T16:00Z', { count: 1 })).map(([fire]) => fire), ['2026-12-15T16:00'])
  assert.deepEqual(iso(instants('2026-12-14T15:59Z', { count: 1 })).map(([fire]) => fire), ['2026-12-14T16:00'])
})

test('P680: every moment is a day and time of the plan, none missed or twice', () => {
  for (const timeZone of [London, 'America/New_York', 'Pacific/Auckland', 'Asia/Dubai']) {
    const rows = materialCutOffReminderInstants({ plan, nowMs: at('2026-01-01T00:00Z'), timeZone, count: 261 })
    assert.equal(rows.length, 261)
    const clock = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    for (const [index, row] of rows.entries()) {
      assert.match(clock.format(row.fireAtMs), /^(Mon|Tue|Wed|Thu|Fri),? 16:00$/)
      assert.match(clock.format(row.endsAtMs), / 00:00$/)
      const next = rows[index + 1]
      if (next) assert.ok(next.fireAtMs - row.fireAtMs <= 73 * 3_600_000 && next.fireAtMs > row.endsAtMs)
    }
  }
})

test('P680: nothing to ring', () => {
  assert.deepEqual([instants('2026-12-14T12:00Z', { plan: null }), instants('2026-12-14T12:00Z', { plan: { ...plan, isoWeekdays: [] } }), instants('2026-12-14T12:00Z', { count: 0 }), instants('2026-12-14T12:00Z', { nowMs: NaN }), instants('2026-12-14T12:00Z', { plan: { ...plan, hour: NaN } })], [[], [], [], [], []])
  assert.equal(materialCutOffReminderInstants({ plan: materialCutOffReminderPlan({ user: { role: 'admin' }, materialCutOff: {} }), nowMs: at('2026-12-14T12:00Z'), count: 5 }).length, 5)
})

test('P681: a deadline’s reminder ends when the due morning rings, the due morning at the end of the day', () => {
  const ends = (dueKey: string, reminderDaysBefore: number | null) => iso(deadlineReminderNotices({ deadline: { title: 'First fix', dueDayKey: dueKey, reminderDaysBefore }, timeZone: London }))
  assert.deepEqual(ends('2026-03-30', 2), [['2026-03-28T08:00', '2026-03-30T07:00'], ['2026-03-30T07:00', '2026-03-30T23:00']])
  assert.deepEqual(ends('2026-10-25', null), [['2026-10-25T08:00', '2026-10-26T00:00']])
  // On the due day itself, both ring together and end together.
  assert.deepEqual(ends('2026-12-14', 0), [['2026-12-14T08:00', '2026-12-15T00:00'], ['2026-12-14T08:00', '2026-12-15T00:00']])
})

test('P681: a qualification’s reminder ends when the next one rings, the last at the end of the expiry day', () => {
  const pat = { id: 'U1', email: 'pat@x.test', role: 'operative', operativeMode: true, isActive: true }
  const operatives = [{ id: 'R1', email: 'pat@x.test', isActive: true, qualifications: [{ id: 'Q1', name: 'IPAF' }], qualificationExpiryDates: { Q1: '2026-05-31T09:00:00.000Z' } }]
  const rows = (nowIso: string) => iso(qualificationExpiryReminders({ viewer: pat, people: [pat], operatives, nowMs: at(nowIso), timeZone: London }))
  const all = [
    ['2026-02-28T09:00', '2026-04-30T08:00'], ['2026-04-30T08:00', '2026-05-24T08:00'], ['2026-05-24T08:00', '2026-05-30T08:00'], ['2026-05-30T08:00', '2026-05-31T23:00'],
  ]
  assert.deepEqual(rows('2026-01-01T00:00Z'), all)
  assert.deepEqual(rows('2026-05-01T00:00Z'), all.slice(2))
})

test('P681: nothing else changed: the same reminders at the same moments as before, over every day of a year', () => {
  /** The rule's own code before `endsAtMs`. */
  const deadlineBefore = (due: string, reminderDaysBefore: number | null, zone: string) => {
    const fireAt = (key: string) => wallTimeInZone(key, 8, 0, zone).getTime()
    const out: Array<[string, number]> = []
    if (typeof reminderDaysBefore === 'number') out.push(['deadline_reminder', fireAt(addCalendarDayKeys(due, -Math.round(reminderDaysBefore)))])
    out.push(['deadline_due', fireAt(due)])
    return out
  }
  const qualificationBefore = (expiryDayKey: string, nowMs: number, zone: string) => {
    const out: Array<[string, number]> = []
    for (const window of QUALIFICATION_REMINDER_WINDOWS) {
      const dayKey = orgComplianceReminderDayKey(expiryDayKey, window)
      if (!dayKey) continue
      const fireAtMs = wallTimeInZone(dayKey, 9, 0, zone).getTime()
      if (!(fireAtMs > nowMs)) continue
      out.push([window.key, fireAtMs])
    }
    return out
  }
  const viewer = { id: 'U1', role: 'operative', operativeMode: true, isActive: true }
  for (const zone of [London, 'America/New_York', 'Pacific/Auckland']) {
    for (let day = 0; day < 366; day += 1) {
      const key = addCalendarDayKeys('2026-01-01', day)
      for (const before of [null, -1, 0, 1, 7, 30]) {
        const rows = deadlineReminderNotices({ deadline: { title: 'T', dueDayKey: key, reminderDaysBefore: before }, timeZone: zone })
        assert.deepEqual(rows.map((row) => [row.type, row.fireAtMs]), deadlineBefore(key, before, zone))
        for (const row of rows) assert.ok(row.endsAtMs > row.fireAtMs, `${key} ${before}`)
      }
      const operatives = [{ id: 'R1', linkedUserId: 'U1', isActive: true, qualifications: [{ id: 'Q1', name: 'IPAF' }], qualificationExpiryDates: { Q1: `${key}T12:00:00.000Z` } }]
      for (const back of [120, 20, 3, 0]) {
        const nowMs = wallTimeInZone(addCalendarDayKeys(key, -back), 9, 0, zone).getTime()
        const rows = qualificationExpiryReminders({ viewer, people: [viewer], operatives, nowMs, timeZone: zone })
        assert.deepEqual(rows.map((row) => [row.window, row.fireAtMs]), qualificationBefore(rows[0]?.expiryDayKey ?? key, nowMs, zone))
        for (const row of rows) assert.ok(row.endsAtMs > row.fireAtMs, `${key} ${row.window}`)
      }
    }
  }
})
