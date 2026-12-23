/**
 * P236 (rulebook 1.143.0) golden fixtures: one organisation's fortnight (16–30 Sept 2026) with every kind of row the
 * weekly report draws. `p236Golden.json` records what web produced BEFORE the report moved into `lib/canonical`.
 * Test-only. Times are the organisation's; the same documents are read in London, New York and Auckland.
 */
import type { Booking, HolidayBooking, Operative, Subcontractor, User } from '../../types/index'
import { organizationTimeZone, reportChangeFields, weeklyReportFeedKeepsSignedWeek, type WeeklyReportPaySheet } from '../canonical'
import type { ManagerSiteBooking } from '../scheduling/managerSiteBookingUtils'
import type { OrganizationDetails } from '../settings/organizationSettings'
import type { OperativeDayRateHistoryCollection } from '../timesheets/dayRateHistoryStorage'
import { allBookings, allManagerBookings, baseDraft, baseOperatives, booking, FIXED, job, managerBooking, operative, policyState, projects, rateHistory, roster, user } from '../timesheets/p232Golden.fixtures'
import { draftEntryFingerprints, timesheetSheetFields } from '../timesheets/timesheetAdjustments'
import { draftWithCurrentLateRows, periodBookingChanges } from '../timesheets/timesheetBookingChanges'
import type { TimesheetDraft } from '../timesheets/timesheetDraft'
import { timesheetStatusFieldsFromDraft } from '../timesheets/timesheetHubStats'
import { collectTimesheetPayroll } from '../timesheets/timesheetPayrollCollector'
import { applyWeeklyReportOverride } from '../timesheets/weeklyReportOverride'
import { mergeDuplicatePersonWeeks, type ApprovedTimesheetWeek } from './timesheetFeed'
import type { SubcontractorBookingRow } from './weeklyReportData'

const permissions = (partial: Record<string, boolean>) => ({ ...user({ id: 'x' }).permissions, operativeMode: false, ...partial })

export const PERIOD = { start: new Date('2026-09-15T23:00:00Z'), end: new Date('2026-09-29T23:00:00Z') }

export const admin = user({ id: 'adm', email: 'kit@x.com', firstName: 'Kit', surname: 'Owner', role: 'admin' as never, isSuperAdmin: true, permissions: permissions({ adminAccess: true, manager: true, operatives: true }), dayRate: 300 })
const linePat = { ...roster[2], tradeTypePreset: 'Electrician', dayRate: 280 } as User
/** Runs operatives' pay but no one else's. */
export const operativesManager = user({ id: 'opsm', email: 'ola@x.com', firstName: 'Ola', surname: 'Ops', role: 'manager' as never, permissions: permissions({ manager: true, operatives: true }), dayRate: 210 })
export const users: User[] = [
  roster[0],
  roster[1],
  linePat,
  admin,
  operativesManager,
  user({ id: 'paye1', email: 'pia@x.com', firstName: 'Pia', surname: 'Paye', employmentType: 'paye', assignedManagerUserIds: ['mgr1'] } as never),
  user({ id: 'hr1', email: 'bob@x.com', firstName: 'Bob', surname: 'Hourly', payBasis: 'hourly', hourlyRate: 25, dayRate: undefined, tradeTypeCustom: 'Fire & <Security>' } as never),
  user({ id: 'g1', email: '', firstName: 'Gus', surname: 'Ghost', ghost: true, passwordSet: false, dayRate: 150 } as never),
  user({ id: 'gone1', email: '', firstName: 'Deleted', surname: 'user', isActive: false }),
  user({ id: 'norate', email: 'nia@x.com', firstName: 'Nia', surname: 'Norate', dayRate: undefined }),
  user({ id: 'twin', email: 'twin@x.com', firstName: 'Bob', surname: 'Hourly', dayRate: 190 }),
]
export const operatives: Operative[] = [
  ...baseOperatives,
  operative({ id: 'cat1', email: '', firstName: 'Cat', lastName: 'Alogue', dayRate: 175, skills: [{ id: 's1', name: 'Plumber' } as never] }),
  operative({ id: 'op-idle', email: 'idle@x.com', firstName: 'Ivy', lastName: 'Idle', isActive: false }),
]
export const userIdAliases = { 'U-ALIAS': 'u1' }
export const allProjects = [...projects, { ...job('proj3', 'J-3', ''), jobType: 'CAT B' } as never]
export const smallWorks = [{ ...job('sw1', 'SW-9', 'Corner <Shop> & Sons'), jobType: 'Small Works' } as never]

