'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const canonical = require('./loadCanonical')
const { createTimesheetWorkingHoursChangeNotice, createAdminTimesheetWorkingHoursStore } = require('./timesheetWorkingHoursChangeNotice')

const ORG = 'org-1'
const PERSON = 'person-1'
const LM = 'lm-1'
const ADMIN = 'admin-1'
const SHEET_ID = `timesheet_${PERSON}_1763251200`

const fp = canonical.overtimeBookingFingerprint({ id: 'B1', personId: '', dayKey: '2026-11-19', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '16:00', isBreakRemoved: false, otMultiplierOverride: null, status: 'Confirmed' })
const signedAt = Date.parse('2026-11-20T09:00:00Z')
const policy = { standardDayStart: '07:00', standardDayEnd: '16:00' }
const before = { countryCode: 'GB', payrollTimePolicy: policy }
const after = (from) => ({ ...before, payrollTimePolicy: { ...policy, standardDayEnd: '15:00' }, payrollTimePolicyPrior: policy, payrollTimePolicyEffectiveFrom: from, updatedBy: ADMIN })

function storeWith(extra = {}, options = {}) {
  const created = new Map()
  const markers = new Map()
  const sheet = {
    id: SHEET_ID,
    data: {
      userId: PERSON, weekStartKey: '2026-11-16', weekEndKey: '2026-11-30', weekEnd: new Date('2026-11-30T00:00:00Z'),
      operativeSignedAt: new Date(signedAt), operativeSignedBookingsSignedAt: new Date(signedAt),
      operativeSignedBookings: [{ bookingId: 'B1', collection: 'bookings', fingerprint: fp, personId: PERSON, place: 'job|j1', amountPence: 25000 }],
      ...extra,
    },
  }
  const users = {
    [PERSON]: { organizationId: ORG, firstName: 'Sam', employmentType: 'self_employed', isActive: true, assignedManagerUserIds: [LM] },
    [LM]: { organizationId: ORG, firstName: 'Pat', manager: true, isActive: true, passwordSet: true },
    [ADMIN]: { organizationId: ORG, firstName: 'Ada', adminAccess: true, isActive: true, passwordSet: true },
  }
  let sheetReads = 0
  return {
    created,
    markers,
    get sheetReads() { return sheetReads },
    usersOfOrganization: async () => Object.entries(users).map(([id, data]) => ({ id, data })),
    sheetsEndingFrom: async () => { sheetReads += 1; return [sheet] },
    bookingsBetween: async () => ({
      complete: true,
      rows: [{ collection: 'bookings', id: 'B1', data: { operativeId: PERSON, projectId: 'j1', date: new Date('2026-11-19T00:00:00Z'), timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '16:00', status: 'Confirmed' } }],
    }),
    historyForUserIds: async () => (options.noHistory ? [] : [{ id: 'h1', data: { userId: PERSON, dayRate: 250, payBasis: 'day', effectiveAt: new Date('2026-11-01T00:00:00Z') } }]),
    platformConfig: async () => options.config ?? null,
    payProfile: async (_org, ids) => (options.payProfiles ?? {})[ids.find((id) => (options.payProfiles ?? {})[id])] ? { id: ids.find((id) => options.payProfiles[id]), data: options.payProfiles[ids.find((id) => options.payProfiles[id])] } : null,
    markPayChange: async (_org, id, build) => {
      if (options.markResult) return options.markResult
      const marker = build(sheet.data)
      if (!marker) return 'skipped'
      markers.set(id, marker)
      return 'marked'
    },
    createNotification: async (_org, id, fields) => {
      if (created.has(id)) return 'exists'
      created.set(id, fields)
      return 'created'
    },
  }
}

const quiet = { info() {}, warn() {} }

test('1.99.0: a working-hours change marks the signed sheet and tells the person before the counter-signature, the line manager after', async () => {
  const personStage = storeWith()
  await createTimesheetWorkingHoursChangeNotice({ store: personStage, canonical, logger: quiet }).handle({ orgId: ORG, before, after: after('2026-11-19') })
  assert.deepEqual([...personStage.created.values()].map((f) => [f.userId, f.type]), [[PERSON, 'timesheet_bookings_changed']])
  assert.deepEqual(personStage.markers.get(SHEET_ID).dayKeys, ['2026-11-19'])
  assert.equal(personStage.markers.get(SHEET_ID).source, 'workingHours')

  const signedOff = storeWith({ managerSignedAt: new Date(signedAt + 3600000) })
  await createTimesheetWorkingHoursChangeNotice({ store: signedOff, canonical, logger: quiet }).handle({ orgId: ORG, before, after: after('2026-11-19') })
  assert.deepEqual([...signedOff.created.values()].map((f) => [f.userId, f.type]), [[LM, 'timesheet_pending_manager_signoff']])
  assert.equal(signedOff.markers.get(SHEET_ID).waitingFor, 'lineManager')
})

