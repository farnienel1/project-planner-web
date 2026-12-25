/**
 * Rulebook 1.168.0 §22 "Saving a variation" (P658, P659): web's own storage code against the emulator with the real
 * rules, as an admin and as a manager on two separate clients.
 *
 * - Two people add at the same moment: never the same number.
 * - The answer to a save is lost on the way back: the save is kept, once.
 * - No connection: the save fails and says so; pressed again when it is back, it is saved once.
 * - Variations an older iPhone filed under the job's id in capitals are read by a manager too.
 *
 *   npm run test:rules
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import Module, { createRequire } from 'node:module'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing'
import * as firestore from 'firebase/firestore'
import { claimsContext } from './authClaimsContext.ts'
import { stableManagerId } from '../lib/canonical/staffAccess.ts'
import { variationRenumberFailedMessage } from '../lib/canonical/variations.ts'

type Storage = typeof import('../lib/variations/variationStorage.ts')
type Data = Record<string, unknown>

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.FIRESTORE_EMULATOR_PORT || 8080)
const PROJECT = 'demo-variation-saves-1168'
const ORG = 'org-vs'
const ADMIN = 'vs-admin'
const MANAGER = 'vs-manager'

let env: RulesTestEnvironment
/** The same emulator through `line`, a connection the test can cut. */
let farEnv: RulesTestEnvironment
let line: Awaited<ReturnType<typeof openLine>>

/** A TCP line to the emulator: `silent` drops everything the server answers, `down` refuses every connection. */
async function openLine() {
  const sockets = new Set<net.Socket>()
  const state = { silent: false, down: false }
  const server = net.createServer((client) => {
    if (state.down) return void client.destroy()
    const upstream = net.connect(PORT, '127.0.0.1')
    for (const socket of [client, upstream]) {
      sockets.add(socket)
      socket.on('error', () => undefined)
      socket.on('close', () => {
        sockets.delete(socket)
        client.destroy()
        upstream.destroy()
      })
    }
    client.on('data', (chunk) => upstream.write(chunk))
    upstream.on('data', (chunk) => {
      if (!state.silent) client.write(chunk)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const cut = () => sockets.forEach((socket) => socket.destroy())
  return { port: (server.address() as net.AddressInfo).port, state, cut, close: () => { cut(); server.close() } }
}

/** What runs when a transaction's body has ended, just before its commit is sent. */
let beforeCommit: (() => void) | null = null
let bodies = 0

/** Web's storage code with its own copy of every module, signed in as one person. */
async function webAs(uid: string, from = env): Promise<Storage> {
  const db = (await claimsContext(from, uid, { email: `${uid}@test.com` })).firestore()
  const sdk = {
    ...firestore,
    runTransaction: (target: never, body: (transaction: firestore.Transaction) => Promise<unknown>) =>
      firestore.runTransaction(target, async (transaction) => {
        bodies += 1
        const result = await body(transaction)
        beforeCommit?.()
        return result
      }),
  }
  const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown }
  const real = loader._load
  const load = createRequire(import.meta.url)
  for (const key of Object.keys(load.cache)) if (key.startsWith(path.join(root, 'lib'))) delete load.cache[key]
  loader._load = function (request: string, ...rest: unknown[]) {
    if (request === 'firebase/firestore') return sdk
    if (request.replace(/\.tsx?$/, '').endsWith('lib/firebase/config')) return { db, auth: { currentUser: { uid } }, storage: null }
    return real.call(this, request, ...rest)
  }
  try {
    return load('../lib/variations/variationStorage.ts') as Storage
  } finally {
    loader._load = real
  }
}

const stored = (id: string, number: number, jobId: string): Data => ({
  id, orgId: ORG, parentId: jobId, parentType: 'project', parentName: 'Job', origin: 'app', voNumber: `VO-00${number}`, sequence: number,
  voNumberLocked: false, numberHistory: [], heading: `Heading ${number}`, description: '', status: 'open', labour: [], materials: [],
  customLines: [], subcontractorLines: [], evidence: [], isDeleted: false, createdByUid: ADMIN, createdByName: 'A', updatedByUid: ADMIN,
  createdAt: firestore.Timestamp.fromMillis(1_780_000_000_000), updatedAt: firestore.Timestamp.fromMillis(1_780_000_000_000),
  statusHistory: [], submittedAt: null, closedAt: null,
})

/** A job with VO-001 and VO-002, saved in all three places; `filedUnder` is the job id its variations carry. */
async function seedJob(jobId: string, filedUnder = jobId) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore()
    const at = (...parts: string[]) => firestore.doc(db as never, 'organizations', ORG, ...parts)
    await firestore.setDoc(at('projects', jobId), { jobNumber: 'J1', managerIds: [MANAGER], managerUserIds: [MANAGER] })
    await firestore.setDoc(at('variationTrackers', jobId), { parentId: jobId, parentType: 'project', enabled: true, prefix: 'VO-', padding: 3, version: 1 })
    const rows = [1, 2].map((n) => stored(`${jobId}-v${n}`, n, filedUnder))
    for (const row of rows) {
      await firestore.setDoc(at('variations', String(row.id)), row)
      await firestore.setDoc(at('settings', `variationItem_${row.id}`), { ...row, recordType: 'variationItem', organizationId: ORG })
    }
    await firestore.setDoc(at('settings', `variations_${filedUnder}`), { parentId: filedUnder, parentType: 'project', organizationId: ORG, recordType: 'variationLog', items: rows })
  })
}

