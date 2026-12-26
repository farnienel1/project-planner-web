/**
 * Contract cases: a stored date no calendar has costs that date alone, which job documents a person loads (`jobReadIds`),
 * a reminder at a time the clock change skips, and Cancel changes on two entries stored under one id.
 */
import * as rules from '.'
import { at, spent, work } from './timesheetEntryRows.samples'

type Case = { function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }

/** A time written in nanoseconds: no calendar has it. */
export const NO_DAY = 1_796_601_600_000_000_000
const LONDON = 'Europe/London'
const DAY = Date.UTC(2026, 11, 9)

const role = (kind: 'operative' | 'manager') => ({ isSuperAdmin: false, isAdmin: false, isManager: kind === 'manager', isOperativeMode: kind === 'operative' })
export const VIEWER = { role: role('operative'), ids: ['SAM', 'SAM-OLD'], email: 'sam@site.test' }
/** What an app holds for an operative: each list names jobs the others do not. */
export const HELD = {
  bookings: [
    { id: 'B1', operativeId: 'SAM', projectId: 'J1', status: 'Confirmed', dateMs: DAY },
    { id: 'B2', operativeId: 'SAM-OLD', projectId: 'J2', status: 'Cancelled', dateMs: DAY },
    { id: 'B3', operativeId: 'SAM', projectId: 'J1', status: 'Completed', dateMs: DAY },
    { id: 'B4', operativeId: 'SAM', projectId: '', status: 'Confirmed', dateMs: DAY },
  ],
  managerSiteBookings: [
    { id: 'M1', userId: 'SAM', locationType: 'project', locationId: 'J3', status: 'Confirmed', dateMs: DAY },
    { id: 'M2', userId: 'SAM', locationType: 'office', locationId: 'OFFICE', status: 'Confirmed', dateMs: DAY },
  ],
  tasks: [
    { id: 'T1', projectId: 'J4', assignedOperativeIds: ['SAM'] },
    { id: 'T2', projectId: 'J9', assignedOperativeIds: ['LEE'] },
  ],
  deadlineJobIds: ['J5', 'J1'],
}

export const TWICE = {
  operativeSignedAt: at(11), managerSignedAt: at(12),
  expenseEntries: [spent('E1', 12.5, { managerDecision: 'edited', managerRevisedAmount: 200 }), spent('E1', 7, { managerDecision: 'edited', managerRevisedAmount: 200 })],
  extraEntryReviews: { E1: { decision: 'edited', revisedAmount: 200, reviewedAmount: 12.5, reviewedByUserId: 'BOSS', reviewedAtMs: at(12).seconds * 1000 } },
}
const heldBefore = [{ managerDecision: 'approved', managerRevisedAmount: null }, { managerDecision: 'declined', managerRevisedAmount: null }]
const session = (over: object) => ({
  reviewerBookingEdits: {
    review__extra__e1: { kind: 'extraReview', entryId: 'E1', before: null, beforeEntry: heldBefore[0], beforeReviews: false, editedBy: 'BOSS', forSignedAtMs: at(11).seconds * 1000, forManagerSignedAtMs: at(12).seconds * 1000, ...over },
  },
})

