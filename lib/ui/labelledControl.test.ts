import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createElement as h, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Field } from '@/components/users/profile-ui/primitives'
import { FormField } from '@/components/settings/primitives/FormField'
import { Input } from '@/components/settings/primitives/Input'
import { Select } from '@/components/settings/primitives/Select'

const connected = (html: string) => {
  const target = /<label for="([^"]+)"/.exec(html)?.[1]
  return Boolean(target) && html.split(` id="${target}"`).length === 2
}
const formField = (...children: ReactNode[]) =>
  renderToStaticMarkup(h(FormField, { label: 'Pay date', children: children.length === 1 ? children[0] : children }))

test('the label of a field points at its one control', () => {
  assert.ok(connected(formField(h(Input, { defaultValue: 'Nomad' }))))
  assert.ok(connected(formField(h(Input), 'Not a valid address', null)))
  const select = h(Select, { defaultValue: '' }, h('option', { value: '' }, 'Select'))
  assert.ok(connected(renderToStaticMarkup(h(Field, { label: 'Trade type', children: select }))))
})

test('a group, two controls or a control with its own name stay as they are', () => {
  for (const html of [
    formField(h('div', null, h(Input))),
    formField(h(Input, { 'aria-label': 'Payment date 1' })),
    formField(h(Input, { id: 'own' })),
    formField(h(Input, { key: 'a' }), h(Input, { key: 'b' })),
  ]) {
    assert.doesNotMatch(html, /<label for=/)
  }
})
