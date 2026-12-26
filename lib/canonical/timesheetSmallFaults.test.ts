/** The owner's list of smaller faults (26 Dec): timesheets, pay lines and exports. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as R from './index.ts'

type Row = Record<string, unknown>

test('point 6: one penny is a change, whatever was decided before; the same pennies are not', () => {
  for (const priorDecision of ['approved', 'pending', 'edited', 'declined'] as const) {
    const edit = (originalAmount: number, revisedAmount: number) => R.timesheetEntryAmountEdit({ priorDecision, originalAmount, revisedAmount })
    assert.deepEqual(edit(40, 40.01), { managerDecision: 'edited', managerRevisedAmount: 40.01 })
    assert.deepEqual(edit(40, 39.99), { managerDecision: 'edited', managerRevisedAmount: 39.99 })
    assert.deepEqual(edit(40, 40.004), { managerDecision: 'approved', managerRevisedAmount: null })
    assert.equal(R.timesheetLineAmountShown({ amount: 40, paidAmount: 40.01, decision: 'edited', decisionsApply: true }).was, 40)
  }
})

test('point 6: the ⚙ box as typed: 0 to the limit, else the words to show', () => {
  assert.deepEqual(R.timesheetReviewAmountTyped('£0'), { amount: 0, error: null })
  assert.deepEqual(R.timesheetReviewAmountTyped('12.50'), { amount: 12.5, error: null })
  for (const empty of ['', '  ', null, undefined]) assert.deepEqual(R.timesheetReviewAmountTyped(empty), { amount: null, error: 'Enter an amount of 0 or more.' })
  assert.deepEqual(R.timesheetReviewAmountTyped('10000001'), { amount: null, error: 'Enter an amount of 10,000,000 or less.' })
  assert.deepEqual(R.timesheetReviewAmountTyped(10_000_000), { amount: 10_000_000, error: null })
  for (const unclear of ['1e20', '-1', '1,25']) assert.deepEqual(R.timesheetReviewAmountTyped(unclear), { amount: null, error: R.TYPED_MONEY_UNCLEAR_MESSAGE })
})

test("an entry's own amount as typed: above 0", () => {
  assert.equal(R.timesheetEntryAmount('£12.50'), 12.5)
  assert.equal(R.timesheetEntryAmount('  40  '), 40)
  for (const bad of ['£0', '', 'abc', '1e20']) assert.equal(R.timesheetEntryAmount(bad), null)
})

test('point 13 (P651): the export email is asked for once more, when it can help', () => {
  const again = (status: number | null, more: Partial<Parameters<typeof R.timesheetExportEmailRetry>[0]> = {}) => R.timesheetExportEmailRetry({ status, sends: 1, nowMs: 0, ...more })
  assert.deepEqual(again(429, { retryAfter: '7' }), { askAgain: true, waitMs: 7000 })
  assert.deepEqual(again(429), { askAgain: true, waitMs: 5000 })
  assert.deepEqual(again(429, { retryAfter: 'Thu, 01 Jan 1970 00:00:10 GMT' }), { askAgain: true, waitMs: 10_000 })
  assert.deepEqual(again(429, { retryAfter: '121' }), { askAgain: false, waitMs: 0 })
  for (const status of [500, 503, null]) assert.deepEqual(again(status), { askAgain: true, waitMs: 0 })
  for (const status of [200, 400, 403, 409]) assert.equal(again(status).askAgain, false)
  for (const status of [429, 500, null]) assert.equal(again(status, { sends: 2 }).askAgain, false)
})

test('point 12: over the limits a run sends its links; a lower limit of the app counts too', () => {
  const run = { periodText: '1 – 15 December 2026', paymentRunStamp: '01.12.26 15.12.26' }
  const files = (count: number, byteLength: number) => Array.from({ length: count }, (_row, index) => ({ fileName: `${index}.pdf`, downloadUrl: `https://x/${index}`, byteLength }))
  const delivery = (list: ReturnType<typeof files>, limits?: Parameters<typeof R.timesheetExportEmailData>[0]['limits']) => R.timesheetExportEmailData({ run, files: list, limits })?.delivery
  assert.equal(delivery(files(2, 3_000_000)), 'attach')
  assert.equal(delivery(files(81, 1)), 'linksOnly')
  assert.equal(delivery(files(2, 3_000_000), { totalBytes: 5_000_000 }), 'linksOnly')
  assert.equal(delivery(files(2, 3_000_000), { fileBytes: 2_000_000 }), 'linksOnly')
  assert.equal(delivery(files(2, 6_000_000), { totalBytes: 50_000_000 }), 'linksOnly', 'never raises the limit')
})

test('points 10 and 11: the message names who was left out, and whose tax numbers could not be read', () => {
  assert.deepEqual(R.timesheetExportSkipLines([{ name: 'Ada', reason: 'notSigned' }, { name: 'Bo', reason: 'missing' }]), [
    'Not exported: no longer signed (Ada).',
    'Not exported: the timesheet is no longer there (Bo).',
  ])
  const message = (taxNumbersUnread?: string[], stamped = ['Ada', 'Bo']) =>
    R.timesheetExportSummaryMessage({ stamped, notSent: [], emailProblem: null, recipientEmail: 'me@example.com', sentCount: 2, backupSkipped: [], skipped: [], stampError: null, taxNumbersUnread })
  assert.equal(message(['Ada', 'Bo']), '2 exported. Sent: 2 emailed to me@example.com for filing. Tax numbers could not be read, so the PDF is without them: Ada, Bo.')
  assert.equal(message([]), message())
  assert.equal(R.timesheetExportTaxNumbersUnreadText([]), '')
})

// MARK: - Point 18: an old entry without a date

const SHEET = 'timesheet_U-1_1789513200'
const NOON = Date.UTC(2026, 11, 26, 12)
const READ = { documentId: SHEET, timeZone: 'Europe/London', ownerUserIds: ['U-1'], nowMs: NOON }
const receipt = { path: 'organizations/ORG/payeClaims/U-1/U-1_1.pdf', name: 'r.pdf', kind: 'file' }
const undated: Row = { id: 'EXP-1', title: 'Parking', details: '', jobNumber: '', amount: 40, receiptName: '', evidence: [receipt], managerDecision: 'approved', managerRevisedAmount: null }
const oldSheet = (more: Row = {}): Row => ({ userId: 'U-1', managerNote: '', priceWorkEntries: [], expenseEntries: [undated], extraEntryReviews: {}, ...more })
const plan = (stored: Row, next: Row, more: Row = {}) =>
  R.timesheetSavePlan({
    stored, loaded: R.timesheetLoadedSheet(stored, READ) as unknown as Row, next, writerUserId: 'U-1', writerIsReviewer: false, organizationId: 'ORG', userId: 'U-1',
    documentId: SHEET, timeZone: 'Europe/London', period: { startDayKey: '2026-12-16', endDayKey: '2026-12-31' }, nowMs: NOON, ...more,
  } as never)
/** The plan on the stored document, as an update writes it. */
const after = (stored: Row, update: Row): Row => {
  const out = structuredClone(stored)
  for (const [key, value] of Object.entries(update)) {
    const [field, id] = key.startsWith('extraEntryReviews.') ? ['extraEntryReviews', key.slice(18)] : [key, null]
    if (id == null) out[field] = value
    else out[field] = { ...(out[field] as Row), [id]: value }
  }
  return out
}
const pays = (sheet: Row, id: string) => {
  const entry = (sheet.expenseEntries as Row[]).find((row) => row.id === id)!
  const decided = R.timesheetEntryDecision(sheet, entry, 'expense')
  return [decided.decision, R.timesheetEntryEffectiveAmount(decided.decision, decided.revisedAmount, entry.amount as number)]
}

