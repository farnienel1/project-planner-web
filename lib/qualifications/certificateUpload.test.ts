import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  QUALIFICATION_CERT_HINT,
  QUALIFICATION_CERT_MAX_BYTES,
  dateFromLocalInputValue,
  formatCertificateSaveError,
  localDateInputValue,
  canonicalCertificateUrls,
  certificateUrlForQualification,
  mergeCertificateUrls,
  persistQualificationsThenCertificates,
  qualificationCertificateFileError,
  uploadPendingCertificates,
} from './certificateUpload.ts'
import { setActiveOrganizationTimeZone } from '../orgTime/activeOrganizationZone.ts'

function file(partial: { name: string; type?: string; size?: number }) {
  return { name: partial.name, type: partial.type || '', size: partial.size ?? 1024 }
}

test('accepts PDF and JPEG even when the picker leaves type empty or uses aliases', () => {
  assert.equal(qualificationCertificateFileError(file({ name: 'cscs.pdf', type: 'application/pdf' })), null)
  assert.equal(qualificationCertificateFileError(file({ name: 'card.PDF' })), null)
  assert.equal(qualificationCertificateFileError(file({ name: 'photo.jpg', type: 'image/jpeg' })), null)
  assert.equal(qualificationCertificateFileError(file({ name: 'photo.JPG', type: 'image/jpg' })), null)
  assert.equal(qualificationCertificateFileError(file({ name: 'scan.jpeg' })), null)
  assert.equal(qualificationCertificateFileError(file({ name: 'scan.jpeg', type: 'image/pjpeg' })), null)
})

test('1.50.0: photos and PDFs up to 10 MB; Office files and oversized files refused', () => {
  assert.equal(QUALIFICATION_CERT_HINT, 'Photo (JPEG, PNG, HEIC or WebP) or PDF · up to 10 MB')
  assert.equal(qualificationCertificateFileError(file({ name: 'shot.png', type: 'image/png' })), null)
  assert.equal(qualificationCertificateFileError(file({ name: 'shot.heic', type: 'image/heic' })), null)
  assert.match(qualificationCertificateFileError(file({ name: 'card.docx' })) ?? '', /cannot be uploaded/)
  assert.match(
    qualificationCertificateFileError(file({ name: 'big.pdf', type: 'application/pdf', size: QUALIFICATION_CERT_MAX_BYTES + 1 })) ?? '',
    /too large/
  )
})

