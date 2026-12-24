/** Rulebook 1.167.0: signing the figures the person saw (P601) and a declined item they change (T10), as an app calls them (plain JSON). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as R from './bundleEntry.ts'
import type { TimesheetSavePlanInput } from './timesheetSavePlan.ts'

type Row = Record<string, unknown>
const json = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const SIGNED = Date.UTC(2026, 10, 30, 17)
const NOW = Date.UTC(2026, 11, 2, 10)
const DAY = Date.UTC(2026, 10, 17)
const file = { path: 'organizations/org/payeClaims/u1/u1_1.pdf', name: 'r.pdf', kind: 'file' }
const expense = (id: string, amount: number, extra: Row = {}): Row => ({ id, title: `Item ${id}`, details: '', jobNumber: 'J1', date: DAY, amount, evidence: [file], managerDecision: 'approved', managerRevisedAmount: null, ...extra })
const work = (id: string, amount: number, extra: Row = {}): Row => ({ id, title: `Work ${id}`, details: '', jobNumber: 'J1', agreedManagerName: 'Pat', startDate: DAY, endDate: null, amount, evidence: [], managerDecision: 'approved', managerRevisedAmount: null, ...extra })
const open: Row = { userId: 'u1', weekStartKey: '2026-11-16', weekEndKey: '2026-11-30', expenseEntries: [expense('E1', 160)], priceWorkEntries: [work('P1', 640)], managerNote: '', lateExtras: [] }
const booking = (id: string, extra: Row = {}): Row => ({ bookingId: id, collection: 'bookings', fingerprint: `${id}|FULL DAY`, personId: 'u1', place: 'job:j1', amountPence: 20000, ...extra })
const signature: Row = { operativeSignedAt: NOW, operativeSignedByName: 'Sam Lee', operativeSignatureImageBase64: 'img', operativeSignedBookings: [booking('b1'), booking('b2')], operativeSignedBookingsSignedAt: NOW, operativeSignedBookingsAtPending: true }
const review = (row: Row, decision: string, revisedAmount: number | null = null): Row => ({
  decision, revisedAmount, reviewedAmount: row.amount, reviewedByUserId: 'm1', reviewedAtMs: SIGNED,
  reviewedFingerprint: R.timesheetEntryFingerprint(row, 'agreedManagerName' in row ? 'priceWork' : 'expense'),
})
const read = (stored: Row): Row => json(R.timesheetLoadedSheet(json(stored), { documentId: 'timesheet_u1_1', timeZone: 'Europe/London', nowMs: NOW })) as unknown as Row
const list = (sheet: Row, key: string) => sheet[key] as Row[]
const plan = (partial: Partial<TimesheetSavePlanInput> & { stored: Row | null; next: Row }) =>
  R.timesheetSavePlan(json({
    loaded: null, writerUserId: 'u1', writerIsReviewer: false, subjectHasLineManager: true, organizationId: 'org', userId: 'u1', documentId: 'timesheet_u1_1',
    timeZone: 'Europe/London', period: { startDayKey: '2026-11-16', endDayKey: '2026-11-30' }, nowMs: NOW, ...partial,
  }) as TimesheetSavePlanInput)
/** Opened as `was`, signed with `on` done to it; `now` is stored when the signature arrives. */
const sign = (was: Row | null, now: Row | null, on: (sheet: Row) => Row = (sheet) => sheet, extra: Partial<TimesheetSavePlanInput> = {}) => {
  const loaded = was && read(was)
  return plan({ stored: now, loaded, next: { ...on(loaded ?? { ...open, expenseEntries: [], priceWorkEntries: [] }), ...signature }, ...extra })
}
const refused = (result: ReturnType<typeof plan>) => result.action === 'refused' && result.refusal === R.TIMESHEET_SIGN_CHANGED_MESSAGE
const signs = (result: ReturnType<typeof plan>) => result.action !== 'refused' && result.refusal === null

