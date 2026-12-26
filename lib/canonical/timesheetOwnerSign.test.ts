/** Release B (P490–P494): signing your own timesheet, the entry form and the line manager's changes, as an app calls them (plain JSON). */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as R from './bundleEntry.ts'
import type { TimesheetSavePlanInput } from './timesheetSavePlan.ts'

const json = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const SIGNED = Date.UTC(2026, 10, 30, 17)
const LM = Date.UTC(2026, 11, 1, 9)
const NOW = Date.UTC(2026, 11, 2, 10)
const file = { path: 'organizations/org/payeClaims/u1/u1_1.pdf', name: 'r.pdf', kind: 'file' }
const parking = { id: 'E1', title: 'Parking', details: '', jobNumber: '', date: Date.UTC(2026, 10, 17), amount: 12, evidence: [file], managerDecision: 'declined', managerRevisedAmount: null }
const fuel = { ...parking, id: 'E2', title: 'Fuel', managerDecision: 'approved' }
const open = { userId: 'u1', weekStartKey: '2026-11-16', weekEndKey: '2026-11-30', expenseEntries: [parking], priceWorkEntries: [], managerNote: '', lateExtras: [] }
const person = { operativeSignedAt: SIGNED, operativeSignedByName: 'Sam Lee', operativeSignatureImageBase64: 'img', operativeSignedBookings: [{ bookingId: 'b1' }], operativeSignedBookingsAt: SIGNED, operativeSignedBookingsSignedAt: SIGNED }
const signedOff = { managerSignedAt: LM, managerSignedByName: 'Pat', managerSignedByUserId: 'm1', managerSignatureImageBase64: 'lm', approvedAt: LM, approvedByName: 'Pat', weeklyReportOverride: { lines: [{ id: 'l1' }] } }

test('timesheetOwnerSignNext: the signature, the bookings signed, and the server time left for the write', () => {
  const next = json(R.timesheetOwnerSignNext({
    sheet: open, signedAtMs: NOW, signedByName: 'Sam Lee', signatureImageBase64: 'new', selfSigned: false,
    liveLines: [{ id: 'op-b1', bookingId: 'b1', bookingCollection: 'bookings', bookingFingerprint: 'fp', amount: 100 }],
    liveBookings: [{ bookingId: 'b1', dayKey: '2026-11-16', collection: 'bookings', personId: 'u1', projectId: 'j1' }],
  })) as Record<string, unknown>
  assert.equal(next.operativeSignedAt, NOW)
  assert.equal(next.operativeSignedBookingsSignedAt, NOW)
  assert.equal(next.operativeSignedBookingsAt, null)
  assert.equal(next.operativeSignedBookingsAtPending, true)
  assert.deepEqual((next.operativeSignedBookings as Array<Record<string, unknown>>).map((row) => [row.bookingId, row.personId, row.amountPence]), [['b1', 'u1', 10000]])
  const plan = R.timesheetSavePlan(input({ stored: open, next }))
  assert.ok(plan.serverTimestampFields.includes('operativeSignedBookingsAt'))
  assert.equal(plan.update.operativeSignedAt, NOW)
})

test('timesheetOwnerSignNext: an earlier line manager\'s signature goes only for a self-signed person', () => {
  const sign = (selfSigned: boolean) =>
    R.timesheetOwnerSignNext({ sheet: { ...open, ...signedOff }, signedAtMs: NOW, signedByName: 'Sam', signatureImageBase64: 'x', liveLines: [], selfSigned }) as Record<string, unknown>
  const own = sign(true)
  for (const key of R.TIMESHEET_LINE_MANAGER_SIGNATURE_FIELDS) assert.equal(own[key], null, key)
  const counter = sign(false)
  assert.equal(counter.managerSignedAt, LM)
  assert.equal(counter.approvedByName, 'Pat')
})

