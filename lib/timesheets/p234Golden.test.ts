/**
 * P234 (rulebook 1.139.0): golden tests of every write web's timesheet save, export stamp and revision create send to
 * Firestore. `p234Golden.json` was recorded from web's code BEFORE the save logic moved into `lib/canonical`
 * (`timesheetSavePlan`, `timesheetDocumentWriteFields`) and must never change because of the move. Regenerate only for a
 * deliberate behaviour change: `P234_GOLDEN_WRITE=1 npx tsx --test lib/timesheets/p234Golden.test.ts`.
 *
 * The Firebase SDK's reads and writes are replaced by recorders; Timestamps, `serverTimestamp()` and `deleteField()` are
 * the SDK's own. The named cases are kept whole; the matrix (every stored sheet x edit x writer x with / without a loaded
 * copy) is kept as one short sha256 a case.
 */
import { after, mock, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import Module, { createRequire } from 'node:module'
import { edits, NOW, ORG, storedSheets, writers, type GoldenDraft, type GoldenStorage } from './p234Golden.fixtures.ts'

const GOLDEN = new URL('./p234Golden.json', import.meta.url)
const WRITE = process.env.P234_GOLDEN_WRITE === '1'
const golden: Record<string, unknown> = WRITE ? {} : JSON.parse(readFileSync(GOLDEN, 'utf8'))
const recorded: Record<string, unknown> = {}

// MARK: - The recording SDK

const requireHere = createRequire(import.meta.url)
const sdk = requireHere('firebase/firestore') as Record<string, unknown> & { Timestamp: { new (s: number, n: number): unknown } }
const { Timestamp } = sdk

let documents: Record<string, Record<string, unknown> | 'unreadable'> = {}
let calls: Array<{ op: string; path: string; data?: unknown; options?: unknown }> = []
const auth: { currentUser: { uid: string } | null } = { currentUser: { uid: 'u1' } }

type Ref = { path: string; id: string }
const docRef = (_db: unknown, ...segments: string[]): Ref => ({ path: segments.join('/'), id: segments[segments.length - 1] })
const snapshot = (ref: Ref) => {
  const held = documents[ref.id]
  if (held === 'unreadable') throw new Error('unavailable')
  return { id: ref.id, exists: () => held !== undefined, data: () => held }
}
const record = (op: string) => async (ref: Ref, data?: unknown, options?: unknown) => {
  calls.push({ op, path: ref.path, data: plain(data), ...(options === undefined ? {} : { options }) })
}
const recording = {
  ...sdk,
  doc: docRef,
  getDoc: async (ref: Ref) => snapshot(ref),
  setDoc: record('set'),
  updateDoc: record('update'),
  runTransaction: async (_db: unknown, body: (transaction: unknown) => Promise<unknown>) =>
    body({
      get: async (ref: Ref) => snapshot(ref),
      set: (ref: Ref, data: unknown, options?: unknown) => void record('tx.set')(ref, data, options),
      update: (ref: Ref, data: unknown) => void record('tx.update')(ref, data),
      delete: (ref: Ref) => void record('tx.delete')(ref),
    }),
}

function plain(value: unknown): unknown {
  if (value === undefined) return { $undefined: true }
  if (value === null || typeof value !== 'object') return value
  if (value instanceof (Timestamp as unknown as new () => object)) {
    const at = value as { seconds: number; nanoseconds: number }
    return { $timestamp: [at.seconds, at.nanoseconds] }
  }
  if (value instanceof Date) return { $date: value.getTime() }
  const sentinel = (value as { _methodName?: string })._methodName
  if (sentinel) return { $sentinel: sentinel }
  if (Array.isArray(value)) return value.map(plain)
  // Keys sorted: Firestore maps have no order.
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, entry]) => [key, plain(entry)]))
}

const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown }
const load = loader._load
loader._load = function (this: unknown, request: string, ...rest: unknown[]) {
  if (request === 'firebase/firestore') return recording
  if (/lib\/firebase\/config(\.ts)?$/.test(request)) return { auth, db: {} }
  return load.call(this, request, ...rest)
}
mock.timers.enable({ apis: ['Date'], now: NOW })
const storage = requireHere('./timesheetStorage.ts') as GoldenStorage
loader._load = load

after(() => {
  if (WRITE) writeFileSync(GOLDEN, `${JSON.stringify(recorded, null, 1)}\n`)
})

function keep(name: string, value: unknown) {
  const held = JSON.parse(JSON.stringify(value)) as unknown
  if (WRITE) recorded[name] = held
  else assert.deepEqual(held, golden[name], name)
}

