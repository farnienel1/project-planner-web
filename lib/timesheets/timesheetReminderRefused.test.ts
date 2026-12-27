/** A reminder the rules refused is not tried again by the same open tab; one that got no answer is. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { User } from '../../types/index.ts'
import { loadWithFakeFirestore, resetFirestore, signInAs, store, weakSignal, writes } from '../testing/firestoreFake.ts'

const { deliverDueTimesheetSubmissionReminders } = loadWithFakeFirestore<typeof import('./deliverTimesheetSubmissionReminders.ts')>('../timesheets/deliverTimesheetSubmissionReminders.ts')

// Reminded yesterday at 08:00, to be submitted by tomorrow: due at any time of today.
const payday = new Intl.DateTimeFormat('en-GB', { weekday: 'long', timeZone: 'Europe/London' }).format(new Date(Date.now() + 2 * 86_400_000)).toLowerCase()
const person = (id: string) =>
  ({ id, email: `${id}@site.test`, firstName: id, surname: 'Lee', role: 'operative', employmentType: 'self_employed', isActive: true, permissions: { operativeMode: true } }) as unknown as User

test('a refused reminder is remembered by the open tab', async () => {
  resetFirestore({ 'organizations/org': { name: 'Acme', countryCode: 'GB', invoicing: { paymentRunMode: 'recurring_timeframe', recurringPaymentDay: payday } } })
  signInAs('sam')
  const row = () => [...store.keys()].find((path) => path.includes('/notifications/'))
  weakSignal.lostAnswers = 1 // refused
  assert.equal(await deliverDueTimesheetSubmissionReminders('org', [person('sam')]), 0)
  store.delete(row() ?? '')
  const asked = writes.length
  assert.equal(await deliverDueTimesheetSubmissionReminders('org', [person('sam')]), 0)
  assert.equal(writes.length, asked, 'not asked again')
  assert.equal(await deliverDueTimesheetSubmissionReminders('org', [person('sam'), person('kim')]), 1, 'somebody else still gets theirs')
})
