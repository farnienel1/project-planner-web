/**
 * Test only: an in-memory stand-in for `firebase/firestore` and `@/lib/firebase/config`, so a test can run web's real
 * storage code and read the exact payload of every write, in order. Never imported by app code.
 */
import { createHash } from 'node:crypto'
import Module, { createRequire } from 'node:module'

type Data = Record<string, unknown>
type Ref = { path: string; id: string }
type Filter = [field: string, op: string, value: unknown]
type Query = { path: string; filters: Filter[] }
const ID_FIELD = '__name__'

export class FakeTimestamp {
  constructor(readonly ms: number) {}
  static fromDate(date: Date) { return new FakeTimestamp(date.getTime()) }
  static fromMillis(ms: number) { return new FakeTimestamp(ms) }
  static now() { return new FakeTimestamp(Date.now()) }
  get seconds() { return Math.floor(this.ms / 1000) }
  get nanoseconds() { return (this.ms % 1000) * 1e6 }
  toDate() { return new Date(this.ms) }
  toMillis() { return this.ms }
  valueOf() { return this.ms }
  toJSON() { return { timestamp: this.ms } }
}

const sentinel = (name: string) => ({ _methodName: name })
export const store = new Map<string, Data>()
export const writes: Array<{ op: 'set' | 'merge' | 'update' | 'delete'; path: string; data: unknown }> = []
/** The live queries asked for. */
export const listened: Query[] = []
/** Every live query in the order asked for, with what it hands its answers and its errors to. */
export const listening: Array<Query & { next: (answer: unknown) => void; error?: (error: unknown) => void; stopped: boolean }> = []
/** What the last live query of a path hands its answers to. */
export const listeners = new Map<string, (answer: unknown) => void>()
/** How the last listener on a path is told the server refused it. */
export const listenerRefusals = new Map<string, (error: Error) => void>()
/** Paths whose next writes are refused (a failed settings copy). */
export const refused = new Set<string>()
/** Paths whose document, or whose whole collection from the server, cannot be read (no connection). */
export const unreadable = new Set<string>()
/** Paths whose document the rules let nobody read. */
export const hidden = new Set<string>()
/** Collections whose rule reads the stored document (`resource.data`): a read of a document that is not there is refused. */
export const missingRefused = new Set<string>()
/** Paths whose document is at Firestore's size limit: a write that makes it longer is refused. */
export const atSizeLimit = new Set<string>()
/**
 * What happens to the next transactions, as the web SDK runs them. `meanwhile`: someone else's save lands before the
 * commit, so nothing is written and the body runs again on what they saved. `lostAnswers`: the commit goes through but
 * its answer is lost, so the body runs again after its own save.
 */
export const trouble = { meanwhile: [] as Array<() => void>, lostAnswers: 0 }
/**
 * A weak signal around single writes and batches. `lostAnswers`: the next ones are saved, but the answer is lost, so the
 * SDK sends them again and the rules refuse the second one. `held`: they wait for this before they are sent.
 */
export const weakSignal = { lostAnswers: 0, held: null as Promise<void> | null }
/** What a read from the SERVER of a document or a collection says instead of its answer, by path. */
export const serverSays = new Map<string, 'permission-denied' | 'unavailable'>()
let ids = 0

