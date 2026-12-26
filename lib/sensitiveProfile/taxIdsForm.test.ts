/** P719: Edit user never erases VAT and UTR numbers it could not read. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { resolveSensitiveProfile, sensitiveProfileChangeFields } from '@/lib/canonical'
import { sequenceProfileSave } from '../users/profileSaveSequence.ts'
import { readTaxIds, taxIdsToSave, TAX_IDS_LOADING, type TaxIdsRead } from './taxIdsForm.ts'

type Typed = { utrNumber: string | null; vatNumber: string | null }

/** One save as Edit user makes it: the profile batch, then the tax ids (`saveTaxIds`: both numbers, old copies cleared). */
async function save(read: TaxIdsRead, typed: Typed) {
  const stored = { user: { mobile: '1', utrNumber: 'OLD-UTR' } as Record<string, string>, taxIds: { utrNumber: '1234567890', vatNumber: 'GB1' } }
  const next = taxIdsToSave(read, typed)
  await sequenceProfileSave({
    profile: async () => {
      stored.user.mobile = '2'
    },
    tax: next
      ? async () => {
          const write = sensitiveProfileChangeFields({ privateDoc: stored.taxIds, changed: next, updatedByUserId: 'ADMIN' })
          if (write.ok) stored.taxIds = { utrNumber: write.fields.utrNumber, vatNumber: write.fields.vatNumber }
          delete stored.user.utrNumber
        }
      : null,
  }).all
  return stored
}

test('a read that failed: the save writes neither number and leaves the old copies on the user', async () => {
  const read = await readTaxIds(() => Promise.reject(new Error('unavailable')))
  assert.deepEqual(read, { state: 'failed', saved: null })
  for (const typed of [{ utrNumber: null, vatNumber: null }, { utrNumber: null, vatNumber: 'GB2' }, { utrNumber: '', vatNumber: '' }]) {
    assert.deepEqual(await save(read, typed), { user: { mobile: '2', utrNumber: 'OLD-UTR' }, taxIds: { utrNumber: '1234567890', vatNumber: 'GB1' } })
    assert.equal(taxIdsToSave(TAX_IDS_LOADING, typed), null)
  }
})

test('no document is an answer: the fields open, and a typed number is saved', async () => {
  const read = await readTaxIds(async () => resolveSensitiveProfile({ privateDoc: null, legacyUser: null }))
  assert.deepEqual(read, { state: 'ready', saved: { utrNumber: '', vatNumber: '', source: 'none' } })
  assert.equal(taxIdsToSave(read, { utrNumber: null, vatNumber: null }), null)
  assert.deepEqual(taxIdsToSave(read, { utrNumber: null, vatNumber: 'GB2' }), { vatNumber: 'GB2' })
})

test('numbers that were read: one typed keeps the other, a blank removes one', async () => {
  const read = await readTaxIds(async () => resolveSensitiveProfile({ privateDoc: { utrNumber: '1234567890', vatNumber: 'GB1' }, legacyUser: null }))
  assert.deepEqual((await save(read, { utrNumber: null, vatNumber: 'GB2' })).taxIds, { utrNumber: '1234567890', vatNumber: 'GB2' })
  assert.deepEqual((await save(read, { utrNumber: '', vatNumber: null })).taxIds, { utrNumber: '', vatNumber: 'GB1' })
})

test('Edit user reads and saves the numbers only this way, and shows the words in place of the fields', () => {
  const source = readFileSync(new URL('../../components/users/EditUserProfile.tsx', import.meta.url), 'utf8')
  assert.match(source, /readTaxIds\(\(\) => loadTaxIds\(taxSubjectId, legacy\)\)/)
  assert.match(source, /const taxNext = canViewTaxIds && currentUser\?\.id \? taxIdsToSave\(taxIdsRead, taxDraft\) : null/)
  assert.match(source, /canViewTaxIds && taxIdsRead\.state === 'failed' \? \(\s*<div className="up-block">\s*<p className="up-f-hint">\{TAX_IDS_NOT_LOADED_MESSAGE\}<\/p>/)
  assert.equal(source.match(/loadTaxIds\(/g)?.length, 1)
  assert.equal(source.match(/saveTaxIds\(/g)?.length, 1)
})
