// Rulebook 1.146.0 (Android launch P214–P216, P72, P132, P133, P247, P248, P303, P116).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { paymentRunSettings } from '../testing/r1146Golden.fixtures.ts'
import * as R from './index.ts'

const ZONE = 'Europe/London'
const MON = '2026-12-21'
const person = (id: string, extra: object = {}) => ({
  id, firstName: id, surname: 'X', email: `${id.toLowerCase()}@site.test`, isActive: true, passwordSet: true, role: 'operative',
  permissions: { operativeMode: true }, ...extra,
})
const candidates = (extra: object = {}) =>
  R.bookLabourCandidates({
    dayKey: MON, timeZone: ZONE, users: [], operatives: [], bookings: [], managerSiteBookings: [], holidays: [],
    warningDetection: { includeWeekendsForUnbookedLabour: false, excludedUserIdsFromUnbookedWarnings: [] },
    payrollPolicy: R.DEFAULT_PAYROLL_POLICY, bankHolidayDayKeys: [], scope: null, ...extra,
  } as never)
const leave = (userId: string, extra: object = {}) => ({
  id: `h-${userId}`, userId, startDayKey: MON, endDayKey: MON, dayKeyTimeZone: ZONE, timeSlot: 'AM', status: 'approved', ...extra,
})

test('P214 bookLabourCandidates: a booking or leave under any id of the person counts, whatever its letter case', () => {
  const users = [person('Ann', { formerUserIds: ['Old-Ann'] }), person('Bo')]
  const operatives = [{ id: 'ROW-BO', email: 'BO@SITE.TEST', isActive: true, firstName: 'Bo', lastName: 'X' }]
  const day = (id: string, operativeId: string) => ({ id, operativeId, date: `${MON}T12:00:00Z`, timeSlot: 'FULL_DAY', status: 'Confirmed' })
  assert.deepEqual(candidates({ users, operatives }).map((row) => row.userId).sort(), ['Ann', 'Bo'])
  assert.deepEqual(candidates({ users, operatives, bookings: [day('1', 'old-ann'), day('2', 'row-bo')] }), [])
  assert.deepEqual(candidates({ users, operatives, holidays: [leave('OLD-ANN', { timeSlot: 'FULL DAY' })] }).map((row) => row.userId), ['Bo'])
  assert.equal(candidates({ users, operatives }).find((row) => row.userId === 'Bo')?.bookingOperativeId, 'ROW-BO')
})

test('P214 bookLabourCandidates: half-day leave is listed with the hours to book; a bank holiday and an excluded person are not', () => {
  const users = [person('Ann'), person('Bo')]
  const ann = candidates({ users, holidays: [leave('ann')] }).find((row) => row.userId === 'Ann')
  assert.ok(ann?.leaveCover)
  assert.equal(ann.leaveCover.leaveLabel, 'AM')
  assert.equal(ann.leaveCover.hours?.end, '16:00')
  assert.deepEqual(candidates({ users, bankHolidayDayKeys: [MON] }), [])
  assert.deepEqual(
    candidates({ users, warningDetection: { includeWeekendsForUnbookedLabour: false, excludedUserIdsFromUnbookedWarnings: ['BO'] } }).map((row) => row.userId),
    ['Ann']
  )
})

test('P214 warningScopeListsUnbookedLabour: only a scope that says so hides the list', () => {
  assert.equal(R.warningScopeListsUnbookedLabour(null), true)
  assert.equal(R.warningScopeListsUnbookedLabour({ kind: 'jobs', unbookedLabour: false } as never), false)
})

const draft = (extra: object = {}) =>
  R.bookLabourOperativeDraft({ dayKey: MON, personIds: ['Ann', 'old-ann'], policy: R.DEFAULT_PAYROLL_POLICY, timeZone: ZONE, ...extra } as never)
const booked = (start: string, end: string, extra: object = {}) => ({
  personId: 'OLD-ANN', dayKey: MON, status: 'Confirmed', timeSlot: 'CUSTOM_HOURS', workStartTime: start, workEndTime: end, ...extra,
})