const fails = (code: string) => Object.assign(new Error(code), { code })
const answered = <T>(path: string, answer: () => T): T => {
  const code = serverSays.get(path)
  if (code) throw fails(code)
  return answer()
}
/** Saves through `save`, and loses the answer when the signal is weak. */
const sent = async (save: () => void) => {
  if (weakSignal.held) await weakSignal.held
  save()
  if (weakSignal.lostAnswers > 0) {
    weakSignal.lostAnswers -= 1
    throw fails('permission-denied')
  }
}

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value))
const refOf = (path: string): Ref => ({ path, id: path.split('/').pop() as string })
const snap = (path: string) => {
  const data = store.get(path)
  return { id: refOf(path).id, ref: refOf(path), exists: () => data !== undefined, data: () => (data ? { ...data } : undefined), metadata: { fromCache: false, hasPendingWrites: false } }
}
function readDocument(ref: Ref) {
  if (unreadable.has(ref.path)) throw new Error(`no connection ${ref.path}`)
  if (hidden.has(ref.path)) throw Object.assign(new Error(`hidden ${ref.path}`), { code: 'permission-denied' })
  return ruled(ref)
}
function ruled(ref: Ref) {
  if (!store.has(ref.path) && missingRefused.has(ref.path.slice(0, ref.path.lastIndexOf('/')))) throw fails('permission-denied')
  return snap(ref.path)
}
const isDelete = (value: unknown) => (value as { _methodName?: string } | null)?._methodName === 'deleteField'
/** What `arrayUnion` holds, or null for any other value. */
const unionRows = (value: unknown) => ((value as { _methodName?: string } | null)?._methodName === 'arrayUnion' ? (value as { rows: unknown[] }).rows : null)
const outgrows = (path: string, data: Data) =>
  atSizeLimit.has(path) && JSON.stringify({ ...store.get(path), ...data }).length > JSON.stringify(store.get(path) ?? {}).length
const sizeError = () => Object.assign(new Error('maximum entity size is 1048572 bytes'), { code: 'invalid-argument' })
function write(op: 'set' | 'merge' | 'update', path: string, data: Data) {
  if (refused.has(path)) throw new Error(`refused ${path}`)
  if (outgrows(path, data)) throw sizeError()
  if (op === 'update' && !store.has(path)) throw new Error(`missing ${path}`)
  writes.push({ op, path, data: plain(data) })
  const next: Data = op === 'set' ? {} : { ...(store.get(path) ?? {}) }
  for (const [key, given] of Object.entries(data)) {
    const [map, field] = key.split('.')
    const union = unionRows(given)
    const held = Array.isArray(next[key]) ? (next[key] as unknown[]) : []
    const value = union ? [...held, ...union.filter((row) => !held.includes(row))] : given
    // As Firestore: a dotted name in an update is one field of a map.
    if (!isDelete(value) && op === 'update' && field && key.split('.').length === 2) next[map] = { ...(next[map] as Data | undefined), [field]: value }
    else if (!isDelete(value)) next[key] = value
    else if (op === 'update' && field && next[map]) next[map] = Object.fromEntries(Object.entries(next[map] as Data).filter(([name]) => name !== field))
    else delete next[key]
  }
  store.set(path, next)
}

/** The name of a field inside a map, as the web SDK's class of the same name. */
class FieldPath {
  constructor(readonly map: string, readonly field: string) {}
}
/** An update given as one object, or as field, value, field, value. */
const fieldsOf = (given: unknown[]): Data => {
  if (given.length === 1) return given[0] as Data
  const data: Data = {}
  for (let i = 0; i < given.length; i += 2) {
    const name = given[i] as string | FieldPath
    data[name instanceof FieldPath ? `${name.map}.${name.field}` : name] = given[i + 1]
  }
  return data
}

