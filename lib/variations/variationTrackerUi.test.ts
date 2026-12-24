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
      // Owner 7 Dec: the band tile reads "Extra costs" (was "Total cost"); the figure is the same costTotal.
      '0 Variations 0h Labour hours £0.00 Extra costs',
      'Tracker is off Variations keep the number they were given when raised. Turn the tracker on to reorder them. The rest of the app carries on unchanged.',
      'All Open Submitted Closed',
      // Owner 7 Dec: a Materials column between Hours and Extra costs ("Move the materials column inbetween hours and
      // extra costs"), and "Extra costs" (was "Cost").
      'VO Heading and description Status Hours Materials Extra costs Dates',
      'No variations.',
      'Add to tracker Add',
      'How the tracker works',
      'Every variation on the job is here, in its current order. Turning the tracker on renumbered nothing.',
      'Drag an open variation to change the order. The numbers update as you drag and are saved when you drop.',
      'Submitted and closed variations are pinned. The client has seen those numbers, so they keep them and cannot be moved. They can still be removed.',
      'Every renumber is recorded on the variation ("was VO-003") and shows in the Excel export.',
      // Rulebook 1.107.0 (owner 7 Dec): the number note is the rulebook's VARIATION_TRACKER_NUMBER_NOTE (deliberate change
      // from "A number is never reused: a removed variation retires its number, and the others do not close the gap.").
      // 1.109.0 (owner 7 Dec): a number sent to the client may be given to an open variation after a question.
      "New variations and drags never reuse a number, and the others do not close a gap. An admin or the job's manager can give an open variation any number no live variation has, and is asked first if another variation had that number before.",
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
  assert.match(html, /<td colSpan="9">No variations\.<\/td>/)
  // The editor is closed: no dialog, and the overlay is not inert.
  assert.doesNotMatch(html, /role="dialog"/)
  assert.doesNotMatch(html, /inert/)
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
    // Owner 7 Dec: Edit items no longer links to `${base}?edit=` (which left the tracker); it is a button that opens the
    // Variations page's editor over the tracker. Same words; the button says it opens a dialog.
    'aria-haspopup="dialog"',
    'onClick={(event) => openEditor(row, event.currentTarget)}',
    'Edit items',
    'data-label="Extra costs"',
    'data-label="Materials"',
    // Rulebook 1.107.0: the rulebook's Remove question (was "Its number is retired and never reused; …").
    'if (!window.confirm(variationRemoveConfirmText(row.voNumber))) return',
    'Remove',
    '{visible.length === 0 ? (',
    'colSpan={showCost ? 9 : 8}',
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
  assert.ok(!source.includes('?edit='), 'Edit items stays in the tracker')
  assert.ok(!source.includes('data-label="Cost"'))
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


// ---- Owner 7 Dec: Materials column and Edit items over the tracker ---------------------------------------------------

test('materials: one line per material, name and the stored quantity, four lines then "+N more"', async () => {
  const { trackerMaterialLines, trackerMaterialsMoreText, TRACKER_MATERIALS_SHOWN } = await import('@/lib/variations/variationTrackerMaterials')
  const line = (n: number, quantity: string, extra: Record<string, unknown> = {}) => ({ id: `m${n}`, name: `Material ${n}`, quantity, ...extra })
  assert.equal(TRACKER_MATERIALS_SHOWN, 4)
  assert.deepEqual(trackerMaterialLines([]), { lines: [], more: 0 })
  assert.deepEqual(trackerMaterialLines(undefined), { lines: [], more: 0 })
  // As stored: the text quantity ("100m", "4", a legacy "1-" that is not a quantity), never converted or totalled.
  assert.deepEqual(trackerMaterialLines([line(1, '100m', { quantityValue: 100, unit: 'm' }), line(2, '4'), line(3, '1-')]).lines, [
    { id: 'm1', name: 'Material 1', quantity: '100m' },
    { id: 'm2', name: 'Material 2', quantity: '4' },
    { id: 'm3', name: 'Material 3', quantity: '1-' },
  ])
  // A number stored without its text reads through the rulebook reader (`variationMaterialQuantity`).
  assert.equal(trackerMaterialLines([{ id: 'x', name: 'Cable', quantity: '', quantityValue: 2.5, unit: 'kg' }]).lines[0].quantity, '2.5kg')
  // Five lines are shown whole (never "+1 more" in place of one line); six show four and "+2 more".
  const many = (n: number) => Array.from({ length: n }, (_, i) => line(i + 1, '1'))
  assert.deepEqual([trackerMaterialLines(many(5)).lines.length, trackerMaterialLines(many(5)).more], [5, 0])
  assert.deepEqual([trackerMaterialLines(many(6)).lines.length, trackerMaterialLines(many(6)).more], [4, 2])
  assert.deepEqual([trackerMaterialLines(many(12)).lines.length, trackerMaterialLines(many(12)).more], [4, 8])
  assert.equal(trackerMaterialsMoreText(8), '+8 more')
})

