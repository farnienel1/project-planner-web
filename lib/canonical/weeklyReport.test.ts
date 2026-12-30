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
} from './weeklyReportSections.ts'
import { weeklyReportDaysText } from './weeklyReportPay.ts'
import { weeklyReportWorkbookMoneyFormat, weeklyReportWorkbookSheets } from './weeklyReportWorkbook.ts'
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
})

test('1.205.0: the Excel file has the projects with their totals first and the people at the bottom', () => {
  const figures = weeklyReportFigures(plainInput('GB') as never)
  const [report, warnings, ...more] = weeklyReportWorkbookSheets({ figures, periodText: 'P', generatedText: 'G' })
  assert.deepEqual([report.name, warnings.name, more.length], ['Weekly Report', 'Warnings', 0])
  const headings = report.rows.filter((row) => row.style === 'heading').map((row) => String(row.cells[0]))
  assert.deepEqual([...new Set(headings.map((title) => title.split(' — ')[0]))], [
    'Project Breakdown', 'Sub Contractors', 'Annual Leave', 'Manager / Admin Additional Schedule', 'PAYE overtime', 'Price Work', 'Expenses', 'Pay Summary',
  ])
  assert.deepEqual(headings.slice(-figures.paySummary.length), figures.paySummary.map((person) => `Pay Summary — ${person.person}`), 'each person has a section')
  const value = (cell: unknown) => (cell as { value: number }).value
  // Every project and every person has a total, with a blank row after it.
  const totals = report.rows.flatMap((row, index) => (row.style === 'total' ? [{ row, next: report.rows[index + 1]?.style }] : []))
  assert.ok(totals.every(({ next }) => next === 'blank' || next === 'check'))
  const checks = report.rows.flatMap((row, index) => (row.style === 'check' ? [{ row, next: report.rows[index + 1]?.style }] : []))
  assert.ok(checks.every(({ next }) => next === 'blank'))
  assert.deepEqual(checks.map(({ row }) => (typeof row.cells[0] === 'string' ? row.cells[0] : (row.cells[0] as { text: string }).text)), figures.paySummary.flatMap((person) => (person.check ? [person.check.label] : [])))
  assert.deepEqual(totals.filter(({ row }) => row.cells[0] === 'Project Total').map(({ row }) => value(row.cells[5])), figures.projectGroups.map((group) => Math.round(group.projectHours * 100) / 100))
  assert.deepEqual(
    totals.filter(({ row }) => figures.paySummary.some((person) => row.cells[0] === `${person.person} total`)).map(({ row }) => value(row.cells[8])),
    figures.paySummary.map((person) => person.personTotal)
  )
  const grand = report.rows.filter((row) => row.style === 'grandTotal')
  assert.deepEqual(grand.map((row) => row.cells[0]), ['All Project Work', 'Grand Total'])
  assert.equal(value(grand[1].cells[8]), figures.grandTotal)
  assert.ok(report.rows.slice(report.rows.indexOf(grand[1]) + 1).every((row) => row.style === 'note'), 'nothing but the notes under the people')
  // Hours, days and money each in one column, on every table.
  for (const row of report.rows) row.cells.forEach((cell, at) => typeof cell === 'object' && 'value' in cell && assert.equal(at, { hours: 5, days: 6, money: 8 }[cell.format]))
  for (const sheet of [report, warnings]) for (const row of sheet.rows) if (['columns', 'row', 'total', 'check', 'grandTotal'].includes(row.style)) assert.equal(row.cells.length, sheet.widths.length)
  assert.equal(warnings.rows.filter((row) => row.style === 'row').length, figures.warnings.length + figures.approvedClashes.length)
  assert.deepEqual(['GBP', 'USD', 'SEK'].map(weeklyReportWorkbookMoneyFormat), ['"£"#,##0.00', '"$"#,##0.00', '"kr "#,##0.00'])
})

test('1.205.0: the Excel file cuts no line, rounds days as the screen does and leaves hidden pay out of the Grand Total row', () => {
  const line = (over: Record<string, unknown> = {}) => ({ kind: 'weekdayStandard', dates: '16 Sep', line: 'Weekday standard', hours: 8.5, days: 1, daysExact: 1, rateText: '£200.00/day', pay: 200, payLabel: null, source: 'live', ...over })
  const person = (name: string, lines: unknown[], personTotalLabel: string | null = null) => ({ person: name, role: 'Operative', lines, personTotal: 200, personTotalLabel, check: null })
  const long = 'Hourly · Saturday 19 Sep outside the window ×1.5 (6.5h × 1.5 = 9.75h) · signed timesheet'
  const base = weeklyReportFigures(plainInput('GB') as never)
  const figures = {
    ...base,
    projectGroups: [{ projectName: 'A job with a name that is longer than its column is wide', jobNumber: 'J-1', projectHours: Number.NaN, projectTotal: 3.425, rows: [{ person: 'Ada', trade: '', role: 'Operative', hours: 29.11, days: 3.425 }] }],
    annualLeaveRows: [],
    paySummary: [person('Ada', [line({ line: long, daysExact: 3.425 }), line()]), person('Pat', [line({ hours: 28, payLabel: '—', rateText: '—' })], '—')],
    payHiddenPeople: 1,
  } as never
  const [report] = weeklyReportWorkbookSheets({ figures, periodText: 'P', generatedText: 'G' })
  const wraps = report.rows.flatMap((row) => row.cells).filter((cell) => typeof cell === 'object' && 'wrap' in cell)
  assert.deepEqual(wraps.map((cell) => (cell as { text: string }).text), ['A job with a name that is longer than its column is wide', long], 'only what does not fit')
  const shown = (3.425).toFixed(2)
  const at = (text: string) => report.rows.find((row) => row.cells[0] === text)?.cells.slice(5, 7)
  assert.deepEqual(at('Project Total'), ['', { value: Number(shown), format: 'days' }], 'a figure that is not there is an empty cell')
  assert.deepEqual(report.rows.find((row) => row.cells[2] === '16 Sep')?.cells[6], { value: Number(weeklyReportDaysText(3.425, 'weekdayStandard')), format: 'days' })
  assert.deepEqual(at('Pat total'), [{ value: 28, format: 'hours' }, { value: 1, format: 'days' }])
  assert.deepEqual(at('Grand Total')?.[0], { value: 17, format: 'hours' }, 'as the money beside it: not of somebody whose pay is hidden')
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
