import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseTimesheetManagerAmount } from './timesheetMoney.ts'
import { timesheetEntryAmount } from '../canonical/timesheetEntryDraft.ts'

test('timesheetEntryAmount strips a pound sign like iOS', () => {
  assert.equal(timesheetEntryAmount('£12.50'), 12.5)
  assert.equal(timesheetEntryAmount('  40  '), 40)
  assert.equal(timesheetEntryAmount('£0'), null)
  assert.equal(timesheetEntryAmount(''), null)
  assert.equal(timesheetEntryAmount('abc'), null)
})

test('parseTimesheetManagerAmount allows zero like the iOS amount sheet', () => {
  assert.equal(parseTimesheetManagerAmount('£0'), 0)
  assert.equal(parseTimesheetManagerAmount('12.50'), 12.5)
  assert.equal(parseTimesheetManagerAmount('-1'), null)
})

test('timesheet money parsers refuse an out-of-range amount', () => {
  assert.equal(timesheetEntryAmount('1e20'), null)
  assert.equal(parseTimesheetManagerAmount('1e20'), null)
})
