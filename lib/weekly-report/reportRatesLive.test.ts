/**
 * A pay rate changed on any device after Generate Report, while the report is still open: the page, the PDF, the Excel
 * file and the print must be the report a new Generate would give. The people and their pay are live on this page, so a
 * rate history read only once mixed the new rate with the old history.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { after, test } from 'node:test'
import type { Booking, Project, User } from '@/types'
import { DEFAULT_INVOICING } from '../canonical/organizationSettings'
import { setActiveOrganizationTimeZone } from '../orgTime/activeOrganizationZone'
import { emptyDayRateHistory, type OperativeDayRateHistoryCollection } from '../timesheets/dayRateHistoryStorage'
import { loadWeeklyReportInputs, weeklyReportTimesheetLoad, type WeeklyReportReaders } from './loadTimesheetFeed'
import { buildWeeklyReportData } from './weeklyReportData'

setActiveOrganizationTimeZone('Europe/London')
after(() => setActiveOrganizationTimeZone(null))

const instant = new Date('2026-01-05T00:00:00Z')
const person = (dayRate: number) =>
  ({ id: 'jo', firstName: 'Jo', surname: 'Lee', email: 'jo@site.test', role: 'operative', operativeMode: true, isActive: true, passwordSet: true, employmentType: 'self_employed', payBasis: 'day', dayRate }) as unknown as User
const project = { id: 'p1', jobNumber: 'J-1', siteName: 'Site', isLive: true, createdAt: instant, updatedAt: instant } as unknown as Project
const booking = (id: string, day: string) =>
  ({ id, organizationId: 'org', operativeId: 'jo', projectId: 'p1', date: new Date(`${day}T00:00:00Z`), timeSlot: 'FULL DAY', status: 'Confirmed', bookedBy: 'Al', createdAt: instant, updatedAt: instant }) as unknown as Booking
const bookings = [booking('b1', '2026-12-15'), booking('b2', '2026-12-16')]
const range = { rangeStart: new Date('2026-12-14T00:00:00Z'), rangeEnd: new Date('2026-12-20T00:00:00Z') }

const readers = (users: User[], history: OperativeDayRateHistoryCollection): WeeklyReportReaders => ({
  lists: async () => ({
    bookingsFailed: false, leaveFailed: false, operativesFailed: false, subcontractorsFailed: false,
    bookings, managerSiteBookings: [], projects: [project], smallWorks: [], holidays: [], operatives: [], subcontractors: [], bookingsCoverFromDayKey: '',
  }),
  people: async () => ({ users, unread: [] }),
  bankHolidays: async () => true,
  timesheets: async () => [],
  payRateHistory: async () => history,
  clashApprovals: async () => ({ resolvedKeys: [], approvedKeys: [], acceptedClashes: [] }),
})
const generate = async (users: User[], history: OperativeDayRateHistoryCollection) => {
  const inputs = await loadWeeklyReportInputs({ ...range, invoicing: DEFAULT_INVOICING, timeZone: 'Europe/London' } as Parameters<typeof loadWeeklyReportInputs>[0], readers(users, history))
  assert.ok(inputs.message === null)
  return inputs
}
/** The report as the page works it out: the read timesheets, with the people and the rates as they now stand. */
const shown = (inputs: Awaited<ReturnType<typeof generate>>, users: User[], history: OperativeDayRateHistoryCollection) => {
  const load = weeklyReportTimesheetLoad({ ...inputs.timesheets, users, history })
  const report = buildWeeklyReportData({
    showAllPay: true, organizationName: 'Acme', period: { start: range.rangeStart, end: range.rangeEnd, label: 'week' },
    bookings, managerSiteBookings: [], subcontractorBookings: [], subcontractors: [], operatives: [], users, projects: [project], smallWorks: [], holidays: [],
    orgDetails: null, history, timesheetWeeks: load.weeks, timesheetSheets: load.sheets,
  } as Parameters<typeof buildWeeklyReportData>[0])
  return { total: report.grandTotal, lines: load.sheets.flatMap((sheet) => sheet.payrollLines!.map((line) => line.amount)) }
}

test('a rate changed after Generate gives the open report the figures of a new Generate', async () => {
  const before = await generate([person(200)], emptyDayRateHistory())
  assert.deepEqual(shown(before, [person(200)], before.history), { total: 400, lines: [200, 200] })

  // £250 from 16 Dec, saved on another device: the new rate on the person, and two history rows.
  const row = (id: string, dayRate: number, day: string) => ({ id, userId: 'jo', operativeId: '', payBasis: 'day', dayRate, effectiveAt: new Date(`${day}T00:00:00Z`), createdAt: instant })
  const changed = { byUserId: { jo: [row('h1', 200, '2026-01-05'), row('h2', 250, '2026-12-16')] }, byOperativeId: {} } as unknown as OperativeDayRateHistoryCollection
  const now = [person(250)]
  assert.equal(shown(before, now, before.history).total, 500, 'the history of the Generate would price 15 Dec at the new rate')
  const open = shown(before, now, changed)
  assert.deepEqual(open, { total: 450, lines: [200, 250] })
  assert.deepEqual(open, shown(await generate(now, changed), now, changed))
})

test('the page listens to the pay rates while a generated report is open, and prices the timesheets from them too', () => {
  const screen = readFileSync(new URL('../../components/weekly-report/WeeklyReportScreen.tsx', import.meta.url), 'utf8')
  assert.match(screen, /if \(!generated \|\| !organizationId \|\| !timesheetsRead\) return\s+return watchWholeDayRateHistory\(organizationId/)
  assert.match(screen, /weeklyReportTimesheetLoad\(\{ \.\.\.timesheetsRead, users: reportUsers, history: rateHistory \}\)/)
  assert.doesNotMatch(screen, /inputs\.(weeks|sheets)/, 'never the figures of the moment Generate was pressed')
})
