/** Point 66: a manager booked by somebody else gets "You've Been Booked", through web's own store on the in-memory Firestore. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Project, User } from '../../types/index.ts'
import type { SaveManagerSiteBookingInput } from './managerScheduleStore.ts'
import { loadWithFakeFirestore, resetFirestore, signInAs, store } from '../testing/firestoreFake.ts'

const { useBookingStore } = loadWithFakeFirestore<typeof import('./bookingStore.ts')>('../stores/bookingStore.ts')
const { useManagerScheduleStore } = loadWithFakeFirestore<typeof import('./managerScheduleStore.ts')>('../stores/managerScheduleStore.ts')
const { useAuthStore } = loadWithFakeFirestore<typeof import('./authStore.ts')>('../stores/authStore.ts')
const { useOrgUserStore } = loadWithFakeFirestore<typeof import('./siteAuditStore.ts')>('../stores/siteAuditStore.ts')
const { useProjectStore } = loadWithFakeFirestore<typeof import('./projectStore.ts')>('../stores/projectStore.ts')
const { flushBookingNotices } = loadWithFakeFirestore<typeof import('../notifications/bookingNotices.ts')>('../notifications/bookingNotices.ts')

const ORG = 'org-1'
const user = (id: string, firstName: string, role: string) =>
  ({ id, email: `${id}@site.example`, firstName, surname: 'Lee', role, organizationId: ORG, isActive: true, passwordSet: true, permissions: {}, formerUserIds: [] }) as unknown as User
const ann = user('u-ann', 'Ann', 'admin')
const pat = user('u-pat', 'Pat', 'manager')

async function told(actor: User, bookings: Array<Partial<SaveManagerSiteBookingInput>>) {
  resetFirestore({ [`organizations/${ORG}`]: { name: 'Site Ltd' } })
  signInAs(actor.id)
  useAuthStore.setState({ user: actor })
  useOrgUserStore.setState({ users: [ann, pat] })
  useProjectStore.setState({ projects: [{ id: 'job-1', jobNumber: 'C12', siteName: 'Station Road', collection: 'projects' } as unknown as Project], smallWorks: [] })
  for (const booking of bookings) {
    await useManagerScheduleStore.getState().saveManagerSiteBooking(ORG, { userId: pat.id, date: new Date(), timeSlot: 'Full Day', locationType: 'project', ...booking } as SaveManagerSiteBookingInput)
  }
  // The notice is put together after the save, and waits for more bookings of the same save.
  for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setTimeout(resolve, 5))
  flushBookingNotices()
  for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setTimeout(resolve, 5))
  return [...store].filter(([path]) => path.includes('/notifications/')).map(([, row]) => row)
}

test('point 66: a manager booked on a job for two days gets one notice, and one off a job names the place', async () => {
  const days = [new Date(Date.UTC(2026, 11, 28, 12)), new Date(Date.UTC(2026, 11, 29, 12))]
  const [row, ...more] = await told(ann, days.map((date) => ({ date, locationId: 'job-1' })))
  assert.deepEqual([more, row.type, row.title, row.userId, row.relatedId, row.dayKey, row.catalogue], [[], 'booking_created', "You've Been Booked", 'u-pat', 'job-1', '2026-12-28', 'projects'])
  assert.equal(row.message, 'Ann Lee booked you for C12 Station Road on 28 Dec 2026, 29 Dec 2026.')

  const office = await told(ann, [{ date: days[0], locationType: 'office' }, { date: days[0], locationType: 'custom', customLocationName: 'Yard' }])
  assert.deepEqual(office.map((each) => [each.message, each.userId]).sort(), [
    ['Ann Lee booked you for Office on 28 Dec 2026.', 'u-pat'],
    ['Ann Lee booked you for Yard on 28 Dec 2026.', 'u-pat'],
  ])
})

test('point 66: a manager who books themselves is told nothing', async () => {
  assert.deepEqual(await told(pat, [{ locationId: 'job-1' }, { locationType: 'office' }]), [])
})

test('a booking moved between the two booking lists tells nobody "You\'ve Been Booked"; a new one still does', async () => {
  await told(ann, [{ locationType: 'office' }])
  for (const path of [...store.keys()]) if (path.includes('/notifications/')) store.delete(path)
  const from = useManagerScheduleStore.getState().managerSiteBookings.at(-1)!
  const labour = { operativeId: pat.id, projectId: 'job-1', date: new Date(), timeSlot: 'Full Day', bookedBy: 'Ann Lee', status: 'Confirmed', notes: '', organizationId: ORG }
  const settled = async () => {
    for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setTimeout(resolve, 5))
    flushBookingNotices()
    for (let turn = 0; turn < 20; turn++) await new Promise((resolve) => setTimeout(resolve, 5))
    return [...store].filter(([path]) => path.includes('/notifications/')).map(([, row]) => row.type)
  }
  await useBookingStore.getState().moveManagerSiteBookingIntoBookings(labour as never, from.id)
  assert.equal(store.has(`organizations/${ORG}/managerSiteBookings/${from.id}`), false, 'moved')
  assert.equal([...store.keys()].filter((path) => path.startsWith(`organizations/${ORG}/bookings/`)).length, 1)
  assert.deepEqual((await settled()).filter((type) => type === 'booking_created'), [])
  await useBookingStore.getState().createBooking(labour as never)
  assert.deepEqual((await settled()).filter((type) => type === 'booking_created'), ['booking_created'])
})
