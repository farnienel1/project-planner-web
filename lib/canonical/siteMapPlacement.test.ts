import assert from 'node:assert/strict'
import test from 'node:test'
import {
  coordinatesFromAddressText,
  parsePostcodesIoBulk,
  siteMapJobShown,
  siteMapPlacement,
  siteMapPlacementUnplaced,
  siteMapPostcode,
  siteMapUnplacedReason,
  siteMapUnplacedText,
  type SiteMapPoint,
} from './siteMapPlacement'
import { formatUkPostcode } from './jobLocation'

const none: Record<string, SiteMapPoint | null> = {}

test('a stored pin always wins, even over an address with a postcode', () => {
  const placement = siteMapPlacement(
    { latitude: 51.5, longitude: -0.1, postcode: 'W1F 9QY', addressLine1: '71 Broadwick Street' },
    { 'W1F 9QY': { latitude: 1, longitude: 1 } }
  )
  assert.deepEqual(placement, { kind: 'stored', coordinates: { latitude: 51.5, longitude: -0.1 } })
})

test('a 0,0 or missing stored pin is not a pin', () => {
  assert.equal(siteMapPlacement({ latitude: 0, longitude: 0 }, none).kind, 'noAddress')
})

test('an address saved as "lat, lng" text is used as the pin (owner: 71 Broadwick Street)', () => {
  assert.deepEqual(coordinatesFromAddressText('51.51278, -0.13805'), { latitude: 51.51278, longitude: -0.13805 })
  assert.deepEqual(coordinatesFromAddressText(' (51.5,-0.1) '), { latitude: 51.5, longitude: -0.1 })
  assert.equal(coordinatesFromAddressText('12 14'), null)
  assert.equal(coordinatesFromAddressText('95.1, 2.2'), null)
  assert.equal(coordinatesFromAddressText('71 Broadwick Street'), null)
  assert.deepEqual(siteMapPlacement({ siteAddress: '51.51278, -0.13805' }, none), {
    kind: 'addressCoordinates',
    coordinates: { latitude: 51.51278, longitude: -0.13805 },
  })
})

test('postcodes in any case or spacing are found and written the standard way', () => {
  assert.equal(siteMapPostcode({ postcode: 'Sw1x 9Hr' }), 'SW1X 9HR')
  assert.equal(siteMapPostcode({ postcode: 'sw1x9hr' }), 'SW1X 9HR')
  assert.equal(siteMapPostcode({ postcode: 'SW1 X9HR' }), 'SW1X 9HR')
  assert.equal(siteMapPostcode({ addressLine1: '30 Artillery Lane', townCity: 'London', postcode: 'e1 7ls' }), 'E1 7LS')
  assert.equal(siteMapPostcode({ siteAddress: '45 Ludgate Hill, EC4M 7JU, Da, DAS' }), 'EC4M 7JU')
  assert.equal(siteMapPostcode({ addressLine1: 'Unit 5 Odhams Lane', townCity: 'Watford', postcode: 'WD24 7RY' }), 'WD24 7RY')
  assert.equal(formatUkPostcode('ec4m7ju'), 'EC4M 7JU')
})

test('junk or empty addresses are not placed and are listed for a manual pin', () => {
  const junk = siteMapPlacement({ addressLine1: '1', addressLine2: 'ccx', townCity: 'vvv', postcode: 'CCC' }, none)
  assert.equal(junk.kind, 'noPostcode')
  assert.ok(siteMapPlacementUnplaced(junk))
  assert.equal(siteMapUnplacedReason(junk), 'No postcode in the address')
  const empty = siteMapPlacement({}, none)
  assert.equal(empty.kind, 'noAddress')
  assert.equal(siteMapUnplacedReason(empty), 'No address')
})

