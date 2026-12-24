/**
 * A timesheet that changes while it is being exported (rulebook §8): the stamp and the PDF are made from the timesheet as
 * it stands when it is marked exported, a version replaced by a newer one is refused, and an export nobody interferes with
 * writes and sends exactly what it always did. The Firebase SDK is a small in-memory store.
 */
import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import Module, { createRequire } from 'node:module'
import type { Booking, Operative, Project, User } from '../../types/index.ts'
import { NOW, ORG, storedSheets, WEEK_END, WEEK_START, type StoredSheet } from './p234Golden.fixtures.ts'
import { DEFAULT_PAYROLL_POLICY } from '../settings/organizationSettings.ts'
import { runTimesheetExport, type TimesheetExportRunResult } from './timesheetExportRun.ts'
import type { BookingChangeCatalogue } from './timesheetBookingChanges.ts'
import type { TimesheetDraft } from './timesheetDraft.ts'
import { invoiceLinesForTimesheet, invoiceLinesTotal } from './timesheetExport.ts'
import { collectTimesheetPayroll } from './timesheetPayrollCollector.ts'
import { draftEntryFingerprints } from './timesheetAdjustments.ts'
import { applyWeeklyReportOverride } from './weeklyReportOverride.ts'

const requireHere = createRequire(import.meta.url)
const sdk = requireHere('firebase/firestore') as Record<string, unknown> & { Timestamp: new (s: number, n: number) => unknown }
const tz = 'Europe/London'

type Ref = { path: string; id: string }
let documents: Record<string, Record<string, unknown>> = {}
let refused = new Set<string>()
let unavailable = new Set<string>()
let writes: Array<{ id: string; data: Record<string, unknown> }> = []
/** Runs between two reads of the transaction and its write, once: Firestore then runs the transaction again. */
let interfere: (() => void) | null = null
const snapshot = (ref: Ref) => {
  if (refused.has(ref.id)) throw Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' })
  if (unavailable.has(ref.id)) throw Object.assign(new Error('unavailable'), { code: 'unavailable' })
  const held = documents[ref.id]
  return { id: ref.id, exists: () => held !== undefined, data: () => held }
}
const memory = {
  ...sdk,
  doc: (_db: unknown, ...segments: string[]): Ref => ({ path: segments.join('/'), id: segments[segments.length - 1] }),
  getDoc: async (ref: Ref) => snapshot(ref),
  runTransaction: async (_db: unknown, body: (transaction: unknown) => Promise<unknown>) => {
    for (;;) {
      const pending: typeof writes = []
      const result = await body({
        get: async (ref: Ref) => snapshot(ref),
        update: (ref: Ref, data: Record<string, unknown>) => void pending.push({ id: ref.id, data }),
      })
      if (interfere) {
        const change = interfere
        interfere = null
        change()
        continue
      }
      writes.push(...pending)
      for (const write of pending) documents[write.id] = { ...documents[write.id], ...write.data }
      return result
    }
  },
}
const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown }
const load = loader._load
loader._load = function (this: unknown, request: string, ...rest: unknown[]) {
  if (request === 'firebase/firestore') return memory
  if (/lib\/firebase\/config(\.ts)?$/.test(request)) return { auth: { currentUser: { uid: 'm1' } }, db: {} }
  return load.call(this, request, ...rest)
}
mock.timers.enable({ apis: ['Date'], now: NOW })
const storage = requireHere('./timesheetStorage.ts') as typeof import('./timesheetStorage.ts')
const { exportReadySheet } = requireHere('./exportReadySheet.ts') as typeof import('./exportReadySheet.ts')
loader._load = load

