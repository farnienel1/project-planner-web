/**
 * Rulebook 1.183.0 §8 (fault 94, owner 24 Dec): Sam was a manager and is at operative level now. What the timesheet page
 * shows, signs and invoices in Sam's own session, beside what the line manager and an admin get, who read every booking.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Booking, Operative, Project, User } from '../../types/index.ts'
import type { ManagerSiteBooking } from '../scheduling/managerSiteBookingUtils.ts'
import { DEFAULT_PAYROLL_POLICY } from '../settings/organizationSettings.ts'
import { emptyTimesheetDraft, type TimesheetDraft } from './timesheetDraft.ts'
import { applyWeeklyReportOverride } from './weeklyReportOverride.ts'
import { collectTimesheetPayroll } from './timesheetPayrollCollector.ts'
import { draftBookingChanges, draftForFiguresWithRebuild, draftSignedBookingRecord, timesheetPersonIds } from './timesheetBookingChanges.ts'
import { draftTotalsShown } from './timesheetAdjustments.ts'
import { ownSheetManagerBookings, type StoredTimesheet } from './ownManagerDays.ts'
import { draftToFirestoreMap } from './timesheetStorage.ts'

const ZONE = 'Europe/London'
const WRITTEN = new Date('2026-12-10T08:00:00Z')
const SIGNED = new Date('2026-12-20T18:00:00Z')
const period = { start: new Date('2026-12-14T00:00:00Z'), end: new Date('2026-12-20T00:00:00Z') }
const at = (day: number) => new Date(`2026-12-${day}T08:00:00Z`)

const sam = {
  id: 'sam', email: 'sam@x.com', firstName: 'Sam', surname: 'Smith', organizationId: 'org', role: 'operative', passwordSet: true, policyAccepted: true,
  permissions: { operativeMode: true }, formerUserIds: ['sam-old'], isSuperAdmin: false, isActive: true, createdAt: WRITTEN, updatedAt: WRITTEN,
  dayRate: 200, employmentType: 'self_employed', assignedManagerUserId: 'mgr',
} as unknown as User
const users = [sam, { ...sam, id: 'mgr', email: 'mgr@x.com', formerUserIds: [], role: 'manager', permissions: { manager: true }, assignedManagerUserId: undefined } as unknown as User]
const operatives = [{ id: 'row', firstName: 'Sam', lastName: 'Smith', email: 'sam@x.com', startDate: WRITTEN, hourlyRate: 0, dayRate: 200, skills: [], qualifications: [], isActive: true, createdAt: WRITTEN, updatedAt: WRITTEN } as Operative]
const projects = [{ id: 'job', jobNumber: 'J-1', siteName: 'Site', startDate: WRITTEN, endDate: WRITTEN, jobType: 'CAT A', isLive: true, createdAt: WRITTEN, updatedAt: WRITTEN } as unknown as Project]
const labour = (id: string, day: number, updatedAt = WRITTEN) =>
  ({ id, operativeId: 'sam', projectId: 'job', date: at(day), timeSlot: 'FULL', bookedBy: 'x', status: 'Confirmed', createdAt: WRITTEN, updatedAt }) as unknown as Booking
const manager = (id: string, day: number, userId = 'sam', updatedAt = WRITTEN) =>
  ({ id, userId, date: at(day), timeSlot: 'FULL', locationType: 'office', status: 'Confirmed', createdAt: WRITTEN, updatedAt }) as unknown as ManagerSiteBooking

type World = { bookings: Booking[]; managers: ManagerSiteBooking[]; stored?: StoredTimesheet[] | null; openSheetId?: string | null }
const base = { operatives, projects, smallWorks: [], payrollPolicy: DEFAULT_PAYROLL_POLICY, timeZone: ZONE }
const linesOf = (world: World, managers: ManagerSiteBooking[]) =>
  collectTimesheetPayroll({ ...base, user: sam, bookings: world.bookings, managerSiteBookings: managers, periodStart: period.start, periodEnd: period.end }).lineItems
const changeOf = (draft: TimesheetDraft, world: World, managers = world.managers) =>
  draftBookingChanges({ draft, lines: linesOf(world, managers), bookings: world.bookings, managerSiteBookings: managers, timeZone: ZONE, personIds: timesheetPersonIds(sam, users, operatives), liveLoaded: true, selfSigned: false })
const total = (draft: TimesheetDraft, lines: ReturnType<typeof linesOf>, change: ReturnType<typeof changeOf>) =>
  draftTotalsShown({ managerHasSigned: Boolean(draft.managerSignedAt), lines, draft: draftForFiguresWithRebuild(draft, change, lines).draft, decided: Boolean(draft.managerSignedAt), reviewing: false, timesheetDays: null, timeZone: ZONE }).totals.total

/** The page in Sam's own session (`TimesheetPeriodPage`, mode 'mine'). */
function own(draft: TimesheetDraft, world: World) {
  const change = changeOf(draft, world)
  const shown = ownSheetManagerBookings({
    personId: 'sam', draft, waitingForPerson: change.waitingFor === 'person', stored: world.stored === undefined ? [] : world.stored,
    openSheetId: world.openSheetId ?? null, managerSiteBookings: world.managers,
  })
  const lines = linesOf(world, shown)
  return { shown, lines, days: lines.map((line) => line.id).sort(), waitingFor: change.waitingFor, changed: change.changed, total: total(draft, lines, change) }
}
/** The same page for the line manager or an admin: every booking, as in 1.179.0. */
function reviewer(draft: TimesheetDraft, world: World) {
  const change = changeOf(draft, world)
  const lines = linesOf(world, world.managers)
  return { days: lines.map((line) => line.id).sort(), waitingFor: change.waitingFor, total: total(draft, lines, change) }
}
const sign = (draft: TimesheetDraft, world: World, managers: ManagerSiteBooking[], when = SIGNED): TimesheetDraft => ({
  ...draft, operativeSignedAt: when, operativeSignedByName: 'Sam Smith', operativeSignatureImageBase64: 'x',
  operativeSignedBookings: draftSignedBookingRecord({ lines: linesOf(world, managers), bookings: world.bookings, managerSiteBookings: managers, timeZone: ZONE }),
  operativeSignedBookingsAt: when, operativeSignedBookingsSignedAt: when,
})
const signOff = (draft: TimesheetDraft, world: World, managers = world.managers): TimesheetDraft =>
  applyWeeklyReportOverride({
    ...base, draft: { ...draft, managerSignedAt: new Date(SIGNED.getTime() + 3_600_000), managerSignedByName: 'Mo', managerSignedByUserId: 'mgr', managerSignatureImageBase64: 'x' },
    signing: { action: 'counterSign', bookingsReopened: false }, user: sam, users, weekStart: period.start, weekEnd: period.end, bookings: world.bookings, managerSiteBookings: managers,
  } as never)
