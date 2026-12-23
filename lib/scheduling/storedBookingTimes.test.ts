import assert from 'node:assert/strict'
import { test } from 'node:test'
import { editHoursOnlySave } from '@/lib/canonical'
import { DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import { storedBookingTimesForDate } from './bookingSlotRules'

// Rulebook 1.160.0 §4.3: the sub contractor Edit booking has no Full day / AM / PM buttons, only a start and a finish.
const day = new Date('2026-03-04T12:00:00Z') // a Wednesday
const policy = { ...DEFAULT_PAYROLL_POLICY, standardDayStart: '07:30', standardDayEnd: '16:00' }
const opens = (timeSlot: string, workStartTime?: string, workEndTime?: string) =>
  storedBookingTimesForDate({ date: day, timeSlot, workStartTime, workEndTime }, policy)

test('a stored booking opens on its own times, else its slot that day', () => {
  assert.deepEqual(opens('FULL_DAY'), { start: '07:30', end: '16:00' })
  assert.deepEqual(opens('AM'), { start: '07:30', end: '12:00' })
  assert.deepEqual(opens('PM'), { start: '12:30', end: '16:00' })
  assert.deepEqual(opens('CUSTOM_HOURS', '09:15', '14:45'), { start: '09:15', end: '14:45' })
})

test('a stored AM saved untouched stays an AM; the whole day chosen on it is saved', () => {
  const stored = { timeSlot: 'AM', workStartTime: null, workEndTime: null }
  const openedTimes = opens('AM')
  const save = (start: string, end: string) => editHoursOnlySave({ times: { start, end }, openedTimes, stored })
  assert.equal(save(openedTimes.start, openedTimes.end).hoursChanged, false)
  assert.equal(save('07:30', '16:00').hoursChanged, true)
})
