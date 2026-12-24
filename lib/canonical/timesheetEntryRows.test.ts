/** P763 (1.171.0): a timesheet save keeps what another device stored since the page read the sheet. P764: when decisions count. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  parseTimesheetEntries, parseTimesheetEntryReviews, parseTimesheetLateExtras, TIMESHEET_EXPORTED_EXTRAS_MESSAGE, TIMESHEET_REVIEW_CHANGED_MESSAGE, TIMESHEET_SIGN_CHANGED_MESSAGE, timesheetDecisionsApply, timesheetEmptyFields, timesheetEntryDecision,
  timesheetEntryEffectiveAmount, timesheetEntryRowsApplied, timesheetEntryRowsForSave, timesheetInvoiceRows, timesheetSavePlan,
} from '.'
import { at, BOSS, SAM, evidenceOf, lateFuel, page, samSigns, sheet, spent, timesheetEntryRowsCases, work } from './timesheetEntryRows.samples'

type Row = Record<string, unknown>
const plan = (input: Row) => timesheetSavePlan(JSON.parse(JSON.stringify(input)) as never)
const ids = (rows: unknown) => (rows as Row[]).map((row) => row.id)

test('P763: with nothing stored when the page opened, a save writes only what was filled in there', () => {
  const stored = sheet({ managerNote: 'Please check Tuesday', priceWorkEntries: [work('P1', 40)], expenseEntries: [spent('E1', 9)], lateExtras: [lateFuel('L1', 5)], ...samSigns })
  const note = plan({ ...SAM, stored, loaded: null, next: page({ managerNote: 'Mine' }) })
  assert.deepEqual([note.action, note.update, note.deleteKeys, note.signatureRemoved, note.changedElsewhere], ['update', { managerNote: 'Mine' }, [], false, true])
  const signs = plan({ ...SAM, stored: sheet({ managerNote: 'Please check Tuesday' }), loaded: null, next: page(samSigns) })
  assert.ok(!('managerNote' in signs.update) && signs.update.operativeSignedByName === 'Sam')
  // A line manager's page, the same way: nothing of the person's is cleared.
  const boss = plan({ ...BOSS, stored, loaded: null, next: page({ managerNote: 'Seen' }) })
  assert.deepEqual(boss.update, { managerNote: 'Seen' })
})

test('P763: an entry added there since stays, exactly as it is stored', () => {
  const there = { ...work('P2', 50), extra: 'kept', reviewFingerprint: 'x' }
  const input = { ...SAM, stored: sheet({ priceWorkEntries: [work('P1', 40), there] }), loaded: page({ priceWorkEntries: [work('P1', 40)] }) }
  const adds = plan({ ...input, next: page({ priceWorkEntries: [work('P1', 40), work('P3', 5)] }) })
  const rows = adds.update.priceWorkEntries as Row[]
  assert.deepEqual([ids(rows), rows[2], adds.changedElsewhere], [['P1', 'P3', 'P2'], there, true])
  assert.ok(adds.timestampFields.includes('priceWorkEntries.2.startDate'))
  // A note alone never writes the lists, and still says that the page is behind.
  const note = plan({ ...input, next: page({ managerNote: 'x', priceWorkEntries: [work('P1', 40)] }) })
  assert.deepEqual([note.update, note.changedElsewhere], [{ managerNote: 'x' }, true])
  // One deleted here goes; the one added there stays.
  assert.deepEqual(ids(plan({ ...input, next: page() }).update.priceWorkEntries), ['P2'])
})

test('P763: nothing changed elsewhere is never said to have changed, and writes as before', () => {
  const input = { ...SAM, stored: sheet({ priceWorkEntries: [work('P1', 40)] }), loaded: page({ priceWorkEntries: [work('P1', 40)] }) }
  const edit = plan({ ...input, next: page({ priceWorkEntries: [work('P1', 45)] }) })
  assert.deepEqual([ids(edit.update.priceWorkEntries), edit.changedElsewhere], [['P1'], undefined])
  assert.deepEqual(plan({ ...input, next: page() }).update.priceWorkEntries, [])
})

test('P763: a decision on an entry the person changed meanwhile leaves their amount, and it waits for a review', () => {
  const stored = sheet({ priceWorkEntries: [work('P1', 60)] })
  const loaded = page({ priceWorkEntries: [work('P1', 40)] })
  for (const [decision, amount] of [['approved', null], ['declined', 0]] as const) {
    const made = plan({ ...BOSS, stored, loaded, next: page({ priceWorkEntries: [work('P1', 40, { managerDecision: decision, managerRevisedAmount: amount })] }) })
    const [row] = made.update.priceWorkEntries as Row[]
    assert.equal(row.amount, 60)
    const after = { ...stored, priceWorkEntries: [row], extraEntryReviews: { P1: made.update['extraEntryReviews.P1'] } }
    const read = timesheetEntryDecision(after, row, 'priceWork')
    assert.deepEqual([read.decision, read.revisedAmount, read.source], ['pending', amount, 'stale-review'], decision)
  }
})

/** The stored sheet after a save, and what each entry on it then reads as and pays. */
const written = (stored: Row, made: ReturnType<typeof plan>): Row => {
  const out: Row = { ...stored }
  for (const [key, value] of Object.entries(made.update)) {
    const [head, ...rest] = key.split('.')
    if (rest.length === 0) out[head] = value
    else out[head] = { ...((out[head] ?? {}) as Row), [rest.join('.')]: value }
  }
  return out
}
const pays = (held: Row, id: string, list: 'priceWorkEntries' | 'expenseEntries' = 'priceWorkEntries') => {
  const row = (held[list] as Row[]).find((entry) => entry.id === id)!
  const read = timesheetEntryDecision(held, row, list === 'priceWorkEntries' ? 'priceWork' : 'expense')
  return [read.decision, timesheetEntryEffectiveAmount(read.decision, read.revisedAmount, Number(row.amount))]
}
/** The page as the reader gives it from what is stored. */
const opened = (held: Row) => {
  const read = parseTimesheetEntries(SAM.documentId, held, { timeZone: 'Europe/London', organizationId: 'ORG', ownerUserIds: ['SAM'] }) as unknown as Row
  return page({ ...held, ...read, extraEntryReviews: parseTimesheetEntryReviews(held), lateExtras: parseTimesheetLateExtras(SAM.documentId, held, { timeZone: 'Europe/London', organizationId: 'ORG', ownerUserIds: ['SAM'] }) })
}
const withRows = (sheetOf: Row, change: (rows: Row[]) => Row[]) => ({ ...sheetOf, priceWorkEntries: change((sheetOf.priceWorkEntries as Row[]).map((row) => ({ ...row }))) })
const decide = (id: string, managerDecision: string, managerRevisedAmount: number | null = null) => (rows: Row[]) => rows.map((row) => (row.id === id ? { ...row, managerDecision, managerRevisedAmount } : row))

