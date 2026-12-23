/** Rulebook 1.160.0: the owner's answers of 23 Dec to the 1.144.0 and 1.147.0 questions. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import * as R from './index.ts'

const TUESDAY = '2026-11-17'
/** 07:30–16:00, 30 minutes unpaid break 12:00–12:30, overtime ×1.5. */
const POLICY = { ...R.DEFAULT_PAYROLL_POLICY, standardDayStart: '07:30', standardDayEnd: '16:00', unpaidBreakMinutes: 30, breakWindowStart: '12:00', breakWindowEnd: '12:30', breakPaid: false, overtimeMultiplier: 1.5 } as never

type Stored = NonNullable<Parameters<typeof R.editSlotSave>[0]['stored']>
type Hours = { timeSlot?: string | null; workStartTime?: string | null; workEndTime?: string | null; isBreakRemoved?: boolean | null }

const paidHours = (hours: Hours, dayKey = TUESDAY, policy: never = POLICY, otMultiplierOverride?: number) =>
  R.bookingPayrollHours({
    timeSlot: hours.timeSlot ?? undefined, workStartTime: hours.workStartTime ?? undefined, workEndTime: hours.workEndTime ?? undefined,
    isBreakRemoved: hours.isBreakRemoved === true, otMultiplierOverride: otMultiplierOverride ?? null, policy, dayKey, timeZone: 'Europe/London',
  }).totalPaidHours
const pounds = (hours: Hours) => Math.round(paidHours(hours) * 20 * 100) / 100

/** Open the screen on a booking and press Save, touching nothing. */
function openAndSave(stored: Stored, dayKey = TUESDAY, policy: never = POLICY, collection = stored.collection) {
  const open = R.editSlotChoices({ storedTimeSlot: stored.timeSlot, workStartTime: stored.workStartTime, workEndTime: stored.workEndTime, dayKey, timeZone: 'Europe/London', policyState: policy })
  const times = { workStartTime: open.openedTimes?.start ?? '', workEndTime: open.openedTimes?.end ?? '', isBreakRemoved: stored.isBreakRemoved === true }
  return R.editSlotSave({ chip: open.selected, collection, times, openedTimes: open.openedTimes, stored })
}

test("answers 1 and 2: the owner's examples keep their pay", () => {
  const cases: Array<[Stored, number]> = [
    [{ collection: 'bookings', timeSlot: 'FULL DAY', isBreakRemoved: true }, 170],
    [{ collection: 'managerSiteBookings', timeSlot: 'FULL_DAY', isBreakRemoved: true }, 170],
    [{ collection: 'bookings', timeSlot: 'FULL DAY', workStartTime: '07:30', workEndTime: '18:00' }, 220],
    [{ collection: 'bookings', timeSlot: 'Evening', workStartTime: '18:00', workEndTime: '22:00' }, 120],
    [{ collection: 'bookings', timeSlot: 'Overtime', workStartTime: '16:00', workEndTime: '18:00' }, 60],
    [{ collection: 'bookings', timeSlot: 'FULL DAY' }, 160],
  ]
  for (const [stored, amount] of cases) {
    assert.equal(pounds(stored), amount, stored.timeSlot ?? '')
    const saved = openAndSave(stored)
    assert.equal(saved.hoursChanged, false)
    assert.equal(pounds(saved), amount)
  }
})

