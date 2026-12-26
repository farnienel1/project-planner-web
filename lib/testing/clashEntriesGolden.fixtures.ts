/**
 * P544: what the website's Warnings page works out for a double booking: each booking's row (`entries`), and the card
 * and the Dismiss question made from them. Run through the website's own functions. `clashEntriesGolden.json` was
 * recorded at 1.150.0, before the rows moved into `lib/canonical/clashCardEntries.ts`; `clashEntriesGolden.test.ts`
 * runs the same cases again and compares.
 */
import { createHash } from 'node:crypto'
import type { Booking, Operative, Project, User } from '../../types'
import { DEFAULT_PAYROLL_POLICY, organizationTimeZone, warningCard, type PayrollTimePolicyState } from '../canonical/index'
import { clashTimeText } from '../canonical/clashRows'
import { dayKey } from '../ios-parity/londonTime'
import { setActiveOrganizationTimeZone } from '../orgTime/activeOrganizationZone'
import { dateFromDayKeyInZone } from '../orgTime/zoneTime'
import { computeOperativeBookingClashWarnings } from '../scheduling/bookingClashUtils'
import type { ManagerSiteBooking } from '../scheduling/managerSiteBookingUtils'
import { computeManagerBookingClashWarnings } from '../warnings/managerClashWarnings'
import { managerClashDismissRequest, operativeClashDismissRequest } from '../warnings/warningDismissRequest'

const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value ?? null))

function random(seed: number) {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const int = (max: number) => Math.floor(next() * max)
  return { int, pick: <T>(list: readonly T[]) => list[int(list.length)] }
}
type Random = ReturnType<typeof random>

export const ZONES = [organizationTimeZone('GB'), 'America/New_York', 'Pacific/Auckland']
/** Both clock-change days of each zone, weekends, a New Year and ordinary days. */
const DAYS = ['2026-03-08', '2026-03-28', '2026-03-29', '2026-04-05', '2026-09-27', '2026-10-24', '2026-10-25', '2026-11-01', '2026-11-17', '2026-11-18', '2026-12-31', '2027-01-01']

const policy = (over: Record<string, unknown> = {}) => ({ ...DEFAULT_PAYROLL_POLICY, ...over })
export const WORKING_HOURS: Record<string, PayrollTimePolicyState | null> = {
  none: null,
  plain: { current: policy(), prior: null, effectiveFrom: null, scheduled: null },
  /** An early day, a long unpaid break, and a weekend day with its own window and break. */
  weekendWindow: {
    current: policy({
      standardDayStart: '06:30',
      standardDayEnd: '14:15',
      unpaidBreakMinutes: 45,
      breakWindowStart: '10:00',
      breakWindowEnd: '10:45',
      paidHoursDerived: true,
      saturday: { ...DEFAULT_PAYROLL_POLICY.saturday, mode: 'defined_window', definedWindowStart: '08:00', definedWindowEnd: '12:30', countsAsStandardHours: 7 },
    }) as never,
    prior: null,
    effectiveFrom: null,
    scheduled: null,
  },
  /** The working hours changed in the middle of the days used here, with another change waiting. */
  changed: {
    current: policy({ standardDayStart: '08:00', standardDayEnd: '17:15', paidHoursDerived: true }),
    prior: policy(),
    effectiveFrom: '2026-10-01',
    scheduled: { effectiveFrom: '2026-11-18', policy: policy({ standardDayStart: '05:45', standardDayEnd: '13:00' }) },
  },
}

const JOBS = [
  { id: 'P1', jobNumber: 'C123', siteName: 'Station Rd', jobType: 'CAT A', collection: 'projects' },
  { id: 'P2', jobNumber: 'C646', siteName: 'The & "Old" Mill', jobType: 'Small Works', collection: 'projects' },
  { id: 'S1', jobNumber: 'SW9', siteName: '', jobType: 'Small Works', collection: 'smallWorks' },
  { id: 'N1', jobNumber: '', siteName: 'No number yet', jobType: 'Small Works' },
] as unknown as Project[]

const OPERATIVES = [
  { id: 'O1', email: 'ann@x.com', firstName: 'Ann', lastName: 'Lee' },
  { id: 'O2', email: 'max@x.com', firstName: 'Max', lastName: 'Boss' },
] as unknown as Operative[]

const USERS = [
  { id: 'U1', email: 'ann@x.com', firstName: 'Ann', surname: 'Lee', isActive: true, role: { isManager: false, isOperativeMode: true }, permissions: { operativeMode: true } },
  { id: 'U2', email: 'max@x.com', firstName: 'Max', surname: 'Boss', isActive: true, role: { isManager: true }, permissions: { manager: true } },
  { id: 'U3', email: 'ada@x.com', firstName: 'Ada', surname: 'Min', isActive: true, role: { isAdmin: true }, permissions: { adminAccess: true } },
] as unknown as User[]