test('P763 (review, MUST 1): a new amount decided on an amount the person changed since does not count: it waits, in either order', () => {
  const start = sheet({ priceWorkEntries: [work('P1', 100)] })
  const raise = (rows: Row[]) => rows.map((row) => ({ ...row, amount: 150 }))
  for (const amount of [60, 120]) {
    const before = opened(start)
    const raisedFirst = written(start, plan({ ...SAM, stored: start, loaded: before, next: withRows(before, raise) }))
    const after = written(raisedFirst, plan({ ...BOSS, stored: raisedFirst, loaded: before, next: withRows(before, decide('P1', 'edited', amount)) }))
    assert.deepEqual(pays(after, 'P1'), ['pending', 150], String(amount))
    const decidedFirst = written(start, plan({ ...BOSS, stored: start, loaded: before, next: withRows(before, decide('P1', 'edited', amount)) }))
    assert.deepEqual(pays(decidedFirst, 'P1'), ['edited', amount])
    const other = written(decidedFirst, plan({ ...SAM, stored: decidedFirst, loaded: before, next: withRows(before, raise) }))
    assert.deepEqual(pays(other, 'P1'), ['pending', 150])
  }
})

test('P763 (review, MUST 2): a decision another device made stays, in the entry and in its review', () => {
  const start = sheet({ priceWorkEntries: [work('P1', 100), work('P2', 50)], lateExtras: [lateFuel('L1', 9)] })
  const before = opened(start)
  // Nobody reviewed yet: an admin declines P1 and the late extra, then a manager whose page is older declines P2.
  const admin = { ...withRows(before, decide('P1', 'declined')), lateExtras: (before.lateExtras as unknown as Row[]).map((row) => ({ ...row, managerDecision: 'declined', managerRevisedAmount: null })) }
  const first = written(start, plan({ ...BOSS, writerUserId: 'ADMIN', stored: start, loaded: before, next: admin }))
  assert.deepEqual(pays(first, 'P1'), ['declined', 0])
  const made = plan({ ...BOSS, stored: first, loaded: before, next: withRows(before, decide('P2', 'declined')) })
  assert.deepEqual([Object.keys(made.update).filter((key) => key.startsWith('extraEntryReviews')), made.changedElsewhere], [['extraEntryReviews.P2'], true])
  const second = written(first, made)
  assert.deepEqual([pays(second, 'P1'), pays(second, 'P2')], [['declined', 0], ['declined', 0]])
  assert.equal(((second.extraEntryReviews as Row).L1 as Row).decision, 'declined')

  // A manager raises P1, or approves one they had cut; the person's older page then adds an entry.
  const adds = (from: Row, held: Row) => written(held, plan({ ...SAM, stored: held, loaded: from, next: withRows(from, (rows) => [...rows, work('P3', 5)]) }))
  const raised = written(start, plan({ ...BOSS, stored: start, loaded: before, next: withRows(before, decide('P1', 'edited', 120)) }))
  assert.deepEqual(pays(adds(before, raised), 'P1'), ['edited', 120])
  const cut = written(start, plan({ ...BOSS, stored: start, loaded: before, next: withRows(before, decide('P1', 'edited', 60)) }))
  const seen = opened(cut)
  const approved = written(cut, plan({ ...BOSS, stored: cut, loaded: seen, next: withRows(seen, decide('P1', 'approved')) }))
  assert.deepEqual([pays(approved, 'P1'), pays(adds(seen, approved), 'P1')], [['approved', 100], ['approved', 100]])
})