test('P601: a decision the person has not seen refuses their signature, and signing what is stored now goes through', () => {
  const declined = { ...open, extraEntryReviews: { E1: review(list(open, 'expenseEntries')[0], 'declined') } }
  const older = { ...open, expenseEntries: [expense('E1', 160, { managerDecision: 'declined' })] }
  for (const subjectHasLineManager of [true, false]) {
    for (const stored of [declined, older]) {
      const result = sign(open, stored, undefined, { subjectHasLineManager })
      assert.ok(refused(result))
      assert.deepEqual([result.update, result.deleteKeys], [{}, []])
      assert.equal(sign(stored, stored, undefined, { subjectHasLineManager }).update.operativeSignedAt, NOW)
    }
  }
  assert.equal(R.TIMESHEET_SIGN_CHANGED_MESSAGE, 'This timesheet changed after you opened it. Check the new figures, then sign.')
})

test('P601: everything they sign for counts', () => {
  const [parking] = list(open, 'expenseEntries')
  const late = { ...expense('L1', 25), kind: 'expense' }
  const changes: Record<string, Row> = {
    'a lower amount': { ...open, extraEntryReviews: { E1: review(parking, 'edited', 100) } },
    'price work changed': { ...open, priceWorkEntries: [work('P1', 600)] },
    'price work added': { ...open, priceWorkEntries: [work('P1', 640), work('P2', 10)] },
    'an expense removed': { ...open, expenseEntries: [] },
    'only its words': { ...open, expenseEntries: [{ ...parking, title: 'Something else' }] },
    'a late extra added': { ...open, lateExtras: [late] },
    'a labour line declined': { ...open, payrollLineReviews: { 'op-b1': { decision: 'declined', revisedAmount: null } } },
  }
  for (const [name, stored] of Object.entries(changes)) assert.ok(refused(sign(open, stored)), name)
  // A decision taken back counts the same way.
  assert.ok(refused(sign(changes['a lower amount'], open)))
  // Nothing was stored when they opened it; it has since been stored with an expense they have not seen.
  assert.ok(refused(sign(null, open)))
  assert.ok(signs(sign(null, { ...open, expenseEntries: [], priceWorkEntries: [], managerNote: 'Hello' })))
})

test('P601: what is no figure never refuses', () => {
  const still: Record<string, Row> = {
    'nothing changed': open,
    updatedAt: { ...open, updatedAt: NOW, updatedByUserId: 'm1' },
    'a note and a notice stamp': { ...open, managerNote: 'Please sign', reminderSentAt: NOW, payChangeNotice: { sentAt: NOW } },
    'approved as it stands': { ...open, extraEntryReviews: { E1: review(list(open, 'expenseEntries')[0], 'approved') } },
    'ids in another letter case, another order': { ...open, expenseEntries: [expense('e1', 160, { title: 'Item E1' })], priceWorkEntries: [work('p1', 640, { title: 'Work P1' })] },
  }
  for (const [name, stored] of Object.entries(still)) assert.ok(signs(sign(open, stored)), name)
  // An old sheet: entries with no id, date or decision, and none of the newer fields.
  const old = { weekStart: '2026-11-16', operativeSignedAt: null, expenseEntries: [{ title: 'Old expense', amount: '7' }], priceWorkEntries: [{ title: 'Old price work', amount: 90 }] }
  assert.ok(signs(sign(old, old)))
  // Also when the app names the document otherwise, so the ids made up for those entries are other ones.
  assert.ok(signs(sign(old, old, undefined, { documentId: 'timesheet_u1_2026-11-16' })))
  assert.ok(refused(sign(old, { ...old, expenseEntries: [{ title: 'Old expense', amount: '9' }] })))
})

