/** The overtime reopen notices web writes, through its own code on the in-memory Firestore. */
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'
import { notificationDocumentId, overtimeBookingFingerprint } from '../canonical/index.ts'
import { loadWithFakeFirestore, resetFirestore, signInAs, writes } from '../testing/firestoreFake.ts'

const { notifyOvertimeLineReopened } = loadWithFakeFirestore<typeof import('./overtimeReopenNotice.ts')>('../overtime/overtimeReopenNotice.ts')

const person = (id: string, over = {}) => ({ id, email: `${id.toLowerCase()}@site.test`, firstName: id, surname: 'Lee', isActive: true, passwordSet: true, permissions: {}, ...over })
const before = { id: 'b1', collection: 'bookings', personId: 'SAM', dayKey: '2026-12-09', timeSlot: 'CUSTOM_HOURS', workStartTime: '06:30', workEndTime: '14:00', status: 'Confirmed', jobNumber: 'J-1' }
const CHANGE = 'aaaaaaaa-1111-4222-8333-444444444444'

test('189: each overtime reopen notice is written under the id the rulebook gives it', async () => {
  resetFirestore({ 'organizations/org/overtimeReviews/SAM_b1': { userId: 'SAM', bookingId: 'b1', collection: 'bookings', decision: 'approved', fingerprint: overtimeBookingFingerprint(before as never), requestId: 'R1' } })
  signInAs('ADA')
  const uuid = mock.method(globalThis.crypto, 'randomUUID', () => CHANGE)
  await notifyOvertimeLineReopened({
    organizationId: 'org', before, after: null, organization: { countryCode: 'GB' }, timeZone: 'Europe/London', operatives: [],
    users: [
      person('SAM', { employmentType: 'paye', permissions: { operativeMode: true }, assignedManagerUserIds: ['LEE'] }),
      person('LEE', { permissions: { manager: true } }),
      person('ADA', { permissions: { adminAccess: true } }),
    ],
  } as never)
  uuid.mock.restore()
  assert.deepEqual(
    writes.map((write) => write.path),
    ['SAM', 'LEE'].map((id) => `organizations/org/notifications/${notificationDocumentId(`overtimeReopened|${CHANGE.toUpperCase()}|b1|${id}`)}`)
  )
})
