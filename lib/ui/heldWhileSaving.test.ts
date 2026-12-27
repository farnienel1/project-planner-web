/**
 * What is saved is read when Save is pressed. A form that stayed editable while its photos or files went up took words
 * that were in nothing that was saved, and then closed.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { HeldWhileSaving } from '@/components/ui/HeldWhileSaving'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

test('the fields take nothing while the form saves, and everything before and after', () => {
  const html = (saving: boolean) => renderToStaticMarkup(createElement(HeldWhileSaving, { saving }, createElement('input')))
  assert.match(html(true), /<div inert=""[^>]*><input\/><\/div>/)
  assert.doesNotMatch(html(false), /inert/)
})

/** Each form that uploads or waits before it closes, and the first and last thing in it that must be held. */
const HELD: [file: string, saving: string, first: string, last: string][] = [
  ['components/tasks/upgrade/TaskForm.tsx', 'saving', 'id="tk-title"', 'addChecklistItem'],
  ['components/tasks/upgrade/TaskComplete.tsx', 'Boolean(saving)', 'setTicks((prev)', 'setTicks((prev)'],
  ['components/site-audit/SiteAuditEdit.tsx', 'saving', 'Audit type', 'label="Add photos"'],
  ['components/variations/NewVariationSheet.tsx', 'saving', 'aria-label="VO number"', '+ Add more evidence'],
  ['components/overtime/PayeClaimsScreen.tsx', 'saving', "'Price work name'", 'setAmount(e.target.value)'],
  ['components/timesheets/TimesheetPeriodPage.tsx', 'saving', "'Price work name'}", 'setAgreedManagerName(name)'],
]

for (const [file, saving, first, last] of HELD) {
  test(`${file}: its fields are held while it saves`, () => {
    const parts = read(file).split(`<HeldWhileSaving saving={${saving}}>`)
    assert.equal(parts.length, 2)
    const held = parts[1].slice(0, parts[1].indexOf('</HeldWhileSaving>'))
    assert.ok(held.includes(first), `${first} is held`)
    assert.ok(held.includes(last), `${last} is held`)
  })
}

test('the completion notes and the status of a task are held too', () => {
  assert.match(read('components/tasks/upgrade/TaskComplete.tsx'), /id="tk-notes"\s+className="tk-textarea"\s+readOnly=\{Boolean\(saving\)\}/)
  assert.match(read('components/tasks/upgrade/TaskForm.tsx'), /disabled=\{saving \|\| task\?\.status === 'Completed'\}\s+onClick=\{\(\) => setStatus/)
})

test('a deadline, and the expiry dates and certificates of a person, are held too', () => {
  assert.match(read('components/projects/features/deadlines/DeadlinePanels.tsx'), /<form id="deadline-editor" inert=\{saving\}/)
  const panels = read('components/projects/features/deadlines/DeadlinePanels.tsx')
  assert.match(panels, /closeDisabled=\{saving\}/)
  assert.match(panels, /disabled=\{closeDisabled\} onClick=\{onClose\}/)
  assert.match(panels, /event\.target === event\.currentTarget && !closeDisabled\) onClose\(\)/)
  const editor = read('components/qualifications/OperativeQualificationsEditor.tsx')
  assert.match(editor, /<div inert=\{saving \|\| uploading\} className=\{pv \? 'up-qgrid'/)
  assert.match(editor, /disabled=\{saving \|\| uploading\} onClick=\{openPicker\}/)
})

test('the three Health & Safety upload forms are held while their own file goes up', () => {
  const source = read('components/projects/features/ProjectHealthSafetySection.tsx')
  const forms = source.match(/<form id="hs-upload-[^>]*>/g) ?? []
  assert.equal(forms.length, 3)
  // Each by its own upload: one that goes on behind a closed form holds no other.
  assert.deepEqual(forms.map((form) => form.match(/inert=\{uploading === '(\w+)'\}/)?.[1]), ['talk', 'rams', 'other'])
  assert.deepEqual([...source.matchAll(/setUploading\('(\w+)'\)/g)].map((match) => match[1]), ['talk', 'rams', 'other'])
})