test('P601: their own save just before Sign, one that waited offline, and a signature sent again all sign', () => {
  const added = (sheet: Row): Row => ({ ...sheet, expenseEntries: [...list(sheet, 'expenseEntries'), expense('E2', 12)], priceWorkEntries: list(sheet, 'priceWorkEntries').map((row) => ({ ...row, amount: 700 })) })
  // Added on the page, then signed in the same save; and saved on its own first, with a page still holding the older copy.
  assert.equal(list(sign(open, open, added).update, 'expenseEntries').length, 2)
  const saved = added(open)
  assert.ok(signs(sign(open, saved, added)))
  assert.ok(signs(sign(null, { ...saved, expenseEntries: [expense('E2', 12)], priceWorkEntries: [] }, (sheet) => ({ ...sheet, expenseEntries: [expense('E2', 12)] }))))
  // Someone else's change beside it is still caught.
  assert.ok(refused(sign(open, { ...saved, extraEntryReviews: { E1: review(list(open, 'expenseEntries')[0], 'declined') } }, added)))
  // The answer to the signature was lost: the stored sheet carries it already, and a decline made on it since is not theirs to refuse twice.
  const landed = { ...open, ...signature }
  assert.ok(signs(sign(open, landed)))
  assert.ok(signs(sign(open, { ...landed, extraEntryReviews: { E1: review(list(open, 'expenseEntries')[0], 'declined') } })))
  // A save that signs nothing is never refused by this, nor is a reviewer's.
  const noted = { ...read(open), managerNote: 'Two sites' }
  assert.ok(signs(plan({ stored: { ...open, priceWorkEntries: [work('P1', 600)] }, loaded: read(open), next: noted })))
})

test('P601: a booking that is not the one on the page refuses the signature', () => {
  const shown = [booking('b1'), booking('b2')]
  const withShown = (bookingsShown: Row[] | null) => sign(open, open, undefined, { bookingsShown: bookingsShown as never })
  for (const same of [shown, [...shown].reverse(), null]) assert.ok(signs(withShown(same)))
  assert.ok(refused(withShown([booking('b1')])))
  assert.ok(refused(withShown([...shown, booking('b3')])))
  assert.ok(refused(withShown([booking('b1', { fingerprint: 'b1|CUSTOM|08:00|12:00' }), booking('b2')])))
  assert.ok(refused(withShown([booking('b1', { amountPence: 18000 }), booking('b2')])))
  assert.ok(refused(withShown([booking('b1', { place: 'job:j2' }), booking('b2')])))
  // Also with nothing stored yet, and never for a value one side does not hold.
  assert.ok(refused(sign(null, null, undefined, { bookingsShown: [booking('b1')] as never })))
  assert.ok(signs(withShown([booking('b1', { amountPence: null, place: null }), booking('b2')])))
  assert.equal(R.signedTimesheetBookingRecordsDiffer([], shown), true)
  assert.equal(R.signedTimesheetBookingRecordsDiffer(undefined, shown), false)
})

// MARK: - T10

const HELD = { decision: 'pending', revisedAmount: 0 }
const paid = (stored: Row, managerHasSigned = false) => {
  const sheet = read({ ...stored, ...(managerHasSigned ? { managerSignedAt: NOW } : {}) })
  const total = (extrasMode: 'raw' | 'decided') => R.timesheetInvoiceRows({ sheet, payrollLines: [], extrasMode }).reduce((sum, row) => sum + row.amount, 0)
  return [total('raw'), total('decided')]
}
const apply = (stored: Row, result: ReturnType<typeof plan>): Row => {
  const after: Row = { ...stored }
  for (const [key, value] of Object.entries(result.update)) {
    const [field, id] = key.split('.')
    after[field] = id ? { ...(after[field] as Row), [id]: value } : value
  }
  for (const key of result.deleteKeys) delete after[key]
  return json(after)
}
const newer = (decision: string, revised: number | null = null): Row => ({ ...open, extraEntryReviews: { E1: review(list(open, 'expenseEntries')[0], decision, revised) } })
const olderSheet = (managerDecision: string, managerRevisedAmount: number | null = null): Row => ({ ...open, expenseEntries: [expense('E1', 160, { managerDecision, managerRevisedAmount })] })
const change = (on: Row) => (sheet: Row): Row => ({ ...sheet, expenseEntries: list(sheet, 'expenseEntries').map((row) => (row.id === 'E1' ? { ...row, ...on } : row)) })

