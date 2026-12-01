'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const canonical = require('./loadCanonical')
const { createTimesheetPayChangeNotice } = require('./timesheetPayChangeNotice')

const ORG = 'org-1'
const PERSON = 'person-1'
const LM = 'lm-1'
const ADMIN = 'admin-1'

const fp = canonical.overtimeBookingFingerprint({ id: 'B1', personId: '', dayKey: '2026-11-19', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '16:00', isBreakRemoved: false, otMultiplierOverride: null, status: 'Confirmed' })
const signedAt = Date.parse('2026-11-20T09:00:00Z')
const sheet = (extra = {}) => ({
  id: `timesheet_${PERSON}_1763251200`,
  data: {
    userId: PERSON,
    weekStartKey: '2026-11-16',
    weekEndKey: '2026-11-30',
    weekEnd: new Date('2026-11-30T00:00:00Z'),
    operativeSignedAt: new Date(signedAt),
    operativeSignedBookingsSignedAt: new Date(signedAt),
    operativeSignedBookings: [{ bookingId: 'B1', collection: 'bookings', fingerprint: fp, personId: PERSON, place: 'job|j1', amountPence: 25000 }],
    ...extra,
  },
})

function storeWith(sheets) {
  const created = new Map()
  const markers = new Map()
  const users = {
    [PERSON]: { organizationId: ORG, firstName: 'Sam', surname: 'Jones', employmentType: 'self_employed', isActive: true, assignedManagerUserIds: [LM] },
    [LM]: { organizationId: ORG, firstName: 'Pat', manager: true, isActive: true, passwordSet: true },
    [ADMIN]: { organizationId: ORG, firstName: 'Ada', adminAccess: true, isActive: true, passwordSet: true },
  }
  return {
    created,
    markers,
    // Rulebook 1.99.0: the marker transaction, on the stored sheet.
    markPayChange: async (_org, id, build) => {
      const row = sheets.find((entry) => entry.id === id)
      const marker = build(row ? row.data : null)
      if (!marker) return 'skipped'
      markers.set(id, marker)
      return 'marked'
    },
    organization: async () => ({ countryCode: 'GB' }),
    user: async (uid) => users[uid] ?? null,
    usersOfOrganization: async () => Object.entries(users).map(([id, data]) => ({ id, data })),
    historyForUserIds: async () => [
      { id: 'h1', data: { userId: PERSON, dayRate: 250, payBasis: 'day', effectiveAt: new Date('2026-11-01T00:00:00Z') } },
      { id: 'h2', data: { userId: PERSON, dayRate: 300, payBasis: 'day', effectiveAt: new Date('2026-11-19T00:00:00Z'), updatedBy: ADMIN } },
    ],
    timesheetsCovering: async () => sheets,
    createNotification: async (_org, id, fields) => {
      if (created.has(id)) return 'exists'
      created.set(id, fields)
      return 'created'
    },
  }
}

test('1.98.0: a new rate row tells the person before the counter-signature and the line manager after it, never the actor', async () => {
  const row = { userId: PERSON, dayRate: 300, payBasis: 'day', effectiveAt: new Date('2026-11-19T00:00:00Z'), updatedBy: ADMIN }
  const before = storeWith([sheet()])
  await createTimesheetPayChangeNotice({ store: before, canonical, logger: { info() {} } }).handle({ orgId: ORG, rowId: 'h2', row })
  assert.deepEqual([...before.created.values()].map((f) => [f.userId, f.type, f.title]), [[PERSON, 'timesheet_bookings_changed', canonical.TIMESHEET_PAY_CHANGED_NOTICE_TITLE]])
  // 1.99.0: the sheet is marked for the lists (waiting for the person, the changed day).
  const marker = before.markers.get(`timesheet_${PERSON}_1763251200`)
  assert.deepEqual([marker.waitingFor, marker.dayKeys, marker.source, marker.sourceId], ['person', ['2026-11-19'], 'payRate', 'h2'])

  const after = storeWith([sheet({ managerSignedAt: new Date(signedAt + 3600000) })])
  await createTimesheetPayChangeNotice({ store: after, canonical, logger: { info() {} } }).handle({ orgId: ORG, rowId: 'h2', row })
  assert.deepEqual([...after.created.values()].map((f) => [f.userId, f.type]), [[LM, 'timesheet_pending_manager_signoff']])

  // The older (seed) row and an exported sheet send nothing.
  const seed = storeWith([sheet()])
  await createTimesheetPayChangeNotice({ store: seed, canonical, logger: { info() {} } }).handle({ orgId: ORG, rowId: 'h1', row: { ...row, dayRate: 250, effectiveAt: new Date('2026-11-01T00:00:00Z') } })
  const exported = storeWith([sheet({ exportedAt: new Date(signedAt + 7200000) })])
  await createTimesheetPayChangeNotice({ store: exported, canonical, logger: { info() {} } }).handle({ orgId: ORG, rowId: 'h2', row })
  assert.deepEqual([seed.created.size, exported.created.size, seed.markers.size, exported.markers.size], [0, 0, 0, 0])
})
