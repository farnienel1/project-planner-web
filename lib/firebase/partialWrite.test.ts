import { test } from 'node:test'
import assert from 'node:assert/strict'
import { documentWriteFields } from '../canonical/peopleDocuments.ts'
import { BOOKING_SLOT_WRITE_GROUP, bookingUpdateWriteFields, managerSiteBookingUpdateWriteFields } from '../canonical/index.ts'
import { changeBase, clearedWithGroup } from './partialWrite.ts'

test('changeBase: the editor\'s loaded copy is the base, so a field changed elsewhere is not written back', () => {
  // The editor opened the job with the old description and changed only the site name. Meanwhile iOS changed
  // the description on the server.
  const opened = { siteName: 'Old site', description: 'Old notes', isLive: true, updatedAt: 'x' }
  const stored = { siteName: 'Old site', description: 'New notes from iOS', isLive: false }
  const next = { siteName: 'New site', description: 'Old notes', isLive: true }
  const write = documentWriteFields(changeBase(opened, stored), next)
  assert.deepEqual(write.set, { siteName: 'New site' })
  assert.deepEqual(write.remove, [])
  // Without a base, the server copy is the base and the stale description and flag would be written.
  const legacy = documentWriteFields(changeBase(null, stored), next)
  assert.deepEqual(Object.keys(legacy.set).sort(), ['description', 'isLive', 'siteName'])
})

test('changeBase: a booking edit writes only the fields the edit changed', () => {
  const opened = { operativeId: 'op1', projectId: 'p1', timeSlot: 'FULL DAY', notes: 'old', status: 'Confirmed' }
  const stored = { ...opened, notes: 'changed on iOS' }
  const next = { ...opened, status: 'Cancelled' }
  const write = bookingUpdateWriteFields(changeBase(opened, stored), next)
  assert.equal(write.set.status, 'Cancelled')
  assert.equal('notes' in write.set, false)
})

test('a booking opened by two people at once: the hours are always one person\'s, never half of each', () => {
  for (const writeFields of [bookingUpdateWriteFields, managerSiteBookingUpdateWriteFields]) {
    const save = (opened: Record<string, unknown>, stored: Record<string, unknown>, next: Record<string, unknown>) => {
      const write = clearedWithGroup(writeFields(changeBase(opened, stored), next), next, stored, BOOKING_SLOT_WRITE_GROUP)
      const after: Record<string, unknown> = { ...stored, ...write.set }
      for (const key of write.remove) delete after[key]
      return after
    }
    // Opened 10:00 to 14:00, a colleague saves 12:00 to 18:00, this person changes the finish to 15:00.
    const opened = { timeSlot: 'CUSTOM_HOURS', workStartTime: '10:00', workEndTime: '14:00', isBreakRemoved: false, status: 'Confirmed' }
    const stored = { ...opened, workStartTime: '12:00', workEndTime: '18:00', status: 'Cancelled' }
    assert.deepEqual(save(opened, stored, { ...opened, workEndTime: '15:00' }), { ...stored, workStartTime: '10:00', workEndTime: '15:00' })
    // Opened as a Full day without times: the colleague's times do not stay under this person's Full day.
    const fullDay = { timeSlot: 'FULL DAY', workStartTime: null, workEndTime: null, isBreakRemoved: false, notes: 'a' }
    assert.deepEqual(save(fullDay, { ...stored, notes: 'a' }, { ...fullDay, isBreakRemoved: true }), {
      timeSlot: 'FULL DAY', isBreakRemoved: true, notes: 'a', status: 'Cancelled',
    })
    // Hours nobody changed here: the colleague's stay.
    assert.deepEqual(save(fullDay, stored, { ...fullDay, notes: 'b' }), { ...stored, notes: 'b' })
  }
})

test('createWritePayload: a new manager site booking carries no deleteField (bug 6 Nov: admin booking themself)', async () => {
  const { deleteField, serverTimestamp } = await import('firebase/firestore')
  const { serializeManagerSiteBooking, serializeBooking } = await import('../ios-parity/converters.ts')
  const { createWritePayload } = await import('./partialWrite.ts')
  const isDelete = (v: unknown) => !!v && typeof v === 'object' && (v as { _methodName?: string })._methodName === 'deleteField'
  const now = new Date('2026-11-06T09:00:00Z')
  // A project booking for the admin themself: no custom place name, no clock times, no booking group.
  const managerPayload = serializeManagerSiteBooking({
    id: 'B33C0E70-8C0B-472D-8FC6-267002FAC471',
    userId: 'admin-1',
    date: now,
    timeSlot: 'FULL DAY',
    locationType: 'project',
    locationId: 'job-1',
    isBreakRemoved: false,
    createdAt: now,
    updatedAt: now,
    organizationId: 'org-1',
  } as Parameters<typeof serializeManagerSiteBooking>[0])
  assert.ok(Object.values(managerPayload).some(isDelete), 'the serializer marks empty fields for removal (edit path)')
  const create = createWritePayload({ ...managerPayload, updatedAt: serverTimestamp() })
  assert.equal(Object.values(create).some(isDelete), false)
  assert.equal('customLocationName' in create, false)
  assert.equal(create.locationId, 'job-1')
  assert.equal((create.updatedAt as { _methodName?: string })._methodName, 'serverTimestamp')
  // Labour booking creates use the same helper: removal markers left out, everything else kept.
  const labour = createWritePayload({ projectId: 'job-1', workStartTime: deleteField(), bookingGroupId: deleteField(), status: 'Confirmed' })
  assert.deepEqual(Object.keys(labour), ['projectId', 'status'])
  assert.ok(isDelete(deleteField()))
})
