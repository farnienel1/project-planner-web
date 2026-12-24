/** Somebody in two companies is paid by this one, and people the Weekly report could not read are named (faults of 24 Dec). */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { organizationPayPerson, payRateOnDay, weeklyReportUnreadNames, weeklyReportUnreadNotice, type WeeklyReportUnreadInput } from './index'

const elsewhere = { id: 'jo', firstName: 'Jo', organizationId: 'org-b', payBasis: 'day', dayRate: 250, employmentType: 'paye', employmentTypeTransitionFrom: 'self_employed', employmentTypeEffectiveAt: '2026-01-01T00:00:00.000Z' }

test("the other company's pay is never used: this company's pay profile, else nothing", () => {
  const here = (payProfile: { subjectId: string; fields: Record<string, unknown> } | null) => organizationPayPerson({ organizationId: 'org-a', person: elsewhere, payProfile })
  assert.deepEqual(here(null), { id: 'jo', firstName: 'Jo', organizationId: 'org-b' })
  assert.deepEqual(here({ subjectId: 'jo', fields: { payBasis: 'day', dayRate: 200 } }), { id: 'jo', firstName: 'Jo', organizationId: 'org-b', payBasis: 'day', dayRate: 200 })
  const rate = (payProfile: Parameters<typeof here>[0], history: unknown[] = []) => {
    const answer = payRateOnDay({ user: here(payProfile), operative: null, history, userIds: ['jo'], dayKey: '2026-12-15', timeZone: 'Europe/London' } as unknown as Parameters<typeof payRateOnDay>[0])
    return [answer.rate, answer.source]
  }
  assert.deepEqual(rate({ subjectId: 'jo', fields: { payBasis: 'day', dayRate: 200 } }), [200, 'profile'])
  assert.deepEqual(rate(null, [{ id: 'h1', userId: 'jo', payBasis: 'day', dayRate: 210, effectiveAt: '2026-06-01T00:00:00.000Z' }]), [210, 'history'])
  assert.deepEqual(rate(null), [null, 'none'], 'no rate here reads "Rate not set", never £250')
})

test('a person of this company, or whose document names no company, is returned unchanged', () => {
  const profile = { subjectId: 'jo', fields: { dayRate: 1 } }
  for (const organizationId of ['org-b', ' ORG-B ', 'organizations/org-b']) assert.equal(organizationPayPerson({ organizationId, person: elsewhere, payProfile: profile }), elsewhere)
  const none = { id: 'jo', dayRate: 200 }
  assert.equal(organizationPayPerson({ organizationId: 'org-a', person: none, payProfile: profile }), none)
})

const base: WeeklyReportUnreadInput = {
  unread: [{ id: 'Jo-1', timesheets: [] }],
  users: [{ id: 'al', formerUserIds: ['old-al'] }],
  bookings: [],
  managerSiteBookings: [],
  leave: [],
  range: { startDayKey: '2026-12-14', endDayKey: '2026-12-20' },
  timeZone: 'Europe/London',
}
const names = (partial: Partial<WeeklyReportUnreadInput>) => weeklyReportUnreadNames({ ...base, ...partial })
const booked = { bookings: [{ operativeId: 'jo-1', status: 'Confirmed', date: '2026-12-14T00:00:00.000Z' }] }

test('somebody who could not be read is named only when the period has something of theirs', () => {
  assert.deepEqual(names({}), [])
  assert.deepEqual(names({ bookings: [{ operativeId: 'jo-1', status: 'Confirmed', date: '2026-12-13T23:59:00.000Z' }, { operativeId: 'al', status: 'Confirmed', date: '2026-12-15' }] }), [])
  assert.deepEqual(names(booked), ['Unknown person · JO-1'])
  assert.deepEqual(names({ bookings: [{ ...booked.bookings[0], status: 'Cancelled' }] }), [])
  assert.deepEqual(names({ managerSiteBookings: [{ userId: 'jo-1', date: '2026-12-20' }] }), ['Unknown person · JO-1'])
  assert.deepEqual(names({ leave: [{ userId: 'jo-1', status: 'Approved', startDayKey: '2026-12-01', endDayKey: '2026-12-14' }] }), ['Unknown person · JO-1'])
  assert.deepEqual(names({ leave: [{ userId: 'jo-1', status: 'rejected', startDayKey: '2026-12-14', endDayKey: '2026-12-14' }] }), [])
  const sheet = (weekStart: string, weekEnd: string) => ({ unread: [{ id: 'Jo-1', timesheets: [{ id: 'timesheet_jo-1_1', data: { userId: 'jo-1', weekStart, weekEnd } }] }] })
  assert.deepEqual(names(sheet('2026-12-01T00:00:00.000Z', '2026-12-15T00:00:00.000Z')), ['Unknown person · JO-1'])
  assert.deepEqual(names(sheet('2026-12-01T00:00:00.000Z', '2026-12-13T00:00:00.000Z')), [])
  assert.deepEqual(names({ unread: [{ id: 'jo-1', timesheets: null }] }), ['Unknown person · JO-1'], 'whether they have a timesheet is not known')
})