/** Every variation of the job and its log entries, read with the rules off. */
async function saved(jobId: string): Promise<{ rows: Data[]; log: Data[] }> {
  let out = { rows: [] as Data[], log: [] as Data[] }
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as never
    const forms = [...new Set([jobId, stableManagerId(jobId)])]
    const rows = await firestore.getDocs(firestore.query(firestore.collection(db, 'organizations', ORG, 'variations'), firestore.where('parentId', 'in', forms)))
    const log = await firestore.getDoc(firestore.doc(db, 'organizations', ORG, 'settings', `variations_${jobId}`))
    out = { rows: rows.docs.map((entry) => entry.data()), log: ((log.data()?.items as Data[] | undefined) ?? []) }
  })
  return out
}
const numbersOf = (rows: Data[]) => rows.map((row) => String(row.voNumber)).sort()

const addTo = (web: Storage, uid: string, jobId: string, extra: Partial<Parameters<Storage['createVariation']>[0]> = {}) =>
  web.createVariation({
    organizationId: ORG, parentType: 'project', parentId: jobId, parentName: 'Job', origin: 'app', voNumber: 'VO-003', heading: `Added by ${uid}`,
    description: 'Text', labour: [], materials: [], evidence: [], actor: { uid, name: uid }, tracker: web.emptyTracker(jobId, 'project'), ...extra,
  })
/** The rows both people had on screen when they opened the form. */
const screen = (web: Storage, jobId: string) => [1, 2].map((n) => web.variationFromFirestore(`${jobId}-v${n}`, stored(`${jobId}-v${n}`, n, jobId)))

test.before(async () => {
  const rules = readFileSync(path.join(root, 'firestore.rules'), 'utf8')
  env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { rules, host: '127.0.0.1', port: PORT } })
  line = await openLine()
  farEnv = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: '127.0.0.1', port: line.port } })
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as never
    await firestore.setDoc(firestore.doc(db, 'organizations', ORG), { name: 'Saves Ltd', creatorUserId: ADMIN, members: { [ADMIN]: 'admin', [MANAGER]: 'manager' } })
    await firestore.setDoc(firestore.doc(db, 'users', ADMIN), { email: `${ADMIN}@test.com`, organizationId: ORG, role: 'admin', adminAccess: true, isSuperAdmin: true, passwordSet: true })
    await firestore.setDoc(firestore.doc(db, 'users', MANAGER), { email: `${MANAGER}@test.com`, organizationId: ORG, role: 'manager', manager: true, permissions: { manager: true, operativeMode: false }, passwordSet: true })
  })
})

test.after(async () => {
  line?.close()
  await Promise.all([env?.cleanup(), farEnv?.cleanup()])
})

test('two people add at the same moment: one gets VO-003, the other is told it is used', async () => {
  const [admin, manager] = [await webAs(ADMIN), await webAs(MANAGER)]
  for (let round = 0; round < 3; round += 1) {
    const jobId = `at-once-${round}`
    await seedJob(jobId)
    const existingRows = screen(admin, jobId)
    const results = await Promise.allSettled([addTo(admin, ADMIN, jobId, { existingRows }), addTo(manager, MANAGER, jobId, { existingRows })])
    const refusals = results.flatMap((result) => (result.status === 'rejected' ? [(result.reason as Error).message] : []))
    assert.deepEqual(refusals, ['VO-003 is already used on this job. Pick another number.'], `round ${round}`)
    const { rows, log } = await saved(jobId)
    assert.deepEqual(numbersOf(rows), ['VO-001', 'VO-002', 'VO-003'])
    assert.deepEqual(numbersOf(log), ['VO-001', 'VO-002', 'VO-003'])
  }
})