test('timesheetSnapshotStep: only a completing signature rebuilds the copy or takes the money again', () => {
  const step = (action: 'save' | 'ownerSign' | 'counterSign', selfSigned: boolean, bookingsReopened = true) =>
    R.timesheetSnapshotStep({ sheet: { ...open, ...person, ...signedOff }, action, selfSigned, bookingsReopened })
  assert.deepEqual(step('save', false), { collectLines: false, rebuildSnapshot: false, refreshSignedMoney: false })
  assert.deepEqual(step('ownerSign', false), { collectLines: false, rebuildSnapshot: false, refreshSignedMoney: false })
  assert.deepEqual(step('ownerSign', true), { collectLines: true, rebuildSnapshot: true, refreshSignedMoney: true })
  assert.deepEqual(step('counterSign', false), { collectLines: true, rebuildSnapshot: true, refreshSignedMoney: true })
  assert.deepEqual(step('counterSign', false, false), { collectLines: false, rebuildSnapshot: false, refreshSignedMoney: true })
  const unsigned = R.timesheetSnapshotStep({ sheet: open, action: 'save', selfSigned: false, bookingsReopened: false })
  assert.equal(unsigned.collectLines, false)
})

test('timesheetClearedSignatures: every signature, the approval and the signed copy; the line manager\'s decisions stay', () => {
  const payrollLineReviews = { 'op-b1': { decision: 'declined', revisedAmount: null } }
  const next = json(R.timesheetClearedSignatures({ ...open, ...person, ...signedOff, payrollLineReviews, extraEntryReviews: { E1: { decision: 'declined' } } })) as Record<string, unknown>
  for (const key of [...R.TIMESHEET_PERSON_SIGNATURE_FIELDS, ...R.TIMESHEET_LINE_MANAGER_SIGNATURE_FIELDS, 'weeklyReportOverride', 'exportedAt']) assert.equal(next[key], null, key)
  // Review of release B: no owner's save may write any of these, so clearing them here paid a declined line until the next read.
  assert.deepEqual(next.payrollLineReviews, payrollLineReviews)
  assert.deepEqual(next.expenseEntries, open.expenseEntries)
  assert.deepEqual(next.extraEntryReviews, { E1: { decision: 'declined' } })
  // An older sheet with no review map: a decline or a cut inside the entry stays, a raise counted only beside the sign-off.
  const inline = (managerDecision: string, managerRevisedAmount: number | null) => {
    const cleared = R.timesheetClearedSignatures({ ...open, ...person, ...signedOff, expenseEntries: [{ ...parking, managerDecision, managerRevisedAmount }] }) as Record<string, unknown>
    const [entry] = cleared.expenseEntries as Array<Record<string, unknown>>
    return [entry.managerDecision, entry.managerRevisedAmount]
  }
  assert.deepEqual([inline('declined', null), inline('edited', 5), inline('edited', 90)], [['declined', null], ['edited', 5], ['approved', null]])
})

// MARK: - What the save writes

function input(partial: Partial<TimesheetSavePlanInput> & { stored: Record<string, unknown> | null; next: Record<string, unknown> }): TimesheetSavePlanInput {
  return json({
    loaded: partial.stored, writerUserId: 'u1', writerIsReviewer: false, subjectHasLineManager: true, organizationId: 'org', userId: 'u1', documentId: 'timesheet_u1_1',
    timeZone: 'Europe/London', period: { startDayKey: '2026-11-16', endDayKey: '2026-11-30' }, nowMs: NOW, ...partial,
  }) as TimesheetSavePlanInput
}
const withFuel = (sheet: Record<string, unknown>) => ({ ...sheet, expenseEntries: [parking, fuel] })
const written = (plan: ReturnType<typeof R.timesheetSavePlan>) => new Set([...Object.keys(plan.update), ...plan.deleteKeys])

test('adding, changing or deleting an entry on a signed sheet takes the signature off in the same write, whatever the app did', () => {
  const stored = { ...open, ...person }
  const changes = { added: [parking, fuel], changed: [{ ...parking, amount: 14 }], deleted: [] }
  for (const [name, expenseEntries] of Object.entries(changes)) {
    for (const subjectHasLineManager of [true, false]) {
      const plan = R.timesheetSavePlan(input({ stored, next: { ...stored, expenseEntries }, subjectHasLineManager }))
      assert.equal(plan.action, 'update', name)
      assert.ok(plan.deleteKeys.includes('operativeSignedAt'), name)
      assert.ok(plan.deleteKeys.includes('operativeSignedBookings'), name)
      assert.equal(plan.update.operativeSignedByName, '', name)
      assert.equal((plan.update.expenseEntries as unknown[]).length, expenseEntries.length, name)
      assert.equal(written(plan).has('managerSignedAt'), false, name)
    }
  }
})

