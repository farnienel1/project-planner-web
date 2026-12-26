/**
 * Owner 23 Dec: the Weekly report and the Payrun Snapshot stop, name the people whose timesheets could not be loaded and
 * offer Retry (`reportReadsCheck`), instead of quietly showing figures from part of the reads.
 */
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import type { Booking, User } from '@/types'
import { bookingPlanParts, jobPlanParts, leavePlanParts, webJobAccessViewer } from '../access/readPlan'
import { DEFAULT_INVOICING } from '../canonical'
import { bookingDownloadConstraints, nextBookingDownload } from '../firebase/bookingDownloadBound'
import { canViewWeeklyReports } from '../permissions'
import { emptyDayRateHistory } from '../timesheets/dayRateHistoryStorage'
import { bookingsCoveredFromDayKey } from '../timesheets/timesheetBookingChanges'
import { setActiveOrganizationTimeZone } from '../orgTime/activeOrganizationZone'
import { loadWeeklyReportInputs, type WeeklyReportReaders } from './loadTimesheetFeed'
import { loadPayrunSnapshotInputs, type PayrunSnapshotReaders } from './loadPayrunSnapshot'
import { readReportLists, type ReportListReads, type WeeklyReportLists } from './reportLists'
import { readReportPeople, type ReportPeopleReads } from './reportPeople'
import { readTimesheetsOf, type StoredDocument } from './reportReads'
import { useBookingStore } from '../stores/bookingStore'
import { useManagerScheduleStore } from '../stores/managerScheduleStore'

setActiveOrganizationTimeZone('Europe/London')
after(() => setActiveOrganizationTimeZone(null))

const person = (id: string, firstName: string, surname: string, extra: Partial<User> = {}) =>
  ({ id, firstName, surname, email: `${id}@site.test`, role: 'operative', operativeMode: true, isActive: true, passwordSet: true, employmentType: 'self_employed', payBasis: 'day', dayRate: 200, ...extra }) as unknown as User
