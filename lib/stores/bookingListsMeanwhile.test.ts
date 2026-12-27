/** What happens to the booking lists on screen while a booking is being saved or deleted: a colleague books, or another company is opened. */
import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import type { Booking, User } from '../../types/index.ts'
import type { ManagerSiteBooking } from '../scheduling/managerSiteBookingUtils.ts'
import { adoptCurrentOrganization, resetOrganizationContextForTests } from '../canonical/index.ts'
import { loadWithFakeFirestore, resetFirestore, signInAs, store, weakSignal } from '../testing/firestoreFake.ts'

const { useBookingStore } = loadWithFakeFirestore<typeof import('./bookingStore.ts')>('../stores/bookingStore.ts')
const { useManagerScheduleStore } = loadWithFakeFirestore<typeof import('./managerScheduleStore.ts')>('../stores/managerScheduleStore.ts')
const { useAuthStore } = loadWithFakeFirestore<typeof import('./authStore.ts')>('../stores/authStore.ts')

const DAY = new Date('2027-01-05T12:00:00Z')
const labour = (id: string, organizationId = 'org-1') =>
  ({ id, operativeId: `person-${id}`, projectId: 'job-1', date: DAY, timeSlot: 'Full Day', status: 'confirmed', bookedBy: 'Ann', notes: '', organizationId }) as unknown as Booking
const manager = (id: string, organizationId = 'org-1') =>
  ({ id, userId: `person-${id}`, date: DAY, timeSlot: 'Full Day', locationType: 'office', organizationId, createdAt: DAY, updatedAt: DAY }) as unknown as ManagerSiteBooking

beforeEach(() => {
  resetFirestore({
    'organizations/org-1': { name: 'One Ltd' },
    'organizations/org-1/bookings/b1': { operativeId: 'person-b1' },
    'organizations/org-1/managerSiteBookings/m1': { userId: 'person-m1' },
  })
  signInAs('u-ann')
  useAuthStore.setState({ user: { id: 'u-ann', email: 'ann@site.example', role: 'admin', organizationId: 'org-1', permissions: {} } as unknown as User })
  adoptCurrentOrganization('org-1', 'u-ann')
  useBookingStore.setState({ bookings: [labour('b1'), labour('b2')], error: null })
  useManagerScheduleStore.setState({ managerSiteBookings: [manager('m1'), manager('m2')] })
})
afterEach(() => {
  weakSignal.held = null
  resetOrganizationContextForTests()
})

/** Starts `work` on a slow line, lets `meanwhile` happen before the server answers, then lets it finish. */
async function slowly(work: () => Promise<unknown>, meanwhile: () => void) {
  let release = () => {}
  weakSignal.held = new Promise((resolve) => { release = resolve })
  const done = work()
  await new Promise((resolve) => setTimeout(resolve, 30))
  meanwhile()
  weakSignal.held = null
  release()
  await done
}
function openOtherCompany() {
  adoptCurrentOrganization('org-2', 'u-ann')
  useBookingStore.setState({ bookings: [labour('other', 'org-2')] })
  useManagerScheduleStore.setState({ managerSiteBookings: [manager('other', 'org-2')] })
}
const labourIds = () => useBookingStore.getState().bookings.map((row) => row.id)
const managerIds = () => useManagerScheduleStore.getState().managerSiteBookings.map((row) => row.id)

test("a colleague's booking that comes in during a slow delete stays on screen", async () => {
  await slowly(
    () => useBookingStore.getState().deleteBooking('b1', 'org-1'),
    () => useBookingStore.setState({ bookings: [...useBookingStore.getState().bookings, labour('new')] })
  )
  assert.deepEqual(labourIds(), ['b2', 'new'])
  assert.equal(store.has('organizations/org-1/bookings/b1'), false)
})

test('a delete that ends after another company was opened leaves that company’s list alone', async () => {
  await slowly(() => useBookingStore.getState().deleteBooking('b1', 'org-1'), openOtherCompany)
  assert.deepEqual(labourIds(), ['other'])
  assert.equal(store.has('organizations/org-1/bookings/b1'), false, 'the booking itself is deleted')
})

test("a manager's booking saved, changed or deleted while another company opens never lands in that company's list", async () => {
  const lists = useManagerScheduleStore.getState()
  await slowly(() => lists.saveManagerSiteBooking('org-1', { userId: 'u-ann', date: DAY, timeSlot: 'Full Day', locationType: 'office' } as never), openOtherCompany)
  assert.deepEqual(managerIds(), ['other'])
  assert.equal([...store.keys()].filter((path) => path.startsWith('organizations/org-1/managerSiteBookings/')).length, 2, 'and it is saved in its own company')

  adoptCurrentOrganization('org-1', 'u-ann')
  useManagerScheduleStore.setState({ managerSiteBookings: [manager('m1')] })
  // The other company holds a booking under the same id: it must not turn into this one.
  const edit = lists.updateManagerSiteBooking('org-1', 'm1', { timeSlot: 'AM' } as never)
  openOtherCompany()
  useManagerScheduleStore.setState({ managerSiteBookings: [manager('m1', 'org-2')] })
  await edit
  assert.deepEqual(useManagerScheduleStore.getState().managerSiteBookings.map((row) => [row.id, row.organizationId, row.timeSlot]), [['m1', 'org-2', 'Full Day']])

  adoptCurrentOrganization('org-1', 'u-ann')
  useManagerScheduleStore.setState({ managerSiteBookings: [manager('m1')] })
  await slowly(
    () => lists.deleteManagerSiteBooking('org-1', 'm1'),
    () => {
      openOtherCompany()
      useManagerScheduleStore.setState({ managerSiteBookings: [manager('m1', 'org-2')] })
    }
  )
  assert.deepEqual(managerIds(), ['m1'])
})

test('in the company that is open, the three still change the list', async () => {
  const lists = useManagerScheduleStore.getState()
  await lists.saveManagerSiteBooking('org-1', { userId: 'u-ann', date: DAY, timeSlot: 'Full Day', locationType: 'office' } as never)
  assert.equal(managerIds().length, 3)
  await lists.updateManagerSiteBooking('org-1', 'm1', { timeSlot: 'AM' } as never)
  assert.equal(useManagerScheduleStore.getState().managerSiteBookings.find((row) => row.id === 'm1')?.timeSlot, 'AM')
  await lists.deleteManagerSiteBooking('org-1', 'm1')
  assert.equal(managerIds().includes('m1'), false)
})
