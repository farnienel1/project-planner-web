/**
 * P232 (rulebook 1.135.0) golden fixtures: realistic inputs for web's timesheet collector, the period change fold and
 * the signed snapshot. The golden file (`p232Golden.json`) records what web produced BEFORE the move into
 * `lib/canonical`; the move must reproduce it exactly. Test-only.
 */
import type { Booking, Operative, Project, User } from '../../types/index.ts'
import type { ManagerSiteBooking } from '../scheduling/managerSiteBookingUtils.ts'
import { DEFAULT_PAYROLL_POLICY } from '../settings/organizationSettings.ts'
import type { PayrollTimePolicyState } from '../canonical/index.ts'
import type { OperativeDayRateHistoryCollection } from './dayRateHistoryStorage.ts'
import type { TimesheetDraft } from './timesheetDraft.ts'

export const FIXED = new Date('2026-09-01T09:00:00Z')

export function user(partial: Partial<User> & { id: string }): User {
  return {
    email: 'ada@x.com',
    firstName: 'Ada',
    surname: 'Booked',
    organizationId: 'org',
    role: 'operative',
    passwordSet: true,
    policyAccepted: true,
    permissions: {
      adminAccess: false,
      manager: false,
      operatives: false,
      skills: false,
      qualifications: false,
      materials: false,
      projects: false,
      smallWorks: false,
      operativeMode: true,
      annualLeaveSelfBook: false,
      weeklyReports: false,
      dailyOverview: true,
      subContractors: false,
      siteAudit: true,
      wholesalersOrderHistory: true,
    },
    isSuperAdmin: false,
    isActive: true,
    createdAt: FIXED,
    updatedAt: FIXED,
    dayRate: 200,
    employmentType: 'self_employed',
    ...partial,
  } as User
}

export function operative(partial: Partial<Operative> & { id: string }): Operative {
  return {
    firstName: 'Ada',
    lastName: 'Booked',
    email: 'ada@x.com',
    startDate: FIXED,
    hourlyRate: 0,
    dayRate: 200,
    skills: [],
    qualifications: [],
    isActive: true,
    createdAt: FIXED,
    updatedAt: FIXED,
    ...partial,
  }
}

export function job(id: string, jobNumber: string, siteName: string): Project {
  return {
    id,
    jobNumber,
    siteName,
    addressLine1: '1 Road',
    townCity: 'London',
    postcode: 'E1 1AA',
    client: { id: 'c1', name: 'Client', createdAt: FIXED, updatedAt: FIXED },
    startDate: FIXED,
    endDate: FIXED,
    jobType: 'CAT A',
    manager: { name: 'Custom', email: '' },
    isLive: true,
    createdAt: FIXED,
    updatedAt: FIXED,
  } as Project
}

export function booking(id: string, date: string, partial: Partial<Booking> = {}): Booking {
  return {
    id,
    operativeId: 'op1',
    projectId: 'proj1',
    date: new Date(date),
    timeSlot: 'FULL DAY',
    bookedBy: 'Ada',
    status: 'Confirmed',
    createdAt: new Date('2026-09-01T10:00:00Z'),
    updatedAt: new Date('2026-09-02T10:00:00Z'),
    ...partial,
  }
}

export function managerBooking(id: string, date: string, partial: Partial<ManagerSiteBooking> = {}): ManagerSiteBooking {
  return {
    id,
    userId: 'u1',
    date: new Date(date),
    timeSlot: 'FULL DAY',
    locationType: 'office',
    createdAt: new Date('2026-09-01T10:00:00Z'),
    updatedAt: new Date('2026-09-02T10:00:00Z'),
    ...partial,
  }
}

export const projects = [job('proj1', 'J-1', 'Site One'), job('proj2', 'J-2', 'Station Rd')]
export const smallWorks = [job('sw1', 'SW-9', 'Corner Shop')]

const policy = {
  ...DEFAULT_PAYROLL_POLICY,
  saturday: { ...DEFAULT_PAYROLL_POLICY.saturday, definedWindowStart: '07:30', definedWindowEnd: '14:00', countsAsStandardHours: 8, outsideWindowMultiplier: 2 },
}
const laterPolicy = { ...policy, standardDayStart: '07:00', standardDayEnd: '16:00', weekdayOutsideStandardMultiplier: 2 }

export const policyState: PayrollTimePolicyState = {
  current: laterPolicy,
  prior: policy,
  effectiveFrom: '2026-09-23',
  scheduled: null,
  history: [
    { effectiveFrom: '1970-01-01', policy },
    { effectiveFrom: '2026-09-23', policy: laterPolicy },
  ],
}

const historyRow = (id: string, partial: Record<string, unknown>) => ({
  id,
  dayRate: 200,
  effectiveAt: new Date('2026-01-01T00:00:00Z'),
  createdAt: new Date('2026-01-01T00:00:00Z'),
  ...partial,
})