test('answer 1: what counts as changing the hours', () => {
  const stored: Stored = { collection: 'bookings', timeSlot: 'FULL DAY', workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: true }
  const times = { workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: true }
  const save = (over: object) => R.editSlotSave({ chip: 'FULL DAY', collection: 'bookings', times, stored, ...over })
  // The chip already selected, or another chip and back again with the times and break left alone.
  assert.deepEqual(save({}), { timeSlot: 'FULL DAY', workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: true, hoursChanged: false })
  // Another slot is saved as picked.
  assert.deepEqual(save({ chip: 'AM' }), { timeSlot: 'AM', workStartTime: null, workEndTime: null, isBreakRemoved: false, hoursChanged: true })
  assert.deepEqual(save({ chip: 'CUSTOM' }), { timeSlot: 'CUSTOM_HOURS', ...times, hoursChanged: true })
  // A Full day's break alone, on a screen that shows it: the stored times stay.
  assert.deepEqual(save({ fullDayBreakRemoved: false }), { timeSlot: 'FULL DAY', workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: false, hoursChanged: true })
  assert.equal(save({ fullDayBreakRemoved: true }).hoursChanged, false)
  // Moving to the manager schedule keeps the hours, with that collection's own word.
  assert.deepEqual(save({ collection: 'managerSiteBookings' }), { timeSlot: 'FULL_DAY', workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: true, hoursChanged: false })
  // A custom booking's break alone is a change.
  const custom: Stored = { ...stored, timeSlot: 'CUSTOM_HOURS' }
  assert.equal(R.editSlotSave({ chip: 'CUSTOM', collection: 'bookings', times, stored: custom }).hoursChanged, false)
  assert.equal(R.editSlotSave({ chip: 'CUSTOM', collection: 'bookings', times: { ...times, isBreakRemoved: false }, stored: custom }).hoursChanged, true)
})

test('answer 1: times or a break changed under Custom still count after going back to the slot', () => {
  const save = (stored: Stored, times: object, over: object = {}) => {
    const { start, end } = { start: stored.workStartTime ?? '07:30', end: stored.workEndTime ?? '16:00' }
    const opened = { workStartTime: start, workEndTime: end, isBreakRemoved: stored.isBreakRemoved === true }
    return R.editSlotSave({ chip: R.editSlotSelected(stored.timeSlot, stored), collection: stored.collection, times: { ...opened, ...times }, openedTimes: { start, end }, stored, ...over })
  }
  const fields = (saved: ReturnType<typeof save>) => [saved.timeSlot, saved.workStartTime, saved.workEndTime, saved.isBreakRemoved, saved.hoursChanged]
  // Full day 07:30–18:00 (£220): Custom, finish 16:00, back to Full day → a plain Full day, £160.
  const late: Stored = { collection: 'bookings', timeSlot: 'FULL DAY', workStartTime: '07:30', workEndTime: '18:00' }
  const plain = save(late, { workEndTime: '16:00' })
  assert.deepEqual(fields(plain), ['FULL DAY', null, null, false, true])
  assert.deepEqual([pounds(late), pounds(plain)], [220, 160])
  // Only looking at Custom changes nothing: £220 stays.
  assert.deepEqual(fields(save(late, {})), ['FULL DAY', '07:30', '18:00', false, false])
  // "No unpaid break" switched off under Custom, then Full day: £170 → £160.
  const noBreak: Stored = { collection: 'bookings', timeSlot: 'FULL DAY', isBreakRemoved: true }
  const off = save(noBreak, { isBreakRemoved: false })
  assert.deepEqual(fields(off), ['FULL DAY', null, null, false, true])
  assert.deepEqual([pounds(noBreak), pounds(save(noBreak, {})), pounds(off)], [170, 170, 160])
  // Only the break touched on a Full day that stores times: the times stay, £230 → £220.
  const both = save({ ...late, isBreakRemoved: true }, { isBreakRemoved: false })
  assert.deepEqual(fields(both), ['FULL DAY', '07:30', '18:00', false, true])
  assert.deepEqual([pounds({ ...late, isBreakRemoved: true }), pounds(both)], [230, 220])
  // Only the times touched: the removed break stays, £230 → £170.
  assert.equal(pounds(save({ ...late, isBreakRemoved: true }, { workEndTime: '16:00' })), 170)
  // Switched on under Custom on a screen whose Full day shows no break choice: never a hidden removed break, £160.
  assert.deepEqual(fields(save({ collection: 'bookings', timeSlot: 'FULL DAY' }, { isBreakRemoved: true })), ['FULL DAY', null, null, false, true])
  // A Full day that shows its own break choice is judged on that one.
  assert.equal(save(noBreak, { isBreakRemoved: false }, { fullDayBreakRemoved: true }).hoursChanged, false)
  // A stored morning: times changed under Custom, then Morning again → a plain morning, £80.
  const morning: Stored = { collection: 'bookings', timeSlot: 'AM', workStartTime: '07:30', workEndTime: '14:00' }
  const am = save(morning, { workEndTime: '15:00' })
  assert.deepEqual([fields(am), pounds(am)], [['AM', null, null, false, true], 80])
  // The screen's own answer for the times wins.
  assert.equal(save(late, { workEndTime: '16:00' }, { timesChanged: false }).hoursChanged, false)
  // An Evening opened on Custom's prefill and left as it was stays an Evening; new times leave it.
  const evening: Stored = { collection: 'bookings', timeSlot: 'Evening' }
  assert.equal(save(evening, {}).timeSlot, 'Evening')
  assert.equal(save(evening, { workEndTime: '15:00' }).timeSlot, 'FULL DAY')
})