test('point 18: a raised amount on an entry without a date stays approved after any save', () => {
  const stored = oldSheet()
  const loaded = R.timesheetLoadedSheet(stored, READ) as unknown as Row
  const raised = R.timesheetReviewAmountEdit({ sheet: loaded, list: 'expenseEntries', entryId: 'EXP-1', newAmount: 55, writerUserId: 'LM', writerIsReviewer: true, reviewedAtMs: 1 })
  // The line manager's page gives the sheet it loaded, or none.
  for (const base of [loaded, null]) {
    const written = after(stored, plan(stored, raised.sheet, { writerUserId: 'LM', writerIsReviewer: true, loaded: base }).update)
    assert.equal((written.expenseEntries as Row[])[0].date ?? null, null)
    assert.deepEqual(pays(written, 'EXP-1'), ['edited', 55])
  }
  // Then the person adds another expense.
  const reviewed = after(stored, plan(stored, raised.sheet, { writerUserId: 'LM', writerIsReviewer: true }).update)
  const page = R.timesheetLoadedSheet(reviewed, READ) as unknown as Row
  const added = { ...undated, id: 'EXP-2', title: 'Fuel', date: NOON }
  const saved = after(reviewed, plan(reviewed, { ...page, expenseEntries: [...(page.expenseEntries as Row[]), added] }).update)
  assert.deepEqual(pays(saved, 'EXP-1'), ['edited', 55])
  assert.equal((saved.expenseEntries as Row[])[1].date, NOON)
})