test('a save that changes no entry keeps the signature: nothing changed, a note, a reviewer, a new signature', () => {
  const stored = { ...open, ...person }
  assert.equal(R.timesheetSavePlan(input({ stored, next: stored })).action, 'none')
  // Same rows in the same words, the line manager's decision differing only on this device: not the person's change.
  assert.equal(written(R.timesheetSavePlan(input({ stored, next: { ...stored, managerNote: 'Please check' } }))).has('operativeSignedAt'), false)
  const signedAgain = R.timesheetSavePlan(input({ stored, next: withFuel({ ...stored, operativeSignedAt: NOW, operativeSignedByName: 'Sam Lee' }) }))
  assert.equal(signedAgain.update.operativeSignedAt, NOW)
  const reviewer = R.timesheetSavePlan(input({ stored, next: { ...stored, managerNote: 'x' }, writerUserId: 'm1', writerIsReviewer: true }))
  assert.equal(written(reviewer).has('operativeSignedAt'), false)
})

test('a signature made on another device since this copy was loaded goes too', () => {
  const plan = R.timesheetSavePlan(input({ stored: { ...open, ...person }, loaded: open, next: withFuel(open) }))
  assert.ok(plan.deleteKeys.includes('operativeSignedAt'))
  assert.equal((plan.update.expenseEntries as unknown[]).length, 2)
})

test('a self-signed person\'s sheet an earlier line manager signed off: the change saves and every signature goes', () => {
  const stored = { ...open, ...person, ...signedOff }
  // As web holds it: the old line manager's signature already left off the loaded draft (`timesheetSelfApproved`).
  const held = R.timesheetSelfApproved(stored, { selfSigned: true })
  for (const next of [withFuel(stored), withFuel(held)]) {
    const plan = R.timesheetSavePlan(input({ stored, next, subjectHasLineManager: false }))
    for (const key of ['operativeSignedAt', 'managerSignedAt', 'approvedAt', 'weeklyReportOverride']) assert.ok(plan.deleteKeys.includes(key), key)
    for (const key of ['managerSignedByName', 'managerSignedByUserId', 'managerSignatureImageBase64', 'approvedByName']) assert.equal(plan.update[key], '', key)
    assert.equal((plan.update.expenseEntries as unknown[]).length, 2)
    assert.equal(written(plan).has('exportedAt'), false)
    assert.equal(written(plan).has('payrollLineReviews'), false)
  }
})

