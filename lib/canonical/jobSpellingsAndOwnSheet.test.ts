/**
 * Rulebook 1.179.0: a job's records stored under its id in capitals are that job's (§1 "Job keys"), a material line with
 * no day has the day it was added (P782), and one sheet is listed for each pay run (P781). Random data proves that
 * ordinary records give the answers they gave before.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { getTaskProjectHref, resolveProjectName } from '@/lib/tasks/taskUtils'
import * as report from '@/lib/weekly-report/p236Golden.fixtures'
import type { Project, ProjectTask } from '@/types'
import { CUT_OFF, JOB, JOB_IN_CAPITALS, LINES, SHEETS, cutOffInput } from './jobSpellingsAndOwnSheet.samples'
import {
  documentDayKey,
  jobsByIdAnyCase,
  leaveCoverageRowsForDays,
  managerClashRows,
  managerSiteBookingDisplayTitle,
  materialCutOffWarningRows,
  newestFirstOwnIdLast,
  normalizeDocumentId,
  operativeClashCards,
  ownTimesheetPerPeriod,
  parseMaterialLineDocument,
  timesheetPayrollLines,
  variationParentIdForms,
} from './index'
import { weeklyReportFigures } from './weeklyReportData'
import { weeklyReportSections } from './weeklyReportSections'

let seed = 1179
const next = (n: number) => {
  seed = (seed * 1103515245 + 12345) % 2147483648
  return Math.floor((seed / 2147483648) * n)
}
const pick = <T>(rows: ReadonlyArray<T>): T => rows[next(rows.length)]
const list = <T>(most: number, one: (index: number) => T): T[] => Array.from({ length: next(most + 1) }, (_, index) => one(index))
const hex = () => Array.from({ length: 12 }, () => '0123456789abcdef'[next(16)]).join('')

const TZ = 'Europe/London'
const DAY = '2026-12-25'
const LABEL = 'J-7 Mill Lane'
const job = { ...CUT_OFF.projects[0], jobType: 'Projects' }
const POLICY = {
  standardDayStart: '07:30', standardDayEnd: '16:00', unpaidBreakMinutes: 30, breakWindowStart: '12:00', breakWindowEnd: '12:30',
  standardPaidHours: 8, weekdayOvertimeMultiplier: 1.5,
}
const STATE = { current: POLICY, prior: null, effectiveFrom: null, scheduled: null }
const sam = { id: 'U1', email: 'sam@x.test', firstName: 'Sam', surname: 'Lee', isActive: true, passwordSet: true, role: 'operative', operativeMode: true, employmentType: 'self_employed', payBasis: 'day', dayRate: 240 }
const pat = { id: 'U2', email: 'pat@x.test', firstName: 'Pat', surname: 'Hall', isActive: true, passwordSet: true, role: 'manager', manager: true, permissions: { manager: true } }
const labour = (id: string, projectId: string) => ({ id, operativeId: 'U1', projectId, date: `${DAY}T00:00:00.000Z`, dayKey: DAY, timeSlot: 'FULL DAY', status: 'Confirmed' })
const place = (id: string, locationId: string) => ({ id, userId: 'U2', locationType: 'project', locationId, date: `${DAY}T00:00:00.000Z`, dayKey: DAY, timeSlot: 'FULL DAY', status: 'Confirmed' })

test('jobsByIdAnyCase: a job under its id in capitals or small letters; its own id always wins', () => {
  const jobs = jobsByIdAnyCase([[JOB, 'a'], ['Mixed-Id', 'b'], ['mixed-id', 'c']])
  assert.equal(jobs.get(JOB), 'a')
  assert.equal(jobs.get(JOB_IN_CAPITALS), 'a')
  assert.equal(jobs.get('Mixed-Id'), 'b')
  assert.equal(jobs.get('mixed-id'), 'c')
  assert.equal(jobs.get('other'), undefined)
  assert.equal(jobs.get(''), undefined)
})

test('the material cut-off warning: a line or a booking stored in capitals counts for its job, one row per job', () => {
  assert.deepEqual(materialCutOffWarningRows(cutOffInput(JOB, JOB_IN_CAPITALS)), [])
  const own = materialCutOffWarningRows(cutOffInput(JOB, JOB, 'draft'))
  assert.equal(own.length, 1)
  assert.deepEqual(materialCutOffWarningRows(cutOffInput(JOB_IN_CAPITALS, JOB_IN_CAPITALS, 'draft')), own)
  const both = cutOffInput(JOB, JOB, 'draft')
  both.bookings.push(...cutOffInput(JOB_IN_CAPITALS, null).bookings)
  assert.deepEqual(materialCutOffWarningRows(both), own)
})

test('1.188.0: the material cut-off warning counts a line an old iPhone filed under the id it worked out for the job', () => {
  const input = cutOffInput(JOB, JOB, 'draft')
  const hand = 'job_42'
  const named = (projectId: string) => ({
    ...input,
    projects: input.projects.map((row) => ({ ...row, id: hand })),
    bookings: input.bookings.map((row) => ({ ...row, projectId: hand })),
    materials: input.materials.map((row) => ({ ...row, projectId })),
  })
  const own = materialCutOffWarningRows(named(hand))
  assert.equal(own[0].unorderedCount, 1)
  assert.deepEqual(materialCutOffWarningRows(named(variationParentIdForms(hand)[1])), own)
})

test('the job’s name on clashes, leave cover, a manager’s booking, Home and a timesheet, stored in capitals', () => {
  const people = { users: [sam, pat], operatives: [{ id: 'U1', email: sam.email, firstName: 'Sam', lastName: 'Lee' }], jobs: [job], day: STATE, timeZone: TZ }
  const cards = (id: string) => operativeClashCards({ ...people, bookings: [labour('B1', id), labour('B2', id)] } as never)
  assert.equal(cards(JOB).length, 1)
  assert.deepEqual(cards(JOB_IN_CAPITALS), cards(JOB))
  const rows = (id: string) => managerClashRows({ ...people, bookings: [], managerBookings: [place('M1', id), place('M2', id)] } as never)
  assert.deepEqual(rows(JOB_IN_CAPITALS), rows(JOB))
  assert.equal(rows(JOB_IN_CAPITALS)[0].places[0].label, LABEL)

  const leave = (id: string) =>
    leaveCoverageRowsForDays({
      users: [sam], operatives: [], projects: [job], bookings: [labour('B1', id)], managerSiteBookings: [], includeWeekends: false,
      leave: [{ id: 'H1', userId: 'U1', operativeId: null, startDayKey: DAY, endDayKey: DAY, timeSlot: 'FULL DAY', approved: true }],
      startDayKey: DAY, endDayKey: DAY, timeZone: TZ, payrollPolicyState: STATE,
    } as never)
  assert.match(JSON.stringify(leave(JOB)), new RegExp(LABEL))
  assert.deepEqual(leave(JOB_IN_CAPITALS), leave(JOB))

  for (const jobs of [[job], { [JOB]: LABEL }]) assert.equal(managerSiteBookingDisplayTitle({ locationType: 'project', locationId: JOB_IN_CAPITALS }, jobs), LABEL)
  assert.equal(managerSiteBookingDisplayTitle({ locationType: 'project', locationId: 'gone' }, [job]), 'Project')

  const task = { projectId: JOB_IN_CAPITALS } as ProjectTask
  assert.equal(getTaskProjectHref(task, [job as unknown as Project], []), `/dashboard/projects/${JOB}/tasks`)
  assert.equal(getTaskProjectHref(task, [], [job as unknown as Project]), `/dashboard/small-works/${JOB}/tasks`)
  assert.equal(resolveProjectName(task, [job as unknown as Project], []), 'Mill Lane')
  assert.equal(getTaskProjectHref({ projectId: 'gone' } as ProjectTask, [job as unknown as Project], []), null)

  const lines = (id: string) =>
    timesheetPayrollLines({
      person: sam, bookings: [labour('B1', id)], managerSiteBookings: [], operatives: [], jobs: [job], payRateHistory: [], policyState: STATE, timeZone: TZ,
      period: { startDayKey: DAY, endDayKey: DAY },
    } as never)
  assert.equal(lines(JOB_IN_CAPITALS).lines[0].projectName, 'Mill Lane')
  assert.deepEqual(lines(JOB_IN_CAPITALS), lines(JOB), 'the same line, hours and pay')
})

test('the Weekly report: bookings stored under the job in capitals are on that job, every figure the same', () => {
  const day = (date: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date)
  const figures = (spelt: (id: string) => string) => {
    const respell = (rows: ReadonlyArray<object>, field: string) => rows.map((row) => ({ ...row, [field]: (row as Record<string, unknown>)[field] ? spelt(String((row as Record<string, unknown>)[field])) : (row as Record<string, unknown>)[field] }))
    return weeklyReportFigures(JSON.parse(JSON.stringify({
      organizationName: 'Co', startDayKey: day(report.PERIOD.start), endDayKey: day(report.PERIOD.end), organization: report.orgDetails('GB'), viewer: report.admin,
      bookings: respell(report.bookings, 'projectId'), managerSiteBookings: respell(report.managerSiteBookings, 'locationId'), subcontractorBookings: respell(report.subcontractorBookings, 'projectId'),
      subcontractors: report.subcontractors, operatives: report.operatives, users: report.users, projects: report.allProjects, smallWorks: report.smallWorks, holidays: report.holidays,
      payRateHistory: [...Object.values(report.history.byUserId).flat(), ...Object.values(report.history.byOperativeId).flat()], userIdAliases: report.userIdAliases,
    })))
  }
  const own = figures((id) => id)
  const known = new Set([...report.allProjects, ...report.smallWorks].map((project) => project.id))
  const capitals = figures((id) => (known.has(id) ? id.toUpperCase() : id))
  assert.notDeepEqual([...known].map((id) => id.toUpperCase()), [...known])
  assert.deepEqual(weeklyReportSections(capitals), weeklyReportSections(own))
})

test('ordinary data: every lookup answers as the plain map did, the cut-off warning as before', () => {
  for (let run = 0; run < 3000; run += 1) {
    const ids = list(6, () => pick([hex(), hex().toUpperCase(), 'job-1', 'Job-2']))
    const rows = ids.map((id, index) => [id, index] as const)
    const plain = new Map(rows)
    const jobs = jobsByIdAnyCase(rows)
    for (const id of ids) assert.equal(jobs.get(id), plain.get(id))
    assert.equal(jobs.get(hex()), undefined)
  }
  // The warning as it was up to 1.178.0, on data whose records name the job as it is stored.
  let warned = 0
  for (let run = 0; run < 2000; run += 1) {
    const projects = list(5, (index) => ({ id: index % 2 ? hex().toUpperCase() : hex(), jobNumber: `J${index}`, siteName: 'S' }))
    const anyJob = () => (projects.length > 0 && next(8) > 0 ? pick(projects).id : 'deleted-job')
    const day = () => pick(['2026-12-24', '2026-12-25', '2026-12-25', '2026-12-26'])
    const bookings = list(6, () => ({ projectId: anyJob(), status: pick(['Confirmed', 'Confirmed', 'Cancelled']), dayKey: day() }))
    const materials = list(6, (index) => ({ id: `M${index}`, projectId: anyJob(), status: pick(['draft', 'ordered', 'sentForQuote']), dayKey: day() }))
    const sendRecords = list(2, () => ({ requestType: pick(['Order', 'Quote']), materialIds: [`M${next(6)}`] }))
    const sent = new Set(sendRecords.filter((row) => row.requestType === 'Order').flatMap((row) => row.materialIds))
    const booked = [...new Set(bookings.filter((row) => row.status !== 'Cancelled' && row.dayKey === DAY).map((row) => row.projectId))]
    const expected = booked
      .filter((id) => projects.some((project) => project.id === id))
      .map((id) => {
        const lines = materials.filter((line) => line.projectId === id && line.dayKey === DAY)
        return { projectId: id, lines: lines.length, unordered: lines.filter((line) => line.status !== 'ordered' && !sent.has(line.id)).length }
      })
      .filter((row) => row.lines === 0 || row.unordered > 0)
    const rows = materialCutOffWarningRows({ ...CUT_OFF, projects, bookings, materials, sendRecords })
    const sort = (all: Array<{ projectId: string; unordered: number }>) => all.map((row) => `${row.projectId} ${row.unordered}`).sort()
    assert.deepEqual(sort(rows.map((row) => ({ projectId: row.projectId, unordered: row.unorderedCount }))), sort(expected))
    warned += rows.length
  }
  assert.ok(warned > 500, 'the data has warnings')
})

test('P782: a material line stored without a day has the day it was added, in the company’s time zone', () => {
  const day = (name: keyof typeof LINES, timeZone: string) => parseMaterialLineDocument('M1', LINES[name], { timeZone })!.dayKey
  assert.equal(day('no day stored: the day it was added', TZ), '2026-07-01')
  assert.equal(day('no day stored: the day it was added', 'America/New_York'), '2026-06-30')
  assert.equal(day('no day and no addedAt: the day it was created', TZ), '2026-07-04')
  assert.equal(day('the stored date comes first', TZ), '2026-07-09')
  assert.equal(day('the stored dayKey comes first', TZ), '2026-07-10')
  assert.equal(day('nothing to read a day from', TZ), null)
  // A line with a day of its own reads as before.
  for (let run = 0; run < 2000; run += 1) {
    const at = Date.UTC(2026, next(12), 1 + next(28), next(24))
    const key = `2026-0${1 + next(9)}-1${next(10)}`
    const timeZone = pick([TZ, 'America/New_York', 'Pacific/Auckland'])
    const date = pick([key, at, new Date(at).toISOString()])
    const row = { ...LINES['no day stored: the day it was added'], date, ...(next(2) ? { dayKey: key } : {}) }
    assert.equal(parseMaterialLineDocument('M1', row, { timeZone })!.dayKey, 'dayKey' in row ? key : documentDayKey(date, timeZone))
  }
})

/** The website's list up to 1.178.0 (`TimesheetsHub.tsx`): each pay run's row, the later one wins. */
function websiteBefore<T extends (typeof SHEETS)[number]>(rows: T[], ownId: string): Map<string, string> {
  const own = normalizeDocumentId(ownId)
  const isOwn = (row: T) => Number(normalizeDocumentId(row.userId) === own)
  const out = new Map<string, string>()
  for (const row of [...rows].sort((a, b) => b.weekStart - a.weekStart || isOwn(a) - isOwn(b))) out.set(`${row.startDayKey}|${row.endDayKey}`, row.id)
  return out
}
/** The iPhone's (`MyTimesheetsHubView`, `ownPeriods`): the own sheet of a pay run, else the last read of the other ids. */
function iPhone<T extends (typeof SHEETS)[number]>(rows: T[], ownId: string): Map<string, string> {
  const own = new Set<string>()
  const out = new Map<string, string>()
  for (const row of rows) {
    const key = `${row.startDayKey}|${row.endDayKey}`
    if (row.userId === ownId) {
      own.add(key)
      out.set(key, row.id)
    } else if (!own.has(key)) out.set(key, row.id)
  }
  return out
}
const listed = (rows: typeof SHEETS, ownId: string) => new Map(ownTimesheetPerPeriod(rows, ownId).map((row) => [`${row.startDayKey}|${row.endDayKey}`, row.id]))

