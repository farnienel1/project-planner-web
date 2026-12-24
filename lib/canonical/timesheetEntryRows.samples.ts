/**
 * Cross-platform contract cases for P763 (a save from a page that has not seen what another device stored) and P764
 * (whether the line manager's decisions count). `ruleCallCases` adds them; iOS and Android run each through the packed script.
 */
import { timesheetDecisionsApply, timesheetEmptyFields, timesheetEntryId, timesheetEntryRowsForSave, timesheetReviewerReviewRecord, timesheetReviewerUndoPlan, timesheetSavePlan } from '.'

type Case = { function: string; name: string; input: unknown; args?: unknown[]; expected: unknown }

export const at = (day: number, hour = 12) => ({ seconds: Date.UTC(2026, 11, day, hour) / 1000, nanoseconds: 0 })
const SIGNED = at(10)
export const evidenceOf = (name: string) => [{ path: `organizations/ORG/payeClaims/SAM/${name}.jpg`, name: `${name}.jpg`, kind: 'photo', contentType: 'image/jpeg' }]

export const work = (id: string, amount: number, over = {}) => ({
  id, title: `Work ${id}`, details: '', jobNumber: 'J100', agreedManagerName: 'Al', startDate: at(3), endDate: null, amount, evidence: evidenceOf(id), managerDecision: null, managerRevisedAmount: null, ...over,
})
export const spent = (id: string, amount: number, over = {}) => ({
  id, title: `Fuel ${id}`, details: '', jobNumber: '', date: at(4), amount, receiptName: '', evidence: evidenceOf(id), managerDecision: null, managerRevisedAmount: null, ...over,
})
export const lateFuel = (id: string, amount: number) => ({ kind: 'expense', id, title: `Fuel ${id}`, details: '', jobNumber: '', date: at(5), amount, evidence: evidenceOf(id) })
/** A sheet as the page holds it: every field, the ones nobody filled in empty. */
export const page = (over = {}) => ({
  managerNote: '', operativeSignedAt: null, operativeSignedByName: '', operativeSignatureImageBase64: '', managerSignedAt: null, managerSignedByName: '', managerSignedByUserId: '',
  managerSignatureImageBase64: '', exportedAt: null, priceWorkEntries: [], expenseEntries: [], payrollLineReviews: {}, weeklyReportOverride: null, ...over,
})
const HEAD = { userId: 'SAM', weekStart: at(1, 0), weekEnd: at(15, 0), weekStartKey: '2026-12-01', weekEndKey: '2026-12-15' }
export const sheet = (over = {}) => ({ ...HEAD, ...page(over) })
export const SAM = {
  writerUserId: 'SAM', writerIsReviewer: false, subjectHasLineManager: true, organizationId: 'ORG', userId: 'SAM', documentId: 'timesheet_SAM_1796083200', timeZone: 'Europe/London',
  period: { startDayKey: '2026-12-01', endDayKey: '2026-12-15' }, nowMs: Date.UTC(2026, 11, 20),
}
export const BOSS = { ...SAM, writerUserId: 'BOSS', writerIsReviewer: true }
export const samSigns = { operativeSignedAt: at(11), operativeSignedByName: 'Sam', operativeSignatureImageBase64: 'c2ln' }
const samSigned = { operativeSignedAt: SIGNED, operativeSignedByName: 'Sam', operativeSignatureImageBase64: 'b2xk' }