test('a postcode is pending until looked up, then placed or listed as not found', () => {
  const site = { postcode: 'Sw1x 9Hr' }
  assert.deepEqual(siteMapPlacement(site, none), { kind: 'pending', postcode: 'SW1X 9HR' })
  assert.ok(!siteMapPlacementUnplaced(siteMapPlacement(site, none)))
  assert.deepEqual(siteMapPlacement(site, { 'SW1X 9HR': { latitude: 51.49, longitude: -0.16 } }), {
    kind: 'postcode',
    coordinates: { latitude: 51.49, longitude: -0.16 },
    postcode: 'SW1X 9HR',
  })
  const notFound = siteMapPlacement(site, { 'SW1X 9HR': null })
  assert.equal(notFound.kind, 'postcodeNotFound')
  assert.equal(siteMapUnplacedReason(notFound), 'Postcode SW1X 9HR not found')
})

test('the map shows Active and Upcoming, Completed only with the toggle, never inactive (rulebook job status)', () => {
  const tz = 'Europe/London'
  const day = '2026-11-24'
  const active = { id: 'a', startDayKey: '2026-11-01', endDayKey: '2026-12-01' }
  const upcoming = { id: 'u', startDayKey: '2026-12-10', endDayKey: '2026-12-20' }
  const completed = { id: 'c', startDayKey: '2026-10-01', endDayKey: '2026-11-01' }
  const inactive = { id: 'i', isLive: false, startDayKey: '2026-11-01', endDayKey: '2026-12-01' }
  const off = { includeCompleted: false, dayKey: day, timeZone: tz }
  const on = { includeCompleted: true, dayKey: day, timeZone: tz }
  assert.deepEqual(
    [active, upcoming, completed, inactive].map((job) => siteMapJobShown(job, off)),
    [true, true, false, false]
  )
  assert.deepEqual(
    [active, upcoming, completed, inactive].map((job) => siteMapJobShown(job, on)),
    [true, true, true, false]
  )
  // The status is read on the day the map shows, not today.
  assert.equal(siteMapJobShown(completed, { ...off, dayKey: '2026-10-15' }), true)
})

test('the Home card line counts the jobs that could not be placed', () => {
  assert.equal(siteMapUnplacedText(0), null)
  assert.equal(siteMapUnplacedText(1), '1 job could not be placed on the map.')
  assert.equal(siteMapUnplacedText(9), '9 jobs could not be placed on the map.')
})

test('postcodes.io bulk answers are read per query; unknown postcodes are null', () => {
  const parsed = parsePostcodesIoBulk({
    status: 200,
    result: [
      { query: 'sw1x 9hr', result: { latitude: 51.49, longitude: -0.16 } },
      { query: 'ZZ1 1ZZ', result: null },
      { query: 7 },
    ],
  })
  assert.deepEqual(parsed, { 'SW1X 9HR': { latitude: 51.49, longitude: -0.16 }, 'ZZ1 1ZZ': null })
  assert.deepEqual(parsePostcodesIoBulk(null), {})
})

test('an unreachable lookup is its own kind, never "not found"', () => {
  const placement = siteMapPlacement({ postcode: 'W1F 9QY' }, none, ['W1F 9QY'])
  assert.deepEqual(placement, { kind: 'lookupFailed', postcode: 'W1F 9QY' })
  assert.ok(siteMapPlacementUnplaced(placement))
  assert.equal(siteMapUnplacedReason(placement), 'Couldn’t reach the postcode lookup — retry')
  // An answer that did arrive wins over a stale failure.
  assert.equal(
    siteMapPlacement({ postcode: 'W1F 9QY' }, { 'W1F 9QY': null }, ['W1F 9QY']).kind,
    'postcodeNotFound'
  )
  assert.equal(siteMapUnplacedText(0, 2), '2 jobs are waiting for the postcode lookup — retry.')
  assert.equal(
    siteMapUnplacedText(1, 1),
    '1 job could not be placed on the map. 1 job is waiting for the postcode lookup — retry.'
  )
})

test('a job past its end date with people booked that day is shown with the toggle off', () => {
  const completed = { id: 'c', startDayKey: '2026-10-01', endDayKey: '2026-11-01' }
  const options = { includeCompleted: false, dayKey: '2026-11-24', timeZone: 'Europe/London' }
  assert.equal(siteMapJobShown(completed, options), false)
  assert.equal(siteMapJobShown(completed, { ...options, bookedThatDay: true }), true)
  assert.equal(siteMapJobShown({ ...completed, isLive: false }, { ...options, bookedThatDay: true }), false)
})