test('never for someone with a line manager, and never once exported', () => {
  const stored = { ...open, ...person, ...signedOff }
  const closed = R.timesheetSavePlan(input({ stored, next: withFuel(stored) }))
  // Review of release B: refused and said, where the plan was `none` and the app showed "saved".
  assert.deepEqual([closed.action, closed.refusal, closed.signatureRemoved, written(closed).size], ['refused', R.TIMESHEET_SIGNED_OFF_EXTRAS_MESSAGE, false, 0])
  // Loaded unsigned, then signed on another device and signed off.
  const behind = R.timesheetSavePlan(input({ stored, loaded: open, next: withFuel(open) }))
  assert.deepEqual([behind.action, behind.refusal], ['refused', R.TIMESHEET_SIGNED_OFF_EXTRAS_MESSAGE])
  for (const subjectHasLineManager of [true, false]) {
    const exported = { ...stored, exportedAt: NOW }
    const plan = R.timesheetSavePlan(input({ stored: exported, next: withFuel(exported), subjectHasLineManager }))
    assert.deepEqual([plan.action, plan.refusal, written(plan).size], ['refused', R.TIMESHEET_EXPORTED_EXTRAS_MESSAGE, 0])
  }
  const revision = { ...open, ...person, revision: 1, revisionOf: 'timesheet_u1_1' }
  assert.equal(R.timesheetSavePlan(input({ stored: revision, next: withFuel(revision) })).refusal, R.TIMESHEET_REVISION_EXTRAS_MESSAGE)
  assert.equal(R.timesheetEntryChangeWarning(revision, { selfSigned: true }), null)
  assert.equal(R.timesheetOwnerEntriesNext({ before: revision, sheet: withFuel(revision), selfSigned: true }).signatureRemoved, false)
  // Everything else the person may still save on a signed-off sheet goes through.
  assert.equal(R.timesheetSavePlan(input({ stored, next: { ...stored, managerNote: 'x' } })).action, 'update')
  // The line manager signed while this copy, its signature already taken off, was being changed.
  const raced = R.timesheetSavePlan(input({ stored, loaded: { ...open, ...person }, next: withFuel({ ...open, ...Object.fromEntries(Object.keys(person).map((key) => [key, null])) }) }))
  assert.equal(raced.action, 'refused')
  assert.equal(raced.refusal, R.TIMESHEET_SIGNED_OFF_EXTRAS_MESSAGE)
  assert.equal(written(raced).size, 0)
})

test('late extras after sign-off are unchanged: no signature is touched', () => {
  const stored = { ...open, ...person, ...signedOff }
  const plan = R.timesheetSavePlan(input({ stored, next: { ...stored, lateExtras: [{ ...fuel, kind: 'expense', managerDecision: 'pending' }] } }))
  assert.deepEqual([...written(plan)].filter((key) => key !== 'lateExtras'), [])
  assert.equal(R.timesheetEntryChangeWarning(stored, { selfSigned: false }), null)
})

test('a plan the app takes signatures off is the same plan as one it did not', () => {
  for (const [subjectHasLineManager, stored] of [[true, { ...open, ...person }], [false, { ...open, ...person }], [false, { ...open, ...person, ...signedOff }]] as const) {
    const plain = withFuel(stored)
    const { sheet, signatureRemoved } = R.timesheetOwnerEntriesNext({ before: stored, sheet: plain, selfSigned: !subjectHasLineManager })
    assert.equal(signatureRemoved, true)
    const without = R.timesheetSavePlan(input({ stored, next: plain, subjectHasLineManager }))
    assert.deepEqual(R.timesheetSavePlan(input({ stored, next: sheet, subjectHasLineManager })), without)
  }
})

test('an export time an invoice left does not stop a signature or a change of entries; late extras stay closed on it', () => {
  const left = { exportedAt: LM, invoiceGeneratedAt: LM - 30_000 }
  for (const signed of [person, { ...person, ...signedOff }]) {
    const stored = { ...open, ...signed, ...left }
    assert.equal(R.timesheetEntryChangeWarning(stored, { selfSigned: true }), R.TIMESHEET_ENTRY_CHANGE_CLEARS_SIGNATURE_MESSAGE)
    assert.equal(R.timesheetOwnerEntriesNext({ before: stored, sheet: withFuel(stored), selfSigned: true }).signatureRemoved, true)
    const plan = R.timesheetSavePlan(input({ stored, next: withFuel(stored), subjectHasLineManager: false }))
    assert.deepEqual([plan.action, plan.signatureRemoved, plan.deleteKeys.includes('operativeSignedAt')], ['update', true, true])
    assert.equal(written(plan).has('exportedAt'), false)
  }
  // Export never stamps that sheet again, so a late extra on it would never reach the export.
  const leftOver = { ...open, ...person, ...signedOff, ...left }
  assert.deepEqual(R.timesheetOwnerCanAddLateExtras(leftOver, { selfSigned: false }), { allowed: false, message: R.TIMESHEET_EXPORTED_EXTRAS_MESSAGE })
  assert.equal(R.timesheetExportStampDecision({ stored: leftOver, weeklyReportOverride: { lines: [] } }), 'already-exported')
  // Two minutes apart is a real export.
  const exported = { ...open, ...person, ...signedOff, exportedAt: LM, invoiceGeneratedAt: LM - 120_000 }
  assert.equal(R.timesheetEntryChangeWarning(exported, { selfSigned: true }), null)
  assert.equal(R.timesheetSavePlan(input({ stored: exported, next: withFuel(exported), subjectHasLineManager: false })).refusal, R.TIMESHEET_EXPORTED_EXTRAS_MESSAGE)
  assert.equal(R.timesheetOwnerCanAddLateExtras(exported, { selfSigned: false }).allowed, false)
})

