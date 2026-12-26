/**
 * P234 (rulebook 1.139.0): what Android and iOS get. The golden record of web's writes (`p234Golden.json`, taken before
 * the move) is reproduced from plain JSON alone: the stored sheet, the loaded and edited sheets and the day keys go in
 * as JSON, `timesheetSavePlan` answers, and applying its answer gives the same write as web's.
 *
 * It also keeps `lib/canonical/timesheet-save-samples.json` (the inputs of the shared fixtures and of
 * `tests/timesheetSavePlan.rules.test.ts`). Regenerate:
 * `P234_SAMPLES_WRITE=1 npx tsx --test lib/timesheets/p234Contract.test.ts`.
 */
import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import Module, { createRequire } from 'node:module'
import {
  lateExtrasStoredLayout,
  timesheetSavePlan,
  unreadLateExtraRows,
  type TimesheetSavePlan,
  type TimesheetSavePlanInput,
} from '../canonical/index.ts'
import { DOC, edits, NOW, ORG, storedSheets, writers, type GoldenDraft, type GoldenStorage } from './p234Golden.fixtures.ts'

const SAMPLES = new URL('../canonical/timesheet-save-samples.json', import.meta.url)
const golden = JSON.parse(readFileSync(new URL('./p234Golden.json', import.meta.url), 'utf8')) as Record<string, never>

const requireHere = createRequire(import.meta.url)
const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown }
const load = loader._load
loader._load = function (this: unknown, request: string, ...rest: unknown[]) {
  return /lib\/firebase\/config(\.ts)?$/.test(request) ? { auth: null, db: {} } : load.call(this, request, ...rest)
}
mock.timers.enable({ apis: ['Date'], now: NOW })
const storage = requireHere('./timesheetStorage.ts') as GoldenStorage
loader._load = load
const { Timestamp } = requireHere('firebase/firestore') as { Timestamp: new (s: number, n: number) => { seconds: number; nanoseconds: number } }
const sheets = storedSheets(Timestamp)

/** The value as JSON carries it: a Timestamp as `{ seconds, nanoseconds }`, a Date as ISO-8601. */
function json(value: unknown): unknown {
  if (value instanceof Timestamp) return { seconds: value.seconds, nanoseconds: value.nanoseconds }
  if (value instanceof Date) return value.toISOString()
  if (Array.isArray(value)) return value.map(json)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined).map(([key, entry]) => [key, json(entry)]))
  }
  return value
}

type SheetJson = Record<string, unknown> & { lateExtras?: Array<{ id: string }> }

function planInput(sheetName: string, editName: string, writerName: string, loaded: boolean): TimesheetSavePlanInput {
  const sheet = sheets[sheetName]
  const writer = writers[writerName]
  const stored = sheet.missing || sheet.unreadable || !sheet.data ? null : (json(sheet.data) as Record<string, unknown>)
  const read = (): GoldenDraft =>
    storage.draftFromFirestoreMap(sheet.data ?? {}, { sheetDocId: sheet.data ? sheet.documentId : null, timeZone: 'Europe/London', ownerUserIds: ['u1', 'u1-old'] })
  const before = read()
  // The rows the reader skips are kept from the JSON copy, as an app reading JSON does.
  const asJson = (draft: GoldenDraft): SheetJson => {
    const out = json(draft) as SheetJson
    if (!sheet.data || out.lateExtrasUnread == null) return out
    const data = json(sheet.data) as Record<string, unknown>
    const shown = before.lateExtras ?? []
    return { ...out, lateExtrasUnread: unreadLateExtraRows(data, shown), lateExtrasLayout: lateExtrasStoredLayout(data, shown) }
  }
  const end = sheet.weekEnd ?? sheet.weekStart
  return {
    stored,
    loaded: loaded ? asJson(before) : null,
    next: asJson(edits[editName](read())),
    writerUserId: writer.uid,
    writerIsReviewer: writer.access?.reviewer ?? writer.uid !== 'u1',
    ...(writer.access?.subjectHasLineManager === undefined ? {} : { subjectHasLineManager: writer.access.subjectHasLineManager }),
    ...(writer.access?.makingChanges ? { makingChanges: true } : {}),
    organizationId: ORG,
    userId: 'u1',
    documentId: DOC,
    timeZone: 'Europe/London',
    period: { startDayKey: sheet.weekStart.toISOString().slice(0, 10), endDayKey: end.toISOString().slice(0, 10) },
    nowMs: NOW,
  } as TimesheetSavePlanInput
}