export const bookings: Booking[] = [
  ...allBookings,
  booking('p-ot', '2026-09-17T06:00:00Z', { operativeId: 'paye1', timeSlot: 'CUSTOM_HOURS', workStartTime: '06:00', workEndTime: '19:00' }),
  booking('p-ot2', '2026-09-24T06:00:00Z', { operativeId: 'paye1', projectId: 'sw1', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '19:00', otMultiplierOverride: 2.5 }),
  booking('h-1', '2026-09-16T06:00:00Z', { operativeId: 'op-other', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '18:00' }),
  booking('h-2', '2026-09-16T06:00:00Z', { operativeId: 'hr1', projectId: 'proj2', timeSlot: 'CUSTOM_HOURS', workStartTime: '17:00', workEndTime: '20:00' }),
  booking('h-3', '2026-09-26T06:00:00Z', { operativeId: 'HR1', projectId: 'proj3', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '14:00' }),
  booking('g-1', '2026-09-22T06:00:00Z', { operativeId: 'g1' }),
  booking('c-1', '2026-09-23T06:00:00Z', { operativeId: 'cat1', projectId: 'deleted-job' }),
  booking('c-2', '2026-09-24T06:00:00Z', { operativeId: 'cat1', projectId: 'deleted-job', timeSlot: 'PM' }),
  booking('n-1', '2026-09-25T06:00:00Z', { operativeId: 'norate' }),
  booking('t-1', '2026-09-25T06:00:00Z', { operativeId: 'twin' }),
  booking('x-1', '2026-09-25T06:00:00Z', { operativeId: 'nobody-id' }),
  // Ends early on 24 September in London, still 23 September in New York.
  booking('edge', '2026-09-23T23:30:00Z', { operativeId: 'twin', projectId: 'proj2', timeSlot: 'AM' }),
]
export const managerSiteBookings: ManagerSiteBooking[] = [
  ...allManagerBookings,
  managerBooking('pat-1', '2026-09-21T07:00:00Z', { userId: 'mgr1', timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '12:00' }),
  managerBooking('pat-2', '2026-09-21T07:00:00Z', { userId: 'mgr1', locationType: 'project', locationId: 'proj1', timeSlot: 'CUSTOM_HOURS', workStartTime: '11:00', workEndTime: '15:00' }),
  managerBooking('pat-3', '2026-09-22T07:00:00Z', { userId: 'mgr1', locationType: 'custom', customLocationName: '=Depot', timeSlot: 'AM' }),
  managerBooking('pat-4', '2026-09-22T07:00:00Z', { userId: 'mgr1', locationType: 'working_from_home', timeSlot: 'FULL_DAY' as never }),
  managerBooking('pat-5', '2026-09-23T07:00:00Z', { userId: 'mgr1', locationType: 'project', locationId: undefined }),
]

export const subcontractors: Subcontractor[] = [
  { id: 's1', name: 'Bright Sparks Ltd', subcontractorType: 'Electrical', contacts: [{ id: 'k1', name: 'Sue Spark', email: '', contactNumber: '', position: '', createdAt: FIXED }, { id: 'k2', name: 'Al Amp', email: '', contactNumber: '', position: '', createdAt: FIXED }], createdAt: FIXED, updatedAt: FIXED },
  { id: 's2', name: 'Lone Pipes', subcontractorType: '', contacts: [], createdAt: FIXED, updatedAt: FIXED },
]
export const subcontractorBookings: SubcontractorBookingRow[] = [
  { id: 'sb1', subcontractorId: 's1', projectId: 'proj1', date: new Date('2026-09-17T07:00:00Z'), timeSlot: 'FULL DAY', bookedContactIds: ['k1', 'k2'], status: 'Confirmed' },
  { id: 'sb2', subcontractorId: 's1', projectId: 'gone', date: new Date('2026-09-18T07:00:00Z'), timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '20:00', bookedOperativeNames: ['Sue Spark'] },
  { id: 'sb3', subcontractorId: 's2', projectId: 'sw1', date: new Date('2026-09-24T07:00:00Z'), timeSlot: 'CUSTOM_HOURS', workStartTime: '09:00', workEndTime: '12:30', isBreakRemoved: true },
  { id: 'sb4', subcontractorId: 'missing', projectId: 'proj2', date: new Date('2026-09-25T07:00:00Z'), timeSlot: 'AM' },
  { id: 'sb5', subcontractorId: 's2', projectId: 'proj2', date: new Date('2026-10-02T07:00:00Z'), timeSlot: 'FULL DAY' },
]