test('point 18: a date the person chooses is written, and a dated entry keeps its own', () => {
  const stored = oldSheet({ expenseEntries: [undated, { ...undated, id: 'EXP-2', date: { seconds: 1797840000, nanoseconds: 0 } }] })
  const page = R.timesheetLoadedSheet(stored, READ) as unknown as Row
  const chosen = Date.UTC(2026, 11, 20)
  const rows = (page.expenseEntries as Row[]).map((row, index) => (index === 0 ? { ...row, date: chosen } : { ...row, amount: 12 }))
  const written = plan(stored, { ...page, expenseEntries: rows }).update.expenseEntries as Row[]
  assert.deepEqual(written.map((row) => row.date), [chosen, 1797840000000])
})

// MARK: - Point 22: two logins, one pay run

test('point 22: the signed sheet of a login from before is listed when the present one is empty', () => {
  const run = { startDayKey: '2026-12-01', endDayKey: '2026-12-15', weekStart: 1 }
  const sheet = (userId: string, more: Row = {}) => ({ ...run, userId, sheet: { priceWorkEntries: [], expenseEntries: [], ...more } })
  const signed = { operativeSignedAt: NOON, operativeSignedByName: 'Sam Lee' }
  const listed = (...rows: Array<ReturnType<typeof sheet>>) => R.ownTimesheetPerPeriod(rows, 'new').map((row) => row.userId)
  for (const how of [signed, { managerSignedAt: NOON, managerSignedByName: 'Pat Ray' }, { exportedAt: NOON }]) {
    assert.deepEqual(listed(sheet('old', how), sheet('new')), ['old'])
    assert.deepEqual(listed(sheet('new'), sheet('old', how)), ['old'])
  }
  // A revision with days only waits for a signature: never hidden behind the exported sheet of the old login.
  for (const revision of [{ revision: 1 }, { revisionOf: SHEET }]) {
    const sent = sheet('new', { ...revision, payrollLineReviews: { 'op-1': { decision: 'edited', revisedAmount: 10 } } })
    assert.equal(R.timesheetIsEmpty(sent.sheet), false)
    assert.deepEqual(listed(sheet('old', { exportedAt: NOON }), sent), ['new'])
    assert.deepEqual(listed(sent, sheet('old', signed)), ['new'])
  }
  // Only a sheet nobody wrote anything on gives way: not one with a day decision, a note or query, or a change.
  const written: Row[] = [
    { payrollLineReviews: { 'op-1': { decision: 'declined' } } }, { managerNote: 'Which site was Tuesday?' }, { reviewerBookingEdits: { a: { kind: 'edit' } } },
    { extraEntryReviews: declinedReview }, { lateExtras: [undated] }, { lateExtrasUnread: [{ amount: 5 }] }, { operativeSignedAt: NOON },
  ]
  for (const more of written) assert.deepEqual(listed(sheet('old', { exportedAt: NOON }), sheet('new', more)), ['new'], Object.keys(more)[0])
  const untouched = { payrollLineReviews: {}, extraEntryReviews: null, reviewerBookingEdits: {}, managerNote: ' ', operativeSignedAt: null, managerSignedAt: null, exportedAt: null, revision: 0 }
  assert.deepEqual(listed(sheet('old', { exportedAt: NOON }), sheet('new', untouched)), ['old'])
  // Anything of their own on the present one, or nothing signed: as before.
  assert.deepEqual(listed(sheet('old', signed), sheet('new', { expenseEntries: [undated] })), ['new'])
  assert.deepEqual(listed(sheet('old', signed), sheet('new', signed)), ['new'])
  assert.deepEqual(listed(sheet('old'), sheet('new')), ['new'])
  assert.deepEqual(R.ownTimesheetPerPeriod([{ ...run, userId: 'old' }, { ...run, userId: 'new' }], 'new').map((row) => row.userId), ['new'])
})