const base = {
  email: 'sam@x.test', firstName: 'Sam', surname: 'Jones', organizationId: ORG, role: 'operative', passwordSet: true, policyAccepted: true, permissions: { operativeMode: true },
  isSuperAdmin: false, isActive: true, createdAt: new Date(NOW), updatedAt: new Date(NOW), dayRate: 250, employmentType: 'self_employed', formerUserIds: [],
}
const sam = { ...base, id: 'u1', assignedManagerUserId: 'm1' } as unknown as User
const pat = { ...base, id: 'm1', email: 'pat@x.test', firstName: 'Pat', surname: 'Lee', role: 'manager', permissions: { manager: true } } as unknown as User
const users = [sam, pat]
const catalogue: BookingChangeCatalogue = {
  users, liveLoaded: true, bookings: [] as Booking[], managerSiteBookings: [], operatives: [] as Operative[], projects: [] as Project[], smallWorks: [],
  payrollPolicy: DEFAULT_PAYROLL_POLICY, timeZone: tz,
}
const period = { start: WEEK_START, end: WEEK_END }

/** The screen's own steps (`TimesheetsScreen`), with what each person was left out for. */
type Sheet = { draft: TimesheetDraft; documentId: string }
async function exportSheets(ids: string[], during: () => void = () => {}, person: User = sam) {
  const delivered: Array<{ id: string; total: number; expenses: number[]; override: unknown; draft: TimesheetDraft }> = []
  const leftOut: string[] = []
  const exportedAt = new Date(NOW)
  const ready = (stored: TimesheetDraft) =>
    exportReadySheet({ stored, member: person, viewer: pat, period, catalogue: { ...catalogue, users: [person, pat] }, inputsReady: true, payLoaded: true })
  let opened = 0
  const run: TimesheetExportRunResult<Sheet> = await runTimesheetExport<string, Sheet>({
    members: ids,
    memberId: (id) => id,
    memberName: (id) => id,
    gateReady: () => true,
    prepare: async (id) => {
      const full = await storage.loadTimesheetDraftAt(ORG, id, tz, ['u1'])
      if (!full) return null
      const answer = ready(full)
      opened += 1
      if (opened === ids.length) during()
      if (answer.leftOut) {
        if (answer.leftOut.why === 'exported') return { skip: 'exported' }
        leftOut.push(`${id}: ${answer.leftOut.why === 'changed' ? answer.leftOut.reason : answer.leftOut.why}`)
        return null
      }
      return { draft: { ...answer.draft, exportedAt }, documentId: storage.timesheetSourceDocumentId(full) ?? id }
    },
    stamp: async (row) => {
      const answer = await storage.stampTimesheetExport({
        organizationId: ORG, userId: 'u1', weekStart: WEEK_START, timeZone: tz, documentId: row.sheet.documentId, ownerUserIds: ['u1'], exportedAt, build: ready,
      })
      if (answer.result === 'stamped') return { sheet: { ...row.sheet, draft: answer.draft } }
      if (answer.result === 'superseded') return { skip: 'exported' }
      if (answer.result === 'left-out') leftOut.push(`${row.name}: ${answer.leftOut.why === 'changed' ? answer.leftOut.reason : answer.leftOut.why}`)
      if (answer.result === 'late-extras-waiting') leftOut.push(`${row.name}: lateExtras`)
      return false
    },
    deliver: async (rows) => {
      for (const row of rows) {
        const payroll = collectTimesheetPayroll({ ...catalogue, user: person, periodStart: period.start, periodEnd: period.end })
        const lines = invoiceLinesForTimesheet({ payroll, draft: row.sheet.draft, timeZone: tz, extrasMode: 'export', standardDayHours: 8 })
        delivered.push({
          id: row.memberId, total: invoiceLinesTotal(lines), draft: row.sheet.draft, override: row.sheet.draft.weeklyReportOverride,
          expenses: (row.sheet.draft.weeklyReportOverride?.expenses ?? []).map((expense) => expense.amount),
        })
      }
    },
    forgetHistory: () => {},
  })
  return { delivered, leftOut, skipped: run.skipped, stamped: run.stamped.map((row) => row.memberId), stopped: run.stopped }
}

