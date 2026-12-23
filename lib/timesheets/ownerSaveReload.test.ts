/**
 * Release B review: after a person changes an entry, the sheet on the screen and the one a reload reads must pay the same.
 * Web's own reader, the plan applied to the stored document as Firestore would, and the signed copy built from both.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_PAYROLL_POLICY } from '../settings/organizationSettings.ts'
import { allBookings, allManagerBookings, baseOperatives, lineManager, policyState, projects, rateHistory, roster, smallWorks, subjectWithManager, user } from './p232Golden.fixtures.ts'
import { collectTimesheetPayroll } from './timesheetPayrollCollector.ts'
import { applyWeeklyReportOverride } from './weeklyReportOverride.ts'
import { applySelfApprovalIfNoLineManager } from './timesheetApprovalPolicy.ts'
import { draftAfterEntryChange, ownerSignedDraft } from './timesheetOwnerSave.ts'
import { draftFromFirestoreMap } from './timesheetStorage.ts'
import { timesheetSavePlan } from '../canonical/timesheetSavePlan.ts'
import type { TimesheetDraft } from './timesheetDraft.ts'

type Row = Record<string, unknown>
const ZONE = 'Europe/London'
const START = new Date('2026-09-15T23:00:00Z')
const END = new Date('2026-09-30T23:00:00Z')
const SHEET = 'timesheet_u1_1789513200'
const at = (iso: string) => Date.parse(iso)
const stamp = (ms: number) => ({ seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1e6, toMillis: () => ms, toDate: () => new Date(ms) })
const superAdmin = user({ id: 'u1', role: 'admin', isSuperAdmin: true, formerUserIds: ['u-former'], permissions: { ...user({ id: 'x' }).permissions, adminAccess: true, operativeMode: false } })
const people = [{ subject: superAdmin, users: [superAdmin], selfSigned: true }, { subject: subjectWithManager, users: roster, selfSigned: false }]
const booked = { bookings: allBookings, managerSiteBookings: allManagerBookings, operatives: baseOperatives, projects, smallWorks, timeZone: ZONE }
const lines = collectTimesheetPayroll({ user: subjectWithManager, ...booked, periodStart: START, periodEnd: END, payrollPolicy: DEFAULT_PAYROLL_POLICY, payrollPolicyState: policyState, history: rateHistory, aliasUserIds: ['u1', 'U-ALIAS'] }).lineItems

/** The plan written onto the stored document, as `updateDoc` does. */
function applied(stored: Row, plan: ReturnType<typeof timesheetSavePlan>): Row {
  const out: Row = { ...stored }
  const update = structuredClone(plan.update)
  for (const path of plan.timestampFields) {
    const keys = path.split('.')
    let row = update as Row
    for (const key of keys.slice(0, -1)) row = row[key] as Row
    row[keys.at(-1)!] = stamp(row[keys.at(-1)!] as number)
  }
  for (const [key, value] of Object.entries(update)) out[key] = value
  for (const key of plan.deleteKeys) delete out[key]
  return out
}
const read = (stored: Row) => draftFromFirestoreMap(stored, { sheetDocId: SHEET, timeZone: ZONE, ownerUserIds: ['u1'] })

function saved(stored: Row, change: (draft: TimesheetDraft) => TimesheetDraft, person: (typeof people)[number]) {
  const base = read(stored)
  const shown = applySelfApprovalIfNoLineManager(base, person.subject, person.users)
  const next = draftAfterEntryChange(shown, change(shown), person.subject, person.users)
  const plan = timesheetSavePlan({
    stored, loaded: base as unknown as Row, next: next as unknown as Row, writerUserId: 'u1', writerIsReviewer: false, subjectHasLineManager: !person.selfSigned,
    organizationId: 'org', userId: 'u1', documentId: SHEET, timeZone: ZONE, period: { startDayKey: '2026-09-16', endDayKey: '2026-10-01' }, nowMs: at('2026-10-03T10:00:00Z'), refusalChecked: true, storedInstants: 'sdk',
  })
  return { next, plan, after: applied(stored, plan) }
}
/** What the copy built at the person's signature pays, line by line. */
function signedCopy(draft: TimesheetDraft, person: (typeof people)[number]) {
  const signed = ownerSignedDraft({ draft, name: 'Ada', signature: 'x', signedAt: new Date('2026-10-04T09:00:00Z'), lines, bookings: allBookings, managerSiteBookings: allManagerBookings, timeZone: ZONE, subject: person.subject, users: person.users })
  // A line manager then signs it off: the copy of the person who has one.
  const sheet = person.selfSigned ? signed : { ...signed, managerSignedAt: new Date('2026-10-05T09:00:00Z'), managerSignedByName: 'Pat', managerSignedByUserId: 'mgr1', managerSignatureImageBase64: 'x' }
  const copy = applyWeeklyReportOverride({ draft: sheet, signing: { action: person.selfSigned ? 'ownerSign' : 'counterSign', bookingsReopened: true }, user: person.subject, users: person.users, viewer: person.selfSigned ? person.subject : lineManager, weekStart: START, weekEnd: END, ...booked, history: rateHistory, payrollPolicy: DEFAULT_PAYROLL_POLICY, payrollPolicyState: policyState }).weeklyReportOverride
  const rows = (list: ReadonlyArray<{ id?: string; amount?: number; decision?: string }> | undefined) => (list ?? []).map((row) => [row.id, row.amount, row.decision]).sort()
  return { lines: rows(copy?.lines as never), priceWork: rows(copy?.priceWork as never), expenses: rows(copy?.expenses as never) }
}

