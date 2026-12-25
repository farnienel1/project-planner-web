/**
 * Release B (P490–P494): golden tests of what web put on a timesheet when the person signs, clears a signature, saves an
 * entry form, and how it showed the line manager's changes. `p490Golden.json` was recorded from web's code BEFORE the rules
 * moved into `lib/canonical` (`timesheetOwnerSign`, `timesheetEntryDraft`, `timesheetManagerChanges`) and must never change
 * because of the move. The deliberate changes (owner answers, 23 Dec) are held apart, at the end of this file.
 */
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { DEFAULT_PAYROLL_POLICY } from '../settings/organizationSettings.ts'
import {
  allBookings, allManagerBookings, baseDraft, baseOperatives, lineManager, policyState, projects, rateHistory, roster, smallWorks, subjectWithManager, user,
} from './p232Golden.fixtures.ts'
import { collectTimesheetPayroll } from './timesheetPayrollCollector.ts'
import { applyWeeklyReportOverride } from './weeklyReportOverride.ts'
import type { TimesheetDraft } from './timesheetDraft.ts'
import { TYPED_MONEY_UNCLEAR_MESSAGE } from '../canonical/typedMoney.ts'
import { timesheetClearedSignatures, timesheetSnapshotStep } from '../canonical/timesheetOwnerSign.ts'
import { timesheetLineAmountShown, timesheetTotalsShown } from '../canonical/timesheetManagerChanges.ts'
import { applySelfApprovalIfNoLineManager, userTimesheetSelfSigned } from './timesheetApprovalPolicy.ts'
import { draftAfterEntryChange, entryFromForm, ownerSignedDraft } from './timesheetOwnerSave.ts'

