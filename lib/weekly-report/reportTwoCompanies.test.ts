/**
 * Faults of 24 Dec. 9: somebody who works for two companies is paid in this company's Weekly report by this company's rate
 * only, whichever company they opened last. 8: a country the bank holiday service has no list for has no bank holidays.
 */
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { NextRequest } from 'next/server'
import type { Booking, Project, User } from '@/types'
import { GET as bankHolidays } from '../../app/api/bank-holidays/route'
import type { PayProfileDocument } from '../canonical'
import { DEFAULT_INVOICING } from '../canonical/organizationSettings'
import { PAID_AT_A, sheetAtB, signedAtB } from '../canonical/ownCompany.samples'
import { parseOrgUser } from '../firebase/parseUser'
import { installFakeFirestore } from '../owner/fakeFirestoreRest'
import { resetRateLimitForTests } from '../security/rateLimit'
import { emptyDayRateHistory } from '../timesheets/dayRateHistoryStorage'
import { weeklyReportTimesheetLoad } from './loadTimesheetFeed'
import { reportUsersWithOwnPay } from './reportPeople'
import { buildWeeklyReportData } from './weeklyReportData'
import { weeklyReportSections } from './weeklyReportSections'

const stored = { email: 'jo@site.test', firstName: 'Jo', surname: 'Lee', role: 'operative', operativeMode: true, isActive: true, passwordSet: true, payBasis: 'day', dayRate: 250, employmentType: 'self_employed' }
const user = (organizationId: string, extra: Record<string, unknown> = {}): User => parseOrgUser('jo', { ...stored, organizationId, ...extra })!
const instant = new Date('2026-12-01T00:00:00Z')
const project = { id: 'p1', jobNumber: 'J-1', siteName: 'Site', isLive: true, createdAt: instant, updatedAt: instant } as unknown as Project
const booking = (id: string, day: string): Booking =>
  ({ id, organizationId: 'org-a', operativeId: 'jo', projectId: 'p1', date: new Date(`${day}T00:00:00Z`), timeSlot: 'FULL DAY', status: 'Confirmed', bookedBy: 'Al', createdAt: instant, updatedAt: instant }) as unknown as Booking

/** Jo's pay in org-a's report for two booked days. */
function joPay(person: User, profile: Record<string, unknown> | null, history = emptyDayRateHistory()) {
  const profileOf = (): PayProfileDocument | null => (profile ? { subjectId: 'jo', fields: profile } : null)
  const report = buildWeeklyReportData({
    showAllPay: true,
    organizationName: 'Acme',
    period: { start: new Date('2026-12-14T00:00:00Z'), end: new Date('2026-12-20T00:00:00Z'), label: 'week' },
    bookings: [booking('b1', '2026-12-15'), booking('b2', '2026-12-16')],
    managerSiteBookings: [], subcontractorBookings: [], subcontractors: [], operatives: [],
    users: reportUsersWithOwnPay('org-a', [person], profileOf),
    projects: [project], smallWorks: [], holidays: [], orgDetails: null, history,
  })
  return { rows: report.paySummary.map((row) => [row.person, row.rate, row.personTotal]), total: report.grandTotal, text: JSON.stringify(weeklyReportSections(report)) }
}

test("the report never uses the other company's £250: this company's £200, its rate history, else Rate not set", () => {
  const elsewhere = user('org-b')
  const here = joPay(elsewhere, { payBasis: 'day', dayRate: 200 })
  assert.equal(here.total, 400)
  assert.deepEqual(here.rows, joPay(user('org-a', { dayRate: 200 }), null).rows, 'the same rows as for somebody only in this company at £200')
  const history = { byUserId: { jo: [{ id: 'h1', userId: 'jo', operativeId: '', payBasis: 'day', dayRate: 210, effectiveAt: instant, createdAt: instant }] }, byOperativeId: {} } as unknown as ReturnType<typeof emptyDayRateHistory>
  assert.equal(joPay(elsewhere, null, history).total, 420)
  const none = joPay(elsewhere, null)
  assert.equal(none.total, 0)
  assert.match(none.text, /Rate not set/)
  assert.equal(joPay(user('org-b', { employmentType: 'paye' }), { payBasis: 'day', dayRate: 200, employmentType: 'self_employed' }).total, 400)
  assert.equal(joPay(user('org-b', { employmentType: 'paye' }), { payBasis: 'day', dayRate: 200 }).total, 400, "PAYE there is not this company's either")
  const changed = reportUsersWithOwnPay('org-a', [elsewhere], () => ({ subjectId: 'jo', fields: { payBasis: 'hourly', hourlyRate: '25', employmentType: 'paye', employmentTypeTransitionFrom: 'self_employed', employmentTypeEffectiveAt: { seconds: 1767225600, nanoseconds: 0 } } }))[0]
  assert.deepEqual(
    [changed.payBasis, changed.dayRate, changed.hourlyRate, changed.employmentType, changed.employmentTypeTransitionFrom, changed.employmentTypeEffectiveAt?.toISOString()],
    ['hourly', undefined, 25, 'paye', 'self_employed', '2026-01-01T00:00:00.000Z'],
    'read as the roster reads a pay profile'
  )
})

test('a company where nobody opened another one gets the very same list back, whatever the pay profiles say', () => {
  const users = [user('org-a'), user('ORG-A')]
  assert.equal(reportUsersWithOwnPay('org-a', users, () => ({ subjectId: 'jo', fields: { dayRate: 1 } })), users)
  assert.equal(joPay(user('org-a'), null).total, 500)
})