const Stamp = sdk.Timestamp
const sheets = storedSheets(Stamp)
const signedOff: StoredSheet = sheets.counterSigned
/** No bookings on the sheet at all, so nothing but its price work and expenses can change. */
const quiet = (): Record<string, unknown> => {
  const data = structuredCloneKeeping(signedOff.data!)
  const override = data.weeklyReportOverride as Record<string, unknown>
  // One leave line: an empty labour copy would be rebuilt from the bookings.
  override.lines = [{ ...(override.lines as Array<Record<string, unknown>>)[0], id: 'leave-1', bookingId: '', isLeave: true, bookingFingerprint: '', amount: 0, paidHours: 0, days: 0 }]
  return { ...data, operativeSignedBookings: [], payrollLineReviews: {} }
}
function structuredCloneKeeping<V>(value: V): V {
  if (Array.isArray(value)) return value.map(structuredCloneKeeping) as V
  if (!value || typeof value !== 'object' || value instanceof Date || value instanceof (Stamp as unknown as new () => object)) return value
  return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, structuredCloneKeeping(entry)])) as V
}
function reset(held: Record<string, Record<string, unknown>>) {
  documents = held
  refused = new Set()
  unavailable = new Set()
  writes = []
  interfere = null
}
const DOC = signedOff.documentId
const parked = { id: 'late-40', title: 'Parking', details: '', jobNumber: '', date: new Date('2026-11-21T00:00:00Z'), amount: 40, receiptName: '', evidence: [{ path: `organizations/${ORG}/payeClaims/u1/u1_9.jpg`, name: 'u1_9.jpg', kind: 'photo', contentType: 'image/jpeg' }] }
const readStored = () => storage.draftFromFirestoreMap(documents[DOC], { sheetDocId: DOC, timeZone: tz, ownerUserIds: ['u1'] })
/** A save on another device: `change` over the stored sheet, the signed copy brought up to date as every save does. */
function saveElsewhere(change: (draft: TimesheetDraft) => TimesheetDraft, person = sam) {
  const draft = applyWeeklyReportOverride({ ...catalogue, users: [person, pat], user: person, viewer: pat, weekStart: period.start, weekEnd: period.end, draft: change(readStored()) })
  documents[DOC] = { ...documents[DOC], ...storage.draftToFirestoreMap(draft) }
}
/** £40 of parking added after sign-off: waiting for the line manager. */
const addParking = () => saveElsewhere((draft) => ({ ...draft, lateExtras: [{ ...parked, kind: 'expense' } as never] }))
/** The same, approved by the line manager. */
function addApprovedParking() {
  addParking()
  const reviewedFingerprint = Object.entries(draftEntryFingerprints(readStored())).find(([key]) => key.includes('late-40'))![1]
  documents[DOC] = {
    ...documents[DOC],
    extraEntryReviews: {
      ...(documents[DOC].extraEntryReviews as object),
      'late-40': { decision: 'approved', revisedAmount: null, reviewedAmount: 40, reviewedByUserId: 'm1', reviewedAtMs: NOW, lateExtra: true, reviewedFingerprint },
    },
  }
  saveElsewhere((draft) => draft)
}
/** Somebody who signs their own timesheet adds £40 of parking and signs again. */
const addAndSignAgain = () =>
  saveElsewhere((draft) => ({ ...draft, operativeSignedAt: new Date(NOW - 1000), expenseEntries: [...draft.expenseEntries, { ...parked, managerDecision: 'pending', managerRevisedAmount: null } as never], weeklyReportOverride: null }), own)
const own = { ...sam, assignedManagerUserId: undefined, role: 'admin', permissions: { adminAccess: true }, isSuperAdmin: true } as unknown as User
const selfSigned = () => {
  const { managerSignedAt, approvedAt, ...data } = quiet()
  void [managerSignedAt, approvedAt]
  return { ...data, extraEntryReviews: {} }
}

const storedTotal = () => {
  const payroll = collectTimesheetPayroll({ ...catalogue, user: sam, periodStart: period.start, periodEnd: period.end })
  return invoiceLinesTotal(invoiceLinesForTimesheet({ payroll, draft: readStored(), timeZone: tz, extrasMode: 'export', standardDayHours: 8 }))
}
const amounts = (value: unknown) => ((value as { expenses?: Array<{ amount: number }> } | null)?.expenses ?? []).map((row) => row.amount)

