import assert from 'node:assert/strict'
import test from 'node:test'
import { exportedAtTextCounts } from './plan.mjs'

test('report-timesheet-exportedat-text: counts timesheets whose exportedAt is text, nothing else', () => {
  const counts = exportedAtTextCounts({
    sheets: [
      { id: 'timesheet_u1_1', data: { exportedAt: '2026-11-15T09:00:00Z' } },
      { id: 'timesheet_u1_2', data: { exportedAt: { seconds: 1763197200, nanoseconds: 0 } } },
      { id: 'timesheet_u1_3', data: { exportedAt: '' } },
      { id: 'timesheet_u1_4', data: {} },
      { id: 'jobTypes', data: { exportedAt: 'x' } },
    ],
  })
  assert.deepEqual(counts, {
    sheetsChecked: 4,
    exportedAtText: 2,
    blankText: 1,
    ids: [
      { id: 'timesheet_u1_1', value: '2026-11-15T09:00:00Z' },
      { id: 'timesheet_u1_3', value: '' },
    ],
  })
})
