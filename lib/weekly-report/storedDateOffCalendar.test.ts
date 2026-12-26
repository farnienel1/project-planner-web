/**
 * 183: a stored date no calendar has never gives a pay figure. The lists still load; the Weekly report, the Payrun
 * Snapshot and a timesheet stop and say what could not be read (`recordDatesOffCalendar`, `reportReadsCheck`).
 */
import assert from 'node:assert/strict'
import { after, beforeEach, test } from 'node:test'
import type { User } from '../../types/index.ts'
import { DEFAULT_INVOICING } from '../canonical/index.ts'
import { setActiveOrganizationTimeZone } from '../orgTime/activeOrganizationZone.ts'
import { FakeTimestamp, loadWithFakeFirestore, resetFirestore, signInAs } from '../testing/firestoreFake.ts'
import type { StoredDocument } from './reportReads.ts'

const history = loadWithFakeFirestore<typeof import('../timesheets/dayRateHistoryStorage.ts')>('../timesheets/dayRateHistoryStorage.ts')
const { readReportLists } = loadWithFakeFirestore<typeof import('./reportLists.ts')>('../weekly-report/reportLists.ts')
const { loadWeeklyReportInputs } = loadWithFakeFirestore<typeof import('./loadTimesheetFeed.ts')>('../weekly-report/loadTimesheetFeed.ts')
const { loadPayrunSnapshotInputs, snapshotReaders } = loadWithFakeFirestore<typeof import('./loadPayrunSnapshot.ts')>('../weekly-report/loadPayrunSnapshot.ts')
const sheets = loadWithFakeFirestore<typeof import('../timesheets/timesheetStorage.ts')>('../timesheets/timesheetStorage.ts')
const { useBookingStore } = loadWithFakeFirestore<typeof import('../stores/bookingStore.ts')>('../stores/bookingStore.ts')
const { useAuthStore } = loadWithFakeFirestore<typeof import('../stores/authStore.ts')>('../stores/authStore.ts')
const { useManagerScheduleStore } = loadWithFakeFirestore<typeof import('../stores/managerScheduleStore.ts')>('../stores/managerScheduleStore.ts')
const { bookingCoverageAfterPublish, bookingCoverageIsArchive } = loadWithFakeFirestore<typeof import('../firebase/orgCollectionMerge.ts')>('../firebase/orgCollectionMerge.ts')
const { ownPayState } = loadWithFakeFirestore<typeof import('../pay/ownPayRecord.ts')>('../pay/ownPayRecord.ts')
const { bookingCoverageCoversDay, bookingsCoveredFromDayKey } = loadWithFakeFirestore<typeof import('../timesheets/timesheetBookingChanges.ts')>('../timesheets/timesheetBookingChanges.ts')
const { sheetPayStatus, TIMESHEET_INPUTS_READY, withBookingsGate } = loadWithFakeFirestore<typeof import('../timesheets/timesheetInputs.ts')>('../timesheets/timesheetInputs.ts')

/** A time in nanoseconds: no calendar has it. */
const NO_DAY = 1_796_601_600_000_000_000
const DAY = Date.UTC(2026, 11, 8, 12)
const ORG = 'org'
const RATES = `organizations/${ORG}/operativeDayRateHistory`
const person = (id: string, firstName: string, extra: object = {}) =>
  ({ id, firstName, surname: 'Smith', email: `${id}@site.test`, role: 'operative', operativeMode: true, isActive: true, passwordSet: true, employmentType: 'self_employed', payBasis: 'day', dayRate: 200, ...extra }) as unknown as User
const users = [person('jo', 'Jo'), person('al', 'Al')]
/** As the roster reads a change of employment type whose day no calendar has. */
const changed = person('jo', 'Jo', { employmentType: 'paye', employmentTypeTransitionFrom: 'self_employed' })
const archive = { organizationId: ORG, fullHistory: true, fromDayKey: null }

setActiveOrganizationTimeZone('Europe/London')
after(() => setActiveOrganizationTimeZone(null))
beforeEach(() => {
  resetFirestore({})
  signInAs('ada')
  useAuthStore.setState({ user: person('ada', 'Ada', { role: 'superAdmin', operativeMode: false, permissions: { adminAccess: true } }), organization: { id: ORG } } as never)
})