test('1.197.0 (point 53): once a self-signed sheet is exported its price work and expenses are closed, with the reason', () => {
  const answer = (sheet: Record<string, unknown> | null, selfSigned = true) => {
    const add = R.timesheetOwnerCanAddExtras(sheet, { selfSigned })
    // Add, edit and delete (and the evidence in the same form) always have the one answer.
    assert.deepEqual(R.canEditTimesheetEntry(sheet, { viewerIsOwner: true, selfSigned }), add)
    return add
  }
  const closed = { allowed: false, message: R.TIMESHEET_EXPORTED_EXTRAS_MESSAGE }
  const open_ = { allowed: true, message: null }
  const signed = { ...open, ...person }
  // As stored, as each app holds the time, and with a line manager's signature from before.
  for (const exported of [{ exportedAt: NOW }, { exportedAt: new Date(NOW) }, { exportedAtMs: NOW }, { exportedAt: { seconds: NOW / 1000 } }, { exportedAt: NOW, ...signedOff }]) {
    assert.deepEqual(answer({ ...signed, ...exported }), closed, JSON.stringify(exported))
    // What the page offers is what the save takes.
    assert.equal(R.timesheetSavePlan(input({ stored: { ...signed, ...exported, exportedAt: NOW }, next: withFuel(signed), subjectHasLineManager: false })).refusal, closed.message)
  }
  // As before: signed but not exported, not signed, no sheet yet, and a time an invoice left (no export: the save takes it).
  for (const sheet of [signed, open, null, { ...signed, exportedAt: LM, invoiceGeneratedAt: LM - 30_000 }, { ...signed, exportedAt: null, exportedAtStored: true }]) assert.deepEqual(answer(sheet), open_)
  // Exported while they signed it themselves, and a line manager since: the save refuses it too. Not exported: open.
  assert.deepEqual(answer({ ...signed, exportedAt: NOW }, false), closed)
  assert.equal(R.timesheetSavePlan(input({ stored: { ...signed, exportedAt: NOW }, next: withFuel(signed), subjectHasLineManager: true })).refusal, closed.message)
  assert.deepEqual(answer(signed, false), open_)
  // As before: a revision, a sheet a line manager signs, and late extras.
  assert.equal(answer({ ...signed, exportedAt: NOW, revision: 1 }).message, R.TIMESHEET_REVISION_EXTRAS_MESSAGE)
  const managed = { ...signed, ...signedOff, exportedAt: NOW }
  assert.equal(answer(managed, false).message, R.TIMESHEET_SIGNED_OFF_EXTRAS_MESSAGE)
  assert.deepEqual(R.timesheetOwnerCanAddLateExtras(managed, { selfSigned: false }), closed)
  assert.deepEqual(R.timesheetOwnerCanAddLateExtras({ ...signed, exportedAt: NOW }, { selfSigned: true }), { allowed: false, message: null })
})

const unsigned = Object.fromEntries(Object.keys(person).map((key) => [key, null]))