const leave = (id: string, partial: Partial<HolidayBooking>): HolidayBooking => ({ id, organizationId: 'org', startDate: new Date('2026-09-28T07:00:00Z'), endDate: new Date('2026-09-28T07:00:00Z'), status: 'approved', timeSlot: 'FULL DAY', createdAt: FIXED, updatedAt: FIXED, ...partial })
export const holidays: HolidayBooking[] = [
  leave('l-u1', { userId: 'U1', timeSlot: 'AM', startDate: new Date('2026-09-29T07:00:00Z'), endDate: new Date('2026-09-29T07:00:00Z') }),
  leave('l-long', { userId: 'hr1', startDate: new Date('2026-09-28T07:00:00Z'), endDate: new Date('2026-10-02T07:00:00Z') }),
  leave('l-hol', { userId: 'mgr1', startDate: new Date('2026-09-24T07:00:00Z'), endDate: new Date('2026-09-28T07:00:00Z') }),
  leave('l-pending', { userId: 'paye1', status: 'pending' }),
  leave('l-email', { userId: 'nia@x.com', startDate: new Date('2026-09-17T07:00:00Z'), endDate: new Date('2026-09-17T07:00:00Z') }),
  leave('l-cat', { operativeId: 'CAT1', timeSlot: 'PM' }),
  leave('l-former', { userId: 'old-jane' }),
  leave('l-lost', { userId: 'who-is-this' }),
  leave('l-keys', { userId: 'g1', startDayKey: '2026-09-18', endDayKey: '2026-09-18', dayKeyTimeZone: organizationTimeZone('GB') }),
]
export const formerPeople = [{ id: 'fp1', displayName: 'Jane Smith', email: 'jane@x.com', personIds: ['old-jane'], deletedAtMs: 5 }]
export const bankHolidayDayKeys = ['2026-09-25']

export const history: OperativeDayRateHistoryCollection = rateHistory

export function orgDetails(countryCode: string, partial: Partial<OrganizationDetails> = {}): OrganizationDetails {
  return {
    id: 'org',
    name: 'Raccord & Sons',
    countryCode,
    payrollTimePolicy: policyState.current,
    payrollTimePolicyPrior: policyState.prior,
    payrollTimePolicyEffectiveFrom: policyState.effectiveFrom,
    payrollTimePolicyScheduled: null,
    payrollTimePolicyState: policyState,
    warningDetection: { detectClashes: true, clashLookaheadMode: 'numberOfDays', clashLookaheadDays: 7, includeWeekendsForUnbookedLabour: false, excludedUserIdsFromUnbookedWarnings: ['adm', 'opsm'] },
    invoicing: {
      paymentRunMode: 'date_ranges', paymentDateMode: 'specific_dates', recurringRunStartDay: 'monday', recurringRunEndDay: 'sunday', recurringPaymentDay: 'friday',
      paymentRunDateRanges: [{ id: 'r1', startDay: 1, endDay: 15 }, { id: 'r2', startDay: 16, endDay: 31 }], paymentDates: [], noteToUsers: '', timesheetSubmission: [], lineManagerReminderDaysBeforePayday: 2,
    },
    ...partial,
  } as unknown as OrganizationDetails
}

const signedBy = (who: 'Ada' | 'Pat', at: string) =>
  who === 'Ada'
    ? { operativeSignedAt: new Date(at), operativeSignedByName: 'Ada Booked', operativeSignatureImageBase64: 'c2ln' }
    : { managerSignedAt: new Date(at), managerSignedByName: 'Pat Lee', managerSignedByUserId: 'mgr1', managerSignatureImageBase64: 'bWdy' }
const evidence = [{ path: 'organizations/org/payeClaims/u1/u1_1.jpg', name: 'u1_1.jpg', kind: 'photo' }, { path: 'organizations/org/payeClaims/u1/u1_2.jpg', name: 'u1_2.jpg', kind: 'photo' }]
const signedDraft = (partial: Partial<TimesheetDraft> = {}): TimesheetDraft => {
  const base = baseDraft()
  return {
    ...base,
    expenseEntries: base.expenseEntries.map((entry, index) => (index === 0 ? { ...entry, evidence: evidence as never } : entry)),
    ...signedBy('Ada', '2026-10-01T09:00:00Z'),
    ...signedBy('Pat', '2026-10-01T17:00:00Z'),
    ...partial,
  }
}
const lateExtras = [
  { kind: 'expense', id: 'late-1', title: 'Late fuel', details: 'A40', jobNumber: 'J-1', date: new Date('2026-09-22T00:00:00Z'), amount: 40, managerDecision: 'approved' },
  { kind: 'expense', id: 'late-2', title: 'Waiting fuel', details: '', jobNumber: '', date: new Date('2026-09-23T00:00:00Z'), amount: 15, managerDecision: 'pending' },
] as never
const RUN = { start: new Date('2026-09-15T23:00:00Z'), end: new Date('2026-09-29T23:00:00Z') }

