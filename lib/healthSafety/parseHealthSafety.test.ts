import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeHealthSafetyPayload, parseHealthSafetyPayload } from './parseHealthSafety.ts'
import { serializeSignature } from './serializeHealthSafety.ts'

test('merge keeps iOS signatures when the nested web doc is empty', () => {
  const ios = parseHealthSafetyPayload(
    {
      talks: [{ id: 't1', title: 'Working at height', purpose: 'Stay clipped on', keyPoints: ['Harness'] }],
      issues: [
        {
          id: 'i1',
          talkId: 't1',
          projectId: 'p1',
          issuedAt: new Date('2026-09-01'),
          weekCommencing: new Date('2026-09-01'),
          issuedByUserId: 'u1',
          recipientUserIds: ['u2'],
          status: 'awaiting',
        },
      ],
      signatures: [{ id: 's1', issueId: 'i1', userId: 'u2', status: 'pending' }],
    },
    'p1'
  )
  const web = parseHealthSafetyPayload({ talks: [], issues: [], signatures: [] }, 'p1')
  const merged = mergeHealthSafetyPayload(web, ios)
  assert.equal(merged.talks[0].title, 'Working at height')
  assert.equal(merged.issues.length, 1)
  assert.equal(merged.signatures[0].userId, 'u2')
})

test('merge prefers a signed overlay over a pending copy of the same signature', () => {
  const pending = parseHealthSafetyPayload(
    { signatures: [{ id: 's1', issueId: 'i1', userId: 'u2', status: 'pending' }] },
    'p1'
  )
  const signed = parseHealthSafetyPayload(
    {
      signatures: [
        {
          id: 's1-ios',
          issueId: 'i1',
          userId: 'u2',
          status: 'Signed',
          signatureImageBase64: 'abc',
          signedAt: new Date('2026-09-02'),
        },
      ],
    },
    'p1'
  )
  const merged = mergeHealthSafetyPayload(pending, signed)
  assert.equal(merged.signatures.length, 1)
  assert.equal(merged.signatures[0].status, 'signed')
  assert.equal(merged.signatures[0].signatureImageBase64, 'abc')
})

test('a signature whose picture is in a document of its own keeps that through a read, a merge and a save (rulebook 1.198.0)', () => {
  const id = 'healthSafety_projects_JOB1_signature_i1__u1_2000'
  const row = { id: 'S1', issueId: 'i1', userId: 'u1', status: 'signed', readConfirmed: true }
  const older = parseHealthSafetyPayload({ signatures: [{ ...row, signatureImageBase64: 'OLD', signedAt: 1000 }] }, 'JOB1')
  const newer = parseHealthSafetyPayload({ signatures: [{ ...row, signatureImageId: id, signedAt: 2000 }] }, 'JOB1')
  assert.equal(newer.signatures[0].signatureImageId, id)
  const saved = serializeSignature(newer.signatures[0])
  assert.deepEqual([saved.signatureImageId, 'signatureImageBase64' in saved], [id, false])
  const merged = mergeHealthSafetyPayload(older, newer).signatures[0]
  assert.deepEqual([merged.signatureImageId, merged.signatureImageBase64], [id, undefined])
  // A row without one is read and saved as before.
  assert.equal('signatureImageId' in older.signatures[0], false)
  assert.equal('signatureImageId' in serializeSignature(older.signatures[0]), false)
})
