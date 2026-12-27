import { test } from 'node:test'
import assert from 'node:assert/strict'
import { UserRole, type Booking, type Operative, type Project, type User } from '../../types/index.ts'
import type { ManagerSiteBooking } from './managerSiteBookingUtils.ts'
import { buildDraftPersonDayStates } from './draftProjectBooking.ts'
import type { ScheduleDateSlot } from './scheduleUtils.ts'
import type { SchedulablePerson } from './scheduleRosterUtils.ts'

const DAY = new Date('2026-09-22T12:00:00+01:00')

function perms(partial: Partial<User['permissions']> = {}): User['permissions'] {
  return {
    adminAccess: false,
    manager: false,
    operatives: false,
    skills: false,
    qualifications: false,
    materials: true,
    projects: true,
    smallWorks: true,
    operativeMode: false,
    annualLeaveSelfBook: false,
    weeklyReports: false,
    dailyOverview: true,
    subContractors: false,
    siteAudit: true,
    wholesalersOrderHistory: true,
    ...partial,
  }
}

function user(partial: Partial<User> & { id: string; email: string }): User {
  return {
    firstName: 'Ada',
    surname: 'Admin',
    organizationId: 'org',
    role: UserRole.ADMIN,
    isActive: true,
    passwordSet: true,
    isSuperAdmin: false,
    policyAccepted: true,
    permissions: perms({ adminAccess: true, manager: true }),
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...partial,
  } as User
}

function operative(partial: Partial<Operative> & { id: string; email: string }): Operative {
  return {
    firstName: 'Ada',
    lastName: 'Admin',
    phone: '',
    startDate: new Date('2026-01-01T00:00:00Z'),
    hourlyRate: 20,
    skills: [],
    qualifications: [],
    isActive: true,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    organizationId: 'org',
    ...partial,
  } as Operative
}

function project(id: string, jobNumber: string): Project {
  return {
    id,
    jobNumber,
    siteName: `${jobNumber} site`,
    addressLine1: '1 High St',
    townCity: 'London',
    postcode: 'W1',
    client: { id: 'c1', name: 'Client', createdAt: DAY, updatedAt: DAY },
    startDate: DAY,
    endDate: DAY,
    jobType: 'project',
    manager: { name: 'Ada', email: 'ada@site.test' },
    isLive: true,
    createdAt: DAY,
    updatedAt: DAY,
    organizationId: 'org',
  } as Project
}

function slot(): ScheduleDateSlot {
  return { date: DAY, slot: 'FULL DAY' }
}

test('selecting an operative already booked as a manager on another job is clash_pending', () => {
  const admin = user({ id: 'U-ADMIN', email: 'ada@site.test' })
  const op = operative({ id: 'OP-ADMIN', email: 'ada@site.test' })
  const person: SchedulablePerson = {
    id: op.id,
    kind: 'operative',
    name: 'Ada Admin',
    email: admin.email,
    badge: 'Admin',
  }
  const managerBooking: ManagerSiteBooking = {
    id: 'MSB-1',
    userId: admin.id,
    date: DAY,
    timeSlot: 'FULL DAY',
    locationType: 'project',
    locationId: 'P-OTHER',
    createdAt: DAY,
    updatedAt: DAY,
  }

  const draft = buildDraftPersonDayStates({
    person,
    slots: [slot()],
    bookings: [],
    managerSiteBookings: [managerBooking],
    operatives: [op],
    users: [admin],
    projects: [project('P-THIS', 'C100'), project('P-OTHER', 'C200')],
    currentProjectId: 'P-THIS',
  })

  assert.equal(Object.values(draft.dayStates)[0], 'clash_pending')
})

test('selecting a manager already booked as an operative on another job is clash_pending', () => {
  const admin = user({ id: 'U-ADMIN', email: 'ada@site.test' })
  const op = operative({ id: 'OP-ADMIN', email: 'ada@site.test' })
  const person: SchedulablePerson = {
    id: admin.id,
    kind: 'manager',
    name: 'Ada Admin',
    email: admin.email,
    badge: 'Admin',
  }
  const existing: Booking = {
    id: 'B-1',
    operativeId: op.id,
    projectId: 'P-OTHER',
    date: DAY,
    timeSlot: 'FULL DAY',
    bookedBy: 'admin',
    status: 'Confirmed',
    createdAt: DAY,
    updatedAt: DAY,
  }

  const draft = buildDraftPersonDayStates({
    person,
    slots: [slot()],
    bookings: [existing],
    managerSiteBookings: [],
    operatives: [op],
    users: [admin],
    projects: [project('P-THIS', 'C100'), project('P-OTHER', 'C200')],
    currentProjectId: 'P-THIS',
  })

  assert.equal(Object.values(draft.dayStates)[0], 'clash_pending')
})