test('T10: a declined item the person changes stays at 0 and waits for a review, on newer and older sheets', () => {
  for (const [name, stored] of Object.entries({ newer: newer('declined'), older: olderSheet('declined'), 'older, id only': { ...olderSheet('declined'), extraEntryReviews: {} } })) {
    for (const [what, on] of Object.entries({ amount: { amount: 150 }, title: { title: 'Parking at the site' }, receipt: { evidence: [file, { ...file, path: 'organizations/org/payeClaims/u1/u1_2.pdf' }] } })) {
      for (const subjectHasLineManager of [true, false]) {
        const label = `${name}, ${what}, ${subjectHasLineManager}`
        const loaded = read(stored)
        // Whatever the app puts in the decision: what web's form sends, or nothing.
        for (const sent of [{ managerDecision: 'pending', managerRevisedAmount: null }, { managerDecision: 'approved' }, {}]) {
          const result = plan({ stored, loaded, next: change({ ...on, ...sent })(loaded), subjectHasLineManager })
          assert.equal(result.action, 'update', label)
          const after = apply(stored, result)
          const [entry] = list(read(after), 'expenseEntries')
          assert.deepEqual([entry.managerDecision, entry.managerRevisedAmount], ['pending', 0], label)
          assert.equal(R.timesheetEntryDeclinedWaiting(entry), true, label)
          assert.deepEqual(paid(after), [640, 640], label)
        }
      }
    }
  }
})

test('T10: the copy an app goes on showing says the same as the plan', () => {
  for (const stored of [newer('declined'), olderSheet('declined')]) {
    for (const signed of [{}, signature]) {
      const loaded = read({ ...stored, ...signed })
      const next = R.timesheetOwnerEntriesNext({ before: loaded, sheet: change({ amount: 150, managerDecision: 'approved', managerRevisedAmount: null })(loaded), selfSigned: false })
      const [entry] = list(json(next.sheet), 'expenseEntries')
      assert.deepEqual([entry.managerDecision, entry.managerRevisedAmount], ['pending', 0])
      const after = apply({ ...stored, ...signed }, plan({ stored: { ...stored, ...signed }, loaded, next: json(next.sheet) }))
      assert.deepEqual(list(read(after), 'expenseEntries')[0].managerDecision, 'pending')
    }
  }
})

test('T10: only a declined item; a new, approved or cut one pays as before, and an untouched decline stays a decline', () => {
  const changedBy = (stored: Row, on: (sheet: Row) => Row) => apply(stored, plan({ stored, loaded: read(stored), next: on(read(stored)) }))
  const form = change({ amount: 150, managerDecision: 'pending', managerRevisedAmount: null })
  for (const stored of [newer('approved'), newer('edited', 100), olderSheet('approved'), olderSheet('edited', 100)]) assert.deepEqual(paid(changedBy(stored, form)), [790, 790])
  const added = (sheet: Row): Row => ({ ...sheet, expenseEntries: [...list(sheet, 'expenseEntries'), expense('E2', 12, { managerDecision: 'pending' })] })
  for (const stored of [newer('declined'), olderSheet('declined')]) {
    const after = changedBy(stored, added)
    assert.deepEqual(paid(after), [652, 652])
    assert.equal(list(read(after), 'expenseEntries')[0].managerDecision, 'declined')
  }
})