async function run(uid: string, held: typeof documents, body: () => Promise<unknown>) {
  documents = held
  calls = []
  auth.currentUser = { uid }
  let result: unknown
  try {
    result = plain((await body()) ?? null)
  } catch (error) {
    result = { $error: (error as Error).message }
  }
  return { calls, result }
}

const TS = Timestamp as unknown as new (s: number, n: number) => unknown
const sheets = storedSheets(TS)
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16)

function saveAsWritten(sheetName: string, editName: string, writerName: string, withBase: boolean) {
  const sheet = sheets[sheetName]
  const writer = writers[writerName]
  const read = (): GoldenDraft =>
    storage.draftFromFirestoreMap(sheet.data ?? {}, { sheetDocId: sheet.data ? sheet.documentId : null, timeZone: 'Europe/London', ownerUserIds: ['u1', 'u1-old'] })
  const draft = edits[editName](read())
  return run(writer.uid, sheet.missing || !sheet.data ? {} : { [sheet.documentId]: sheet.unreadable ? 'unreadable' : sheet.data }, () =>
    storage.saveTimesheetDraft({
      organizationId: ORG,
      userId: 'u1',
      weekStart: sheet.weekStart,
      weekEnd: sheet.weekEnd,
      draft,
      timeZone: 'Europe/London',
      documentId: sheet.data ? sheet.documentId : null,
      access: writer.access,
      base: withBase ? read() : null,
    })
  )
}

/** The recording is of what is saved. A new signature is saved in a transaction since 26 Dec: the same write, one locked step. */
async function save(...what: Parameters<typeof saveAsWritten>) {
  const { calls, result } = await saveAsWritten(...what)
  return { calls: calls.map((call) => ({ ...call, op: call.op.replace(/^tx\./, '') })), result }
}

test('P234 save: a new signature is one locked step, any other save is not', async () => {
  const ops = async (...what: Parameters<typeof saveAsWritten>) => (await saveAsWritten(...what)).calls.map((call) => call.op)
  assert.deepEqual(await ops('none', 'ownerSigns', 'owner', false), ['tx.set'])
  assert.deepEqual(await ops('open', 'ownerSigns', 'owner', true), ['tx.update'])
  assert.deepEqual(await ops('signed', 'reviewerSigns', 'reviewer', true), ['tx.update'])
  assert.deepEqual(await ops('signed', 'ownerNote', 'owner', true), ['update'])
  assert.deepEqual(await ops('none', 'ownerExtras', 'owner', false), ['set'])
})

const named: Array<[string, string, string, string, boolean]> = [
  ["owner's first save", 'none', 'ownerExtras', 'owner', false],
  ["owner's first signature", 'none', 'ownerSigns', 'owner', false],
  ["owner's save after signing", 'signed', 'ownerNote', 'owner', true],
  ['owner signs a stored sheet', 'open', 'ownerSigns', 'owner', true],
  ["reviewer's save with decisions", 'signed', 'reviewerDecides', 'reviewer', true],
  ["reviewer's save with decisions while making changes", 'counterSigned', 'reviewerDecides', 'makingChanges', true],
  ['reviewer counter-signs', 'signed', 'reviewerSigns', 'reviewer', true],
  ["reviewer's first save", 'none', 'reviewerDecides', 'reviewer', false],
  ["owner's save after the line manager signed (late extras only)", 'counterSigned', 'ownerLateExtra', 'owner', true],
  ["owner's entries after the line manager signed", 'counterSigned', 'ownerExtras', 'owner', true],
  // Release B (owner decision 23 Dec): changing entries on a signed sheet takes the signature off in the same write.
  ["owner's entries after signing: their signature goes", 'signed', 'ownerExtras', 'owner', true],
  ["a self-signed person's entries after signing: their signature goes", 'signed', 'ownerExtras', 'selfSigned', true],
  ["a self-signed person's entries, once signed off by a line manager: that sign-off goes too", 'counterSigned', 'ownerExtras', 'selfSigned', true],
  ['late extras keep the rows the reader skipped', 'hiddenLateRows', 'ownerLateExtra', 'owner', true],
  ['a no-change save', 'signed', 'nothing', 'owner', true],
  ['a no-change reviewer save', 'counterSigned', 'nothing', 'reviewer', true],
  ['self-signed', 'open', 'selfSigns', 'selfSigned', true],
  ['revision', 'revision', 'ownerSigns', 'owner', true],
  ['draft revision', 'draftRevision', 'reviewerDecides', 'reviewer', true],
  ['exported sheet', 'exported', 'ownerNote', 'owner', true],
  ['exported sheet, reviewer', 'exported', 'reviewerDecides', 'reviewer', true],
  ['stored timestamps in every shape', 'timestampShapes', 'ownerNote', 'owner', true],
  ['stored timestamps in every shape, nothing loaded', 'timestampShapes', 'ownerNote', 'owner', false],
  ['ids in another letter case', 'otherCase', 'reviewerDecides', 'reviewer', true],
  ['an old sheet lacking newer fields', 'old', 'ownerNote', 'owner', true],
  ['an old sheet lacking newer fields, reviewer', 'old', 'reviewerDecides', 'reviewer', false],
  ['an unreadable sheet', 'unreadable', 'ownerNote', 'owner', false],
  ['refused: an expense with no evidence', 'open', 'badExpense', 'owner', true],
  ['refused: price work with no job number', 'open', 'badPriceWork', 'owner', true],
  ['refused: a late extra with no evidence', 'counterSigned', 'badLateExtra', 'owner', true],
]
for (const [name, sheet, edit, writer, withBase] of named) {
  test(`P234 save: ${name}`, async () => keep(name, await save(sheet, edit, writer, withBase)))
}