/** A signed-off sheet's copy with these late extras in it, as a reviewer's page makes it. */
const signedCopy = (...late: Row[]) => ({
  approvedAt: at(12), approvedByName: 'Al', approvedByUserId: 'BOSS', selfSigned: false, lines: [], priceWork: [],
  expenses: late.map(({ kind: _kind, ...row }) => ({ ...row, lateExtra: true })),
})
const lateDecisions = (held: Row) => (opened(held).lateExtras as unknown as Row[]).map((row) => [row.id, row.managerDecision])
const decideLate = (from: Row, id: string, managerDecision: string, copy?: Row) => ({
  ...from,
  lateExtras: (from.lateExtras as Row[]).map((row) => (row.id === id ? { ...row, managerDecision, managerRevisedAmount: null } : row)),
  ...(copy ? { weeklyReportOverride: copy } : {}),
})

test('P763 (re-check, MUST 1): a reviewer’s page never makes the signed copy from figures that are no longer the sheet’s', () => {
  const [one, two] = [lateFuel('X1', 30), lateFuel('X2', 31)]
  const signedOff = { ...samSigns, managerSignedAt: at(12), managerSignedByName: 'Al', managerSignedByUserId: 'BOSS', managerSignatureImageBase64: 'YWw=' }
  const start = sheet({ ...signedOff, priceWorkEntries: [work('P1', 100)], lateExtras: [one, two], weeklyReportOverride: signedCopy() })
  const before = opened(start)
  const save = (stored: Row, next: Row, loaded: Row = before) => plan({ ...BOSS, stored, loaded, next })
  const changed = (made: ReturnType<typeof plan>) => [made.action, made.refusal]
  // An admin approves X1; a page from before approves X2, and its copy has no X1.
  const first = written(start, save(start, decideLate(before, 'X1', 'approved', signedCopy(one))))
  assert.deepEqual(changed(save(first, decideLate(before, 'X2', 'approved', signedCopy(two)))), ['refused', TIMESHEET_REVIEW_CHANGED_MESSAGE])
  // Declining X1 on the older page would leave it in the copy that the admin's page made.
  assert.deepEqual(changed(save(first, decideLate(before, 'X1', 'declined'))), ['refused', TIMESHEET_REVIEW_CHANGED_MESSAGE])
  // Read again, it goes through, and both are paid.
  const fresh = opened(first)
  const second = written(first, save(first, decideLate(fresh, 'X2', 'approved', signedCopy(one, two)), fresh))
  assert.deepEqual([lateDecisions(second), ids((second.weeklyReportOverride as Row).expenses)], [[['X1', 'approved'], ['X2', 'approved']], ['X1', 'X2']])
  // The same one approved on both is no change; one the person deleted meanwhile is.
  assert.equal(save(first, decideLate(before, 'X1', 'approved', signedCopy(one))).refusal, null)
  assert.equal(save({ ...start, lateExtras: [two] }, decideLate(before, 'X1', 'approved', signedCopy(one))).refusal, TIMESHEET_REVIEW_CHANGED_MESSAGE)
  // A note alone, with the copy the page read, is never refused.
  const note = save(first, { ...before, managerNote: 'Seen' })
  assert.deepEqual([note.refusal, note.update.managerNote, 'weeklyReportOverride' in note.update, 'extraEntryReviews.X1' in note.update], [null, 'Seen', false, false])

  // An admin declines P1; a page from before signs the sheet off at £100.
  const open = sheet({ ...samSigns, priceWorkEntries: [work('P1', 100)] })
  const page0 = opened(open)
  const declined = written(open, save(open, withRows(page0, decide('P1', 'declined')), page0))
  assert.equal(save(declined, { ...page0, ...signedOff, weeklyReportOverride: signedCopy() }, page0).refusal, TIMESHEET_SIGN_CHANGED_MESSAGE)
  const seen = opened(declined)
  assert.equal(save(declined, { ...seen, ...signedOff, weeklyReportOverride: signedCopy() }, seen).refusal, null)
})

