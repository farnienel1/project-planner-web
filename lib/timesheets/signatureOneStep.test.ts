/** A signature on the website is one locked step: the sheet it was checked against is the sheet it is written on. */
import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { FakeTimestamp, loadWithFakeFirestore, resetFirestore, signInAs, store, trouble, writes } from '../testing/firestoreFake.ts'

const { loadTimesheetDraftAt, saveTimesheetDraft } = loadWithFakeFirestore<typeof import('./timesheetStorage.ts')>('../timesheets/timesheetStorage.ts')

const ZONE = 'Europe/London'
const START = new Date('2026-11-02T00:00:00Z')
const END = new Date('2026-11-08T00:00:00Z')
const ID = `timesheet_u-1_${START.getTime() / 1000}`
const PATH = `organizations/org-1/settings/${ID}`
const at = (iso: string) => new FakeTimestamp(Date.parse(iso))
const sheet = (more: Record<string, unknown> = {}) => ({
  userId: 'u-1', weekStart: at('2026-11-02T00:00:00Z'), weekEnd: at('2026-11-08T00:00:00Z'), weekStartKey: '2026-11-02', weekEndKey: '2026-11-08',
  expenseEntries: [], priceWorkEntries: [], managerNote: '', ...more,
})
const signed = { operativeSignedAt: at('2026-11-08T18:00:00Z'), operativeSignedByName: 'Test One', operativeSignatureImageBase64: 'img' }

beforeEach(() => resetFirestore())

/** What the page does: reads the sheet, puts the signature on it and saves. */
async function sign(who: 'person' | 'lineManager', meanwhile?: () => void) {
  signInAs(who === 'person' ? 'u-1' : 'u-boss')
  const base = await loadTimesheetDraftAt('org-1', ID, ZONE, ['u-1'])
  assert.ok(base)
  if (meanwhile) trouble.meanwhile.push(meanwhile)
  const signedAt = new Date('2026-11-09T09:00:00Z')
  await saveTimesheetDraft({
    organizationId: 'org-1', userId: 'u-1', weekStart: START, weekEnd: END, timeZone: ZONE, documentId: ID, base,
    draft: who === 'person'
      ? { ...base, operativeSignedAt: signedAt, operativeSignedByName: 'Test One', operativeSignatureImageBase64: 'img' }
      : { ...base, managerSignedAt: signedAt, managerSignedByName: 'Test Boss', managerSignedByUserId: 'u-boss', managerSignatureImageBase64: 'img' },
    access: { reviewer: who === 'lineManager', subjectHasLineManager: true },
  })
}

test('a signature nobody interferes with is saved as before', async () => {
  store.set(PATH, sheet())
  await sign('person')
  assert.equal(writes.length, 1)
  assert.equal(writes[0].op, 'update')
  assert.equal(store.get(PATH)?.operativeSignedByName, 'Test One')
})

test('a person never signs an amount the line manager changed while the signature was being saved', async () => {
  const expense = {
    id: 'e1', title: 'Fuel', details: '', jobNumber: 'J-1', date: at('2026-11-03T00:00:00Z'), amount: 45,
    evidence: [{ path: 'organizations/org-1/payeClaims/u-1/u-1_1.pdf', name: 'r.pdf', kind: 'file' }],
  }
  store.set(PATH, sheet({ expenseEntries: [expense] }))
  const declined = sheet({
    expenseEntries: [expense],
    extraEntryReviews: { e1: { decision: 'declined', revisedAmount: null, reviewedAmount: 45, reviewedByUserId: 'u-boss', reviewedAtMs: 1 } },
  })
  await assert.rejects(sign('person', () => store.set(PATH, declined)))
  assert.equal(writes.length, 0)
  assert.equal(store.get(PATH)?.operativeSignedAt, undefined)
})

test('nor is a sign-off put beside a signature that was taken off in the same moment', async () => {
  store.set(PATH, sheet(signed))
  await sign('lineManager')
  assert.equal(store.get(PATH)?.managerSignedByName, 'Test Boss')

  resetFirestore({ [PATH]: sheet(signed) })
  await assert.rejects(sign('lineManager', () => store.set(PATH, sheet())))
  assert.equal(writes.length, 0)
  assert.equal(store.get(PATH)?.managerSignedAt, undefined)
})
