/**
 * Owner 23 Dec: the Weekly report and the Payrun Snapshot stop, name the people whose timesheets could not be loaded and
 * offer Retry (`reportReadsCheck`), instead of quietly showing figures from part of the reads.
 */
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import type { User } from '@/types'
import { DEFAULT_INVOICING } from '../canonical'
import { emptyDayRateHistory } from '../timesheets/dayRateHistoryStorage'
import { bookingsCoveredFromDayKey } from '../timesheets/timesheetBookingChanges'
import { setActiveOrganizationTimeZone } from '../orgTime/activeOrganizationZone'
import { loadWeeklyReportInputs, type WeeklyReportReaders } from './loadTimesheetFeed'
import { loadPayrunSnapshotInputs, type PayrunSnapshotReaders } from './loadPayrunSnapshot'
import { readTimesheetsOf, type StoredDocument } from './reportReads'

setActiveOrganizationTimeZone('Europe/London')
after(() => setActiveOrganizationTimeZone(null))

const person = (id: string, firstName: string, surname: string, extra: Partial<User> = {}) =>
  ({ id, firstName, surname, email: `${id}@site.test`, role: 'operative', operativeMode: true, isActive: true, passwordSet: true, employmentType: 'self_employed', payBasis: 'day', dayRate: 200, ...extra }) as unknown as User
const users = [person('jo', 'Jo', 'Smith'), person('al', 'Al', 'Day'), person('kit', 'Kit', 'Paye', { employmentType: 'paye' } as Partial<User>)]
const refused = () => Promise.reject(new Error('Missing or insufficient permissions.'))
const run = {
  weekStart: '2026-11-16T00:00:00.000Z', weekEnd: '2026-11-22T00:00:00.000Z',
  operativeSignedAt: '2026-11-22T18:00:00.000Z', operativeSignedByName: 'Jo', operativeSignatureImageBase64: 'c2ln',
  managerSignedAt: '2026-11-23T09:00:00.000Z', managerSignedByName: 'Pat', managerSignedByUserId: 'mgr', managerSignatureImageBase64: 'bWdy',
  expenseEntries: [{ id: 'e1', title: 'Parking', amount: 12.5, date: '2026-11-17T00:00:00.000Z' }],
}
const joSheet: StoredDocument = { id: 'timesheet_jo_1', data: { userId: 'jo', ...run } }

