/** Rulebook 1.143.0 (Android launch P236): the Weekly report's figures, sections, words, file name and generate checks. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createContext, runInContext } from 'node:vm'
import * as f from '../weekly-report/p236Golden.fixtures.ts'
import { organizationTimeZone } from './index.ts'
import { weeklyReportFigures } from './weeklyReportData.ts'
import { weeklyReportFeedKeepsSignedWeek, weeklyReportFeedWeeks } from './weeklyReportFeed.ts'
import {
  REPORT_PAY_FAILED_MESSAGE,
  WEEKLY_REPORT_BUILD_FAILED_MESSAGE,
  WEEKLY_REPORT_CHOOSE_PERIOD_TEXT,
  reportPayCheck,
  weeklyReportFileName,
  weeklyReportGenerateCheck,
  weeklyReportGeneratedLabel,
  weeklyReportPeriodText,
  weeklyReportSections,
  weeklyReportSheetRows,
} from './weeklyReportSections.ts'
import { setActiveOrganizationTimeZone } from '../orgTime/activeOrganizationZone.ts'

const golden = JSON.parse(readFileSync(new URL('../weekly-report/p236Golden.json', import.meta.url), 'utf8')) as Record<string, unknown>
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/** The input of web's "<country> signed" golden, as the plain JSON an app passes through the packed script. */
function plainInput(country: 'GB' | 'US' | 'NZ') {
  const zone = organizationTimeZone(country)
  setActiveOrganizationTimeZone(zone)
  const feed = f.feedFor(f.sheetScenarios(zone).signed, zone)
  const day = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
  return plain({
    organizationName: 'Raccord & Sons (UK)', startDayKey: day(f.PERIOD.start), endDayKey: day(f.PERIOD.end),
    bookings: f.bookings, managerSiteBookings: f.managerSiteBookings, subcontractorBookings: f.subcontractorBookings, subcontractors: f.subcontractors,
    operatives: f.operatives, users: f.users, projects: f.allProjects, smallWorks: f.smallWorks, holidays: f.holidays, organization: f.orgDetails(country),
    payRateHistory: [...Object.values(f.history.byUserId).flat(), ...Object.values(f.history.byOperativeId).flat()],
    userIdAliases: f.userIdAliases, bankHolidayDayKeys: f.bankHolidayDayKeys, formerPeople: f.formerPeople, viewer: f.admin,
    ...feed,
  }) as unknown as Record<string, unknown>
}
const sectionsOf = (country: 'GB' | 'US' | 'NZ') => weeklyReportSections(weeklyReportFigures(plainInput(country) as never))

for (const country of ['GB', 'US', 'NZ'] as const) {
  test(`1.143.0 P236: plain JSON input gives web's recorded sections (${country})`, () => {
    // Web names the columns `headers`; `totalRows` is new.
    const asWeb = plain(sectionsOf(country)).map(({ totalRows: _totalRows, columns, ...row }) => ({ ...row, headers: columns }))
    assert.deepEqual(asWeb, golden[`${country} signed: sections`])
  })
}

test('1.143.0 P236: the packed script gives the same sections', () => {
  const context = createContext({})
  const packed = readFileSync(new URL('./dist/canonical-business.js', import.meta.url), 'utf8')
  const answer = runInContext(
    `${packed}\n;(() => { const lib = ProjectPlannerCanonical; return JSON.stringify(lib.weeklyReportSections(lib.weeklyReportFigures(JSON.parse(${JSON.stringify(JSON.stringify(plainInput('NZ')))})))) })()`,
    context
  ) as string
  assert.deepEqual(JSON.parse(answer), plain(sectionsOf('NZ')))
})

test('1.143.0 P236: totalRows are the total rows of every section, in the order the report shows', () => {
  const sections = sectionsOf('GB')
  assert.deepEqual([...new Set(sections.map((row) => row.key))], [
    'warnings', 'approvedClashes', 'project', 'allProjects', 'subContractors', 'annualLeave', 'managerSchedule', 'payeOvertime', 'priceWork', 'expenses', 'paySummary',
  ])
  for (const section of sections) {
    for (const cells of section.rows) assert.equal(cells.length, section.columns.length, section.title)
    for (const index of section.totalRows) assert.match(section.rows[index].join(' '), /total|all project work/i)
  }
  const rows = weeklyReportSheetRows({ organizationName: 'Co', periodText: 'P', invoicingPeriodLabel: 'I', generatedText: 'G', sections })
  assert.equal(rows.filter((row) => row.bold).length, sections.reduce((sum, section) => sum + section.totalRows.length, 0))
})