test('a booking stored with no slot word reads as Full day, so an untouched save keeps its removed break', () => {
  for (const timeSlot of [undefined, null, '', ' ']) {
    const stored: Stored = { collection: 'bookings', timeSlot, isBreakRemoved: true }
    const saved = openAndSave(stored)
    assert.deepEqual([saved.timeSlot, saved.isBreakRemoved, saved.hoursChanged, pounds(saved)], ['FULL DAY', true, false, 170])
    const moved = openAndSave(stored, TUESDAY, POLICY, 'managerSiteBookings')
    assert.deepEqual([moved.timeSlot, moved.isBreakRemoved, pounds(moved)], ['FULL_DAY', true, 170])
    assert.equal(openAndSave({ ...stored, workStartTime: '08:00', workEndTime: '12:00' }).hoursChanged, false)
  }
})

test('a sub contractor booking saved with its times untouched keeps its hours', () => {
  const opened = { start: '07:30', end: '16:00' }
  const fullDay = { timeSlot: 'FULL DAY', isBreakRemoved: false }
  const save = (times: object, stored: object = fullDay, openedTimes = opened) => R.editHoursOnlySave({ times: { ...openedTimes, ...times }, openedTimes, stored })
  assert.deepEqual(save({}), { timeSlot: 'FULL DAY', workStartTime: null, workEndTime: null, isBreakRemoved: false, hoursChanged: false })
  const later = save({ end: '18:00' })
  assert.deepEqual(later, { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: true, hoursChanged: true })
  assert.equal(save({}, { timeSlot: '', isBreakRemoved: true }).hoursChanged, false)
  const custom = { timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '12:00', isBreakRemoved: false }
  assert.deepEqual(save({}, custom, { start: '08:00', end: '12:00' }), { ...custom, hoursChanged: false })
  assert.equal(save({}, { ...fullDay, workStartTime: '07:30', workEndTime: '18:00' }, { start: '07:30', end: '18:00' }).timeSlot, 'FULL DAY')
  // The Weekly report's days: rewritten as custom hours, an untouched Full day read 1.06 days and a morning too.
  const days = (hours: Hours) => {
    const booking = { timeSlot: hours.timeSlot, workStartTime: hours.workStartTime, workEndTime: hours.workEndTime, isBreakRemoved: hours.isBreakRemoved === true }
    const priced = R.payrollHoursResult({ booking: booking as never, dayKey: TUESDAY, policy: POLICY, timeZone: 'Europe/London' })
    return R.subcontractorDayValue(hours.timeSlot, { hours: priced, standardDayHours: R.weekdayPaidHours(POLICY) })
  }
  assert.deepEqual([days(save({}, { timeSlot: 'AM' }))], [0.5])
  assert.deepEqual([days(fullDay), days(save({})), days({ timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '16:00', isBreakRemoved: true })], [1, 1, 1.06])
})