test('a sheet read by timesheetLoadedSheet: signing or changing an entry saves, also beside a leftover export time', () => {
  const read = (stored: Record<string, unknown>) => json(R.timesheetLoadedSheet(stored, { documentId: 'timesheet_u1_1', timeZone: 'Europe/London', nowMs: NOW })) as unknown as Record<string, unknown>
  const approved = { ...open, ...person, ...signedOff }
  for (const [invoiceGeneratedAt, frozen] of [[LM + 20_000, false], [LM - 3_600_000, true]] as const) {
    const loaded = read({ ...approved, exportedAt: LM, invoiceGeneratedAt })
    assert.deepEqual([loaded.exportedAtStored, loaded.exportedAt != null, R.timesheetSignaturesFrozen(loaded)], [true, frozen, frozen])
    assert.equal(R.timesheetOwnerCanAddLateExtras(loaded, { selfSigned: false }).allowed, false)
  }

  const unsigned = read(open)
  const signedNext = R.timesheetOwnerSignNext({ sheet: unsigned, signedAtMs: NOW, signedByName: 'Sam Lee', signatureImageBase64: 'x', liveLines: [], selfSigned: false }) as Record<string, unknown>
  const signing = R.timesheetSavePlan(input({ stored: open, loaded: unsigned, next: json(signedNext) }))
  assert.equal(signing.action, 'update')
  assert.equal(signing.signatureRemoved, false)
  assert.deepEqual(Object.keys(signing.update).filter((key) => !key.startsWith('operativeSign')), [])
  assert.equal(signing.update.operativeSignedAt, NOW)

  const stored = { ...open, ...person }
  const loaded = read(stored)
  const changed = R.timesheetOwnerEntriesNext({ before: loaded, sheet: { ...loaded, expenseEntries: [] }, selfSigned: false })
  assert.equal(changed.signatureRemoved, true)
  const removing = R.timesheetSavePlan(input({ stored, loaded, next: json(changed.sheet) as Record<string, unknown> }))
  assert.equal(removing.signatureRemoved, true)
  assert.ok(removing.deleteKeys.includes('operativeSignedAt'))
  assert.deepEqual(removing.update.expenseEntries, [])
  const noteOnly = R.timesheetSavePlan(input({ stored, loaded, next: { ...loaded, managerNote: 'Two sites' } }))
  assert.deepEqual([noteOnly.signatureRemoved, Object.keys(noteOnly.update)], [false, ['managerNote']])
})

test('a line manager\'s sign-off is saved only beside the signature they were looking at', () => {
  const loaded = { ...open, ...person }
  const reviewer = (stored: Record<string, unknown>, next: Record<string, unknown>, extra: Partial<TimesheetSavePlanInput> = {}) =>
    R.timesheetSavePlan(input({ stored, loaded, next, writerUserId: 'm1', writerIsReviewer: true, ...extra }))
  const signsOff = { ...loaded, ...signedOff, weeklyReportOverride: null }
  assert.equal(reviewer(loaded, signsOff).action, 'update')
  // The person changed an entry meanwhile (signature off), or signed again.
  for (const stored of [{ ...open, ...unsigned, expenseEntries: [parking, fuel] }, { ...loaded, operativeSignedAt: SIGNED + 60_000 }]) {
    const plan = reviewer(stored, signsOff)
    assert.deepEqual([plan.action, plan.refusal, written(plan).size], ['refused', R.TIMESHEET_COUNTER_SIGN_CHANGED_MESSAGE, 0])
    // Their other saves go through, a sign-off that was there already included.
    assert.equal(reviewer(stored, { ...loaded, payrollLineReviews: { l1: { decision: 'declined' } } }).action, 'update')
    const before = { ...stored, ...signedOff }
    assert.notEqual(reviewer(before, { ...loaded, ...signedOff, managerNote: 'x' }, { loaded: { ...loaded, ...signedOff } }).action, 'refused')
  }
  // A copy that lost the part of a second is the same signature.
  assert.equal(reviewer({ ...loaded, operativeSignedAt: SIGNED + 400 }, signsOff).action, 'update')
  // A revision's normal path, and a self-signed person, who needs nobody else's signature.
  const revision = { ...loaded, revision: 1, revisionOf: 'timesheet_u1_1' }
  assert.equal(reviewer(revision, { ...revision, ...signedOff, weeklyReportOverride: null }, { loaded: revision }).action, 'update')
  assert.notEqual(reviewer({ ...open, ...unsigned }, signsOff, { subjectHasLineManager: false }).action, 'refused')
})