const normal = (...ids: string[]) => ids.map((id) => `${id}-normal`).sort()

const world: World = { bookings: [labour('b1', 16), labour('b2', 17)], managers: [manager('m1', 14), manager('m2', 15)] }

test('fault 94: the days booked while Sam was a manager are on the sheet Sam signs, and the line manager sees the same', () => {
  const before = own(emptyTimesheetDraft(), { ...world, managers: [] })
  assert.deepEqual([before.days, before.total], [normal('op-b1', 'op-b2'), 400], 'what Sam saw before')
  const now = own(emptyTimesheetDraft(), world)
  assert.deepEqual([now.days, now.total], [normal('mgr-m1', 'mgr-m2', 'op-b1', 'op-b2'), 800])
  const signed = sign(emptyTimesheetDraft(), world, now.shown)
  for (const view of [own(signed, world), reviewer(signed, world)]) assert.deepEqual([view.days, view.total, view.waitingFor], [now.days, 800, null])
  const off = signOff(signed, world)
  for (const view of [own(off, world), reviewer(off, world)]) assert.deepEqual([view.total, view.waitingFor], [800, null])
})

test('signed before 1.183.0 without those days: Sam’s sheet keeps its days and amount until Sam signs again', () => {
  const signed = sign(emptyTimesheetDraft(), world, [])
  const kept = own(signed, world)
  assert.deepEqual([kept.days, kept.total, kept.changed], [normal('op-b1', 'op-b2'), 400, false])
  // A sheet from before the record of bookings was kept.
  const older = own({ ...signed, operativeSignedBookings: null, operativeSignedBookingsAt: null, operativeSignedBookingsSignedAt: null } as TimesheetDraft, world)
  assert.deepEqual([older.days, older.total, older.waitingFor], [normal('op-b1', 'op-b2'), 400, null])
  // Signed off from the bookings the line manager reads, as before: the copy decides, for everybody.
  const off = signOff(signed, world)
  assert.equal(own(off, world).total, reviewer(off, world).total)
  for (const exported of [signOff(signed, world, []), { ...signOff(signed, world, []), exportedAt: new Date('2026-12-21T09:00:00Z') }]) {
    const view = own(exported, world)
    assert.deepEqual([view.days, view.total, view.waitingFor], [normal('op-b1', 'op-b2'), 400, null])
  }
  // A labour booking changes afterwards: back with Sam, who now sees every day before signing again.
  const later = { ...world, bookings: [labour('b1', 16), labour('b2', 18, new Date('2026-12-20T20:00:00Z'))] }
  const again = own(signed, later)
  assert.deepEqual([again.waitingFor, again.days, again.total], ['person', normal('mgr-m1', 'mgr-m2', 'op-b1', 'op-b2'), 800])
  assert.equal(reviewer(signed, later).waitingFor, 'person')
})

