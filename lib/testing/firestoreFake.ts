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

export class FakeTimestamp {
  constructor(readonly ms: number) {}
  static fromDate(date: Date) { return new FakeTimestamp(date.getTime()) }
  static fromMillis(ms: number) { return new FakeTimestamp(ms) }
  static now() { return new FakeTimestamp(Date.now()) }
  get seconds() { return Math.floor(this.ms / 1000) }
  get nanoseconds() { return (this.ms % 1000) * 1e6 }
  toDate() { return new Date(this.ms) }
  toMillis() { return this.ms }
  toJSON() { return { timestamp: this.ms } }
}

const sentinel = (name: string) => ({ _methodName: name })
export const store = new Map<string, Data>()
export const writes: Array<{ op: 'set' | 'merge' | 'update'; path: string; data: unknown }> = []
/** The live queries asked for. */
export const listened: Query[] = []
/** Paths whose next writes are refused (a failed settings copy). */
export const refused = new Set<string>()
/** Paths whose document cannot be read (no connection). */
export const unreadable = new Set<string>()
/** Paths whose document is at Firestore's size limit: a write that makes it longer is refused. */
export const atSizeLimit = new Set<string>()
/**
 * What happens to the next transactions, as the web SDK runs them. `meanwhile`: someone else's save lands before the
 * commit, so nothing is written and the body runs again on what they saved. `lostAnswers`: the commit goes through but
 * its answer is lost, so the body runs again after its own save.
 */
export const trouble = { meanwhile: [] as Array<() => void>, lostAnswers: 0 }
let ids = 0

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value))
const refOf = (path: string): Ref => ({ path, id: path.split('/').pop() as string })
const snap = (path: string) => {
  const data = store.get(path)
  return { id: refOf(path).id, ref: refOf(path), exists: () => data !== undefined, data: () => (data ? { ...data } : undefined) }
}
const isDelete = (value: unknown) => (value as { _methodName?: string } | null)?._methodName === 'deleteField'
const outgrows = (path: string, data: Data) =>
  atSizeLimit.has(path) && JSON.stringify({ ...store.get(path), ...data }).length > JSON.stringify(store.get(path) ?? {}).length
const sizeError = () => Object.assign(new Error('maximum entity size is 1048572 bytes'), { code: 'invalid-argument' })
function write(op: 'set' | 'merge' | 'update', path: string, data: Data) {
  if (refused.has(path)) throw new Error(`refused ${path}`)
  if (outgrows(path, data)) throw sizeError()
  if (op === 'update' && !store.has(path)) throw new Error(`missing ${path}`)
  writes.push({ op, path, data: plain(data) })
  const next: Data = op === 'set' ? {} : { ...(store.get(path) ?? {}) }
  for (const [key, value] of Object.entries(data)) {
    if (isDelete(value)) delete next[key]
    else next[key] = value
  }
  store.set(path, next)
}

const firestore = {
  Timestamp: FakeTimestamp,
  deleteField: () => sentinel('deleteField'),
  serverTimestamp: () => sentinel('serverTimestamp'),
  doc: (first: unknown, ...parts: string[]) => refOf([...((first as Ref).path ? [(first as Ref).path] : []), ...parts].join('/')),
  collection: (_db: unknown, ...parts: string[]): Query => ({ path: parts.join('/'), filters: [] }),
  where: (field: string, op: string, value: unknown): Filter => [field, op, value],
  // As Firestore: a query built on a query keeps the first one's filters.
  query: (base: Query, ...filters: Filter[]): Query => ({ ...base, filters: [...(base.filters ?? []), ...filters] }),
  getDoc: async (ref: Ref) => {
    if (unreadable.has(ref.path)) throw new Error(`no connection ${ref.path}`)
    return snap(ref.path)
  },
  getDocFromServer: async (ref: Ref) => snap(ref.path),
  documentId: () => '__name__',
  orderBy: (): Filter => ['', 'orderBy', null],
  startAfter: (): Filter => ['', 'startAfter', null],
  limit: (): Filter => ['', 'limit', null],
  // A refused collection path stands for rules that only allow a query with a filter.
  getDocs: async (query: Query) => (refused.has(query.path) && !query.filters.some(([field]) => field) ? Promise.reject(Object.assign(new Error('refused'), { code: 'permission-denied' })) : {
    docs: [...store.keys()]
      .filter((path) => path.startsWith(`${query.path}/`) && !path.slice(query.path.length + 1).includes('/'))
      .filter((path) => query.filters.every(([field, op, value]) => !field || (op === 'in' ? (value as unknown[]).includes(store.get(path)?.[field]) : store.get(path)?.[field] === value)))
      .map(snap),
  }),
  setDoc: async (ref: Ref, data: Data, options?: { merge?: boolean }) => write(options?.merge ? 'merge' : 'set', ref.path, data),
  updateDoc: async (ref: Ref, data: Data) => write('update', ref.path, data),
  deleteDoc: async (ref: Ref) => void store.delete(ref.path),
  // All or nothing: the writes are kept until the body ends, and none is made when one of them is refused.
  runTransaction: async (_db: unknown, body: (transaction: unknown) => Promise<unknown>) => {
    for (;;) {
      const staged: Array<['set' | 'merge' | 'update', string, Data]> = []
      const result = await body({
        get: async (ref: Ref) => {
          if (staged.length > 0) throw new Error('A transaction reads everything before it writes.')
          return snap(ref.path)
        },
        set: (ref: Ref, data: Data, options?: { merge?: boolean }) => staged.push([options?.merge ? 'merge' : 'set', ref.path, data]),
        update: (ref: Ref, data: Data) => staged.push(['update', ref.path, data]),
      })
      const other = trouble.meanwhile.shift()
      if (other) {
        other()
        continue
      }
      const blocked = staged.find(([, path]) => refused.has(path))
      if (blocked) throw new Error(`refused ${blocked[1]}`)
      if (staged.some(([, path, data]) => outgrows(path, data))) throw sizeError()
      for (const [op, path, data] of staged) write(op, path, data)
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
      commit: async () => {
        const blocked = staged.find(([, path]) => refused.has(path))
        if (blocked) throw new Error(`refused ${blocked[1]}`)
        for (const [op, path, data] of staged) {
          if (op === 'delete') store.delete(path)
          else write(op, path, data)
        }
      },
    }
  },
  // Nothing arrives; the test reads what was asked for.
  onSnapshot: (query: Query) => {
    listened.push({ path: query.path, filters: query.filters })
    return () => undefined
  },
}

const config = { db: { fake: true }, auth: { currentUser: { uid: 'u-actor' } }, storage: null }

/** Loads one of web's own modules with the stand-ins in place. */
export function loadWithFakeFirestore<T>(path: string): T {
  const loader = Module as unknown as { _load: (request: string, ...rest: unknown[]) => unknown }
  const real = loader._load
  loader._load = function (request: string, ...rest: unknown[]) {
    if (request === 'firebase/firestore') return firestore
    if (request.replace(/\.tsx?$/, '').endsWith('lib/firebase/config')) return config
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
  refused.clear()
  unreadable.clear()
  atSizeLimit.clear()
  trouble.meanwhile.length = 0
  trouble.lostAnswers = 0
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
