import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { LEAVE_NOTE_HINT } from '../canonical/index.ts'

test('every field for a note on annual leave has the hint beside it', () => {
  assert.equal(LEAVE_NOTE_HINT, "Please don't write medical details here.")
  const folder = new URL('../../components/annual-leave/', import.meta.url)
  const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length
  const fields: Record<string, number> = {}
  for (const name of readdirSync(folder).filter((file) => file.endsWith('.tsx'))) {
    const page = readFileSync(new URL(name, folder), 'utf8')
    const notes = count(page, /<textarea|window\.prompt\(/g)
    assert.equal(count(page, /\{LEAVE_NOTE_HINT\}/g), notes, name)
    if (notes) fields[name] = notes
  }
  assert.deepEqual(fields, { 'LeaveAdjustments.tsx': 1, 'OperativeAnnualLeaveCalendar.tsx': 1, 'OperativeAnnualLeaveManagement.tsx': 1 })
})