test('same-project existing manager booking still warns instead of silently doubling', () => {
  const admin = user({ id: 'U-ADMIN', email: 'ada@site.test' })
  const person: SchedulablePerson = {
    id: admin.id,
    kind: 'manager',
    name: 'Ada Admin',
    email: admin.email,
    badge: 'Admin',
  }
  const managerBooking: ManagerSiteBooking = {
    id: 'MSB-1',
    userId: admin.id,
    date: DAY,
    timeSlot: 'FULL DAY',
    locationType: 'project',
    locationId: 'P-THIS',
    createdAt: DAY,
    updatedAt: DAY,
  }

  const draft = buildDraftPersonDayStates({
    person,
    slots: [slot()],
    bookings: [],
    managerSiteBookings: [managerBooking],
    operatives: [],
    users: [admin],
    projects: [project('P-THIS', 'C100')],
    currentProjectId: 'P-THIS',
  })

  assert.equal(Object.values(draft.dayStates)[0], 'clash_pending')
})

test('a free person stays free when they have no overlapping bookings', () => {
  const op = operative({ id: 'OP-1', email: 'op@site.test' })
  const person: SchedulablePerson = {
    id: op.id,
    kind: 'operative',
    name: 'Pat Op',
    email: op.email,
    badge: 'Operative',
  }

  const draft = buildDraftPersonDayStates({
    person,
    slots: [slot()],
    bookings: [],
    managerSiteBookings: [],
    operatives: [op],
    users: [],
    projects: [project('P-THIS', 'C100')],
    currentProjectId: 'P-THIS',
  })

  assert.equal(Object.values(draft.dayStates)[0], 'free')
})

test('carryDayDecisions keeps ✓ / ✕ on days still in the request and still clashing; new days start fresh', async () => {
  const { carryDayDecisions, draftPersonStillListed } = await import('./draftProjectBooking.ts')
  const base = { personId: 'P', kind: 'operative' as const, name: 'P', email: '', badge: '', clashByDay: {}, leaveByDay: {} }
  const previous = { ...base, dayStates: { '2026-11-02': 'clash_accepted' as const, '2026-11-03': 'removed' as const, '2026-11-04': 'clash_accepted' as const } }
  const rebuilt = { ...base, dayStates: { '2026-11-02': 'clash_pending' as const, '2026-11-03': 'clash_pending' as const, '2026-11-04': 'free' as const, '2026-11-05': 'clash_pending' as const } }
  const carried = carryDayDecisions(previous, rebuilt)
  assert.deepEqual(carried.dayStates, {
    '2026-11-02': 'clash_accepted',
    '2026-11-03': 'removed',
    '2026-11-04': 'free',
    '2026-11-05': 'clash_pending',
  })
  // A person whose only days wait for ✓ / ✕ stays listed after a date change.
  assert.equal(draftPersonStillListed({ ...base, dayStates: { '2026-11-05': 'clash_pending' } }), true)
  assert.equal(draftPersonStillListed({ ...base, dayStates: { '2026-11-05': 'removed' } }), false)
})

