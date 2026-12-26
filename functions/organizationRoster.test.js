'use strict'

/**
 * Rulebook §1, §8, §11, §14: somebody whose own company is another one, in the triggers that watch signed timesheets
 * (a changed rate, changed working hours, changed bookings). They are judged and told as THIS company has them: member,
 * level, self-sign, active, line manager, name, pay and employment type of this company, never of their own.
 */

const test = require('node:test')
const assert = require('node:assert/strict')
const canonical = require('./loadCanonical')
const { createTimesheetBookingNotice } = require('./timesheetBookingNotice')
const { createTimesheetPayChangeNotice } = require('./timesheetPayChangeNotice')
const { createTimesheetWorkingHoursChangeNotice } = require('./timesheetWorkingHoursChangeNotice')

const HERE = 'org-here'
const HOME = 'org-home'
const VISITOR = 'visitor-1'
const SHEET_ID = `timesheet_${VISITOR}_1763251200`
const quiet = { info() {}, warn() {}, error() {} }
const signedAt = Date.parse('2026-11-20T09:00:00Z')
const CLOCK = { timeSlot: 'CUSTOM_HOURS', workStartTime: '07:00', workEndTime: '16:00', status: 'Confirmed' }
const booking = { operativeId: VISITOR, projectId: 'j1', date: new Date('2026-11-19T00:00:00Z'), ...CLOCK, updatedBy: 'boss-here' }
const fingerprint = canonical.overtimeBookingFingerprint({ id: 'B1', personId: '', dayKey: '2026-11-19', isBreakRemoved: false, otMultiplierOverride: null, ...CLOCK })
const signedOff = { managerSignedAt: new Date(signedAt + 3600000) }

const membership = (role, permissions = {}, extra = {}) => ({ role, status: 'active', accountActive: true, permissions, ...extra })

