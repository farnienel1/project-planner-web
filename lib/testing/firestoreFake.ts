/**
 * Test only: an in-memory stand-in for `firebase/firestore` and `@/lib/firebase/config`, so a test can run web's real
 * storage code and read the exact payload of every write, in order. Never imported by app code.
 */
import { createHash } from 'node:crypto'
import Module, { createRequire } from 'node:module'

type Data = Record<string, unknown>
type Ref = { path: string; id: string }
type Query = { path: string; filters: Array<[string, unknown]> }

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
/** Paths whose next writes are refused (a failed settings copy). */
export const refused = new Set<string>()
let ids = 0

const plain = (value: unknown): unknown => JSON.parse(JSON.stringify(value))
const refOf = (path: string): Ref => ({ path, id: path.split('/').pop() as string })
const snap = (path: string) => {
  const data = store.get(path)
  return { id: refOf(path).id, exists: () => data !== undefined, data: () => (data ? { ...data } : undefined) }
}
const isDelete = (value: unknown) => (value as { _methodName?: string } | null)?._methodName === 'deleteField'
function write(op: 'set' | 'merge' | 'update', path: string, data: Data) {
  if (refused.has(path)) throw new Error(`refused ${path}`)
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
  where: (field: string, _op: string, value: unknown) => [field, value],
  query: (base: Query, ...filters: Array<[string, unknown]>): Query => ({ ...base, filters }),
  getDoc: async (ref: Ref) => snap(ref.path),
  getDocFromServer: async (ref: Ref) => snap(ref.path),
  getDocs: async (query: Query) => ({
    docs: [...store.keys()]
      .filter((path) => path.startsWith(`${query.path}/`) && !path.slice(query.path.length + 1).includes('/'))
      .filter((path) => query.filters.every(([field, value]) => store.get(path)?.[field] === value))
      .map(snap),
  }),
  setDoc: async (ref: Ref, data: Data, options?: { merge?: boolean }) => write(options?.merge ? 'merge' : 'set', ref.path, data),
  updateDoc: async (ref: Ref, data: Data) => write('update', ref.path, data),
  runTransaction: async (_db: unknown, body: (transaction: unknown) => Promise<unknown>) =>
    body({
      get: async (ref: Ref) => snap(ref.path),
      set: (ref: Ref, data: Data, options?: { merge?: boolean }) => write(options?.merge ? 'merge' : 'set', ref.path, data),
      update: (ref: Ref, data: Data) => write('update', ref.path, data),
    }),
  onSnapshot: () => () => undefined,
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
  refused.clear()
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
