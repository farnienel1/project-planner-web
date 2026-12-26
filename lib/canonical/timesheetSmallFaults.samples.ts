/**
 * Contract fixtures for the owner's list of smaller faults (26 Dec): timesheets, pay lines, exports, the variation form
 * and the question before a Replace on a signed timesheet. Plain JSON in; the expected answers are the rulebook's.
 */
import { bookingReplaceSignedTimesheetQuestion } from './bookingTombstones'
import { ownTimesheetPerPeriod, timesheetIsEmpty } from './ownTimesheets'
import { payRunListStartDayKey } from './paymentRuns'
import { timesheetEntryFingerprint } from './timesheetEntryReviews'
import { timesheetEntryAmountEdit, timesheetReviewAmountTyped } from './timesheetAmountEdit'
import {
  timesheetExportEmailData,
  timesheetExportEmailRetry,
  timesheetExportSkipLines,
  timesheetExportSummaryMessage,
  timesheetExportTaxNumbersUnreadText,
} from './timesheetExport'
import { timesheetLateExtrasDecidable } from './timesheetLateExtras'
import { timesheetDayAdjustmentRows, timesheetDecisionsApply } from './timesheetManagerChanges'
import { timesheetDeclinedEntryNotices } from './timesheetNotices'
import { timesheetSavePlan } from './timesheetSavePlan'
import { variationNewLabourHours } from './variationHourShortcuts'
import { variationHoursText, variationLabourMergedLine, variationLabourTwinWarning, variationMaterialQuantityTyped } from './variations'

const NOON = Date.UTC(2026, 11, 26, 12)
const zone = 'Europe/London'

