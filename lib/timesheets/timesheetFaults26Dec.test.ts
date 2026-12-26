/** The owner's list of smaller faults (26 Dec), the website's part. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exportLeftOutAs } from './exportReadySheet.ts'
import { EXPORT_EMAIL_ATTACH_LIMITS, EXPORT_EMAIL_MAX_BODY_BYTES } from './exportEmailSend.ts'
import { managerExportEmailHTML } from './timesheetExport.ts'
import { draftWithReviewerRecords, reviewerRecordsInUpdate } from './timesheetDraft.ts'
import { hoursBoxText } from '../../components/variations/NewVariationSheet.tsx'
import { MyScheduleTotalHoursCard } from '../../components/schedule/MyScheduleLooks.tsx'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { timesheetReviewerSessionRecords, timesheetSavePlan } from '@/lib/canonical'
import { DEFAULT_PAYROLL_POLICY } from '@/lib/settings/organizationSettings'
import { at, BOSS, page, samSigns, sheet, spent } from '../canonical/timesheetEntryRows.samples.ts'

test('point 10: every sheet that is not marked exported is named', () => {
  for (const result of ['already-exported', 'superseded'] as const) assert.equal(exportLeftOutAs({ result }), 'exported')
  assert.deepEqual(exportLeftOutAs({ result: 'missing' }), { reason: 'missing' })
  assert.deepEqual(exportLeftOutAs({ result: 'late-extras-waiting' }), { reason: 'lateExtras' })
  assert.deepEqual(exportLeftOutAs({ result: 'left-out', leftOut: { why: 'notSigned' } }), { reason: 'notSigned' })
  assert.equal(exportLeftOutAs({ result: 'left-out', leftOut: { why: 'exported' } }), 'exported')
  assert.equal(exportLeftOutAs({ result: 'left-out', leftOut: { why: 'inputsLoading' } }), 'inputsLoading')
  assert.deepEqual(exportLeftOutAs({ result: 'left-out', leftOut: { why: 'changed', reason: 'payChanged' } }), { reason: 'payChanged' })
})

test('point 12: what the website attaches always fits its own request, and a links-only email says so', () => {
  // About 6 MB is the most the hosting takes; the route's own limit is above it.
  assert.ok((EXPORT_EMAIL_ATTACH_LIMITS.totalBytes * 4) / 3 + 200_000 < 6_000_000)
  assert.ok(EXPORT_EMAIL_MAX_BODY_BYTES >= 6_000_000)
  const html = (attached?: boolean) =>
    managerExportEmailHTML({ recipientName: 'Ada', weekTitle: 'W', paymentRunStamp: 'S', organizationName: 'O', attachmentNames: ['a.pdf'], downloadLinks: [{ fileName: 'a.pdf', url: 'https://x/a' }], timesheetCount: 90, attached })
  assert.match(html(), /attached, with backup download links below/)
  assert.match(html(false), /90 signed-off timesheet PDFs .* are at the download links below\./)
  assert.doesNotMatch(html(false), /attached/)
})

test('point 17: a decision saved in Make changes gives the page the record Cancel changes needs', () => {
  type Row = Record<string, unknown>
  const signedOff = { ...samSigns, expenseEntries: [spent('E1', 12.5)], managerSignedAt: at(12), managerSignedByName: 'Al', managerSignedByUserId: 'BOSS', managerSignatureImageBase64: 'YWw=' }
  const loaded = page(signedOff) as Row
  const declined = { ...loaded, expenseEntries: [{ ...(loaded.expenseEntries as Row[])[0], managerDecision: 'declined', managerRevisedAmount: null }] }
  const plan = (makingChanges: boolean) => timesheetSavePlan(JSON.parse(JSON.stringify({ ...BOSS, stored: sheet(signedOff), loaded, next: declined, makingChanges })) as never)
  const recorded = reviewerRecordsInUpdate(plan(true).update)
  const draft = draftWithReviewerRecords(loaded as never, recorded ?? {})
  assert.equal(timesheetReviewerSessionRecords(loaded).length, 0)
  assert.equal(timesheetReviewerSessionRecords(draft as never).length, 1)
  assert.equal(reviewerRecordsInUpdate(plan(false).update), null)
})

test('point 19: the total under My Schedule shows hours only when a day has two rates', () => {
  const booking = (workStartTime: string, workEndTime: string, otMultiplierOverride: number) => ({ workStartTime, workEndTime, otMultiplierOverride, isBreakRemoved: true })
  const card = (...bookings: Array<ReturnType<typeof booking>>) =>
    renderToStaticMarkup(createElement(MyScheduleTotalHoursCard, { bookings, policy: DEFAULT_PAYROLL_POLICY, date: new Date('2026-12-21T12:00:00Z') }))
  assert.match(card(booking('18:00', '20:00', 1.5), booking('20:00', '22:00', 2)), /incl\. 4h OT</)
  assert.match(card(booking('18:00', '20:00', 1.5), booking('20:00', '22:00', 1.5)), /incl\. 4h OT × 1\.5 = 6h</)
})

test('point 30: the ⚙ box is given the amount the person entered, not the changed one', () => {
  const source = readFileSync(new URL('../../components/timesheets/TimesheetPeriodPage.tsx', import.meta.url), 'utf8')
  const calls = [...source.matchAll(/onEditExtra\(\s*(?:entry\.kind|'\w+'),\s*entry\.id,\s*entry\.title,\s*([\w.]+),/g)].map((match) => match[1])
  assert.deepEqual(calls, ['entry.amount', 'entry.amount', 'entry.amount'])
  assert.match(source, /setEditingExtra\(\{ type, id, title, original, late: late === true \}\)/)
})

test('point 26: 7.25 can be typed in "Hours each"', () => {
  const type = (keys: string) => {
    let [shown, hours] = ['', 0]
    for (const key of keys) {
      const typed = shown + key
      hours = Number(typed.replace(',', '.')) || 0
      shown = hoursBoxText(typed, hours)
    }
    return [shown, hours, hoursBoxText(null, hours)]
  }
  assert.deepEqual(type('7.25'), ['7.25', 7.25, '7.25'])
  assert.deepEqual(type('7,5'), ['7,5', 7.5, '7.5'])
  assert.deepEqual([hoursBoxText('7.', 7.5), hoursBoxText('abc', 0), hoursBoxText(null, 0)], ['7.5', '', ''])
})