// MARK: - Applying a plan, as an app does

const at = (value: unknown) => {
  if (typeof value === 'number') return { $timestamp: [Math.floor(value / 1000), (value - Math.floor(value / 1000) * 1000) * 1_000_000] }
  const row = value as { seconds: number; nanoseconds: number }
  return { $timestamp: [row.seconds, row.nanoseconds] }
}
function place(value: unknown, path: string): unknown {
  if (path === '') return at(value)
  const row = value as Record<string, unknown>
  const key = Object.keys(row).find((candidate) => path === candidate || path.startsWith(`${candidate}.`))
  assert.ok(key !== undefined, `timestampFields names a value of the write: ${path}`)
  row[key] = place(row[key], path.slice(key.length + 1))
  return row
}
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted)
  // A row kept as stored may hold the fixture's plain Date: as JSON says it.
  if (value instanceof Date) return value.toJSON()
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, entry]) => [key, sorted(entry)]))
}
/** The plan as the golden record keeps a save: the one write, and the entry reviews it leaves (or the refusal). */
function applied(plan: TimesheetSavePlan, writerUserId: string, documentId: string): { calls: unknown[]; result: unknown } {
  if (plan.action === 'refused') return { calls: [], result: { $error: plan.refusal } }
  const result = sorted(plan.entryReviews ?? null)
  if (plan.action === 'none') return { calls: [], result }
  const data = structuredClone(plan.update)
  for (const path of plan.timestampFields) place(data, path)
  for (const key of plan.serverTimestampFields) data[key] = { $sentinel: 'serverTimestamp' }
  for (const key of plan.deleteKeys) data[key] = { $sentinel: 'deleteField' }
  if (plan.withWriteMetadata) Object.assign(data, { updatedBy: writerUserId, updatedFrom: 'web' })
  const path = `organizations/${ORG}/settings/${documentId}`
  return { calls: [plan.action === 'create' ? { op: 'set', path, data: sorted(data), options: { merge: true } } : { op: 'update', path, data: sorted(data) }], result }
}
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16)

const caseNames = Object.keys((golden as { matrix: Record<string, string> }).matrix)
const planOf = (input: TimesheetSavePlanInput) => timesheetSavePlan(JSON.parse(JSON.stringify(input)) as TimesheetSavePlanInput)

test('P234: plain JSON gives every write of the golden matrix', () => {
  let same = 0
  const finer: string[] = []
  for (const name of caseNames) {
    const [sheet, edit, writer, loaded] = name.split('|')
    const input = planInput(sheet, edit, writer, loaded === 'loaded')
    // The old sheet's entries have no stored id, so they are known by the document they were read from (`timesheetEntryId`).
    if (sheet === 'old') input.documentId = sheets[sheet].documentId
    if (digest(applied(planOf(input), input.writerUserId, sheets[sheet].documentId)) === (golden as { matrix: Record<string, string> }).matrix[name]) same += 1
    else finer.push(name)
  }
  // The only differences, each explained by what JSON can say:
  // - with nothing loaded, a stored time finer than a millisecond is not written again (the next test);
  // - a time stored as a plain `{ seconds, nanoseconds }` map (no app writes one) is read as the Timestamp it is.
  //   A self-signed person signing over an old sign-off (review of release B) compares the stored signed copy, whose own
  //   `approvedAt` is such a map in that fixture: web writes the same copy again, JSON leaves it.
  assert.deepEqual(
    finer.filter((name) => name !== 'timestampShapes|ownerSigns|selfSigned|loaded' && name.endsWith('|loaded') && !/^timestampShapes\|.*\|makingChanges\|/.test(name) && !/^hiddenLateRows\|(owner|bad)LateExtra\|/.test(name)),
    []
  )
  assert.equal(same + finer.length, caseNames.length)
  assert.ok(same > 1300, String(same))
})

