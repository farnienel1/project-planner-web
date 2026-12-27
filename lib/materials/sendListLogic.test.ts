import { test } from 'node:test'
import assert from 'node:assert/strict'
import { materialSendLineQuantityFields } from '../canonical/index.ts'
import {
  MULTIPLE_WHOLESALER_ORDER_MESSAGE,
  buildRecipientSnapshots,
  orderBlockedForMultipleWholesalers,
  parseOneOffRecipient,
  partitionMaterialsForResend,
  resendHeadline,
  supplierGreeting,
} from './sendListLogic.ts'

const wholesalers = [
  {
    id: 'w1',
    name: 'CEF',
    contacts: [
      { id: 'c1', name: 'Alex Smith', email: 'alex@cef.example' },
      { id: 'c2', name: 'Pat Jones', email: 'pat@cef.example' },
    ],
  },
  {
    id: 'w2',
    name: 'City Electrical',
    contacts: [{ id: 'c3', name: 'Sam Lee', email: 'sam@city.example' }],
  },
]

test('a send carries the order unit, what is in one and the line text (rulebook 1.48.0)', () => {
  const fields = materialSendLineQuantityFields({
    quantity: 2,
    unit: 'Drum',
    orderUnit: 'Reel',
    contentAmount: 50,
    contentMeasure: 'm',
    quantityText: '2no 50m reels',
  })
  assert.deepEqual(fields, {
    quantity: 2,
    unit: 'Drum',
    lengthDisplay: '50 m',
    orderUnit: 'Reel',
    contentAmount: 50,
    contentMeasure: 'm',
    quantityText: '2no 50m reels',
  })
})

test('orders cannot go to contacts at two wholesalers', () => {
  assert.equal(orderBlockedForMultipleWholesalers('order', wholesalers, ['c1', 'c3']), true)
  assert.equal(orderBlockedForMultipleWholesalers('order', wholesalers, ['c1', 'c2']), false)
  assert.equal(orderBlockedForMultipleWholesalers('quote', wholesalers, ['c1', 'c3']), false)
  assert.equal(MULTIPLE_WHOLESALER_ORDER_MESSAGE, 'Orders can only go to one wholesaler at a time.')
})

test('resend dialog only for previously quoted/ordered lines', () => {
  const lines = [
    { id: 'a', status: 'draft' },
    { id: 'b', status: 'sentForQuote' },
    { id: 'c', status: 'ordered' },
  ]
  const quote = partitionMaterialsForResend(lines, 'quote')
  assert.equal(quote.needsDialog, true)
  assert.deepEqual(quote.alreadyQuoted.map((row) => row.id), ['b'])
  const freshQuote = partitionMaterialsForResend([{ id: 'a', status: 'draft' }], 'quote')
  assert.equal(freshQuote.needsDialog, false)
  const order = partitionMaterialsForResend(lines, 'order')
  assert.equal(order.needsDialog, true)
  assert.equal(resendHeadline(1, 1), 'Some items have been quoted and some have been ordered')
})

test('one-off recipient requires name and an email with @', () => {
  assert.equal(parseOneOffRecipient('', 'pat@example.com'), null)
  assert.equal(parseOneOffRecipient('Pat', 'not-an-email'), null)
  assert.deepEqual(parseOneOffRecipient('  Pat  ', ' pat@example.com '), {
    id: 'oneoff-pat@example.com',
    name: 'Pat',
    email: 'pat@example.com',
  })
})

test('recipient snapshots keep wholesaler name and one-off emails', () => {
  const rows = buildRecipientSnapshots(wholesalers, ['c1'], [
    { id: 'oneoff-custom@example.com', name: 'Custom', email: 'custom@example.com', phone: '07700 900123' },
  ])
  assert.equal(rows.length, 2)
  assert.equal(rows[0].wholesalerName, 'CEF')
  assert.equal(rows[1].name, 'Custom')
  assert.equal(rows[1].wholesalerName, undefined)
  assert.equal(rows[1].phone, '07700 900123')
})

test('one-off recipient can carry an optional mobile number', () => {
  const parsed = parseOneOffRecipient('Pat', 'pat@example.com', ' +44 7700 900123 ')
  assert.equal(parsed?.phone, '+44 7700 900123')
})

test('plain-text greeting uses the full contact name', () => {
  assert.equal(supplierGreeting('Alex Smith', true), 'Alex Smith')
  assert.equal(supplierGreeting('Alex Smith', false), 'Alex')
  assert.equal(supplierGreeting('  ', false), 'there')
})

test('an open send sheet keeps what the person ticked when a colleague changes the list', async () => {
  const { sendListTicks } = await import('./sendListLogic.ts')
  const rows = (...ids: string[]) => ids.map((id) => ({ id }))
  const ticks = (input: Parameters<typeof sendListTicks>[0]) => [...sendListTicks(input)]
  const chosen = new Set(['cable', 'clips'])
  const opening = new Set(['cable', 'socket', 'clips'])
  // The socket was unticked: it stays so when the same lines come in anew.
  assert.deepEqual(ticks({ before: rows('cable', 'socket', 'clips'), now: rows('cable', 'socket', 'clips'), chosen, opening }), ['cable', 'clips'])
  // A line added meanwhile is not ordered unseen; a removed one is gone.
  assert.deepEqual(ticks({ before: rows('cable', 'socket', 'clips'), now: rows('cable', 'socket', 'pipe'), chosen, opening: new Set(['cable', 'socket', 'pipe']) }), ['cable'])
  // Opened before the lines were here.
  assert.deepEqual(ticks({ before: [], now: rows('cable', 'socket', 'clips'), chosen: new Set(), opening }), ['cable', 'socket', 'clips'])
})
