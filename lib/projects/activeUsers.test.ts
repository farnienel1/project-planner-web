import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  activeUserDayRows,
  buildProjectActiveUsers,
  canViewProjectActiveUsers,
  countProjectActiveUsers,
  formatActiveUserHours,
} from './activeUsers.ts'
import type { User } from '@/types'
import { DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'

const policy = { ...DEFAULT_PAYROLL_POLICY, unpaidBreakMinutes: 30 }

function user(partial: Partial<User> & Pick<User, 'id' | 'email'>): User {
  return {
    firstName: '',
    surname: '',
    organizationId: 'org',
    role: 'manager',
    isActive: true,
    passwordSet: true,
    isSuperAdmin: false,
    permissions: {
      adminAccess: false,
      manager: true,
      operatives: false,
      skills: false,
      qualifications: false,
      materials: false,
      projects: true,
      smallWorks: true,
      operativeMode: false,
    },
    policyAccepted: true,
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-01'),
    ...partial,
  }
}

const project = { managerId: 'mgr-roster', managerIds: ['other'] }

test('formatActiveUserHours rounds to the nearest half hour like iOS', () => {
  assert.equal(formatActiveUserHours(1.5), '1.5')
  assert.equal(formatActiveUserHours(4), '4')
  assert.equal(formatActiveUserHours(1.2), '1')
  assert.equal(formatActiveUserHours(1.3), '1.5')
})

test('admins and assigned managers can open Active users; operatives and other managers cannot', () => {
  const managers = [{ id: 'mgr-roster', email: 'sam@site.test' }]
  assert.equal(
    canViewProjectActiveUsers(user({ id: 'a', email: 'a@x', isSuperAdmin: true, permissions: { ...user({ id: 'a', email: 'a@x' }).permissions, manager: false } }), managers, project),
    true
  )
  assert.equal(canViewProjectActiveUsers(user({ id: 's', email: 'sam@site.test' }), managers, project), true)
  assert.equal(canViewProjectActiveUsers(user({ id: 'o', email: 'other@site.test' }), managers, project), false)
  assert.equal(
    canViewProjectActiveUsers(
      user({
        id: 'op',
        email: 'op@site.test',
        role: 'operative',
        permissions: { ...user({ id: 'op', email: 'op@site.test' }).permissions, operativeMode: true, manager: false },
      }),
      managers,
      project
    ),
    false
  )
})

test('Active users lists booked people, skips cancelled, names the unknown, and sorts by name', () => {
  const rows = buildProjectActiveUsers({
    projectId: 'job-1',
    payrollPolicy: policy,
    operativeBookings: [
      {
        id: 'b1',
        operativeId: 'op-1',
        projectId: 'job-1',
        date: new Date('2026-03-02T00:00:00Z'),
        timeSlot: 'custom',
        workStartTime: '08:00',
        workEndTime: '10:00',
        status: 'Confirmed',
      },
      {
        id: 'b2',
        operativeId: 'op-1',
        projectId: 'job-1',
        date: new Date('2026-03-04T00:00:00Z'),
        timeSlot: 'custom',
        workStartTime: '08:00',
        workEndTime: '12:00',
        isBreakRemoved: true,
        status: 'Completed',
      },
      {
        id: 'gone',
        operativeId: 'op-1',
        projectId: 'job-1',
        date: new Date('2026-03-05T00:00:00Z'),
        timeSlot: 'custom',
        workStartTime: '08:00',
        workEndTime: '16:00',
        status: 'Cancelled',
      },
      {
        id: 'other-job',
        operativeId: 'op-1',
        projectId: 'job-2',
        date: new Date('2026-03-01T00:00:00Z'),
        timeSlot: 'custom',
        workStartTime: '08:00',
        workEndTime: '16:00',
        status: 'Confirmed',
      },
      {
        id: 'missing-op',
        operativeId: 'op-missing',
        projectId: 'job-1',
        date: new Date('2026-03-01T00:00:00Z'),
        timeSlot: 'custom',
        workStartTime: '08:00',
        workEndTime: '09:00',
        status: 'Confirmed',
      },
    ],
    operatives: [{ id: 'op-1', firstName: 'Zara', lastName: 'Jones' }],
    managerBookings: [
      {
        id: 'm1',
        userId: 'user-1',
        date: new Date('2026-03-03T00:00:00Z'),
        timeSlot: 'custom',
        locationType: 'project',
        locationId: 'job-1',
        workStartTime: '09:00',
        workEndTime: '11:00',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'office',
        userId: 'user-1',
        date: new Date('2026-03-03T00:00:00Z'),
        timeSlot: 'FULL DAY',
        locationType: 'office',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    users: [user({ id: 'user-1', email: 'ada@site.test', firstName: 'Ada', surname: 'Manager' })],
    subcontractorBookings: [
      {
        id: 's1',
        subcontractorId: 'sub-1',
        projectId: 'job-1',
        date: new Date('2026-03-01T00:00:00Z'),
        timeSlot: 'custom',
        workStartTime: '07:00',
        workEndTime: '08:00',
        status: 'Tentative',
      },
      {
        id: 's-cancel',
        subcontractorId: 'sub-1',
        projectId: 'job-1',
        date: new Date('2026-03-06T00:00:00Z'),
        timeSlot: 'custom',
        workStartTime: '07:00',
        workEndTime: '15:00',
        status: 'Cancelled',
      },
      {
        id: 's-missing',
        subcontractorId: 'sub-missing',
        projectId: 'job-1',
        date: new Date('2026-03-01T00:00:00Z'),
        timeSlot: 'FULL DAY',
        status: 'Confirmed',
      },
    ],
    subcontractors: [{ id: 'sub-1', name: 'Brick Co', subcontractorType: 'Brickwork' }],
  })

  assert.deepEqual(
    rows.map((row) => row.displayName),
    ['Ada Manager', 'Brick Co', 'Subcontractor', 'Unknown person · OP-MISSI', 'Zara Jones']
  )
  const zara = rows[4]
  assert.equal(zara.subtitle, 'Operative')
  assert.equal(zara.bookingCount, 2)
  assert.equal(zara.initials, 'ZJ')
  // 08:00–10:00 does not reach the 12:00 break, so no break comes off (payrollHoursResult).
  assert.equal(formatActiveUserHours(zara.totalHours), '6')
  assert.equal(rows[0].subtitle, 'Manager / staff')
  assert.equal(rows[1].subtitle, 'Brickwork')
  assert.equal(
    countProjectActiveUsers({
      projectId: 'job-1',
      users: [user({ id: 'user-1', email: 'ada@site.test' })],
      operatives: [{ id: 'op-1', firstName: 'Zara', lastName: 'Jones' }],
      operativeBookings: [
        { operativeId: 'op-1', projectId: 'job-1', status: 'Confirmed' },
        { operativeId: 'op-missing', projectId: 'job-1', status: 'Confirmed' },
        { operativeId: 'op-1', projectId: 'job-1', status: 'Cancelled' },
      ],
      managerBookings: [{ userId: 'user-1', locationId: 'job-1', locationType: 'project' }],
      subcontractorBookings: [
        { subcontractorId: 'sub-1', projectId: 'job-1', status: 'Tentative' },
        { subcontractorId: 'sub-missing', projectId: 'job-1', status: 'Confirmed' },
      ],
    }),
    5
  )
})

test('day history is newest first and keeps the clock label', () => {
  const input = {
    projectId: 'job-1',
    payrollPolicy: policy,
    operativeBookings: [
      {
        id: 'early',
        operativeId: 'op-1',
        projectId: 'job-1',
        date: new Date('2026-03-01T12:00:00Z'),
        timeSlot: 'custom',
        workStartTime: '08:00',
        workEndTime: '10:00',
        status: 'Confirmed',
      },
      {
        id: 'late',
        operativeId: 'op-1',
        projectId: 'job-1',
        date: new Date('2026-03-09T12:00:00Z'),
        timeSlot: 'custom',
        workStartTime: '08:00',
        workEndTime: '12:00',
        isBreakRemoved: true,
        status: 'Confirmed',
      },
    ],
    operatives: [],
    managerBookings: [],
    users: [],
    subcontractorBookings: [],
    subcontractors: [],
  }
  const days = activeUserDayRows('op-op-1', input)
  assert.deepEqual(
    days.map((row) => row.id),
    ['late', 'early']
  )
  assert.equal(days[0].scheduleLabel, '08:00–12:00 · no break')
  assert.equal(days[0].hours, 4)
})

test('a staff booking with no user account appears as an unknown person', () => {
  const rows = buildProjectActiveUsers({
    projectId: 'job-1',
    managerBookings: [
      {
        id: 'm1',
        userId: 'ghost',
        date: new Date('2026-04-01T00:00:00Z'),
        timeSlot: 'FULL DAY',
        locationType: 'small_work',
        locationId: 'job-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ],
    operativeBookings: [],
    operatives: [],
    users: [],
    subcontractorBookings: [],
    subcontractors: [],
  })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].displayName, 'Unknown person · GHOST')
  assert.equal(rows[0].subtitle, 'Not linked to a person')
  assert.equal(rows[0].id, 'staff-ghost')
})

test('Active users lists an operative booked under their users id (no Operatives-list row) with their hours', () => {
  const solo = user({
    id: 'uidSolo01',
    email: 'solo@site.test',
    firstName: 'Solo',
    surname: 'Op',
    role: 'operative',
    permissions: { ...user({ id: 'x', email: 'x' }).permissions, manager: false, operativeMode: true },
  })
  const booking = (id: string, operativeId: string) => ({
    id,
    operativeId,
    projectId: 'job-1',
    date: new Date('2026-03-02T00:00:00Z'),
    timeSlot: 'custom',
    workStartTime: '08:00',
    workEndTime: '10:00',
    isBreakRemoved: true,
    status: 'Confirmed',
  })
  const rows = buildProjectActiveUsers({
    projectId: 'job-1',
    payrollPolicy: policy,
    operativeBookings: [booking('b1', 'UIDSOLO01')],
    operatives: [],
    managerBookings: [],
    users: [solo],
    subcontractorBookings: [],
    subcontractors: [],
  })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].displayName, 'Solo Op')
  assert.equal(rows[0].kind, 'operative')
  assert.equal(rows[0].totalHours, 2)

  // Bookings under the catalogue row and the users id of one person are one row.
  const both = buildProjectActiveUsers({
    projectId: 'job-1',
    payrollPolicy: policy,
    operativeBookings: [booking('b1', 'uidSolo01'), { ...booking('b2', 'OP-SOLO'), date: new Date('2026-03-03T00:00:00Z') }],
    operatives: [{ id: 'OP-SOLO', firstName: 'Solo', lastName: 'Op', email: 'solo@site.test' }],
    managerBookings: [],
    users: [solo],
    subcontractorBookings: [],
    subcontractors: [],
  })
  assert.equal(both.length, 1)
  assert.equal(both[0].bookingCount, 2)
  assert.equal(both[0].days, 2)
  assert.equal(both[0].totalHours, 4)
})

test('1.160.0: two bookings on one day are one day on the Active users list', () => {
  const rows = buildProjectActiveUsers({
    projectId: 'job-1',
    payrollPolicy: policy,
    operativeBookings: [
      { id: 'b1', operativeId: 'uid-1', projectId: 'job-1', date: new Date('2026-03-02T00:00:00Z'), timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '10:00', status: 'Confirmed' },
      { id: 'b2', operativeId: 'uid-1', projectId: 'job-1', date: new Date('2026-03-02T00:00:00Z'), timeSlot: 'CUSTOM_HOURS', workStartTime: '14:00', workEndTime: '16:00', status: 'Confirmed' },
    ],
    operatives: [],
    managerBookings: [],
    users: [user({ id: 'uid-1', email: 'solo@site.test', firstName: 'Solo', surname: 'Op', role: 'operative' })],
    subcontractorBookings: [],
    subcontractors: [],
  } as unknown as Parameters<typeof buildProjectActiveUsers>[0])
  assert.deepEqual([rows.length, rows[0]?.bookingCount, rows[0]?.days], [1, 2, 1])
})

// Rulebook 1.101.0: new bookings are filed under the login account; older ones under the Operatives row. The person's
// summary is keyed by the row, so the day history must find bookings under every id they go by.
test('1.101.0: day history of a person keyed by their row includes bookings filed under their login account', () => {
  const booking = (id: string, operativeId: string, iso: string) => ({
    id,
    operativeId,
    projectId: 'job-1',
    date: new Date(iso),
    timeSlot: 'FULL DAY',
    status: 'Confirmed',
  })
  const input = {
    projectId: 'job-1',
    payrollPolicy: policy,
    operativeBookings: [
      booking('under-row', 'ROW-R', '2026-12-01T12:00:00Z'),
      booking('under-account', 'acct-a', '2026-12-02T12:00:00Z'),
      booking('someone-else', 'acct-b', '2026-12-03T12:00:00Z'),
    ],
    operatives: [
      { id: 'ROW-R', firstName: 'Rae', lastName: 'Row', email: 'rae@example.com' },
      { id: 'ROW-B', firstName: 'Bo', lastName: 'Other', email: 'bo@example.com' },
    ],
    managerBookings: [],
    users: [user({ id: 'acct-a', email: 'Rae@Example.com' }), user({ id: 'acct-b', email: 'bo@example.com' })],
    subcontractorBookings: [],
    subcontractors: [],
  }
  const summaries = buildProjectActiveUsers(input)
  const rae = summaries.find((row) => row.displayName === 'Rae Row')
  assert.ok(rae, 'one summary for the person')
  assert.equal(rae.id, 'op-acct-a')
  assert.equal(summaries.filter((row) => row.kind === 'operative').length, 2)
  const days = activeUserDayRows(rae.id, input)
  assert.deepEqual(
    days.map((row) => row.id).sort(),
    ['under-account', 'under-row']
  )
  // An older link, keyed by the Operatives row, still opens the same person.
  assert.deepEqual(
    activeUserDayRows('op-ROW-R', input).map((row) => row.id).sort(),
    ['under-account', 'under-row']
  )
})