test('signed with those days while Sam was still a manager: it reads as signed, not as changed', () => {
  const both = { ...world, managers: [manager('m1', 14), manager('o1', 15, 'sam-old')] }
  const signed = sign(emptyTimesheetDraft(), both, both.managers)
  // Before: none of the manager bookings reached Sam's session, so the sheet asked to be signed again.
  assert.equal(changeOf(signed, both, []).waitingFor, 'person')
  const now = own(signed, both)
  assert.deepEqual([now.days, now.total, now.waitingFor], [normal('mgr-m1', 'mgr-o1', 'op-b1', 'op-b2'), 800, null])
  // One of them is taken away: back with Sam, as the line manager reads it.
  const gone = { ...both, managers: [manager('m1', 14)] }
  assert.deepEqual([own(signed, gone).waitingFor, reviewer(signed, gone).waitingFor], ['person', 'person'])
})

test('no day twice: a day on another signed sheet, on a sheet somebody else made, or under an id from before', () => {
  const stored = (id: string, draft: TimesheetDraft): StoredTimesheet => ({ id, data: draftToFirestoreMap(draft) as Record<string, unknown> })
  const other = signOff(sign(emptyTimesheetDraft(), world, []), world, [manager('m1', 14)])
  // The other sheet: another pay run window that shares a day, signed off by the line manager.
  const view = own(emptyTimesheetDraft(), { ...world, stored: [stored('timesheet_sam_1', other)], openSheetId: 'timesheet_sam_2' })
  assert.deepEqual([view.days, view.total], [normal('mgr-m2', 'op-b1', 'op-b2'), 600])
  // The open sheet's own earlier version is not another sheet: a revision keeps every day of the one it corrects.
  const revision = own(emptyTimesheetDraft(), { ...world, stored: [stored('timesheet_sam_1', other), stored('timesheet_sam_1_rev1', emptyTimesheetDraft())], openSheetId: 'timesheet_sam_1' })
  assert.deepEqual(revision.days, normal('mgr-m1', 'mgr-m2', 'op-b1', 'op-b2'))
  // Sam may not read the sheets of the earlier login: a day under that id is not added to this one.
  assert.deepEqual(own(emptyTimesheetDraft(), { ...world, managers: [manager('m1', 14), manager('o1', 15, 'sam-old')] }).days, normal('mgr-m1', 'op-b1', 'op-b2'))
  // The other sheets could not be read: as in 1.179.0, and Sam can still sign.
  assert.deepEqual(own(emptyTimesheetDraft(), { ...world, stored: null }).days, normal('op-b1', 'op-b2'))
})

test('somebody who was never a manager: the same lines and total, signed or not', () => {
  const plain = { ...world, managers: [] }
  for (const draft of [emptyTimesheetDraft(), sign(emptyTimesheetDraft(), plain, []), signOff(sign(emptyTimesheetDraft(), plain, []), plain)]) {
    const [mine, theirs] = [own(draft, plain), reviewer(draft, plain)]
    assert.deepEqual([mine.days, mine.total, mine.waitingFor], [theirs.days, theirs.total, theirs.waitingFor])
    assert.equal(mine.total, 400)
  }
})