test('an old sign-off held only as approvedAt, nothing loaded: a save that signs nothing is not refused', () => {
  const half = { ...open, managerSignedAt: null, approvedAt: LM, approvedByName: 'Pat' }
  const next = json(R.timesheetLoadedSheet(half, { documentId: 'timesheet_u1_1', timeZone: 'Europe/London', nowMs: NOW })) as unknown as Record<string, unknown>
  const save = (sheet: Record<string, unknown>) => R.timesheetSavePlan(input({ writerUserId: 'm1', writerIsReviewer: true, stored: half, loaded: null, next: sheet }))
  const note = save({ ...next, managerNote: 'Checked' })
  assert.equal(note.refusal, null)
  assert.equal(note.update.managerNote, 'Checked')
  assert.equal(save({ ...next, managerSignedAt: NOW }).refusal, R.TIMESHEET_COUNTER_SIGN_CHANGED_MESSAGE)
})

test('signing over an earlier line manager\'s sign-off: a self-signed person\'s write removes it, anyone else\'s leaves it stored', () => {
  const stored = { ...open, ...person, ...signedOff }
  const sign = (sheet: Record<string, unknown>, selfSigned: boolean) =>
    R.timesheetOwnerSignNext({ sheet, signedAtMs: NOW, signedByName: 'Sam Lee', signatureImageBase64: 'new', liveLines: [], selfSigned }) as Record<string, unknown>
  for (const sheet of [stored, withFuel(stored)]) {
    // One write: the entry, the new signature, and the old sign-off gone.
    const own = R.timesheetSavePlan(input({ stored, next: sign(sheet, true), subjectHasLineManager: false }))
    assert.deepEqual([own.action, own.update.operativeSignedAt, own.signatureRemoved], ['update', NOW, false])
    for (const key of ['managerSignedAt', 'approvedAt']) assert.ok(own.deleteKeys.includes(key), key)
    for (const key of ['managerSignedByName', 'managerSignedByUserId', 'managerSignatureImageBase64', 'approvedByName']) assert.equal(own.update[key], '', key)
    assert.equal('expenseEntries' in own.update, sheet !== stored)
  }
  // 1.47.0: with a line manager, their signature and the signed copy stay for their own next one to replace.
  const next = sign(stored, false)
  assert.equal(next.managerSignedAt, LM)
  const counter = R.timesheetSavePlan(input({ stored, next }))
  assert.equal(counter.update.operativeSignedAt, NOW)
  for (const key of [...R.TIMESHEET_LINE_MANAGER_SIGNATURE_FIELDS, 'weeklyReportOverride']) assert.equal(written(counter).has(key), false, key)
  // An entry in the same save is refused, never dropped while the signature is written.
  assert.deepEqual(R.timesheetSavePlan(input({ stored, next: sign(withFuel(stored), false) })).refusal, R.TIMESHEET_SIGNED_OFF_EXTRAS_MESSAGE)
})

test('no loaded copy: entries are compared as the reader gives them, so a note never takes a signature off', () => {
  const stored = { ...open, ...person, expenseEntries: [{ ...parking, date: '2026-11-17' }, { ...fuel, title: ' ' }] }
  const read = R.parseTimesheetEntries('timesheet_u1_1', stored, { timeZone: 'Europe/London' })
  const shown = { ...stored, expenseEntries: read.expenseEntries, managerNote: 'Please check' }
  const note = R.timesheetSavePlan(input({ stored, loaded: null, next: shown }))
  assert.deepEqual([note.action, note.signatureRemoved, written(note).has('operativeSignedAt')], ['update', false, false])
  const change = R.timesheetSavePlan(input({ stored, loaded: null, next: { ...shown, expenseEntries: read.expenseEntries.map((row) => ({ ...row, amount: 13 })) } }))
  assert.deepEqual([change.signatureRemoved, change.update.operativeSignedAt], [true, null])
})

test('the plan says when it took a signature off', () => {
  const stored = { ...open, ...person }
  assert.equal(R.timesheetSavePlan(input({ stored, loaded: open, next: withFuel(open) })).signatureRemoved, true)
  assert.equal(R.timesheetSavePlan(input({ stored: open, next: withFuel(open) })).signatureRemoved, false)
  assert.equal(R.timesheetSavePlan(input({ stored, next: stored })).signatureRemoved, false)
})

