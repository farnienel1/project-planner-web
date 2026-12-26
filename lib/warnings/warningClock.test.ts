import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { warningClockKey } from './useOrganizationDayKey.ts'

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

// A page opened at 09:00 showed no "Material order not placed" all evening: its clock moved on at midnight only.
test('the clock of the warning scans moves on at the material order cut-off and at midnight', () => {
  const cutOff = { materialCutOffHour: 15, materialCutOffMinute: 30 }
  const key = (iso: string, clock: Parameters<typeof warningClockKey>[2] = cutOff) => warningClockKey(new Date(iso), 'Europe/Madrid', clock)
  // Madrid is an hour ahead of UTC in December.
  assert.equal(key('2026-12-29T08:00:00Z'), key('2026-12-29T14:29:00Z'))
  assert.notEqual(key('2026-12-29T14:29:00Z'), key('2026-12-29T14:30:00Z'))
  assert.equal(key('2026-12-29T14:30:00Z'), key('2026-12-29T22:59:00Z'))
  assert.notEqual(key('2026-12-29T22:59:00Z'), key('2026-12-29T23:00:00Z'))
  // No setting saved: 16:00.
  assert.notEqual(key('2026-12-29T14:59:00Z', null), key('2026-12-29T15:00:00Z', null))
})

test('Home and Warnings scan with that clock', () => {
  assert.match(read('components/home/HomeScreen.tsx'), /const now = useMemo\(\(\) => new Date\(\), \[homeDayKey, homeClockKey\]\)/)
  assert.match(read('app/dashboard/warnings/page.tsx'), /const referenceDate = useMemo\(\(\) => new Date\(\), \[clockKey\]\)/)
})