const CLOCKS: Array<[string | undefined, string | undefined]> = [
  [undefined, undefined], ['07:30', '16:00'], ['7:30', '9:15'], ['08:00', '15:15'], ['22:00', '06:00'], ['22:00', '02:30'], ['00:00', '23:30'],
  ['05:00', '08:30'], ['12:00', '12:30'], ['07:30:00', '10:00:00'], ['09:00', undefined], ['', ''], ['10:00', '10:00'], ['soon', '16:00'],
]
const SLOTS = ['FULL DAY', 'FULL_DAY', 'AM', 'PM', 'CUSTOM_HOURS', 'CUSTOM HOURS', 'CUSTOM', 'EVENING', 'OVERTIME']

export function labourBooking(id: string, operativeId: string, date: Date, over: Record<string, unknown> = {}): Booking {
  return { id, operativeId, projectId: 'P1', date, timeSlot: 'FULL DAY', status: 'Confirmed', bookedBy: 'A', ...over } as unknown as Booking
}
export function placeBooking(id: string, userId: string, date: Date, over: Record<string, unknown> = {}): ManagerSiteBooking {
  return { id, userId, date, timeSlot: 'FULL_DAY', locationType: 'office', ...over } as unknown as ManagerSiteBooking
}

type Scene = { zone: string; hours: string; bookings: Booking[]; places: ManagerSiteBooking[] }

const instant = (day: string, zone: string, r?: Random) => new Date(dateFromDayKeyInZone(day, zone).getTime() + (r ? r.pick([0, 0, 0, 9 * 3600_000]) : 0))

function randomScene(r: Random): Scene {
  const zone = r.pick(ZONES)
  const start = r.int(DAYS.length)
  const days = [DAYS[start], DAYS[start], DAYS[(start + 1) % DAYS.length]]
  const common = () => {
    const [workStartTime, workEndTime] = r.pick(CLOCKS)
    return {
      workStartTime,
      workEndTime,
      timeSlot: r.pick(SLOTS),
      isBreakRemoved: r.pick([true, false, undefined]),
      otMultiplierOverride: r.pick([undefined, undefined, 2, 1.25]),
    }
  }
  const bookings = Array.from({ length: 2 + r.int(5) }, (_, index) =>
    labourBooking(`${r.pick(['b', 'B'])}${index}`, r.pick(['O1', 'O1', 'U1', 'O2', 'U2']), instant(r.pick(days), zone, r), {
      ...common(),
      projectId: r.pick(['P1', 'P2', 'S1', 'N1', 'p1', 'gone']),
      status: r.pick(['Confirmed', 'Tentative', 'Confirmed', 'Cancelled']),
    })
  )
  const places = Array.from({ length: 1 + r.int(5) }, (_, index) =>
    placeBooking(`${r.pick(['m', 'M'])}${index}`, r.pick(['U2', 'U2', 'U3']), instant(r.pick(days), zone, r), {
      ...common(),
      locationType: r.pick(['project', 'small_work', 'office', 'working_from_home', 'site_survey', 'custom', 'elsewhere']),
      locationId: r.pick([undefined, 'P1', 'P2', 'S1', 'N1', 's1', 'gone']),
      customLocationName: r.pick([undefined, '', '  ', 'Yard', ' Client office ']),
    })
  )
  return { zone, hours: r.pick(Object.keys(WORKING_HOURS)), bookings, places }
}