/** This company with a visiting operative, a visiting manager and a visiting admin; each is something else at home. */
function world(change = {}) {
  const w = {
    org: { countryCode: 'GB', creatorUserId: 'creator-1', members: { [VISITOR]: 'operative', 'manager-v': 'manager', 'admin-v': 'admin' } },
    users: {
      // At home: PAYE, on another rate, an admin who signs their own timesheets, switched off, with a manager there.
      [VISITOR]: { organizationId: HOME, firstName: 'Home', surname: 'Name', employmentType: 'paye', dayRate: 999, payBasis: 'day', isActive: false, adminAccess: true, timesheetSelfSign: true, assignedManagerUserIds: ['boss-home'] },
      'manager-v': { organizationId: `organizations/${HOME}`, firstName: 'Mo', operativeMode: true, isActive: true, passwordSet: true },
      'admin-v': { organizationId: HOME, firstName: 'Ada', operativeMode: true, isActive: true, passwordSet: true },
      'boss-home': { organizationId: HOME, firstName: 'Bo', manager: true, isActive: true, passwordSet: true },
      'boss-here': { organizationId: HERE, firstName: 'Lee', manager: true, isActive: true, passwordSet: true },
    },
    memberships: { [VISITOR]: membership('operative', { operativeMode: true }), 'manager-v': membership('manager', { manager: true }), 'admin-v': membership('admin', { adminAccess: true }) },
    lineManagers: { [VISITOR]: { assignedManagerUserIds: ['manager-v'] } },
    names: { [VISITOR]: { firstName: 'Sam', surname: 'Here' } },
    pay: { [VISITOR]: { employmentType: 'self_employed', dayRate: 250, payBasis: 'day' } },
    config: null,
    sheet: {},
    ...change,
  }
  const sheet = {
    id: SHEET_ID,
    data: {
      userId: VISITOR, weekStartKey: '2026-11-16', weekEndKey: '2026-11-30', weekStart: new Date('2026-11-16T00:00:00Z'), weekEnd: new Date('2026-11-30T00:00:00Z'),
      operativeSignedAt: new Date(signedAt), operativeSignedBookingsSignedAt: new Date(signedAt),
      operativeSignedBookings: [{ bookingId: 'B1', collection: 'bookings', fingerprint, personId: VISITOR, place: 'job|j1', amountPence: 25000 }],
      ...w.sheet,
    },
  }
  const pick = (rows, ids) => Object.fromEntries(ids.filter((id) => rows[id]).map((id) => [id, rows[id]]))
  const told = new Map()
  const marked = []
  const store = {
    organization: async () => w.org,
    user: async (uid) => w.users[uid] ?? null,
    usersOfOrganization: async (orgId) => Object.entries(w.users).filter(([, data]) => data.organizationId === orgId).map(([id, data]) => ({ id, data })),
    usersByIds: async (ids) => Object.entries(pick(w.users, ids)).map(([id, data]) => ({ id, data })),
    memberships: async (_org, ids) => pick(w.memberships, ids),
    memberLineManagers: async (_org, ids) => pick(w.lineManagers, ids),
    memberName: async (_org, uid) => w.names[uid] ?? null,
    platformConfig: async () => w.config,
    payProfile: async (_org, ids) => ids.filter((id) => w.pay[id]).map((id) => ({ id, data: w.pay[id] }))[0] ?? null,
    operative: async () => null,
    operativesByEmail: async () => [],
    userEmailClaim: async () => null,
    usersListingFormerId: async () => [],
    tombstone: async () => null,
    sheet: async () => null,
    historyForUserIds: async () => [],
    timesheetsCovering: async (_org, uids) => (uids.includes(VISITOR) ? [sheet] : []),
    sheetsEndingFrom: async () => ({ rows: [sheet], limitReached: false }),
    bookingsBetween: async () => ({ complete: true, rows: [{ collection: 'bookings', id: 'B1', data: booking }] }),
    markPayChange: async (_org, id, build) => {
      if (!build(sheet.data)) return 'skipped'
      marked.push(id)
      return 'marked'
    },
    createNotification: async (_org, id, fields) => {
      told.set(id, fields)
      return 'created'
    },
  }
  const options = { store, canonical, logger: quiet }
  return {
    marked,
    told: () => [...told.values()].map((fields) => [fields.userId, fields.type]),
    messages: () => [...told.values()].map((fields) => fields.message),
    rate: () => createTimesheetPayChangeNotice(options).handle({ orgId: HERE, rowId: 'h1', row: { userId: VISITOR, dayRate: 300, payBasis: 'day', effectiveAt: new Date('2026-11-19T00:00:00Z'), updatedBy: 'boss-here' } }),
    hours: () => {
      const policy = { standardDayStart: '07:00', standardDayEnd: '16:00' }
      const before = { ...w.org, payrollTimePolicy: policy }
      const after = { ...before, payrollTimePolicy: { ...policy, standardDayEnd: '15:00' }, payrollTimePolicyPrior: policy, payrollTimePolicyEffectiveFrom: '2026-11-19' }
      return createTimesheetWorkingHoursChangeNotice(options).handle({ orgId: HERE, before, after })
    },
    booking: () => createTimesheetBookingNotice({ ...options, now: () => signedAt + 86400000 }).handle({ orgId: HERE, collection: 'bookings', bookingId: 'B1', before: booking, after: { ...booking, workStartTime: '08:00' } }),
  }
}

const CHANGED = 'timesheet_bookings_changed'
const TO_SIGN_OFF = 'timesheet_pending_manager_signoff'