test('T10: a reviewer approves it, and the approved amount is paid', () => {
  for (const stored of [newer('declined'), olderSheet('declined')]) {
    for (const subjectHasLineManager of [true, false]) {
      const loaded = read({ ...stored, ...signature })
      const changed = apply({ ...stored, ...signature }, plan({ stored: { ...stored, ...signature }, loaded, next: change({ amount: 150 })(loaded), subjectHasLineManager }))
      const theirs = read({ ...changed, ...signature })
      const decide = (on: Row) => apply({ ...changed, ...signature }, plan({ stored: { ...changed, ...signature }, loaded: theirs, next: change(on)(theirs), writerUserId: 'm1', writerIsReviewer: true, subjectHasLineManager }))
      assert.deepEqual(paid(decide({ managerDecision: 'approved', managerRevisedAmount: null })), [790, 790])
      assert.deepEqual(paid(decide({ managerDecision: 'edited', managerRevisedAmount: 90 }))[1], 730)
      assert.deepEqual(paid(decide({ managerDecision: 'declined', managerRevisedAmount: null })), [640, 640])
      // Another decision of theirs leaves it waiting.
      const other = plan({ stored: { ...changed, ...signature }, loaded: theirs, next: { ...theirs, priceWorkEntries: list(theirs, 'priceWorkEntries').map((row) => ({ ...row, managerDecision: 'edited', managerRevisedAmount: 600 })) }, writerUserId: 'm1', writerIsReviewer: true, subjectHasLineManager })
      assert.deepEqual(paid(apply({ ...changed, ...signature }, other))[1], 600)
    }
  }
})

test('T10: the signed copy leaves it out, and one on a self-signed sheet takes an approval made later', () => {
  const held = { ...open, ...signature, extraEntryReviews: { E1: { ...review(list(open, 'expenseEntries')[0], 'declined'), reviewedFingerprint: 'before', reviewedAmount: 100 } } }
  const copy = (sheet: Row, selfSigned: boolean, refreshSignedMoney: boolean) =>
    R.timesheetSignedSnapshot({
      sheet: read(sheet), lines: [], approver: { userId: 'u1', name: 'Sam Lee' }, person: { id: 'u1', name: 'Sam Lee' }, approvedAtMs: NOW,
      selfSigned, policyState: null as never, timeZone: 'Europe/London', refreshSignedMoney,
    })?.override as { expenses: Row[] } | undefined
  assert.deepEqual([list(read(held), 'expenseEntries')[0].managerDecision, list(read(held), 'expenseEntries')[0].managerRevisedAmount], ['pending', 0])
  const signedCopy = copy(held, true, true)
  assert.deepEqual(signedCopy?.expenses.map((row) => row.decision), ['declined'])
  const approved = { ...held, weeklyReportOverride: json(signedCopy), extraEntryReviews: { E1: review(list(open, 'expenseEntries')[0], 'approved') } }
  assert.deepEqual(copy(approved, true, false)?.expenses.map((row) => [row.decision, row.amount]), [['approved', 160]])
  // Exported: the copy that went out stays.
  assert.deepEqual(copy({ ...approved, exportedAt: NOW }, true, false)?.expenses.map((row) => row.decision), ['declined'])
})

test('T10: a sheet already signed off or exported keeps its figures', () => {
  // Stored before 1.167.0: declined, changed (its review no longer matches), then signed off and paid.
  const [parking] = list(open, 'expenseEntries')
  const stale = { ...open, ...signature, extraEntryReviews: { E1: { ...review(parking, 'declined'), reviewedFingerprint: 'before', reviewedAmount: 100 } } }
  const amount = (sheet: Row) => R.timesheetInvoiceRows({ sheet: read(sheet), payrollLines: [], extrasMode: 'decided' }).filter((row) => row.kind === 'expense').reduce((sum, row) => sum + row.amount, 0)
  assert.equal(amount(stale), 0)
  assert.equal(amount({ ...stale, managerSignedAt: NOW }), 160)
  assert.equal(amount({ ...stale, exportedAt: NOW }), 160)
  const copy = { approvedAt: SIGNED, approvedByName: 'Sam Lee', selfSigned: true, lines: [], priceWork: [], expenses: [{ id: 'E1', title: 'Item E1', details: '', jobNumber: 'J1', dateMs: DAY, amount: 160, decision: 'approved' }] }
  assert.equal(amount({ ...stale, weeklyReportOverride: copy }), 160)
})