const GOLDEN = new URL('./p490Golden.json', import.meta.url)
const WRITE = process.env.P490_GOLDEN_WRITE === '1'
const golden: Record<string, unknown> = WRITE ? {} : JSON.parse(readFileSync(GOLDEN, 'utf8'))
const recorded: Record<string, unknown> = {}
after(() => {
  if (WRITE) writeFileSync(GOLDEN, `{\n${Object.entries(recorded).map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`).join(',\n')}\n}\n`)
})
/** Sorted keys and marked dates: a sheet has no key order, and a Date is not a string. */
function plain(value: unknown): unknown {
  if (value instanceof Date) return { $date: value.getTime() }
  if (Array.isArray(value)) return value.map(plain)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, plain(v)]))
}
function keep(name: string, value: unknown) {
  const held = JSON.parse(JSON.stringify(plain(value) ?? null)) as unknown
  if (WRITE) recorded[name] = held
  else assert.deepEqual(held, golden[name], name)
}

/** What the step changed on the sheet: a key it added, changed or took off. Everything else is the sheet as given. */
function changed(before: object, next: object): Record<string, unknown> {
  const [a, b] = [plain(before), plain(next)] as Array<Record<string, unknown>>
  const out: Record<string, unknown> = {}
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) out[key] = key in b ? b[key] : '(taken off)'
  return out
}

const LONDON = 'Europe/London'
const START = new Date('2026-09-15T23:00:00Z')
const END = new Date('2026-09-30T23:00:00Z')
const SIGNED = new Date('2026-10-01T09:00:00Z')
const LM_SIGNED = new Date('2026-10-02T09:00:00Z')
const NOW = new Date('2026-10-03T10:11:12.345Z')

const superAdmin = user({ id: 'u1', role: 'admin', isSuperAdmin: true, formerUserIds: ['u-former'], permissions: { ...user({ id: 'x' }).permissions, adminAccess: true, operativeMode: false } })
const people = {
  hasLineManager: { subject: subjectWithManager, users: roster },
  selfSigned: { subject: superAdmin, users: [superAdmin] },
}
const lines = collectTimesheetPayroll({
  user: subjectWithManager, bookings: allBookings, managerSiteBookings: allManagerBookings, operatives: baseOperatives, projects, smallWorks,
  periodStart: START, periodEnd: END, payrollPolicy: DEFAULT_PAYROLL_POLICY, payrollPolicyState: policyState, timeZone: LONDON, history: rateHistory, aliasUserIds: ['u1', 'U-ALIAS'],
}).lineItems
const sheet = (partial: Partial<TimesheetDraft> = {}) => baseDraft({ operativeSignedAt: SIGNED, operativeSignedByName: 'Ada Booked', operativeSignatureImageBase64: 'old-image', ...partial })
const lineManagerSigned = { managerSignedAt: LM_SIGNED, managerSignedByName: 'Pat Lee', managerSignedByUserId: 'mgr1', managerSignatureImageBase64: 'lm-image' }
const signedOff = (() => {
  const input = {
    user: subjectWithManager, users: roster, viewer: lineManager, weekStart: START, weekEnd: END, bookings: allBookings, managerSiteBookings: allManagerBookings,
    operatives: baseOperatives, projects, smallWorks, history: rateHistory, payrollPolicy: DEFAULT_PAYROLL_POLICY, payrollPolicyState: policyState, timeZone: LONDON,
  }
  return applyWeeklyReportOverride({ ...input, draft: sheet(lineManagerSigned) })
})()
const drafts: Record<string, TimesheetDraft> = {
  neverSigned: baseDraft({}),
  signed: sheet(),
  signedNoImage: sheet({ operativeSignatureImageBase64: null }),
  signedOff,
  onlyManagerName: baseDraft({ managerSignedByName: 'Pat Lee' }),
  emptyCopy: { ...signedOff, weeklyReportOverride: { ...signedOff.weeklyReportOverride!, lines: [] } },
  exported: { ...signedOff, exportedAt: NOW },
  exportedLate: { ...signedOff, exportedAt: NOW, lateExtras: [{ kind: 'expense', id: 'late1', title: 'Taxi', details: '', jobNumber: 'J-1', date: new Date('2026-09-20T00:00:00Z'), amount: 20, managerDecision: 'pending' }] },
  revision: { ...sheet(), revision: 1 },
}

test('P490: the sheet a person signs', () => {
  for (const [who, person] of Object.entries(people)) {
    for (const [name, draft] of Object.entries(drafts)) {
      const input = { draft, name: 'Ada Booked', signature: 'data:image/png;base64,AAAA', signedAt: NOW, lines, bookings: allBookings, managerSiteBookings: allManagerBookings, timeZone: LONDON, ...person }
      keep(`sign: ${who}, ${name}`, changed(draft, ownerSignedDraft(input)))
      keep(`sign with nothing booked: ${who}, ${name}`, changed(draft, ownerSignedDraft({ ...input, lines: [], bookings: [], managerSiteBookings: [] })))
      keep(`self-approval: ${who}, ${name}`, changed(draft, applySelfApprovalIfNoLineManager(draft, person.subject, person.users)))
    }
  }
})

test('P491: which copy step a save takes', () => {
  const out: Record<string, unknown> = {}
  for (const [who, person] of Object.entries(people)) {
    for (const [name, draft] of Object.entries(drafts)) {
      for (const action of ['save', 'ownerSign', 'counterSign'] as const) {
        for (const bookingsReopened of [false, true]) out[`${who}, ${name}, ${action}, ${bookingsReopened}`] = timesheetSnapshotStep({ sheet: draft as never, action, bookingsReopened, selfSigned: userTimesheetSelfSigned(person.subject, person.users) })
      }
    }
  }
  keep('steps', out)
})

test('P493: a sheet with its signatures cleared', () => {
  for (const [name, draft] of Object.entries(drafts)) {
    const next = timesheetClearedSignatures(draft as unknown as Record<string, unknown>)
    // Deliberate (owner decision 23 Dec): the older approval stamp goes too. Web left both on the sheet.
    assert.deepEqual([next.approvedAt, next.approvedByName], [null, null], name)
    // Deliberate (review of release B): the line manager's decisions stay as given. Web emptied the line reviews and set
    // every entry's own decision to approved on this screen only; the stored sheet kept them, so the next read paid less.
    const { payrollLineReviews, priceWorkEntries, expenseEntries } = draft
    assert.deepEqual([next.payrollLineReviews, next.priceWorkEntries, next.expenseEntries], [payrollLineReviews, priceWorkEntries, expenseEntries], name)
    const web = (rows: ReadonlyArray<object>) => rows.map((row) => ({ ...row, managerDecision: 'approved', managerRevisedAmount: null }))
    keep(`cleared: ${name}`, changed(draft, { ...next, approvedAt: undefined, approvedByName: undefined, payrollLineReviews: {}, priceWorkEntries: web(priceWorkEntries), expenseEntries: web(expenseEntries) }))
  }
})

test('P492: the price work and expense forms', () => {
  const file = { path: 'organizations/org/payeClaims/u1/u1_1.pdf', name: 'receipt.pdf', kind: 'file' as const, contentType: 'application/pdf' }
  const base = { id: 'new-1', title: 'Boxing in', details: ' ground floor ', jobNumber: ' J-1 ', amount: '£1,250.50', agreedManagerName: ' Pat Lee ', date: '2026-09-20', includeEndDate: false, endDate: '', evidence: [file], receiptName: null, timeZone: LONDON }
  const variants: Record<string, Partial<typeof base> & { receiptName?: string | null }> = {
    plain: {}, untitled: { title: '   ', agreedManagerName: ' ' }, noJob: { jobNumber: ' ' }, longJob: { jobNumber: 'J'.repeat(61) }, noDate: { date: '' },
    endDate: { includeEndDate: true, endDate: '2026-09-24' }, endDateEmpty: { includeEndDate: true }, endDateNotTicked: { endDate: '2026-09-24' }, endBeforeStart: { includeEndDate: true, endDate: '2026-09-01' },
    noEvidence: { evidence: [] }, receipt: { receiptName: 'receipt.jpg' }, clockChange: { date: '2026-10-25' }, newYork: { timeZone: 'America/New_York' }, auckland: { timeZone: 'Pacific/Auckland', date: '2026-10-25' },
    amountEmpty: { amount: '' }, amountZero: { amount: '0' }, amountNegative: { amount: '-5' }, amountWords: { amount: 'ten' }, amountHuge: { amount: '10000001' }, amountMost: { amount: '10000000' }, amountInfinity: { amount: 'Infinity' }, amountPennies: { amount: '0.01' }, amountSpaces: { amount: ' £ 12.345 ' }, amountExponent: { amount: '1e3' },
  }
  for (const mode of ['priceWork', 'expense'] as const) for (const [name, partial] of Object.entries(variants)) {
    const { mode: kind, date, endDate, ...form } = { mode, ...base, ...partial }
    const { priceWork, expense, ready, errors } = entryFromForm({ kind, dateKey: date, endDateKey: endDate, ...form })
    if (name === 'amountExponent' || name === 'amountSpaces') {
      // P778 (`typedMoney`): "1e3" was read as 1,000 and "£ 12.345" as 12.345; letters and parts of a penny are refused.
      assert.deepEqual([ready, errors.amount], [false, TYPED_MONEY_UNCLEAR_MESSAGE], mode)
      continue
    }
    keep(`form: ${mode}, ${name}`, { canSave: ready, entry: priceWork ?? expense ?? null })
  }
})

/** `strikeWas` in the recording: the old amount was always struck through when it was shown at all. */
function amountShown(amount: number, paidAmount: number, decision: string, decisionsApply: boolean) {
  const shown = timesheetLineAmountShown({ amount, paidAmount, decision, decisionsApply })
  return { ...shown, strikeWas: shown.was != null }
}

test('P494: an amount the line manager changed', () => {
  const out: Record<string, unknown> = {}
  for (const decision of ['approved', 'pending', 'edited', 'declined'] as const)
    for (const [original, effective] of [[100, 100], [100, 80], [100, 0], [0, 0]])
      for (const managerHasSigned of [false, true])
        for (const applyLiveReview of [false, true]) out[`${decision} ${original} ${effective} ${managerHasSigned} ${applyLiveReview}`] = amountShown(original, effective, decision, managerHasSigned || applyLiveReview)
  keep('amounts', out)
  const totals: Record<string, unknown> = {}
  for (const managerHasSigned of [false, true])
    for (const [extras, submittedExtras] of [[100, 100], [80, 100], [100.01, 100], [0, 50]]) {
      const shown = timesheetTotalsShown({
        sheet: {
          expenseEntries: [{ id: 'e1', title: 'Fuel', amount: submittedExtras, managerDecision: 'edited', managerRevisedAmount: extras }],
          extraEntryReviews: { e1: { decision: extras === submittedExtras ? 'approved' : 'edited', revisedAmount: extras, reviewedAmount: submittedExtras } },
        },
        payrollLines: [],
        extrasMode: 'decided',
        managerHasSigned,
      })
      totals[`${extras} ${submittedExtras} ${managerHasSigned}`] = { label: shown.extrasLabel, amount: shown.extras, was: shown.extrasWas }
      assert.equal(shown.note, managerHasSigned && extras !== submittedExtras ? 'Includes line manager adjustments' : null)
    }
  keep('extras', totals)
})

// MARK: - The deliberate changes (owner decision 23 Dec)

test('the end date message, and nothing else, is new on the entry form', () => {
  const form = { kind: 'priceWork' as const, id: 'e1', title: '', details: '', jobNumber: 'J-1', amount: '10', dateKey: '2026-09-20', endDateKey: '', includeEndDate: true, agreedManagerName: '', evidence: [], timeZone: LONDON }
  assert.deepEqual(entryFromForm(form).errors, { jobNumber: null, amount: null, date: null, endDate: 'Choose an end date.', evidence: null })
  assert.equal(entryFromForm({ ...form, includeEndDate: false }).ready, true)
})

test('a price work or expense change takes the signature off the sheet the page goes on showing', () => {
  const { subject, users } = people.hasLineManager
  const before = drafts.signed
  const added = { ...before, expenseEntries: [...before.expenseEntries, { ...before.expenseEntries[0], id: 'e-new' }] }
  const next = draftAfterEntryChange(before, added, subject, users)
  assert.equal(next.operativeSignedAt, null)
  assert.equal(next.operativeSignedBookings, null)
  assert.equal(next.expenseEntries.length, before.expenseEntries.length + 1)
  // Decisions already made on the other entries stay for a line manager to finish.
  assert.deepEqual(next.expenseEntries.slice(0, -1), before.expenseEntries)
  assert.equal(draftAfterEntryChange(before, { ...before }, subject, users).operativeSignedAt, before.operativeSignedAt)
  assert.equal(draftAfterEntryChange(drafts.exported, { ...drafts.exported, expenseEntries: [] }, subject, users).operativeSignedAt, drafts.exported.operativeSignedAt)
  const own = draftAfterEntryChange(drafts.signedOff, { ...drafts.signedOff, expenseEntries: [] }, people.selfSigned.subject, people.selfSigned.users)
  assert.deepEqual([own.operativeSignedAt, own.managerSignedAt, own.weeklyReportOverride], [null, null, null])
})
