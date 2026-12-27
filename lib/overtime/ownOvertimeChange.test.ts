/** Rulebook §25: a person's own ✓ ✕ ⚙ on their overtime, while somebody else has the same booking open. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { OVERTIME_BOOKING_CHANGED_MEANWHILE_MESSAGE, overtimeRequestLineFields } from '../canonical/index.ts'
import { FakeTimestamp, loadWithFakeFirestore, resetFirestore, signInAs, store, trouble } from '../testing/firestoreFake.ts'

const { applyDirectOvertime, returnOvertimeRequest } = loadWithFakeFirestore<typeof import('./overtimeData.ts')>('../overtime/overtimeData.ts')

const PATH = 'organizations/org/bookings/B1'
const REVIEW = 'organizations/org/overtimeReviews/SAM_B1'
const TOMBSTONE = 'organizations/org/deletedBookings/B1'
/** Wednesday 9 Dec 2026, Europe/London. */
const stored = (start: string, end: string) => ({
  id: 'B1', operativeId: 'SAM', projectId: 'JOB-1', bookedBy: 'LEE', bookedByName: 'Lee',
  date: new FakeTimestamp(Date.UTC(2026, 11, 9)), timeSlot: 'Custom hours', workStartTime: start, workEndTime: end, status: 'Confirmed',
})
const shown = (start: string, end: string) => ({
  id: 'B1', collection: 'bookings', personId: 'SAM', dayKey: '2026-12-09', timeSlot: 'Custom hours',
  workStartTime: start, workEndTime: end, isBreakRemoved: false, otMultiplierOverride: null, status: 'Confirmed', jobId: 'JOB-1',
})
const strike = (start: string, end: string, assignedManagerUserIds: string[] = [], action = 'strike') => {
  const person = { id: 'SAM', email: 'sam@site.test', firstName: 'Sam', surname: 'Lee', isActive: true, permissions: {}, assignedManagerUserIds }
  const boss = { id: 'BOSS', email: 'boss@site.test', firstName: 'Bo', surname: 'Hill', isActive: true, permissions: { adminAccess: true } }
  signInAs('SAM')
  return applyDirectOvertime({
    organizationId: 'org', booking: shown(start, end), action: { action }, organization: { countryCode: 'GB' },
    timeZone: 'Europe/London', person, users: [person, boss], job: null,
  } as never)
}

test('✕ on overtime takes the overtime off the booking, with its review', async () => {
  resetFirestore({ [PATH]: stored('07:30', '18:00') })
  assert.equal(await strike('07:30', '18:00'), true)
  assert.notEqual(store.get(PATH)?.workEndTime, '18:00')
  assert.equal(store.get(REVIEW)?.decision, 'trimmed')
})

test('✕ never writes over a booking the office changed a moment before', async () => {
  resetFirestore({ [PATH]: stored('07:30', '20:00') })
  await assert.rejects(strike('07:30', '18:00'), { message: OVERTIME_BOOKING_CHANGED_MEANWHILE_MESSAGE })
  assert.equal(store.get(PATH)?.workEndTime, '20:00')
  assert.equal(store.has(REVIEW), false)
})

test('nor one changed while the ✕ is being saved, and an evening the office moved into the day is not deleted', async () => {
  resetFirestore({ [PATH]: stored('18:00', '20:00') })
  trouble.meanwhile.push(() => store.set(PATH, stored('08:00', '12:00')))
  await assert.rejects(strike('18:00', '20:00'), { message: OVERTIME_BOOKING_CHANGED_MEANWHILE_MESSAGE })
  assert.equal(store.get(PATH)?.workStartTime, '08:00')
  assert.equal(store.has(TOMBSTONE), false)
})

test('a booking deleted meanwhile stays deleted', async () => {
  resetFirestore({})
  await assert.rejects(strike('07:30', '18:00'), { message: OVERTIME_BOOKING_CHANGED_MEANWHILE_MESSAGE })
  assert.equal(store.has(PATH), false)
  assert.equal(store.has(REVIEW), false)
  // Somebody who may not see every booking is refused one that is gone: the same words, never the permission text.
  store.get = (path) => {
    if (path === PATH && !store.has(path)) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' })
    return Map.prototype.get.call(store, path)
  }
  await assert.rejects(strike('07:30', '18:00'), { message: OVERTIME_BOOKING_CHANGED_MEANWHILE_MESSAGE })
  // Unless this press deleted it itself and only its answer was dropped.
  resetFirestore({ [PATH]: stored('18:00', '20:00') })
  trouble.lostAnswers = 1
  assert.equal(await strike('18:00', '20:00').finally(() => Reflect.deleteProperty(store, 'get')), true)
  assert.equal(store.has(TOMBSTONE), true)
})

