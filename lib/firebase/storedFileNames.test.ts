import assert from 'node:assert/strict'
import test from 'node:test'
import { timesheetExportFileName, timesheetPaymentRunStamp } from '../canonical/timesheetExport'
import { assertUploadAllowed } from '../security/uploadGuard'
import { loadWithFakeFirestore, resetFirestore, signInAs } from '../testing/firestoreFake'

const { companyLogoPath, healthSafetyFilePath, sanitizeFileName, taskAttachmentPath, timesheetExportPath } =
  loadWithFakeFirestore<typeof import('./storageUtils')>('../firebase/storageUtils.ts')
resetFirestore({})
signInAs('Uid1')

test('a long name never costs an exported timesheet its stored copy', async () => {
  const stamp = timesheetPaymentRunStamp('2026-09-16', '2026-09-30')
  const pdf = new Blob([new TextEncoder().encode('%PDF-1.4\n1 0 obj')], { type: 'application/pdf' })
  for (let length = 1; length <= 60; length += 1) {
    const file = timesheetExportFileName('Christopher Montgomery-Hallsworth of the Northern Roofing Company'.slice(0, length), stamp)
    for (const place of ['', '1_', '12_', '123_']) {
      const path = timesheetExportPath('org', `${place}${file}`)
      assert.match(path, /\.pdf$/, `${length} ${place}`)
      await assert.doesNotReject(async () => assertUploadAllowed(path, pdf, 'application/pdf'), path)
    }
  }
  const long = timesheetExportPath('org', `${'Northern Roofing '.repeat(12)}.pdf`)
  assert.match(long, /Northern_.*[^.]\.pdf$/)
  await assert.doesNotReject(async () => assertUploadAllowed(long, pdf, 'application/pdf'), long)
  assert.equal(sanitizeFileName('Sam Lee timesheet.pdf'), 'Sam_Lee_timesheet.pdf')
  assert.equal(sanitizeFileName('x'.repeat(90)).length, 80)
  assert.equal(sanitizeFileName(`${'x'.repeat(90)}.pdf`).length, 80)
})

test('files added in the same millisecond each get a stored name of their own', () => {
  const paths = Array.from({ length: 200 }, () => [
    taskAttachmentPath('org', 'TASK', 'a.pdf'), healthSafetyFilePath('org', 'JOB', 'rams', 'a.pdf'), companyLogoPath('org', 'a.png'),
  ]).flat()
  assert.equal(new Set(paths).size, paths.length)
})
