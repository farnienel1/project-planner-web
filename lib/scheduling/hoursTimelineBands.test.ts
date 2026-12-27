import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import { paidBookedHours, shownOvertimeRate } from '@/lib/timesheets/timesheetHours'

// The picker's stylesheet is for the browser; Node reads it as nothing.
const load = createRequire(import.meta.url)
load.extensions['.css'] = () => {}
const { HoursTimelinePicker } = load('@/components/scheduling/HoursTimelinePicker') as typeof import('@/components/scheduling/HoursTimelinePicker')
const { SubcontractorBookingEditSheet } = load(
  '@/components/projects/scheduling/SubcontractorBookingEditSheet'
) as typeof import('@/components/projects/scheduling/SubcontractorBookingEditSheet')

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

test("a sub contractor's Edit booking says the same paid hours under the timeline and in the box", () => {
  const monday = new Date('2026-11-23T00:00:00Z')
  const open = (row: Record<string, unknown>) =>
    renderToStaticMarkup(
      h(SubcontractorBookingEditSheet, {
        organizationId: 'ORG',
        booking: { id: 'B1', subcontractorId: 'S1', projectId: 'P1', date: monday, ...row } as never,
        subcontractor: null,
        payroll: policy,
        onSaved() {},
        onClose() {},
      })
    )
  const figures = (html: string) => {
    const line = /data-testid="hours-breakdown-summary">.*?<b>([\d.]+) paid hours?<\/b>/.exec(html)?.[1]
    const total = /Total paid hours<\/span>.*?<dd[^>]*>([\d.]+)h/.exec(html)?.[1]
    return [line, total]
  }
  assert.deepEqual(figures(open({ timeSlot: 'FULL DAY' })), ['8', '8'])
  assert.deepEqual(figures(open({ timeSlot: 'AM' })), ['4', '4'])
  assert.deepEqual(figures(open({ timeSlot: 'PM' })), ['4', '4'])
  assert.deepEqual(
    figures(open({ timeSlot: 'CUSTOM_HOURS', workStartTime: '07:30', workEndTime: '18:00', isBreakRemoved: true })),
    ['11.5', '11.5']
  )
})

test("Edit Hours of a timesheet prices every figure at the overtime rate typed", () => {
  const monday = new Date('2026-11-23T00:00:00Z')
  const paid = (typed: number | null, own: number | null) =>
    paidBookedHours('customHours', '07:30', '18:00', policy, false, monday, shownOvertimeRate({ bookingOtMultiplierOverride: own }, typed))
  assert.deepEqual([paid(null, null), paid(2, null), paid(3, null)], [11, 12, 14])
  // Nothing typed, or a standard line: the booking's own rate, which Save keeps.
  assert.deepEqual([paid(null, 2), paid(3, 2)], [12, 14])
})