// MARK: - Point 29: a decided late extra can still be decided

test('point 29: the reviewer keeps ✓ ✕ ⚙ on late extras until the export, and a changed decision moves the signed copy', () => {
  const image = 'x'
  const sheet = { operativeSignedAt: NOON, operativeSignatureImageBase64: image, managerSignedAt: NOON, managerSignatureImageBase64: image, approvedAt: NOON }
  const reviewer = { viewerIsReviewer: true, waitingFor: null }
  assert.equal(R.timesheetLateExtrasDecidable(sheet, reviewer), true)
  assert.equal(R.timesheetLateExtrasDecidable(sheet, { ...reviewer, waitingFor: 'lineManager' }), true)
  assert.equal(R.timesheetLateExtrasDecidable(sheet, { ...reviewer, waitingFor: 'person' }), false)
  assert.equal(R.timesheetLateExtrasDecidable(sheet, { ...reviewer, viewerIsReviewer: false }), false)
  assert.equal(R.timesheetLateExtrasDecidable({ ...sheet, exportedAt: NOON }, reviewer), false)
  assert.equal(R.timesheetLateExtrasDecidable({ operativeSignedAt: NOON }, reviewer), false)

  // Approved and in the signed copy; then the line manager declines it: only the late row leaves the copy.
  const late = { ...undated, kind: 'expense', id: 'LATE-1', date: NOON, amount: 25 }
  const review = (decision: string) => ({
    'LATE-1': { decision, revisedAmount: null, reviewedAmount: 25, reviewedFingerprint: R.timesheetEntryFingerprint(late, 'expense'), reviewedByUserId: 'LM', reviewedAtMs: 1, lateExtra: true },
  })
  const line = { id: 'b1', dateMs: NOON, jobNumber: 'J-1', projectName: 'Site', details: 'FULL DAY', amount: 200, decision: 'approved' }
  const signedCopy = { approvedAt: NOON, lines: [line], priceWork: [], expenses: [{ id: 'LATE-1', title: 'Parking', amount: 25, decision: 'approved', lateExtra: true }] }
  const save = (decision: string) =>
    R.timesheetSignedSnapshot({
      sheet: { ...sheet, expenseEntries: [], priceWorkEntries: [], lateExtras: [late], extraEntryReviews: review(decision), weeklyReportOverride: signedCopy },
      lines: [], approver: { userId: 'LM', name: 'Pat' }, person: { id: 'U-1', name: 'Sam' }, approvedAtMs: NOON, selfSigned: false, timeZone: 'Europe/London',
    } as never) as unknown as { signedCopy: { expenses: Row[]; lines: Row[] } }
  assert.deepEqual(save('declined').signedCopy.expenses, [])
  assert.equal(save('declined').signedCopy.lines[0].amount, 200)
})

// MARK: - Points 14 and 15: declined, then added again or changed

const PEOPLE = {
  kev: { id: 'KEV', firstName: 'Kev', surname: 'Lee', role: 'operative', permissions: {}, isActive: true, passwordSet: true, assignedManagerUserIds: ['LM'] },
  lm: { id: 'LM', firstName: 'Pat', surname: 'Ray', role: 'manager', permissions: { manager: true }, isActive: true, passwordSet: true },
  dave: { id: 'DAVE', firstName: 'Dave', surname: 'Orr', role: 'admin', permissions: { adminAccess: true, timesheetSelfSign: true }, isActive: true, passwordSet: true },
  admin: { id: 'ADM', firstName: 'Al', surname: 'Moe', role: 'admin', permissions: { adminAccess: true }, isActive: true, passwordSet: true },
}
const roster = Object.values(PEOPLE)
const parking: Row = { ...undated, date: NOON, managerDecision: 'declined' }
const declinedReview = {
  'EXP-1': { decision: 'declined', revisedAmount: null, reviewedAmount: 40, reviewedFingerprint: R.timesheetEntryFingerprint(parking, 'expense'), reviewedByUserId: 'LM', reviewedAtMs: 7 },
}
const noticesFor = (subject: Row, before: Row, after: Row) =>
  R.timesheetDeclinedEntryNotices({ subject, before, after, periodStartDayKey: '2026-12-16', timeZone: 'Europe/London', currency: 'GBP', roster } as never)
const withExpenses = (...expenseEntries: Row[]): Row => ({ expenseEntries, priceWorkEntries: [], extraEntryReviews: declinedReview })