export function tidyUpCases(): Case[] {
  const out: Case[] = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value ?? null))
  const call = (fn: keyof typeof rules, name: string, ...args: unknown[]) => {
    const plain = json(args) as unknown[]
    const expected = json((rules[fn] as (...given: unknown[]) => unknown)(...plain))
    out.push({ function: fn, name, input: plain[0], ...(plain.length > 1 ? { args: plain } : {}), expected })
  }

  for (const [name, value] of [['a time in nanoseconds', NO_DAY], ['a stored time past the last year', { seconds: 1_796_601_600_000, nanoseconds: 0 }], ['a good one', DAY]] as const) {
    call('documentInstantMs', name, value)
    call('bookingDateMs', name, value)
    call('timesheetTimestampMs', name, value)
    call('holidayDocumentDayKey', name, value, LONDON)
  }
  const HELD_DAYS: ReadonlyArray<[string, string, Record<string, unknown>]> = [
    ['bookings', 'date', {}], ['managerSiteBookings', 'date', {}], ['subcontractorBookings', 'date', {}], ['holidayBookings', 'startDate', { endDate: DAY }],
    ['holidayBookings', 'endDate', { startDate: DAY }], ['operativeDayRateHistory', 'effectiveAt', {}], ['priceWorkItems', 'endDate', { startDate: DAY }], ['expenseItems', 'date', {}], ['settings', 'weekStart', {}],
  ]
  for (const [collection, key, rest] of HELD_DAYS) {
    call('recordDatesOffCalendar', `${collection} ${key}: no figure from it`, collection, { ...rest, [key]: NO_DAY })
    call('recordDatesOffCalendar', `${collection} ${key}: a good day`, collection, { ...rest, [key]: DAY })
  }
  call('recordDatesOffCalendar', 'a day on a timesheet’s expense', 'settings', { weekStart: DAY, expenseEntries: [{ date: NO_DAY }] })
  call('recordDatesOffCalendar', 'no day at all, and words that are none, are not this', 'operativeDayRateHistory', { effectiveAt: 'soon' })
  const changed = { firstName: 'Sam', email: 'sam@site.test', employmentType: 'paye', employmentTypeTransitionFrom: 'self_employed' }
  call('parseUserDocument', 'a change of employment type on no day is kept, without a day', 'SAM', { ...changed, employmentTypeEffectiveAt: NO_DAY }, {})
  call('employmentTypeChangeUnread', 'that person’s pay is not known', { ...changed, employmentTypeEffectiveAt: null })
  call('employmentTypeChangeUnread', 'a change with a day', { ...changed, employmentTypeEffectiveAt: DAY })
  call('employmentTypeChangeUnread', 'no change stored', { employmentType: 'paye' })
  call('parseTimesheetStatusFields', 'signed, counter signed and exported at times on no calendar: still all three', { operativeSignedAt: NO_DAY, operativeSignedByName: 'Sam', managerSignedAt: NO_DAY, exportedAt: NO_DAY })

  const heldAt = { seconds: DAY / 1000, nanoseconds: 0 }
  const held = { userId: 'SAM', weekStart: heldAt, weekEnd: heldAt, expenseEntries: [{ id: 'E1', title: 'Van', amount: 5, date: NO_DAY }] }
  call('timesheetSavePlan', 'a stored entry on no calendar: refused, nothing is written over it', {
    stored: held, loaded: null, next: { lateNote: 'Back on Monday' }, reviewer: false, writerUserId: 'SAM', userId: 'SAM', timeZone: LONDON, nowMs: DAY,
    period: { startDayKey: '2026-12-09', endDayKey: '2026-12-09' },
  })

  const deadline = { id: 'D1', projectId: 'J1', title: 'First fix', status: 'notStarted' }
  call('deadlineListSavePlan', 'another deadline’s stored day is no date: the new one is saved, the other stays as stored', {
    projectId: 'J1', stored: [{ ...deadline, dueDate: NO_DAY }], base: [], next: [{ ...deadline, id: 'D2', title: 'Second fix', dueMs: DAY }], addOnly: true,
  })

  call('jobReadIds', 'an operative: bookings of any status, own days as a manager, tasks and deadlines', VIEWER, HELD)
  call('jobReadIds', 'nothing held yet', VIEWER, {})
  call('jobReadIds', 'a manager reads every job: no ids', { ...VIEWER, role: role('manager') }, HELD)
  call('jobReadIds', 'nobody signed in', null, HELD)

  const plan = { hour: 0, minute: 0, isoWeekdays: [6, 7] }
  for (const [name, timeZone, now, hour, minute] of [
    ['Santiago, midnight skipped: the first minute of that day, not the evening before', 'America/Santiago', '2026-09-05T12:00:00Z', 0, 0],
    ['New York, 02:30 skipped: an hour later', 'America/New_York', '2026-03-07T12:00:00Z', 2, 30],
    ['London, 01:30 skipped: an hour later', LONDON, '2026-03-28T12:00:00Z', 1, 30],
  ] as const) call('materialCutOffReminderInstants', name, { plan: { ...plan, hour, minute }, nowMs: Date.parse(now), timeZone, count: 2 })

  call('timesheetReviewerReviewRecord', 'two entries under one id: what each held is kept', {
    sheet: { ...TWICE, extraEntryReviews: undefined, expenseEntries: [spent('E1', 12.5, heldBefore[0]), spent('E1', 7, heldBefore[1])] }, entryId: 'E1', before: null, editedBy: 'BOSS', makingChanges: true,
  })
  call('timesheetReviewerReviewRecord', 'one id on price work and on an expense', {
    sheet: { ...TWICE, extraEntryReviews: undefined, priceWorkEntries: [work('E1', 100)], expenseEntries: [spent('E1', 12.5, heldBefore[0])] }, entryId: 'E1', before: null, editedBy: 'BOSS', makingChanges: true,
  })
  for (const [name, over] of [['both go back, and the sheet holds no reviews again', { beforeEntries: heldBefore }], ['recorded before each was kept: only the first', {}], ['one deleted since: only the first', { beforeEntries: [...heldBefore, heldBefore[0]] }]] as const) {
    call('timesheetReviewerUndoPlan', `two entries under one id: ${name}`, { sheet: { ...TWICE, ...session(over) }, bookings: [], timeZone: LONDON })
  }
  return out
}
