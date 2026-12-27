/**
 * Cancel or Escape while a variation was being saved closed the sheet, the save went on, and when it was answered it
 * closed whatever sheet was open by then, with the words in it. The sheet stays until its save is answered.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { isTimeoutError } from '../client/withTimeout'

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8')

test('Cancel waits for the save, and works again once it is answered', () => {
  const sheet = read('components/variations/NewVariationSheet.tsx')
  assert.match(sheet, /onClick=\{onCancel\} disabled=\{saving\}[^>]*>Cancel</)
  assert.match(sheet, /await onSave\([\s\S]*?\} finally \{\s+setSaving\(false\);/)
})

test('so does Escape on the tracker', () => {
  const editor = read('components/variations/VariationEditor.tsx')
  assert.match(editor, /if \(!saveRunning\.current\) onClose\(\)/)
  assert.match(editor, /saveRunning\.current = true\s+await onSave\([\s\S]*?\.finally\(\(\) => \{\s+saveRunning\.current = false/)
})

test('a save that is never answered gives the sheet back, and says that it may still arrive', async () => {
  const { variationSaveInTime, VARIATION_EDIT_TIMEOUT_MESSAGE, VARIATION_SAVE_LIMIT_MS, VARIATION_SAVE_TIMEOUT_MESSAGE } = await import('./variationSaveLimit')
  assert.equal(VARIATION_SAVE_LIMIT_MS, 20_000)
  const never = () => new Promise(() => undefined)
  await assert.rejects(variationSaveInTime(never, undefined, 5), (error: Error) => isTimeoutError(error) && error.message === VARIATION_SAVE_TIMEOUT_MESSAGE)
  await assert.rejects(variationSaveInTime(never, VARIATION_EDIT_TIMEOUT_MESSAGE, 5), { message: VARIATION_EDIT_TIMEOUT_MESSAGE })
  assert.equal(await variationSaveInTime(() => Promise.resolve('saved'), undefined, 5), 'saved')
  const editor = read('components/variations/VariationEditor.tsx')
  for (const save of ['createVariation', 'updateVariation', 'setVariationStatus']) {
    assert.match(editor, new RegExp(`await variationSaveInTime\\(\\s*\\(stillWanted\\) => ${save}\\(\\{[\\s\\S]{0,140}?stillWanted`), save)
    assert.doesNotMatch(editor, new RegExp(`await ${save}\\(`), save)
  }
  assert.match(editor, /isTimeoutError\(err\) \? err : new Error/)
})

test('a cancelled form that saves in the background closes no other form', () => {
  const page = read('components/timesheets/TimesheetPeriodPage.tsx')
  assert.equal(page.match(/if \(extraFormRound\.current === round\) \{\s+setExtraMode\(null\)/g)?.length, 2)
  assert.match(page, /onCancel=\{\(\) => \{\s+extraFormRound\.current \+= 1/)
  const safety = read('components/projects/features/ProjectHealthSafetySection.tsx')
  assert.doesNotMatch(safety, /inert=\{uploading\}/)
  // Enter in another form is no second upload beside the one that runs.
  assert.equal(safety.match(/if \(uploading\) return\s+setUploading\('/g)?.length, 3)
})