test("they are named by the company's own name, else their operatives row; a former id or a deleted person is not missing", () => {
  const operatives = [{ id: 'row-1', linkedUserId: 'JO-1', firstName: 'Jo', lastName: 'Row' }]
  assert.deepEqual(names({ ...booked, operatives }), ['Jo Row'])
  assert.deepEqual(names({ bookings: [{ operativeId: 'ROW-1', status: 'Confirmed', date: '2026-12-16' }], operatives }), ['Jo Row'])
  assert.deepEqual(names({ ...booked, operatives, memberNames: { 'jo-1': { userId: 'jo-1', firstName: 'Jo', surname: 'Lee', displayName: 'Jo Lee' } } }), ['Jo Lee'])
  assert.deepEqual(names({ unread: [{ id: 'OLD-AL', timesheets: null }] }), [])
  assert.deepEqual(names({ ...booked, formerPeople: [{ id: 'jo-1', displayName: 'Jo Lee' }] }), [])
})

test('somebody the server refuses is a line in the report, never a stop; any other failed read is a stop, never a line', () => {
  const memberNames = Object.fromEntries([['jo-1', 'Jo Lee'], ['sam', 'Sam Smith'], ['al-2', 'Al Day']].map(([id, displayName]) => [id, { userId: id, firstName: '', surname: '', displayName }]))
  const answer = (partial: Partial<WeeklyReportUnreadInput>) => {
    const input = { ...base, memberNames, ...partial }
    return [weeklyReportUnreadNames(input), weeklyReportUnreadNotice(input)]
  }
  const refused = (id: string) => ({ id, refused: true, timesheets: null, timesheetsRefused: true })
  assert.deepEqual(answer({ unread: [refused('jo-1')] }), [[], "Jo Lee's details could not be read, so their pay is not in this report."])
  assert.deepEqual(answer({ ...booked, unread: [{ id: 'Jo-1', refused: true, timesheets: [] }] }), [[], "Jo Lee's details could not be read, so their pay is not in this report. Their hours are listed as \"Unknown\"."])
  assert.deepEqual(answer({ unread: [refused('jo-1'), refused('sam')] })[1], 'The details of Jo Lee and Sam Smith could not be read, so their pay is not in this report.')
  assert.deepEqual(answer({ unread: [refused('jo-1'), refused('sam'), refused('al-2')] })[1], 'The details of Jo Lee, Sam Smith and Al Day could not be read, so their pay is not in this report.')
  assert.deepEqual(answer({ unread: [refused('6a9632ba-1111')] })[1], "Unknown person · 6A9632BA's details could not be read, so their pay is not in this report.")
  assert.deepEqual(answer({ unread: [{ id: 'jo-1', refused: true, timesheets: [] }] }), [[], null], 'nothing of theirs in the period')
  assert.deepEqual(answer({ unread: [{ id: 'jo-1', refused: true, timesheets: null }] }), [['Jo Lee'], null], 'their timesheets failed another way')
  assert.deepEqual(answer({ unread: [{ id: 'jo-1', timesheets: null, timesheetsRefused: true }] }), [['Jo Lee'], null], 'their document failed another way')
  assert.deepEqual(answer({ unread: [refused('jo-1'), { id: 'sam', timesheets: null }] }), [['Sam Smith'], "Jo Lee's details could not be read, so their pay is not in this report."])
})