const file = { path: 'organizations/org/payeClaims/u1/u1_1.pdf', name: 'r.pdf', kind: 'file' }
const expense = (id: string, amount: number, extra: Row = {}): Row => ({ id, title: `Expense ${id}`, details: '', jobNumber: 'J-1', date: stamp(at('2026-09-20T23:00:00Z')), amount, evidence: [file], ...extra })
const base: Row = { userId: 'u1', weekStart: stamp(START.getTime()), weekEnd: stamp(END.getTime()), weekStartKey: '2026-09-16', weekEndKey: '2026-10-01', expenseEntries: [], priceWorkEntries: [], managerNote: '' }
const personSigned: Row = { operativeSignedAt: stamp(at('2026-10-01T09:00:00Z')), operativeSignedByName: 'Ada', operativeSignatureImageBase64: 'img' }
const managerSigned: Row = { managerSignedAt: stamp(at('2026-10-02T09:00:00Z')), managerSignedByName: 'Pat Lee', managerSignedByUserId: 'mgr1', managerSignatureImageBase64: 'lm', approvedAt: stamp(at('2026-10-02T09:00:00Z')), approvedByName: 'Pat Lee' }
const adds = (draft: TimesheetDraft): TimesheetDraft => ({ ...draft, expenseEntries: [...draft.expenseEntries, { ...draft.expenseEntries[0], id: 'e-new', title: 'New', details: '', jobNumber: 'J-1', date: new Date('2026-09-21T23:00:00Z'), amount: 5, evidence: [file] as never, managerDecision: 'approved', managerRevisedAmount: null }] })

test('a declined labour line and an entry declined inside itself stay declined after another entry changes, here and after a reload', () => {
  const line = lines.find((row) => row.amount > 0)!
  const stored: Row = {
    ...base, ...personSigned, ...managerSigned, payrollLineReviews: { [line.id]: { decision: 'declined', revisedAmount: null } },
    // An older sheet: no review map, the decision inside the entry.
    expenseEntries: [expense('e1', 12, { managerDecision: 'declined', managerRevisedAmount: null })],
  }
  const { next, plan, after } = saved(stored, adds, people[0])
  assert.equal(plan.action, 'update')
  const [here, reloaded] = [signedCopy(next, people[0]), signedCopy(read(after), people[0])]
  assert.deepEqual(here, reloaded)
  const pays = (rows: unknown[][], id: string) => rows.filter((row) => row[0] === id && row[2] !== 'declined').reduce((sum, row) => sum + Number(row[1]), 0)
  assert.equal(pays(here.lines, line.id), 0)
  assert.equal(pays(here.expenses, 'e1'), 0)
  assert.equal(pays(here.expenses, 'e-new'), 5)
})

test('random sheets: the copy signed on this screen is the copy signed after a reload', () => {
  let seed = 20261223
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  const one = <T,>(options: ReadonlyArray<T>): T => options[Math.floor(random() * options.length)]
  const review = (): Row => one([{ decision: 'declined', revisedAmount: null }, { decision: 'edited', revisedAmount: 7 }, { decision: 'approved', revisedAmount: null }])
  const inline = (): Row => one([{}, { managerDecision: 'declined', managerRevisedAmount: null }, { managerDecision: 'edited', managerRevisedAmount: 3 }, { managerDecision: 'edited', managerRevisedAmount: 90 }, { managerDecision: 'approved' }])
  let changed = 0
  let declines = 0
  for (let index = 0; index < 400; index += 1) {
    const person = one(people)
    const expenses = Array.from({ length: Math.floor(random() * 4) }, (_, n) => expense(`e${n}`, 10 + n, inline()))
    const work = Array.from({ length: Math.floor(random() * 3) }, (_, n) => ({ ...expense(`p${n}`, 40 + n, inline()), agreedManagerName: 'Pat', startDate: stamp(at('2026-09-17T23:00:00Z')), endDate: null }))
    const reviews = Object.fromEntries(lines.filter(() => random() < 0.3).map((line) => [line.id, review()]))
    declines += Object.keys(reviews).length
    const stored: Row = {
      ...base, ...personSigned, expenseEntries: expenses, priceWorkEntries: work, payrollLineReviews: reviews,
      ...(person.selfSigned && random() < 0.7 ? managerSigned : {}),
      ...(random() < 0.5 ? { extraEntryReviews: Object.fromEntries(expenses.map((row) => [row.id as string, { ...review(), reviewedAmount: row.amount, reviewedByUserId: 'mgr1', reviewedAtMs: 1 }])) } : {}),
      ...(random() < 0.3 ? { weeklyReportOverride: { approvedAt: managerSigned.approvedAt, approvedByName: 'Pat', lines: [], priceWork: [], expenses: [] } } : {}),
    }
    const change = one([adds, (draft: TimesheetDraft) => ({ ...draft, expenseEntries: draft.expenseEntries.slice(1) }), (draft: TimesheetDraft) => ({ ...draft, priceWorkEntries: draft.priceWorkEntries.map((row) => ({ ...row, amount: row.amount + 1 })) })])
    const { next, plan, after } = saved(stored, change, person)
    if (plan.action !== 'update') continue
    changed += 1
    assert.equal(plan.signatureRemoved, true, `sheet ${index}`)
    const again = read(after)
    assert.deepEqual([again.operativeSignedAt ?? null, again.managerSignedAt ?? null, again.weeklyReportOverride ?? null], [next.operativeSignedAt ?? null, next.managerSignedAt ?? null, next.weeklyReportOverride ?? null], `sheet ${index}`)
    assert.deepEqual(signedCopy(next, person), signedCopy(again, person), `sheet ${index}`)
  }
  assert.ok(changed > 250 && declines > 100, `${changed} changed, ${declines} line reviews`)
})