export const rateHistory: OperativeDayRateHistoryCollection = {
  byUserId: {
    u1: [
      historyRow('h1', { userId: 'u1', operativeId: 'op1', dayRate: 200 }),
      historyRow('h2', { userId: 'u1', operativeId: 'op1', dayRate: 250, effectiveAt: new Date('2026-09-21T23:00:00Z'), createdAt: new Date('2026-09-20T00:00:00Z') }),
    ],
  } as OperativeDayRateHistoryCollection['byUserId'],
  byOperativeId: {
    OP2: [historyRow('h3', { userId: '', operativeId: 'OP2', dayRate: 300, effectiveAt: new Date('2026-09-25T23:00:00Z') })],
  } as OperativeDayRateHistoryCollection['byOperativeId'],
}

export const hourlyHistory: OperativeDayRateHistoryCollection = {
  byUserId: {
    u1: [historyRow('hh1', { userId: 'u1', dayRate: 30, payBasis: 'hourly' })],
  } as OperativeDayRateHistoryCollection['byUserId'],
  byOperativeId: {},
}

const P_START = new Date('2026-09-15T23:00:00Z') // 16 Sep 00:00 London
const P_END = new Date('2026-09-30T23:00:00Z') // the end instant as callers pass it (1 Oct 00:00 London)

export const baseOperatives = [
  operative({ id: 'op1' }),
  operative({ id: 'OP2', email: 'ADA@x.com', qualifications: [{ id: 'q', name: 'Q' } as never] }),
  operative({ id: 'op-placeholder', email: 'ada@x.com', firstName: 'Placeholder', lastName: 'Initial' }),
  operative({ id: 'op-other', email: 'bob@x.com', firstName: 'Bob' }),
]

export const allBookings: Booking[] = [
  booking('b-full', '2026-09-16T07:00:00Z'),
  booking('b-ot', '2026-09-17T06:00:00Z', { timeSlot: 'CUSTOM_HOURS', workStartTime: '06:00', workEndTime: '18:00' }),
  booking('b-own-rate', '2026-09-18T06:00:00Z', { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '19:00', otMultiplierOverride: 2, isBreakRemoved: true, projectId: 'proj2' }),
  booking('b-sat', '2026-09-19T06:00:00Z', { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '16:00' }),
  booking('b-sun', '2026-09-20T06:00:00Z', { timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '12:00', projectId: 'sw1' }),
  booking('b-am', '2026-09-21T06:00:00Z', { timeSlot: 'AM' }),
  booking('b-pm', '2026-09-21T06:00:00Z', { timeSlot: 'PM', projectId: 'proj2' }),
  booking('b-overlap1', '2026-09-22T06:00:00Z', { timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '12:00' }),
  booking('b-overlap2', '2026-09-22T06:00:00Z', { timeSlot: 'CUSTOM_HOURS', workStartTime: '11:00', workEndTime: '15:00', projectId: 'missing-job' }),
  booking('b-night', '2026-09-23T06:00:00Z', { timeSlot: 'CUSTOM_HOURS', workStartTime: '22:00', workEndTime: '06:00' }),
  booking('b-row2', '2026-09-24T06:00:00Z', { operativeId: 'op2' }),
  booking('b-alias', '2026-09-25T06:00:00Z', { operativeId: 'U-ALIAS' }),
  booking('b-former', '2026-09-28T06:00:00Z', { operativeId: 'u-former', projectId: '' }),
  booking('b-cancelled', '2026-09-29T06:00:00Z', { status: 'Cancelled' }),
  booking('b-other', '2026-09-29T06:00:00Z', { operativeId: 'op-other' }),
  booking('b-outside', '2026-10-05T06:00:00Z'),
  booking('b-tentative', '2026-09-30T06:00:00Z', { status: 'Tentative', timeSlot: 'CUSTOM', workStartTime: '7:30 AM', workEndTime: '17:00' }),
]

export const allManagerBookings: ManagerSiteBooking[] = [
  managerBooking('m-office', '2026-09-16T07:00:00Z', { timeSlot: 'CUSTOM_HOURS', workStartTime: '16:00', workEndTime: '19:00', otMultiplierOverride: 2 }),
  managerBooking('m-wfh', '2026-09-24T07:00:00Z', { locationType: 'working_from_home' }),
  managerBooking('m-survey', '2026-09-25T07:00:00Z', { locationType: 'site_survey', timeSlot: 'AM' }),
  managerBooking('m-custom', '2026-09-26T07:00:00Z', { locationType: 'custom', customLocationName: 'Depot', timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '13:00' }),
  managerBooking('m-proj', '2026-09-29T07:00:00Z', { locationType: 'project', locationId: 'proj2', userId: 'U-ALIAS' }),
  managerBooking('m-sw', '2026-09-30T07:00:00Z', { locationType: 'small_work', locationId: 'sw1', userId: 'u-former' }),
  managerBooking('m-missing', '2026-09-30T07:00:00Z', { locationType: 'project', locationId: 'gone' }),
  managerBooking('m-stranger', '2026-09-30T07:00:00Z', { userId: 'u-stranger' }),
]