test('two quick adds at the same moment take the next two numbers and places', async () => {
  const [admin, manager] = [await webAs(ADMIN), await webAs(MANAGER)]
  await seedJob('quick')
  const existingRows = screen(admin, 'quick')
  const quick = { existingRows, origin: 'tracker' as const, voNumber: undefined }
  await Promise.all([addTo(admin, ADMIN, 'quick', quick), addTo(manager, MANAGER, 'quick', quick)])
  const { rows, log } = await saved('quick')
  assert.deepEqual(rows.map((row) => [row.voNumber, row.sequence]).sort(), [['VO-001', 1], ['VO-002', 2], ['VO-003', 3], ['VO-004', 4]])
  assert.deepEqual(numbersOf(log), numbersOf(rows))
})

test('an add and a typed number at the same moment never end on one number', async () => {
  const [admin, manager] = [await webAs(ADMIN), await webAs(MANAGER)]
  for (let round = 0; round < 3; round += 1) {
    const jobId = `change-${round}`
    await seedJob(jobId)
    const existingRows = screen(admin, jobId)
    const results = await Promise.allSettled([
      addTo(manager, MANAGER, jobId, { existingRows }),
      admin.changeVariationNumber({
        organizationId: ORG, parentId: jobId, parentType: 'project', variationId: `${jobId}-v2`, typed: '3', confirmedReuse: false, screenRows: existingRows,
        role: { isAdmin: true, isSuperAdmin: false, isManager: false, isOperativeMode: false } as never, managesJob: false, actor: { uid: ADMIN, name: 'A' },
      }),
    ])
    assert.equal(results.filter((result) => result.status === 'rejected').length, 1, `round ${round}`)
    const { rows, log } = await saved(jobId)
    assert.equal(new Set(numbersOf(rows)).size, rows.length, `${numbersOf(rows)}`)
    assert.deepEqual(numbersOf(log), numbersOf(rows))
  }
})

test('the answer to a save is lost: it runs again, keeps its own save and is saved once', async () => {
  await seedJob('lost')
  const manager = await webAs(MANAGER, farEnv)
  const existingRows = screen(manager, 'lost')
  bodies = 0
  beforeCommit = () => {
    beforeCommit = null
    // The commit goes out; nothing comes back. Once it is stored the connection drops, as on a bad signal.
    line.state.silent = true
    void (async () => {
      for (let i = 0; i < 100 && (await saved('lost')).rows.length < 3; i += 1) await new Promise((resolve) => setTimeout(resolve, 50))
      line.cut()
      line.state.silent = false
    })()
  }
  const row = await addTo(manager, MANAGER, 'lost', { id: 'LOST-1', existingRows })
  assert.equal(bodies, 2, 'the web SDK ran the save again')
  assert.deepEqual([row.id, row.voNumber, row.sequence], ['LOST-1', 'VO-003', 3])
  const { rows, log } = await saved('lost')
  assert.deepEqual(numbersOf(rows), ['VO-001', 'VO-002', 'VO-003'])
  assert.deepEqual(numbersOf(log), ['VO-001', 'VO-002', 'VO-003'])
})

/**
 * After every refused try the client waits longer before it connects again, on a slow machine longer than one save keeps
 * trying. So the first press after the line is back can still say "no connection"; the person presses again, as here.
 */
async function pressAgainWhileOffline<T>(press: () => Promise<T>): Promise<T> {
  for (let left = 5; ; left -= 1) {
    try {
      return await press()
    } catch (error) {
      if ((error as { code?: string }).code !== 'unavailable' || left === 0) throw error
    }
  }
}

test('no connection: the save fails with the online-only words; saved again when it is back, it is there once', async () => {
  await seedJob('offline')
  const manager = await webAs(MANAGER, farEnv)
  const existingRows = screen(manager, 'offline')
  line.state.down = true
  line.cut()
  await assert.rejects(addTo(manager, MANAGER, 'offline', { id: 'OFF-1', existingRows }), { code: 'unavailable' })
  assert.equal((await saved('offline')).rows.length, 2, 'nothing waits to be sent later')
  line.state.down = false
  for (const heading of ['First press back', 'Pressed once more']) {
    const row = await pressAgainWhileOffline(() => addTo(manager, MANAGER, 'offline', { id: 'OFF-1', existingRows, heading }))
    assert.deepEqual([row.id, row.voNumber, row.heading], ['OFF-1', 'VO-003', heading])
  }
  const { rows, log } = await saved('offline')
  assert.deepEqual(numbersOf(rows), ['VO-001', 'VO-002', 'VO-003'])
  assert.equal(log.find((item) => item.id === 'OFF-1')?.heading, 'Pressed once more')
})