test('P215 bookLabourOperativeDraft: starts where the person is free, on any of their ids', () => {
  assert.deepEqual([draft().start, draft().end], ['07:30', '16:00'])
  assert.deepEqual([draft({ bookings: [booked('07:30', '11:00')] }).start, draft({ bookings: [booked('07:30', '11:00')] }).end], ['11:00', '16:00'])
  assert.equal(draft({ bookings: [booked('07:30', '11:00', { status: 'Cancelled' })] }).start, '07:30')
  assert.equal(draft({ bookings: [booked('07:30', '11:00', { personId: 'someone' })] }).start, '07:30')
  assert.equal(draft({ bookings: [booked('22:00', '09:00', { dayKey: '2026-12-20' })] }).start, '09:00')
  assert.deepEqual([draft({ leaveCoverHours: { start: '11:45', end: '16:00' } }).start], ['11:45'])
})

test('P215 bookLabourOperativeDraft: the hours are the pay rule’s, a Saturday has no Full day, what the person set stays', () => {
  const set = draft({ draft: { start: '07:30', end: '18:00' } })
  assert.equal(set.hours.newHours, 11)
  assert.equal(draft({ draft: { start: '07:30', end: '18:00', isBreakRemoved: true } }).hours.newHours, 11.5)
  assert.equal(draft({ dayKey: '2026-12-19' }).quickSlots.length, 0)
  assert.deepEqual(draft().quickSlots.map((slot) => slot.key), ['full_day'])
})

test('P580 bookLabourOperativeDraft: the quick buttons are the slots a new booking offers, so never AM or PM', () => {
  for (const [dayKey, keys] of [
    [MON, ['full_day']], ['2026-12-18', ['full_day']], ['2026-12-19', []], ['2026-12-20', []],
  ] as const) {
    assert.deepEqual(draft({ dayKey }).quickSlots.map((slot) => slot.key), keys)
    const offered = R.allowedTimeSlotsOnDay(dayKey, null, ZONE)
    assert.equal(offered.includes('AM') || offered.includes('PM'), false)
  }
})

test('P583: start and finish wheels step by 15 minutes, 00:00 to 23:45, with no gap kept between them', () => {
  assert.equal(R.BOOKING_TIME_STEP_MINUTES, 15)
  assert.equal(R.BOOKING_WHEEL_LATEST, '23:45')
  assert.equal(R.bookingWheelTimes('00:07', '24:00').end, R.BOOKING_WHEEL_LATEST)
  assert.equal(R.customHoursTimesError('07:30', '07:45'), null)
  // 1.166.0 (owner 24 Dec): midnight is offered only when it is already the finish.
  assert.deepEqual(R.bookingWheelTimes('16:00', '24:00'), { start: '16:00', end: '23:45', startMoved: false, endMoved: true, midnightFinish: true })
  for (const [start, end] of [['16:00', '23:45'], ['16:00', '23:59'], ['00:00', '00:00'], ['24:00', '16:30'], ['16:00', null]])
    assert.equal(R.bookingWheelTimes(start, end).midnightFinish, false, `${start} ${end}`)
  assert.equal(R.customHoursTimesError('07:30', '07:30'), R.CUSTOM_HOURS_ORDER_MESSAGE)
})

test('P216 personRoleChips', () => {
  assert.deepEqual(R.personRoleChips({ role: 'operative', permissions: { operativeMode: true } } as never), ['Operative'])
  assert.deepEqual(R.personRoleChips({ role: 'manager', permissions: { manager: true } } as never), ['Manager'])
  assert.deepEqual(R.personRoleChips(null), ['User'])
})