test('materials cell markup: a labelled list, "+N more" as plain text, "No materials" when empty', async () => {
  const { TrackerMaterials } = await import('@/components/variations/VariationTrackerScreen')
  const render = (materials: unknown[]) => renderToStaticMarkup(createElement(TrackerMaterials, { voNumber: 'VO-003', materials: materials as never }))
  assert.equal(render([]), '<span class="vt-mat-none">No materials</span>')
  assert.equal(
    render([{ id: 'a', name: 'Copper cable 2.5mm', quantity: '100m' }, { id: 'b', name: 'Back box', quantity: '4' }]),
    '<ul class="vt-mats" aria-label="Materials of VO-003"><li><span class="vt-mat-name">Copper cable 2.5mm</span><span class="vt-mat-q">100m</span></li><li><span class="vt-mat-name">Back box</span><span class="vt-mat-q">4</span></li></ul>'
  )
  const seven = render(Array.from({ length: 7 }, (_, i) => ({ id: `m${i}`, name: `M${i}`, quantity: '1' })))
  assert.equal((seven.match(/<li>/g) || []).length, 4)
  assert.match(seven, /<span class="vt-mat-more">\+3 more<\/span>$/)
  assert.doesNotMatch(seven, /<button|<a /, '"+N more" is not a click target')
})

test('Edit items opens the shared editor over the tracker; nothing moves while it is open (source lock)', () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'components/variations/VariationTrackerScreen.tsx'), 'utf8')
  for (const needle of [
    "import { UploadBanner, VariationEditor, readableVariationError, useVariationEditorSave } from './VariationEditor'",
    // UI state only: drag, ↑ ↓ and the pinned row's Reopen all read canDrag.
    // 1.107.0: nor while the Change number dialog is open.
    "const canDrag = Boolean(tracker?.enabled) && !orderLocked && filter === 'all' && !busy && !editing && !numberChange",
    // The overlay is inert while the editor (or, 1.107.0, the number dialog) is open; both are its siblings.
    'inert={editorOpen || numberChange ? true : undefined}',
    "onSave={(draft, files) => saveEdit({ editing, editStatus: null, draft, files, close: closeEditor })}",
    'onClose={closeEditor}',
    'focusOnOpen',
    'closeOnEscape',
    'editTrigger.current.focus({ preventScroll: true })',
  ]) {
    assert.ok(source.includes(needle), `tracker: ${needle}`)
  }
  // The editor is rendered after the overlay's closing </div>, in a fragment, so it never wraps the table.
  const overlayEnd = source.lastIndexOf('</div>\n      {editorOpen && editing && organization?.id && user ? (')
  assert.ok(overlayEnd > 0, 'the editor is rendered after the overlay, not inside it')
  // The Variations page uses the same editor and save path (no second copy of either).
  const workspace = fs.readFileSync(path.join(process.cwd(), 'components/variations/VariationsWorkspace.tsx'), 'utf8')
  assert.ok(workspace.includes("import { UploadBanner, VariationEditor, readableVariationError, useVariationEditorSave } from './VariationEditor'"))
  for (const file of [source, workspace]) {
    assert.ok(!/function VariationEditor\(/.test(file))
    assert.ok(!file.includes('createVariation({\n          organizationId,'), 'the editor save lives in VariationEditor.tsx only')
    assert.ok(!file.includes('addVariationEvidence'))
  }
})

