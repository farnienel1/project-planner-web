/**
 * Release B review: after a person changes an entry, the sheet on the screen and the one a reload reads must pay the same.
 * Web's own reader, the plan applied to the stored document as Firestore would, and the signed copy built from both.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DEFAULT_PAYROLL_POLICY } from '../settings/organizationSettings.ts'
import { allBookings, allManagerBookings, baseOperatives, lineManager, policyState, projects, rateHistory, roster, smallWorks, subjectWithManager, user } from './p232Golden.fixtures.ts'
import { collectTimesheetPayroll } from './timesheetPayrollCollector.ts'
import { applyWeeklyReportOverride } from './weeklyReportOverride.ts'
import { applySelfApprovalIfNoLineManager } from './timesheetApprovalPolicy.ts'
import { draftAfterEntryChange, entryFromForm, ownerSignedDraft, savesInFlight } from './timesheetOwnerSave.ts'
import { draftSignedBookingRecord } from './timesheetBookingChanges.ts'
import { draftTimesheetTotals } from './timesheetAdjustments.ts'
import { draftFromFirestoreMap } from './timesheetStorage.ts'
import { timesheetTotals } from '../canonical/timesheetTotals.ts'
import { timesheetDecisionsApply } from '../canonical/timesheetManagerChanges.ts'
import { timesheetSavePlan, TIMESHEET_SIGN_CHANGED_MESSAGE } from '../canonical/timesheetSavePlan.ts'
import type { TimesheetDraft } from './timesheetDraft.ts'
import { effectiveExpenseAmount, effectivePayrollAmount, isPayrollLineRemoved } from './timesheetAdjustments.ts'
import { invoiceLinesForTimesheet, invoiceLinesTotal } from './timesheetExport.ts'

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

const planOf = (stored: Row, loaded: TimesheetDraft, next: TimesheetDraft, extra: Row = {}) =>
  timesheetSavePlan({
    stored, loaded: loaded as unknown as Row, next: next as unknown as Row, writerUserId: 'u1', writerIsReviewer: false, subjectHasLineManager: true,
    organizationId: 'org', userId: 'u1', documentId: SHEET, timeZone: ZONE, period: { startDayKey: '2026-09-16', endDayKey: '2026-10-01' }, nowMs: at('2026-10-04T09:00:00Z'), refusalChecked: true, storedInstants: 'sdk', ...extra,
  })

test('1.167.0 P601: the page signs what it showed, and is refused when a decline or a booking came since', () => {
  const [person] = people.slice(1)
  const sign = (draft: TimesheetDraft, bookings = allBookings) =>
    ownerSignedDraft({ draft, name: 'Ada', signature: 'x', signedAt: new Date('2026-10-04T09:00:00Z'), lines, bookings, managerSiteBookings: allManagerBookings, timeZone: ZONE, subject: person.subject, users: person.users })
  const shown = (list = lines) => draftSignedBookingRecord({ lines: list, bookings: allBookings, managerSiteBookings: allManagerBookings, timeZone: ZONE })
  const stored: Row = { ...base, expenseEntries: [expense('e1', 160)], priceWorkEntries: [] }
  const loaded = read(stored)
  const signed = planOf(stored, loaded, sign(loaded), { bookingsShown: shown() })
  assert.deepEqual([signed.action, signed.refusal], ['update', null])
  const declined = { ...stored, expenseEntries: [expense('e1', 160, { managerDecision: 'declined' })], updatedAt: stamp(at('2026-10-03T09:00:00Z')) }
  assert.equal(planOf(declined, loaded, sign(loaded), { bookingsShown: shown() }).refusal, TIMESHEET_SIGN_CHANGED_MESSAGE)
  assert.equal(planOf(declined, read(declined), sign(read(declined)), { bookingsShown: shown() }).action, 'update')
  // A line paid less when they opened it.
  const line = lines.find((row) => row.amount > 0 && row.bookingId)!
  assert.equal(planOf(stored, loaded, sign(loaded), { bookingsShown: shown(lines.map((row) => (row === line ? { ...row, amount: row.amount - 10 } : row))) }).refusal, TIMESHEET_SIGN_CHANGED_MESSAGE)
  // An expense added on this page and saved, then Sign.
  const withNew = adds(loaded)
  const afterAdd = applied(stored, planOf(stored, loaded, withNew))
  assert.equal(planOf(afterAdd, read(afterAdd), sign(withNew), { bookingsShown: shown() }).action, 'update')
  assert.equal(planOf(afterAdd, loaded, sign(withNew), { bookingsShown: shown() }).action, 'update')
})

test('1.167.0 T10: the entry form on a declined expense: £0 on the page, in the totals, in the signed copy, and after a reload', () => {
  for (const person of people) {
    for (const [name, decision] of Object.entries({
      older: { expenseEntries: [expense('e1', 160, { managerDecision: 'declined' }), expense('e2', 7)] },
      newer: { expenseEntries: [expense('e1', 160), expense('e2', 7)], extraEntryReviews: { e1: { decision: 'declined', reviewedAmount: 160, reviewedByUserId: 'mgr1', reviewedAtMs: 1 } } },
    })) {
      const stored: Row = { ...base, ...decision }
      const form = entryFromForm({ kind: 'expense', id: 'e1', title: 'Parking, two days', details: '', jobNumber: 'J-1', amount: '150', dateKey: '2026-09-21', evidence: [file], timeZone: ZONE } as never).expense!
      const { next, after } = saved(stored, (draft) => ({ ...draft, expenseEntries: draft.expenseEntries.map((row) => (row.id === 'e1' ? form : row)) }), person)
      for (const draft of [next, read(after)]) {
        const [entry] = draft.expenseEntries
        assert.deepEqual([entry.title, entry.amount, entry.managerDecision, entry.managerRevisedAmount, effectiveExpenseAmount(entry, true)], ['Parking, two days', 150, 'pending', 0, 0], name)
        for (const decided of [true, false]) assert.equal(draftTimesheetTotals({ lines: [], draft, decided, timeZone: ZONE, timesheetDays: null }).expenses, 7, `${name}, ${decided}`)
        assert.deepEqual(signedCopy(draft, person).expenses.map((row) => [row[0], row[2]]), [['e1', 'declined'], ['e2', 'approved']], name)
      }
    }
  }
})

test('1.167.0 P601: a booking line declined or edited before signing: the page, the invoice and the signed copy say the same', () => {
  for (const person of people) {
    // The lines this person's signed copy is built from (the fixtures' administrator has fewer accounts).
    const onCopy = new Set(signedCopy(read(base), person).lines.map((row) => row[0]))
    const sheetLines = lines.filter((row) => onCopy.has(row.id))
    const [declined, edited] = sheetLines.filter((row) => row.amount > 0 && row.bookingId)
    const plain = draftTimesheetTotals({ lines: sheetLines, draft: read(base), decided: true, timeZone: ZONE, timesheetDays: null }).total
    const stored: Row = {
      ...base, payrollLineReviews: { [declined.id]: { decision: 'declined', revisedAmount: null }, [edited.id]: { decision: 'edited', revisedAmount: 50 } },
      expenseEntries: [expense('e1', 160)], extraEntryReviews: { e1: { decision: 'edited', revisedAmount: 50, reviewedAmount: 160, reviewedByUserId: 'mgr1', reviewedAtMs: 1 } },
    }
    // Before they sign, and once a self-signed person has with no signed copy stored.
    for (const extra of [{}, personSigned]) {
      const draft = read({ ...stored, ...extra })
      const page = draftTimesheetTotals({ lines: sheetLines, draft, decided: true, timeZone: ZONE, timesheetDays: null })
      const invoice = invoiceLinesTotal(invoiceLinesForTimesheet({ payroll: { lineItems: sheetLines } as never, draft, timeZone: ZONE, extrasMode: 'export', standardDayHours: 8 }))
      const copy = signedCopy(draft, person)
      const signed = [...copy.lines, ...copy.expenses].filter((row) => row[2] !== 'declined').reduce((sum, row) => sum + Number(row[1]), 0)
      assert.deepEqual([page.total, invoice].map((value) => value.toFixed(2)), [signed.toFixed(2), signed.toFixed(2)])
      assert.equal(page.total.toFixed(2), (plain - declined.amount - edited.amount + 50 + 50).toFixed(2))
      assert.deepEqual([isPayrollLineRemoved(declined, draft, true), effectivePayrollAmount(edited, draft, true)], [true, 50])
    }
  }
})

test('1.167.0: declined booking lines on a sheet with no signed copy: one figure everywhere, and an exported one keeps its own', () => {
  const person = people[0]
  const onCopy = new Set(signedCopy(read(base), person).lines.map((row) => row[0]))
  const sheetLines = lines.filter((row) => onCopy.has(row.id))
  const [declined, edited] = sheetLines.filter((row) => row.amount > 0 && row.bookingId)
  const stored: Row = {
    ...base, ...personSigned, payrollLineReviews: { [declined.id]: { decision: 'declined', revisedAmount: null }, [edited.id]: { decision: 'edited', revisedAmount: 50 } },
    expenseEntries: [expense('e1', 160), expense('e2', 40), expense('e3', 7)],
    extraEntryReviews: { e1: { decision: 'edited', revisedAmount: 50, reviewedAmount: 160, reviewedByUserId: 'mgr1', reviewedAtMs: 1 }, e2: { decision: 'declined', reviewedAmount: 40, reviewedByUserId: 'mgr1', reviewedAtMs: 1 } },
  }
  const labour = sheetLines.reduce((sum, row) => sum + row.amount, 0)
  // As the page, the list, the invoice, the exported PDF and the Weekly report ask (the page's and invoice's `decided`: below).
  const figures = (extra: Row, decided: boolean) => {
    const draft = draftFromFirestoreMap({ ...stored, ...extra }, { sheetDocId: extra.revision ? `${SHEET}_rev1` : SHEET, timeZone: ZONE, ownerUserIds: ['u1'] })
    const invoice = (extrasMode: 'raw' | 'export') => invoiceLinesTotal(invoiceLinesForTimesheet({ payroll: { lineItems: sheetLines } as never, draft, timeZone: ZONE, extrasMode, standardDayHours: 8 }))
    // The answer the page and its invoice read (1.171.0, P764).
    assert.equal(timesheetDecisionsApply({ ...draft, weeklyReportOverride: null }).inTotals, decided)
    assert.equal(timesheetDecisionsApply({ ...stored, ...extra }).inTotals, decided)
    const report = timesheetTotals({ sheet: { ...stored, ...extra }, payrollLines: sheetLines, extrasMode: 'decided', timeZone: ZONE }).total
    const totals = (asked: boolean) => draftTimesheetTotals({ lines: sheetLines, draft, decided: asked, timeZone: ZONE, timesheetDays: null }).total
    return { page: totals(decided), invoice: invoice(decided ? 'export' : 'raw'), list: totals(true), pdf: invoice('export'), report }
  }
  const rounded = (values: Record<string, number>) => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.toFixed(2)]))
  const all = (page: number, decided: number) => rounded({ page, invoice: page, list: decided, pdf: decided, report: decided })
  const revision = { revisionOf: SHEET, revision: 1, previousVersionId: SHEET }
  const agreed = labour - declined.amount - edited.amount + 50 + 50 + 7
  for (const extra of [{}, revision]) assert.deepEqual(rounded(figures(extra, true)), all(agreed, agreed))
  // Exported: what rulebook 1.166.0 gave for the same sheet. The page and its invoice showed every entry as entered.
  const exportedAt = stamp(at('2026-10-05T09:00:00Z'))
  assert.deepEqual(rounded(figures({ exportedAt }, false)), all(labour + 207, labour + 57))
  assert.deepEqual(rounded(figures({ ...revision, exportedAt }, true)), all(labour + 57, labour + 57))
  assert.deepEqual(rounded(figures({ ...managerSigned, exportedAt }, true)), all(agreed, agreed))
  const page = readFileSync(new URL('../../components/timesheets/TimesheetPeriodPage.tsx', import.meta.url), 'utf8')
  assert.match(page, /const shownSheet = \{ \.\.\.draft, weeklyReportOverride: figuresDraft\.weeklyReportOverride \}\n\s*const decisions = timesheetDecisionsApply\(shownSheet\)\n/)
  assert.match(page, /decided: timesheetDecisionsApply\(shownSheet, \{ viewerIsReviewer: mode === 'review' && viewerIsReviewer \}\)\.inTotals,\n/)
  assert.match(page, /extrasMode: decisions\.inTotals \? 'export' : 'raw',\n/)
  assert.match(page, /draft: figuresDraft,\n\s*decided: decisions\.inTotals,\n/)
})

test('1.167.0 P601: two quick edits, then Sign: the signature waits for both answers', async () => {
  const person = people[0]
  const amountOf = (amount: number) => (draft: TimesheetDraft): TimesheetDraft => ({ ...draft, expenseEntries: draft.expenseEntries.map((row) => ({ ...row, amount })) })
  const stored: Row = { ...base, expenseEntries: [expense('e1', 10)] }
  const loaded = read(stored)
  const [first, second] = [amountOf(20)(loaded), amountOf(30)(loaded)]
  const signed = ownerSignedDraft({ draft: second, name: 'Ada', signature: 'x', signedAt: new Date('2026-10-04T09:00:00Z'), lines, bookings: allBookings, managerSiteBookings: allManagerBookings, timeZone: ZONE, subject: person.subject, users: person.users })
  // Judged between the two answers it would be refused for the person's own edit.
  const afterFirst = applied(stored, planOf(stored, loaded, first))
  assert.equal(planOf(afterFirst, loaded, signed).refusal, TIMESHEET_SIGN_CHANGED_MESSAGE)
  const afterSecond = applied(afterFirst, planOf(afterFirst, loaded, second))
  assert.equal(planOf(afterSecond, second, signed).action, 'update')

  const saves = savesInFlight()
  const done: string[] = []
  let answer = (_: string) => {}
  let fail = (_: Error) => {}
  const one = saves.track(new Promise<string>((resolve) => (answer = resolve))).then((name) => done.push(name))
  const two = saves.track(new Promise<string>((_, reject) => (fail = reject))).catch((error: Error) => done.push(error.message))
  const sign = saves.answered().then(() => done.push('sign'))
  answer('first')
  await one
  assert.deepEqual(done, ['first'])
  fail(new Error('second'))
  await Promise.all([two, sign])
  assert.deepEqual(done, ['first', 'second', 'sign'])
  await saves.answered()
})

test('1.171.0: each save starts once the one before it has its answer, also when that one failed', async () => {
  const saves = savesInFlight()
  const done: string[] = []
  const answers: Array<() => void> = []
  const save = (name: string, fails = false) =>
    saves.inTurn(() => {
      done.push(`${name} starts`)
      return new Promise<string>((resolve, reject) => answers.push(() => (fails ? reject(new Error(name)) : resolve(name))))
    })
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  const one = save('approve', true).catch((error: Error) => done.push(`${error.message} failed`))
  const two = save('decline').then((name) => done.push(`${name} saved`))
  await settle()
  assert.deepEqual([done, saves.waiting()], [['approve starts'], true])
  answers[0]()
  await one
  await settle()
  assert.deepEqual(done, ['approve starts', 'approve failed', 'decline starts'])
  answers[1]()
  await two
  assert.deepEqual([done.at(-1), saves.waiting()], ['decline saved', false])

  // The page compares each save with the sheet as the one before it left it, and never with a copy read after the press.
  const page = readFileSync(new URL('../../components/timesheets/TimesheetPeriodPage.tsx', import.meta.url), 'utf8')
  assert.match(page, /const \[opened, storedId\] = \[sheetRead\.current, [^]*?saves\.inTurn\(async \(\) => \{[^]*?base: opened\.base,[^]*?opened\.base = saved\n/)
  assert.equal(page.match(/sheetRead\.current = \{ base: /g)?.length, 2)
  // One that failed while a later one waits is in that one: the page is not left waiting for another press, nor with the message.
  assert.match(page, /if \(!saves\.waiting\(\)\) localEdits\.current = true/)
  assert.match(page, /opened\.base = saved\n[^]*?const failed = saveError\.current\n\s*saveError\.current = null\n\s*if \(failed\) setError\(\(shown\) => \(shown === failed \? null : shown\)\)/)
  // Both that one and the signature after it failed: the change is still only here, and another device's never replaces it.
  assert.equal(page.match(/setDraft\(draft\)\n(?:\s*\/\/.*\n)?\s*if \(saveError\.current\) localEdits\.current = true\n/g)?.length, 2)
})

test('1.167.0 T10: a revision read by the page keeps what the exported sheet paid', () => {
  const review = { decision: 'declined', reviewedAmount: 90, reviewedByUserId: 'mgr1', reviewedAtMs: 1 }
  const stored: Row = { ...base, expenseEntries: [expense('e1', 160)], extraEntryReviews: { e1: review }, revisionOf: SHEET, revision: 1, previousVersionId: SHEET }
  const revision = draftFromFirestoreMap(stored, { sheetDocId: `${SHEET}_rev1`, timeZone: ZONE, ownerUserIds: ['u1'] })
  const total = (draft: TimesheetDraft, reviewing = false) => draftTimesheetTotals({ lines: [], draft, decided: true, reviewing, timeZone: ZONE, timesheetDays: null }).expenses
  assert.deepEqual([revision.revision, total(revision), total(revision, true)], [1, 160, 160])
  assert.equal(total(read({ ...stored, revisionOf: undefined, revision: undefined })), 0)
})

test('1.167.0 P601: the page passes the bookings it showed, and loads the sheet again when its signature is refused', () => {
  const page = readFileSync(new URL('../../components/timesheets/TimesheetPeriodPage.tsx', import.meta.url), 'utf8')
  assert.match(page, /await saves\.answered\(\)\n\s*await persist\(next, \{ action: 'ownerSign', bookingsReopened \}, signBookingsShown\.current\)/)
  assert.match(page, /err\.message === TIMESHEET_SIGN_CHANGED_MESSAGE\) \{[^}]*setSignOpen\(false\)[^}]*readSheetAgain\(\)/)
  // 1.171.0: a line manager's sign-off or decision that is refused the same way.
  assert.match(page, /err\.message === TIMESHEET_SIGN_CHANGED_MESSAGE\) \{[^}]*setManagerSignOpen\(false\)[^}]*readSheetAgain\(\)/)
  assert.match(page, /err\.message === TIMESHEET_REVIEW_CHANGED_MESSAGE\) readSheetAgain\(\)/)
  assert.match(page, /readSheetAgain = useCallback\(\(\) => \{[^}]*setLoadAttempt/)
  assert.match(readFileSync(new URL('./timesheetStorage.ts', import.meta.url), 'utf8'), /timesheetSavePlan\(\{[^}]*\bbookingsShown,/)
})