test('P72 overtimeReopenedNotifications: who is told, and never the person who changed it', () => {
  const role = (kind: string) => ({ isSuperAdmin: false, isAdmin: kind === 'admin', isManager: kind === 'manager', isOperativeMode: kind === 'operative' })
  const roster = [
    { id: 'Lee', email: 'lee@site.test', isActive: true, passwordSet: true, role: role('manager') },
    { id: 'Ada', email: 'ada@site.test', isActive: true, passwordSet: true, role: role('admin') },
    { id: 'Sam', firstName: 'Sam', surname: 'Paye', email: 'sam@site.test', isActive: true, passwordSet: true, role: role('operative'), employmentType: 'paye', assignedManagerUserIds: ['LEE'], formerUserIds: ['invite-sam'] },
  ]
  const before = { id: 'B1', collection: 'bookings', personId: 'INVITE-SAM', dayKey: '2026-12-09', timeSlot: 'CUSTOM_HOURS', workStartTime: '06:30', workEndTime: '14:00', status: 'Confirmed', jobNumber: 'J-1' }
  const base = {
    organizationId: 'org', before, after: { ...before, workEndTime: '15:00' }, organization: { countryCode: 'GB' }, timeZone: ZONE, roster, actorUserId: 'Ada',
    reviews: [{ userId: 'Sam', bookingId: 'b1', collection: 'bookings', decision: 'approved', fingerprint: R.overtimeBookingFingerprint(before as never), requestId: 'R1' }],
    requests: [],
  }
  const rows = (extra: object = {}) => R.overtimeReopenedNotifications({ ...base, ...extra } as never)
  assert.deepEqual(rows().map((row) => [row.userId, row.type, row.deepLinkUserId]), [
    ['Sam', 'overtime_request_reviewed', null],
    ['Lee', 'overtime_request_submitted', 'Sam'],
  ])
  assert.ok(rows().every((row) => row.actorUserId === 'Ada' && row.relatedId === 'B1' && row.dayKey === '2026-12-09'))
  assert.deepEqual(rows({ actorUserId: 'lee' }).map((row) => row.userId), ['Sam'])
  assert.deepEqual(rows({ after: null }).map((row) => row.userId), ['Sam', 'Lee'], 'a delete reopens the line too')
  assert.deepEqual(rows({ after: before }), [])
  assert.deepEqual(rows({ before: { ...before, personId: 'nobody' }, after: null, reviews: null, requests: null }), [])
  assert.deepEqual(rows({ roster: roster.map((row) => (row.id === 'Sam' ? { ...row, employmentType: 'self_employed' } : row)) }), [])
})

test('P573 overtimeReopenedNotifications: one id per change and person, so a second replay writes nothing new', () => {
  const role = (kind: string) => ({ isSuperAdmin: false, isAdmin: false, isManager: kind === 'manager', isOperativeMode: kind === 'operative' })
  const roster = [
    { id: 'Lee', email: 'lee@site.test', isActive: true, passwordSet: true, role: role('manager') },
    { id: 'Sam', firstName: 'Sam', surname: 'Paye', email: 'sam@site.test', isActive: true, passwordSet: true, role: role('operative'), employmentType: 'paye', assignedManagerUserIds: ['Lee'] },
  ]
  const before = { id: 'b1', collection: 'bookings', personId: 'Sam', dayKey: '2026-12-09', timeSlot: 'CUSTOM_HOURS', workStartTime: '06:30', workEndTime: '14:00', status: 'Confirmed', jobNumber: 'J-1' }
  const input = {
    organizationId: 'org', before, after: null, organization: { countryCode: 'GB' }, timeZone: ZONE, roster, actorUserId: 'Ada',
    reviews: [{ userId: 'Sam', bookingId: 'b1', collection: 'bookings', decision: 'approved', fingerprint: R.overtimeBookingFingerprint(before as never), requestId: 'R1' }],
    requests: [],
  }
  const rows = (changeId?: string | null) => R.overtimeReopenedNotifications({ ...input, changeId } as never)
  const first = rows('QUEUE-1')
  assert.deepEqual(first.map((row) => [row.userId, row.id]), [
    ['Sam', R.notificationDocumentId('overtimeReopened|QUEUE-1|b1|Sam')],
    ['Lee', R.notificationDocumentId('overtimeReopened|QUEUE-1|b1|Lee')],
  ])
  assert.deepEqual(rows('QUEUE-1'), first)
  assert.ok(rows('QUEUE-2').every((row, i) => row.id !== first[i]!.id), 'another change tells them again')
  // Without a change id the answer is what it was: no id key at all, everything else the same.
  for (const none of [undefined, null, '', ' ']) assert.deepEqual(rows(none), first.map(({ id: _id, ...row }) => row))
  assert.ok(rows().every((row) => !('id' in row)))
  // The rows go straight into the create document (§13), and a stored one is refused.
  const written = R.notificationCreateDocument(first[0] as never, 'missing')
  assert.equal(written.ok && written.documentId, first[0]!.id)
  assert.deepEqual(R.notificationCreateDocument(first[0] as never, 'exists'), { ok: false, errors: ['already_stored'] })
})