// MARK: - The entry form

test('timesheetEntryDraft: the entry, its defaults and what is missing', () => {
  const form = { kind: 'priceWork' as const, id: 'n1', title: ' ', details: ' d ', jobNumber: ' J-1 ', amount: '£1,250.50', dateKey: '2026-10-25', includeEndDate: true, endDateKey: '2026-10-26', agreedManagerName: '', evidence: [], timeZone: 'Europe/London' }
  assert.deepEqual(R.timesheetEntryDraft(form), {
    entry: { id: 'n1', title: 'Untitled price work', details: 'd', jobNumber: 'J-1', agreedManagerName: 'Manager', startDate: Date.parse('2026-10-24T23:00:00Z'), endDate: Date.parse('2026-10-26T00:00:00Z'), amount: 1250.5, evidence: [], managerDecision: 'approved', managerRevisedAmount: null },
    error: null,
    errors: { jobNumber: null, amount: null, date: null, endDate: null, evidence: null },
  })
  assert.equal(R.timesheetEntryDraft({ ...form, endDateKey: '' }).error, 'Choose an end date.')
  assert.equal(R.timesheetEntryDraft({ ...form, dateKey: '2026-02-30' }).error, 'Choose a date.')
  assert.equal(R.timesheetEntryDraft({ ...form, jobNumber: '' }).error, R.PRICE_WORK_JOB_NUMBER_REQUIRED_MESSAGE)
  assert.equal(R.timesheetEntryDraft({ ...form, amount: '0' }).error, R.TIMESHEET_ENTRY_AMOUNT_REQUIRED_MESSAGE)
  const expense = { ...form, kind: 'expense' as const, endDateKey: '' }
  assert.equal(R.timesheetEntryDraft(expense).error, R.EXPENSE_EVIDENCE_REQUIRED_MESSAGE)
  const late = R.timesheetEntryDraft({ ...expense, evidence: [file], lateExtra: true }).entry!
  assert.deepEqual([late.title, late.kind, late.managerDecision, 'endDate' in late], ['Untitled expense', 'expense', 'pending', false])
})

// MARK: - The line manager's changes

test('timesheetTotalsShown: the note shows only when the total moved', () => {
  const shown = (entries: unknown[], extra: Record<string, unknown> = {}) =>
    R.timesheetTotalsShown({ sheet: { ...open, ...person, ...signedOff, weeklyReportOverride: null, expenseEntries: entries, ...extra }, payrollLines: [], extrasMode: 'decided', managerHasSigned: true })
  const declined = shown([parking, fuel])
  assert.deepEqual([declined.extras, declined.extrasWas, declined.note], [12, 24, 'Includes line manager adjustments'])
  // Point 146: every one declined still shows the row, £0.00 beside the struck amount; nothing submitted shows none.
  const all = shown([parking])
  assert.deepEqual([all.extras, all.extrasWas, all.extrasShown], [0, 12, true])
  assert.equal(shown([]).extrasShown, false)
  // Edited back to the same amount: web said "Includes line manager adjustments" before.
  const same = shown([{ ...fuel, managerDecision: 'edited', managerRevisedAmount: 12 }])
  assert.deepEqual([same.extrasWas, same.note], [null, null])
  // From the signed copy: its own rows say what was changed.
  const copy = (rows: unknown[]) => ({ weeklyReportOverride: { lines: [], priceWork: [], expenses: rows } })
  assert.equal(shown([fuel], copy([{ id: 'E2', amount: 10, decision: 'edited' }])).note, 'Includes line manager adjustments')
  assert.equal(shown([fuel], copy([{ id: 'E2', amount: 12, decision: 'edited' }])).note, null)
  // How far that row moved is not known, so nothing says the total was adjusted.
  assert.equal(shown([], copy([{ id: 'E9', amount: 12, decision: 'edited' }])).note, null)
  assert.deepEqual(R.timesheetEntryListTitles(true), { priceWork: 'Price work (after review)', expenses: 'Expenses (after review)' })
})