test('point 14: the line manager hears of a declined item that was deleted and added again', () => {
  const again = { ...parking, id: 'EXP-2', title: ' parking ', evidence: [], date: NOON + 1, managerDecision: 'pending' }
  // Deleted in an earlier save, or in this one.
  for (const before of [withExpenses(), withExpenses(parking), { ...withExpenses(parking), extraEntryReviews: {} }]) {
    const [notice, ...more] = noticesFor(PEOPLE.kev, before, withExpenses(again))
    assert.deepEqual([notice.userId, notice.type, notice.deepLinkUserId, more.length], ['LM', 'timesheet_pending_manager_signoff', 'KEV', 0])
    assert.equal(notice.title, 'Check a new timesheet item')
    assert.equal(notice.message, 'Kev Lee added an expense like one that was declined and deleted: parking, £40.00. Check it before you sign.')
    assert.equal(notice.id, noticesFor(PEOPLE.kev, before, withExpenses(again))[0].id)
  }
  // Added first, the declined one deleted afterwards: once, with the same row. Nobody looked at the new one yet, which
  // a loaded sheet reads as `approved`.
  for (const managerDecision of ['pending', 'approved']) {
    const next = { ...again, managerDecision }
    const added = noticesFor(PEOPLE.kev, withExpenses(parking), withExpenses(parking, next))
    const deleted = noticesFor(PEOPLE.kev, withExpenses(parking, next), withExpenses(next))
    assert.deepEqual([added.length, deleted.length], [0, 1])
    assert.deepEqual(deleted, noticesFor(PEOPLE.kev, withExpenses(), withExpenses(next)))
    // The line manager decided on the new one: nobody is told.
    const decided = (sheet: Row): Row => ({ ...sheet, extraEntryReviews: { ...declinedReview, 'EXP-2': { ...declinedReview['EXP-1'], decision: 'approved', reviewedFingerprint: R.timesheetEntryFingerprint(next, 'expense') } } })
    assert.deepEqual(noticesFor(PEOPLE.kev, decided(withExpenses(parking, next)), decided(withExpenses(next))), [])
  }
  // Another item, one that is still there, a deletion alone and an entry already on the sheet tell nobody.
  assert.deepEqual(noticesFor(PEOPLE.kev, withExpenses(), withExpenses({ ...again, amount: 41 })), [])
  assert.deepEqual(noticesFor(PEOPLE.kev, withExpenses(), withExpenses({ ...again, title: 'Fuel' })), [])
  assert.deepEqual(noticesFor(PEOPLE.kev, withExpenses(parking), withExpenses(parking, again)), [])
  assert.deepEqual(noticesFor(PEOPLE.kev, withExpenses(parking), withExpenses()), [])
  assert.deepEqual(noticesFor(PEOPLE.kev, withExpenses(again), withExpenses(again)), [])
})

test('point 15: the admins hear when somebody who signs their own timesheets changes a declined item', () => {
  const changed = { ...parking, amount: 30, managerDecision: 'pending', managerRevisedAmount: 0 }
  const [notice, ...more] = noticesFor(PEOPLE.dave, withExpenses(parking), withExpenses(changed))
  assert.deepEqual([notice.userId, more.length, notice.title], ['ADM', 0, 'Timesheet item to approve'])
  assert.equal(notice.message, 'Dave Orr changed an expense that was declined: Parking, £30.00. It pays nothing until an admin approves it.')
  // Changed once more while it waits, or by somebody whose line manager signs: no row.
  assert.deepEqual(noticesFor(PEOPLE.dave, withExpenses(changed), withExpenses({ ...changed, amount: 31 })), [])
  assert.deepEqual(noticesFor(PEOPLE.kev, withExpenses(parking), withExpenses(changed)), [])
  // Declined again since, and changed again: a row of its own.
  const later = { ...withExpenses(parking), extraEntryReviews: { 'EXP-1': { ...declinedReview['EXP-1'], reviewedAtMs: 8 } } }
  assert.notEqual(noticesFor(PEOPLE.dave, later, withExpenses(changed))[0].id, notice.id)
})

// MARK: - Points 4, 8 and 24: rules moved from the website, unchanged

