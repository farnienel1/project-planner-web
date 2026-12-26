/**
 * Point 65 of the owner's list: the same sub contractor booking is never sent twice, through web's own code on the
 * in-memory Firestore.
 */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { OFFLINE_ONLINE_ONLY_MESSAGE, SUBCONTRACTOR_BOOKING_REPEAT_MESSAGE, SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE } from '../canonical/index.ts'
import { FakeTimestamp, loadWithFakeFirestore, refused, resetFirestore, serverSays, store, weakSignal, writes } from '../testing/firestoreFake.ts'

const { saveSubcontractorBookings } = loadWithFakeFirestore<typeof import('./subcontractorBookingSave.ts')>('../subcontractors/subcontractorBookingSave.ts')

const BOOKINGS = 'organizations/org/subcontractorBookings'
const midnight = (day: number) => Date.UTC(2026, 10, day)
const day = (at: number, more: object = {}) => ({
  subcontractorId: 'FIRM-1', projectId: 'JOB-1', dateMs: midnight(at), timeSlot: 'FULL DAY', workStartTime: null, workEndTime: null,
  bookedBy: 'Ann Roe', bookedContactIds: [] as string[], bookedOperativeNames: [] as string[], ...more,
})
type Day = ReturnType<typeof day>
/** Presses "Confirm booking"; null when it is booked, else the words shown. */
const press = (days: Day[], userId = 'u-ann') =>
  saveSubcontractorBookings({ firestore: {} as never, organizationId: 'org', userId, days }).then(() => null, (error: Error) => error.message)
const booked = () => [...store].filter(([path]) => path.startsWith(`${BOOKINGS}/`)).map(([, row]) => row)
const days = () => booked().map((row) => new Date(Number(row.date)).getUTCDate()).sort((a, b) => a - b)
const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

beforeEach(() => resetFirestore({ 'organizations/org': { name: 'Site Ltd' }, 'organizations/org/projects/JOB-1': { jobNumber: 'J1' } }))

test('65: the answer is lost: the booking is there, so it is saved; the same press again writes nothing', async () => {
  weakSignal.lostAnswers = 1
  assert.equal(await press([day(2)]), null)
  assert.deepEqual(days(), [2])
  // Nobody can say yet: not worded as a failure.
  weakSignal.lostAnswers = 1
  const real = globalThis.crypto.randomUUID
  const id = '11111111-2222-4333-8444-555555555555'
  globalThis.crypto.randomUUID = () => id
  serverSays.set(`${BOOKINGS}/${id}`, 'unavailable')
  assert.equal(await press([day(3)]), SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE)
  globalThis.crypto.randomUUID = real
  serverSays.clear()
  writes.length = 0
  assert.equal(await press([day(3)]), null, 'its own booking: saved')
  assert.deepEqual([days(), writes], [[2, 3], []])
  assert.equal(await press([day(3)]), SUBCONTRACTOR_BOOKING_REPEAT_MESSAGE, 'once it is known, the same again is a repeat')
  assert.deepEqual([days(), writes], [[2, 3], []])
})

test('65: no answer within the wait: pressed again when the signal is back, there is one booking a day', async () => {
  let release = () => undefined as void
  weakSignal.held = new Promise((resolve) => { release = resolve })
  const real = globalThis.setTimeout
  globalThis.setTimeout = ((run: () => void, ms?: number) => real(run, ms === 15_000 ? 1 : ms)) as typeof setTimeout
  try {
    assert.equal(await press([day(2), day(3)]), SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE)
    // Still no signal at all.
    serverSays.set(BOOKINGS, 'unavailable')
    assert.equal(await press([day(2), day(3)]), SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE)
  } finally {
    globalThis.setTimeout = real
  }
  serverSays.clear()
  release()
  await settle()
  weakSignal.held = null
  assert.deepEqual(days(), [2, 3])
  // A colleague changed one of them meanwhile: it stays as they left it.
  const [path, row] = [...store].find(([key]) => key.startsWith(`${BOOKINGS}/`))!
  store.set(path, { ...row, timeSlot: 'AM' })
  assert.equal(await press([day(2), day(3)]), null)
  assert.deepEqual([days(), booked().map((booking) => booking.timeSlot).sort()], [[2, 3], ['AM', 'FULL DAY']])
})

test('1.193.0: the answer is lost and a colleague moves the booking to another day: the same press again leaves it there', async () => {
  const real = globalThis.crypto.randomUUID
  const id = '11111111-2222-4333-8444-555555555555'
  globalThis.crypto.randomUUID = () => id
  weakSignal.lostAnswers = 1
  serverSays.set(`${BOOKINGS}/${id}`, 'unavailable')
  assert.equal(await press([day(3)]), SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE)
  globalThis.crypto.randomUUID = real
  const path = `${BOOKINGS}/${id}`
  store.set(path, { ...store.get(path)!, date: new FakeTimestamp(midnight(20)) })
  writes.length = 0
  // Its own copy cannot be read yet: nothing is written over it.
  assert.equal(await press([day(3)]), SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE)
  serverSays.clear()
  assert.equal(await press([day(3)]), null, 'its own booking, moved: saved')
  assert.deepEqual([days(), writes], [[20], []])
})