test('a manager reads the variations filed under the job id in capitals; their numbers are not given out again', async () => {
  const jobId = '7c0f2b1a-1111-4222-8333-444455556666'
  await seedJob(jobId, stableManagerId(jobId))
  const manager = await webAs(MANAGER)
  await assert.rejects(addTo(manager, MANAGER, jobId, { voNumber: 'VO-002' }), /VO-002 is already used on this job/)
  const row = await addTo(manager, MANAGER, jobId, { voNumber: undefined })
  assert.deepEqual([row.voNumber, row.sequence, row.parentId], ['VO-003', 3, jobId])
})

/** Fills the job's log so that no entry fits any more: Firestore refuses a document over 1 MiB (1,048,576 bytes). */
async function fillLog(jobId: string) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    const ref = firestore.doc(ctx.firestore() as never, 'organizations', ORG, 'settings', `variations_${jobId}`)
    const items = (await firestore.getDoc(ref)).data()?.items as Data[]
    // The longest description of VO-002 (which never moves below) that is accepted, to 16 bytes.
    let [fits, over] = [1_040_000, 1_048_576]
    while (over - fits > 16) {
      const size = Math.floor((fits + over) / 2)
      const write = firestore.setDoc(ref, { items: [items[0], { ...items[1], description: 'x'.repeat(size) }], updatedAt: firestore.Timestamp.now() }, { merge: true })
      if (await write.then(() => true, () => false)) fits = size
      else over = size
    }
  })
}

test('a log at the 1 MiB limit: the variation is saved with the copy warning, and two at once still never share a number', async () => {
  const [admin, manager] = [await webAs(ADMIN), await webAs(MANAGER)]
  await seedJob('full')
  await fillLog('full')
  const existingRows = screen(admin, 'full')
  const results = await Promise.allSettled([addTo(admin, ADMIN, 'full', { existingRows }), addTo(manager, MANAGER, 'full', { existingRows })])
  assert.deepEqual(results.flatMap((result) => (result.status === 'rejected' ? [(result.reason as Error).message] : [])), ['VO-003 is already used on this job. Pick another number.'])
  assert.deepEqual(results.flatMap((result) => (result.status === 'fulfilled' ? result.value.saveOutcome.copiesFailed : [])), ['log'])
  const { rows, log } = await saved('full')
  assert.deepEqual([numbersOf(rows), log.length], [['VO-001', 'VO-002', 'VO-003'], 2])

  const live = rows.map((row) => manager.variationFromFirestore(String(row.id), row))
  const third = String(rows.find((row) => row.voNumber === 'VO-003')?.id)
  const moved = await manager.applyVariationOrder({
    organizationId: ORG, parentId: 'full', order: [third, 'full-v2', 'full-v1'], baseRows: live, tracker: await manager.loadVariationTracker(ORG, 'full'), actor: { uid: MANAGER, name: 'M' },
  })
  assert.equal(moved.changed.length, 2)
  assert.deepEqual([...moved.copiesFailed].sort(), moved.changed.map((change) => change.id).sort())
})

test('a manager is refused the order of old variations on a job whose id is not a UUID (rules); nothing is written', async () => {
  await seedJob('job_not_uuid', stableManagerId('job_not_uuid'))
  const manager = await webAs(MANAGER)
  const { rows } = await saved('job_not_uuid')
  const baseRows = rows.map((row) => manager.variationFromFirestore(String(row.id), row))
  const drag = manager.applyVariationOrder({
    organizationId: ORG, parentId: 'job_not_uuid', order: ['job_not_uuid-v2', 'job_not_uuid-v1'], baseRows, tracker: await manager.loadVariationTracker(ORG, 'job_not_uuid'), actor: { uid: MANAGER, name: 'M' },
  })
  await assert.rejects(drag, (error: Error & { code?: string }) => {
    // On the live site the message is "Missing or insufficient permissions." (the emulator adds the rule lines).
    assert.match(variationRenumberFailedMessage(error.message), /^Nothing was renumbered: /)
    return error.code === 'permission-denied'
  })
  assert.deepEqual((await saved('job_not_uuid')).rows, rows)
})

test('dragging the order writes every changed number to the log once, with the rules on', async () => {
  await seedJob('drag')
  const manager = await webAs(MANAGER)
  const baseRows = screen(manager, 'drag')
  const moved = await manager.applyVariationOrder({
    organizationId: ORG, parentId: 'drag', order: ['drag-v2', 'drag-v1'], baseRows, tracker: await manager.loadVariationTracker(ORG, 'drag'), actor: { uid: MANAGER, name: 'M' },
  })
  assert.deepEqual([moved.changed.length, moved.copiesFailed], [2, []])
  const { rows, log } = await saved('drag')
  const places = (list: Data[]) => list.map((item) => [item.id, item.voNumber, item.sequence]).sort()
  assert.deepEqual(places(log), places(rows))
})