test('the shared editor: the Variations page markup is unchanged; the tracker adds focus and Esc only', async () => {
  const { VariationEditor } = await import('@/components/variations/VariationEditor')
  const props = {
    existing: null,
    siblings: [],
    trackerEnabled: true,
    prefix: 'VO-',
    padding: 3,
    trades: [],
    subcontractors: [],
    currency: 'GBP',
    onClose: () => {},
    onSave: async () => {},
  }
  const page = renderToStaticMarkup(createElement(VariationEditor, props))
  assert.match(page, /^<div class="fixed inset-0 z-50 grid place-items-end bg-black\/40 sm:place-items-center" role="dialog" aria-modal="true" aria-label="New variation"><div class="h-\[min\(100dvh,920px\)\]/)
  assert.doesNotMatch(page.slice(0, 300), /tabindex/i)
  const tracker = renderToStaticMarkup(createElement(VariationEditor, { ...props, focusOnOpen: true, closeOnEscape: true }))
  assert.match(tracker, /^<div class="fixed inset-0 z-50 grid place-items-end bg-black\/40 sm:place-items-center outline-none" role="dialog" aria-modal="true" aria-label="New variation" tabindex="-1">/)
  // Past the outer element the sheet is the same.
  assert.equal(tracker.slice(tracker.indexOf('><div') ), page.slice(page.indexOf('><div')))
})


// ---- Rulebook 1.107.0: Change number ---------------------------------------------------------------------------------

test('Change number: open rows only, where a drag is offered, labelled by the rulebook (source lock)', () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'components/variations/VariationTrackerScreen.tsx'), 'utf8')
  for (const needle of [
    "const offersNumberChange = Boolean(tracker?.enabled) && !orderLocked && filter === 'all'",
    'const numberChangeDisabled = busy || Boolean(editing) || order !== null || dragId !== null',
    '{offersNumberChange && !pinned ? (',
    'disabled={numberChangeDisabled}',
    'aria-label={`${VARIATION_NUMBER_CHANGE_BUTTON_LABEL} of ${row.voNumber}`}',
    '{VARIATION_NUMBER_CHANGE_BUTTON_LABEL}',
    '{VARIATION_NUMBER_REUSE_CONFIRM_BUTTON_LABEL}',
    // The instant answer and the save both go through the rulebook; the banner is the drag save's.
    'const choice = variationNumberChangeChoice({',
    'variations: rows,',
    'if (choice.needsConfirm && !confirmedReuse) {',
    'await changeVariationNumber({',
    'variationRenumberSavedMessage([{ from: result.from, to: result.to }], result.copiesFailed)',
    // Nothing behind the dialog can be used while it is open; focus returns to the button.
    'inert={editorOpen || numberChange ? true : undefined}',
    'numberTrigger.current.focus({ preventScroll: true })',
    "if (event.key !== 'Escape' || event.nativeEvent.isComposing || state.saving) return",
    'role="dialog" aria-modal="true" aria-labelledby={titleId}',
  ]) {
    assert.ok(source.includes(needle), `has: ${needle}`)
  }
  // No hand-written number rule or wording in the screen.
  assert.doesNotMatch(source, /['"`][^'"`\n]*never reused/)
  // (Code only: comments may name the action.)
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
  assert.doesNotMatch(code, /'Use it again'|"Use it again"|'Change number'|"Change number"|>Change number<|>Use it again</)
  assert.doesNotMatch(source, /normalizeVariationNumberInput|variationNumberKey|padStart/)
})

test('the Change number dialog: field pre-filled, the refusal inline, the reuse question with the rulebook buttons', async () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'components/variations/VariationTrackerScreen.tsx'), 'utf8')
  assert.ok(source.includes("setNumberChange({ id: row.id, voNumber: row.voNumber, heading: row.heading, typed: row.voNumber, error: null, confirm: null, saving: false })"))
  assert.ok(source.includes('<p id={`${titleId}-error`} className="vt-dlg-error" role="alert">'))
  assert.ok(source.includes('<div className="vt-dlg-confirm" role="alert">'))
  const css = fs.readFileSync(path.join(process.cwd(), 'app/vo-tracker-ui.css'), 'utf8')
  // Tokens only (light and dark follow the page).
  const dialogCss = css.slice(css.indexOf('/* Change number'))
  assert.ok(dialogCss.length > 0)
  assert.doesNotMatch(dialogCss, /#[0-9a-fA-F]{3,8}\b/)
})

test('wording that 1.107.0 made false now comes from the rulebook (Remove on both screens, Help)', async () => {
  const canonical = await import('@/lib/canonical')
  const workspace = fs.readFileSync(path.join(process.cwd(), 'components/variations/VariationsWorkspace.tsx'), 'utf8')
  assert.ok(workspace.includes('window.confirm(variationRemoveConfirmText(selected.voNumber))'))
  assert.doesNotMatch(workspace, /never reused/)
  const help = fs.readFileSync(path.join(process.cwd(), 'components/help/HelpSupportScreen.tsx'), 'utf8')
  assert.ok(help.includes('VARIATION_NUMBER_HELP_TEXT,'))
  assert.doesNotMatch(help, /Numbers are never reused/)
  assert.equal(
    canonical.variationRemoveConfirmText('VO-003'),
    "Remove VO-003? New variations will not get its number. An admin or the job's manager can still give it to an open variation, but is asked first. The other numbers stay as they are."
  )
})