/** What the loader (`weeklyReportTimesheetInputs`) builds from a stored sheet, without the read. */
export function feedFor(sheets: Array<{ user: User; draft: TimesheetDraft | null }>, timeZone: string, bookingsUsed: Booking[] = bookings) {
  const catalogue = { bookings: bookingsUsed, managerSiteBookings, operatives, projects: allProjects, smallWorks, history, payrollPolicy: policyState.current, payrollPolicyPrior: policyState.prior, payrollPolicyEffectiveFrom: policyState.effectiveFrom, payrollPolicyState: policyState, timeZone }
  const weeks: ApprovedTimesheetWeek[] = []
  const out: WeeklyReportPaySheet[] = []
  for (const { user: person, draft } of sheets) {
    const change = draft ? periodBookingChanges({ ...catalogue, users, liveLoaded: true }, person, draft, RUN) : null
    const aliasUserIds = users.filter((row) => row.email && row.email === person.email).map((row) => row.id)
    out.push({
      personId: person.id,
      startDayKey: '2026-09-16',
      endDayKey: '2026-09-30',
      sheet: draft ? timesheetSheetFields(draftWithCurrentLateRows(draft)) : null,
      status: draft ? timesheetStatusFieldsFromDraft(draft) : null,
      change: change ? reportChangeFields(change) : null,
      payrollLines: collectTimesheetPayroll({ ...catalogue, user: person, periodStart: RUN.start, periodEnd: RUN.end, aliasUserIds }).lineItems,
      entryFingerprints: draft ? draftEntryFingerprints(draft) : null,
      revision: draft?.revision ?? 0,
    })
    if (!draft?.weeklyReportOverride || !draft.managerSignedAt || !weeklyReportFeedKeepsSignedWeek({ revision: draft.revision ?? 0, exported: Boolean(draft.exportedAt), change })) continue
    const evidenceCounts: Record<string, number> = {}
    for (const entry of [...draft.priceWorkEntries, ...draft.expenseEntries]) if (entry.evidence?.length) evidenceCounts[entry.id.toLowerCase()] = entry.evidence.length
    weeks.push({ userId: person.id, personName: `${person.firstName} ${person.surname}`, role: 'Operative', trade: 'General', weekStart: RUN.start, weekEnd: RUN.end, override: draftWithCurrentLateRows(draft).weeklyReportOverride ?? draft.weeklyReportOverride, evidenceCounts })
  }
  return { timesheetWeeks: mergeDuplicatePersonWeeks(weeks, users.map((row) => ({ id: row.id, email: row.email })), timeZone), timesheetSheets: out }
}

/** The stored sheets of each scenario; every signed copy is built by web's own snapshot code. */
export function sheetScenarios(timeZone: string): Record<string, Array<{ user: User; draft: TimesheetDraft | null }>> {
  const sign = (draft: TimesheetDraft) => applyWeeklyReportOverride({ draft, user: users[0], users, viewer: linePat, weekStart: RUN.start, weekEnd: RUN.end, bookings, managerSiteBookings, operatives, projects: allProjects, smallWorks, history, aliasUserIds: ['u1', 'U-ALIAS'], payrollPolicy: policyState.current, payrollPolicyState: policyState, timeZone } as never)
  const signed = sign(signedDraft())
  return {
    live: [{ user: users[0], draft: null }, { user: users[6], draft: null }],
    submitted: [{ user: users[0], draft: { ...baseDraft(), ...signedBy('Ada', '2026-10-01T09:00:00Z') } }],
    signed: [{ user: users[0], draft: signed }, { user: users[6], draft: null }],
    exported: [{ user: users[0], draft: { ...signed, exportedAt: new Date('2026-10-02T09:00:00Z') } as TimesheetDraft }],
    lateExtras: [{ user: users[0], draft: sign(signedDraft({ lateExtras })) }],
    openRevision: [{ user: users[0], draft: { ...baseDraft(), revision: 1, revisionOf: 'timesheet_u1_1', ...signedBy('Ada', '2026-10-05T09:00:00Z') } as unknown as TimesheetDraft }],
    signedRevision: [{ user: users[0], draft: { ...signed, revision: 2, revisionOf: 'timesheet_u1_1' } as TimesheetDraft }],
  }
}