const reportInput = {
  users, operatives: [], bookings: [], managerSiteBookings: [], projects: [], smallWorks: [],
  rangeStart: new Date('2026-11-16T00:00:00Z'), rangeEnd: new Date('2026-11-22T00:00:00Z'), timeZone: 'Europe/London',
  invoicing: { ...DEFAULT_INVOICING, paymentRunMode: 'recurring_timeframe' as const, recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday' },
  bookingsCoverFromDayKey: '',
} as unknown as Parameters<typeof loadWeeklyReportInputs>[0]
const noDecisions = { resolvedKeys: [], approvedKeys: [], acceptedClashes: [] }
const working: WeeklyReportReaders = {
  timesheets: async (userId) => (userId === 'jo' ? [joSheet] : []),
  payRateHistory: async () => emptyDayRateHistory(),
  clashApprovals: async () => noDecisions,
}

test('Weekly report: everything read gives the figures, and a person with no timesheet is not a failure', async () => {
  const result = await loadWeeklyReportInputs(reportInput, working)
  assert.equal(result.message, null)
  assert.ok(result.message === null)
  assert.deepEqual(result.weeks.map((week) => week.userId), ['jo'])
  assert.deepEqual(result.sheets.map((row) => [row.personId, Boolean(row.sheet)]), [['jo', true], ['al', false]])
})

test("Weekly report: one person's timesheets failing stops the report and names them; Retry then builds it", async () => {
  let attempt = 0
  const readers: WeeklyReportReaders = { ...working, timesheets: (userId) => (userId === 'al' && attempt === 0 ? refused() : working.timesheets(userId)) }
  const failed = await loadWeeklyReportInputs(reportInput, readers)
  assert.deepEqual(failed, { message: 'Could not load timesheets for Al Day, so this report cannot be built yet. Try again.' })
  attempt = 1
  const retried = await loadWeeklyReportInputs(reportInput, readers)
  assert.deepEqual(retried, await loadWeeklyReportInputs(reportInput, working))
  assert.equal(retried.message, null)
})

test('Weekly report: pay-rate history or approved clashes failing stops it too, and everything failing says it all', async () => {
  const message = async (readers: Partial<WeeklyReportReaders>) => (await loadWeeklyReportInputs(reportInput, { ...working, ...readers })).message
  assert.equal(await message({ payRateHistory: refused }), 'Could not load pay-rate history, so this report cannot be built yet. Try again.')
  assert.equal(await message({ clashApprovals: refused }), 'Could not load approved clashes, so this report cannot be built yet. Try again.')
  assert.equal(
    await message({ payRateHistory: refused, clashApprovals: refused, timesheets: refused }),
    'Could not load pay-rate history, approved clashes and timesheets for Jo Smith, Al Day, so this report cannot be built yet. Try again.'
  )
})

const emptyRecords = { overtimeRequests: [], overtimeReviews: [], overtimeReports: [], payeClaimReports: [], priceWork: [], expenses: [] }
const snapshotWorking: PayrunSnapshotReaders = { timesheets: working.timesheets, records: async () => emptyRecords }

test('Payrun Snapshot: a failed read stops it and names the people; Retry then loads it', async () => {
  const input = { organizationId: 'org', users, timeZone: 'Europe/London' }
  const load = (readers: Partial<PayrunSnapshotReaders>) => loadPayrunSnapshotInputs(input, { ...snapshotWorking, ...readers })
  const loaded = await load({})
  assert.ok(loaded.message === null)
  assert.equal(loaded.loaded.sheets.length, 1, 'people with no timesheet are not a failure')
  assert.deepEqual(await load({ timesheets: (userId) => (userId === 'jo' ? refused() : Promise.resolve([])) }), {
    message: 'Could not load timesheets for Jo Smith, so this report cannot be built yet. Try again.',
  })
  assert.deepEqual(await load({ records: refused }), {
    message: 'Could not load overtime, price work and expense records, so this report cannot be built yet. Try again.',
  })
  assert.deepEqual(await load({}), loaded)
})

test('a person is named when any one of their ids could not be read, and a sheet read under two ids counts once', async () => {
  const people = [{ name: 'Jo Smith', userIds: ['jo', 'old-jo'] }, { name: 'Al Day', userIds: ['al'] }]
  const answer = await readTimesheetsOf(people, async (userId) => (userId === 'old-jo' ? refused() : [joSheet]))
  assert.deepEqual(answer, { documents: [joSheet], failedNames: ['Jo Smith'] })
})

test('the bookings are held from the later of the two stores; not known until both have loaded for this organisation', () => {
  const all = { organizationId: 'org', fromDayKey: null, fullHistory: true }
  const from = (fromDayKey: string | null, organizationId = 'org') => ({ organizationId, fromDayKey, fullHistory: false })
  assert.equal(bookingsCoveredFromDayKey([all, all], 'org'), '')
  assert.equal(bookingsCoveredFromDayKey([all, from('2026-11-01')], 'org'), '2026-11-01')
  assert.equal(bookingsCoveredFromDayKey([from('2026-11-09'), from('2026-11-01')], 'org'), '2026-11-09')
  assert.equal(bookingsCoveredFromDayKey([all, null], 'org'), null)
  assert.equal(bookingsCoveredFromDayKey([all, from(null)], 'org'), null)
  assert.equal(bookingsCoveredFromDayKey([all, from('2026-11-01', 'other')], 'org'), null)
})