test('answer 1: saving with nothing changed never changes a paid hour (random bookings, days and working hours)', () => {
  let seed = 23122026
  const next = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n) }
  const pick = <T,>(list: readonly T[]): T => list[next(list.length)]
  const clock = () => `${String(next(24)).padStart(2, '0')}:${pick(['00', '15', '30', '45', '07'])}`
  const words = ['FULL DAY', 'FULL_DAY', 'full-day', 'AM', 'Morning', 'PM', 'Afternoon', 'CUSTOM', 'CUSTOM_HOURS', 'Evening', 'OVERTIME', 'night', '']
  for (let index = 0; index < 6000; index += 1) {
    const day = `2026-${String(1 + next(12)).padStart(2, '0')}-${String(1 + next(28)).padStart(2, '0')}`
    const breakStart = pick(['11:30', '12:00', '12:30'])
    const weekend = pick([
      { mode: 'allHoursMultiplied', multiplier: 2 },
      R.DEFAULT_PAYROLL_POLICY.saturday,
    ])
    const policy = {
      ...R.DEFAULT_PAYROLL_POLICY, standardDayStart: pick(['06:30', '07:30', '08:00']), standardDayEnd: pick(['15:30', '16:00', '17:30']),
      unpaidBreakMinutes: pick([0, 30, 45, 60]), breakPaid: next(3) === 0, breakWindowStart: breakStart, breakWindowEnd: '13:30', overtimeMultiplier: pick([1, 1.5, 2]),
      saturday: { ...R.DEFAULT_PAYROLL_POLICY.saturday, ...weekend },
    } as never
    const collection = pick(['bookings', 'managerSiteBookings'] as const)
    const timed = next(3)
    const stored: Stored = {
      collection, timeSlot: pick(words), isBreakRemoved: pick([true, false, undefined]),
      ...(timed > 0 ? { workStartTime: clock() } : {}), ...(timed > 1 ? { workEndTime: clock() } : {}),
    }
    const rate = pick([undefined, 1, 1.75, 3])
    const saved = openAndSave(stored, day, policy)
    const label = JSON.stringify({ stored, day, saved })
    assert.equal(saved.hoursChanged, false, label)
    assert.deepEqual(
      [saved.timeSlot, saved.workStartTime, saved.workEndTime, saved.isBreakRemoved],
      [stored.timeSlot || (collection === 'bookings' ? 'FULL DAY' : 'FULL_DAY'), stored.workStartTime ?? null, stored.workEndTime ?? null, stored.isBreakRemoved === true], label
    )
    // A blank slot word is priced as the readers read it, Full day.
    assert.equal(paidHours(saved, day, policy, rate), paidHours({ ...stored, timeSlot: stored.timeSlot || 'FULL DAY' }, day, policy, rate), label)
  }
})

const day = (dayKey: string) => `${dayKey}T00:00:00Z`
const users = [
  { id: 'u-1', firstName: 'Jo', surname: 'Hall', email: 'jo@site.test', formerUserIds: ['old-1'], permissions: { manager: true } },
  { id: 'u-2', firstName: 'Ali', surname: 'Khan', email: 'ali@site.test' },
]

test('answers 3 to 5: own day hours, unknown and former people named, one row per person, and the tile agrees', () => {
  const bookings = [
    { id: 'a', operativeId: 'old-1', projectId: 'J', status: 'Confirmed', date: day('2026-11-16'), timeSlot: 'FULL DAY' },
    { id: 'b', operativeId: 'u-2', projectId: 'j', status: 'Tentative', date: day('2026-11-17'), timeSlot: 'CUSTOM_HOURS', workStartTime: '16:00', workEndTime: '18:00', otMultiplierOverride: 2 },
    { id: 'c', operativeId: 'left-1', projectId: 'J', status: 'Confirmed', date: day('2026-11-17'), timeSlot: 'FULL DAY' },
    { id: 'd', operativeId: '6a9632ba-1111', projectId: 'J', status: 'Confirmed', date: day('2026-11-17'), timeSlot: 'FULL DAY' },
    { id: 'x', operativeId: 'u-2', projectId: 'J', status: 'Cancelled', date: day('2026-11-18'), timeSlot: 'FULL DAY' },
  ]
  const managerSiteBookings = [
    { id: 'm', userId: 'u-1', locationId: 'J', locationType: 'project', date: day('2026-11-17'), timeSlot: 'FULL_DAY' },
    { id: 'n', userId: 'u-2', locationId: 'J', locationType: 'small_work', date: day('2026-11-19'), timeSlot: 'AM' },
  ]
  const subcontractorBookings = [{ id: 's', subcontractorId: 'firm-gone', projectId: 'J', status: 'Confirmed', date: day('2026-11-17'), timeSlot: 'FULL DAY' }]
  const formerPeople = [{ id: 'left-0', personIds: ['left-0', 'LEFT-1'], displayName: 'Jane Smith', email: 'jane@site.test', deletedAtMs: 1 }] as never
  const { people } = R.jobActiveUsers({ job: { id: 'J' }, bookings, managerSiteBookings, subcontractorBookings, roster: { users, operatives: [], formerPeople }, policyState: POLICY, timeZone: 'Europe/London' })
  assert.deepEqual(people.map((row) => [row.name, row.kind, row.subtitle, row.bookingCount, row.hours]), [
    ['Ali Khan', 'operative', 'Operative', 2, 8],
    ['Former: Jane Smith', 'operative', 'Former person', 1, 8],
    ['Jo Hall', 'staff', 'Manager / staff', 2, 16],
    ['Subcontractor', 'subcontractor', 'Subcontractor', 1, 8],
    ['Unknown person · 6A9632BA', 'operative', 'Not linked to a person', 1, 8],
  ])
  const tile = R.jobTileBadges({ jobId: 'J', bookings, managerSiteBookings, subcontractorBookings, people: users, formerPeople })
  assert.equal(tile.activeUsers, people.length)
})