const NOW = Date.UTC(2026, 11, 22, 12)
const stored = {
  id: 'V1', orgId: 'org', parentType: 'project', parentId: 'P1', parentName: 'Dock Road', origin: 'app', voNumber: 'VO-001', sequence: 1, status: 'open',
  heading: 'Sockets', description: '', createdByUid: 'a', createdByName: 'A', createdAt: NOW - 1000, updatedByUid: 'a', updatedAt: NOW - 1000,
  statusHistory: [{ status: 'open', byUid: 'a', byName: 'A', at: NOW - 1000 }], numberHistory: [],
}
const row = () => R.variationSaveRow('V1', stored as never, { nowMs: NOW })!
const actor = { uid: 'b', name: 'B' }

test('P132 (a) variationFields and variationEditFields: every timestamp is named, an edit writes only what changed', () => {
  const whole = R.variationFields(row())
  for (const path of ['createdAt', 'updatedAt', 'statusHistory.0.at']) assert.ok(whole.timestampFields.includes(path), path)
  const edit = R.variationEditFields(row(), { ...row(), description: 'Level 2' })
  assert.deepEqual(edit.set, { description: 'Level 2' })
  assert.deepEqual(R.variationEditFields(row(), row()).set, {})
})

test('P132 (b) variationStatusChangeFields: submit and close lock the number and stamp the date; reopening unlocks it', () => {
  const at = NOW + 5
  const submitted = R.variationStatusChangeFields(row(), { status: 'submitted', actor, nowMs: at })
  assert.equal(submitted.set.voNumberLocked, true)
  assert.equal(submitted.set.submittedAt, at)
  assert.deepEqual((submitted.set.statusHistory as unknown[]).at(-1), { status: 'submitted', byUid: 'b', byName: 'B', at })
  assert.ok(submitted.timestampFields.includes('statusHistory.1.at') && submitted.timestampFields.includes('submittedAt'))
  const closed = R.variationStatusChangeFields(row(), { status: 'closed', actor, nowMs: at })
  assert.equal(closed.set.closedAt, at)
  const open = R.variationStatusChangeFields(R.variationRowWithStatus(row(), { status: 'submitted', actor, nowMs: at }), { status: 'open', actor, nowMs: at + 1 })
  assert.equal(open.set.voNumberLocked, false)
  assert.equal(open.set.status, 'open')
})

test('P132 (e) and P133 a new variation: the number is asked for, kept as typed, and never one already issued', () => {
  const existing = [{ id: 'V1', voNumber: 'VO-001', sequence: 1, isDeleted: true }, { id: 'V2', voNumber: 'VO-004', sequence: 6, numberHistory: [{ from: 'VO-002', to: 'VO-004' }] }]
  assert.equal(R.newVariationNumberChoice('', existing as never).error, R.VARIATION_NUMBER_REQUIRED_MESSAGE)
  assert.match(String(R.newVariationNumberChoice('vo-001', existing as never).error), /already used/)
  assert.match(String(R.newVariationNumberChoice('VO-002', existing as never).error), /already used/)
  assert.deepEqual(R.newVariationNumberChoice(' X9 ', existing as never), { voNumber: 'X9', error: null })
  const input = { id: 'N', organizationId: 'org', parentType: 'project', parentId: 'P1', parentName: 'Dock', heading: 'H', existing, actor, nowMs: NOW }
  const tracker = R.newVariationRow({ ...input, origin: 'tracker', tracker: { prefix: 'VO-', padding: 3 } } as never)
  assert.equal(tracker.row?.voNumber, 'VO-005')
  assert.equal(tracker.row?.sequence, 7)
  assert.equal(tracker.row?.description, R.VARIATION_TRACKER_ADDED_DESCRIPTION)
  assert.equal(R.newVariationRow({ ...input, voNumber: 'VO-004' } as never).row, null)
})