/** A press whose answer does not come within the wait; `release` lets the write through. */
const pressWithoutAnswer = async (days: Day[]) => {
  let release = () => undefined as void
  weakSignal.held = new Promise((resolve) => { release = resolve })
  const real = globalThis.setTimeout
  globalThis.setTimeout = ((run: () => void, ms?: number) => real(run, ms === 15_000 ? 1 : ms)) as typeof setTimeout
  try {
    assert.equal(await press(days), SUBCONTRACTOR_BOOKING_UNKNOWN_MESSAGE)
  } finally {
    globalThis.setTimeout = real
  }
  return async () => {
    release()
    weakSignal.held = null
    await settle()
  }
}

test('1.194.0: saved after the wait and deleted by a colleague: the same press again makes a new booking, never the deleted id', async () => {
  const release = await pressWithoutAnswer([day(2)])
  await release()
  const [path] = [...store.keys()].filter((key) => key.startsWith(`${BOOKINGS}/`))
  store.delete(path)
  // The rules refuse a booking whose id was deleted.
  refused.add(path)
  assert.equal(await press([day(2)]), null)
  assert.deepEqual([days(), store.has(path)], [[2], false])
  refused.delete(path)
})

test('1.194.0: a write still on its way that the read does not show is not sent again by the next press', async () => {
  const release = await pressWithoutAnswer([day(2)])
  const sent = writes.length
  const again = press([day(2)])
  await settle()
  await release()
  assert.equal(await again, null)
  assert.deepEqual([days(), writes.length - sent <= 1], [[2], true])
})

test('65: an exact repeat is refused before anything is written, for anybody; what differs is booked', async () => {
  const custom = { timeSlot: 'CUSTOM_HOURS', workStartTime: '08:00', workEndTime: '12:00' }
  const dave = { bookedContactIds: ['C-1'], bookedOperativeNames: ['Dave'] }
  assert.equal(await press([day(2), day(3, custom)]), null)
  for (const same of [[day(2)], [day(3, custom)], [day(2), day(3, custom)]]) {
    writes.length = 0
    assert.equal(await press(same, 'u-bea'), SUBCONTRACTOR_BOOKING_REPEAT_MESSAGE)
    assert.deepEqual(writes, [])
  }
  for (const other of [
    day(4), day(2, custom), day(3), day(3, { ...custom, workEndTime: '12:30' }), day(2, dave),
    day(2, { bookedContactIds: ['C-2'], bookedOperativeNames: ['Steve'] }), day(2, { subcontractorId: 'FIRM-2' }), day(2, { projectId: 'JOB-2' }),
  ]) {
    const before = booked().length
    assert.equal(await press([other]), null, JSON.stringify(other))
    assert.equal(booked().length, before + 1, JSON.stringify(other))
  }
})

test('65: some days repeat: they are left out and the others are booked, as for the people', async () => {
  // As the iPhone stores it: another letter case, no status, and the day at noon.
  store.set(`${BOOKINGS}/b1`, { subcontractorId: 'firm-1', projectId: 'job-1', date: new FakeTimestamp(midnight(3) + 43_200_000), timeSlot: 'FULL DAY' })
  assert.equal(await press([day(2), day(3), day(4)]), null)
  assert.deepEqual(days(), [2, 3, 4])
  // Repeats stored earlier stay as they are, and a cancelled booking is none.
  store.set(`${BOOKINGS}/b2`, { ...store.get(`${BOOKINGS}/b1`) })
  store.set(`${BOOKINGS}/b3`, { ...store.get(`${BOOKINGS}/b1`), date: new FakeTimestamp(midnight(5)), status: 'Cancelled' })
  const left = booked().length
  assert.equal(await press([day(3)]), SUBCONTRACTOR_BOOKING_REPEAT_MESSAGE)
  assert.equal(booked().length, left)
  assert.equal(await press([day(5)]), null)
  assert.deepEqual(days(), [2, 3, 3, 4, 5, 5])
})

test('65: with no connection nothing is sent; a day that is refused names the days that are saved, and can be tried again', async () => {
  serverSays.set(BOOKINGS, 'unavailable')
  assert.equal(await press([day(2)]), OFFLINE_ONLINE_ONLY_MESSAGE)
  assert.deepEqual([days(), writes], [[], []])
  serverSays.clear()
  const ids = ['AAAAAAAA-2222-4333-8444-555555555555', 'BBBBBBBB-2222-4333-8444-555555555555']
  const real = globalThis.crypto.randomUUID
  globalThis.crypto.randomUUID = () => ids.shift()! as ReturnType<typeof real>
  refused.add(`${BOOKINGS}/BBBBBBBB-2222-4333-8444-555555555555`)
  assert.match((await press([day(6), day(7)]))!, /Already saved: Fri,? 6 Nov\. The rest were not saved\.$/)
  globalThis.crypto.randomUUID = real
  assert.equal(await press([day(6), day(7)]), null)
  assert.deepEqual(days(), [6, 7])
})