test('1.191.0: the check line reads a signed sheet at what they signed when their own company is another one, else at the rate here', () => {
  const { bookings, jobs, policyState } = sheetAtB()
  const amounts = (organizationId: string) =>
    weeklyReportTimesheetLoad({
      users: reportUsersWithOwnPay('B', [parseOrgUser('SAM', { ...stored, ...PAID_AT_A, email: 'sam@x.test', organizationId, dayRate: 180 })!], () => null),
      storedSheets: [{ id: `timesheet_SAM_${Date.UTC(2026, 11, 1) / 1000}`, data: { userId: 'SAM', weekStart: '2026-12-01T00:00:00.000Z', weekEnd: '2026-12-15T00:00:00.000Z', ...signedAtB(PAID_AT_A) } }],
      bookings: bookings.map((row) => ({ ...row, date: new Date(row.date as string) })) as unknown as Booking[],
      projects: jobs as unknown as Project[], smallWorks: [], operatives: [], managerSiteBookings: [],
      rangeStart: new Date('2026-12-01T00:00:00Z'), rangeEnd: new Date('2026-12-15T00:00:00Z'),
      invoicing: DEFAULT_INVOICING, payrollPolicyState: policyState, bookingsCoverFromDayKey: '', timeZone: 'Europe/London',
    }).sheets[0].payrollLines!.map((line) => line.amount)
  assert.deepEqual(amounts('A'), [250, 250])
  assert.deepEqual(amounts('B'), [180, 180], 'somebody of this company: as before')
})

test('1.192.0: the whole report, as the web builds it: signed at £250, £180 here by now, not signed off yet', () => {
  const { bookings, jobs, policyState } = sheetAtB()
  const report = (organizationId: string) => {
    const users = reportUsersWithOwnPay('B', [parseOrgUser('SAM', { ...stored, ...PAID_AT_A, email: 'sam@x.test', organizationId, dayRate: 180 })!], () => ({ subjectId: 'SAM', fields: { payBasis: 'day', dayRate: 180, employmentType: 'self_employed' } }))
    const booked = bookings.map((row) => ({ ...row, date: new Date(row.date as string) })) as unknown as Booking[]
    const projects = jobs as unknown as Project[]
    const range = { rangeStart: new Date('2026-12-01T00:00:00Z'), rangeEnd: new Date('2026-12-15T00:00:00Z') }
    const load = weeklyReportTimesheetLoad({
      users, bookings: booked, projects, smallWorks: [], operatives: [], managerSiteBookings: [], ...range,
      storedSheets: [{ id: `timesheet_SAM_${Date.UTC(2026, 11, 1) / 1000}`, data: { userId: 'SAM', weekStart: '2026-12-01T00:00:00.000Z', weekEnd: '2026-12-15T00:00:00.000Z', ...signedAtB(PAID_AT_A) } }],
      invoicing: DEFAULT_INVOICING, payrollPolicyState: policyState, bookingsCoverFromDayKey: '', timeZone: 'Europe/London',
    })
    const built = buildWeeklyReportData({
      showAllPay: true, organizationName: 'Acme', period: { start: range.rangeStart, end: range.rangeEnd, label: 'fortnight' },
      bookings: booked, managerSiteBookings: [], subcontractorBookings: [], subcontractors: [], operatives: [], users, projects, smallWorks: [], holidays: [],
      orgDetails: null, history: emptyDayRateHistory(), timesheetSheets: load.sheets, timesheetWeeks: load.weeks,
    } as Parameters<typeof buildWeeklyReportData>[0])
    return { total: built.grandTotal, rows: built.paySummary.map((row) => [row.rate, row.personTotal]), text: JSON.stringify(weeklyReportSections(built)) }
  }
  const theirs = report('A')
  assert.equal(theirs.total, 500)
  assert.match(theirs.text, /Timesheet £500\.00 ✓/)
  assert.doesNotMatch(theirs.text, /£180|£360/)
  const ours = report('B')
  assert.equal(ours.total, 360, 'somebody of this company: as before')
  assert.match(ours.text, /Timesheet £360\.00 ✓/)
})

const realFetch = globalThis.fetch
const realKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY
afterEach(() => {
  resetRateLimitForTests()
  globalThis.fetch = realFetch
  if (realKey === undefined) delete process.env.NEXT_PUBLIC_FIREBASE_API_KEY
  else process.env.NEXT_PUBLIC_FIREBASE_API_KEY = realKey
})

test('/api/bank-holidays: 404 and 204 from the service are a country with no list; any other refusal is a failed load', async () => {
  process.env.NEXT_PUBLIC_FIREBASE_API_KEY = 'test-key'
  const answer = async (status: number, body: string | null, country = 'AE') => {
    installFakeFirestore({}, { localId: 'u1', email: 'u1@site.test', emailVerified: true })
    const signedIn = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes('date.nager.at') ? new Response(body, { status }) : signedIn(input, init)) as typeof fetch
    const response = await bankHolidays(new NextRequest(`https://app.test/api/bank-holidays?year=2026&country=${country}`, { headers: { authorization: 'Bearer t' } }))
    return [response.status, response.status === 200 ? await response.json() : null]
  }
  const list = [{ date: '2026-12-25', localName: 'Christmas Day' }]
  assert.deepEqual(await answer(200, JSON.stringify(list)), [200, list])
  assert.deepEqual(await answer(404, '{}'), [200, []])
  assert.deepEqual(await answer(204, null), [200, []])
  assert.deepEqual(await answer(500, '{}'), [502, null])
  assert.deepEqual(await answer(429, '{}'), [502, null])
  assert.deepEqual(await answer(500, '{}', 'US-CA'), [200, []], 'a stored region outside the list never blocks every report')
})