// Rulebook 1.41.0 §5: Replace in the Schedule wizard.
test('1.41.0 replaceDayClash books the day and keeps the bookings to replace; ✓ or ✕ afterwards clears them', async () => {
  const mod = await import('./draftProjectBooking')
  const person = {
    personId: 'p1',
    kind: 'operative' as const,
    name: 'P',
    email: '',
    badge: 'Op',
    dayStates: { '2026-11-12': 'clash_pending' as const },
    clashByDay: {},
  }
  const refs = [{ collection: 'bookings' as const, bookingId: 'OLD1' }]
  const replaced = mod.replaceDayClash(person, '2026-11-12', refs)
  assert.equal(replaced.dayStates['2026-11-12'], 'clash_replace')
  assert.deepEqual(replaced.replaceByDay?.['2026-11-12'], refs)
  assert.equal(mod.personHasBookableDays(replaced), true)
  assert.equal(mod.dayStateBooks('clash_replace'), true)
  assert.equal(mod.acceptDayClash(replaced, '2026-11-12').replaceByDay?.['2026-11-12'], undefined)
  assert.equal(mod.removeDayFromPerson(replaced, '2026-11-12').replaceByDay?.['2026-11-12'], undefined)
  assert.equal(mod.replaceDayClash(person, '2026-11-12', []), person, 'nothing to replace changes nothing')
})

test('1.41.0 carryDayDecisions keeps a Replace only while the day clashes with exactly those bookings', async () => {
  const mod = await import('./draftProjectBooking')
  const clash = (id: string) => ({
    operativeId: 'p1', operativeName: 'P', date: new Date(), newTimeSlot: 'FULL DAY', existingBookingId: id,
    existingProjectId: 'J', existingTimeSlot: 'FULL DAY', existingProjectLabel: 'J',
  })
  const previous = {
    personId: 'p1', kind: 'operative' as const, name: 'P', email: '', badge: 'Op',
    dayStates: { d: 'clash_replace' as const }, clashByDay: { d: [clash('OLD1')] },
    replaceByDay: { d: [{ collection: 'bookings' as const, bookingId: 'OLD1' }] },
  }
  const same = { ...previous, dayStates: { d: 'clash_pending' as const }, replaceByDay: undefined }
  assert.equal(mod.carryDayDecisions(previous, same).dayStates.d, 'clash_replace')
  const other = { ...same, clashByDay: { d: [clash('OLD1'), clash('OLD2')] } }
  assert.equal(mod.carryDayDecisions(previous, other).dayStates.d, 'clash_pending', 'a new overlapping booking asks again')
})

const heldClash = (id: string) => ({
  operativeId: 'p1', operativeName: 'P', date: new Date(), newTimeSlot: 'FULL DAY', existingBookingId: id,
  existingProjectId: 'J', existingTimeSlot: 'FULL DAY', existingProjectLabel: 'J',
})
const picked = { personId: 'p1', kind: 'operative' as const, name: 'P', email: '', badge: 'Op' }

test('bookings that change while the form is open: a new clash asks, answers stay', async () => {
  const { carryDayDecisionsOverNewBookings } = await import('./draftProjectBooking')
  const free = { ...picked, dayStates: { a: 'free' as const, b: 'free' as const }, clashByDay: {} }
  const booked = { ...picked, dayStates: { a: 'clash_pending' as const, b: 'free' as const }, clashByDay: { a: [heldClash('NEW')] } }
  assert.deepEqual(carryDayDecisionsOverNewBookings(free, booked).dayStates, { a: 'clash_pending', b: 'free' }, 'a colleague booked them meanwhile')

  const answered = { ...booked, dayStates: { a: 'clash_accepted' as const, b: 'removed' as const } }
  assert.deepEqual(carryDayDecisionsOverNewBookings(answered, booked).dayStates, { a: 'clash_accepted', b: 'removed' }, 'asked and answered once')
  const second = { ...booked, clashByDay: { a: [heldClash('new'), heldClash('OTHER')] } }
  assert.equal(carryDayDecisionsOverNewBookings(answered, second).dayStates.a, 'clash_pending', 'another booking nobody was asked about')
  const gone = { ...free }
  assert.deepEqual(carryDayDecisionsOverNewBookings(answered, gone).dayStates, { a: 'free', b: 'removed' })
})