const users = [person('jo', 'Jo', 'Smith'), person('al', 'Al', 'Day'), person('kit', 'Kit', 'Paye', { employmentType: 'paye' } as Partial<User>)]
/** No connection: asking again can help. */
const refused = () => Promise.reject(new Error('Failed to get documents from server.'))
/** The security rules refuse it: asking again cannot. */
const denied = () => Promise.reject(Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' }))
const run = {
  weekStart: '2026-11-16T00:00:00.000Z', weekEnd: '2026-11-22T00:00:00.000Z',
  operativeSignedAt: '2026-11-22T18:00:00.000Z', operativeSignedByName: 'Jo', operativeSignatureImageBase64: 'c2ln',
  managerSignedAt: '2026-11-23T09:00:00.000Z', managerSignedByName: 'Pat', managerSignedByUserId: 'mgr', managerSignatureImageBase64: 'bWdy',
  expenseEntries: [{ id: 'e1', title: 'Parking', amount: 12.5, date: '2026-11-17T00:00:00.000Z' }],
}
const joSheet: StoredDocument = { id: 'timesheet_jo_1', data: { userId: 'jo', ...run } }

const reportInput = {
  rangeStart: new Date('2026-11-16T00:00:00Z'), rangeEnd: new Date('2026-11-22T00:00:00Z'), timeZone: 'Europe/London',
  invoicing: { ...DEFAULT_INVOICING, paymentRunMode: 'recurring_timeframe' as const, recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday' },
} as unknown as Parameters<typeof loadWeeklyReportInputs>[0]
const lists: WeeklyReportLists = {
  bookingsFailed: false, leaveFailed: false, operativesFailed: false, subcontractorsFailed: false,
  bookings: [], managerSiteBookings: [], projects: [], smallWorks: [], holidays: [], operatives: [], subcontractors: [], bookingsCoverFromDayKey: '',
}
const noDecisions = { resolvedKeys: [], approvedKeys: [], acceptedClashes: [] }
const working: WeeklyReportReaders = {
  lists: async () => lists,
  people: async () => ({ users, unread: [] }),
  bankHolidays: async () => true,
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

test('Weekly report: bookings, jobs, leave or bank holidays that did not load stop it and are named (24 Dec)', async () => {
  const message = async (readers: Partial<WeeklyReportReaders>) => (await loadWeeklyReportInputs(reportInput, { ...working, ...readers })).message
  assert.equal(await message({ lists: async () => ({ ...lists, bookingsFailed: true }) }), 'Could not load bookings and jobs, so this report cannot be built yet. Try again.')
  assert.equal(await message({ lists: async () => ({ ...lists, leaveFailed: true }) }), 'Could not load annual leave, so this report cannot be built yet. Try again.')
  assert.equal(await message({ lists: async () => ({ ...lists, operativesFailed: true }) }), 'Could not load the operatives list, so this report cannot be built yet. Try again.')
  assert.equal(await message({ lists: async () => ({ ...lists, subcontractorsFailed: true }) }), 'Could not load sub contractor names, so this report cannot be built yet. Try again.')
  assert.equal(await message({ bankHolidays: async () => false }), 'Could not load bank holidays, so this report cannot be built yet. Try again.')
  assert.equal(
    await message({ lists: async () => ({ ...lists, bookingsFailed: true, leaveFailed: true }), bankHolidays: async () => false, timesheets: refused }),
    'Could not load bookings and jobs, annual leave, bank holidays and timesheets for Jo Smith, Al Day, so this report cannot be built yet. Try again.'
  )
})

test('Weekly report: a list that did not load is read again once; when all are loaded nothing is read', async () => {
  const keys = [
    'bookings', 'managerSiteBookings', 'weeklyReport:subcontractorBookings', 'projectStore:projects', 'projectStore:smallWorks',
    'operativeStore:operatives', 'subcontractorStore:subcontractors', 'holidayStore:holidayBookings',
  ]
  const FAILED: Record<string, string> = { holidayStore: 'leaveFailed', operativeStore: 'operativesFailed', subcontractorStore: 'subcontractorsFailed' }
  const archive = { organizationId: 'org', fullHistory: true, fromDayKey: null }
  const asked: string[] = []
  const read = async (notLoaded: string[], refuses: string[] = [], report?: 'snapshot') => {
    asked.length = 0
    const reads: ReportListReads = {
      started: async () => undefined,
      loaded: (key, organizationId) => organizationId === 'org' && !notLoaded.includes(key),
      readAgain: async (key) => {
        asked.push(key)
        return !refuses.includes(key)
      },
    }
    return Object.entries(await readReportLists('org', reads, report)).flatMap(([name, value]) => (value === true ? [name] : []))
  }
  const before = [useBookingStore.getState().coverage, useManagerScheduleStore.getState().coverage] as const
  try {
    useBookingStore.setState({ coverage: archive })
    useManagerScheduleStore.setState({ coverage: archive })
    assert.deepEqual([await read([]), [...asked]], [[], []], 'loaded, and every one of them empty: nothing is missing')
    assert.deepEqual([await read(keys), [...asked]], [[], keys])
    for (const key of keys) {
      assert.deepEqual([await read([key], [key]), [...asked]], [[FAILED[key.split(':')[0]] ?? 'bookingsFailed'], [key]], key)
    }
    // The Payrun Snapshot shows no leave and no sub contractors.
    const shown = keys.filter((key) => !/holiday|ubcontractor/.test(key))
    assert.deepEqual([await read(keys, keys, 'snapshot'), [...asked]], [['bookingsFailed', 'operativesFailed'], shown])
    // Bookings held only from a later day on are not the whole list.
    useBookingStore.setState({ coverage: { organizationId: 'org', fullHistory: false, fromDayKey: '2026-12-01' } })
    assert.deepEqual([await read([]), [...asked]], [['bookingsFailed'], ['bookings']])
  } finally {
    useBookingStore.setState({ coverage: before[0] })
    useManagerScheduleStore.setState({ coverage: before[1] })
  }
})

test('Weekly report: somebody of the company who could not be read is named when the period has something of theirs (24 Dec)', async () => {
  const booking = { id: 'b1', organizationId: 'org', operativeId: 'Mo', projectId: 'p1', date: new Date('2026-11-17T00:00:00Z'), timeSlot: 'FULL DAY', status: 'Confirmed' } as unknown as Booking
  const people = async () => ({ users, unread: [{ id: 'Mo', refused: false }] })
  const message = async (readers: Partial<WeeklyReportReaders>, input = reportInput) => (await loadWeeklyReportInputs(input, { ...working, people, ...readers })).message
  assert.equal(await message({}), null, 'an old members entry with nothing in the period never stops a report')
  assert.equal(await message({ lists: async () => ({ ...lists, bookings: [booking] }) }), 'Could not load pay details for Unknown person · MO, so this report cannot be built yet. Try again.')
  const named = { ...reportInput, memberNames: { mo: { userId: 'Mo', firstName: 'Mo', surname: 'Hill', displayName: 'Mo Hill' } } }
  assert.equal(await message({ timesheets: async (userId) => (userId === 'Mo' ? [{ id: 'timesheet_Mo_1', data: { userId: 'Mo', ...run } }] : []) }, named), 'Could not load pay details for Mo Hill, so this report cannot be built yet. Try again.')
  assert.equal(await message({ timesheets: (userId) => (userId === 'Mo' ? refused() : Promise.resolve([])) }, named), 'Could not load pay details for Mo Hill, so this report cannot be built yet. Try again.')
})

test('Weekly report: somebody the server refuses never stops it; the report names them instead (24 Dec)', async () => {
  const booking = { id: 'b1', organizationId: 'org', operativeId: 'Mo', projectId: 'p1', date: new Date('2026-11-17T00:00:00Z'), timeSlot: 'FULL DAY', status: 'Confirmed' } as unknown as Booking
  const input = { ...reportInput, memberNames: { mo: { userId: 'Mo', firstName: 'Mo', surname: 'Hill', displayName: 'Mo Hill' } } }
  const people = async () => ({ users, unread: [{ id: 'Mo', refused: true }] })
  const booked = { people, lists: async () => ({ ...lists, bookings: [booking] }) }
  const moSheets = (read: WeeklyReportReaders['timesheets']) => ({ timesheets: (userId: string) => (userId === 'Mo' ? read(userId) : working.timesheets(userId)) })
  const load = (readers: Partial<WeeklyReportReaders>) => loadWeeklyReportInputs(input, { ...working, ...readers })
  const line = "Mo Hill's details could not be read, so their pay is not in this report."
  const everyoneElse = await load({})
  assert.ok(everyoneElse.message === null)
  assert.equal(everyoneElse.unreadNotice, null)
  assert.deepEqual(await load(booked), { ...(await load({ lists: booked.lists })), unreadNotice: `${line} Their hours are listed as "Unknown".` }, 'the figures are the ones without them, as before')
  assert.deepEqual(await load({ people }), everyoneElse, 'nothing of theirs in the period: no line')
  assert.deepEqual(await load({ people, ...moSheets(denied) }), { ...everyoneElse, unreadNotice: line }, 'refused with their document: named, not stopped')
  assert.deepEqual(await load({ ...booked, ...moSheets(refused) }), { message: 'Could not load pay details for Mo Hill, so this report cannot be built yet. Try again.' }, 'a lost connection still stops it')
  assert.deepEqual(await load({ timesheets: (userId) => (userId === 'al' ? denied() : working.timesheets(userId)) }), { message: 'Could not load timesheets for Al Day, so this report cannot be built yet. Try again.' }, 'somebody on the roster still stops it')
})

test('Weekly report: everybody who may open it listens to the whole collections, so its bookings always become complete', () => {
  const flags = [undefined, true, false]
  let viewers = 0
  for (const role of ['admin', 'super_admin', 'manager', 'operative', undefined])
    for (const isSuperAdmin of flags) for (const adminAccess of flags) for (const nestedAdmin of flags) for (const operativeMode of flags) for (const nestedOperative of flags) {
      const viewer = { id: 'x', email: 'x@site.test', organizationId: 'org', role, isSuperAdmin, adminAccess, operativeMode, isActive: true, permissions: { adminAccess: nestedAdmin, operativeMode: nestedOperative } } as unknown as User
      if (!canViewWeeklyReports(viewer)) continue
      viewers += 1
      const access = webJobAccessViewer(viewer)
      const plans = [
        ...(['bookings', 'managerSiteBookings', 'subcontractorBookings'] as const).map((name) => bookingPlanParts(access, name, [], [])),
        ...(['projects', 'smallWorks'] as const).map((name) => jobPlanParts(access, name)),
        leavePlanParts(access, ['x'], viewer.email, true),
      ]
      assert.deepEqual(plans, plans.map(() => null), JSON.stringify(viewer))
    }
  assert.ok(viewers > 500)
  const wide = nextBookingDownload({ loadedFromDayKey: '2026-12-01', fullHistory: false }, ['2026-12-21'], { fullHistory: true })
  assert.deepEqual([wide.fullHistory, bookingDownloadConstraints(wide), nextBookingDownload(wide, ['2026-12-21'], { fromDayKey: '2026-12-01' }).fullHistory], [true, [], true], 'the page asks for every booking, with no bound, and no other screen narrows it again')
})

test('Weekly report: only people missing from the roster are read, and one who can be read now is taken in', async () => {
  const organization = { members: { jo: 'operative', AL: 'operative', kit: 'operative', mo: 'operative', gone: 'member', odd: 'member' }, creatorUserId: 'jo' }
  const mo = person('mo', 'Mo', 'Hill', { organizationId: 'elsewhere' } as Partial<User>)
  const asked: string[] = []
  const load = async (moRead: 'ok' | 'no connection' | 'denied' | 'reload fails', members: Record<string, string> = organization.members) => {
    asked.length = 0
    let roster = users
    const reads: ReportPeopleReads = {
      roster: () => ({ users: roster, documents: roster }),
      userDocument: async (userId) => {
        asked.push(userId)
        if (userId === 'mo') return moRead === 'no connection' ? refused() : moRead === 'denied' ? denied() : { email: 'mo@site.test', organizationId: 'elsewhere' }
        return userId === 'odd' ? { firstName: 'No email' } : null
      },
      organization: () => Promise.reject(new Error('the page already has it')),
      reloadRoster: async () => {
        asked.push('roster')
        if (moRead === 'ok') roster = [...users, mo]
      },
    }
    const answer = await readReportPeople({ organizationId: 'org', organization: { ...organization, members } }, reads)
    return [answer.users.map((user) => user.id), answer.unread, [...asked]]
  }
  const everyone = ['jo', 'al', 'kit']
  assert.deepEqual(await load('ok', { jo: 'operative', al: 'operative' }), [everyone, [], []], 'everyone is there: nothing is read')
  assert.deepEqual(await load('no connection'), [everyone, [{ id: 'mo', refused: false }], ['mo', 'gone', 'odd']])
  assert.deepEqual(await load('denied'), [everyone, [{ id: 'mo', refused: true }], ['mo', 'gone', 'odd']])
  assert.deepEqual(await load('ok'), [[...everyone, 'mo'], [], ['mo', 'gone', 'odd', 'roster']])
  assert.deepEqual(await load('reload fails'), [everyone, [{ id: 'mo', refused: false }], ['mo', 'gone', 'odd', 'roster']])
})

test("Weekly report: without the company's own document it is read first, and with no answer there is no report", async () => {
  const load = (organization: ReportPeopleReads['organization']) =>
    readReportPeople(
      { organizationId: 'org', organization: null },
      { roster: () => ({ users, documents: users }), userDocument: denied, organization, reloadRoster: async () => undefined }
    )
  assert.deepEqual((await load(async () => ({ members: { jo: 'operative', mo: 'operative' } }))).unread, [{ id: 'mo', refused: true }])
  await assert.rejects(load(refused))
  await assert.rejects(load(async () => null))
})

const emptyRecords = { overtimeRequests: [], overtimeReviews: [], overtimeReports: [], payeClaimReports: [], priceWork: [], expenses: [] }
const snapshotWorking: PayrunSnapshotReaders = { lists: async () => ({ bookingsFailed: false, operativesFailed: false }), timesheets: working.timesheets, records: async () => emptyRecords }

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
  // It works out booking changes and overtime from the bookings, so without them it would be wrong, not empty.
  assert.deepEqual(await load({ lists: async () => ({ bookingsFailed: true, operativesFailed: false }) }), {
    message: 'Could not load bookings and jobs, so this report cannot be built yet. Try again.',
  })
  assert.deepEqual(await load({ lists: async () => ({ bookingsFailed: true, operativesFailed: true }), records: refused }), {
    message: 'Could not load bookings and jobs, the operatives list and overtime, price work and expense records, so this report cannot be built yet. Try again.',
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
