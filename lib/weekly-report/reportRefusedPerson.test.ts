/**
 * 24 Dec: the server refuses some people's details every time (an admin working in a second company of theirs). The report
 * is made and names them, on the page and in every export. Each sentence is held against the report it is printed in.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Booking, HolidayBooking, Operative, Project, User } from '@/types'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import { weeklyReportUnreadNotice, type WeeklyReportUnreadInput } from '../canonical'
import { emptyDayRateHistory } from '../timesheets/dayRateHistoryStorage'
import { buildWeeklyReportData } from './weeklyReportData'
import { buildWeeklyReportHtml, weeklyReportWorkbook } from './weeklyReportGenerator'
import { buildWeeklyReportPdf } from './weeklyReportPdf'
import { weeklyReportSections } from './weeklyReportSections'

const instant = new Date('2026-12-01T00:00:00Z')
const at = (day: string) => new Date(`${day}T00:00:00Z`)
const own = { organizationId: 'org-a', timeSlot: 'FULL DAY', createdAt: instant, updatedAt: instant }
const labour = (operativeId: string, day = '2026-12-15') => ({ ...own, id: `b-${operativeId}-${day}`, operativeId, projectId: 'p1', date: at(day), status: 'Confirmed', bookedBy: 'Al' }) as unknown as Booking
const office = (userId: string) => ({ ...own, id: `m-${userId}`, userId, date: at('2026-12-16'), locationType: 'office' }) as unknown as ManagerSiteBooking
const onJob = (userId: string) => ({ ...own, id: `j-${userId}`, userId, date: at('2026-12-17'), locationType: 'project', locationId: 'p1' }) as unknown as ManagerSiteBooking
const leave = { ...own, id: 'h', userId: 'sam-1', startDate: at('2026-12-17'), endDate: at('2026-12-18'), startDayKey: '2026-12-17', endDayKey: '2026-12-18', status: 'approved' } as unknown as HolidayBooking
const row = (extra: Partial<Operative>) => ({ ...own, id: 'row-1', firstName: 'Sam', lastName: 'Smith', email: '', isActive: true, ...extra }) as unknown as Operative
const al = { ...own, id: 'al', firstName: 'Al', surname: 'Day', email: 'al@site.test', role: 'operative', operativeMode: true, isActive: true, passwordSet: true, employmentType: 'self_employed', payBasis: 'day', dayRate: 180 } as unknown as User

type Records = { bookings?: Booking[]; managerSiteBookings?: ManagerSiteBooking[]; holidays?: HolidayBooking[]; operatives?: Operative[]; history?: ReturnType<typeof emptyDayRateHistory> }
function reportFor(records: Records, unreadNotice: string | null) {
  const { bookings = [], managerSiteBookings = [], holidays = [], operatives = [], history } = records
  return buildWeeklyReportData({
    showAllPay: true, organizationName: 'Acme', period: { start: at('2026-12-14'), end: at('2026-12-20'), label: 'week' },
    bookings: [...bookings, labour('al')], managerSiteBookings, holidays, operatives, history, users: [al],
    projects: [{ id: 'p1', jobNumber: 'J-1', siteName: 'Site', isLive: true, createdAt: instant, updatedAt: instant } as unknown as Project],
    smallWorks: [], subcontractorBookings: [], subcontractors: [], orgDetails: null, unreadNotice,
  })
}
const noticeFor = ({ bookings = [], managerSiteBookings = [], holidays = [], operatives = [] }: Records, names = ['Sam Smith']) =>
  weeklyReportUnreadNotice({
    unread: names.map((_name, index) => ({ id: `sam-${index + 1}`, refused: true, timesheets: null, timesheetsRefused: true })),
    memberNames: Object.fromEntries(names.map((displayName, index) => [`sam-${index + 1}`, { userId: `sam-${index + 1}`, firstName: '', surname: '', displayName }])),
    users: [al], operatives, bookings, managerSiteBookings, leave: holidays,
    range: { startDayKey: '2026-12-14', endDayKey: '2026-12-20' }, timeZone: 'Europe/London',
  } as unknown as WeeklyReportUnreadInput)

const NOT_IN = "Sam Smith's details could not be read, so their pay is not in this report."
const UNKNOWN = `${NOT_IN} Their hours are listed as "Unknown".`
const CAREFUL = "Sam Smith's details could not be read, so their pay in this report may be missing or wrong."

test('each sentence says what the report really has of them', () => {
  const paid = { ...emptyDayRateHistory(), byOperativeId: { 'row-1': [{ id: 'h1', userId: '', operativeId: 'row-1', payBasis: 'day', dayRate: 210, effectiveAt: instant, createdAt: instant }] } } as unknown as ReturnType<typeof emptyDayRateHistory>
  const linked = row({ linkedUserId: 'sam-1' })
  // [what is stored, the line, the hours under "Unknown", their Pay Summary total or null for no rows]
  const cases: Array<[string, Records, string, number, number | null]> = [
    ['a labour booking', { bookings: [labour('sam-1')] }, UNKNOWN, 1, null],
    ['a labour booking, and an operatives row it does not name', { bookings: [labour('sam-1')], operatives: [row({ linkedUserId: 'sam-1', dayRate: 200 })] }, UNKNOWN, 1, null],
    ['an office day and a day on a job', { managerSiteBookings: [office('sam-1'), onJob('sam-1')] }, UNKNOWN, 2, null],
    ['leave only', { holidays: [leave] }, NOT_IN, 0, null],
    ['nothing here: a timesheet the server refuses too', {}, NOT_IN, 0, null],
    ['a booking under their row, with a rate', { bookings: [labour('row-1')], operatives: [row({ linkedUserId: 'sam-1', dayRate: 200 })] }, CAREFUL, 0, 200],
    ['a booking under their row, a rate in the history', { bookings: [labour('row-1')], operatives: [linked], history: paid }, CAREFUL, 0, 210],
    ['a booking under their row, no rate', { bookings: [labour('row-1')], operatives: [linked] }, CAREFUL, 0, 0],
    ['one booking under each', { bookings: [labour('row-1'), labour('sam-1', '2026-12-16')], operatives: [row({ linkedUserId: 'sam-1', dayRate: 200 })] }, CAREFUL, 1, 200],
    ['a row nobody linked, with their name', { bookings: [labour('row-1')], operatives: [row({ dayRate: 200 })] }, CAREFUL, 0, 200],
  ]
  for (const [name, records, line, unknown, total] of cases) {
    const notice = noticeFor(records)
    assert.equal(notice, line, name)
    const report = reportFor(records, notice)
    const unknownRows = [...report.projectGroups.flatMap((group) => group.rows), ...report.managerScheduleRows].filter((entry) => entry.person === 'Unknown')
    assert.equal(unknownRows.length, unknown, `${name}: hours`)
    assert.equal(report.paySummary.find((entry) => entry.person !== 'Al Day')?.personTotal ?? null, total, `${name}: pay`)
  }
})

test('the line is under the Warnings Summary on the page, the print, the Excel and the PDF, and changes nothing else', async () => {
  const records = { bookings: [labour('sam-1')] }
  const [without, report] = [reportFor(records, null), reportFor(records, UNKNOWN)]
  const sections = weeklyReportSections(report)
  assert.deepEqual([sections[0].title, sections[0].note], ['Warnings Summary', UNKNOWN])
  assert.deepEqual([{ ...sections[0], note: undefined }, ...sections.slice(1)], [{ ...weeklyReportSections(without)[0], note: undefined }, ...weeklyReportSections(without).slice(1)])
  assert.equal('unreadNotice' in without, false)
  assert.equal('note' in weeklyReportSections(without)[0], false)
  assert.equal(buildWeeklyReportHtml(report).split('Their hours are listed as &quot;Unknown&quot;.').length, 2)
  for (const sheet of [0, 1]) assert.equal(weeklyReportWorkbook(report)[sheet].rows.filter((entry) => entry.cells[0] === UNKNOWN).length, 1)
  assert.equal(weeklyReportWorkbook(report)[0].rows.length, weeklyReportWorkbook(without)[0].rows.length + 1)
  assert.ok((await pdfWords(report)).includes(UNKNOWN))
  // Many names go on to more lines of the PDF, every one of them printed.
  const names = Array.from({ length: 12 }, (_, index) => `Person Number ${index + 1}`)
  const many = noticeFor(records, names)!
  const printed = await pdfWords(reportFor(records, many))
  assert.ok(many.length > 250 && printed.includes(many), printed)
})

/** The PDF's drawn text, a space between one piece and the next. */
async function pdfWords(data: Parameters<typeof buildWeeklyReportPdf>[0]): Promise<string> {
  const { PDFDocument, PDFRawStream } = await import('pdf-lib')
  const { inflateSync } = await import('node:zlib')
  const doc = await PDFDocument.load(await buildWeeklyReportPdf(data))
  const streams = doc.context.enumerateIndirectObjects().flatMap(([, object]) => (object instanceof PDFRawStream ? [Buffer.from(object.contents)] : []))
  const text = streams.map((bytes) => { try { return inflateSync(bytes).toString('latin1') } catch { return '' } }).join('\n')
  return [...text.matchAll(/<([0-9A-Fa-f]+)> Tj/g)].map((match) => Buffer.from(match[1], 'hex').toString('latin1')).join(' ')
}