test("a ✓ comes back when a booking that was there for a moment goes again: this form's own, refused by the server", async () => {
  const { acceptDayClash, removeDayFromPerson, carryDayDecisionsOverNewBookings: carry } = await import('./draftProjectBooking')
  const read = (...ids: string[]) => ({ ...picked, dayStates: { a: ids.length ? ('clash_pending' as const) : ('free' as const) }, clashByDay: ids.length ? { a: ids.map(heldClash) } : {} })
  const waits = carry(acceptDayClash(read('A'), 'a'), read('A', 'OWN'))
  assert.equal(waits.dayStates.a, 'clash_pending')
  assert.equal(carry(waits, read('a')).dayStates.a, 'clash_accepted', 'nothing left that nobody was asked about')
  assert.equal(carry(carry(waits, read('A', 'OWN')), read('A')).dayStates.a, 'clash_accepted', 'also when it was read twice')
  assert.equal(carry(waits, read('A', 'OTHER')).dayStates.a, 'clash_pending')
  assert.equal(carry(waits, read()).dayStates.a, 'free')
  assert.equal(carry(acceptDayClash(waits, 'a'), read('A', 'OWN')).dayStates.a, 'clash_accepted', 'asked again and answered')
  assert.equal(carry(removeDayFromPerson(waits, 'a'), read('A')).dayStates.a, 'removed')
  assert.equal(carry(read('A', 'OWN'), read('A')).dayStates.a, 'clash_pending', 'never answered')
})

test("a day this page has just saved is no question, somebody else's booking on another day is", async () => {
  const { savedDaysAreDone, allDraftPeopleResolved } = await import('./draftProjectBooking')
  const rebuilt = {
    ...picked,
    dayStates: { a: 'clash_pending' as const, b: 'clash_pending' as const },
    clashByDay: { a: [heldClash('MINE')], b: [heldClash('THEIRS')] },
  }
  const done = savedDaysAreDone(rebuilt, ['a'])
  assert.deepEqual([done.dayStates, Object.keys(done.clashByDay)], [{ a: 'free', b: 'clash_pending' }, ['b']])
  assert.equal(allDraftPeopleResolved([savedDaysAreDone(rebuilt, ['a', 'b'])]), true)
  assert.equal(savedDaysAreDone(rebuilt, []), rebuilt)
})

test('a past day waits for its bookings; a day already loaded, a failed read and no company do not', async () => {
  const { bookingHistoryWaits } = await import('../stores/useBookingHistory')
  const from = (fromDayKey: string | null, fullHistory = false) => ({ coverage: { organizationId: 'org', fullHistory, fromDayKey }, error: null })
  assert.equal(bookingHistoryWaits(from('2026-11-01'), 'org', '2026-10-05'), true, 'before the loaded list')
  assert.equal(bookingHistoryWaits({ coverage: null, error: null }, 'org', '2026-10-05'), true, 'asked for, not answered yet')
  assert.equal(bookingHistoryWaits(from('2026-10-05'), 'org', '2026-10-05'), false)
  assert.equal(bookingHistoryWaits(from(null, true), 'org', '2020-01-01'), false)
  assert.equal(bookingHistoryWaits(from('2026-10-01'), 'other', '2026-10-05'), true, "another company's list is no answer")
  assert.equal(bookingHistoryWaits({ coverage: null, error: 'Failed to load bookings' }, 'org', '2026-10-05'), false, 'never stuck')
  assert.equal(bookingHistoryWaits(from('2026-11-01'), '', '2026-10-05'), false)
})

test('both booking forms ask again when bookings change and wait for a past day', async () => {
  const { readFileSync } = await import('node:fs')
  const form = readFileSync(new URL('../../components/projects/scheduling/ScheduleOperativeForm.tsx', import.meta.url), 'utf8')
  assert.match(form, /const bookingsWaiting = useBookingHistoryFrom\(organization\?\.id, /)
  assert.equal(form.match(/&& !multiBlocked && !bookingsWaiting/g)?.length, 2, 'Review and Confirm both wait')
  assert.match(form, /!saving && \(draftsBuiltFor\.bookings !== bookings \|\| draftsBuiltFor\.managerSiteBookings !== managerSiteBookings\)/)
  assert.match(form, /carryDayDecisionsOverNewBookings\(draft, rebuildDraftPerson\(draft, slotsList\)\)/)
  assert.match(form, /return savedDaysAreDone\(rebuilt, /)
  const bookLabour = readFileSync(new URL('../../components/book-labour/BookLabourFlowScreen.tsx', import.meta.url), 'utf8')
  assert.match(bookLabour, /const bookingsWaiting = useBookingHistoryFrom\(organization\?\.id, day\)/)
  assert.equal(bookLabour.match(/ && !bookingsWaiting, error/g)?.length, 2)
})