test('point 4: the question before a Replace, when a replaced day is on a signed or exported timesheet', () => {
  const period = { startDayKey: '2026-12-16', endDayKey: '2026-12-31' }
  const signed = { ...period, operativeSignedAt: NOON, operativeSignedByName: 'Sam Lee' }
  const asked = (dayKeys: string[], sheet: Row & typeof period) => R.bookingReplaceSignedTimesheetQuestion({ dayKeys, sheets: [sheet] })
  assert.deepEqual(asked(['2026-12-10', '2026-12-18'], signed), {
    message:
      'This day is on a signed timesheet. If it has not been exported, it goes back to the person to review and sign again. An exported timesheet does not change.\n\nReplace the booking anyway?',
    confirmLabel: 'OK',
    cancelLabel: 'Cancel',
    nothingSavedMessage: 'Not replaced — nothing was saved.',
  })
  assert.notEqual(asked(['2026-12-18'], { ...period, exportedAt: NOON }), null)
  assert.equal(asked(['2026-12-10'], signed), null)
  assert.equal(asked(['2026-12-18'], period), null)
  assert.equal(R.bookingReplaceSignedTimesheetQuestion({ dayKeys: null, sheets: null }), null)
})

test('point 8: a reviewer’s total counts the decisions on a sheet exported without a line manager', () => {
  const exported = { operativeSignedAt: NOON, exportedAt: NOON }
  assert.deepEqual(R.timesheetDecisionsApply(exported), { onLines: false, inTotals: false })
  assert.deepEqual(R.timesheetDecisionsApply(exported, { viewerIsReviewer: true }), { onLines: false, inTotals: true })
})

test('point 24: a list of pay runs goes back to the creation day, read from any stored shape', () => {
  const created = Date.UTC(2025, 8, 12, 10)
  for (const createdAt of [created, new Date(created), { seconds: created / 1000, nanoseconds: 0 }])
    assert.equal(R.payRunListStartDayKey({ createdAt, storedDayKeys: ['2024-01-01'], timeZone: 'Europe/London' }), '2025-09-12')
  assert.equal(R.payRunListStartDayKey({ createdAt: null, storedDayKeys: ['2026-01-16', null, 'x', '2025-11-01'] }), '2025-11-01')
  assert.equal(R.payRunListStartDayKey({ createdAt: new Date(0) }), null)
})

// MARK: - Points 25, 26 and 27: the variation form

test('point 25: a new labour line starts at the company’s full day', () => {
  const full = (hours: number) => R.variationNewLabourHours([{ label: 'Half day', hours: hours / 2 }, { label: 'Full day', hours }, { label: 'Day + 2', hours: hours + 2 }])
  assert.deepEqual([full(7.5), full(8), R.variationNewLabourHours([]), R.variationNewLabourHours(null)], [7.5, 8, 0, 0])
})

test('point 26: "Merge" adds the hours as saved, and hours show two decimals', () => {
  const line = { id: 'L1', trade: 'Welder', operatives: 3, hoursEach: 0.335 }
  const merged = R.variationLabourMergedLine(line, { operatives: 3, hoursEach: 0.335 })
  assert.equal(merged.hours, 2.02)
  assert.deepEqual([7.25, 7.5, 8, 2.016, null].map(R.variationHoursText), ['7.25', '7.5', '8', '2.02', '0'])
  // The question of 1.187.0 says the hours the same way.
  assert.match(R.variationLabourTwinWarning('Electrician', 7.25).rest, /^ at 7\.25 hrs each\./)
  assert.equal(R.variationLabourText({ operatives: 2, hoursEach: 7.25, hours: 14.5 }), '2 × 7.25h = 14.5h')
})

test('point 27: an old quantity that is not a number is refused until a number is typed', () => {
  const error = (typed: string, stored?: string) => R.variationMaterialQuantityError(R.variationMaterialQuantityTyped(typed, stored))
  assert.equal(R.variationMaterialQuantity({ quantity: '1-' }).quantityValue, null)
  assert.deepEqual(['1-', ''].map((typed) => error(typed, '1-')), [R.VARIATION_QUANTITY_MESSAGE, R.VARIATION_QUANTITY_MESSAGE])
  assert.equal(error('2,5', '1-'), null)
  // Any other line left blank is still 1, one stored with a blank quantity too.
  for (const stored of ['', '  ']) assert.equal(R.variationMaterialQuantityTyped('', stored), '1')
  assert.equal(R.variationMaterialQuantityTyped(''), '1')
  assert.equal(error(''), null)
})
