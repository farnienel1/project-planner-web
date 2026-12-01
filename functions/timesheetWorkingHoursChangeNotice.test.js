'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const canonical = require('./loadCanonical')
const { createTimesheetWorkingHoursChangeNotice } = require('./timesheetWorkingHoursChangeNotice')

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