test('T10: what an exported sheet paid stays paid in its revision, and what it paid at 0 stays at 0', () => {
  const [parking] = list(open, 'expenseEntries')
  // Declined, then changed: the review no longer matches the entry. The entry says nothing itself (an older build saved the change).
  const stale = { ...open, ...signature, extraEntryReviews: { E1: { ...review(parking, 'declined'), reviewedFingerprint: 'before', reviewedAmount: 100 } } }
  const revisionOf = (exported: Row) => {
    const made = R.timesheetRevisionCreateFields({ previous: { documentId: 'timesheet_u1_1', data: { weekStart: DAY, ...exported } }, writerUserId: 'u1', writerIsSubject: true, liveLines: [] })!
    return { id: made.documentId, stored: json(made.fields) as Row }
  }
  const amounts = (id: string, stored: Row, extra: Row = {}) => {
    const loaded = json(R.timesheetLoadedSheet({ ...stored, ...extra }, { documentId: id, timeZone: 'Europe/London', nowMs: NOW })) as unknown as Row
    return [{ ...stored, ...extra }, loaded].map((sheet) => R.timesheetInvoiceRows({ sheet, payrollLines: [], extrasMode: 'decided' }).filter((row) => row.kind === 'expense').reduce((sum, row) => sum + row.amount, 0))
  }
  const paidCopy = { approvedAt: SIGNED, approvedByName: 'Sam Lee', selfSigned: true, lines: [], priceWork: [], expenses: [{ id: 'E1', title: 'Item E1', details: '', jobNumber: 'J1', dateMs: DAY, amount: 160, decision: 'approved' }] }
  // Exported with a signed copy that paid it, signed off by a line manager, and exported with neither.
  for (const exported of [{ ...stale, weeklyReportOverride: paidCopy, exportedAt: NOW }, { ...stale, managerSignedAt: SIGNED, managerSignedByUserId: 'm1', exportedAt: NOW }, { ...stale, exportedAt: NOW }]) {
    assert.deepEqual(amounts('timesheet_u1_1', exported), [160, 160])
    const { id, stored } = revisionOf(exported)
    assert.deepEqual(amounts(id, stored), [160, 160])
    // Signed, signed off and exported again it is the same, and so is the next revision.
    for (const later of [signature, { ...signature, managerSignedAt: NOW }, { ...signature, exportedAt: NOW }]) assert.deepEqual(amounts(id, stored, later), [160, 160])
    const again = R.timesheetRevisionCreateFields({ previous: { documentId: id, data: { ...stored, ...signature, exportedAt: NOW } as Row }, writerUserId: 'u1', writerIsSubject: true, liveLines: [] })!
    assert.deepEqual(amounts(again.documentId, json(again.fields)), [160, 160])
    // Declined again on the revision: 0. Its entries are closed to the person.
    assert.deepEqual(amounts(id, { ...stored, extraEntryReviews: { E1: review(parking, 'declined') } }), [0, 0])
    const loaded = read(stored)
    assert.equal(plan({ stored, loaded, next: change({ amount: 150 })(loaded), documentId: id }).refusal, R.TIMESHEET_REVISION_EXTRAS_MESSAGE)
  }

  // Signed by its own person at 0: their signature writes that into the entry, so the exported sheet and its revision say 0 too.
  // Also when they have a line manager: that one may be gone before anybody signs it off, and the sheet is exported as it is.
  const unsigned = { ...open, extraEntryReviews: stale.extraEntryReviews }
  const loaded = read(unsigned)
  for (const subjectHasLineManager of [false, true]) {
    const signed = plan({ stored: unsigned, loaded, next: { ...loaded, ...signature }, subjectHasLineManager })
    assert.deepEqual((signed.update.expenseEntries as Row[]).map((row) => [row.id, row.amount, row.managerDecision, row.managerRevisedAmount]), [['E1', 160, 'pending', 0]])
    assert.equal('priceWorkEntries' in signed.update, false)
    const theirsSigned = apply(unsigned, signed)
    const exported = { ...theirsSigned, weeklyReportOverride: { ...paidCopy, expenses: [{ ...paidCopy.expenses[0], amount: 0, decision: 'declined' }] }, exportedAt: NOW }
    const made = revisionOf(exported)
    assert.deepEqual([amounts('timesheet_u1_1', exported), amounts(made.id, made.stored)], [[0, 0], [0, 0]])
    // The person's own page of the exported sheet says 0 too, with a signed copy or without.
    for (const copy of [exported.weeklyReportOverride, null]) assert.equal(R.timesheetTotals({ sheet: { ...exported, weeklyReportOverride: copy }, payrollLines: [], extrasMode: 'raw' }).expenses, 0)
    // Signing the revision writes no entry: the security rules close them to the person.
    const theirs = read(made.stored)
    const signsRevision = plan({ stored: made.stored, loaded: theirs, next: { ...theirs, ...signature }, documentId: made.id, subjectHasLineManager })
    assert.deepEqual([signsRevision.refusal, 'expenseEntries' in signsRevision.update], [null, false])
    // A reviewer who approves it after that signature: paid, on the sheet and in its revision.
    const reviewed = { ...theirsSigned, extraEntryReviews: { E1: review((theirsSigned.expenseEntries as Row[])[0], 'approved') } }
    const paidLater = revisionOf({ ...reviewed, exportedAt: NOW })
    assert.deepEqual([amounts('timesheet_u1_1', reviewed), amounts(paidLater.id, paidLater.stored)], [[160, 160], [160, 160]])
    // With nothing declined a signature writes no entry.
    assert.equal('expenseEntries' in plan({ stored: open, loaded: read(open), next: { ...read(open), ...signature }, subjectHasLineManager }).update, false)
  }
})

