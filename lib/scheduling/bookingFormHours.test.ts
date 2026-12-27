/** The hours bar and its switches on the booking forms. */
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import type { ScheduleDateSlot } from './scheduleUtils.ts'

;(createRequire(import.meta.url).extensions as Record<string, unknown>)['.css'] = () => {}
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8')

test('a sub contractor booking offers no unpaid break switch, somebody of the company still has it', async () => {
  const { ScheduleSelectedDates } = await import('../../components/projects/scheduling/ScheduleSelectedDates.tsx')
  const slot = { date: new Date(2027, 0, 5), slot: 'CUSTOM', workStartTime: '08:00', workEndTime: '16:30', isBreakRemoved: false } as unknown as ScheduleDateSlot
  const drawn = (props: { showBreak?: boolean }) =>
    renderToString(createElement(ScheduleSelectedDates, { slots: [slot], onSlotChange: () => {}, onRemove: () => {}, ...props }))
  assert.match(drawn({}), /Take off unpaid break.*type="checkbox"/)
  assert.doesNotMatch(drawn({ showBreak: false }), /Take off unpaid break|type="checkbox"/)
  assert.match(drawn({ showBreak: false }), /data-hours-track/, 'the times are still chosen')
  assert.match(read('components/projects/scheduling/ScheduleSubcontractorForm.tsx'), /<ScheduleSelectedDates[^>]*(=>[^>]*)*showBreak=\{false\}/)
  assert.doesNotMatch(read('components/projects/scheduling/ScheduleOperativeForm.tsx'), /showBreak/)
})

test('booking yourself in: the hours bar is not made anew while it is dragged', () => {
  // A component declared inside the screen is another one at every change, so the bar under the pointer went with it.
  const screen = read('components/schedule/MyScheduleSelfBookingScreen.tsx')
  const inside = screen.slice(screen.indexOf('export function MyScheduleSelfBookingScreen'))
  const declared = [...inside.matchAll(/^ {2}(?:function|const) ([A-Z][a-z]\w*)\b/gm)].map(([, name]) => name)
  assert.deepEqual(declared.filter((name) => new RegExp(`<${name}\\b`).test(inside)), [])
  assert.match(inside, /\{slotPicker\(\{/)
  assert.equal(inside.match(/\blocationRow\(\{ locKey: /g)?.length, 3)
})
