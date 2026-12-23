/**
 * P233 (rulebook 1.140.0): what a reviewer's new amount (⚙ on a price work, expense or late-extra line) does today,
 * recorded before the rule moved into the rulebook: the entry on screen, the review the save writes, and what the entry
 * then pays when the saved sheet is read back (decision, invoice rows, whether the sheet waits to be signed off again).
 * Regenerate only for a deliberate change: `P233_GOLDEN_WRITE=1 npx tsx --test lib/timesheets/p233Golden.test.ts`.
 */
import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import Module, { createRequire } from 'node:module'
import { timesheetInvoiceRows, timesheetLateExtraDecision, timesheetLateExtrasSummary, timesheetSavePlan } from '../canonical/index.ts'
import type { TimesheetDraft, TimesheetManagerDecision } from './timesheetDraft.ts'
import { draftAfterAmountEdit, type AmountEditTarget } from './managerReviewSave.ts'
import { DOC, NOW, ORG, storedSheets, type GoldenStorage } from './p234Golden.fixtures.ts'

const GOLDEN = new URL('./p233Golden.json', import.meta.url)
const requireHere = createRequire(import.meta.url)
const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown }
const load = loader._load
loader._load = function (this: unknown, request: string, ...rest: unknown[]) {
  return /lib\/firebase\/config(\.ts)?$/.test(request) ? { auth: null, db: {} } : load.call(this, request, ...rest)
}
mock.timers.enable({ apis: ['Date'], now: NOW })
const storage = requireHere('./timesheetStorage.ts') as GoldenStorage
loader._load = load
const { Timestamp } = requireHere('firebase/firestore') as { Timestamp: (new (s: number, n: number) => object) & { fromMillis: (ms: number) => object } }

type Row = Record<string, unknown>
const sheets = storedSheets(Timestamp)
const AMOUNT = 40
const LATE = { kind: 'expense', id: 'late-1', title: 'Fuel', details: '', jobNumber: '', date: Timestamp.fromMillis(Date.parse('2026-11-21T00:00:00Z')), amount: AMOUNT }

/** A signed (or counter-signed) sheet with a £40 expense, £40 price work and, once counter-signed, a £40 late extra. */
function storedSheet(state: 'personSigned' | 'counterSigned'): Row {
  const data = sheets[state === 'personSigned' ? 'signed' : 'counterSigned'].data as Row
  const at40 = (rows: unknown) => (rows as Row[]).map((row) => ({ ...row, amount: AMOUNT }))
  const override = data.weeklyReportOverride as Row | null
  return {
    ...data,
    expenseEntries: at40(data.expenseEntries),
    priceWorkEntries: at40(data.priceWorkEntries),
    extraEntryReviews: {},
    weeklyReportOverride: override ? { ...override, priceWork: at40(override.priceWork), expenses: at40(override.expenses) } : null,
    ...(state === 'counterSigned' ? { lateExtras: [LATE] } : {}),
  }
}

const read = (data: Row): TimesheetDraft => storage.draftFromFirestoreMap(data, { sheetDocId: DOC, timeZone: 'Europe/London', ownerUserIds: ['u1'] })

function save(stored: Row, loaded: TimesheetDraft, next: TimesheetDraft): { stored: Row; reviews: Row } {
  const plan = timesheetSavePlan({
    stored,
    loaded: loaded as never,
    next: next as never,
    writerUserId: 'm1',
    writerIsReviewer: true,
    organizationId: ORG,
    userId: 'u1',
    documentId: DOC,
    timeZone: 'Europe/London',
    period: { startDayKey: '2026-11-16', endDayKey: '2026-11-30' },
    nowMs: NOW,
    storedInstants: 'sdk',
  })
  const update = structuredClone(plan.update) as Row
  const place = (value: unknown, path: string[]): unknown => {
    if (path.length === 0) return Timestamp.fromMillis(value as number)
    const row = value as Row
    row[path[0]] = place(row[path[0]], path.slice(1))
    return row
  }
  for (const path of plan.timestampFields) place(update, path.split('.'))
  const out: Row = { ...stored, extraEntryReviews: { ...(stored.extraEntryReviews as Row) } }
  const reviews: Row = {}
  for (const [key, value] of Object.entries(update)) {
    if (key.startsWith('extraEntryReviews.')) {
      reviews[key] = value
      ;(out.extraEntryReviews as Row)[key.slice('extraEntryReviews.'.length)] = value
    } else out[key] = value
  }
  for (const key of plan.deleteKeys) delete out[key]
  return { stored: out, reviews }
}

