/**
 * Golden Daily Overview days (P16, step 1). One small organisation, and the days the owner listed: an admin's day, a
 * manager's day (only their reports), an operative's day, overtime at two rates, a half-day leave cover row, a
 * weekend day with weekend coverage on, a bank holiday inside multi-day leave, a deleted (anonymised) person, a
 * subcontractor booking, and office / working from home / site survey / a custom place. Plus one organisation outside
 * the UK, so the organisation zone is exercised.
 *
 * Review of #548 added the days iOS and Android are most likely to get wrong, recorded the same way from the old
 * builder (dc136e15) before being checked against the move: London's clock change (Sunday 29 March 2026) with a
 * booking stored at 00:00Z on the day and one at 23:30Z the day before, clocks stored as instants, New York's clock
 * change (Sunday 8 March 2026), and the days either side of a scheduled working-hours change. Those days use their
 * own documents (`edgeWorld`), so the first fifteen days are untouched.
 *
 * Rulebook 1.120.0 (owner decisions 8 Dec): the expected output was re-recorded once for the changes the owner approved
 * — row subtitles in the iPhone's words, the header overtime text "4.5h OT × 1.5 = 6.75h", nobody unbooked on a bank
 * holiday, one person under ids in another letter case, and the row `overtimeColour` flag — and a twentieth day was
 * added for the letter-case rule. Every other field was proved unchanged (PR for 1.120.0).
 *
 * Each case is built exactly as Daily Overview builds it: settings from the organisation document
 * (`dailyOverviewSettings`), the input (`dailyOverviewInput`), then `buildDailyOverview`. The expected output was
 * recorded from `buildDailyOverview` on `main` (dc136e15, rulebook 1.117.1) before any code moved, and is never edited
 * by hand: `dailyOverviewGolden.expected.json` (re-recorded for 1.120.0, see above).
 */