test('P234 save: every stored sheet x edit x writer x loaded copy', async () => {
  const out: Record<string, string> = {}
  for (const sheet of Object.keys(sheets)) {
    // An unreadable read waits 350 ms and retries: its named case covers it.
    if (sheets[sheet].unreadable) continue
    for (const edit of Object.keys(edits)) {
      for (const writer of Object.keys(writers)) {
        for (const loaded of [true, false]) out[`${sheet}|${edit}|${writer}|${loaded ? 'loaded' : 'not loaded'}`] = digest(await save(sheet, edit, writer, loaded))
      }
    }
  }
  keep('matrix', out)
})

test('P234: the stored map of every sheet', () => {
  for (const [name, sheet] of Object.entries(sheets)) {
    const draft = storage.draftFromFirestoreMap(sheet.data ?? {}, { sheetDocId: sheet.documentId, timeZone: 'Europe/London', ownerUserIds: ['u1'] })
    keep(`map: ${name}`, plain(storage.draftToFirestoreMap(draft)))
  }
})

test('P234: export stamp and revision create', async () => {
  for (const name of ['counterSigned', 'signed', 'exported', 'hiddenLateRows', 'revision', 'timestampShapes']) {
    const sheet = sheets[name]
    keep(`export: ${name}`, await run('m1', { [sheet.documentId]: sheet.data! }, () =>
      storage
        .stampTimesheetExport({
          organizationId: ORG, userId: 'u1', weekStart: sheet.weekStart, exportedAt: new Date(NOW), timeZone: 'Europe/London', documentId: sheet.documentId, ownerUserIds: ['u1'],
          build: (draft: GoldenDraft) => ({ draft }),
        })
        .then((stamp) => stamp.result)
    ))
    for (const writerIsSubject of [true, false]) {
      keep(`revise: ${name}, ${writerIsSubject ? 'the person' : 'a reviewer'}`, await run(writerIsSubject ? 'u1' : 'm1', { [sheet.documentId]: sheet.data! }, () =>
        storage.createTimesheetRevision({ organizationId: ORG, previousDocumentId: sheet.documentId, writerIsSubject, liveLines: [], draft: !writerIsSubject })
      ))
    }
  }
})

test('Release B: the save says when it took off a signature made on another device, and never otherwise', async () => {
  const sheet = sheets.signed
  const read = (data: Record<string, unknown>) => storage.draftFromFirestoreMap(data, { sheetDocId: sheet.documentId, timeZone: 'Europe/London', ownerUserIds: ['u1', 'u1-old'] })
  const { operativeSignedAt, operativeSignedByName, operativeSignatureImageBase64, ...unsigned } = sheet.data!
  assert.ok(operativeSignedAt && operativeSignedByName !== operativeSignatureImageBase64)
  for (const [edit, says] of [['ownerExtras', 1], ['ownerNote', 0]] as const) {
    let said = 0
    const base = read(unsigned)
    const save = storage.saveTimesheetDraft as unknown as (input: Record<string, unknown>) => Promise<unknown>
    const { result } = await run('u1', { [sheet.documentId]: sheet.data! }, () =>
      save({
        organizationId: ORG, userId: 'u1', weekStart: sheet.weekStart, weekEnd: sheet.weekEnd, draft: edits[edit](read(unsigned)), timeZone: 'Europe/London', documentId: sheet.documentId,
        access: writers.owner.access, base, onSignatureRemoved: () => (said += 1),
      })
    )
    assert.equal((result as { $error?: string } | null)?.$error, undefined)
    assert.equal(said, says, edit)
    assert.equal(calls.some((call) => 'operativeSignedAt' in ((call.data ?? {}) as object)), says === 1, edit)
  }
})
