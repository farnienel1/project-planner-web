import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'

// The picker's stylesheet is for the browser; Node reads it as nothing.
const load = createRequire(import.meta.url)
load.extensions['.css'] = () => {}
const { HoursTimelinePicker } = load('@/components/scheduling/HoursTimelinePicker') as typeof import('@/components/scheduling/HoursTimelinePicker')

const policy = {
  ...DEFAULT_PAYROLL_POLICY,
  standardDayStart: '07:30',
  standardDayEnd: '16:00',
  breakPaid: false,
  breakWindowStart: '12:00',
  breakWindowEnd: '12:30',
}
const draw = (breakRemoved: boolean) =>
  renderToStaticMarkup(
    h(HoursTimelinePicker, { start: '07:30', end: '16:00', breakRemoved, policy, onStart() {}, onEnd() {}, onBreak() {} })
  )
/** left and width, in per cent of the day, of the pale band the unpaid break is drawn with. */
const breakBand = (html: string) => {
  const found = /class="absolute inset-y-1 rounded-xs bg-white\/50" style="left:([\d.]+)%;width:([\d.]+)%"/.exec(html)
  return found ? [Number(found[1]), Number(found[2])] : null
}

test('the break on the timeline is as long as the break: 12:00 to 12:30 is 30 of 1,440 minutes', () => {
  const band = breakBand(draw(false))
  assert.ok(band)
  assert.equal(band[0], 50)
  assert.ok(Math.abs(band[1] - (30 / 1440) * 100) < 0.01, `width ${band[1]}%`)
})

test('no band when the unpaid break is off', () => {
  assert.equal(breakBand(draw(true)), null)
})