import { jobAccessViewer } from '@/lib/access/bookingAccess'
import { dateFromDayKeyInZone } from '@/lib/orgTime/zoneTime'
import { DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import type { Booking, HolidayBooking, Operative, Project, User } from '@/types'
import type { ManagerSiteBooking } from '@/lib/scheduling/managerSiteBookingUtils'
import type { OverviewSubcontractorBooking } from './buildDailyOverview'
import { dailyOverviewInput, dailyOverviewSettings } from './dailyOverviewToday'
import type { buildDailyOverview } from './buildDailyOverview'

export const GOLDEN_ORG = 'ORG-GOLDEN'

type Flags = { adminAccess?: boolean; manager?: boolean; operativeMode?: boolean }

function person(id: string, firstName: string, surname: string, flags: Flags, extra: Partial<User> = {}): User {
  return {
    id,
    email: `${id}@site.test`,
    firstName,
    surname,
    organizationId: GOLDEN_ORG,
    role: flags.adminAccess ? 'admin' : flags.operativeMode ? 'operative' : 'manager',
    isActive: true,
    passwordSet: true,
    isSuperAdmin: false,
    permissions: { operativeMode: false, manager: false, adminAccess: false, ...flags },
    policyAccepted: true,
    ...extra,
  } as unknown as User
}

/** The organisation document Daily Overview reads (rulebook 1.10.0: one live listener). */
export function goldenOrgData(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const warning = (overrides.warningDetection as Record<string, unknown> | undefined) ?? {}
  return {
    name: 'Golden Builders',
    countryCode: 'GB',
    payrollTimePolicy: {
      ...DEFAULT_PAYROLL_POLICY,
      standardDayStart: '07:30',
      standardDayEnd: '16:00',
      unpaidBreakMinutes: 30,
      breakWindowStart: '12:00',
      breakWindowEnd: '12:30',
      weekdayOutsideStandardMultiplier: 1.5,
      paidHoursDerived: true,
    },
    ...overrides,
    warningDetection: {
      detectClashes: true,
      clashLookaheadMode: 'numberOfDays',
      clashLookaheadDays: 7,
      includeWeekendsForUnbookedLabour: false,
      excludedUserIdsFromUnbookedWarnings: ['u-director'],
      ...warning,
    },
  }
}

const users: User[] = [
  person('u-admin', 'Ada', 'Admin', { adminAccess: true }),
  person('u-director', 'Dee', 'Director', { adminAccess: true }),
  person('u-mgr', 'Max', 'Manager', { manager: true }, { assignedManagerUserIds: ['u-admin'], assignedManagerUserId: 'u-admin' } as Partial<User>),
  person('u-mgr2', 'Mo', 'Other', { manager: true }, { assignedManagerUserIds: ['u-admin'], assignedManagerUserId: 'u-admin' } as Partial<User>),
  person('u-mgr3', 'Wes', 'Worker', { manager: true }, { assignedManagerUserIds: ['u-mgr'], assignedManagerUserId: 'u-mgr' } as Partial<User>),
  // A booking saved under Olly's invite id (`inv-olly`) still names him.
  person('u-op1', 'Olly', 'Operative', { operativeMode: true }, { assignedManagerUserIds: ['u-mgr'], assignedManagerUserId: 'u-mgr', formerUserIds: ['inv-olly'] } as Partial<User>),
  person('u-op2', 'Pat', 'Operative', { operativeMode: true }, { assignedManagerUserIds: ['u-mgr'], assignedManagerUserId: 'u-mgr' } as Partial<User>),
  person('u-op3', 'Rae', 'Operative', { operativeMode: true }, { assignedManagerUserIds: ['u-mgr2'], assignedManagerUserId: 'u-mgr2' } as Partial<User>),
  person('u-op4', 'Sam', 'Operative', { operativeMode: true }, { assignedManagerUserIds: ['u-mgr2'], assignedManagerUserId: 'u-mgr2' } as Partial<User>),
  person('u-op5', 'Tia', 'Operative', { operativeMode: true }, { assignedManagerUserIds: ['u-mgr'], assignedManagerUserId: 'u-mgr' } as Partial<User>),
  // An invite that never signed up (pending): never unbooked.
  person('u-pending', 'Penny', 'Pending', { operativeMode: true }, { passwordSet: false } as Partial<User>),
  // An anonymised deleted person (rulebook §11): never an unbooked or leave-cover row; an old booking still shows.
  person('u-del', 'Deleted', 'user', { operativeMode: true }, { email: '', isActive: false, assignedManagerUserIds: ['u-mgr'], assignedManagerUserId: 'u-mgr' } as Partial<User>),
]

/** The roster fold's same-email ids (duplicate id → kept id): Pat's older users document. */
const userIdAliases: Record<string, string> = { 'u-pat-old': 'u-op2' }

const operatives: Operative[] = [
  // Sam's operatives row, linked to his account.
  { id: 'OP-SAM', firstName: 'Sam', lastName: 'Operative', email: 'u-op4@site.test', linkedUserId: 'u-op4', isActive: true, qualifications: [] },
  // A person on the operatives list only (no account).
  { id: 'OP-LEE', firstName: 'Lee', lastName: 'Legacy', email: 'lee@site.test', isActive: true, qualifications: [] },
  // A starter placeholder row: never a person.
  { id: 'OP-INIT', firstName: 'Initial', lastName: 'Operative', email: 'placeholder@site.test', isActive: true, qualifications: [] },
] as unknown as Operative[]

function job(id: string, jobNumber: string, siteName: string, collection: 'projects' | 'smallWorks', managerIds: string[] = []): Project {
  return { id, jobNumber, siteName, jobType: collection === 'smallWorks' ? 'Small Works' : 'CAT A', isLive: true, managerIds, collection } as unknown as Project
}

const projects: Project[] = [
  job('P1', 'C646', '1 Carnaby Street', 'projects', ['u-mgr']),
  job('P2', 'C700', 'Bank Station', 'projects', ['u-mgr2']),
]
const smallWorks: Project[] = [job('S1', 'SW12', 'Kiosk', 'smallWorks', ['u-mgr'])]

const subcontractors = [
  { id: 'SUB1', name: 'Steele Roofing', contacts: [{ id: 'C1', name: 'Sam Steele' }, { id: 'C2', name: 'Ann Steele' }] },
  { id: 'SUB2', name: 'Kay Scaffolding', contacts: [] },
]

function at(dayKey: string, zone: string): Date {
  return dateFromDayKeyInZone(dayKey, zone)
}

function labour(id: string, operativeId: string, projectId: string, dayKey: string, zone: string, slot: Partial<Booking>): Booking {
  const date = at(dayKey, zone)
  return { id, operativeId, projectId, date, timeSlot: 'FULL DAY', status: 'Confirmed', bookedBy: 'u-admin', createdAt: date, updatedAt: date, ...slot } as Booking
}

function place(id: string, userId: string, dayKey: string, zone: string, slot: Partial<ManagerSiteBooking>): ManagerSiteBooking {
  const date = at(dayKey, zone)
  return { id, userId, date, timeSlot: 'FULL_DAY', locationType: 'office', createdAt: date, updatedAt: date, ...slot } as ManagerSiteBooking
}

function leave(id: string, who: { userId?: string; operativeId?: string }, start: string, end: string, zone: string, slot: string, status = 'approved'): HolidayBooking {
  return {
    id,
    organizationId: GOLDEN_ORG,
    userId: who.userId ?? '',
    operativeId: who.operativeId,
    startDate: at(start, zone),
    endDate: at(end, zone),
    startDayKey: start,
    endDayKey: end,
    dayKeyTimeZone: zone,
    timeSlot: slot,
    status,
  } as unknown as HolidayBooking
}

function sub(id: string, subcontractorId: string, projectId: string, dayKey: string, zone: string, extra: Partial<OverviewSubcontractorBooking>): OverviewSubcontractorBooking {
  return { id, subcontractorId, projectId, date: at(dayKey, zone), timeSlot: 'FULL DAY', status: 'Confirmed', bookedContactIds: [], bookedOperativeNames: [], ...extra }
}

const LONDON = 'Europe/London'
const TUE = '2026-11-17'
const WED = '2026-11-18'
const THU = '2026-11-19'
const FRI = '2026-11-20'
const MON = '2026-11-16'
const SAT = '2026-11-21'
const XMAS_EVE = '2026-12-24'
const XMAS = '2026-12-25'

/** Every booking, place, leave and subcontractor booking of the organisation, across all the golden days. */
function world(zone: string) {
  const bookings: Booking[] = [
    // Tuesday: the full day.
    labour('B1', 'u-op1', 'P1', TUE, zone, { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '18:00' }),
    labour('B2', 'inv-olly', 'S1', TUE, zone, { timeSlot: 'PM' }),
    labour('B3', 'U-OP2', 'P1', TUE, zone, { timeSlot: 'FULL DAY' }),
    labour('B4', 'u-pat-old', 'P1', TUE, zone, { timeSlot: 'CUSTOM_HOURS', workStartTime: '16:00', workEndTime: '18:00' }),
    labour('B5', 'OP-SAM', 'P2', TUE, zone, { timeSlot: 'AM' }),
    labour('B6', 'u-op3', 'P1', TUE, zone, { status: 'Cancelled' }),
    labour('B7', 'u-op1', 'ZZZ-GONE', TUE, zone, { timeSlot: 'AM' }),
    labour('B8', 'u-del', 'P2', TUE, zone, { timeSlot: 'FULL DAY' }),
    labour('B9', 'u-nobody', 'S1', TUE, zone, { timeSlot: 'AM' }),
    // Wednesday: overtime at two rates on one job (the organisation's 1.5 and a booking's own 2).
    labour('W1', 'u-op1', 'P1', WED, zone, { timeSlot: 'CUSTOM_HOURS', workStartTime: '06:00', workEndTime: '18:00' }),
    labour('W2', 'u-op2', 'P1', WED, zone, { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '19:30', otMultiplierOverride: 2 }),
    labour('W3', 'u-op5', 'P2', WED, zone, { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '17:00', isBreakRemoved: true }),
    // Thursday: Tia books the AM of her PM leave day? No: she has AM leave and nothing booked (leave cover).
    labour('T1', 'u-op1', 'P1', THU, zone, { timeSlot: 'FULL DAY' }),
    labour('T2', 'u-op2', 'P1', THU, zone, { timeSlot: 'AM' }),
    // Friday: the deleted person's old booking and a subcontractor day.
    labour('F1', 'u-del', 'P1', FRI, zone, { timeSlot: 'FULL DAY' }),
    labour('F2', 'u-op1', 'P1', FRI, zone, { timeSlot: 'FULL DAY' }),
    // Saturday with weekend coverage on.
    labour('S-1', 'u-op1', 'P1', SAT, zone, { timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '13:00' }),
    labour('S-2', 'u-op2', 'P1', SAT, zone, { timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '10:00' }),
    // Christmas Eve / Christmas Day.
    labour('X1', 'u-op1', 'P1', XMAS_EVE, zone, { timeSlot: 'FULL DAY' }),
  ]
  const managerSiteBookings: ManagerSiteBooking[] = [
    // Tuesday.
    place('M1', 'u-mgr', TUE, zone, { locationType: 'project', locationId: 'P1', jobCollection: 'projects' }),
    place('M2', 'u-admin', TUE, zone, { locationType: 'office', timeSlot: 'CUSTOM_HOURS', workStartTime: '06:00', workEndTime: '17:30' }),
    place('M3', 'u-mgr3', TUE, zone, { locationType: 'working_from_home', timeSlot: 'FULL_DAY' }),
    place('M4', 'u-admin', TUE, zone, { locationType: 'site_survey', timeSlot: 'AM' }),
    place('M5', 'u-mgr', TUE, zone, { locationType: 'custom', customLocationName: 'Yard', timeSlot: 'CUSTOM_HOURS', workStartTime: '17:00', workEndTime: '19:00' }),
    place('M6', 'u-nobody', TUE, zone, { locationType: 'office', timeSlot: 'FULL_DAY' }),
    place('M7', 'u-mgr2', TUE, zone, { locationType: 'small_work', locationId: 's1', jobCollection: 'smallWorks', timeSlot: 'PM' }),
    // Monday: the places day.
    place('PL1', 'u-admin', MON, zone, { locationType: 'office', timeSlot: 'FULL_DAY' }),
    place('PL2', 'u-mgr', MON, zone, { locationType: 'office', timeSlot: 'AM' }),
    place('PL3', 'u-mgr2', MON, zone, { locationType: 'working_from_home', timeSlot: 'FULL_DAY' }),
    place('PL4', 'u-mgr3', MON, zone, { locationType: 'site_survey', timeSlot: 'CUSTOM_HOURS', workStartTime: '09:00', workEndTime: '12:00' }),
    place('PL5', 'u-mgr', MON, zone, { locationType: 'custom', customLocationName: 'Yard', timeSlot: 'PM' }),
    place('PL6', 'u-admin', MON, zone, { locationType: 'custom', customLocationName: '  ', timeSlot: 'FULL_DAY' }),
    place('PL7', 'u-mgr3', MON, zone, { locationType: 'custom', customLocationName: 'Depot', timeSlot: 'FULL_DAY' }),
    // Wednesday: a manager at a job with the organisation's rate.
    place('WM1', 'u-mgr', WED, zone, { locationType: 'project', locationId: 'P1', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '18:00' }),
  ]
  const holidays: HolidayBooking[] = [
    // Tuesday: Rae on leave all day; Mo on AM leave and unbooked in the PM? Mo is booked PM at the kiosk (covered).
    leave('H1', { userId: 'u-op3' }, TUE, TUE, zone, 'FULL_DAY'),
    leave('H2', { userId: 'u-mgr2' }, TUE, TUE, zone, 'AM'),
    leave('H3', { userId: 'u-op1' }, TUE, TUE, zone, 'FULL_DAY', 'pending'),
    leave('H4', { operativeId: 'OP-LEE' }, TUE, TUE, zone, 'PM'),
    // Thursday: Tia AM leave with nothing booked (a "Half-day unbooked" row), Pat booked AM with PM leave (covered).
    leave('HT1', { userId: 'u-op5' }, THU, THU, zone, 'AM'),
    leave('HT2', { userId: 'u-op2' }, THU, THU, zone, 'PM'),
    // The deleted person's leave: never a leave-cover row.
    leave('HT3', { userId: 'u-del' }, THU, THU, zone, 'AM'),
    // Christmas: Rae's multi-day leave over the bank holidays.
    leave('HX1', { userId: 'u-op3' }, '2026-12-21', '2026-12-31', zone, 'FULL_DAY'),
  ]
  const subcontractorBookings: OverviewSubcontractorBooking[] = [
    sub('SB1', 'SUB1', 'P1', TUE, zone, { timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '16:00', bookedContactIds: ['C1'] }),
    sub('SB2', 'SUB2', 'P2', FRI, zone, { bookedOperativeNames: ['Kim', 'kim', 'Lou'] }),
    sub('SB3', 'SUB1', 'P1', FRI, zone, { bookedContactIds: ['C1', 'C2'] }),
    sub('SB4', 'SUB1', 'P2', FRI, zone, { status: 'cancelled' }),
    sub('SB5', 'SUB-UNKNOWN', 'P2', FRI, zone, { timeSlot: 'AM' }),
  ]
  return { bookings, managerSiteBookings, holidays, subcontractorBookings }
}

type World = ReturnType<typeof world>

/** A labour booking stored at an exact instant (not the start of the organisation day). */
function labourAt(id: string, operativeId: string, projectId: string, iso: string, slot: Partial<Booking>): Booking {
  const date = new Date(iso)
  return { id, operativeId, projectId, date, timeSlot: 'FULL DAY', status: 'Confirmed', bookedBy: 'u-admin', createdAt: date, updatedAt: date, ...slot } as Booking
}

/** A clock stored as an instant (a Firestore Timestamp read as a Date), as `buildDailyOverview` accepts it. */
function clockAt(iso: string): string {
  return new Date(iso) as unknown as string
}

const LONDON_DST = '2026-03-29'
const NEW_YORK_DST = '2026-03-08'
const POLICY_CHANGE = '2026-11-24'
const BEFORE_CHANGE = '2026-11-23'
const AFTER_CHANGE = '2026-11-25'

/** The edge days' documents (review of #548). */
function edgeWorld(zone: string): World {
  const bookings: Booking[] = [
    // London, Sunday 29 March 2026 (clocks go forward at 01:00 GMT).
    labourAt('LD1', 'u-op1', 'P1', '2026-03-29T00:00:00.000Z', { timeSlot: 'FULL DAY' }),
    labourAt('LD2', 'u-op2', 'P1', '2026-03-28T23:30:00.000Z', { timeSlot: 'FULL DAY' }),
    labourAt('LD3', 'u-op5', 'P2', '2026-03-29T00:00:00.000Z', {
      timeSlot: 'CUSTOM_HOURS',
      workStartTime: clockAt('2026-03-29T06:00:00.000Z'),
      workEndTime: clockAt('2026-03-29T16:30:00.000Z'),
    }),
    labourAt('LD4', 'OP-SAM', 'P2', '2026-03-29T09:00:00.000Z', { timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '12:00' }),
    // New York, Sunday 8 March 2026 (clocks go forward at 02:00 EST).
    labourAt('NY1', 'u-op1', 'P1', '2026-03-08T05:00:00.000Z', { timeSlot: 'FULL DAY' }),
    labourAt('NY2', 'u-op2', 'P1', '2026-03-08T04:30:00.000Z', { timeSlot: 'FULL DAY' }),
    labourAt('NY3', 'u-op5', 'P1', '2026-03-09T03:30:00.000Z', { timeSlot: 'AM' }),
    labourAt('NY4', 'OP-SAM', 'P2', '2026-03-08T05:00:00.000Z', {
      timeSlot: 'CUSTOM_HOURS',
      workStartTime: clockAt('2026-03-08T12:00:00.000Z'),
      workEndTime: clockAt('2026-03-08T21:00:00.000Z'),
    }),
    // Either side of the working-hours change on 24 November 2026.
    labour('PC1', 'u-op1', 'P1', BEFORE_CHANGE, zone, { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '18:00' }),
    labour('PC2', 'u-op1', 'P1', AFTER_CHANGE, zone, { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '18:00' }),
    labour('PC3', 'u-op2', 'P1', AFTER_CHANGE, zone, { timeSlot: 'FULL DAY' }),
  ]
  const managerSiteBookings: ManagerSiteBooking[] = [
    place('LDM1', 'u-mgr', LONDON_DST, zone, { locationType: 'office', timeSlot: 'CUSTOM_HOURS', workStartTime: clockAt('2026-03-29T07:00:00.000Z'), workEndTime: clockAt('2026-03-29T12:00:00.000Z') }),
    place('PCM1', 'u-admin', AFTER_CHANGE, zone, { locationType: 'project', locationId: 'P1', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '17:00' }),
  ]
  const holidays: HolidayBooking[] = [
    leave('LDH1', { userId: 'u-op3' }, LONDON_DST, LONDON_DST, zone, 'AM'),
    leave('NYH1', { userId: 'u-op3' }, NEW_YORK_DST, NEW_YORK_DST, zone, 'PM'),
    leave('PCH1', { userId: 'u-op5' }, AFTER_CHANGE, AFTER_CHANGE, zone, 'AM'),
    leave('PCH2', { userId: 'u-op5' }, BEFORE_CHANGE, BEFORE_CHANGE, zone, 'AM'),
  ]
  return { bookings, managerSiteBookings, holidays, subcontractorBookings: [] }
}

const CASE_DAY = '2026-11-26'

/**
 * Rulebook 1.120.0 (owner decision 8 Dec, item 7): one person's bookings stored under their ids in another letter case
 * (iOS writes `UUID.uuidString` upper case) — Olly under "U-OP1" and his former invite id "INV-OLLY", Max under "U-MGR".
 * Each is one person: one row on the job, counted once, never unbooked.
 */
function letterCaseWorld(zone: string): World {
  return {
    bookings: [
      labour('LC1', 'U-OP1', 'P1', CASE_DAY, zone, { timeSlot: 'FULL DAY' }),
      labour('LC2', 'INV-OLLY', 'P1', CASE_DAY, zone, { timeSlot: 'CUSTOM_HOURS', workStartTime: '16:00', workEndTime: '18:00' }),
      labour('LC3', 'U-PAT-OLD', 'P2', CASE_DAY, zone, { timeSlot: 'AM' }),
      // A week later: not on the day (the near-day window test drops it).
      labour('LC4', 'U-OP1', 'P1', '2026-12-03', zone, { timeSlot: 'FULL DAY' }),
    ],
    managerSiteBookings: [place('LCM1', 'U-MGR', CASE_DAY, zone, { locationType: 'project', locationId: 'P1', timeSlot: 'FULL_DAY' })],
    holidays: [],
    subcontractorBookings: [],
  }
}

/** Sunday counted: unbooked people on a Sunday with a Sunday window (London and New York clock-change days). */
const SUNDAY_COVERED = {
  includeWeekendsForUnbookedLabour: true,
  weekendCoverage: {
    saturday: { enabled: false, start: null, end: null },
    sunday: { enabled: true, start: '08:00', end: '13:00' },
  },
}

/** A working-hours change scheduled from 24 November 2026: the day ends at 15:00 and overtime is × 2. */
function scheduledChangeOrgData(): Record<string, unknown> {
  const base = goldenOrgData()
  const current = base.payrollTimePolicy as Record<string, unknown>
  return {
    ...base,
    payrollTimePolicyScheduled: {
      effectiveFrom: POLICY_CHANGE,
      policy: { ...current, standardDayEnd: '15:00', weekdayOutsideStandardMultiplier: 2 },
    },
  }
}

export type GoldenCase = {
  name: string
  /** The `buildDailyOverview` input, exactly as Daily Overview builds it. */
  params: Parameters<typeof buildDailyOverview>[0]
  /** The organisation zone `setActiveOrganizationTimeZone` holds while the case runs (the live listener's). */
  activeZone: string
  /** The rulebook's `dailyOverviewSettings` input for this day (plain JSON; `now` is the case's today). */
  settingsInput: { organizationId: string; liveOrganizationId: string; data: Record<string, unknown>; dayKey: string; timeZone: string; now: string }
}

function goldenCase(input: {
  name: string
  dayKey: string
  todayKey?: string
  viewerId: string | null
  orgData?: Record<string, unknown>
  zone?: string
  bankHolidayDayKeys?: string[]
  documents?: (zone: string) => World
}): GoldenCase {
  const zone = input.zone ?? LONDON
  const day = at(input.dayKey, zone)
  const today = at(input.todayKey ?? TUE, zone)
  const data = input.orgData ?? goldenOrgData()
  const settings = dailyOverviewSettings({
    organizationId: GOLDEN_ORG,
    liveOrganizationId: GOLDEN_ORG,
    data,
    day,
    timeZone: zone,
  })
  if (!settings) throw new Error('golden settings did not load')
  const viewerUser = input.viewerId ? users.find((user) => user.id === input.viewerId) ?? null : null
  const w = (input.documents ?? world)(zone)
  return {
    name: input.name,
    activeZone: zone,
    settingsInput: JSON.parse(
      JSON.stringify({ organizationId: GOLDEN_ORG, liveOrganizationId: GOLDEN_ORG, data, dayKey: input.dayKey, timeZone: zone, now: today.toISOString() })
    ),
    params: dailyOverviewInput({
      viewer: viewerUser ? jobAccessViewer(viewerUser as never) : null,
      enforcedReads: false,
      day,
      today,
      projects,
      smallWorks,
      bookings: w.bookings,
      managerSiteBookings: w.managerSiteBookings,
      holidays: w.holidays,
      users,
      userIdAliases,
      operatives,
      subcontractorBookings: w.subcontractorBookings,
      subcontractors,
      settings,
      timeZone: zone,
      bankHolidayDayKeys: input.bankHolidayDayKeys ?? [],
    }),
  }
}

export function goldenCases(): GoldenCase[] {
  return [
    goldenCase({ name: 'admin day (Tuesday, everything on it)', dayKey: TUE, viewerId: 'u-admin' }),
    goldenCase({ name: 'manager day (only their reports)', dayKey: TUE, viewerId: 'u-mgr' }),
    goldenCase({ name: 'operative day', dayKey: TUE, viewerId: 'u-op1' }),
    goldenCase({ name: 'no viewer (everything)', dayKey: TUE, viewerId: null }),
    goldenCase({ name: 'overtime at two rates', dayKey: WED, viewerId: 'u-admin' }),
    goldenCase({ name: 'half-day leave cover row', dayKey: THU, viewerId: 'u-admin' }),
    goldenCase({ name: 'half-day leave cover row, manager scope', dayKey: THU, viewerId: 'u-mgr' }),
    goldenCase({
      name: 'weekend day with weekend coverage on',
      dayKey: SAT,
      viewerId: 'u-admin',
      orgData: goldenOrgData({
        warningDetection: {
          includeWeekendsForUnbookedLabour: true,
          weekendCoverage: {
            saturday: { enabled: true, start: '08:00', end: '13:00' },
            sunday: { enabled: false, start: null, end: null },
          },
        },
      }),
    }),
    goldenCase({ name: 'weekend day with weekend coverage off', dayKey: SAT, viewerId: 'u-admin' }),
    goldenCase({ name: 'bank holiday inside multi-day leave', dayKey: XMAS, viewerId: 'u-admin', bankHolidayDayKeys: [XMAS, '2026-12-28'] }),
    goldenCase({ name: 'the day before, inside the same leave', dayKey: XMAS_EVE, viewerId: 'u-admin', bankHolidayDayKeys: [XMAS, '2026-12-28'] }),
    goldenCase({ name: 'deleted (anonymised) person and subcontractor bookings', dayKey: FRI, viewerId: 'u-admin' }),
    goldenCase({ name: 'subcontractor bookings hidden from a manager', dayKey: FRI, viewerId: 'u-mgr' }),
    goldenCase({ name: 'office, working from home, site survey and custom places', dayKey: MON, viewerId: 'u-admin' }),
    goldenCase({ name: 'organisation outside the UK (America/New_York)', dayKey: TUE, viewerId: 'u-admin', zone: 'America/New_York', orgData: goldenOrgData({ countryCode: 'US' }) }),
    goldenCase({
      name: 'London clock change (Sunday 29 March), bookings at 00:00Z and 23:30Z the day before, clocks stored as instants',
      dayKey: LONDON_DST,
      todayKey: LONDON_DST,
      viewerId: 'u-admin',
      orgData: goldenOrgData({ warningDetection: SUNDAY_COVERED }),
      documents: edgeWorld,
    }),
    goldenCase({
      name: 'New York clock change (Sunday 8 March), clocks stored as instants',
      dayKey: NEW_YORK_DST,
      viewerId: 'u-admin',
      zone: 'America/New_York',
      orgData: goldenOrgData({ countryCode: 'US', warningDetection: SUNDAY_COVERED }),
      documents: edgeWorld,
    }),
    goldenCase({ name: 'the day after a scheduled working-hours change', dayKey: AFTER_CHANGE, viewerId: 'u-admin', orgData: scheduledChangeOrgData(), documents: edgeWorld }),
    goldenCase({ name: 'the day before a scheduled working-hours change', dayKey: BEFORE_CHANGE, viewerId: 'u-admin', orgData: scheduledChangeOrgData(), documents: edgeWorld }),
    goldenCase({ name: 'one person under ids in another letter case (1.120.0)', dayKey: CASE_DAY, todayKey: CASE_DAY, viewerId: 'u-admin', documents: letterCaseWorld }),
  ]
}

/**
 * The model as plain JSON for comparison: a `Date` becomes its ISO string, except the dates of the "Unknown job"
 * placeholder, which are the time the model was built (`new Date()`), so they are recorded as "<now>".
 */
export function goldenJson(value: unknown): unknown {
  return JSON.parse(
    JSON.stringify(value, function replacer(this: Record<string, unknown>, key: string, raw: unknown) {
      const own = this[key]
      if (own instanceof Date) {
        if (this.siteName === 'Unknown job' || (key !== 'date' && this.name === '' && this.id === '')) return '<now>'
        return Number.isNaN(own.getTime()) ? '<invalid>' : own.toISOString()
      }
      return raw
    })
  )
}
