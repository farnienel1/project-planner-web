/** The job's Health & safety page on the website shows and finds what the phones do, through the shared rules. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { toolboxTalkPickerRow } from '@/lib/canonical'

const page = readFileSync(new URL('../../components/projects/features/ProjectHealthSafetySection.tsx', import.meta.url), 'utf8')

test('a talk in the library says what it is for, approved or a draft, and whether it is the company’s own', () => {
  const talk = { id: 'T1', title: 'Ladders', category: 'General', isGeneral: true, trades: [], purpose: 'Safe use of ladders', keyPoints: [], source: 'uploaded', status: ' Draft ' }
  const { purpose, statusText, approved, uploaded } = toolboxTalkPickerRow(talk as never)
  assert.deepEqual([purpose, statusText, approved, uploaded], ['Safe use of ladders', 'Draft', false, true])
  const library = toolboxTalkPickerRow({ ...talk, source: 'library', status: undefined } as never)
  assert.deepEqual([library.statusText, library.approved, library.uploaded], ['Approved', true, false])
  for (const shown of ['{row.purpose}', 'label={row.statusText}', 'label={TOOLBOX_TALK_UPLOADED_TEXT}']) assert.ok(page.includes(shown), shown)
})

test('RAMS and other documents are searched by the shared rule, and only the matches are listed', () => {
  for (const kind of ['rams', 'other']) assert.ok(page.includes(`healthSafetyDocumentSearch({ kind: '${kind}'`), kind)
  for (const list of ['shownRams.map(', 'shownOther.map(']) assert.ok(page.includes(list), list)
  for (const whole of ['data.ramsDocuments.map(', 'data.otherDocuments.map(']) assert.ok(!page.includes(whole), whole)
})
