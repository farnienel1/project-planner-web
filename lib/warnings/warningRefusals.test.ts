import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ClashWarningCard } from '@/components/warnings/ClashWarningCard'

const card = (error: string | null) =>
  renderToStaticMarkup(
    createElement(ClashWarningCard, {
      kind: 'operativeClash',
      personName: 'Sam Lee',
      date: new Date('2026-12-29T12:00:00Z'),
      entries: [],
      error,
      onApprove: async () => {},
    })
  )

test('a clash card says why Approve or Remove was refused, and nothing before', () => {
  assert.match(card('Could not approve this clash.'), /role="alert">Could not approve this clash\.</)
  assert.doesNotMatch(card(null), /role="alert"/)
})

test('a clash that was approved is never told as refused when only the list could not be read again', () => {
  const page = readFileSync('app/dashboard/warnings/page.tsx', 'utf8')
  const accept = page.slice(page.indexOf('const handleAcceptClash'), page.indexOf('const handleUnapproveClash'))
  assert.match(accept, /\]\)\.catch\(\(\) => null\)\s+if \(!lists\) return/)
})

test('no step of the Warnings page ends in an error nobody catches', () => {
  const screen = readFileSync('components/warnings/WarningsScreen.tsx', 'utf8')
  assert.doesNotMatch(screen, /throw /)
  // Every awaited step a card starts is followed by its `catch`, and the reason is kept on the page: a refused step can
  // take its card off the live list and put it back as a new one.
  for (const step of ['await onAcceptClash(clash)', 'await onDeleteBooking(entry.bookingId)', 'await onDismissQualification?.(warning)']) {
    const from = screen.indexOf(step)
    assert.ok(from > 0, step)
    const rest = screen.slice(from)
    assert.match(rest, /setRefused\(\{ /)
    assert.ok(/^[^]{0,220}\} catch \(caught\) \{/.test(rest), step)
  }
})
