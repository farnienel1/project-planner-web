import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clientCreateDocument } from '../canonical/clients.ts'
import { worksListSearch as searchWorks } from '../canonical/worksCards.ts'
import { buildDailyOverview, estimatedPaidHours } from '../daily-overview/buildDailyOverview.ts'
import { isStandardWorkingWeekday } from '../canonical/index.ts'
import { isoWeekdayInZone } from '../orgTime/zoneTime.ts'
import type { Booking, HolidayBooking, Project, User } from '../../types/index.ts'
import { UserRole } from '../../types/index.ts'

test('a new client stores empty strings and the upper-case id like iOS saveClient (clientCreateDocument)', () => {
  const created = clientCreateDocument(
    { name: 'Acme' },
    { id: 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA', organizationId: 'org1', createdAtMs: Date.parse('2026-01-01T00:00:00Z') }
  )
  assert.ok(created.ok)
  const payload = created.set
  assert.equal(payload.id, 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA')
  assert.equal(payload.name, 'Acme')
  assert.equal(payload.email, '')
  assert.equal(payload.phone, '')
  assert.equal(payload.address, '')
  assert.equal(payload.contactPerson, '')
})

test('searchWorks matches job number, site, address and client', () => {
  const p = {
    id: '1',
    jobNumber: 'J-100',
    siteName: 'Riverside',
    addressLine1: '1 High St',
    addressLine2: '',
    townCity: 'London',
    postcode: 'E1 1AA',
    client: { id: 'c', name: 'Acme Ltd' },
  } as Project
  assert.equal(searchWorks([p], 'high').length, 1)
  assert.equal(searchWorks([p], 'acme').length, 1)
  assert.equal(searchWorks([p], 'zzz').length, 0)
})

function user(partial: Partial<User> & { id: string; email: string }): User {
  return {
    firstName: 'Ada',
    surname: 'Lovelace',
    organizationId: 'org',
    role: UserRole.OPERATIVE,
    isActive: true,
    passwordSet: true,
    isSuperAdmin: false,
    policyAccepted: true,
    permissions: {
      adminAccess: false,
      manager: false,
      operatives: false,
      skills: false,
      qualifications: false,
      materials: true,
      projects: true,
      smallWorks: true,
      operativeMode: true,
      annualLeaveSelfBook: false,
      weeklyReports: false,
      dailyOverview: true,
      subContractors: false,
      siteAudit: true,
      wholesalersOrderHistory: true,
    },
    createdAt: new Date(),
    updatedAt: new Date(),
    ...partial,
  } as User
}

test('estimatedPaidHours uses named slots ahead of leftover custom clock times', () => {
  assert.equal(estimatedPaidHours({ workStartTime: '08:00', workEndTime: '12:00' }), 4)
  assert.equal(estimatedPaidHours({ timeSlot: 'FULL DAY' }), 8)
  assert.equal(estimatedPaidHours({ timeSlot: 'AM' }), 4)
  assert.equal(
    estimatedPaidHours({ timeSlot: 'AM', workStartTime: '07:30', workEndTime: '16:00' }),
    4
  )
})

test('buildDailyOverview groups jobs and weekday unbooked labour', () => {
  const day = new Date('2026-09-16T12:00:00Z')
  assert.equal(isStandardWorkingWeekday(isoWeekdayInZone(day, 'Europe/London')), true)
  const project = {
    id: 'P1',
    jobNumber: 'J1',
    siteName: 'Alpha',
    jobType: 'CAT A',
    client: { id: 'c', name: 'Acme' },
    addressLine1: '',
    townCity: '',
    postcode: '',
    startDate: day,
    endDate: day,
    isLive: true,
    manager: { name: 'Custom', email: '' },
    createdAt: day,
    updatedAt: day,
  } as Project
  const booking: Booking = {
    id: 'B1',
    operativeId: 'OP1',
    projectId: 'P1',
    date: day,
    timeSlot: 'FULL DAY',
    bookedBy: 'Ada',
    status: 'Confirmed',
    createdAt: day,
    updatedAt: day,
  }
  const model = buildDailyOverview({
    day,
    today: day,
    projects: [project],
    bookings: [booking],
    managerBookings: [],
    holidays: [] as HolidayBooking[],
    users: [
      user({ id: 'U1', email: 'ada@x.com', firstName: 'Ada', surname: 'Booked' }),
      user({ id: 'U2', email: 'bob@x.com', firstName: 'Bob', surname: 'Free' }),
      user({ id: 'U3', email: 'pat@x.com', firstName: 'Pat', surname: 'Pending', passwordSet: false }),
    ],
    operatives: [
      {
        id: 'OP1',
        firstName: 'Ada',
        lastName: 'Booked',
        email: 'ada@x.com',
        startDate: day,
        hourlyRate: 0,
        skills: [],
        qualifications: [],
        isActive: true,
        createdAt: day,
        updatedAt: day,
      },
      {
        id: 'OP2',
        firstName: 'Robert',
        lastName: 'Roster',
        email: 'bob@x.com',
        startDate: day,
        hourlyRate: 0,
        skills: [],
        qualifications: [],
        isActive: true,
        createdAt: day,
        updatedAt: day,
      },
    ],
  })
  assert.equal(model.jobsCount, 1)
  assert.equal(model.projectCards[0].project.siteName, 'Alpha')
  assert.equal(model.projectCards[0].people.length, 1)
  assert.equal(model.projectCards[0].people[0].name, 'Ada Booked')
  assert.ok(model.unbookedNames.some((n) => n.startsWith('Bob Free')))
  assert.equal(
    model.unbookedNames.some((n) => n.includes('Robert') || n.includes('Pat')),
    false
  )
  assert.equal(model.empty, false)
})

test('buildDailyOverview weekend unbooked follows warningDetection and skips excluded users', () => {
  const saturday = new Date('2026-10-17T12:00:00Z')
  assert.equal(isStandardWorkingWeekday(isoWeekdayInZone(saturday, 'Europe/London')), false)
  const users = [
    user({ id: 'U-SAM', email: 'sam@x.com', firstName: 'Sam', surname: 'Site' }),
    user({ id: 'U-EX', email: 'ex@x.com', firstName: 'Excluded', surname: 'User' }),
  ]
  const emptyDay = {
    day: saturday,
    today: saturday,
    projects: [] as Project[],
    bookings: [] as Booking[],
    managerBookings: [],
    holidays: [] as HolidayBooking[],
    users,
    operatives: [],
  }
  const toggleOff = buildDailyOverview(emptyDay)
  assert.equal(toggleOff.unbookedCount, 0)
  assert.deepEqual(toggleOff.unbookedNames, [])

  const toggleOn = buildDailyOverview({
    ...emptyDay,
    includeWeekendsForUnbookedLabour: true,
  })
  assert.equal(toggleOn.unbookedCount, 2)
  assert.ok(toggleOn.unbookedNames.some((name) => name.startsWith('Sam Site')))
  assert.ok(toggleOn.unbookedNames.some((name) => name.startsWith('Excluded User')))

  const excluded = buildDailyOverview({
    ...emptyDay,
    includeWeekendsForUnbookedLabour: true,
    excludedUserIdsFromUnbookedWarnings: ['U-EX'],
  })
  assert.equal(excluded.unbookedCount, 1)
  assert.ok(excluded.unbookedNames.some((name) => name.startsWith('Sam Site')))
  assert.equal(
    excluded.unbookedNames.some((name) => name.includes('Excluded')),
    false
  )
})

test('buildDailyOverview isWeekday is the organisation-zone working week, not London', () => {
  // Friday 22:00 in London is already Saturday 11:00 in Auckland.
  const instant = new Date('2026-10-16T22:00:00Z')
  const base = { day: instant, today: instant, projects: [] as Project[], bookings: [] as Booking[], managerBookings: [], holidays: [] as HolidayBooking[], users: [] as User[], operatives: [] }
  assert.equal(buildDailyOverview({ ...base, timeZone: 'Europe/London' }).isWeekday, true)
  assert.equal(buildDailyOverview({ ...base, timeZone: 'Pacific/Auckland' }).isWeekday, false)
})

test('buildDailyOverview does not double-count the same booking id', () => {
  const day = new Date('2026-09-16T12:00:00Z')
  const project = {
    id: 'P1',
    jobNumber: 'J1',
    siteName: 'Alpha',
    jobType: 'CAT A',
    client: { id: 'c', name: 'Acme' },
    addressLine1: '',
    townCity: '',
    postcode: '',
    startDate: day,
    endDate: day,
    isLive: true,
    manager: { name: 'Custom', email: '' },
    createdAt: day,
    updatedAt: day,
  } as Project
  const booking: Booking = {
    id: 'B1',
    operativeId: 'OP1',
    projectId: 'P1',
    date: day,
    timeSlot: 'CUSTOM_HOURS',
    workStartTime: '07:30',
    workEndTime: '16:00',
    bookedBy: 'Ada',
    status: 'Confirmed',
    createdAt: day,
    updatedAt: day,
  }
  const model = buildDailyOverview({
    day,
    today: day,
    projects: [project],
    bookings: [booking, { ...booking }],
    managerBookings: [],
    holidays: [] as HolidayBooking[],
    users: [user({ id: 'U1', email: 'ada@x.com', firstName: 'Ada', surname: 'Booked' })],
    operatives: [
      {
        id: 'OP1',
        firstName: 'Ada',
        lastName: 'Booked',
        email: 'ada@x.com',
        startDate: day,
        hourlyRate: 0,
        skills: [],
        qualifications: [],
        isActive: true,
        createdAt: day,
        updatedAt: day,
      },
    ],
  })
  assert.equal(model.projectCards[0].people[0].hours, 8)
  assert.equal(model.labourHours, 8)
})

test('buildDailyOverview lists people even when the job document is missing', () => {
  const day = new Date('2026-09-16T12:00:00Z')
  const booking: Booking = {
    id: 'B2',
    operativeId: 'OP1',
    projectId: 'MISSING',
    date: new Date('2026-09-16T00:00:00Z'),
    timeSlot: 'AM',
    bookedBy: '',
    status: 'Tentative',
    createdAt: day,
    updatedAt: day,
  }
  const model = buildDailyOverview({
    day,
    today: day,
    projects: [],
    bookings: [booking],
    managerBookings: [],
    holidays: [] as HolidayBooking[],
    users: [],
    operatives: [
      {
        id: 'OP1',
        firstName: 'Sam',
        lastName: 'Site',
        email: 'sam@x.com',
        startDate: day,
        hourlyRate: 0,
        skills: [],
        qualifications: [],
        isActive: true,
        createdAt: day,
        updatedAt: day,
      },
    ],
  })
  assert.equal(model.projectCards.length, 1)
  assert.equal(model.projectCards[0].people[0].name, 'Sam Site')
})

test('buildDailyOverview groups mixed-case project ids and merges a person\'s hours', () => {
  const day = new Date('2026-09-16T12:00:00Z')
  const project = {
    id: 'P1',
    jobNumber: 'J-100',
    siteName: 'Alpha',
    jobType: 'CAT A',
    client: { id: 'c', name: 'Acme' },
    addressLine1: '',
    townCity: '',
    postcode: '',
    startDate: day,
    endDate: day,
    isLive: true,
    manager: { name: 'Custom', email: '' },
    createdAt: day,
    updatedAt: day,
  } as Project
  const ada = {
    id: 'OP1',
    firstName: 'Ada',
    lastName: 'Booked',
    email: 'ada@x.com',
    startDate: day,
    hourlyRate: 0,
    skills: [],
    qualifications: [],
    isActive: true,
    createdAt: day,
    updatedAt: day,
  }
  const bob = {
    ...ada,
    id: 'OP2',
    firstName: 'Bob',
    lastName: 'Site',
    email: 'bob@x.com',
  }
  const model = buildDailyOverview({
    day,
    today: day,
    projects: [project],
    bookings: [
      {
        id: 'B-am',
        operativeId: 'OP1',
        projectId: 'p1',
        date: day,
        timeSlot: 'AM',
        bookedBy: 'Ada',
        status: 'Confirmed',
        createdAt: day,
        updatedAt: day,
      },
      {
        id: 'B-pm',
        operativeId: 'OP1',
        projectId: 'J-100',
        date: day,
        timeSlot: 'PM',
        bookedBy: 'Ada',
        status: 'Confirmed',
        createdAt: day,
        updatedAt: day,
      },
      {
        id: 'B-bob',
        operativeId: 'OP2',
        projectId: 'P1',
        date: day,
        timeSlot: 'FULL DAY',
        bookedBy: 'Mo',
        status: 'Confirmed',
        createdAt: day,
        updatedAt: day,
      },
    ],
    managerBookings: [],
    holidays: [] as HolidayBooking[],
    users: [],
    operatives: [ada, bob],
  })
  assert.equal(model.jobsCount, 1)
  assert.equal(model.projectCards[0].project.siteName, 'Alpha')
  assert.equal(model.projectCards[0].people.length, 2)
  const adaRow = model.projectCards[0].people.find((row) => row.name === 'Ada Booked')
  const bobRow = model.projectCards[0].people.find((row) => row.name === 'Bob Site')
  assert.ok(adaRow)
  assert.ok(bobRow)
  assert.equal(adaRow?.pillText, '8h')
  assert.equal(bobRow?.pillText, '8h')
})

test('buildDailyOverview counts one person when profiles share an email', () => {
  const day = new Date('2026-09-16T12:00:00Z')
  const project = {
    id: 'P1',
    jobNumber: 'J-100',
    siteName: 'Alpha',
    jobType: 'CAT A',
    client: { id: 'c', name: 'Acme' },
    addressLine1: '',
    townCity: '',
    postcode: '',
    startDate: day,
    endDate: day,
    isLive: true,
    manager: { name: 'Custom', email: '' },
    createdAt: day,
    updatedAt: day,
  } as Project
  const model = buildDailyOverview({
    day,
    today: day,
    projects: [project],
    bookings: [
      {
        id: 'B-am',
        operativeId: 'OP-A',
        projectId: 'P1',
        date: day,
        timeSlot: 'AM',
        bookedBy: 'Ada',
        status: 'Confirmed',
        createdAt: day,
        updatedAt: day,
      },
      {
        id: 'B-full',
        operativeId: 'OP-B',
        projectId: 'P1',
        date: day,
        timeSlot: 'FULL DAY',
        bookedBy: 'Ada',
        status: 'Confirmed',
        createdAt: day,
        updatedAt: day,
      },
    ],
    managerBookings: [
      {
        id: 'M1',
        userId: 'U-ADA',
        date: day,
        timeSlot: 'FULL DAY',
        locationType: 'project',
        locationId: 'P1',
        createdAt: day,
        updatedAt: day,
      },
    ],
    holidays: [] as HolidayBooking[],
    users: [user({ id: 'U-ADA', email: 'ada@x.com', firstName: 'Ada', surname: 'Booked' })],
    operatives: [
      {
        id: 'OP-A',
        firstName: 'Ada',
        lastName: 'Booked',
        email: 'ada@x.com',
        startDate: day,
        hourlyRate: 0,
        skills: [],
        qualifications: [],
        isActive: true,
        createdAt: day,
        updatedAt: day,
      },
      {
        id: 'OP-B',
        firstName: 'Ada',
        lastName: 'Booked',
        email: 'ada@x.com',
        startDate: day,
        hourlyRate: 0,
        skills: [],
        qualifications: [],
        isActive: true,
        createdAt: day,
        updatedAt: day,
      },
    ],
  })
  assert.equal(model.projectCards[0].people.length, 1)
  assert.equal(model.projectCards[0].people[0].name, 'Ada Booked')
  assert.equal(model.bookedPeopleCount, 1)
  assert.equal(model.peopleCount, 1)
  assert.equal(model.unbookedCount, 0)
})

test('buildDailyOverview groups dashed and undashed UUID project ids', () => {
  const day = new Date('2026-09-16T12:00:00Z')
  const id = 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA'
  const project = {
    id,
    jobNumber: 'J9',
    siteName: 'Bridge',
    jobType: 'CAT A',
    client: { id: 'c', name: 'Acme' },
    addressLine1: '',
    townCity: '',
    postcode: '',
    startDate: day,
    endDate: day,
    isLive: true,
    manager: { name: 'Custom', email: '' },
    createdAt: day,
    updatedAt: day,
  } as Project
  const model = buildDailyOverview({
    day,
    today: day,
    projects: [project],
    bookings: [
      {
        id: 'B1',
        operativeId: 'OP1',
        projectId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        date: day,
        timeSlot: 'FULL DAY',
        bookedBy: 'Ada',
        status: 'Confirmed',
        createdAt: day,
        updatedAt: day,
      },
    ],
    managerBookings: [],
    holidays: [] as HolidayBooking[],
    users: [],
    operatives: [
      {
        id: 'OP1',
        firstName: 'Ada',
        lastName: 'Booked',
        email: 'ada@x.com',
        startDate: day,
        hourlyRate: 0,
        skills: [],
        qualifications: [],
        isActive: true,
        createdAt: day,
        updatedAt: day,
      },
    ],
  })
  assert.equal(model.jobsCount, 1)
  assert.equal(model.projectCards[0].project.siteName, 'Bridge')
  assert.equal(model.projectCards[0].people[0].name, 'Ada Booked')
})

test('buildDailyOverview shows booked sub contractor people next to the firm name', () => {
  const day = new Date('2026-09-16T12:00:00Z')
  const project = {
    id: 'P1',
    jobNumber: 'J1',
    siteName: 'Alpha',
    jobType: 'CAT A',
    client: { id: 'c', name: 'Acme' },
    addressLine1: '',
    townCity: '',
    postcode: '',
    startDate: day,
    endDate: day,
    isLive: true,
    manager: { name: 'Custom', email: '' },
    createdAt: day,
    updatedAt: day,
  } as Project
  const model = buildDailyOverview({
    day,
    today: day,
    projects: [project],
    bookings: [],
    managerBookings: [],
    holidays: [] as HolidayBooking[],
    users: [],
    operatives: [],
    subcontractorBookings: [
      {
        id: 'SB1',
        subcontractorId: 'S1',
        projectId: 'P1',
        date: day,
        timeSlot: 'FULL DAY',
        bookedContactIds: ['C1'],
      },
    ],
    subcontractors: [
      {
        id: 'S1',
        name: 'Acme Electrical',
        contacts: [{ id: 'C1', name: 'Jane Smith' }],
      },
    ],
  })
  assert.equal(model.projectCards[0].people[0].name, 'Acme Electrical · Jane Smith')
  assert.deepEqual(model.projectCards[0].people[0].bookedOperativeNames, ['Jane Smith'])
})

test('buildDailyOverview resolves sub contractor names when ids omit dashes', () => {
  const day = new Date('2026-09-16T12:00:00Z')
  const project = {
    id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    jobNumber: 'J1',
    siteName: 'Alpha',
    jobType: 'CAT A',
    client: { id: 'c', name: 'Acme' },
    addressLine1: '',
    townCity: '',
    postcode: '',
    startDate: day,
    endDate: day,
    isLive: true,
    manager: { name: 'Custom', email: '' },
    createdAt: day,
    updatedAt: day,
  } as Project
  const model = buildDailyOverview({
    day,
    today: day,
    projects: [project],
    bookings: [],
    managerBookings: [],
    holidays: [] as HolidayBooking[],
    users: [],
    operatives: [],
    subcontractorBookings: [
      {
        id: 'SB1',
        subcontractorId: 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC',
        projectId: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
        date: day,
        timeSlot: 'FULL DAY',
        bookedContactIds: ['DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD'],
      },
    ],
    subcontractors: [
      {
        id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
        name: 'Acme Electrical',
        contacts: [{ id: 'dddddddd-dddd-dddd-dddd-dddddddddddd', name: 'Jane Smith' }],
      },
    ],
  })
  assert.equal(model.projectCards[0].people[0].name, 'Acme Electrical · Jane Smith')
})

test('buildDailyOverview does not invent a person named Manager for an unknown booking', () => {
  const day = new Date('2026-10-12T12:00:00Z')
  const project = {
    id: 'P1',
    jobNumber: 'C984',
    siteName: '71 Broadwick Street',
    jobType: 'CAT A',
    client: { id: 'c', name: 'Scott Osborn' },
    addressLine1: '',
    townCity: '',
    postcode: '',
    startDate: day,
    endDate: day,
    isLive: true,
    manager: { name: '', email: '' },
    createdAt: day,
    updatedAt: day,
  } as Project
  const kept = user({
    id: 'signed-in',
    email: 'farnie@raccordmep.co.uk',
    firstName: 'Test',
    surname: 'Manager',
    permissions: { ...user({ id: 'x', email: 'x@x.com' }).permissions, manager: true, operativeMode: false },
  })
  const unknown = buildDailyOverview({
    day,
    today: day,
    projects: [project],
    bookings: [],
    managerBookings: [
      {
        id: 'M-unknown',
        userId: 'missing-user',
        date: day,
        timeSlot: 'FULL DAY',
        locationType: 'project',
        locationId: 'P1',
        createdAt: day,
        updatedAt: day,
      },
    ],
    holidays: [] as HolidayBooking[],
    users: [kept],
    operatives: [],
  })
  assert.equal(
    unknown.projectCards.some((card) => card.people.some((row) => row.name === 'Manager')),
    false
  )
  const named = buildDailyOverview({
    day,
    today: day,
    projects: [project],
    bookings: [],
    managerBookings: [
      {
        id: 'M-alias',
        userId: 'other-profile',
        date: day,
        timeSlot: 'FULL DAY',
        locationType: 'project',
        locationId: 'P1',
        createdAt: day,
        updatedAt: day,
      },
    ],
    holidays: [] as HolidayBooking[],
    users: [kept],
    operatives: [],
    userIdAliases: { 'other-profile': 'signed-in' },
  })
  assert.equal(named.projectCards[0].people[0]?.name, 'Test Manager')
})