test('1.99.0: an organisation write that changes no working hours reads nothing; a change after the signed days marks nothing', async () => {
  const unrelated = storeWith()
  await createTimesheetWorkingHoursChangeNotice({ store: unrelated, canonical, logger: quiet }).handle({ orgId: ORG, before, after: { ...before, name: 'New name' } })
  assert.equal(unrelated.sheetReads, 0)
  const later = storeWith()
  await createTimesheetWorkingHoursChangeNotice({ store: later, canonical, logger: quiet }).handle({ orgId: ORG, before, after: after('2026-11-25') })
  assert.deepEqual([later.created.size, later.markers.size], [0, 0])
})

test('review of #483: privatePay on prices from the pay profile; no notice unless the sheet was marked', async () => {
  // No rate on the users document and no history row: only the pay profile holds the day rate.
  const privatePay = storeWith({}, { noHistory: true, config: { privatePay: true }, payProfiles: { [PERSON]: { dayRate: 250, payBasis: 'day', employmentType: 'self_employed' } } })
  await createTimesheetWorkingHoursChangeNotice({ store: privatePay, canonical, logger: quiet }).handle({ orgId: ORG, before, after: after('2026-11-19') })
  assert.equal(privatePay.created.size, 1)
  const notMarked = storeWith({}, { markResult: 'skipped' })
  await createTimesheetWorkingHoursChangeNotice({ store: notMarked, canonical, logger: quiet }).handle({ orgId: ORG, before, after: after('2026-11-19') })
  assert.equal(notMarked.created.size, 0)
})

test('a sheet whose weekEnd is stored as text (no weekEndKey) is decided like any other', async () => {
  const textEnd = storeWith({ weekEndKey: undefined, weekStartKey: undefined, weekStart: '2026-11-16', weekEnd: '2026-11-30' })
  await createTimesheetWorkingHoursChangeNotice({ store: textEnd, canonical, logger: quiet }).handle({ orgId: ORG, before, after: after('2026-11-19') })
  assert.deepEqual([...textEnd.created.values()].map((f) => [f.userId, f.type]), [[PERSON, 'timesheet_bookings_changed']])
  const isoEnd = storeWith({ weekEndKey: undefined, weekEnd: '2026-11-30T00:00:00.000Z' })
  await createTimesheetWorkingHoursChangeNotice({ store: isoEnd, canonical, logger: quiet }).handle({ orgId: ORG, before, after: after('2026-11-19') })
  assert.equal(isoEnd.created.size, 1)
})

test('the admin store finds sheets by a Timestamp weekEnd, a text weekEnd and weekEndKey, once each, bounded', async () => {
  class FakeTimestamp {
    constructor(ms) { this.ms = ms }
    static fromMillis(ms) { return new FakeTimestamp(ms) }
  }
  const docs = {
    timesheet_a_1: { weekEnd: new FakeTimestamp(Date.parse('2026-11-30T00:00:00Z')), weekEndKey: '2026-11-30' },
    timesheet_b_1: { weekEnd: '2026-11-30' },
    timesheet_c_1: { weekEnd: '2026-11-28T12:00:00.000Z' },
    timesheet_d_1: { weekEndKey: '2026-12-15' },
    timesheet_old_1: { weekEnd: '2026-10-31', weekEndKey: '2026-10-31' },
  }
  const queries = []
  function compare(value, bound) {
    if (bound instanceof FakeTimestamp) return value instanceof FakeTimestamp ? value.ms >= bound.ms : null
    return typeof value === 'string' ? value >= bound : null
  }
  const db = {
    collection: () => {
      const query = (filters, max) => ({
        where: (field, op, bound) => query([...filters, [field, bound]], max),
        orderBy: () => query(filters, max),
        limit: (n) => query(filters, n),
        get: async () => {
          queries.push(max)
          const hits = Object.entries(docs).filter(([, data]) => filters.every(([field, bound]) => compare(data[field], bound) === true))
          return { docs: hits.slice(0, max).map(([id, data]) => ({ id, data: () => data })) }
        },
      })
      return query([], Infinity)
    },
  }
  const store = createAdminTimesheetWorkingHoursStore(db, FakeTimestamp, {})
  const { rows, limitReached } = await store.sheetsEndingFrom(ORG, Date.parse('2026-11-28T00:00:00Z'), 50)
  assert.deepEqual(rows.map((row) => row.id).sort(), ['timesheet_a_1', 'timesheet_b_1', 'timesheet_c_1', 'timesheet_d_1'])
  assert.equal(limitReached, false)
  // One row over the bound per query, never kept: a shape with more than `limit` reports it.
  assert.deepEqual(queries, [51, 51, 51])
  const over = await store.sheetsEndingFrom(ORG, Date.parse('2026-11-28T00:00:00Z'), 1)
  assert.equal(over.limitReached, true)
  assert.ok(over.rows.length <= 3)
})