const firestore = {
  FieldPath,
  Timestamp: FakeTimestamp,
  deleteField: () => sentinel('deleteField'),
  serverTimestamp: () => sentinel('serverTimestamp'),
  arrayUnion: (...rows: unknown[]) => ({ ...sentinel('arrayUnion'), rows }),
  doc: (first: unknown, ...parts: string[]) => refOf([...((first as Ref).path ? [(first as Ref).path] : []), ...parts].join('/')),
  collection: (_db: unknown, ...parts: string[]): Query => ({ path: parts.join('/'), filters: [] }),
  where: (field: string, op: string, value: unknown): Filter => [field, op, value],
  // As Firestore: a query built on a query keeps the first one's filters.
  query: (base: Query, ...filters: Filter[]): Query => ({ ...base, filters: [...(base.filters ?? []), ...filters] }),
  getDoc: async (ref: Ref) => readDocument(ref),
  getDocFromServer: async (ref: Ref) => answered(ref.path, () => readDocument(ref)),
  getDocsFromServer: async (query: Query): Promise<unknown> =>
    unreadable.has(query.path) ? Promise.reject(new Error(`no connection ${query.path}`)) : answered(query.path, () => firestore.getDocs(query)),
  documentId: () => ID_FIELD,
  orderBy: (): Filter => ['', 'orderBy', null],
  startAfter: (): Filter => ['', 'startAfter', null],
  limit: (): Filter => ['', 'limit', null],
  // A refused collection path stands for rules that only allow a query with a filter.
  getDocs: async (query: Query) => (refused.has(query.path) && !query.filters.some(([field]) => field) ? Promise.reject(Object.assign(new Error('refused'), { code: 'permission-denied' })) : {
    docs: [...store.keys()]
      .filter((path) => path.startsWith(`${query.path}/`) && !path.slice(query.path.length + 1).includes('/'))
      .filter((path) => query.filters.every(([field, op, value]) => {
        const stored = field === ID_FIELD ? refOf(path).id : store.get(path)?.[field]
        if (op === '>=') return Number(stored) >= Number(value)
        if (op === '<') return Number(stored) < Number(value)
        return !field || (op === 'in' ? (value as unknown[]).includes(stored) : stored === value)
      }))
      .map(snap),
    metadata: { fromCache: false, hasPendingWrites: false },
  }),
  queryEqual: (a: Query, b: Query) => JSON.stringify(a) === JSON.stringify(b),
  /** The SDK makes up the id; here it says how many there were. */
  addDoc: async (into: Query, data: Data) => {
    const ref = refOf(`${into.path}/new-${[...store.keys()].filter((path) => path.startsWith(`${into.path}/`)).length + 1}`)
    await sent(() => write('set', ref.path, data))
    return ref
  },
  setDoc: (ref: Ref, data: Data, options?: { merge?: boolean }) => sent(() => write(options?.merge ? 'merge' : 'set', ref.path, data)),
  updateDoc: async (ref: Ref, data: Data) => {
    if (weakSignal.held) await weakSignal.held
    write('update', ref.path, data)
  },
  deleteDoc: async (ref: Ref) => void store.delete(ref.path),
  // All or nothing: the writes are kept until the body ends, and none is made when one of them is refused.
  runTransaction: async (_db: unknown, body: (transaction: unknown) => Promise<unknown>) => {
    for (;;) {
      const staged: Array<['set' | 'merge' | 'update' | 'delete', string, Data]> = []
      const result = await body({
        get: async (ref: Ref) => {
          if (staged.length > 0) throw new Error('A transaction reads everything before it writes.')
          return ruled(ref)
        },
        set: (ref: Ref, data: Data, options?: { merge?: boolean }) => staged.push([options?.merge ? 'merge' : 'set', ref.path, data]),
        update: (ref: Ref, ...given: unknown[]) => staged.push(['update', ref.path, fieldsOf(given)]),
        delete: (ref: Ref) => staged.push(['delete', ref.path, {}]),
      })
      const other = trouble.meanwhile.shift()
      if (other) {
        other()
        continue
      }
      const blocked = staged.find(([, path]) => refused.has(path))
      if (blocked) throw new Error(`refused ${blocked[1]}`)
      if (staged.some(([, path, data]) => outgrows(path, data))) throw sizeError()
      for (const [op, path, data] of staged) {
        if (op === 'delete') {
          store.delete(path)
          writes.push({ op, path, data })
        } else write(op, path, data)
      }
      if (trouble.lostAnswers > 0) {
        trouble.lostAnswers -= 1
        continue
      }
      return result
    }
  },
  // All or nothing, as the web SDK: kept until the commit, and none is made when one of them is refused.
  writeBatch: () => {
    const staged: Array<['set' | 'merge' | 'update' | 'delete', string, Data]> = []
    return {
      set: (ref: Ref, data: Data, options?: { merge?: boolean }) => staged.push([options?.merge ? 'merge' : 'set', ref.path, data]),
      update: (ref: Ref, data: Data) => staged.push(['update', ref.path, data]),
      delete: (ref: Ref) => staged.push(['delete', ref.path, {}]),
      commit: () => sent(() => {
        const blocked = staged.find(([, path]) => refused.has(path))
        if (blocked) throw Object.assign(new Error(`refused ${blocked[1]}`), { code: 'permission-denied' })
        for (const [op, path, data] of staged) {
          if (op === 'delete') store.delete(path)
          else write(op, path, data)
        }
      }),
    }
  },
  // Nothing arrives by itself; the test reads what was asked for, and may hand a listener its answer.
  onSnapshot: (query: Query, ...rest: unknown[]) => {
    listened.push({ path: query.path, filters: query.filters })
    const [next, error] = rest.filter((entry) => typeof entry === 'function') as Array<(answer: unknown) => void>
    const entry = { path: query.path, filters: query.filters, next, error, stopped: false }
    listening.push(entry)
    listeners.set(query.path, next)
    if (error) listenerRefusals.set(query.path, error as (error: Error) => void)
    return () => {
      entry.stopped = true
    }
  },
}