test('P234: the same matrix with the stored times as epoch ms, and with the hidden late extras left out, gives the same plans', () => {
  const ms = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(ms)
    if (!value || typeof value !== 'object') return value
    const row = value as Record<string, number>
    if (Object.keys(row).sort().join() === 'nanoseconds,seconds') return row.seconds * 1000 + Math.floor(row.nanoseconds / 1e6)
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, ms(entry)]))
  }
  const millis = (value: unknown) => JSON.stringify(ms(JSON.parse(JSON.stringify(value))))
  for (const name of caseNames.filter((entry) => !entry.startsWith('timestampShapes|'))) {
    const [sheet, edit, writer, loaded] = name.split('|')
    const input = planInput(sheet, edit, writer, loaded === 'loaded')
    const expected = millis(planOf(input))
    assert.equal(millis(planOf({ ...input, stored: ms(input.stored) as never })), expected, `${name}: epoch ms`)
    const bare = (draft: unknown) => (draft ? { ...(draft as object), lateExtrasUnread: undefined, lateExtrasLayout: undefined } : draft) as never
    // These two edits replace the list, deleting LATE-1, and the fixture does not drop its hidden copy; the plan does
    // (`lateExtrasUnreadAfter`), as web's screen does.
    if (/^hiddenLateRows\|(owner|bad)LateExtra\|/.test(name)) continue
    assert.equal(millis(planOf({ ...input, loaded: bare(input.loaded), next: bare(input.next) })), expected, `${name}: hidden rows`)
  }
})

test('P234: with nothing loaded, JSON writes web’s fields less those whose stored time is the same to the millisecond', () => {
  const millis = (value: unknown): unknown =>
    JSON.parse(JSON.stringify(value ?? null), (_key, entry) => {
      const parts = entry && typeof entry === 'object' ? (entry.$timestamp ?? (typeof entry.seconds === 'number' ? [entry.seconds, entry.nanoseconds] : null)) : null
      return Array.isArray(parts) ? parts[0] * 1000 + Math.floor(parts[1] / 1e6) : entry
    })
  for (const name of caseNames.filter((entry) => entry.endsWith('|not loaded') && !/^timestampShapes\|.*\|makingChanges\|/.test(entry))) {
    const [sheetName, edit, writer] = name.split('|')
    const input = planInput(sheetName, edit, writer, false)
    const plan = planOf(input)
    // Web's own call: the sheets as it holds them, the stored sheet with SDK Timestamps.
    const sheet = sheets[sheetName]
    const read = () => storage.draftFromFirestoreMap(sheet.data ?? {}, { sheetDocId: sheet.data ? sheet.documentId : null, timeZone: 'Europe/London', ownerUserIds: ['u1', 'u1-old'] })
    const web = timesheetSavePlan({ ...input, stored: input.stored ? sheet.data : null, next: edits[edit](read()) as never, storedInstants: 'sdk' })
    if (plan.action === 'refused' || web.action === 'refused') {
      assert.equal(plan.refusal, web.refusal, name)
      continue
    }
    const fields = (made: TimesheetSavePlan) => ((applied(made, input.writerUserId, DOC).calls[0] as { data?: Record<string, unknown> } | undefined)?.data ?? {})
    const [mine, webs] = [fields(plan), fields(web)]
    for (const key of Object.keys(mine)) assert.ok(key in webs, `${name}: ${key}`)
    for (const key of Object.keys(webs)) {
      if (key in mine) assert.deepEqual(millis(mine[key]), millis(webs[key]), `${name}: ${key}`)
      else if (plan.action !== 'none') assert.ok(sameInstants(webs[key], storedAt(sheet.data, key)), `${name}: ${key} left out`)
    }
  }
})
const storedAt = (data: unknown, path: string) => path.split('.').reduce<unknown>((value, key) => (value as Record<string, unknown> | null | undefined)?.[key], data)
function sameInstants(written: unknown, stored: unknown): boolean {
  const row = written as { $timestamp?: number[]; seconds?: number; nanoseconds?: number } | null
  if (row?.$timestamp) {
    const ms = row.$timestamp[0] * 1000 + Math.floor(row.$timestamp[1] / 1e6)
    const held = stored as { seconds?: number; nanoseconds?: number } | Date | number | string | null
    const at =
      held instanceof Date ? held.getTime()
      : typeof held === 'number' ? (held < 1e12 ? held * 1000 : held)
      : typeof held === 'string' ? Date.parse(held)
      : (held?.seconds ?? NaN) * 1000 + Math.floor((held?.nanoseconds ?? 0) / 1e6)
    return Math.floor(at) === ms
  }
  if (Array.isArray(written)) return Array.isArray(stored) && written.every((entry, index) => sameInstants(entry, stored[index]))
  if (written && typeof written === 'object') return Object.entries(written).every(([key, entry]) => sameInstants(entry, (stored as Record<string, unknown> | null)?.[key]))
  return written === stored
}