test('answer 6: any manager of the job opens Active users, whichever id links them', () => {
  const me = { id: 'u-1', email: 'jo@site.test', role: 'manager', formerUserIds: ['old-1'], permissions: { manager: true } }
  const can = (job: object, viewer: object = me, managers: Array<{ id: string; email: string }> = []) => R.canViewJobActiveUsers(viewer as never, job as never, managers, [me] as never)
  assert.equal(can({ managerIds: ['U-1'] }), true)
  assert.equal(can({ managerUserIds: ['u-1'] }), true)
  assert.equal(can({ managerId: 'old-1' }), true)
  assert.equal(can({ managerIds: ['m-1'] }, me, [{ id: 'm-1', email: 'JO@site.test' }]), true)
  assert.equal(can({ managerIds: ['someone'] }), false)
  assert.equal(can({ managerIds: ['u-1'] }, { ...me, role: 'operative', permissions: { operativeMode: true } }), false)
  assert.equal(can({}, { id: 'a', role: 'admin' }), true)
})

test('answer 7: a sub contractor booking edited before the firm loads keeps its people', () => {
  const people = R.subcontractorBookingPeopleWriteFields
  const stored = { bookedContactIds: ['C1', 'c2'], bookedOperativeNames: ['Sam Steele', 'Ann Steele'], timeSlot: 'AM' }
  const firm = { contacts: [{ id: 'c1', name: 'Sam Steele' }, { id: 'c2', name: 'Ann Steele' }] }
  assert.deepEqual(people(stored.bookedContactIds, null, stored), {})
  assert.deepEqual(people(['c2', 'c1'], undefined, stored), {})
  assert.deepEqual(people([], null, {}), {})
  // People changed with no firm to name them: never the old names beside the new ids.
  assert.deepEqual(people(['c2'], null, stored), { bookedContactIds: ['c2'], bookedOperativeNames: [] })
  assert.deepEqual(R.resolveSubcontractorBookingPeople(people(['c2'], null, stored), firm as never), ['Ann Steele'])
  assert.deepEqual(people([], null, stored), { bookedContactIds: [], bookedOperativeNames: [] })
  assert.deepEqual(people(['C1'], firm as never, stored), { bookedContactIds: ['C1'], bookedOperativeNames: ['Sam Steele'] })
  // The firm is loaded but a contact was taken off it, or the booking has names and no ids: untouched, nothing written.
  const smaller = { contacts: [{ id: 'c1', name: 'Sam Steele' }, { id: 'c4', name: 'Di Steele' }] }
  assert.deepEqual(people(['C1', 'c2'], smaller as never, stored), {})
  assert.deepEqual(people([], firm as never, { bookedContactIds: [], bookedOperativeNames: ['Bob'] }), {})
  // Someone added: the person no longer on the firm keeps their name; taken off, the name goes too.
  assert.deepEqual(people(['C1', 'c2', 'c4'], smaller as never, stored), { bookedContactIds: ['C1', 'c2', 'c4'], bookedOperativeNames: ['Sam Steele', 'Di Steele', 'Ann Steele'] })
  assert.deepEqual(people(['c4'], smaller as never, stored), { bookedContactIds: ['c4'], bookedOperativeNames: ['Di Steele'] })
  // Which name is whose cannot be told (Sam was renamed since): left out, never guessed.
  assert.deepEqual(people(['C1', 'c2', 'c4'], { contacts: [{ id: 'c1', name: 'Samuel Steele' }, { id: 'c4', name: 'Di Steele' }] } as never, stored).bookedOperativeNames, ['Samuel Steele', 'Di Steele'])
  // Through the write: only the times change.
  const saved = R.subcontractorBookingWriteFields(stored, { ...stored, timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '12:00', ...people(['C1', 'c2'], null, stored) })
  assert.deepEqual(Object.keys({ ...saved.set, ...Object.fromEntries((saved.remove ?? []).map((key) => [key, 1])) }).filter((key) => key.startsWith('booked')), [])
})