test('1.143.0 P236: file name, period and generated words are the organisation day and zone', () => {
  assert.equal(weeklyReportFileName({ periodStartDayKey: '2026-09-16', extension: 'xlsx' }), 'WeeklyReport-20260916.xlsx')
  assert.equal(weeklyReportFileName({ periodStartDayKey: '2026-09-16', extension: '.pdf' }), 'WeeklyReport-20260916.pdf')
  assert.equal(weeklyReportPeriodText({ startDayKey: '2026-12-16', endDayKey: '2027-01-15' }), '16 December 2026 – 15 January 2027')
  const atMs = Date.parse('2026-09-30T23:07:00Z')
  assert.equal(weeklyReportGeneratedLabel({ atMs, timeZone: 'Europe/London' }), '1 Oct 2026 at 00:07')
  assert.equal(weeklyReportGeneratedLabel({ atMs, timeZone: 'America/New_York' }), '30 Sept 2026 at 19:07')
})

test('1.143.0 P236: the generate checks run in order', () => {
  const admin = { role: 'admin', adminAccess: true }
  const all = { viewer: admin, periodChosen: true, organizationPayStatus: 'ready' as const, bankHolidaysLoaded: true, buildFailed: false, people: [{ name: 'Ada', status: 'ready' as const }] }
  assert.deepEqual(weeklyReportGenerateCheck(all), { ready: true, reason: null, message: null })
  const bad = { ...all, periodChosen: false, organizationPayStatus: 'failed' as const, bankHolidaysLoaded: false, buildFailed: true, people: [{ name: 'Ada', status: 'failed' as const }] }
  const steps = [
    [{ viewer: { role: 'manager', manager: true, weeklyReports: true } }, 'access', null],
    [{}, 'period', WEEKLY_REPORT_CHOOSE_PERIOD_TEXT],
    [{ periodChosen: true }, 'pay', REPORT_PAY_FAILED_MESSAGE],
    [{ periodChosen: true, organizationPayStatus: 'ready' as const }, 'bankHolidays', null],
    [{ periodChosen: true, organizationPayStatus: 'ready' as const, bankHolidaysLoaded: true }, 'build', WEEKLY_REPORT_BUILD_FAILED_MESSAGE],
    [{ periodChosen: true, organizationPayStatus: 'ready' as const, bankHolidaysLoaded: true, buildFailed: false }, 'peoplePay', 'Could not load pay details for Ada, so this report cannot be built yet. Try again.'],
  ] as const
  for (const [change, reason, message] of steps) {
    assert.deepEqual(weeklyReportGenerateCheck({ ...bad, ...change }), { ready: false, reason, message })
  }
  assert.equal(weeklyReportGenerateCheck({ ...all, viewer: null }).reason, 'access')
  assert.equal(reportPayCheck({ organizationStatus: 'ready', people: [{ name: 'Sam', status: 'loading' }] }).message, 'Waiting for pay details for Sam…')
})

test('1.143.0 P236: which signed weeks stay in the feed', () => {
  const change = (partial: Record<string, unknown>) => ({ reopened: true, waitingFor: 'person', changed: true, exported: false, ...partial }) as never
  assert.equal(weeklyReportFeedKeepsSignedWeek({ revision: 0, exported: false, change: null }), true)
  assert.equal(weeklyReportFeedKeepsSignedWeek({ revision: 0, exported: false, change: change({}) }), false)
  assert.equal(weeklyReportFeedKeepsSignedWeek({ revision: 0, exported: false, change: change({ waitingFor: 'lineManager', bookingsChanged: false }) }), true)
  assert.equal(weeklyReportFeedKeepsSignedWeek({ revision: 0, exported: true, change: change({ reopened: false, waitingFor: null, exported: true }) }), false, 'a revision is due')
})

test('1.143.0 P236: a signed-up account and a named trade come first in a merged week', () => {
  const week = (userId: string, trade: string) => ({
    userId, trade, personName: userId, weekStart: new Date('2026-09-16T00:00:00Z'), weekEnd: new Date('2026-09-30T00:00:00Z'), override: { lines: [], priceWork: [], expenses: [] },
  }) as never
  const users = [{ id: 'old', email: 'a@x.test', passwordSet: false }, { id: 'live', email: 'A@x.test', passwordSet: true }]
  const merged = weeklyReportFeedWeeks({ weeks: [week('old', 'Sparks'), week('live', 'General')], users, timeZone: 'Europe/London' }) as Array<{ userId: string }>
  assert.deepEqual(merged.map((row) => row.userId), ['live'])
})