export const subject = user({ id: 'u1', formerUserIds: ['u-former'], dayRate: 220 })

export type CollectorScenario = {
  name: string
  input: Record<string, unknown>
}

export function collectorScenarios(): CollectorScenario[] {
  const common = {
    user: subject,
    bookings: allBookings,
    managerSiteBookings: allManagerBookings,
    operatives: baseOperatives,
    projects,
    smallWorks,
    periodStart: P_START,
    periodEnd: P_END,
    payrollPolicy: policy,
    timeZone: 'Europe/London',
    aliasUserIds: ['u1', 'U-ALIAS'],
  }
  return [
    { name: 'everything-day-rate-history-state', input: { ...common, payrollPolicyState: policyState, history: rateHistory } },
    { name: 'everything-loose-prior-policy', input: { ...common, payrollPolicy: laterPolicy, payrollPolicyPrior: policy, payrollPolicyEffectiveFrom: '2026-09-23', history: rateHistory } },
    { name: 'everything-live-rate-no-history', input: { ...common } },
    { name: 'hourly-person', input: { ...common, user: user({ id: 'u1', payBasis: 'hourly', hourlyRate: 25, dayRate: undefined, formerUserIds: ['u-former'] }), history: hourlyHistory } },
    {
      name: 'paye-transition-mid-period',
      input: {
        ...common,
        user: user({ id: 'u1', employmentType: 'paye', employmentTypeTransitionFrom: 'self_employed', employmentTypeEffectiveAt: new Date('2026-09-21T23:00:00Z') }),
        payrollPolicyState: policyState,
      },
    },
    {
      name: 'paye-to-self-employed',
      input: {
        ...common,
        user: user({ id: 'u1', employmentType: 'self_employed', employmentTypeTransitionFrom: 'paye', employmentTypeEffectiveAt: new Date('2026-09-21T23:00:00Z') }),
      },
    },
    { name: 'no-rate-anywhere', input: { ...common, user: user({ id: 'u1', dayRate: undefined }), operatives: [operative({ id: 'op1', dayRate: undefined })] } },
    { name: 'no-email-user', input: { ...common, user: user({ id: 'op1', email: '' }), aliasUserIds: [] } },
    { name: 'no-time-zone-given', input: { ...common, timeZone: undefined } },
    {
      name: 'clock-change-days',
      input: {
        ...common,
        bookings: [
          booking('c1', '2026-10-25T07:00:00Z', { timeSlot: 'CUSTOM_HOURS', workStartTime: '06:00', workEndTime: '18:00' }),
          booking('c2', '2026-10-26T08:00:00Z'),
          booking('c3', '2026-10-24T23:30:00Z', { timeSlot: 'CUSTOM_HOURS', workStartTime: '00:30', workEndTime: '05:00' }),
        ],
        managerSiteBookings: [],
        periodStart: new Date('2026-10-15T23:00:00Z'),
        periodEnd: new Date('2026-10-31T00:00:00Z'),
      },
    },
    {
      name: 'new-york-zone',
      input: {
        ...common,
        timeZone: 'America/New_York',
        bookings: [booking('ny1', '2026-09-17T03:30:00Z', { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '19:00' })],
        managerSiteBookings: [],
      },
    },
    { name: 'empty', input: { ...common, bookings: [], managerSiteBookings: [] } },
  ]
}

export const lineManager = user({ id: 'mgr1', email: 'pat@x.com', firstName: 'Pat', surname: 'Lee', role: 'manager', permissions: { ...user({ id: 'x' }).permissions, manager: true, operativeMode: false } })
export const roster: User[] = [
  user({ id: 'u1', formerUserIds: ['u-former'], dayRate: 220, assignedManagerUserIds: ['mgr1'] } as never),
  user({ id: 'U-ALIAS', dayRate: 220 }),
  lineManager,
]
export const subjectWithManager = roster[0]

export function baseDraft(partial: Partial<TimesheetDraft> = {}): TimesheetDraft {
  return {
    expenseEntries: [
      { id: 'e1', title: 'Parking', details: 'NCP', jobNumber: 'J-1', date: new Date('2026-09-17T00:00:00Z'), amount: 12.5, managerDecision: 'approved' },
      { id: 'e2', title: 'Fuel', details: '', jobNumber: '', date: new Date('2026-09-18T00:00:00Z'), amount: 40, managerDecision: 'edited', managerRevisedAmount: 30 },
      { id: 'e3', title: 'Lunch', details: '', jobNumber: '', date: new Date('2026-09-19T00:00:00Z'), amount: 9, managerDecision: 'declined' },
    ],
    priceWorkEntries: [
      { id: 'p1', title: 'Fit out', details: 'Level 2', jobNumber: 'J-2', agreedManagerName: 'Pat', startDate: new Date('2026-09-16T00:00:00Z'), endDate: null, amount: 150, managerDecision: 'pending' },
    ],
    payrollLineReviews: {},
    managerNote: '',
    ...partial,
  }
}