test('a rate change on no day: no history for a figure or a save, and the ones on a day still load', async () => {
  const rates = (read: { byUserId: Record<string, Array<{ dayRate: number }>> } | null) => Object.values(read?.byUserId ?? {}).flat().map((row) => row.dayRate)
  const good = { userId: 'jo', dayRate: 150, payBasis: 'day', effectiveAt: DAY }
  resetFirestore({ [`${RATES}/r1`]: good })
  assert.deepEqual(rates(await history.loadOperativeDayRateHistoryOrNull(ORG)), [150])
  resetFirestore({ [`${RATES}/r1`]: good, [`${RATES}/r2`]: { ...good, dayRate: 200, effectiveAt: NO_DAY } })
  assert.equal(await history.loadOperativeDayRateHistoryOrNull(ORG), null)
  await assert.rejects(history.readOperativeDayRateHistory(ORG), { message: 'A stored date could not be read.' })
  // The list on the person's page is a list: it shows the rates that have a day.
  assert.deepEqual(rates(await history.loadOperativeDayRateHistory(ORG)), [150])
})

test('leave, a booking or a sub contractor booking on no day: the report\'s list counts as not read', async () => {
  useBookingStore.setState({ coverage: archive })
  useManagerScheduleStore.setState({ coverage: archive })
  const failed = async (key: string, data: Record<string, unknown>, report?: 'snapshot') => {
    const again: string[] = []
    const lists = await readReportLists(ORG, {
      started: async () => undefined, loaded: () => true, readAgain: async (asked) => Boolean(again.push(asked)),
      documents: (asked) => (asked === key ? [{ id: 'x', data: { date: DAY, startDate: DAY, endDate: DAY } }, { id: 'y', data }] : []),
    }, report)
    return [...Object.entries(lists).flatMap(([name, value]) => (value === true ? [name] : [])), ...again]
  }
  const LEAVE = 'holidayStore:holidayBookings'
  assert.deepEqual(await failed(LEAVE, { startDate: NO_DAY, endDate: DAY }), ['leaveFailed', LEAVE])
  assert.deepEqual(await failed(LEAVE, { startDate: DAY, endDate: NO_DAY }), ['leaveFailed', LEAVE])
  for (const key of ['bookings', 'managerSiteBookings', 'weeklyReport:subcontractorBookings']) assert.deepEqual(await failed(key, { date: NO_DAY }), ['bookingsFailed', key])
  assert.deepEqual(await failed('bookings', { date: NO_DAY }, 'snapshot'), ['bookingsFailed', 'bookings'])
  // A date the figures do not use, and one that was never a date, stop nothing.
  assert.deepEqual(await failed('bookings', { date: DAY, createdAt: NO_DAY }), [])
  assert.deepEqual(await failed(LEAVE, { startDate: DAY, endDate: 'soon' }), [])
})

test('the Weekly report and the Payrun Snapshot name who and what could not be read', async () => {
  const lists = {
    bookingsFailed: false, leaveFailed: false, operativesFailed: false, subcontractorsFailed: false,
    bookings: [], managerSiteBookings: [], projects: [], smallWorks: [], holidays: [], operatives: [], subcontractors: [], bookingsCoverFromDayKey: '',
  }
  const sheet = (over: object): StoredDocument => ({ id: 'timesheet_jo_1', data: { userId: 'jo', weekStart: new Date(DAY).toISOString(), weekEnd: new Date(DAY).toISOString(), ...over } })
  const weekly = async (roster: User[], stored: StoredDocument[]) => (await loadWeeklyReportInputs(
    { rangeStart: new Date(DAY), rangeEnd: new Date(DAY), timeZone: 'Europe/London', invoicing: DEFAULT_INVOICING } as never,
    {
      lists: async () => lists, people: async () => ({ users: roster, unread: [] }), bankHolidays: async () => true, timesheets: async (id) => (id === 'jo' ? stored : []),
      payRateHistory: async () => history.emptyDayRateHistory(), clashApprovals: async () => ({ resolvedKeys: [], approvedKeys: [], acceptedClashes: [] }),
    }
  )).message
  const snapshot = async (roster: User[], stored: StoredDocument[]) => (await loadPayrunSnapshotInputs(
    { organizationId: ORG, users: roster, timeZone: 'Europe/London' },
    { lists: async () => lists, timesheets: async (id) => (id === 'jo' ? stored : []), records: async () => ({ overtimeRequests: [], overtimeReviews: [], overtimeReports: [], payeClaimReports: [], priceWork: [], expenses: [] }) }
  )).message
  for (const [name, run] of [['Weekly report', weekly], ['Payrun Snapshot', snapshot]] as const) {
    assert.equal(await run(users, [sheet({})]), null, name)
    assert.equal(await run([changed, users[1]], []), 'Could not load pay details for Jo Smith, so this report cannot be built yet. Try again.', name)
    for (const over of [{ weekStart: NO_DAY }, { expenseEntries: [{ id: 'e', title: 'Van', amount: 5, date: NO_DAY }] }, { priceWorkEntries: [{ id: 'p', title: 'Wall', amount: 5, startDate: DAY, endDate: NO_DAY }] }]) {
      assert.equal(await run(users, [sheet(over)]), 'Could not load timesheets for Jo Smith, so this report cannot be built yet. Try again.', name)
    }
    // A signature is not a day of the sheet: it is signed, and the figures are made.
    assert.equal(await run(users, [sheet({ operativeSignedAt: NO_DAY, managerSignedAt: NO_DAY, exportedAt: NO_DAY })]), null, name)
  }
})

