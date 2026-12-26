/** A date no calendar has, the job documents a person loads, a reminder in the skipped hour, two entries under one id. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as rules from '.'
import { HELD, NO_DAY, tidyUpCases, TWICE, VIEWER } from './tidyUps.samples'

const LONDON = 'Europe/London'
const DAY = Date.UTC(2026, 11, 9)
const answer = (fn: string, name: RegExp) => {
  const found = tidyUpCases().filter((row) => row.function === fn && name.test(row.name))
  assert.equal(found.length, 1, `${fn} ${name}`)
  return found[0]!.expected as never
}

test('183: a stored date no calendar has costs that date, never the list it stands in', () => {
  for (const bad of [NO_DAY, -1e18, { seconds: 1_796_601_600_000, nanoseconds: 0 }, { toMillis: () => 1e30 }]) {
    assert.deepEqual([rules.documentInstantMs(bad), rules.bookingDateMs(bad), rules.holidayDocumentDayKey(bad, LONDON)], [null, null, ''])
    const leave = { userId: 'SAM', status: 'approved', startDate: DAY, endDate: DAY }
    const read = rules.parseHolidayDocuments([{ id: 'H1', data: { ...leave, startDate: bad, endDate: bad } }, { id: 'H2', data: { ...leave, createdAt: bad } }, { id: 'H3', data: leave }], LONDON)
    assert.deepEqual(read.map((row) => row.id), ['H2', 'H3'])
    const booking = { operativeId: 'SAM', projectId: 'J1', status: 'Confirmed', timeSlot: 'FULL_DAY' }
    assert.equal(rules.parseBookingDocument('B1', { ...booking, date: bad }, { timeZone: LONDON }).ok, false)
    assert.equal(rules.parseBookingDocument('B2', { ...booking, date: DAY, createdAt: bad }, { timeZone: LONDON }).ok, true)
    assert.equal(rules.parseUserDocument('SAM', { firstName: 'Sam', email: 'sam@site.test', startDate: bad, createdAt: bad }, {})?.firstName, 'Sam')
  }
  // The first and the last day a calendar has are days.
  assert.equal(rules.holidayDocumentDayKey(Date.UTC(9999, 11, 31, 12), 'UTC'), '9999-12-31')
  assert.equal(rules.documentInstantMs(DAY), DAY)
})

test('183: a stored date no calendar has gives no pay figure: what is worked out from the record asks first', () => {
  const nano = { seconds: 1_796_601_600_000_000, nanoseconds: 0 }
  for (const bad of [NO_DAY, -1e18, nano, { _seconds: 1_796_601_600_000_000, _nanoseconds: 0 }, { toMillis: () => 1e30 }]) {
    assert.equal(rules.dateOffCalendar(bad), true, JSON.stringify(bad))
    assert.equal(rules.recordDatesOffCalendar('operativeDayRateHistory', { effectiveAt: bad }), true)
    assert.equal(rules.recordDatesOffCalendar('settings', { weekStart: DAY, priceWorkEntries: [{ startDate: DAY, endDate: bad }] }), true)
    assert.equal(rules.recordDatesOffCalendar('settings', { weekStart: DAY, lateExtras: [{ date: bad }] }), true)
    const person = rules.parseUserDocument('SAM', { firstName: 'Sam', email: 'sam@site.test', employmentType: 'paye', employmentTypeTransitionFrom: 'self_employed', employmentTypeEffectiveAt: bad }, {})
    assert.equal(rules.employmentTypeChangeUnread(person), true)
  }
  // Nothing stored, and words that are no date, were never a reason to refuse; nor is a time the figures do not use.
  for (const fine of [null, undefined, '', 'soon', DAY, new Date(NaN), Number.NaN]) assert.equal(rules.dateOffCalendar(fine), false, String(fine))
  assert.equal(rules.recordDatesOffCalendar('bookings', { date: DAY, createdAt: NO_DAY }), false)
  assert.equal(rules.recordDatesOffCalendar('settings', { weekStart: DAY, operativeSignedAt: NO_DAY, exportedAt: NO_DAY }), false)
  assert.equal(rules.recordDatesOffCalendar('projects', { startDate: NO_DAY }), false)
  assert.equal(rules.employmentTypeChangeUnread(rules.parseUserDocument('SAM', { firstName: 'Sam', email: 'sam@site.test', employmentTypeTransitionFrom: 'paye' }, {})), false)
})

test('183: a timesheet signed or exported at a time no calendar has is signed and exported, so it is not done again', () => {
  const last = Date.UTC(9999, 11, 31, 23, 59, 59, 999)
  const signed = { operativeSignedAt: NO_DAY, operativeSignedByName: 'Sam', managerSignedAt: NO_DAY, managerSignedByName: 'Bo' }
  const status = rules.parseTimesheetStatusFields(signed)
  assert.deepEqual([status.operativeSignedAtMs, status.managerSignedAtMs, rules.isTimesheetFullySigned(status, true), rules.timesheetListBucket(status, true)], [last, last, true, 'signed'])
  const exported = { ...signed, exportedAt: { seconds: 1_796_601_600_000, nanoseconds: 0 }, invoiceGeneratedAt: NO_DAY }
  assert.equal(rules.timesheetListBucket(rules.parseTimesheetStatusFields(exported), true), 'exported')
  assert.equal(rules.timesheetLineReviewActionsAllowed(exported), false)
  const sheet = rules.timesheetLoadedSheet({ ...exported, weekStart: DAY }, { documentId: 'timesheet_SAM_1', nowMs: DAY })
  assert.deepEqual([sheet.operativeSignedAt, sheet.managerSignedAt, sheet.exportedAt, sheet.datesUnread], [...Array(3).fill(new Date(last).toISOString()), undefined])
  assert.equal(rules.timesheetLoadedSheet({ weekStart: DAY, expenseEntries: [{ id: 'E', title: 'Van', amount: 5, date: NO_DAY }] }, { documentId: 'timesheet_SAM_1', nowMs: DAY }).datesUnread, true)
  // A time before the calendar was never a signature.
  assert.equal(rules.timesheetTimestampMs(-1e18), null)
})

test('183: nothing is saved over a timesheet that has a day no calendar has, by the person or their line manager', () => {
  const T = { seconds: DAY / 1000, nanoseconds: 0 }
  const plan = (date: unknown, reviewer: boolean) => {
    const stored = { userId: 'SAM', weekStart: T, weekEnd: T, priceWorkEntries: [{ id: 'P', title: 'Wall', amount: 5, startDate: T, endDate: date }] }
    const loaded = rules.timesheetLoadedSheet(stored, { documentId: 'timesheet_SAM_1', nowMs: DAY })
    return rules.timesheetSavePlan({
      stored, loaded, next: { ...loaded, lateNote: 'Back on Monday' }, reviewer, writerUserId: 'SAM', userId: 'SAM', timeZone: LONDON, nowMs: DAY,
      period: { startDayKey: '2026-12-09', endDayKey: '2026-12-09' },
    } as never)
  }
  for (const reviewer of [true, false]) assert.deepEqual([plan(NO_DAY, reviewer).action, plan(NO_DAY, reviewer).refusal, plan(NO_DAY, reviewer).update], ['refused', rules.STORED_DATE_UNREAD_MESSAGE, {}])
  assert.notEqual(plan(T, true).refusal, rules.STORED_DATE_UNREAD_MESSAGE)
})

test('183: a list saved beside a deadline whose stored day is no date', () => {
  const plan = answer('deadlineListSavePlan', /no date/) as { items: Array<{ id: string; dueDate?: unknown }> }
  assert.match(JSON.stringify(plan), /Second fix/)
})

test('183: a person record whose other ids are not a list names nobody, and the roster is read', () => {
  const people = rules.rosterPeople([{ id: 'SAM', email: 'sam@site.test', sameEmailUserIds: 5, formerUserIds: { a: 1 } }, { id: 'LEE', email: 'lee@site.test' }] as never)
  assert.deepEqual(people.people.map((row) => row.id).sort(), ['LEE', 'SAM'])
})

test('184: the jobs a person loads are those of the lists held for them, each once', () => {
  assert.deepEqual(rules.jobReadIds(VIEWER, HELD), ['J1', 'J2', 'J3', 'J4', 'J5'])
  const asked = JSON.stringify(rules.jobQueryPlan(VIEWER, { documentIds: rules.jobReadIds(VIEWER, HELD) }).queries)
  for (const id of ['J1', 'J2', 'J3', 'J4', 'J5']) assert.ok(asked.includes(`"${id}"`), id)
  // The same whatever order the lists came in, so nothing is asked for twice.
  const turned = Object.fromEntries(Object.entries(HELD).map(([key, rows]) => [key, [...rows].reverse()]))
  assert.deepEqual(rules.jobReadIds(VIEWER, turned as never), rules.jobReadIds(VIEWER, HELD))
  for (const kind of ['isSuperAdmin', 'isAdmin', 'isManager'] as const) {
    assert.deepEqual(rules.jobReadIds({ ...VIEWER, role: { ...VIEWER.role, isOperativeMode: false, [kind]: true } }, HELD), [], kind)
  }
  assert.deepEqual([rules.jobReadIds(null, HELD), rules.jobReadIds(VIEWER, null)], [[], []])
})

test('189: a cut-off reminder at a time the clocks skip rings on its own day', () => {
  const times = (name: RegExp) => (answer('materialCutOffReminderInstants', name) as Array<{ fireAtMs: number }>).map((row) => new Date(row.fireAtMs).toISOString().slice(0, 16))
  // Santiago is 4 hours behind until 24:00 on Saturday 5 September, then 3: Sunday starts at 01:00 there.
  assert.deepEqual(times(/Santiago/), ['2026-09-06T04:00', '2026-09-12T03:00'])
  assert.deepEqual(times(/New York/), ['2026-03-08T07:30', '2026-03-14T06:30'])
  assert.deepEqual(times(/London/), ['2026-03-29T01:30', '2026-04-04T00:30'])
})

test('189: Cancel changes puts back both entries stored under one id', () => {
  type Plan = { reviews: { set: object; remove: string[] }; entries: Array<{ index: number; set: { managerDecision: unknown } }> }
  const both = answer('timesheetReviewerUndoPlan', /both go back/) as Plan
  assert.deepEqual(both.entries.map((row) => [row.index, row.set.managerDecision]), [[0, 'approved'], [1, 'declined']])
  assert.deepEqual(both.reviews.remove, ['extraEntryReviews'])
  // Each copy's own decision is not known: as before, and the empty reviews stay, so a raise is never paid for the other.
  for (const name of [/recorded before each was kept/, /one deleted since/]) {
    const plan = answer('timesheetReviewerUndoPlan', name) as Plan
    assert.deepEqual([plan.entries.map((row) => row.index), plan.reviews.remove], [[0], ['extraEntryReviews.E1']])
  }
  assert.equal('beforeEntries' in ((rules.timesheetReviewerReviewRecord({ sheet: { ...TWICE, extraEntryReviews: {}, expenseEntries: [TWICE.expenseEntries[0]] }, entryId: 'E1', before: null, editedBy: 'BOSS', makingChanges: true } as never)?.value ?? {}) as object), false)
})