test('review of #491: 300 Timestamp-shaped and 200 text-shaped sheets are all decided, with no limit warning', async () => {
  class FakeTimestamp {
    constructor(ms) { this.ms = ms }
    static fromMillis(ms) { return new FakeTimestamp(ms) }
  }
  const users = {}
  const docs = {}
  const bookingRows = []
  for (let i = 0; i < 500; i += 1) {
    const uid = `p${i}`
    users[uid] = { organizationId: ORG, firstName: `P${i}`, employmentType: 'self_employed', isActive: true, assignedManagerUserIds: [LM] }
    const bookingFp = canonical.overtimeBookingFingerprint({ id: `B${i}`, personId: '', dayKey: '2026-11-19', timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '16:00', isBreakRemoved: false, otMultiplierOverride: null, status: 'Confirmed' })
    docs[`timesheet_${uid}_1763251200`] = {
      userId: uid, weekStartKey: '2026-11-16',
      ...(i < 300 ? { weekEnd: new FakeTimestamp(Date.parse('2026-11-30T00:00:00Z')), weekEndKey: '2026-11-30' } : { weekEnd: '2026-11-30' }),
      operativeSignedAt: new Date(signedAt), operativeSignedBookingsSignedAt: new Date(signedAt),
      operativeSignedBookings: [{ bookingId: `B${i}`, collection: 'bookings', fingerprint: bookingFp, personId: uid, place: 'job|j1', amountPence: 25000 }],
    }
    bookingRows.push({ collection: 'bookings', id: `B${i}`, data: { operativeId: uid, projectId: 'j1', date: new Date('2026-11-19T00:00:00Z'), timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '16:00', status: 'Confirmed' } })
  }
  users[LM] = { organizationId: ORG, firstName: 'Pat', manager: true, isActive: true, passwordSet: true }
  const compare = (value, bound) => (bound instanceof FakeTimestamp ? value instanceof FakeTimestamp && value.ms >= bound.ms : typeof value === 'string' && value >= bound)
  const db = {
    collection: () => {
      const query = (filters, max) => ({
        where: (field, op, bound) => query([...filters, [field, bound]], max),
        orderBy: () => query(filters, max),
        limit: (n) => query(filters, n),
        get: async () => {
          const hits = Object.entries(docs).filter(([, data]) => filters.every(([field, bound]) => compare(data[field], bound)))
          return { docs: hits.slice(0, max).map(([id, data]) => ({ id, data: () => data })) }
        },
      })
      return query([], Infinity)
    },
  }
  const marked = new Set()
  const created = new Map()
  const warnings = []
  const store = {
    ...createAdminTimesheetWorkingHoursStore(db, FakeTimestamp, {}),
    usersOfOrganization: async () => Object.entries(users).map(([id, data]) => ({ id, data })),
    operatives: async () => [],
    bookingsBetween: async () => ({ complete: true, rows: bookingRows }),
    historyForUserIds: async (_org, ids) => [{ id: `h-${ids[0]}`, data: { userId: ids[0], dayRate: 250, payBasis: 'day', effectiveAt: new Date('2026-11-01T00:00:00Z') } }],
    platformConfig: async () => null,
    payProfile: async () => null,
    markPayChange: async (_org, id, build) => {
      if (!build(docs[id])) return 'skipped'
      marked.add(id)
      return 'marked'
    },
    createNotification: async (_org, id, fields) => {
      if (created.has(id)) return 'exists'
      created.set(id, fields)
      return 'created'
    },
  }
  await createTimesheetWorkingHoursChangeNotice({ store, canonical, logger: { info() {}, warn: (...args) => warnings.push(args) } }).handle({ orgId: ORG, before, after: after('2026-11-19') })
  assert.deepEqual(warnings, [])
  assert.equal(marked.size, 500)
})