const targets: Record<string, AmountEditTarget> = {
  expense: { type: 'expense', id: 'EXP-1', late: false },
  'price work': { type: 'priceWork', id: 'pw-1', late: false },
  'late extra': { type: 'expense', id: 'late-1', late: true },
}
const priors: Array<{ name: string; decision: TimesheetManagerDecision; revised: number | null }> = [
  { name: 'pending', decision: 'pending', revised: null },
  { name: 'approved', decision: 'approved', revised: null },
  { name: 'declined', decision: 'declined', revised: null },
  { name: 'edited to 30', decision: 'edited', revised: 30 },
]
const amounts = [25, 40, 40.004, 40.01, 40.0149, 39.99, 55.555, 0]

const listOf = (target: AmountEditTarget) => (target.late ? 'lateExtras' : target.type === 'expense' ? 'expenseEntries' : 'priceWorkEntries')
const entryOf = (draft: TimesheetDraft, target: AmountEditTarget) =>
  (draft[listOf(target)] as Array<{ id: string; managerDecision: string; managerRevisedAmount?: number | null }>).find((entry) => entry.id === target.id)!

function run(state: 'personSigned' | 'counterSigned', target: AmountEditTarget, prior: (typeof priors)[number], amount: number) {
  let stored = storedSheet(state)
  const first = read(stored)
  // The decision already saved (✓ ✕ on the review), through the same save.
  const decided = {
    ...first,
    [listOf(target)]: (first[listOf(target)] as Array<{ id: string }>).map((entry) =>
      entry.id === target.id ? { ...entry, managerDecision: prior.decision, managerRevisedAmount: prior.revised } : entry
    ),
  } as TimesheetDraft
  stored = save(stored, first, decided).stored
  const loaded = read(stored)
  const { draft: next, refusal } = draftAfterAmountEdit(loaded, target, amount, { userId: 'm1', isReviewer: true })
  assert.equal(refusal, null)
  const shown = entryOf(next, target)
  const saved = save(stored, loaded, next)
  const after = entryOf(read(saved.stored), target)
  const paidRow = timesheetInvoiceRows({ sheet: { ...saved.stored, weeklyReportOverride: null }, payrollLines: [], extrasMode: 'decided' }).find((row) => row.id === target.id)
  const late = target.late ? timesheetLateExtraDecision(saved.stored, (saved.stored.lateExtras as Row[])[0]) : null
  return {
    onScreen: [shown.managerDecision, shown.managerRevisedAmount ?? null],
    review: saved.reviews,
    readBack: [after.managerDecision, after.managerRevisedAmount ?? null],
    pays: paidRow?.amount ?? 0,
    ...(late ? { latePays: late.paid } : {}),
    signedEntriesChanged: timesheetLateExtrasSummary(saved.stored).signedEntriesChanged,
  }
}

test('P233 golden: what a reviewer’s new amount shows, writes and pays', () => {
  const built: Record<string, unknown> = {}
  for (const state of ['personSigned', 'counterSigned'] as const) {
    for (const [name, target] of Object.entries(targets)) {
      if (target.late && state === 'personSigned') continue
      for (const prior of priors) for (const amount of amounts) built[`${state} · ${name} · ${prior.name} · ${amount}`] = run(state, target, prior, amount)
    }
  }
  if (process.env.P233_GOLDEN_WRITE === '1') writeFileSync(GOLDEN, `${JSON.stringify(built, null, 1)}\n`)
  assert.deepEqual(built, JSON.parse(readFileSync(GOLDEN, 'utf8')))
})
