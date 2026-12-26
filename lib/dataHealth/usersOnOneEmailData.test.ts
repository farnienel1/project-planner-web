/** Rulebook 1.186.0 §11: Data health "More than one user on one email", with the bookings web reads for it. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadWithFakeFirestore, resetFirestore } from '../testing/firestoreFake.ts'

const { usersOnOneEmailWithBookings } = loadWithFakeFirestore<typeof import('./usersOnOneEmailData.ts')>('../dataHealth/usersOnOneEmailData.ts')

const EMAIL = 'office@site.example'
const org = (path: string) => `organizations/org-1/${path}`
const at = (day: string) => Date.parse(`${day}T08:00:00Z`)
const booking = (operativeId: string, day: string) => ({ operativeId, projectId: 'job-1', date: at(day), slot: 'Full Day', status: 'Confirmed' })
const siteBooking = (userId: string, day: string) => ({ userId, locationId: 'job-1', locationType: 'project', date: at(day), timeSlot: 'Full Day', status: 'Confirmed' })
const account = (id: string, firstName: string, email = EMAIL) => ({ id, email, firstName, surname: 'Lee', passwordSet: true, formerUserIds: [] })

test('1.186.0: recent bookings and those to come, under the account and under its rows', async () => {
  resetFirestore({
    [org(`userEmails/${EMAIL}`)]: { userId: 'u-kim' },
    [org('operatives/r-sam')]: { email: 'Office@Site.example', firstName: 'Sam', lastName: 'Lee' },
    [org('operatives/r-bare')]: { email: EMAIL },
    [org('managers/m-kim')]: { email: EMAIL, userId: 'u-kim' },
    [org('bookings/b-1')]: booking('u-sam', '2026-12-26'),
    [org('bookings/b-2')]: booking('R-SAM', '2026-12-28'),
    [org('bookings/b-3')]: booking('r-bare', '2027-02-01'),
    [org('bookings/b-old')]: booking('u-sam', '2026-10-01'),
    [org('bookings/b-ann')]: booking('u-ann', '2026-12-28'),
    [org('managerSiteBookings/s-1')]: siteBooking('m-kim', '2026-12-29'),
    [org('managerSiteBookings/s-2')]: siteBooking('u-kim', '2026-12-01'),
  })
  const input = { organizationId: 'org-1', todayKey: '2026-12-26', timeZone: 'Europe/London' }
  const [group, ...more] = await usersOnOneEmailWithBookings({ ...input, accounts: [account('u-sam', 'Sam'), account('u-kim', 'Kim'), account('u-ann', 'Ann', 'ann@site.example')] })
  assert.equal(more.length, 0)
  assert.deepEqual(group.people.map(({ id, recentBookings, comingBookings }) => [id, recentBookings, comingBookings]), [['u-kim', 1, 2], ['u-sam', 1, 1]])
  assert.deepEqual(await usersOnOneEmailWithBookings({ ...input, accounts: [account('u-ann', 'Ann')] }), [])
})