test('a photo over 10 MB is taken, as in the other photo pickers: the upload makes it smaller and checks that', () => {
  const photo = { name: 'card.jpg', type: 'image/jpeg', size: QUALIFICATION_CERT_MAX_BYTES * 2 }
  assert.equal(qualificationCertificateFileError(file(photo)), null)
  assert.match(qualificationCertificateFileError(file({ ...photo, size: QUALIFICATION_CERT_MAX_BYTES * 4 + 1 })) ?? '', /over 40 MB/)
  const editor = readFileSync(new URL('../../components/qualifications/OperativeQualificationsEditor.tsx', import.meta.url), 'utf8')
  assert.match(editor, /prepareClientUpload\(file, 'certificate'\)\s*if \(prepared\.error\) throw[\s\S]{0,200}uploadFile\(path, prepared\.file/)
})

test('uploadPendingCertificates merges new URLs and does not call upload when nothing is pending', async () => {
  const calls: string[] = []
  const merged = await uploadPendingCertificates({
    pending: {},
    existingUrls: { q1: 'https://example.com/old.pdf' },
    uploadOne: async (id) => {
      calls.push(id)
      return 'https://example.com/new.pdf'
    },
  })
  assert.deepEqual(merged, { q1: 'https://example.com/old.pdf' })
  assert.deepEqual(calls, [])
})

test('uploadPendingCertificates uploads each picked file then merges onto existing URLs', async () => {
  const merged = await uploadPendingCertificates({
    pending: { q2: file({ name: 'first-aid.jpg' }) },
    existingUrls: { q1: 'https://example.com/old.pdf' },
    uploadOne: async (id, picked) => `https://cdn.example/${id}/${picked.name}`,
  })
  assert.deepEqual(merged, {
    q1: 'https://example.com/old.pdf',
    q2: 'https://cdn.example/q2/first-aid.jpg',
  })
})

test('persistQualificationsThenCertificates writes the assignment before a certificate upload', async () => {
  const order: string[] = []
  const result = await persistQualificationsThenCertificates({
    pending: { q2: file({ name: 'first-aid.jpg' }) },
    existingUrls: { q1: 'https://example.com/old.pdf' },
    saveAssignment: async () => {
      order.push('assignment')
    },
    uploadOne: async (id, picked) => {
      order.push(`upload:${id}`)
      return `https://cdn.example/${id}/${picked.name}`
    },
    saveCertificateUrls: async () => {
      order.push('urls')
    },
  })
  assert.deepEqual(order, ['assignment', 'upload:q2', 'urls'])
  assert.deepEqual(result.certificateUrls, {
    q1: 'https://example.com/old.pdf',
    q2: 'https://cdn.example/q2/first-aid.jpg',
  })
})

test('persistQualificationsThenCertificates keeps the assignment when upload throws', async () => {
  const order: string[] = []
  await assert.rejects(
    () =>
      persistQualificationsThenCertificates({
        pending: { q2: file({ name: 'first-aid.jpg' }) },
        existingUrls: { q1: 'https://example.com/old.pdf' },
        saveAssignment: async () => {
          order.push('assignment')
        },
        uploadOne: async () => {
          order.push('upload')
          throw new Error('storage/unauthorized')
        },
        saveCertificateUrls: async () => {
          order.push('urls')
        },
      }),
    /storage\/unauthorized/
  )
  assert.deepEqual(order, ['assignment', 'upload'])
})

test('persistQualificationsThenCertificates does not upload when nothing is pending', async () => {
  const order: string[] = []
  const result = await persistQualificationsThenCertificates({
    pending: {},
    existingUrls: { q1: 'https://example.com/old.pdf' },
    saveAssignment: async () => {
      order.push('assignment')
    },
    uploadOne: async () => {
      order.push('upload')
      return 'https://example.com/should-not-save'
    },
    saveCertificateUrls: async () => {
      order.push('urls')
    },
  })
  assert.deepEqual(order, ['assignment'])
  assert.deepEqual(result.certificateUrls, { q1: 'https://example.com/old.pdf' })
})

test('uploadPendingCertificates does not mark a URL when the file is invalid', async () => {
  await assert.rejects(
    () =>
      uploadPendingCertificates({
        pending: { q1: file({ name: 'notes.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }) },
        uploadOne: async () => 'https://example.com/should-not-save',
      }),
    /cannot be uploaded/
  )
})

test('mergeCertificateUrls keeps prior certificates', () => {
  assert.deepEqual(mergeCertificateUrls({ q1: 'a' }, { q2: 'b' }), { q1: 'a', q2: 'b' })
})

test('certificate lookup matches the qualification id ignoring case', () => {
  const urls = { 'ABC-1': 'https://files.example/old.pdf' }
  assert.equal(certificateUrlForQualification(urls, 'abc-1'), 'https://files.example/old.pdf')
  assert.equal(certificateUrlForQualification(urls, 'missing'), undefined)
})

test('canonical certificate urls keep the qualification id iOS stores', () => {
  const urls = canonicalCertificateUrls([{ id: 'ABC-1' }], { 'abc-1': 'https://files.example/new.pdf', OTHER: 'https://files.example/keep.pdf' })
  assert.equal(urls['ABC-1'], 'https://files.example/new.pdf')
  assert.equal(urls.OTHER, 'https://files.example/keep.pdf')
  assert.equal(urls['abc-1'], undefined)
})

test('an expiry is the picked day’s midnight in the company’s zone, and shown as that day, whatever the browser’s zone', () => {
  assert.equal(dateFromLocalInputValue('2027-03-10', 'Europe/London')?.toISOString(), '2027-03-10T00:00:00.000Z')
  assert.equal(dateFromLocalInputValue('2027-07-10', 'Europe/London')?.toISOString(), '2027-07-09T23:00:00.000Z')
  assert.equal(dateFromLocalInputValue('2027-03-10', 'America/New_York')?.toISOString(), '2027-03-10T05:00:00.000Z')
  for (const zone of ['Europe/London', 'America/New_York', 'Pacific/Auckland']) {
    for (const day of ['2026-09-21', '2027-03-28', '2027-12-31']) assert.equal(localDateInputValue(dateFromLocalInputValue(day, zone), zone), day, `${zone} ${day}`)
  }
  // None given: the open company's zone, never the browser's.
  setActiveOrganizationTimeZone('America/New_York')
  assert.equal(dateFromLocalInputValue('2027-03-10')?.toISOString(), '2027-03-10T05:00:00.000Z')
  assert.equal(localDateInputValue(new Date('2027-03-10T05:00:00.000Z')), '2027-03-10')
  setActiveOrganizationTimeZone(null)
  assert.equal(dateFromLocalInputValue(''), undefined)
  assert.equal(dateFromLocalInputValue('nope'), undefined)
  assert.equal(localDateInputValue(null), '')
  // The person's profile page shows it in the same zone.
  const profile = readFileSync(new URL('../../components/users/UserProfileSummary.tsx', import.meta.url), 'utf8')
  assert.match(profile, /Expires \$\{englishDayKeyText\(dayKeyInZone\(qual\.expiry, timeZone\), 'dayShortMonthYear'\)\}/)
})

test('formatCertificateSaveError explains Storage permission failures', () => {
  const err = Object.assign(new Error('Unauthorized'), { code: 'storage/unauthorized' })
  assert.match(formatCertificateSaveError(err), /Storage permissions/)
  assert.equal(formatCertificateSaveError(new Error('You must be signed in to upload files.')), 'You must be signed in to upload files.')
  assert.equal(
    formatCertificateSaveError(Object.assign(new Error('Connection failed.'), { code: 'unavailable' })),
    'Could not save qualifications. Check your connection and try again.'
  )
})
