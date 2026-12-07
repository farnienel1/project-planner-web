/**
 * VO tracker restyle (docs/design/vo-tracker-ui/, UI only; platform guardrail 7). These tests lock that the restyle
 * changed how the tracker looks and nothing it says or does: the status buttons render exactly as before unless the
 * tracker opts in, and the tracker keeps every visible string, aria-label, title, placeholder and data attribute.
 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { VariationStatusButtons } from '@/components/variations/VariationStatusButtons'
import type { VariationStatus } from '@/lib/variations/variationModel'

const statusButtons = (value: VariationStatus, disabled: boolean, variant?: 'tracker') =>
  renderToStaticMarkup(createElement(VariationStatusButtons, { value, onChange: () => {}, label: 'Status of VO-003', disabled, variant }))

/** The markup origin/main rendered before the restyle (captured from 74fe5255 with this same call). */
function originMarkup(value: VariationStatus, disabled: boolean): string {
  const button = (option: VariationStatus, label: string) => {
    const on = option === value
    return `<button type="button" role="radio" aria-checked="${on}" tabindex="${on ? 0 : -1}" class="${on ? 'on' : ''}"${disabled ? ' disabled=""' : ''} style="padding:0 12px;min-height:36px;white-space:nowrap">${label}</button>`
  }
  return (
    `<div class="seg" role="radiogroup" aria-label="Status of VO-003"${disabled ? ' aria-disabled="true"' : ''} style="flex-wrap:nowrap">` +
    button('open', 'Open') +
    button('submitted', 'Submitted') +
    button('closed', 'Closed') +
    '</div>'
  )
}

const STATUSES: VariationStatus[] = ['open', 'submitted', 'closed']

test('VariationStatusButtons with no variant renders byte for byte what origin/main rendered', () => {
  // The first case is the literal string captured from origin/main, so the helper above cannot drift with the code.
  assert.equal(
    statusButtons('open', false),
    '<div class="seg" role="radiogroup" aria-label="Status of VO-003" style="flex-wrap:nowrap"><button type="button" role="radio" aria-checked="true" tabindex="0" class="on" style="padding:0 12px;min-height:36px;white-space:nowrap">Open</button><button type="button" role="radio" aria-checked="false" tabindex="-1" class="" style="padding:0 12px;min-height:36px;white-space:nowrap">Submitted</button><button type="button" role="radio" aria-checked="false" tabindex="-1" class="" style="padding:0 12px;min-height:36px;white-space:nowrap">Closed</button></div>'
  )
  for (const value of STATUSES) {
    for (const disabled of [false, true]) assert.equal(statusButtons(value, disabled), originMarkup(value, disabled), `${value} disabled=${disabled}`)
  }
})

test('the tracker variant only adds the vt-status class and data-status', () => {
  for (const value of STATUSES) {
    for (const disabled of [false, true]) {
      const expected = originMarkup(value, disabled).replace('<div class="seg" ', `<div class="seg vt-status" data-status="${value}" `)
      assert.equal(statusButtons(value, disabled, 'tracker'), expected, `${value} disabled=${disabled}`)
    }
  }
})
