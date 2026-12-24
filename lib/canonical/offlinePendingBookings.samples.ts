/** Cross-platform contract cases for P152 / P689: the queue of one phone over the stored bookings. */
import { offlinePendingBookingOverlay } from '.'

type Case = { function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }

export const PENDING_STORED = [
  { id: 'B1', operativeId: 'SAM', day: '2026-12-28' },
  { id: 'b2', operativeId: 'KIM', day: '2026-12-28' },
  { id: 'B3', operativeId: 'LEE', day: '2026-12-29' },
]
const item = { organizationId: 'ORG-A', userId: 'U-JO', collection: 'bookings' }
export const PENDING_QUEUE = [
  { ...item, operation: 'save', bookingId: 'N1', booking: { operativeId: 'SAM', day: '2026-12-30' } },
  { ...item, operation: 'save', bookingId: 'B2', booking: { operativeId: 'KIM', day: '2026-12-31' } },
  { ...item, operation: 'delete', bookingId: 'b3' },
  { ...item, operation: 'replace', bookingId: 'N2', booking: { operativeId: 'SAM', day: '2026-12-28' }, replaced: [{ collection: 'bookings', bookingId: 'B1' }, { collection: 'managerSiteBookings', bookingId: 'M1' }] },
  { ...item, operation: 'save', bookingId: 'X1', booking: { operativeId: 'SAM' }, userId: 'U-AL' },
  { ...item, operation: 'save', bookingId: 'X2', booking: { operativeId: 'SAM' }, organizationId: 'ORG-B' },
  { ...item, operation: 'save', collection: 'managerSiteBookings', bookingId: 'M2', booking: { userId: 'AL' } },
]

export function pendingBookingCases(): Case[] {
  const mine = { organizationId: 'org-a', userId: 'U-JO' }
  const inputs: Array<[string, Record<string, unknown>]> = [
    ['nothing waiting', { stored: PENDING_STORED, queue: [], collection: 'bookings', ...mine }],
    ['a create, an edit, a delete and a Replace', { stored: PENDING_STORED, queue: PENDING_QUEUE, collection: 'bookings', ...mine }],
    ['manager bookings', { stored: [{ id: 'M1', userId: 'AL' }, { id: 'M3', userId: 'JO' }], queue: PENDING_QUEUE, collection: 'managerSiteBookings', ...mine }],
    ['another account on the phone', { stored: PENDING_STORED, queue: PENDING_QUEUE, collection: 'bookings', organizationId: 'ORG-A', userId: 'U-AL' }],
    ['another company open', { stored: [], queue: PENDING_QUEUE, collection: 'bookings', organizationId: 'ORG-B', userId: 'U-JO' }],
    ['no account given', { stored: PENDING_STORED, queue: PENDING_QUEUE, collection: 'bookings', organizationId: 'ORG-A', userId: null }],
    ['no stored rows yet', { stored: null, queue: PENDING_QUEUE, collection: 'bookings', ...mine }],
  ]
  return inputs.map(([name, input]) => {
    const plain = JSON.parse(JSON.stringify(input))
    return { function: 'offlinePendingBookingOverlay', name, input: plain, expected: JSON.parse(JSON.stringify(offlinePendingBookingOverlay(plain))) }
  })
}