test('P781: one sheet per pay run, the present login’s first, newest first, whatever the order they are read in', () => {
  for (const rows of [SHEETS, [...SHEETS].reverse()])
    assert.deepEqual(ownTimesheetPerPeriod(rows, 'new-login').map((row) => row.id), ['new-dec', 'new-nov', 'old-oct'])
  assert.deepEqual(ownTimesheetPerPeriod(null, 'new-login'), [])
  assert.deepEqual(newestFirstOwnIdLast(SHEETS, 'new-login').map((row) => row.id), ['old-dec', 'new-dec', 'old-nov', 'new-nov', 'old-oct'])
})

test('P781: the website lists what it listed before, and on ordinary data what the iPhone lists', () => {
  const RUNS = Array.from({ length: 8 }, (_, index) => ({ startDayKey: `2026-0${index + 1}-01`, endDayKey: `2026-0${index + 1}-28` }))
  let doubled = 0
  for (let run = 0; run < 5000; run += 1) {
    // Each login has at most one sheet for a pay run, stored at the same instant for every login.
    const rows = RUNS.flatMap((period) =>
      ['new-login', 'old-login', 'older-login'].filter(() => next(3) > 0).map((userId) => ({ ...period, id: `${userId} ${period.startDayKey}`, userId, weekStart: Date.parse(`${period.startDayKey}T00:00:00Z`) }))
    ).sort(() => next(3) - 1)
    assert.deepEqual(listed(rows, 'new-login'), websiteBefore(rows, 'new-login'))
    assert.deepEqual(new Map([...listed(rows, 'new-login')].sort()), new Map([...iPhone(rows, 'new-login')].sort()))
    doubled += rows.length - listed(rows, 'new-login').size
  }
  assert.ok(doubled > 1000, 'the data has pay runs with two sheets')
  // Odd data too: the website's answer stays the website's (the two apps can differ here, with the owner).
  for (let run = 0; run < 3000; run += 1) {
    const rows = list(6, (index) => ({ ...pick(RUNS.slice(0, 2)), id: `S${index}`, userId: pick(['new-login', 'NEW-LOGIN', 'old-login']), weekStart: next(3) * 3600000 }))
    assert.deepEqual(listed(rows, 'new-login'), websiteBefore(rows, 'new-login'))
  }
  // The one case that can differ: one pay run stored at two instants (midnight in the time zones of two devices).
  const twoInstants = [{ ...SHEETS[1], weekStart: SHEETS[1].weekStart + 3600000 }, SHEETS[0]]
  assert.deepEqual([...listed(twoInstants, 'new-login').values()], ['old-nov'])
  assert.deepEqual([...iPhone(twoInstants, 'new-login').values()], ['new-nov'])
})