test('answer 8: one row per leave record, requests newest first', () => {
  const record = (id: string, start: string, end: string, status: string) => ({ id, userId: 'u-1', startDayKey: start, endDayKey: end, timeSlot: 'FULL DAY', status })
  const rows = R.leaveRowsForPerson({
    records: [record('old', '2027-01-04', '2027-01-04', 'pending'), record('new', '2027-03-01', '2027-03-02', 'pending'), record('next', '2027-01-05', '2027-01-05', 'pending'), record('ok', '2027-01-06', '2027-01-06', 'approved')],
    todayDayKey: '2026-12-23', timeZone: 'Europe/London',
  } as never)
  assert.deepEqual(rows.requests.map((row: { id: string }) => row.id), ['new', 'next', 'old'])
})

test('answer 9: a one-off email typed again replaces the row; a fourth address is refused', () => {
  const list = [{ id: '1', name: 'Pat Hal', email: 'pat@site.test' }, { id: '2', name: 'Bo', email: 'bo@site.test' }]
  const again = R.materialOneOffRecipientsWith(list, { id: '9', name: 'Pat Hall', email: ' PAT@site.test ' })
  assert.deepEqual([again.rows.map((row) => row.name), again.message], [['Bo', 'Pat Hall'], null])
  const full = [...list, { id: '3', name: 'Cy', email: 'cy@site.test' }]
  const refused = R.materialOneOffRecipientsWith(full, { id: '4', name: 'Di', email: 'di@site.test' })
  assert.deepEqual([refused.rows, refused.message], [full, R.MATERIAL_ORDER_TYPED_RECIPIENTS_MESSAGE])
  assert.equal(R.materialOneOffRecipientsWith(full, { id: '5', name: 'Cyrus', email: 'cy@site.test' }).message, null)
  assert.deepEqual(R.materialOneOffRecipientsWith(list, null), { rows: list, message: null })
  // A saved contact's address and the sender's own take none of the three places, whichever way round they are typed.
  const known = { savedContactEmails: ['Sales@firm.test', null], senderEmail: 'me@site.test' }
  for (const email of ['sales@firm.test', ' ME@site.test ']) {
    const row = { id: '6', name: 'X', email }
    assert.deepEqual(R.materialOneOffRecipientsWith(full, row, known), { rows: [...full, row], message: null })
    assert.equal(R.materialOneOffRecipientsWith([...list, row], full[2], known).message, null)
  }
  assert.equal(R.materialOneOffRecipientsWith(full, { id: '4', name: 'Di', email: 'di@site.test' }, known).message, R.MATERIAL_ORDER_TYPED_RECIPIENTS_MESSAGE)
  // The same count as the check made when it is sent: what the sheet lets through, the server lets through.
  let seed = 7
  const next = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n) }
  const pool = ['a@s.test', 'B@s.test', 'b@s.test', 'c@s.test', 'd@s.test', 'sales@firm.test', 'me@site.test']
  for (let run = 0; run < 2000; run += 1) {
    let rows: Array<{ email: string }> = []
    for (let step = 0; step < 6; step += 1) {
      const typed = { email: pool[next(pool.length)] }
      const { rows: after, message } = R.materialOneOffRecipientsWith(rows, typed, known)
      const check = (list: Array<{ email: string }>) => R.materialOrderRecipientCheck({ recipients: list.map((row) => row.email), ...known })
      const all = check([...rows, typed])
      assert.equal(message !== null, !all.ok && all.reason === 'too_many_typed')
      if (message === null) assert.equal(check(after).typed.length, all.typed.length)
      rows = after
    }
  }
})