export function timesheetEntryRowsCases(): Case[] {
  const out: Case[] = []
  const json = (value: unknown) => JSON.parse(JSON.stringify(value))
  const call = (fn: string, name: string, input: unknown, rule: (input: never) => unknown) => {
    const plain = json(input)
    out.push({ function: fn, name, input: plain, expected: json(rule(plain as never) ?? null) })
  }

  for (const [name, input] of [
    ['nothing changed elsewhere: as the page has it', { stored: [work('P1', 40)], loaded: [work('P1', 40)], next: [work('P1', 45), work('P2', 5)] }],
    ['one added here and one added elsewhere: both', { stored: [work('P1', 40), work('P2', 50)], loaded: [work('P1', 40)], next: [work('P1', 40), work('P3', 5)] }],
    ['one deleted elsewhere, another added here', { stored: [work('P1', 40)], loaded: [work('P1', 40), work('P2', 50)], next: [work('P1', 40), work('P2', 50), work('P3', 5)] }],
    ['deleted elsewhere, declined here: it stays deleted', { stored: [], loaded: [work('P1', 40)], next: [work('P1', 40, { managerDecision: 'declined', managerRevisedAmount: 0 })] }],
    ['deleted elsewhere, its amount changed here: it stays', { stored: [], loaded: [work('P1', 40)], next: [work('P1', 45)] }],
    ['deleted here, changed elsewhere: it goes', { stored: [work('P1', 60)], loaded: [work('P1', 40)], next: [] }],
    ['its amount changed elsewhere, declined here: both', { stored: [work('P1', 60)], loaded: [work('P1', 40)], next: [work('P1', 40, { managerDecision: 'declined' })] }],
    ['its amount changed elsewhere, a new amount decided here: it waits for a review', { stored: [work('P1', 150)], loaded: [work('P1', 100)], next: [work('P1', 100, { managerDecision: 'edited', managerRevisedAmount: 60 })] }],
    ['its amount changed elsewhere, approved here', { stored: [work('P1', 150)], loaded: [work('P1', 100, { managerDecision: 'pending' })], next: [work('P1', 100, { managerDecision: 'approved' })] }],
    ['declined elsewhere, another decided here: both', { stored: [work('P1', 100, { managerDecision: 'declined' }), work('P2', 50)], loaded: [work('P1', 100), work('P2', 50)], next: [work('P1', 100), work('P2', 50, { managerDecision: 'declined' })] }],
    ['a new amount decided elsewhere, another added here: it stays', { stored: [work('P1', 100, { managerDecision: 'edited', managerRevisedAmount: 120 })], loaded: [work('P1', 100)], next: [work('P1', 100), work('P3', 5)] }],
    ['a new amount decided elsewhere, its amount changed here: this page’s, and no decision', { stored: [work('P1', 100, { managerDecision: 'edited', managerRevisedAmount: 60 })], loaded: [work('P1', 100)], next: [work('P1', 150)] }],
    ['declined elsewhere, approved here while it still waited: approved', { stored: [work('P1', 100, { managerDecision: 'declined' })], loaded: [work('P1', 100, { managerDecision: 'pending' })], next: [work('P1', 100, { managerDecision: 'approved' })] }],
    ['decided on both: this page’s', { stored: [work('P1', 100, { managerDecision: 'declined' })], loaded: [work('P1', 100)], next: [work('P1', 100, { managerDecision: 'edited', managerRevisedAmount: 60 })] }],
    ['its amount changed here, its title elsewhere: both', { stored: [work('p1', 40, { title: 'New title', evidence: evidenceOf('P1') })], loaded: [work('P1', 40)], next: [work('P1', 45)] }],
    ['the same field changed on both: this page’s', { stored: [work('P1', 60)], loaded: [work('P1', 40)], next: [work('P1', 45)] }],
    ['a file added on both: both files', { stored: [work('P1', 40, { evidence: [...evidenceOf('P1'), ...evidenceOf('there')] })], loaded: [work('P1', 40)], next: [work('P1', 40, { evidence: [...evidenceOf('P1'), ...evidenceOf('here')] })] }],
    ['a file taken off here, another added elsewhere', { stored: [work('P1', 40, { evidence: [...evidenceOf('P1'), ...evidenceOf('there')] })], loaded: [work('P1', 40)], next: [work('P1', 40, { evidence: [] })] }],
    ['nothing was stored when the page opened: everything stored stays', { stored: [work('P1', 40)], loaded: null, next: [work('P3', 5)] }],
    ['a stored entry without an id of its own: the list as the page has it', { stored: [work('D1', 40, { idStored: false }), work('P2', 50)], loaded: [work('D1', 40)], next: [work('D1', 45)] }],
  ] as const) call('timesheetEntryRowsForSave', name, input, timesheetEntryRowsForSave)

  // P785 (1.173.0): Cancel changes puts the entry's own decision back too.
  const review = (decision: string, revisedAmount: number | null, reviewedAmount: number) => ({ decision, revisedAmount, reviewedAmount, reviewedByUserId: 'BOSS', reviewedAtMs: at(12).seconds * 1000 })
  const session = (entryId: string, before: unknown, over = {}) => ({ [`review__extra__${entryId.toLowerCase()}`]: { kind: 'extraReview', entryId, before, editedBy: 'BOSS', forSignedAtMs: at(11).seconds * 1000, forManagerSignedAtMs: at(12).seconds * 1000, ...over } })
  const signedOff = { ...samSigned, operativeSignedAt: at(11), managerSignedAt: at(12) }
  const undone = { expenseEntries: [spent('E0', 7), spent('E1', 12.5, { managerDecision: 'declined' })], extraEntryReviews: { E1: review('declined', null, 12.5) } }
  for (const [name, input] of [
    ['approved, declined while making changes: both go back', { ...undone, reviewerBookingEdits: session('E1', review('approved', null, 12.5), { beforeEntry: { managerDecision: 'approved', managerRevisedAmount: null } }) }],
    ['recorded before 1.173.0: the entry gets the decision of the review it replaced', { ...undone, reviewerBookingEdits: session('E1', review('edited', 9, 12.5)) }],
    ['price work cut to 5, no review before: the entry alone', { priceWorkEntries: [work('P1', 100, { managerDecision: 'edited', managerRevisedAmount: 5 })], extraEntryReviews: { P1: review('edited', 5, 100) }, reviewerBookingEdits: session('P1', null, { beforeEntry: { managerDecision: 'approved', managerRevisedAmount: null } }) }],
    ['no review and no entry decision known: the entry stays', { ...undone, reviewerBookingEdits: session('E1', null) }],
    ['the sheet had no reviews before: it has none after', { expenseEntries: [spent('E1', 12.5, { managerDecision: 'declined' })], extraEntryReviews: { E1: review('declined', null, 12.5) }, reviewerBookingEdits: session('E1', null, { beforeReviews: false, beforeEntry: { managerDecision: 'edited', managerRevisedAmount: 20 } }) }],
    ['the entry is no longer on the sheet: only its review', { extraEntryReviews: undone.extraEntryReviews, reviewerBookingEdits: session('E1', review('approved', null, 12.5)) }],
  ] as const) call('timesheetReviewerUndoPlan', name, { sheet: { ...signedOff, ...input }, bookings: [], timeZone: 'Europe/London' }, timesheetReviewerUndoPlan as never)
  call('timesheetReviewerReviewRecord', 'a decision changed while making changes: the review and the entry’s own decision are kept', { sheet: { ...signedOff, expenseEntries: [spent('E1', 12.5, { managerDecision: 'edited', managerRevisedAmount: 9 })] }, entryId: 'E1', before: review('edited', 9, 12.5), editedBy: 'BOSS', makingChanges: true, after: review('declined', null, 12.5) }, timesheetReviewerReviewRecord as never)
  const { id: _none, ...bare } = spent('', 12.5, { managerDecision: 'approved' })
  call('timesheetReviewerReviewRecord', 'an entry stored without an id, on a sheet without reviews', { sheet: { ...signedOff, expenseEntries: [bare] }, sheetDocId: SAM.documentId, entryId: timesheetEntryId(SAM.documentId, 'expense', 0, bare), before: null, editedBy: 'BOSS', makingChanges: true, after: review('declined', null, 12.5) }, timesheetReviewerReviewRecord as never)

  call('timesheetEmptyFields', 'every kind of empty, and what is not', { note: '', at: null, rows: [], map: {}, zero: 0, no: false, one: [1], text: ' ' }, timesheetEmptyFields)

  const others = { priceWorkEntries: [work('P1', 40)], expenseEntries: [spent('E1', 9)] }
  for (const [name, input] of [
    ['nothing stored when the page opened, a note stored since: signing keeps the note', { ...SAM, stored: sheet({ managerNote: 'Please check Tuesday' }), loaded: null, next: page(samSigns) }],
    ['nothing stored when the page opened, price work and an expense stored since: a note keeps both', { ...SAM, stored: sheet(others), loaded: null, next: page({ managerNote: 'Mine' }) }],
    ['nothing stored when the page opened, a signature stored since: a note keeps it', { ...SAM, stored: sheet({ ...others, ...samSigned }), loaded: null, next: page({ managerNote: 'Mine' }) }],
    ['nothing stored when the page opened, price work stored since: own price work is added beside it and takes a signature off', { ...SAM, stored: sheet({ ...others, ...samSigned }), loaded: null, next: page({ priceWorkEntries: [work('P3', 5)] }) }],
    ['nothing stored when the page opened, late extras stored since: a note keeps them', { ...SAM, stored: sheet({ ...samSigned, managerSignedAt: at(12), lateExtras: [lateFuel('L1', 9)] }), loaded: null, next: page({ managerNote: 'Mine' }) }],
    ['nothing stored when the page opened, price work stored since: signing is refused', { ...SAM, stored: sheet(others), loaded: null, next: page(samSigns) }],
    ['price work added on another phone since: own price work is added beside it', { ...SAM, stored: sheet({ priceWorkEntries: [work('P1', 40), work('P2', 50)] }), loaded: page({ priceWorkEntries: [work('P1', 40)] }), next: page({ priceWorkEntries: [work('P1', 40), work('P3', 5)] }) }],
    ['price work added since: the line manager declines another entry', { ...BOSS, stored: sheet({ priceWorkEntries: [work('P1', 40), work('P2', 50)] }), loaded: page({ priceWorkEntries: [work('P1', 40)] }), next: page({ priceWorkEntries: [work('P1', 40, { managerDecision: 'declined' })] }) }],
    ['a late extra added on another phone since: own late extra is added beside it', { ...SAM, stored: sheet({ ...samSigned, managerSignedAt: at(12), lateExtras: [lateFuel('L1', 9)] }), loaded: page({ ...samSigned, managerSignedAt: at(12) }), next: page({ ...samSigned, managerSignedAt: at(12), lateExtras: [lateFuel('L2', 7)] }) }],
  ] as const) call('timesheetSavePlan', `1.171.0: ${name}`, input, timesheetSavePlan)

  const copy = { lines: [], priceWork: [], expenses: [] }
  for (const [name, input] of [
    ['nobody signed', page()],
    ['the person signed', page(samSigned)],
    ['the line manager signed', page({ managerSignedAt: at(12) })],
    ['exported, no line manager signed, no signed copy', page({ ...samSigned, exportedAt: at(16) })],
    ['exported with a signed copy', page({ ...samSigned, exportedAt: at(16), weeklyReportOverride: copy })],
    ['exported, the line manager signed', page({ managerSignedAt: at(12), exportedAt: at(16) })],
    ['an older sign-off held as approvedAt, exported', { approvedAt: at(12), exportedAt: at(16) }],
    ['a revision being changed', { ...page(), revision: 1, revisionOf: 'timesheet_SAM_1796083200' }],
    ['a revision exported without a signed copy', { ...page({ exportedAt: at(16) }), revision: 1 }],
    ['no sheet', null],
  ] as const) call('timesheetDecisionsApply', name, input, timesheetDecisionsApply)
  return out
}