test('P763 (re-check, MUST 2): a decision on something that was waiting is one, so the last one saved counts', () => {
  const start = sheet({ ...samSigns, priceWorkEntries: [work('P1', 100)], lateExtras: [lateFuel('X1', 30)] })
  const before = opened(start)
  for (const [decision, amount] of [['declined', null], ['edited', 12]] as const) {
    const admin = { ...before, lateExtras: (before.lateExtras as unknown as Row[]).map((row) => ({ ...row, managerDecision: decision, managerRevisedAmount: amount })) }
    const first = written(start, plan({ ...BOSS, writerUserId: 'ADMIN', stored: start, loaded: before, next: admin }))
    assert.deepEqual(lateDecisions(first), [['X1', decision]])
    const second = written(first, plan({ ...BOSS, stored: first, loaded: before, next: decideLate(before, 'X1', 'approved') }))
    assert.deepEqual(lateDecisions(second), [['X1', 'approved']], decision)
  }
  // A signed entry that waits (the person changed it after its review), approved.
  const reviewed = written(start, plan({ ...BOSS, stored: start, loaded: before, next: withRows(before, decide('P1', 'edited', 60)) }))
  const waits = { ...reviewed, priceWorkEntries: [work('P1', 150)] }
  const shown = opened(waits)
  assert.deepEqual(pays(waits, 'P1'), ['pending', 150])
  const made = plan({ ...BOSS, stored: waits, loaded: shown, next: withRows(shown, decide('P1', 'approved')) })
  assert.deepEqual([made.action, pays(written(waits, made), 'P1')], ['update', ['approved', 150]])
})

test('P763 (second re-check): a decision is refused while a copy this page has not seen is what pays', () => {
  const line = (id: string, amount: number, over: Row = {}) => ({
    id, date: at(1), jobNumber: 'J100', projectName: 'Mill', locationKind: 'project', details: '', paidHours: 8, days: 1, amount,
    isPayeDay: false, isLeave: false, isOvertime: false, decision: 'approved', bookingId: id, ...over,
  })
  const copyOf = (lines: Row[], ...late: Row[]) => ({ ...signedCopy(...late), lines })
  const signedOff = { managerSignedAt: at(12), managerSignedByName: 'Al', managerSignedByUserId: 'ADMIN', managerSignatureImageBase64: 'YWw=' }
  const save = (stored: Row, loaded: Row, next: Row) => plan({ ...BOSS, stored, loaded, next })
  const review = (from: Row, id: string, decision: string, over: Row = {}) => ({ ...from, payrollLineReviews: { ...(from.payrollLineReviews as Row), [id]: { decision, revisedAmount: null } }, ...over })

  // The admin signs off with b1 in the copy; a page from before declines b1.
  const open = sheet({ ...samSigns, priceWorkEntries: [work('P1', 100)], lateExtras: [lateFuel('X1', 30)] })
  const before = opened(open)
  const signed = written(open, save(open, before, { ...before, ...signedOff, weeklyReportOverride: copyOf([line('b1', 120), line('b2', 120)]) }))
  const late = save(signed, before, review(before, 'b1', 'declined'))
  assert.deepEqual([late.action, late.refusal], ['refused', TIMESHEET_REVIEW_CHANGED_MESSAGE])
  // Read again, it is declined in the copy too. A tick changes nothing that is paid, so it is never refused.
  const seen = opened(signed)
  const made = save(signed, seen, review(seen, 'b1', 'declined', { weeklyReportOverride: copyOf([line('b2', 120)]) }))
  assert.deepEqual([made.refusal, ids((made.update.weeklyReportOverride as Row).lines)], [null, ['b2']])
  assert.equal(save(signed, before, review(before, 'b1', 'approved')).refusal, null)

  // A booking is cut and the admin signs off again; a page with the old copy approves a late extra.
  const again = { ...signed, weeklyReportOverride: copyOf([line('b1', 60), line('b2', 120)]) }
  assert.equal(save(again, seen, decideLate(seen, 'X1', 'approved', copyOf([line('b1', 120), line('b2', 120)], lateFuel('X1', 30)))).refusal, TIMESHEET_REVIEW_CHANGED_MESSAGE)
  // Written by a phone, or signed off again for the same money, it is the same copy.
  const same = { ...signed, weeklyReportOverride: { ...copyOf([line('b2', 120, { projectName: undefined }), line('B1', 120)]), approvedAt: at(13) } }
  assert.equal(save(same, seen, decideLate(seen, 'X1', 'approved', copyOf([line('b1', 120), line('b2', 120)], lateFuel('X1', 30)))).refusal, null)
})

