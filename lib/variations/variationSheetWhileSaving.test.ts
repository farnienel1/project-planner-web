/**
 * Cancel or Escape while a variation was being saved closed the sheet, the save went on, and when it was answered it
 * closed whatever sheet was open by then, with the words in it. The sheet stays until its save is answered.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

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
