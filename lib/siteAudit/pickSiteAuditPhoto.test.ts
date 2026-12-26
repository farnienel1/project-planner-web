/** 174: several photos picked at once, one of them refused. */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pickSiteAuditPhotos } from './pickSiteAuditPhoto.ts'

test('174: the good photos are kept, and the first refusal is said', async () => {
  const file = (name: string) => new File(['x'], name, { type: name.endsWith('pdf') ? 'application/pdf' : 'image/jpeg' })
  const made = (from: File) => ({ file: from, takenAt: new Date(0), previewUrl: from.name })
  const files = [file('one.jpg'), file('plan.pdf'), file('two.jpg'), file('big.jpg')]
  const picked = await pickSiteAuditPhotos(files, 'Europe/London', async (from) => {
    if (from.name === 'plan.pdf' || from.name === 'big.jpg') throw new Error(`${from.name} was refused.`)
    return made(from)
  })
  assert.deepEqual([picked.photos.map((photo) => photo.previewUrl), picked.error], [['one.jpg', 'two.jpg'], 'plan.pdf was refused.'])
  // The real check refuses what is no picture, before anything is read.
  assert.deepEqual(await pickSiteAuditPhotos([file('plan.pdf')], 'Europe/London'), { photos: [], error: 'Choose a photo. PDF and other documents cannot be added as an audit image.' })
})
