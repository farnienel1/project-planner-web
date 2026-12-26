/** P727: the ids the website's own booking and leave listeners ask for, per company and switch. */
import assert from 'node:assert/strict'
import test from 'node:test'
import { adoptCurrentOrganization } from '@/lib/canonical'
import type { User } from '@/types'
import { provisionalSessionUser, sessionUserForOrganizationProbe } from '../orgMembership/webActiveOrg.ts'
import { bookingPlanInputs, bookingPlanParts, ownReadIdsFor, setBookingPlanInputs } from './readPlan.ts'
import { setSecuritySwitchConfigForTests } from './securitySwitches.ts'

const rows = [{ id: 'ROW', email: 'jo@x.test' }]
const jo = (open: string, home?: string) =>
  ({ id: 'JO', email: 'jo@x.test', formerUserIds: ['OLD'], organizationId: open, homeOrganizationId: home }) as unknown as User

test('at home, or with the switch off, every id is asked for; in another company with it on, not the login from before', () => {
  for (const [user, open] of [[jo('A'), 'A'], [jo('A', 'A'), 'A']] as const)
    for (const on of [true, false]) assert.deepEqual(ownReadIdsFor(user, rows, open, on), ['JO', 'OLD', 'ROW'])
  assert.deepEqual(ownReadIdsFor(jo('B', 'A'), rows, 'B', false), ['JO', 'OLD', 'ROW'])
  assert.deepEqual(ownReadIdsFor(jo('B', 'A'), rows, 'B', true), ['JO', 'ROW'])
  assert.deepEqual(ownReadIdsFor(null, rows, 'B', true), [])
})

test('the booking listeners follow the switch as it is when they plan, and re-plan after a company switch', () => {
  try {
    adoptCurrentOrganization('A', 'JO')
    setSecuritySwitchConfigForTests({ enforcedReadsOrganizationIds: ['A', 'B'] })
    setBookingPlanInputs([], jo('A'), rows)
    assert.deepEqual(bookingPlanInputs().ownBookingIds, ['JO', 'OLD', 'ROW'])
    adoptCurrentOrganization('B', 'JO')
    assert.equal(setBookingPlanInputs([], jo('B', 'A'), rows), true)
    assert.equal(setBookingPlanInputs([], jo('B', 'A'), rows), false)
    assert.deepEqual(bookingPlanInputs().ownBookingIds, ['JO', 'ROW'])
    setSecuritySwitchConfigForTests({})
    assert.deepEqual(bookingPlanInputs().ownBookingIds, ['JO', 'OLD', 'ROW'])
  } finally {
    setSecuritySwitchConfigForTests(null)
    setBookingPlanInputs([], null, [])
    adoptCurrentOrganization('', '')
  }
})

test('the home company is known while another company is still being read, and when its membership could not be read', () => {
  const stored = { id: 'JO', email: 'jo@x.test', formerUserIds: ['OLD'], organizationId: 'A', permissions: {} } as unknown as User
  const waiting = provisionalSessionUser(stored, 'A', 'B')
  const unread = sessionUserForOrganizationProbe(stored, 'A', { organizationId: 'B', membership: null, probe: 'unknown' })
  for (const user of [waiting, unread]) {
    assert.deepEqual([user.organizationId, user.homeOrganizationId], ['B', 'A'])
    assert.deepEqual(ownReadIdsFor(user, rows, 'B', true), ['JO', 'ROW'])
  }
  for (const open of ['A', '', null]) assert.equal(provisionalSessionUser(stored, 'A', open), stored)
})

test('1.194.0 (point 93): in another company the login from before is asked for on its own, and its refusal is no rows', () => {
  try {
    adoptCurrentOrganization('B', 'JO')
    setSecuritySwitchConfigForTests({ enforcedReads: true })
    const viewer = { role: { isSuperAdmin: false, isAdmin: false, isManager: false, isOperativeMode: true }, ids: ['JO', 'OLD'], uid: 'JO' }
    const parts = (kind: 'bookings' | 'managerSiteBookings') => {
      const inputs = bookingPlanInputs()
      return bookingPlanParts(viewer, kind, [], inputs.ownBookingIds, [], 'b', null, inputs.formerLoginIds)!.map((part) => `${part.id}${part.optional ? '?' : ''}`)
    }
    setBookingPlanInputs([], jo('B', 'A'), rows)
    assert.deepEqual(parts('bookings'), ['own:operativeId:JO,ROW|b', 'own:operativeId:OLD|b?'])
    assert.deepEqual(parts('managerSiteBookings'), [])
    // Read again once his account lists another one.
    assert.equal(setBookingPlanInputs([], { ...jo('B', 'A'), formerUserIds: ['OLD', 'OLDER'] } as User, rows), true)
    assert.deepEqual(parts('bookings'), ['own:operativeId:JO,ROW|b', 'own:operativeId:OLD|b?', 'own:operativeId:OLDER|b?'])
    // At home, and with the switch off, every id is in the one query, as before.
    setSecuritySwitchConfigForTests({})
    assert.deepEqual(bookingPlanInputs().formerLoginIds, [])
    setSecuritySwitchConfigForTests({ enforcedReads: true })
    setBookingPlanInputs([], jo('A'), rows)
    assert.deepEqual(parts('bookings'), ['own:operativeId:JO,OLD,ROW|b'])
  } finally {
    setSecuritySwitchConfigForTests(null)
    setBookingPlanInputs([], null, [])
    adoptCurrentOrganization('', '')
  }
})

test('1.183.0: their own manager bookings are asked for beside the labour bookings, under the account and an id from before', () => {
  try {
    adoptCurrentOrganization('A', 'JO')
    setSecuritySwitchConfigForTests({ enforcedReads: true })
    setBookingPlanInputs([], jo('A'), rows)
    const viewer = { role: { isSuperAdmin: false, isAdmin: false, isManager: false, isOperativeMode: true }, ids: ['JO', 'OLD'], uid: 'JO' }
    const parts = (kind: 'bookings' | 'managerSiteBookings' | 'subcontractorBookings') => {
      const inputs = bookingPlanInputs()
      return bookingPlanParts(viewer, kind, [], inputs.ownBookingIds, [], 'b', inputs.ownManagerBookingIds)!.map((part) => `${part.id}${part.optional ? '?' : ''}`)
    }
    assert.deepEqual(parts('bookings'), ['own:operativeId:JO,OLD,ROW|b'])
    // Never the Operatives row, and its refusal never holds up the rest.
    assert.deepEqual(parts('managerSiteBookings'), ['own:userId:JO,OLD|b?'])
    assert.deepEqual(parts('subcontractorBookings'), [])
    // In another company the rules take the account only.
    setBookingPlanInputs([], jo('B', 'A'), rows)
    assert.deepEqual(parts('managerSiteBookings'), ['own:userId:JO|b?'])
  } finally {
    setSecuritySwitchConfigForTests(null)
    setBookingPlanInputs([], null, [])
    adoptCurrentOrganization('', '')
  }
})