// MARK: - The shared samples

const samples: Array<[string, string, string, string, boolean]> = [
  ["owner's first save", 'none', 'ownerExtras', 'owner', false],
  ["owner's first signature", 'none', 'ownerSigns', 'owner', false],
  ["owner's save after signing", 'signed', 'ownerNote', 'owner', true],
  ['owner signs a stored sheet', 'open', 'ownerSigns', 'owner', true],
  ["reviewer's save with decisions", 'signed', 'reviewerDecides', 'reviewer', true],
  ["reviewer's decisions while making changes", 'counterSigned', 'reviewerDecides', 'makingChanges', true],
  ['reviewer counter-signs', 'signed', 'reviewerSigns', 'reviewer', true],
  ["owner's save after the line manager signed: late extras only", 'counterSigned', 'ownerLateExtra', 'owner', true],
  ["owner's entries changed after the line manager signed: not written", 'counterSigned', 'ownerExtras', 'owner', true],
  ["owner's entries changed after signing: their signature goes", 'signed', 'ownerExtras', 'owner', true],
  ["a self-signed person's entries, once signed off by a line manager: every signature goes", 'counterSigned', 'ownerExtras', 'selfSigned', true],
  ['late extras keep the rows the reader skipped', 'hiddenLateRows', 'ownerLateExtra', 'owner', true],
  ['a no-change save', 'signed', 'nothing', 'owner', true],
  ['self-signed', 'open', 'selfSigns', 'selfSigned', true],
  ['a revision, signed', 'revision', 'ownerSigns', 'owner', true],
  ['a draft revision, reviewer', 'draftRevision', 'ownerNote', 'reviewer', true],
  ['an exported sheet, reviewer (the security rules refuse this write)', 'exported', 'nothing', 'reviewer', true],
  ['stored times in every shape, nothing loaded', 'timestampShapes', 'ownerNote', 'owner', false],
  ['ids in another letter case', 'otherCase', 'reviewerDecides', 'reviewer', true],
  ['an old sheet without the newer fields', 'old', 'ownerNote', 'owner', true],
  ['refused: an expense with no evidence', 'open', 'badExpense', 'owner', true],
  ['refused: price work with no job number', 'open', 'badPriceWork', 'owner', true],
  ['refused: a late extra with no evidence', 'counterSigned', 'badLateExtra', 'owner', true],
]

test('P234: the shared samples are these cases', () => {
  const built = JSON.parse(JSON.stringify(samples.map(([name, sheet, edit, writer, loaded]) => ({ name, sheet, documentId: sheets[sheet].documentId, input: planInput(sheet, edit, writer, loaded) }))))
  if (process.env.P234_SAMPLES_WRITE === '1') writeFileSync(SAMPLES, `${JSON.stringify(built, null, 1)}\n`)
  assert.deepEqual(JSON.parse(readFileSync(SAMPLES, 'utf8')), built)
})