test('P763 (third re-check): the iPhone, which gives no loaded sheet with a sign-off, may sign off again after a change', () => {
  const line = (id: string, amount: number) => ({ id, date: at(1), jobNumber: 'J100', projectName: 'Mill', locationKind: 'project', details: '', paidHours: 8, days: 1, amount, isPayeDay: false, isLeave: false, isOvertime: false, decision: 'approved', bookingId: id })
  const copyOf = (...lines: Row[]) => ({ ...signedCopy(), lines })
  const signedAt = (hour: number, by = 'BOSS') => ({ managerSignedAt: at(hour), managerSignedByName: 'Al', managerSignedByUserId: by, managerSignatureImageBase64: 'YWw=' })
  const stored = sheet({ ...samSigns, ...signedAt(12), priceWorkEntries: [work('P1', 100)], weeklyReportOverride: copyOf(line('b1', 120), line('b2', 120)) })
  const shown = opened(stored)
  const signs = (over: Row, held = stored) => plan({ ...BOSS, stored: held, loaded: null, next: { ...shown, ...signedAt(14), ...over }, refusalChecked: true })
  // A booking cut to half a day, one added, a labour line and price work declined since: each is signed off again.
  assert.equal(signs({ weeklyReportOverride: copyOf(line('b1', 60), line('b2', 120)) }).refusal, null)
  assert.equal(signs({ weeklyReportOverride: copyOf(line('b1', 120), line('b2', 120), line('b3', 120)) }).refusal, null)
  assert.equal(signs({ payrollLineReviews: { b1: { decision: 'declined', revisedAmount: null } }, weeklyReportOverride: copyOf(line('b2', 120)) }).refusal, null)
  assert.equal(signs({ ...withRows(shown, decide('P1', 'declined')), weeklyReportOverride: copyOf(line('b1', 120), line('b2', 120)) }).refusal, null)
  // Price work another device added since is still not signed off unseen.
  assert.equal(signs({ weeklyReportOverride: copyOf(line('b1', 60), line('b2', 120)) }, { ...stored, priceWorkEntries: [work('P1', 100), work('P2', 50)] }).refusal, TIMESHEET_SIGN_CHANGED_MESSAGE)
  // Nothing was stored when a page opened, and another device signed it off since: a labour line declined there is refused.
  const early = plan({ ...BOSS, stored, loaded: null, next: page({ payrollLineReviews: { b1: { decision: 'declined', revisedAmount: null } } }) })
  assert.equal(early.refusal, TIMESHEET_REVIEW_CHANGED_MESSAGE)
})

test('P763 (second re-check): a new amount counts on an entry with a file this page cannot show', () => {
  const hidden = { ...evidenceOf('P1')[0], path: 'organizations/ORG/payeClaims/FORMER/P1.jpg' }
  const stored = sheet({ priceWorkEntries: [work('P1', 100, { evidence: [hidden, ...evidenceOf('P1')] })] })
  const shown = opened(stored)
  assert.equal(((shown.priceWorkEntries as unknown as Row[])[0].evidence as Row[]).length, 1)
  const made = plan({ ...BOSS, stored, loaded: shown, next: withRows(shown, decide('P1', 'edited', 120)) })
  const held = written(stored, made)
  assert.deepEqual([pays(held, 'P1'), ((held.priceWorkEntries as Row[])[0].evidence as Row[]).length, made.changedElsewhere], [['edited', 120], 2, undefined])
})