test('P247 variationRenumberCopyWrites: both settings copies carry the new number, position and history', () => {
  const set = { voNumber: 'VO-002', sequence: 2, numberHistory: [{ from: 'VO-001', to: 'VO-002', at: NOW, byUid: 'b' }] }
  const writes = R.variationRenumberCopyWrites({ variationId: 'V1', stored, set, item: { ...stored }, actorUserId: 'b', atMs: NOW } as never)
  assert.equal(writes.item?.fields.voNumber, 'VO-002')
  assert.ok(writes.item?.timestampFields.includes('numberHistory.0.at'))
  assert.equal(writes.log?.fields.voNumber, 'VO-002')
  assert.equal(writes.log?.fields.sequence, 2)
  assert.equal(R.variationRenumberCopyWrites({ variationId: 'V1', stored, set, item: null, actorUserId: 'b', atMs: NOW } as never).item, null)
  assert.deepEqual(R.variationCopyDocumentIds({ variationId: 'V1', parentId: 'P1' }), { item: 'variationItem_V1', log: 'variations_P1' })
})

test('P248 variation notices: the job’s managers, never the actor, never anyone else', () => {
  const roster = ['m1', 'm2', 'op'].map((id) => ({ id, isActive: true, passwordSet: true, role: { isManager: id !== 'op', isAdmin: false, isSuperAdmin: false, isOperativeMode: id === 'op' } }))
  const input = { organizationId: 'org', roster, jobManagerUserIds: ['m1', 'm2'], actorUserId: 'm2' }
  const added = R.variationAddedNotices({ ...input, variation: { id: 'V1', voNumber: 'VO-001', origin: 'app', parentName: 'Dock', parentType: 'project' } } as never)
  assert.deepEqual(added.map((notice) => [notice.userId, notice.type, notice.relatedId]), [['m1', 'variation', 'V1']])
  const renumbered = R.variationRenumberedNotices({ ...input, parentId: 'P1', parentName: 'Dock', actorName: 'B' } as never)
  assert.deepEqual(renumbered.map((notice) => [notice.userId, notice.type, notice.relatedId]), [['m1', 'variation_renumbered', 'P1']])
})

test('P303 the trade: a section of Edit user, and only a changed trade must be complete', () => {
  assert.equal(R.editUserTradeError({ tradeTypePreset: 'Other' } as never, { tradeTypePreset: 'Other' } as never), null)
  assert.equal(R.editUserTradeError({}, { tradeTypePreset: 'Plumber' } as never), null)
  assert.equal(R.editUserTradeError({}, { tradeTypePreset: 'Other', tradeTypeCustom: ' ' } as never), R.EDIT_USER_TRADE_REQUIRED_MESSAGE)
})

test('P116 paymentRunSettingsAfterModeChange gives what web saves today', () => {
  // Recorded from web's Settings → Payment runs Save at 1.144.0 (`lib/testing/r1146Golden.json`), before this function existed.
  const { paymentRuns } = JSON.parse(readFileSync(join(process.cwd(), 'lib/testing/r1146Golden.json'), 'utf8')) as {
    paymentRuns: Record<string, { saved: unknown }>
  }
  let checked = 0
  for (const [name, settings] of Object.entries(paymentRunSettings())) {
    for (const mode of ['date_ranges', 'recurring_timeframe'] as const) {
      const next = JSON.parse(JSON.stringify(R.paymentRunSettingsAfterModeChange(settings, mode).saved))
      assert.deepEqual(next, paymentRuns[`${name} -> ${mode}`].saved, `${name} -> ${mode}`)
      checked += 1
    }
  }
  assert.equal(checked, Object.keys(paymentRuns).length)
})