test('answer 12: an admin is added with no trade, and a trade picked is not lost by changing the level', () => {
  const form = { tradeTypePreset: 'Other', tradeTypeCustom: ' Tiler ' }
  assert.deepEqual(['operative', 'admin', 'manager'].map((level) => R.inviteTradeFields(level, form)), [{ tradeTypePreset: 'Other', tradeTypeCustom: 'Tiler' }, {}, { tradeTypePreset: 'Other', tradeTypeCustom: 'Tiler' }])
  // Words typed for "Other" never go with a trade picked from the list.
  assert.deepEqual(R.inviteTradeFields('manager', { tradeTypePreset: 'Electrician', tradeTypeCustom: 'Tiler' }), { tradeTypePreset: 'Electrician' })
  const input = { email: 'a@site.test', organizationId: 'org', invitedBy: 'u-1', firstName: 'A', surname: 'B', createdAt: 1, tradeTypePreset: 'Electrician', tradeTypeCustom: 'x' }
  for (const level of ['admin', 'manager', 'operative']) {
    const permissions = { adminAccess: level === 'admin', manager: level === 'manager', operativeMode: level === 'operative' }
    const invitation = R.invitationCreateFields({ ...input, role: level, permissions } as never) as Record<string, unknown>
    // An older admin invitation still storing a trade gives a person with none.
    const placeholder = R.invitePlaceholderUserCreateFields({ ...invitation, tradeTypePreset: 'Electrician' }, { userId: 'p' }) as { set: Record<string, unknown> }
    assert.deepEqual([invitation.tradeTypePreset, placeholder.set.tradeTypePreset], level === 'admin' ? [undefined, undefined] : ['Electrician', 'Electrician'])
  }
  // No role stored: the level its permissions give decides.
  assert.equal('tradeTypePreset' in (R.invitationCreateFields({ ...input, permissions: { adminAccess: true } } as never) ?? {}), false)
})

test('one rulebook: the website calls these rules and keeps no copy', () => {
  const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')
  const add = read('components/users/AddUserScreen.tsx')
  assert.match(add, /inviteNeedsTrade\(permissionLevel\) && \(/)
  assert.match(add, /\.\.\.inviteTradeFields\(permissionLevel, form\)/)
  const sheet = read('components/projects/materials/MaterialsSendListSheet.tsx')
  assert.match(sheet, /materialOneOffRecipientsWith\(oneOffRecipients, typedOneOff, knownEmails\)/)
  // Quote / Order stops on a fourth typed address before anything is sent.
  const begin = sheet.slice(sheet.indexOf('const beginSend ='), sheet.indexOf('const proceedSend ='))
  assert.match(begin, /if \(oneOffAdded\.message\) \{\s*setError\(oneOffAdded\.message\)[\s\S]*?return\s*\}[\s\S]*orderBlockedForMultipleWholesalers[\s\S]*proceedSend\(/)
  assert.doesNotMatch(sheet, /materialRecipientAdded/)
  assert.match(sheet, /sentBy: personSignatureName\(user\)/)
  assert.doesNotMatch(read('lib/subcontractors/bookingPeople.ts'), /function /)
  const subSheet = read('components/projects/scheduling/SubcontractorBookingEditSheet.tsx')
  assert.match(subSheet, /subcontractorBookingPeopleWriteFields\(selectedIds, subcontractor, booking\)/)
  assert.match(subSheet, /editHoursOnlySave\(/)
  assert.doesNotMatch(subSheet, /CUSTOM_HOURS/)
  for (const path of ['components/overtime/overtimeUi.tsx', 'lib/overtime/overtimeData.ts', 'lib/settings/orgHubUtils.ts', 'lib/materials/materialRequestSender.ts'])
    assert.match(read(path), /personSignatureName\(/, path)
})
