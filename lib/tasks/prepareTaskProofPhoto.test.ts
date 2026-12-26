/** A task's proof photo is stamped with the company's time, as a claim photo (the browser's canvas is a stand-in here). */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { claimEvidencePhotoStampText } from '@/lib/canonical'
import { prepareClaimEvidencePhoto } from '@/lib/claims/prepareClaimEvidencePhoto'
import { prepareTaskProofPhoto } from './prepareTaskProofPhoto'

async function printed(timeZone: string, claim = false): Promise<{ text: string; name: string; error: string | null }> {
  const lines: string[] = []
  const canvas = () => ({
    width: 0,
    height: 0,
    getContext: () => ({ fillRect() {}, drawImage() {}, fillText: (line: string) => lines.push(line) }),
    toBlob: (done: (blob: Blob) => void, type: string) => done(new Blob(['x'], { type })),
  })
  const scope = globalThis as unknown as Record<string, unknown>
  const before = { document: scope.document, createImageBitmap: scope.createImageBitmap }
  scope.document = { createElement: canvas }
  scope.createImageBitmap = async () => ({ width: 1280, height: 960, close() {} })
  try {
    const photo = new File([new Uint8Array(16)], 'IMG_1.jpg', { type: 'image/jpeg' })
    const at = new Date(Date.UTC(2026, 11, 21, 14, 5))
    const { file, error } = claim ? { file: await prepareClaimEvidencePhoto(photo, timeZone, at), error: null } : await prepareTaskProofPhoto(photo, timeZone, at)
    return { text: lines.join(' '), name: file.name, error }
  } finally {
    Object.assign(scope, before)
  }
}

test("a proof photo says when it was added, on the company's clock, never the device's", async () => {
  assert.deepEqual(await printed('Europe/London'), { text: 'Added 21 Dec 2026, 14:05', name: 'photo.jpg', error: null })
  assert.equal((await printed('Australia/Sydney')).text, 'Added 22 Dec 2026, 01:05')
})

test('a claim photo, and a phone that does not ask for the word, read as before', async () => {
  assert.equal((await printed('Europe/London', true)).text, '21 Dec 2026, 14:05')
  const at = Date.UTC(2026, 11, 21, 14, 5)
  for (const options of [undefined, null, {}, { added: false }]) assert.equal(claimEvidencePhotoStampText(at, 'Europe/London', options), '21 Dec 2026, 14:05')
})

test('the proof of work of Complete task is stamped, the files of New and Edit task are not', () => {
  assert.match(readFileSync('components/tasks/upgrade/TaskComplete.tsx', 'utf8'), /useTaskUploads\(\{ proof: true \}\)/)
  assert.match(readFileSync('components/tasks/upgrade/TaskForm.tsx', 'utf8'), /useTaskUploads\(\)/)
})