const london = ZONES[0]
const on = (day: string) => instant(day, london)
export const PICKED: Record<string, Scene> = {
  'two jobs, clock times': { zone: london, hours: 'plain', places: [], bookings: [labourBooking('b1', 'O1', on('2026-11-17'), { workStartTime: '07:30', workEndTime: '14:45' }), labourBooking('b2', 'O1', on('2026-11-17'), { projectId: 'S1', workStartTime: '12:00', workEndTime: '16:00' })] },
  'no clock times': { zone: london, hours: 'plain', places: [], bookings: [labourBooking('b1', 'O1', on('2026-11-17')), labourBooking('b2', 'O1', on('2026-11-17'), { timeSlot: 'PM' })] },
  'a Saturday with its own window': { zone: london, hours: 'weekendWindow', places: [], bookings: [labourBooking('b1', 'O1', on('2026-10-24')), labourBooking('b2', 'O1', on('2026-10-24'), { workStartTime: '09:00', workEndTime: '13:00', timeSlot: 'CUSTOM_HOURS' })] },
  'an overnight booking and the next morning': { zone: london, hours: 'plain', places: [], bookings: [labourBooking('b1', 'O1', on('2026-11-17'), { workStartTime: '22:00', workEndTime: '06:00' }), labourBooking('b2', 'O1', on('2026-11-18'), { workStartTime: '05:00', workEndTime: '13:00' })] },
  'the clocks go back': { zone: london, hours: 'weekendWindow', places: [], bookings: [labourBooking('b1', 'O1', on('2026-10-25'), { workStartTime: '00:30', workEndTime: '03:00' }), labourBooking('b2', 'O1', on('2026-10-25'), { workStartTime: '02:00', workEndTime: '07:00' })] },
  'the clocks go forward': { zone: london, hours: 'plain', places: [], bookings: [labourBooking('b1', 'O1', on('2026-03-29'), { workStartTime: '00:30', workEndTime: '03:00' }), labourBooking('b2', 'O1', on('2026-03-29'), { workStartTime: '02:00', workEndTime: '07:00' })] },
  'a job that is gone, and an id in another letter case': { zone: london, hours: 'none', places: [], bookings: [labourBooking('b1', 'O1', on('2026-11-17'), { projectId: 'gone' }), labourBooking('b2', 'O1', on('2026-11-17'), { projectId: 'p1' }), labourBooking('b3', 'O1', on('2026-11-17'), { projectId: 'N1' })] },
  'every place a manager can be': {
    zone: london,
    hours: 'plain',
    bookings: [labourBooking('b1', 'O2', on('2026-11-17'), { workStartTime: '07:30', workEndTime: '16:00' })],
    places: [
      placeBooking('m1', 'U2', on('2026-11-17')),
      placeBooking('m2', 'U2', on('2026-11-17'), { locationType: 'working_from_home', timeSlot: 'AM' }),
      placeBooking('m3', 'U2', on('2026-11-17'), { locationType: 'site_survey' }),
      placeBooking('m4', 'U2', on('2026-11-17'), { locationType: 'custom', customLocationName: ' Yard ' }),
      placeBooking('m5', 'U2', on('2026-11-17'), { locationType: 'custom', customLocationName: ' ' }),
      placeBooking('m6', 'U2', on('2026-11-17'), { locationType: 'project', locationId: 'P1', timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '15:15' }),
      placeBooking('m7', 'U2', on('2026-11-17'), { locationType: 'small_work', locationId: 'S1' }),
      placeBooking('m8', 'U2', on('2026-11-17'), { locationType: 'small_work', locationId: 'gone' }),
      placeBooking('m9', 'U2', on('2026-11-17'), { locationType: 'project' }),
    ],
  },
  'an admin at the office twice': { zone: london, hours: 'plain', bookings: [], places: [placeBooking('m1', 'U3', on('2026-11-17')), placeBooking('m2', 'U3', on('2026-11-17'), { timeSlot: 'PM' })] },
  'the working hours changed': { zone: london, hours: 'changed', places: [], bookings: [labourBooking('b1', 'O1', on('2026-11-17')), labourBooking('b2', 'O1', on('2026-11-17'), { timeSlot: 'AM' }), labourBooking('b3', 'O1', on('2026-11-18')), labourBooking('b4', 'O1', on('2026-11-18'), { timeSlot: 'PM' })] },
}

export function runScene(scene: Scene) {
  setActiveOrganizationTimeZone(scene.zone)
  try {
    const state = WORKING_HOURS[scene.hours]
    const options = { users: USERS, payrollPolicyState: state, payrollPolicy: state?.current as never, timeZone: scene.zone }
    const operative = computeOperativeBookingClashWarnings(scene.bookings, OPERATIVES, JOBS, options)
    const manager = computeManagerBookingClashWarnings(scene.places, USERS, JOBS, { ...options, operativeBookings: scene.bookings, operatives: OPERATIVES })
    // Point 144 (1.188.0): the label of a booking without clock times is now its real times (`listsAndWords.test.ts`).
    // The word recorded before is put back here, so this record still proves that nothing else on a card changed.
    const stored = new Map<string, string>([
      ...scene.bookings.map((booking): [string, string] => [`operative ${booking.id}`, clashTimeText(booking, 'operative')]),
      ...scene.places.map((booking): [string, string] => [`manager ${booking.id}`, clashTimeText(booking, 'manager')]),
    ])
    for (const warning of [...operative, ...manager]) {
      for (const entry of warning.entries) entry.timeLabel = stored.get(`${entry.managerBookingId ? 'manager' : 'operative'} ${entry.bookingId}`)!
    }
    return plain({
      operative: operative.map((warning) => ({
        warning,
        card: warningCard({ kind: 'operativeClash', personName: warning.operativeName, dayKey: dayKey(warning.date, scene.zone), entries: warning.entries }),
        dismiss: operativeClashDismissRequest(warning, scene.zone),
      })),
      manager: manager.map((warning) => ({
        warning,
        card: warningCard({ kind: 'managerClash', personLevel: warning.personLevel, personName: warning.personName, dayKey: dayKey(warning.date, scene.zone), entries: warning.entries }),
        dismiss: managerClashDismissRequest(warning, scene.zone),
      })),
    })
  } finally {
    setActiveOrganizationTimeZone(null)
  }
}

export const RANDOM_SCENES = 1500
export function goldenRecord() {
  const picked = Object.fromEntries(Object.entries(PICKED).map(([name, scene]) => [name, runScene(scene)]))
  const r = random(544)
  let clashes = 0
  const batches: string[] = []
  let hash = createHash('sha256')
  for (let index = 1; index <= RANDOM_SCENES; index += 1) {
    const result = runScene(randomScene(r))
    clashes += result.operative.length + result.manager.length
    hash.update(JSON.stringify(result))
    // One hash per hundred scenes, so a difference names its hundred.
    if (index % 100 === 0) {
      batches.push(hash.digest('hex'))
      hash = createHash('sha256')
    }
  }
  return { picked, random: { scenes: RANDOM_SCENES, clashes, batches } }
}