test('the Payrun Snapshot\'s own records: an expense or a claimed job on no day is not read past', async () => {
  const records = async (docs: Record<string, Record<string, unknown>>) => {
    resetFirestore(docs)
    return snapshotReaders(ORG, 'Europe/London').records()
  }
  const EXPENSE = `organizations/${ORG}/expenseItems/e1`
  const JOB = `organizations/${ORG}/priceWorkItems/p1`
  const expense = { userId: 'jo', title: 'Van', amount: 5, date: DAY }
  assert.equal((await records({ [EXPENSE]: expense })).expenses.length, 1)
  await assert.rejects(records({ [EXPENSE]: { ...expense, date: NO_DAY } }), { message: 'A stored date could not be read.' })
  await assert.rejects(records({ [EXPENSE]: expense, [JOB]: { userId: 'jo', title: 'Wall', amount: 5, startDate: DAY, endDate: NO_DAY } }), { message: 'A stored date could not be read.' })
})

test('a timesheet is not signed or exported while a booking, the person\'s type or the sheet has a day no calendar has', async () => {
  const unread = bookingCoverageAfterPublish(archive, { authoritative: true }, true)
  assert.deepEqual([bookingCoverageIsArchive(unread, ORG), bookingCoverageCoversDay(unread, ORG, '2026-12-08'), bookingsCoveredFromDayKey([unread], ORG)], [false, false, null])
  assert.deepEqual([bookingCoverageIsArchive(bookingCoverageAfterPublish(archive, { authoritative: true }), ORG), bookingCoverageAfterPublish(archive, {}, true)], [true, null])
  const gate = withBookingsGate(TIMESHEET_INPUTS_READY, { bookingsLoaded: false, bookingsFailed: true })
  assert.deepEqual([gate.ready, gate.failed], [false, true])

  const ownPay = (user: User) => ownPayState({ user, rawDocument: null, switchesLoaded: true, privatePay: false, read: null }).status
  assert.deepEqual([ownPay(changed), ownPay(users[0]!)], ['failed', 'ready'])

  const id = 'timesheet_jo_1796601600'
  const stored = { userId: 'jo', weekStart: FakeTimestamp.fromDate(new Date(DAY)), weekEnd: FakeTimestamp.fromDate(new Date(DAY)) }
  const put = (over: object) => resetFirestore({ [`organizations/${ORG}/settings/${id}`]: { ...stored, ...over } })
  const at = () => sheets.loadTimesheetDraftAt(ORG, id, 'Europe/London', ['jo'])
  put({ operativeSignedAt: NO_DAY, exportedAt: NO_DAY })
  const signed = await at()
  assert.deepEqual([signed?.operativeSignedAt?.getUTCFullYear(), signed?.exportedAt?.getUTCFullYear()], [9999, 9999], 'signed and exported stay so')
  put({ expenseEntries: [{ id: 'e', title: 'Van', amount: 5, date: NO_DAY }] })
  await assert.rejects(at(), { message: 'A stored date could not be read.' })
  // Signed under a login from before: never an empty sheet to sign in its place.
  const old = `organizations/${ORG}/settings/timesheet_jo-old_${Math.floor(DAY / 86_400_000) * 86_400}`
  const own = () => sheets.loadOwnTimesheetDraft(ORG, 'jo', new Date('2026-12-08T00:00:00Z'), 'Europe/London', new Date('2026-12-08T00:00:00Z'), ['jo', 'jo-old'])
  const signedOld = { ...stored, userId: 'jo-old', weekStart: FakeTimestamp.fromDate(new Date('2026-12-08T00:00:00Z')), operativeSignedAt: FakeTimestamp.fromDate(new Date(DAY)) }
  resetFirestore({ [old]: signedOld })
  assert.ok((await own()).operativeSignedAt)
  resetFirestore({ [old]: { ...signedOld, expenseEntries: [{ id: 'e', title: 'Van', amount: 5, date: NO_DAY }] } })
  await assert.rejects(own(), { message: 'A stored date could not be read.' })
  // In a list the sheet is shown, without figures.
  const listed = sheets.draftFromFirestoreMap({ ...stored, expenseEntries: [{ id: 'e', title: 'Van', amount: 5, date: NO_DAY }] }, { sheetDocId: id })
  assert.deepEqual([sheetPayStatus(listed, 'ready'), sheetPayStatus(signed, 'ready')], ['failed', 'ready'])
})