test('P763 (review): what no reader shows is kept and is never said to have changed', () => {
  const [mine] = evidenceOf('P1')
  const hidden = { ...mine, path: 'organizations/ORG/payeClaims/SOMEBODY/x.jpg', name: 'x.jpg' }
  const stored = sheet({ priceWorkEntries: [work('P1', 40, { evidence: [mine, hidden] })] })
  const before = opened(stored)
  assert.equal(((before.priceWorkEntries as unknown as Row[])[0].evidence as Row[]).length, 1)
  const note = plan({ ...SAM, stored, loaded: before, next: { ...before, managerNote: 'x' } })
  assert.deepEqual([note.update, note.changedElsewhere], [{ managerNote: 'x' }, undefined])
  const edit = plan({ ...SAM, stored, loaded: before, next: withRows(before, (rows) => rows.map((row) => ({ ...row, amount: 45 }))) })
  assert.equal(((edit.update.priceWorkEntries as Row[])[0].evidence as Row[]).length, 2)

  // Late extras: a second row with the same id, and one with no title.
  const late = [lateFuel('L1', 9), { ...lateFuel('l1', 9), amount: 12 }, { ...lateFuel('L3', 5), title: ' ' }]
  const signed = sheet({ ...samSigns, managerSignedAt: at(12), lateExtras: late })
  for (const storedInstants of ['json', 'sdk'] as const) {
    const made = timesheetSavePlan({ ...SAM, stored: signed, loaded: null, next: page({ managerNote: 'Mine', lateExtras: [] }), storedInstants } as never)
    const rows = (made.update.lateExtras ?? signed.lateExtras) as Row[]
    assert.deepEqual([ids(rows), rows.map((row) => row.amount)], [['L1', 'l1', 'L3'], [9, 12, 5]], storedInstants)
  }
})

test('P763 (review): a page that read nothing is told that the sheet has been exported', () => {
  const stored = sheet({ priceWorkEntries: [work('P1', 40)], exportedAt: at(18) })
  const note = plan({ ...SAM, stored, loaded: null, next: page({ managerNote: 'Mine' }) })
  assert.deepEqual([note.action, note.refusal], ['refused', TIMESHEET_EXPORTED_EXTRAS_MESSAGE])
})

test('P763: the plan of rows gives the rows', () => {
  const cases = timesheetEntryRowsCases().filter((entry) => entry.function === 'timesheetEntryRowsForSave')
  const rowsOf = (name: string) => {
    const { input } = cases.find((entry) => entry.name.startsWith(name))! as { input: { stored: Row[]; loaded: Row[]; next: Row[] } }
    return timesheetEntryRowsApplied(timesheetEntryRowsForSave(input), input)
  }
  const files = (row: Row) => (row.evidence as Row[]).map((file) => file.name)
  assert.deepEqual(files(rowsOf('a file added on both')[0]), ['P1.jpg', 'here.jpg', 'there.jpg'])
  assert.deepEqual(files(rowsOf('a file taken off here')[0]), ['there.jpg'])
  const [both] = rowsOf('its amount changed here, its title elsewhere')
  assert.deepEqual([both.id, both.amount, both.title], ['P1', 45, 'New title'])
  assert.deepEqual(timesheetEmptyFields({ a: null, b: '', c: [], d: {}, e: 0, f: false }), ['a', 'b', 'c', 'd'])
})

test('P764: the lines’ answer is the one the invoice rows use, on every kind of sheet', () => {
  const line = { id: 'l1', amount: 100, dayKey: '2026-12-02', title: 'Day', hours: 8 }
  for (const entry of timesheetEntryRowsCases().filter((row) => row.function === 'timesheetDecisionsApply' && row.input && !(row.input as Row).weeklyReportOverride)) {
    const held = { ...(entry.input as Row), payrollLineReviews: { l1: { decision: 'edited', revisedAmount: 70 } } }
    const [row] = timesheetInvoiceRows({ sheet: held, payrollLines: [line] as never, extrasMode: 'decided' })
    assert.equal(row.amount, timesheetDecisionsApply(held).onLines ? 70 : 100, entry.name)
  }
})
