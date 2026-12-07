/**
 * VO tracker restyle (docs/design/vo-tracker-ui/, UI only; platform guardrail 7). These tests lock that the restyle
 * changed how the tracker looks and nothing it says or does: the status buttons render exactly as before unless the
 * tracker opts in, and the tracker keeps every visible string, aria-label, title, placeholder and data attribute.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { VariationStatusButtons } from '@/components/variations/VariationStatusButtons'
import type { VariationStatus } from '@/lib/variations/variationModel'

// The tracker imports its CSS (bundled by Next.js); Node cannot load CSS, so it is ignored here
// (as lib/daily-overview/bookingSheetRender.test.ts does).
const nodeRequire = createRequire(import.meta.url)
;(nodeRequire.extensions as Record<string, unknown>)['.css'] = () => {}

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

// ---- The tracker screen ---------------------------------------------------------------------------------------------

const project = { id: 'p1', jobNumber: 'C984', siteName: '71 Broadwick Street', managerId: 'm1', managerIds: [] } as never

async function renderTracker(signedIn: boolean): Promise<string> {
  const { VariationTrackerScreen } = await import('@/components/variations/VariationTrackerScreen')
  const { useAuthStore } = await import('@/lib/stores/authStore')
  // A server render reads the store's initial state (zustand's server snapshot), so the signed-in admin goes there.
  Object.assign(useAuthStore.getInitialState(), {
    user: signedIn ? { id: 'u1', firstName: 'Test', surname: 'Admin', email: 'admin@example.test', role: 'admin', permissions: { adminAccess: true } } : null,
    organization: signedIn ? { id: 'org1' } : null,
  })
  return renderToStaticMarkup(createElement(VariationTrackerScreen, { project, parentType: 'project' }))
}

/** Visible text (tags removed, entities decoded, whitespace collapsed). */
const textOf = (html: string) =>
  html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()

test('no access: the same heading, text and Back link, outside the overlay', async () => {
  const html = await renderTracker(false)
  assert.equal(textOf(html), 'VO tracker The tracker is for admins and the managers of this job. Back to variations')
  assert.match(html, /<h3>VO tracker<\/h3>/)
  assert.match(html, /<a class="btn sm" href="\/dashboard\/projects\/p1\/variations">Back to variations<\/a>/)
  assert.doesNotMatch(html, /fixed inset-0/)
})

test('the tracker keeps every visible string, aria-label, title, placeholder and control (signed in, before the listeners)', async () => {
  const html = await renderTracker(true)
  // The full-screen overlay with its own scroll; its role and label.
  assert.match(html, /<div class="vt fixed inset-0 z-30 overflow-auto [^"]*" role="region" aria-label="VO tracker">/)
  // Visible text, in order, word for word as before (the tracker document has not loaded, so it reads as off).
  assert.equal(
    textOf(html),
    [
      '← Back to variations Tracker on Lock order VO tracker C984 · 71 Broadwick Street',
      '0 Variations 0h Labour hours £0.00 Total cost',
      'Tracker is off Variations keep the number they were given when raised. Turn the tracker on to reorder them. The rest of the app carries on unchanged.',
      'All Open Submitted Closed',
      'VO Heading and description Status Hours Cost Dates',
      'No variations.',
      'Add to tracker Add',
      'How the tracker works',
      'Every variation on the job is here, in its current order. Turning the tracker on renumbered nothing.',
      'Drag an open variation to change the order. The numbers update as you drag and are saved when you drop.',
      'Submitted and closed variations are pinned. The client has seen those numbers, so they keep them and cannot be moved. They can still be removed.',
      'Every renumber is recorded on the variation ("was VO-003") and shows in the Excel export.',
      'A number is never reused: a removed variation retires its number, and the others do not close the gap.',
      "Add what site doesn't know about. It shows up in their app as open, with no hours, ready to be filled in.",
    ].join(' ')
  )
  // Links, labels, titles and placeholders.
  assert.match(html, /<a class="vt-back" href="\/dashboard\/projects\/p1\/variations">← Back to variations<\/a>/)
  assert.match(html, /<label class="vt-switch vt-switch-lock" title="Stops every move and renumber on this job, for everyone, until unlocked">/)
  assert.match(html, /<input type="checkbox"\/>/, 'Tracker on: an unchecked checkbox, enabled')
  assert.match(html, /<input type="checkbox" disabled=""\/>/, 'Lock order: disabled while the tracker is off and unlocked')
  assert.match(html, /<h1 class="vt-title">VO tracker<\/h1>/)
  assert.match(html, /aria-label="Totals"/)
  assert.match(html, /role="tablist" aria-label="Filter by status"/)
  assert.equal((html.match(/role="tab" aria-selected="true"/g) || []).length, 1)
  assert.equal((html.match(/role="tab" aria-selected="false"/g) || []).length, 3)
  assert.match(html, /<th aria-label="Move"><\/th>/)
  assert.match(html, /<th aria-label="Actions"><\/th>/)
  assert.match(html, /<td colSpan="8">No variations\.<\/td>/)
  assert.match(html, /<b class="vt-card-title">Add to tracker<\/b>/)
  assert.match(html, /<input class="vt-input" placeholder="Heading" aria-label="Heading of the new variation" value=""\/>/)
  assert.match(html, /<button type="submit" class="btn sm primary vt-add" disabled="">/, 'Add: disabled while the heading is empty')
  assert.match(html, /<h2 class="vt-card-title">How the tracker works<\/h2>/)
  assert.equal((html.match(/<li>/g) || []).length, 6)
  // Icons are decoration only.
  for (const svg of html.match(/<svg[^>]*>/g) || []) assert.match(svg, /aria-hidden="true"/)
})