for (const change of ['rate', 'hours']) {
  test(`a changed ${change} marks the sheet of somebody whose own company is another one and tells them, then their line manager here`, async () => {
    const signed = world()
    await signed[change]()
    assert.deepEqual([signed.marked, signed.told()], [[SHEET_ID], [[VISITOR, CHANGED]]])
    const counterSigned = world({ sheet: signedOff })
    await counterSigned[change]()
    assert.deepEqual([counterSigned.marked, counterSigned.told()], [[SHEET_ID], [['manager-v', TO_SIGN_OFF]]])
    // The name they have here, not the one on their account.
    assert.match(counterSigned.messages()[0], /^Sam Here's pay changed/)
  })

  test(`a changed ${change}: with no line manager here the admins here are told, a visiting one too, never the manager at home`, async () => {
    const w = world({ sheet: signedOff, lineManagers: {} })
    await w[change]()
    assert.deepEqual(w.told(), [['admin-v', TO_SIGN_OFF]])
  })

  test(`a changed ${change}: a member through the membership alone counts; somebody who is not in this company never does`, async () => {
    const org = { countryCode: 'GB', creatorUserId: 'creator-1', members: { 'manager-v': 'manager' } }
    const listed = world({ org })
    await listed[change]()
    assert.deepEqual([listed.marked, listed.told()], [[SHEET_ID], [[VISITOR, CHANGED]]])
    const gone = world({ org, memberships: {} })
    await gone[change]()
    assert.deepEqual([gone.marked, gone.told()], [[], []])
  })

  test(`a changed ${change}: the employment type and the self-sign switch are this company's`, async () => {
    const paye = world({ pay: { [VISITOR]: { employmentType: 'paye' } } })
    await paye[change]()
    const selfSigned = world({ memberships: { [VISITOR]: membership('admin', { adminAccess: true, timesheetSelfSign: true }) } })
    await selfSigned[change]()
    assert.deepEqual([paye.marked, paye.told(), selfSigned.marked, selfSigned.told()], [[], [], [], []])
  })
}

test('the rate somebody has at their own company is never read here', async () => {
  // No pay kept here yet: the working hours cannot be priced, so nothing is marked on another company's rate.
  const w = world({ pay: {} })
  await w.hours()
  assert.deepEqual([w.marked, w.told()], [[], []])
})

test('a changed booking tells somebody whose own company is another one', async () => {
  const signed = world()
  await signed.booking()
  assert.deepEqual(signed.told(), [[VISITOR, CHANGED]])
  // Through the membership alone too; not once they have left, nor while this company has them switched off.
  const org = { countryCode: 'GB', members: {} }
  const listed = world({ org })
  await listed.booking()
  assert.deepEqual(listed.told(), [[VISITOR, CHANGED]])
  const gone = world({ org, memberships: {} })
  await gone.booking()
  const off = world({ memberships: { [VISITOR]: membership('operative', { operativeMode: true }, { accountActive: false }) } })
  await off.booking()
  // PAYE here: the day is not on a timesheet.
  const paye = world({ pay: { [VISITOR]: { employmentType: 'paye' } } })
  await paye.booking()
  assert.deepEqual([gone.told(), off.told(), paye.told()], [[], [], []])
})

test('own people keep the users document; their visiting line manager is told', async () => {
  const users = {
    [VISITOR]: { organizationId: HERE, firstName: 'Own', surname: 'Person', employmentType: 'self_employed', dayRate: 250, payBasis: 'day', isActive: true, assignedManagerUserIds: ['manager-v'] },
    'manager-v': { organizationId: HOME, firstName: 'Mo', operativeMode: true, isActive: false, passwordSet: true },
    'admin-1': { organizationId: HERE, firstName: 'Ada', adminAccess: true, isActive: true, passwordSet: true },
  }
  const org = { countryCode: 'GB', members: { 'manager-v': 'manager' } }
  for (const change of ['rate', 'hours']) {
    const w = world({ users, org, names: {}, pay: {}, sheet: signedOff, memberships: { 'manager-v': membership('manager', { manager: true }) } })
    await w[change]()
    assert.deepEqual([w.marked, w.told()], [[SHEET_ID], [['manager-v', TO_SIGN_OFF]]])
    assert.match(w.messages()[0], /^Own Person's pay changed/)
  }
})

test('while private pay is on, a changed booking reads the employment type from the pay profile for own people too', async () => {
  // The account still says PAYE: with private pay on, a change of employment type is saved on the pay profile alone.
  const users = { [VISITOR]: { organizationId: HERE, employmentType: 'paye', isActive: true, passwordSet: true } }
  const w = world({ users, org: { countryCode: 'GB' }, memberships: {}, config: { privatePay: true } })
  await w.booking()
  assert.deepEqual(w.told(), [[VISITOR, CHANGED]])
})

test('somebody who becomes PAYE after the days they signed is still told when those days change', async () => {
  // Stored as Firestore gives it back: an object with toMillis, not a Date.
  const from = (day) => ({ toMillis: () => Date.parse(`${day}T00:00:00Z`) })
  const own = (day) => ({ [VISITOR]: { organizationId: HERE, employmentType: 'paye', employmentTypeTransitionFrom: 'self_employed', employmentTypeEffectiveAt: from(day), dayRate: 250, payBasis: 'day', isActive: true, passwordSet: true } })
  for (const change of ['rate', 'hours', 'booking']) {
    const later = world({ users: own('2026-12-01'), org: { countryCode: 'GB' }, memberships: {} })
    await later[change]()
    const already = world({ users: own('2026-11-01'), org: { countryCode: 'GB' }, memberships: {} })
    await already[change]()
    assert.deepEqual([change, later.told(), already.told()], [change, [[VISITOR, CHANGED]], []])
  }
})