test('fault 6: £40 of parking added while the timesheet is being exported is in the stored signed copy and the PDF', async () => {
  for (const [name, start, change, person] of [
    ['added and approved by the line manager', quiet, addApprovedParking, sam],
    ['added by somebody who signs their own timesheet', selfSigned, addAndSignAgain, own],
  ] as const) {
    for (const when of ['after it was opened', 'while it is being marked exported'] as const) {
      reset({ [DOC]: start() })
      if (when === 'while it is being marked exported') interfere = change
      const run = await exportSheets([DOC], when === 'after it was opened' ? change : undefined, person)
      const says = `${name}, ${when}`
      assert.deepEqual(run.leftOut, [], says)
      assert.deepEqual(run.stamped, [DOC], says)
      assert.deepEqual(run.delivered[0].expenses, [12.5, 40], says)
      assert.equal(run.delivered[0].total, 352.5, says)
      // The document as stored has the same figures as the PDF, and is stored once.
      assert.deepEqual(amounts(documents[DOC].weeklyReportOverride), [12.5, 40], says)
      assert.equal(run.delivered[0].total, storedTotal(), says)
      assert.equal(writes.length, 1, says)
    }
  }
})

test('fault 6: a timesheet that may no longer be exported when it is marked is left out, with the reason Export already gives', async () => {
  const cases: Array<[string, () => void, string[]]> = [
    ['parking waiting for the line manager', addParking, [`${DOC}: lateExtras`]],
    ['the signature taken off', () => void (documents[DOC] = { ...documents[DOC], operativeSignedAt: null }), [`${DOC}: notSigned`]],
    ['exported on another device', () => void (documents[DOC] = { ...documents[DOC], exportedAt: new Stamp(1_796_100_000, 0) }), []],
    ['deleted', () => void delete documents[DOC], []],
  ]
  for (const [name, change, leftOut] of cases) {
    reset({ [DOC]: quiet() })
    const run = await exportSheets([DOC], change)
    assert.deepEqual([run.stamped, run.delivered, run.leftOut, writes], [[], [], leftOut, []], name)
  }
})

test('fault 7: a timesheet replaced by a newer version is refused and named; nothing is written or sent', async () => {
  const revision = { ...quiet(), revision: 1, revisionOf: DOC, previousVersionId: DOC }
  for (const when of ['before Export', 'after it was opened', 'while it is being marked exported'] as const) {
    reset({ [DOC]: quiet() })
    const replace = () => void (documents[`${DOC}_rev1`] = revision)
    if (when === 'before Export') replace()
    if (when === 'while it is being marked exported') interfere = replace
    const run = await exportSheets([DOC], when === 'after it was opened' ? replace : undefined)
    assert.deepEqual([run.stamped, run.delivered, run.skipped, writes], [[], [], [DOC], []], when)
    assert.equal(run.stopped, null, when)
  }
  // The newest version itself is exported, on its own document.
  reset({ [DOC]: { ...quiet(), exportedAt: new Stamp(1_796_100_000, 0) }, [`${DOC}_rev1`]: revision })
  const run = await exportSheets([`${DOC}_rev1`])
  assert.deepEqual(run.stamped, [`${DOC}_rev1`])
  assert.deepEqual(writes.map((write) => write.id), [`${DOC}_rev1`])
})

test('fault 7: a refused read of the next version is one that is not there; any other failure stops the export unstamped', async () => {
  reset({ [DOC]: quiet() })
  refused = new Set([`${DOC}_rev1`])
  assert.deepEqual((await exportSheets([DOC])).stamped, [DOC])
  reset({ [DOC]: quiet() })
  unavailable = new Set([`${DOC}_rev1`])
  const run = await exportSheets([DOC])
  assert.deepEqual([run.stamped, run.delivered, writes], [[], [], []])
  assert.equal(run.stopped?.reason, 'stamp')
})