/** The people told about B1, by inbox row. */
const told = () => [...store].filter(([path]) => /notifications\//.test(path)).map(([, row]) => String(row.userId))

test('a dropped answer: the change is saved once, is never called somebody else\'s, and the notice goes out once', async () => {
  for (const [start, end, left] of [['07:30', '18:00', true], ['18:00', '20:00', false]] as const) {
    resetFirestore({ [PATH]: stored(start, end) })
    trouble.lostAnswers = 1
    assert.equal(await strike(start, end, ['BOSS']), true)
    assert.equal(store.has(PATH), left)
    assert.equal(store.has(TOMBSTONE), !left)
    assert.equal(store.get(REVIEW)?.decision, left ? 'trimmed' : 'deleted')
    assert.deepEqual(told(), ['BOSS'])
  }
  // When the step runs again because somebody else saved in between, it is still theirs.
  resetFirestore({ [PATH]: stored('07:30', '18:00') })
  trouble.meanwhile.push(() => store.set(PATH, stored('07:30', '19:00')))
  await assert.rejects(strike('07:30', '18:00', ['BOSS']), { message: OVERTIME_BOOKING_CHANGED_MEANWHILE_MESSAGE })
  assert.deepEqual(told(), [])
  // A ✓ changes no booking: its review is saved also when the step runs again over an unchanged one.
  resetFirestore({ [PATH]: stored('07:30', '18:00') })
  trouble.meanwhile.push(() => store.set(PATH, { ...stored('07:30', '18:00'), notes: 'Gate B' }))
  assert.equal(await strike('07:30', '18:00', ['BOSS'], 'approve'), true)
  assert.equal(store.get(REVIEW)?.decision, 'approved')
})

test('the notice of a Return names a line manager without a name by their email address, as the iPhone', async () => {
  const organization = { countryCode: 'GB' }
  const line = overtimeRequestLineFields({ booking: shown('07:30', '18:00') as never, organization, timeZone: 'Europe/London', proposal: { action: 'keep' } })
  resetFirestore({
    [PATH]: stored('07:30', '18:00'),
    'organizations/org/overtimeRequests/R1': { userId: 'SAM', rangeStart: '2026-12-01', rangeEnd: '2026-12-31', status: 'pending', lines: [line], createdAt: new FakeTimestamp(1) },
  })
  const sam = { id: 'SAM', email: 'sam@site.test', firstName: 'Sam', surname: 'Lee', isActive: true, permissions: {}, lineManagerIds: ['BOSS'] }
  const boss = { id: 'BOSS', email: 'boss@site.test', firstName: '', surname: '', isActive: true, permissions: { adminAccess: true } }
  signInAs('BOSS')
  await returnOvertimeRequest({
    organizationId: 'org', requestId: 'R1', decisions: { B1: { action: 'approve' } }, organization, timeZone: 'Europe/London',
    decider: boss, requester: sam, users: [sam, boss], requesterIds: ['SAM'],
  } as never)
  const notices = [...store].filter(([path]) => /notifications\//.test(path)).map(([, row]) => row)
  assert.deepEqual(notices.map((row) => row.userId), ['SAM'])
  assert.match(String(notices[0].message), /boss@site\.test/)
})

test('a Return whose answer was lost is saved, and the person is told once; one another manager decided first is not ours', async () => {
  const organization = { countryCode: 'GB' }
  const line = overtimeRequestLineFields({ booking: shown('07:30', '18:00') as never, organization, timeZone: 'Europe/London', proposal: { action: 'keep' } })
  const request = { userId: 'SAM', rangeStart: '2026-12-01', rangeEnd: '2026-12-31', status: 'pending', lines: [line], createdAt: new FakeTimestamp(1) }
  const sam = { id: 'SAM', email: 'sam@site.test', firstName: 'Sam', surname: 'Lee', isActive: true, permissions: {}, lineManagerIds: ['BOSS'] }
  const boss = { id: 'BOSS', email: 'boss@site.test', firstName: 'Bo', surname: 'Hill', isActive: true, permissions: { adminAccess: true } }
  const giveBack = () => {
    resetFirestore({ [PATH]: stored('07:30', '18:00'), 'organizations/org/overtimeRequests/R1': request })
    signInAs('BOSS')
    return returnOvertimeRequest({
      organizationId: 'org', requestId: 'R1', decisions: { B1: { action: 'approve' } }, organization, timeZone: 'Europe/London',
      decider: boss, requester: sam, users: [sam, boss], requesterIds: ['SAM'],
    } as never)
  }
  const told = () => [...store].filter(([path]) => /notifications\//.test(path)).map(([, row]) => row.userId)
  const usual = await giveBack()
  const pending = giveBack()
  trouble.lostAnswers = 1
  assert.deepEqual(await pending, usual)
  assert.equal(trouble.lostAnswers, 0, 'the answer was lost once')
  assert.deepEqual(told(), ['SAM'])
  const second = giveBack()
  trouble.meanwhile.push(() => store.set('organizations/org/overtimeRequests/R1', { ...request, status: 'approved', decidedBy: 'KIM' }))
  await assert.rejects(second)
  assert.deepEqual(told(), [])
  // The same manager on another device, with another decision: that one stands, and this press says it did not save.
  const third = giveBack()
  trouble.lostAnswers = 1
  trouble.meanwhile.push(() => undefined, () => store.set('organizations/org/overtimeRequests/R1', { ...request, status: 'approved', decidedBy: 'BOSS', decisions: { B1: { action: 'strike' } } }))
  await assert.rejects(third)
})

test('somebody else\'s change is never taken for this press\'s own, and a booking given to somebody else is left alone', async () => {
  // The office deletes the all-overtime booking while its ✕ is on the way: gone, but not by this press.
  resetFirestore({ [PATH]: stored('18:00', '20:00') })
  trouble.meanwhile.push(() => store.delete(PATH))
  await assert.rejects(strike('18:00', '20:00', ['BOSS']), { message: OVERTIME_BOOKING_CHANGED_MEANWHILE_MESSAGE })
  assert.deepEqual([store.has(REVIEW), store.has(TOMBSTONE), told()], [false, false, []])
  // The same hours, now Kim's.
  resetFirestore({ [PATH]: { ...stored('07:30', '18:00'), operativeId: 'KIM' } })
  await assert.rejects(strike('07:30', '18:00', ['BOSS']), { message: OVERTIME_BOOKING_CHANGED_MEANWHILE_MESSAGE })
  assert.deepEqual([store.get(PATH)?.workEndTime, store.has(REVIEW), told()], ['18:00', false, []])
  // The same id in another letter case is the same person.
  resetFirestore({ [PATH]: { ...stored('07:30', '18:00'), operativeId: 'sam' } })
  assert.equal(await strike('07:30', '18:00'), true)
})