test('T10: an entry a signed copy pays waits at 0 once the person changes it again', () => {
  const [parking] = list(open, 'expenseEntries')
  const stored = {
    ...open, ...signature, extraEntryReviews: { E1: { ...review(parking, 'declined'), reviewedFingerprint: 'before', reviewedAmount: 100 } },
    weeklyReportOverride: { approvedAt: SIGNED, approvedByName: 'Sam Lee', selfSigned: true, lines: [], priceWork: [], expenses: [{ id: 'E1', title: 'Item E1', details: '', jobNumber: 'J1', dateMs: DAY, amount: 160, decision: 'approved' }] },
  }
  const loaded = read(stored)
  const after = apply(stored, plan({ stored, loaded, next: change({ amount: 150 })(loaded), subjectHasLineManager: false }))
  assert.deepEqual([paid(stored)[1], paid(after)[1]], [160, 640])
})

test('T10: what is shown: £0 with the amount claimed struck, and the label', () => {
  assert.equal(R.TIMESHEET_ENTRY_DECLINED_WAITING_LABEL, 'Declined, changed since, waiting for review')
  assert.equal(R.timesheetEntryEffectiveAmount('pending', 0, 150), 0)
  assert.equal(R.timesheetEntryEffectiveAmount('pending', null, 150), 150)
  const shown = R.timesheetLineAmountShown({ amount: 150, paidAmount: 0, decision: 'pending', decisionsApply: true })
  assert.deepEqual([shown.amount, shown.was], [0, 150])
  assert.equal(R.timesheetEntryDeclinedWaiting({ managerDecision: 'pending', managerRevisedAmount: null }), false)
  assert.equal(R.timesheetEntryDeclinedWaiting(null), false)
})
