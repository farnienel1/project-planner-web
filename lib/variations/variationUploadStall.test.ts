import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  VARIATION_UPLOAD_NEVER_STARTED_MESSAGE,
  VARIATION_UPLOAD_NO_ANSWER_MESSAGE,
  VARIATION_UPLOAD_REFUSED_MESSAGE,
  VARIATION_UPLOAD_SLOW_MESSAGE,
  variationUploadErrorText,
  variationUploadLeftMessage,
  variationUploadStallReason,
} from './variationUploadStall'

const fail = (code: string) => () => Promise.reject(Object.assign(new Error(code), { code }))

test('a stall says whether Storage refused, never answered, or stopped mid-file', async () => {
  assert.equal(await variationUploadStallReason({ sentBytes: 0 }, fail('storage/unauthorized')), VARIATION_UPLOAD_REFUSED_MESSAGE)
  assert.equal(await variationUploadStallReason({ sentBytes: 0 }, () => Promise.reject(new Error('no-answer'))), VARIATION_UPLOAD_NO_ANSWER_MESSAGE)
  assert.equal(await variationUploadStallReason({ sentBytes: 0 }, fail('storage/object-not-found')), VARIATION_UPLOAD_NEVER_STARTED_MESSAGE)
  assert.equal(await variationUploadStallReason({ sentBytes: 4096 }, fail('storage/object-not-found')), VARIATION_UPLOAD_SLOW_MESSAGE)
})

test('a refusal that comes back from Storage is shown at once with the real reason, never as a stall', () => {
  assert.equal(variationUploadErrorText(Object.assign(new Error('x'), { code: 'storage/unauthorized' })), VARIATION_UPLOAD_REFUSED_MESSAGE)
  assert.equal(variationUploadErrorText(Object.assign(new Error('x'), { code: 'storage/retry-limit-exceeded' })), VARIATION_UPLOAD_NO_ANSWER_MESSAGE)
  assert.match(variationUploadErrorText(new Error('This type of file cannot be uploaded.')), /cannot be uploaded/)
})

test('photos that fail after another page was opened: which variation, how many, and what to do', () => {
  const left = { voNumber: 'VO-003', jobName: '1024 · High Street', total: 3 }
  assert.equal(variationUploadLeftMessage({ ...left, missing: 2 }), 'VO-003 on 1024 · High Street: 2 of 3 photos or files were not added. Open the variation and add them again.')
  assert.equal(variationUploadLeftMessage({ ...left, missing: 1 }), 'VO-003 on 1024 · High Street: 1 of 3 photos or files was not added. Open the variation and add it again.')
  assert.match(variationUploadLeftMessage({ ...left, missing: 1, advice: 'A variation holds 10 files.' }), /was not added\. A variation holds 10 files\.$/)
})

test('that message is the toast of the frame around the pages, and only once the page is gone', () => {
  const editor = readFileSync(new URL('../../components/variations/VariationEditor.tsx', import.meta.url), 'utf8')
  assert.match(editor, /if \(pageOpen\.current \|\| missing === 0\) return\s+toast\(variationUploadLeftMessage\(/)
  assert.match(editor, /return \(\) => \{\s+pageOpen\.current = false/)
  // Both ways an upload ends badly: nothing arrived, or not everything is on the variation.
  assert.equal(editor.match(/ {4,6}tellIfLeft\(/g)?.length, 2)
  // The frame is outside the page that changes.
  const shell = readFileSync(new URL('../../components/shell/AppShell.tsx', import.meta.url), 'utf8')
  assert.match(shell, /<ToastProvider>\s+<AppShellInner>\{children\}<\/AppShellInner>/)
})