const config = { db: { fake: true }, auth: { currentUser: { uid: 'u-actor' } }, storage: null }

/** `partialWrite` may already be loaded with the real SDK, by something a test imports at its top. */
let realPartialWriteDropped = false
function dropRealPartialWrite() {
  if (realPartialWriteDropped) return
  realPartialWriteDropped = true
  const { cache } = createRequire(import.meta.url)
  for (const id of Object.keys(cache)) if (/lib[\\/]firebase[\\/]partialWrite\.ts/.test(id)) delete cache[id]
}

/** Loads one of web's own modules with the stand-ins in place. */
export function loadWithFakeFirestore<T>(path: string): T {
  dropRealPartialWrite()
  const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown }
  const real = loader._load
  loader._load = function (request: string, ...rest: unknown[]) {
    if (request === 'firebase/firestore') return firestore
    if (request.replace(/\.tsx?$/, '').endsWith('lib/firebase/config')) return config
    // The other way web's own modules ask for the database and the signed-in person.
    if (request.replace(/\.tsx?$/, '').endsWith('lib/firebase/ensureFirebase')) {
      return { ...(real.call(this, request, ...rest) as object), getFirebaseDb: () => config.db, getFirebaseAuth: () => config.auth }
    }
    return real.call(this, request, ...rest)
  }
  try {
    return createRequire(import.meta.url)(path) as T
  } finally {
    loader._load = real
  }
}

/** Empty store, no writes, and ids that come out the same every run. */
export function resetFirestore(docs: Record<string, Data> = {}) {
  store.clear()
  writes.length = 0
  listened.length = 0
  listening.length = 0
  listeners.clear()
  listenerRefusals.clear()
  refused.clear()
  unreadable.clear()
  hidden.clear()
  missingRefused.clear()
  atSizeLimit.clear()
  trouble.meanwhile.length = 0
  trouble.lostAnswers = 0
  weakSignal.lostAnswers = 0
  weakSignal.held = null
  serverSays.clear()
  ids = 0
  for (const [path, data] of Object.entries(docs)) store.set(path, data)
  globalThis.crypto.randomUUID = (() => {
    ids += 1
    const hex = createHash('sha256').update(String(ids)).digest('hex')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`
  }) as typeof globalThis.crypto.randomUUID
}

/** Sets the signed-in uid. */
export function signInAs(uid: string) {
  config.auth.currentUser.uid = uid
}