export function timesheetSmallFaultCases() {
  const out: Array<{ function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }> = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const push = (fn: string, name: string, args: unknown[], run: (...values: never[]) => unknown) =>
    out.push(json({ function: fn, name: `26 Dec: ${name}`, ...(args.length === 1 ? { input: args[0] } : { input: null, args }), expected: run(...(args as never[])) ?? null }))

  // 6: one penny is a change; the box as typed.
  for (const revisedAmount of [40.01, 39.99, 40.004])
    push('timesheetEntryAmountEdit', `approved £40.00, then ${revisedAmount}`, [{ priorDecision: 'approved', originalAmount: 40, revisedAmount }], timesheetEntryAmountEdit as never)
  for (const typed of ['£0', '12.50', '', null, '1,25', '10000001']) push('timesheetReviewAmountTyped', `typed ${JSON.stringify(typed)}`, [typed], timesheetReviewAmountTyped as never)

  // 13 (P651): ask the email service again, or stop.
  for (const [name, input] of [
    ['busy, says 7 seconds', { status: 429, retryAfter: '7', sends: 1, nowMs: NOON }],
    ['busy, says no time', { status: 429, retryAfter: null, sends: 1, nowMs: NOON }],
    ['busy, says a date', { status: 429, retryAfter: 'Sat, 26 Dec 2026 12:00:30 GMT', sends: 1, nowMs: NOON }],
    ['busy for longer than two minutes', { status: 429, retryAfter: '121', sends: 1, nowMs: NOON }],
    ['a server fault', { status: 503, sends: 1, nowMs: NOON }],
    ['no answer', { status: null, sends: 1, nowMs: NOON }],
    ['asked twice already', { status: 503, sends: 2, nowMs: NOON }],
    ['refused', { status: 403, sends: 1, nowMs: NOON }],
    ['sent', { status: 200, sends: 1, nowMs: NOON }],
  ] as const) push('timesheetExportEmailRetry', name, [input], timesheetExportEmailRetry as never)

  // 10, 11, 12: who is left out, tax numbers that could not be read, and links over the app's own limits.
  push('timesheetExportSkipLines', 'no longer signed, no longer there', [[{ name: 'Ada', reason: 'notSigned' }, { name: 'Bo', reason: 'missing' }]], timesheetExportSkipLines as never)
  const summary = { stamped: ['Ada', 'Bo'], notSent: [], emailProblem: null, recipientEmail: 'pat@site.test', sentCount: 2, backupSkipped: [], skipped: [], stampError: null }
  for (const taxNumbersUnread of [['Ada', 'Bo'], []]) {
    push('timesheetExportTaxNumbersUnreadText', `${taxNumbersUnread.length} names`, [taxNumbersUnread], timesheetExportTaxNumbersUnreadText as never)
    push('timesheetExportSummaryMessage', `${taxNumbersUnread.length} tax numbers not read`, [{ ...summary, taxNumbersUnread }], timesheetExportSummaryMessage as never)
  }
  const files = ['a.pdf', 'b.pdf'].map((fileName) => ({ fileName, downloadUrl: `https://files.test/${fileName}`, byteLength: 3_000_000 }))
  const run = { periodText: '1 – 15 December 2026', paymentRunStamp: '01.12.26 15.12.26' }
  for (const limits of [undefined, { totalBytes: 5_000_000 }, { fileBytes: 2_000_000 }, { totalBytes: 50_000_000 }])
    push('timesheetExportEmailData', `limits ${JSON.stringify(limits ?? null)}`, [{ run, files, limits }], timesheetExportEmailData as never)

  // 8: a reviewer's total always counts the decisions.
  const exportedUnsigned = { operativeSignedAt: NOON, operativeSignedByName: 'Sam Lee', exportedAt: NOON }
  push('timesheetDecisionsApply', 'exported without a line manager signature', [exportedUnsigned], timesheetDecisionsApply as never)
  push('timesheetDecisionsApply', 'the same sheet, a reviewer looks', [exportedUnsigned, { viewerIsReviewer: true }], timesheetDecisionsApply as never)

  // 14, 15: a declined item added again, or changed.
  const parking = { id: 'EXP-1', title: 'Parking', details: '', jobNumber: '', amount: 40, receiptName: '', evidence: [], date: NOON, managerDecision: 'declined', managerRevisedAmount: null }
  const extraEntryReviews = { 'EXP-1': { decision: 'declined', revisedAmount: null, reviewedAmount: 40, reviewedFingerprint: timesheetEntryFingerprint(parking, 'expense'), reviewedByUserId: 'LM', reviewedAtMs: 7 } }
  const sheet = (...expenseEntries: unknown[]) => ({ expenseEntries, priceWorkEntries: [], extraEntryReviews })
  const person = (id: string, firstName: string, role: string, permissions: Record<string, boolean>, more = {}) => ({ id, firstName, surname: 'Lee', role, permissions, isActive: true, passwordSet: true, ...more })
  const kev = person('KEV', 'Kev', 'operative', {}, { assignedManagerUserIds: ['LM'] })
  const dave = person('DAVE', 'Dave', 'admin', { adminAccess: true, timesheetSelfSign: true })
  const roster = [kev, dave, person('LM', 'Pat', 'manager', { manager: true }), person('ADM', 'Al', 'admin', { adminAccess: true })]
  const notice = (name: string, subject: unknown, before: unknown, after: unknown) =>
    push('timesheetDeclinedEntryNotices', name, [{ subject, before, after, periodStartDayKey: '2026-12-16', timeZone: zone, currency: 'GBP', roster }], timesheetDeclinedEntryNotices as never)
  const again = { ...parking, id: 'EXP-2', managerDecision: 'pending' }
  notice('deleted before, added again', kev, sheet(), sheet(again))
  notice('added first, the declined one deleted now', kev, sheet(parking, again), sheet(again))
  const loaded = { ...again, managerDecision: 'approved' }
  notice('the same, nobody looked at the new one yet, which reads as approved', kev, sheet(parking, loaded), sheet(loaded))
  notice('another amount', kev, sheet(), sheet({ ...again, amount: 41 }))
  const changed = { ...parking, amount: 30, managerDecision: 'pending', managerRevisedAmount: 0 }
  notice('a self-signed person changes it', dave, sheet(parking), sheet(changed))
  notice('a line manager signs, so nobody more', kev, sheet(parking), sheet(changed))

  // 18: an entry without a date keeps none.
  const undated = { ...parking, date: null, managerDecision: 'approved' }
  const stored = { userId: 'U-1', managerNote: '', priceWorkEntries: [], expenseEntries: [undated], extraEntryReviews: {} }
  push('timesheetSavePlan', 'an entry without a date keeps none', [{
    stored, loaded: { ...stored, expenseEntries: [{ ...undated, date: NOON }] }, next: { ...stored, managerNote: 'Two sites', expenseEntries: [{ ...undated, date: NOON }] },
    writerUserId: 'U-1', writerIsReviewer: false, organizationId: 'ORG', userId: 'U-1', documentId: 'timesheet_U-1_1789513200', timeZone: zone,
    period: { startDayKey: '2026-12-16', endDayKey: '2026-12-31' }, nowMs: NOON,
  }], timesheetSavePlan as never)

  // 20: the changed days of the "Line manager adjustments" card.
  const day = (id: string, amount: number) => ({ id, date: NOON, amount, jobNumber: 'J-1', projectName: 'Site One' })
  push('timesheetDayAdjustmentRows', 'one day edited, one declined, one as it was', [{
    sheet: { payrollLineReviews: { B1: { decision: 'edited', revisedAmount: 200 }, B2: { decision: 'declined' }, GONE: { decision: 'declined' } } },
    lines: [day('B1', 255), day('B2', 160), day('B3', 160)], timeZone: zone, currency: 'GBP',
  }], timesheetDayAdjustmentRows as never)

  // 22: the signed sheet of a login from before.
  const period = { startDayKey: '2026-12-01', endDayKey: '2026-12-15', weekStart: 1 }
  const empty = { priceWorkEntries: [], expenseEntries: [] }
  const old = { ...period, userId: 'old-login', sheet: { ...empty, operativeSignedAt: NOON, operativeSignedByName: 'Sam Lee' } }
  push('ownTimesheetPerPeriod', 'signed under the old login, empty now', [[old, { ...period, userId: 'new-login', sheet: empty }], 'new-login'], ownTimesheetPerPeriod as never)
  push('ownTimesheetPerPeriod', 'signed under the old login, an expense now', [[old, { ...period, userId: 'new-login', sheet: { ...empty, expenseEntries: [parking] } }], 'new-login'], ownTimesheetPerPeriod as never)
  for (const [name, value] of [['nothing on it', empty], ['a revision with days only', { ...empty, revision: 1 }], ['a day decision', { ...empty, payrollLineReviews: { 'op-1': { decision: 'declined' } } }], ['a note', { ...empty, managerNote: 'Which site was Tuesday?' }], ['an expense', { ...empty, expenseEntries: [parking] }], ['signed', { ...empty, operativeSignedAt: NOON, operativeSignedByName: 'Sam Lee' }]] as const)
    push('timesheetIsEmpty', name, [value], timesheetIsEmpty as never)

  // 24: how far back a list of pay runs goes.
  for (const [name, input] of [
    ['the creation day', { createdAt: Date.UTC(2025, 8, 12, 10), storedDayKeys: ['2024-01-01'], timeZone: zone }],
    ['no creation day: the earliest stored day', { createdAt: null, storedDayKeys: ['2026-01-16', '2025-11-01', null], timeZone: zone }],
    ['nothing known', { createdAt: 0, storedDayKeys: [], timeZone: zone }],
  ] as const) push('payRunListStartDayKey', name, [input], payRunListStartDayKey as never)

  // 25, 26, 27: the variation form.
  push('variationNewLabourHours', 'a 7.5 hour day', [[{ label: 'Half day', hours: 3.75 }, { label: 'Full day', hours: 7.5 }]], variationNewLabourHours as never)
  push('variationNewLabourHours', 'no buttons', [[]], variationNewLabourHours as never)
  for (const hours of [7.25, 7.5, 8, 2.016]) push('variationHoursText', String(hours), [hours], variationHoursText as never)
  push('variationLabourTwinWarning', '7.25 hours each: two decimals', ['Electrician', 7.25], variationLabourTwinWarning as never)
  const line = { id: 'L1', trade: 'Welder', operatives: 3, hoursEach: 0.335 }
  push('variationLabourMergedLine', 'three men at 0.335, twice', [line, { operatives: 3, hoursEach: 0.335 }], variationLabourMergedLine as never)
  for (const [typed, stored] of [['', '1-'], ['1-', '1-'], ['2,5', '1-'], ['', '']]) push('variationMaterialQuantityTyped', `stored ${JSON.stringify(stored)}, typed ${JSON.stringify(typed)}`, [typed, stored], variationMaterialQuantityTyped as never)

  // 29: ✓ ✕ ⚙ on late extras.
  const signed = { operativeSignedAt: NOON, operativeSignatureImageBase64: 'x', managerSignedAt: NOON, managerSignatureImageBase64: 'x', approvedAt: NOON }
  for (const [name, value, waitingFor] of [['none waits', signed, null], ['the person signs first', signed, 'person'], ['exported', { ...signed, exportedAt: NOON }, null]] as const)
    push('timesheetLateExtrasDecidable', name, [value, { viewerIsReviewer: true, waitingFor }], timesheetLateExtrasDecidable as never)

  // 4: the question before a Replace on a signed timesheet.
  const signedPeriod = { startDayKey: '2026-12-16', endDayKey: '2026-12-31', operativeSignedAt: NOON, operativeSignedByName: 'Sam Lee' }
  for (const [name, dayKeys, sheets] of [
    ['a day on a signed timesheet', ['2026-12-10', '2026-12-18'], [signedPeriod]],
    ['exported', ['2026-12-18'], [{ ...signedPeriod, operativeSignedAt: null, exportedAt: NOON }]],
    ['another period', ['2026-12-10'], [signedPeriod]],
    ['not signed', ['2026-12-18'], [{ ...signedPeriod, operativeSignedAt: null }]],
  ] as const) push('bookingReplaceSignedTimesheetQuestion', name, [{ dayKeys, sheets }], bookingReplaceSignedTimesheetQuestion as never)
  return out
}