test('the row markup keeps its handlers, attributes, wording and the 44 × 44 handle (source lock)', () => {
  // Rows come from the Firestore listener, which a server render never runs; the row wording and attributes are locked
  // against the source instead. The browser harness (scripts/ui-harness/vo-tracker) renders the rows themselves.
  const source = fs.readFileSync(path.join(process.cwd(), 'components/variations/VariationTrackerScreen.tsx'), 'utf8')
  const kept = [
    'data-vo-id={row.id}',
    'draggable={draggable}',
    'onDragStart={(event) => {',
    'onDragOver={(event) => {',
    'onDrop={(event) => {',
    'onDragEnd={() => {',
    'style={{ opacity: dragId && dragId !== row.id ? 0.92 : 1 }}',
    'onPointerDown={pinned && canDrag ? () => showLocked(row) : undefined}',
    'title={VARIATION_PINNED_MESSAGE}',
    'aria-label={`${row.voNumber} is locked`}',
    'onClick={() => showLocked(row)}',
    "touchAction: draggable ? 'none' : undefined,",
    'minWidth: 44,',
    'minHeight: 44,',
    'startPointerDrag(row.id, event.pointerId, event.clientX, event.clientY)',
    'disabled={!canDrag || openIds.indexOf(row.id) <= 0} aria-label={`Move ${row.voNumber} up`} onClick={() => moveBy(row.id, -1)}',
    'disabled={!canDrag || openIds.indexOf(row.id) === openIds.length - 1} aria-label={`Move ${row.voNumber} down`} onClick={() => moveBy(row.id, 1)}',
    '{step?.changed ? <s>{row.voNumber}</s> : row.voNumber}',
    '{step?.changed ? <b className="vt-vonew">→ {step.to}</b> : null}',
    "{previous.length ? <span className=\"vt-was\">was {previous.join(', ')}</span> : null}",
    'label={`Heading of ${row.voNumber}`}',
    'label={`Description of ${row.voNumber}`}',
    "placeholder={multiline ? 'Add a description' : 'Add a heading'}",
    'trackerItemsLines(t).map((line) => (',
    'label={`Status of ${row.voNumber}`}',
    "if (status === 'submitted' && !window.confirm('This variation has gone to the client. Its number will be pinned.')) return",
    '<dt>Raised</dt>',
    '{row.createdByName ? <dd className="vt-by">by {row.createdByName}</dd> : null}',
    "{(row.status === 'submitted' || row.status === 'closed') && row.submittedAt ? (",
    '<dt>Submitted</dt>',
    'href={`${base}?edit=${encodeURIComponent(row.id)}`}',
    'Edit items',
    "if (!window.confirm(`Remove ${row.voNumber}? Its number is retired and never reused; the other numbers stay as they are.`)) return",
    'Remove',
    '{visible.length === 0 ? (',
    'colSpan={showCost ? 8 : 7}',
    "if (!window.confirm('Every existing variation will be pulled in, in its current order. Nothing will be renumbered.')) return",
    'await disableTracker(organization.id, project.id, parentType).catch(',
    'disabled={busy || (!tracker?.enabled && !orderLocked)}',
    'disabled={busy || !canDrag} onClick={() => void reopen(message.reopenId as string)}',
    '{VARIATION_REOPEN_BUTTON_LABEL}',
    "onClick={() => setMessage(null)}>OK</button>",
    "{message.tone === 'warn' ? (",
    "'Show All to drag.'",
    "'Order locked.'",
    "'Saving…'",
    "'Drag open variations, or use ↑ ↓. Saved on drop.'",
    "'Could not save.'",
    "'Could not change the status.'",
    "'Could not remove it.'",
    "'Could not add it.'",
    "'The tracker could not be turned on.'",
    "'The lock could not be changed.'",
    'Nobody can move or renumber a',
    'variation until it is unlocked. Editing, status changes and removal still work.',
    'disabled={busy || !heading.trim()}',
    'const scroller = scrollParentOf(tableRef.current)',
  ]
  for (const needle of kept) assert.ok(source.includes(needle), `kept: ${needle}`)
  // The 📌 / ⋮⋮ / ↑ / ↓ glyphs became aria-hidden icons; the items line is chips, not one string joined with " · ".
  assert.ok(!source.includes("join(' · ')"))
})

test('the restyle adds no vertical scroll container: only the table card scrolls sideways, above 1100px', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'app/vo-tracker-ui.css'), 'utf8')
  assert.doesNotMatch(css, /overflow-y\s*:\s*(auto|scroll)/)
  assert.doesNotMatch(css, /position\s*:\s*sticky/)
  assert.match(css, /\.vt-tcard \{[^}]*overflow-x: auto;/)
  assert.match(css, /@media \(max-width: 1100px\) \{\s*\.vt-tcard \{ overflow: visible; \}/)
  // No hard-coded colour in the component: tokens only.
  const component = fs.readFileSync(path.join(process.cwd(), 'components/variations/VariationTrackerScreen.tsx'), 'utf8')
  assert.doesNotMatch(component, /['"`]#[0-9a-fA-F]{3,8}['"`]/)
})
