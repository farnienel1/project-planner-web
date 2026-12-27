/**
 * The website's Health & safety saves as the store makes them, on a pretend Firestore that can lose the answer to a
 * save it stored (the connection drops at that moment), refuse one, or let a colleague in between two tries. The real
 * one then runs the save again by itself.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { beforeEach, test } from 'node:test'
import { UserRole, type HSToolboxTalk, type User } from '../../types/index.ts'
import type { ToolboxTalkAudience } from '../healthSafety/issueToolboxTalk.ts'

type Doc = Record<string, unknown>
type Row = Record<string, unknown>
type Ref = { path: string }

const stored = new Map<string, Doc>()
/** What happens to the next saves: a refusal, or what a colleague does before it is run again (stored first, or not). */
let next: ({ refuse: true } | { noAnswer: true } | { offline: true } | { stored: boolean; meanwhile: () => unknown })[] = []

let refuseSignature = false
const refuseNoticesOf = new Set<unknown>()
/** The longest the phones' copy may get, as Firestore refuses a document over 1 MiB. */
let room = Infinity
const tooBig = () => Object.assign(new Error("Document 'organizations/org' cannot be written because its size (1,048,900 bytes) exceeds the maximum allowed size of 1,048,576 bytes."), { code: 'invalid-argument' })
const refused = () => Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' })

class FakeFieldPath {
  readonly segments: string[]
  constructor(...segments: string[]) {
    this.segments = segments
  }
}
const snapshot = (ref: Ref) => ({ exists: () => stored.has(ref.path), data: () => stored.get(ref.path), metadata: { fromCache: false, hasPendingWrites: false } })
const GONE = { gone: true }
const put = (doc: Doc, [key, ...rest]: string[], value: unknown): Doc => {
  if (value === GONE && rest.length === 0) return Object.fromEntries(Object.entries(doc).filter(([name]) => name !== key))
  if (rest.length > 0) return { ...doc, [key]: put((doc[key] as Doc) ?? {}, rest, value) }
  const union = (value as { union?: unknown[] } | null)?.union
  return { ...doc, [key]: union ? [...((doc[key] as unknown[]) ?? []), ...union] : value }
}
const lay = (ref: Ref, fields: Doc) =>
  stored.set(ref.path, Object.entries(fields).reduce((doc, [key, value]) => put(doc, [key], value), stored.get(ref.path) ?? {}))

for (const name of ['API_KEY', 'PROJECT_ID', 'APP_ID']) process.env[`NEXT_PUBLIC_FIREBASE_${name}`] = 'only-pretend'
Object.assign(createRequire(createRequire(import.meta.url).resolve('firebase/firestore'))('@firebase/firestore'), {
  initializeFirestore: () => ({}),
  FieldPath: FakeFieldPath,
  arrayUnion: (...union: unknown[]) => ({ union }),
  serverTimestamp: () => 'now',
  deleteField: () => GONE,
  doc: (_db: unknown, ...segments: string[]): Ref => ({ path: segments.join('/') }),
  getDoc: async (ref: Ref) => snapshot(ref),
  onSnapshot: (ref: Ref, heard: (snap: unknown) => void) => {
    heard(snapshot(ref))
    return () => undefined
  },
  setDoc: async (ref: Ref, fields: Doc) => {
    if (refuseNoticesOf.has(fields.userId)) throw refused()
    lay(ref, fields)
  },
  updateDoc: async (ref: Ref, ...pairs: unknown[]) => {
    if (refuseSignature) throw refused()
    if (JSON.stringify(stored.get(ref.path)).length + JSON.stringify(pairs).length > room) throw tooBig()
    for (let at = 0; at < pairs.length; at += 2) stored.set(ref.path, put(stored.get(ref.path) ?? {}, (pairs[at] as FakeFieldPath).segments, pairs[at + 1]))
  },
  runTransaction: async (_db: unknown, run: (transaction: unknown) => Promise<unknown>) => {
    for (;;) {
      const writes: [Ref, Doc][] = []
      const write = (ref: Ref, fields: Doc) => void writes.push([ref, fields])
      const byPath: [Ref, FakeFieldPath, unknown][] = []
      const update = (ref: Ref, first: Doc | FakeFieldPath, ...rest: unknown[]) => {
        if (!(first instanceof FakeFieldPath)) return write(ref, first)
        const pairs = [first, ...rest]
        for (let at = 0; at < pairs.length; at += 2) byPath.push([ref, pairs[at] as FakeFieldPath, pairs[at + 1]])
      }
      const result = await run({ get: async (ref: Ref) => snapshot(ref), set: write, update })
      const answer = next.shift()
      if (answer && 'refuse' in answer) throw refused()
      if (answer && 'offline' in answer) throw Object.assign(new Error('The client is offline.'), { code: 'unavailable' })
      if (writes.some(([ref, fields]) => JSON.stringify({ ...stored.get(ref.path), ...fields }).length > room)) {
        throw tooBig()
      }
      if (!answer || 'noAnswer' in answer || answer.stored) {
        writes.forEach(([ref, fields]) => lay(ref, fields))
        byPath.forEach(([ref, path, value]) => stored.set(ref.path, put(stored.get(ref.path) ?? {}, path.segments, value)))
      }
      if (!answer) return result
      if ('noAnswer' in answer) throw Object.assign(new Error('no answer'), { code: 'deadline-exceeded' })
      await answer.meanwhile()
    }
  },
})

const JOB = 'JOB-1'
const PAGE_FULL = "This job's Health & Safety page is full. Nothing was saved. Please contact support."
const COPIES = [`organizations/org/projects/${JOB}/healthSafety/data`, `organizations/org/settings/healthSafety_projects_${JOB}`]
const users = ['pat', 'ann', 'bob', 'cat', 'dee', 'eve'].map(
  (id) => ({ id, organizationId: 'org', email: `${id}@x.test`, firstName: id, surname: 'X', passwordSet: true, isActive: true, role: UserRole.OPERATIVE, permissions: { operativeMode: true } }) as unknown as User
)
const by = (id: string): ToolboxTalkAudience => ({ users, actor: users.find((user) => user.id === id)!, siteName: 'Station Road', talkTitle: 'Ladders' })
const talk: HSToolboxTalk = { id: 'T1', title: 'Ladders', category: 'General', isGeneral: true, trades: [], purpose: 'Why', keyPoints: ['One'], source: 'uploaded', status: 'approved', version: 1, updatedAt: new Date(0) }
const upload = (id: string, title = id) => ({ id, title, trade: 'General', nowMs: 0, fileURL: `https://f/${id}` })

const load = async () => {
  const { useHealthSafetyStore } = await import('./healthSafetyStore.ts')
  const changes = await import('../healthSafety/healthSafetySave.ts')
  const to = useHealthSafetyStore.getState
  const job = ['org', JOB, false] as const
  return {
    issue: (id: string, people: string[], publishAtMs?: number) =>
      to().issueToolboxTalk(...job, talk, people, by('pat'), { issueId: id, includeIssuer: false, scheduled: publishAtMs != null, publishAtMs }),
    add: (people: string[], id = 'I1') => to().addRecipients(...job, id, people, by('pat')),
    sign: (who: string, id = 'I1') => to().signToolboxTalk(...job, id, who, `INK-${who}`),
    takeBack: (id = 'I1', who?: string) => to().takeBackToolboxTalk(...job, id, who),
    remind: () => to().remindPending(...job, 'I1', 'Ladders', by('pat')),
    talk: (id: string) => to().addToolboxTalk(...job, { ...talk, id }),
    rams: (id: string) => to().save(...job, changes.withRamsDocument(upload(id, 'Roof RAMS'))),
    sendRams: (people: string[], id = 'new', rams = 'R1') => to().sendRamsForSignatures(...job, rams, people, by('pat'), id),
    other: (id: string) => to().save(...job, changes.withOtherDocument(upload(id))),
    state: to,
    /** The Health & safety screen of a job. */
    open: (id = JOB) => to().load('org', id, false),
    /** The page shows what is stored now. */
    show: () => useHealthSafetyStore.setState({ data: changes.planHealthSafetySave([stored.get(COPIES[0])!, stored.get(COPIES[1])!], JOB, (data) => data).data }),
  }
}

/** In the phones' copy, the only one written (rulebook §39). */
const rows = (field: string, copy = 1) => (stored.get(COPIES[copy])?.[field] ?? []) as Row[]
const issue = (id: string) => rows('issues').find((row) => row.id === id)
const copies = () => structuredClone(COPIES.map((path) => stored.get(path)))
const told = () => [...stored].filter(([path]) => path.includes('/notifications/')).map(([, row]) => `${row.type as string}:${row.userId as string}`).sort()
/** As a colleague does. */
const edit = (field: string, change: (row: Row) => Row) =>
  stored.set(COPIES[1], { ...stored.get(COPIES[1]), [field]: rows(field).map(change) })

beforeEach(async () => {
  stored.clear()
  next = []
  refuseSignature = false
  room = Infinity
  for (const path of COPIES) {
    stored.set(path, {
      talks: [{ id: 'T1', title: 'Ladders' }],
      issues: [{ id: 'I1', projectId: JOB, talkId: 'T1', issuedAt: 5, recipientUserIds: ['ann', 'bob'], status: 'awaiting' }],
      signatures: ['ann', 'bob'].map((userId) => ({ id: `S-${userId}`, issueId: 'I1', userId, status: 'pending', readConfirmed: false })),
      ramsDocuments: [{ id: 'R1', title: 'Roof RAMS', version: 1, status: 'Active', uploadedAt: 5, fileURL: 'https://f/r1' }],
      otherDocuments: [{ id: 'O1', title: 'COSHH', category: 'Trade', uploadedAt: 5, fileURL: 'https://f/o1' }],
    })
  }
  ;(await load()).show()
})

test('a talk issued with a lost answer: whoever a colleague added since stays, and everybody is told once', async () => {
  const job = await load()
  let left: unknown
  next = [{ stored: true, meanwhile: async () => { job.show(); await job.add(['cat'], 'new'); left = copies() } }]
  assert.equal(await job.issue('new', ['dee', 'eve']), null)
  assert.deepEqual(copies(), left)
  assert.deepEqual(issue('new')?.recipientUserIds, ['dee', 'eve', 'cat'])
  assert.deepEqual(rows('signatures').filter((row) => row.issueId === 'new').map((row) => row.userId).sort(), ['cat', 'dee', 'eve'])
  assert.deepEqual(told(), ['cat', 'dee', 'eve'].map((id) => `toolbox_talk_issued:${id}`))
})

test('a talk issued again after a save that was stored after all is told to the people it went to', async () => {
  const job = await load()
  await job.issue('new', ['dee', 'eve'])
  const left = copies()
  stored.forEach((_row, path) => path.includes('/notifications/') && stored.delete(path))
  assert.equal(await job.issue('new', ['ann']), null)
  assert.deepEqual([copies(), told()], [left, ['toolbox_talk_issued:dee', 'toolbox_talk_issued:eve']])
})

test('every other save with a lost answer leaves the job as a colleague left it since, and tells everybody once', async () => {
  const job = await load()
  const cases: Record<string, [save: () => Promise<unknown>, meanwhile: () => unknown, people: string[]]> = {
    'issue, everybody signs': [() => job.issue('new', ['dee', 'eve']), async () => { await job.sign('dee', 'new'); await job.sign('eve', 'new'); assert.equal(issue('new')?.status, 'completed') }, ['issued:dee', 'issued:eve']],
    'schedule, one is added': [() => job.issue('later', ['dee'], Date.now() + 9e7), () => { job.show(); return job.add(['cat'], 'later') }, ['issued:cat', 'issued:dee']],
    'more people, one signs': [() => job.add(['dee']), () => job.sign('dee'), ['issued:dee']],
    'status after signing, the talk opens again': [async () => { await job.sign('ann'); await job.sign('bob') }, () => job.add(['cat']), ['issued:cat']],
    'reminder, a later one': [() => job.remind(), async () => { await new Promise((resolve) => setTimeout(resolve, 3)); await job.remind() }, ['ann', 'bob', 'ann', 'bob'].map((id) => `reminder:${id}`)],
    'talk upload, renamed': [() => job.talk('up'), () => edit('talks', (row) => (row.id === 'up' ? { ...row, title: 'Renamed' } : row)), []],
    'RAMS upload, a newer version': [() => job.rams('rams'), () => job.rams('newer'), []],
    'other upload, renamed': [() => job.other('other'), () => edit('otherDocuments', (row) => (row.id === 'other' ? { ...row, title: 'Renamed' } : row)), []],
  }
  stored.set(COPIES[0], { ...stored.get(COPIES[0]), movedToPhonesCopy: true })
  const start = structuredClone([...stored])
  for (const [name, [save, meanwhile, people]] of Object.entries(cases)) {
    stored.clear()
    structuredClone(start).forEach(([path, row]) => stored.set(path, row))
    job.show()
    let left: unknown
    next = [{ stored: true, meanwhile: async () => { await meanwhile(); left = copies() } }]
    await save()
    assert.ok(left, name)
    assert.deepEqual(copies(), left, name)
    assert.deepEqual(told().map((row) => row.replace('toolbox_talk_', '').replace('hs_toolbox_', '')), [...people].sort(), name)
  }
})

test('more people on a talk somebody removed meanwhile is refused, and nobody is told', async () => {
  const job = await load()
  for (const wasStored of [false, true]) {
    next = [{ stored: wasStored, meanwhile: () => COPIES.forEach((path) => stored.set(path, { ...stored.get(path), issues: [], signatures: [] })) }]
    assert.equal(await job.add(['dee']), 'This was deleted on another device.')
    assert.deepEqual([told(), rows('issues'), rows('signatures')], [[], [], []])
  }
})

test('"Send for signatures" on a RAMS: one request, more people later, the same press never twice, and one notice each', async () => {
  const job = await load()
  // Only the website's second copy has the RAMS: it is moved over with the request.
  stored.set(COPIES[1], { ...stored.get(COPIES[1]), ramsDocuments: [] })
  job.show()
  next = [{ stored: true, meanwhile: () => job.show() }]
  assert.equal(await job.sendRams(['pat', 'ann', 'dee']), null)
  assert.deepEqual(told(), ['ann', 'dee'].map((id) => `toolbox_talk_issued:${id}`), 'not the sender')
  {
    const request = issue('new')!
    assert.deepEqual([request.ramsDocumentId, request.talkId, request.status, request.issuedByUserId, request.recipientUserIds], ['R1', '', 'awaiting', 'pat', ['pat', 'ann', 'dee']])
    assert.deepEqual(rows('signatures').filter((row) => row.issueId === 'new').map((row) => [row.userId, row.status]), [['pat', 'pending'], ['ann', 'pending'], ['dee', 'pending']])
    assert.deepEqual([rows('issues').length, rows('ramsDocuments').map((row) => row.id)], [2, ['R1']])
  }
  // Pressed again with another id, on another device: the RAMS keeps its one request.
  assert.equal(await job.sendRams(['dee', 'eve'], 'other'), null)
  assert.deepEqual([issue('other'), issue('new')?.recipientUserIds, issue('new')?.ramsDocumentId], [undefined, ['pat', 'ann', 'dee', 'eve'], 'R1'])
  assert.deepEqual(told(), ['ann', 'dee', 'eve'].map((id) => `toolbox_talk_issued:${id}`))
  // Bob is asked, it is saved, and the answer never comes. The same press again tells him, and only once.
  next = [{ noAnswer: true }]
  await assert.rejects(job.sendRams(['bob'], 'third'))
  assert.equal(told().includes('toolbox_talk_issued:bob'), false)
  assert.equal(await job.sendRams(['bob'], 'third'), null)
  assert.equal(await job.sendRams(['bob'], 'fourth'), null)
  assert.deepEqual(told(), ['ann', 'bob', 'dee', 'eve'].map((id) => `toolbox_talk_issued:${id}`))
  // Everybody signs: the RAMS is complete, as a talk is.
  for (const who of ['pat', 'ann', 'dee', 'eve', 'bob']) await job.sign(who, 'new')
  assert.equal(issue('new')?.status, 'completed')
})

test('a RAMS upload asks nobody, nobody chosen sends nothing, and a RAMS that is gone is refused', async () => {
  const job = await load()
  await job.rams('R2')
  assert.deepEqual([rows('ramsDocuments').length, rows('issues').length, rows('signatures').length], [2, 1, 2])
  const left = copies()
  assert.equal(await job.sendRams([]), 'Select at least one recipient.')
  assert.equal(await job.sendRams(['ann'], 'new', 'gone'), 'This was deleted on another device.')
  assert.deepEqual([copies(), told()], [left, []])
  const page = readFileSync(new URL('../../components/projects/features/ProjectHealthSafetySection.tsx', import.meta.url), 'utf8')
  const addRams = page.slice(page.indexOf('const addRams = async'), page.indexOf('const addOther = async'))
  assert.match(addRams, /withRamsDocument\(/)
  assert.doesNotMatch(addRams, /sendRamsForSignatures/)
  assert.match(page, /onClick=\{\(\) => openSendRams\(doc\)\}/)
})

test('a person whose signature is stored has signed, also when the status is not saved; the next save puts it right', async () => {
  const job = await load()
  const warn = console.warn
  console.warn = () => {}
  await job.sign('ann')
  next = [{ refuse: true }]
  await job.sign('bob').finally(() => (console.warn = warn))
  assert.deepEqual(Object.keys(stored.get(COPIES[1])!.signatureRecords as Row), ['i1__ann', 'i1__bob'])
  assert.equal(issue('I1')?.status, 'awaiting')
  await job.other('next')
  assert.equal(issue('I1')?.status, 'completed')
  // A signature that is not stored is still said to have failed.
  refuseSignature = true
  await assert.rejects(job.sign('ann'), /permissions/)
})

/** The job is opened, the move it starts is over, and the screen is closed again: what the page showed. */
const opened = async (job: Awaited<ReturnType<typeof load>>) => {
  await job.open()
  await new Promise((resolve) => setTimeout(resolve, 5))
  job.state().stopListening()
  return job.state().data!
}
/** Only the website's second copy holds the RAMS, a document and a talk with its person. */
const onlyInSecond = () => {
  const only: Doc = {
    issues: [{ id: 'I9', projectId: JOB, talkId: 'T1', issuedAt: 5, recipientUserIds: ['cat'], status: 'awaiting' }],
    signatures: [{ id: 'S-cat', issueId: 'I9', userId: 'cat', status: 'pending', readConfirmed: false }],
    otherDocuments: [{ id: 'O9', title: 'Only here', category: 'Trade', uploadedAt: 5, fileURL: 'https://f/o9' }],
  }
  const second = stored.get(COPIES[0])!
  stored.set(COPIES[0], { ...second, ...Object.fromEntries(Object.entries(only).map(([field, added]) => [field, [...(second[field] as Row[]), ...(added as Row[])]])) })
  stored.set(COPIES[1], { ...stored.get(COPIES[1]), ramsDocuments: [] })
}
const EVERYTHING = { issues: ['I1', 'I9'], signatures: ['S-ann', 'S-bob', 'S-cat'], ramsDocuments: ['R1'], otherDocuments: ['O1', 'O9'], talks: ['T1'] }
const idsOf = (data: object) => Object.fromEntries(Object.keys(EVERYTHING).map((field) => [field, ((data as Record<string, Row[]>)[field]).map((row) => row.id as string).sort()]))
const quietly = async (run: () => Promise<unknown>) => {
  const warn = console.warn
  console.warn = () => {}
  await run().finally(() => (console.warn = warn))
}

test('37: a save writes the phones\' copy only; the second copy is marked once and otherwise left as it is', async () => {
  const job = await load()
  const second = structuredClone(stored.get(COPIES[0]))
  await job.other('new')
  await job.sign('ann')
  await job.issue('new', ['dee'])
  assert.deepEqual(stored.get(COPIES[0]), { ...second, movedToPhonesCopy: true })
  // A phone takes a document off: no save brings it back.
  stored.set(COPIES[1], { ...stored.get(COPIES[1]), otherDocuments: rows('otherDocuments').filter((row) => row.id !== 'O1') })
  await job.rams('R2')
  assert.deepEqual(rows('otherDocuments').map((row) => row.id), ['new'])
})

test('37: opening the job moves over what only the second copy has, once, and shows it', async () => {
  const job = await load()
  onlyInSecond()
  const second = structuredClone(stored.get(COPIES[0]))
  assert.deepEqual(idsOf(await opened(job)), EVERYTHING)
  assert.deepEqual(idsOf(stored.get(COPIES[1])!), EVERYTHING)
  assert.deepEqual(stored.get(COPIES[0]), { ...second, movedToPhonesCopy: true })
  // A phone takes it off afterwards.
  stored.set(COPIES[1], { ...stored.get(COPIES[1]), ramsDocuments: [] })
  const left = copies()
  assert.deepEqual((await opened(job)).ramsDocuments, [])
  assert.deepEqual(copies(), left)
})

test('37: two people who open or save the job at the same moment move it over once', async () => {
  const job = await load()
  const start = structuredClone([...stored])
  const others: Record<string, () => Promise<unknown>> = { opens: () => job.state().save('org', JOB, false, (data) => data), saves: () => job.other('new') }
  for (const [name, other] of Object.entries(others)) {
    // The other one is stored first, or this one is and its answer is lost.
    for (const wasStored of [false, true]) {
      stored.clear()
      structuredClone(start).forEach(([path, row]) => stored.set(path, row))
      onlyInSecond()
      next = [{ stored: wasStored, meanwhile: other }]
      await opened(job)
      assert.deepEqual(idsOf(stored.get(COPIES[1])!), name === 'saves' ? { ...EVERYTHING, otherDocuments: ['O1', 'O9', 'new'] } : EVERYTHING, name)
      assert.equal(stored.get(COPIES[0])?.movedToPhonesCopy, true)
    }
  }
})

test('37: a move that is refused or gets no answer loses nothing, shows everything, and is done at the next opening', async () => {
  const job = await load()
  onlyInSecond()
  const left = copies()
  // Somebody who may only read, or whose connection drops before it is stored.
  await quietly(async () => {
    next = [{ refuse: true }]
    assert.deepEqual(idsOf(await opened(job)), EVERYTHING)
    assert.deepEqual(copies(), left)
    next = [{ noAnswer: true }]
    assert.deepEqual(idsOf(await opened(job)), EVERYTHING)
  })
  const moved = copies()
  assert.deepEqual(idsOf(moved[1]!), EVERYTHING)
  assert.deepEqual(idsOf(await opened(job)), EVERYTHING)
  assert.deepEqual(copies(), moved)
})

test('37: a talk signed on a phone, before or after the move, stays signed', async () => {
  const job = await load()
  const ink = (who: string) => rows('signatures').filter((row) => row.userId === who && row.issueId === 'I1').map((row) => [row.status, row.signatureImageBase64])
  // As the iPhone writes it: only the phones' copy knows.
  const signsOnPhone = (who: string) => edit('signatures', (row) => (row.userId === who ? { ...row, status: 'signed', readConfirmed: true, signatureImageBase64: `PHONE-${who}` } : row))
  signsOnPhone('ann')
  await opened(job)
  signsOnPhone('bob')
  await job.other('new')
  await opened(job)
  assert.deepEqual([ink('ann'), ink('bob')], [[['signed', 'PHONE-ann']], [['signed', 'PHONE-bob']]])
  assert.equal(issue('I1')?.status, 'completed')
})

test('37: a website tab left open from before writes both copies, so nothing it saves is lost after the move', async () => {
  const job = await load()
  await opened(job)
  const added = { id: 'late', title: 'Late', category: 'Trade', uploadedAt: 5, fileURL: 'https://f/late' }
  // The older website: the same change on each copy, and on a job without a second copy it makes one.
  const oldTab = () => COPIES.forEach((path) => stored.set(path, { ...stored.get(path), otherDocuments: [...((stored.get(path)?.otherDocuments as Row[]) ?? []), added] }))
  oldTab()
  assert.deepEqual((await opened(job)).otherDocuments.map((row) => row.id).sort(), ['O1', 'late'])
  COPIES.forEach((path) => stored.delete(path))
  oldTab()
  assert.deepEqual((await opened(job)).otherDocuments.map((row) => row.id), ['late'])
  assert.deepEqual([rows('otherDocuments').length, stored.get(COPIES[0])?.movedToPhonesCopy], [1, true])
})

test('37: when the phones\' copy has no room for the move, what the person did is saved, and the move waits', async () => {
  const job = await load()
  stored.set(COPIES[0], { ...stored.get(COPIES[0]), otherDocuments: [{ id: 'BIG', title: 'x'.repeat(5000), category: 'Trade', uploadedAt: 5 }] })
  const second = structuredClone(stored.get(COPIES[0]))
  room = 5000 + JSON.stringify(stored.get(COPIES[1])).length
  await job.other('new')
  assert.deepEqual(rows('otherDocuments').map((row) => row.id), ['new', 'O1'])
  assert.deepEqual(stored.get(COPIES[0]), second)
  // Not even room for that: the person is told, as today.
  room = 10
  await assert.rejects(job.other('more'), { code: 'invalid-argument', message: PAGE_FULL })
  room = Infinity
  await job.other('last')
  assert.deepEqual([rows('otherDocuments').some((row) => row.id === 'BIG'), stored.get(COPIES[0])?.movedToPhonesCopy], [true, true])
})

test('37: when the phones\' copy cannot be read the page says so and is never empty; the next opening reads it again', async () => {
  const job = await load()
  await opened(job)
  const start = copies()
  const firestore = createRequire(createRequire(import.meta.url).resolve('firebase/firestore'))('@firebase/firestore')
  const real = firestore.onSnapshot
  let failsOf = 1
  const fails: [Ref, (error: Error) => void][] = []
  // Answered after the call, as the real one does; `failsOf` is the copy that cannot be read.
  firestore.onSnapshot = (ref: Ref, heard: (snap: unknown) => void, failed: (error: Error) => void) => {
    fails.push([ref, failed])
    queueMicrotask(() => (ref.path === COPIES[failsOf] ? failed(refused()) : heard(snapshot(ref))))
    return () => undefined
  }
  try {
    // From another job, so nothing of this one is shown yet.
    await job.open('JOB-2')
    await job.open()
    // The job was moved: without the phones' copy there is nothing to show, so nothing is, with the reason.
    assert.deepEqual([job.state().data, job.state().error, job.state().loading], [null, 'Could not load health & safety. The server refused it.', false])
    await new Promise((resolve) => setTimeout(resolve, 5))
    assert.deepEqual(copies(), start, 'nothing is moved or written on top of it')
    const realRun = firestore.runTransaction
    const wrote = () => assert.fail('a save on top of a copy that was not read')
    firestore.runTransaction = (_db: unknown, run: (transaction: unknown) => Promise<unknown>) =>
      run({ get: async (ref: Ref) => (ref.path === COPIES[1] ? Promise.reject(refused()) : snapshot(ref)), set: wrote, update: wrote })
    await assert.rejects(job.other('O-new'), /permissions/)
    firestore.runTransaction = realRun
    // It can be read again; then it fails while the page is open: what was shown stays, with the reason.
    failsOf = -1
    await job.open()
    assert.deepEqual([job.state().data?.issues.map((row) => row.id), job.state().error], [['I1'], null])
    fails.filter(([ref]) => ref.path === COPIES[1]).at(-1)![1](refused())
    assert.deepEqual([job.state().data?.issues.map((row) => row.id), job.state().error], [['I1'], 'Could not load health & safety. The server refused it.'])
    // Only the website's old copy cannot be read: the phones' copy is shown.
    failsOf = 0
    await job.open('JOB-2')
    await job.open()
    assert.deepEqual([job.state().data?.issues.map((row) => row.id), job.state().error], [['I1'], null])
  } finally {
    firestore.onSnapshot = real
    job.state().stopListening()
  }
})

test('a refused reminder is an error, tells nobody, and the page shows it', async () => {
  const job = await load()
  next = [{ refuse: true }]
  await assert.rejects(job.remind(), /permissions/)
  assert.deepEqual(told(), [])
  const page = readFileSync(new URL('../../components/projects/features/ProjectHealthSafetySection.tsx', import.meta.url), 'utf8')
  assert.match(page, /void remindPending\([^;]*?\)\s*\.catch\(\(err\) => setUploadError\(/)
})

test('1.191.0: a send that is saved while somebody could not be told says so, for a talk and for a RAMS', async () => {
  const job = await load()
  await job.open()
  const shown = () => job.state().notNotified
  refuseNoticesOf.add('dee')
  try {
    assert.equal(await job.sendRams(['ann', 'dee']), null)
    assert.deepEqual(told(), ['toolbox_talk_issued:ann'])
    assert.equal(shown(), 'The RAMS is saved, but 1 person could not be notified. They will still see it to sign in the app.')
    // More people, all told: nothing is left to say.
    assert.equal(await job.sendRams(['eve'], 'other'), null)
    assert.equal(shown(), '')
  } finally {
    refuseNoticesOf.clear()
  }
})

test('1.191.0: what is said about people who were not told stays with the job it is about', async () => {
  const job = await load()
  await job.open()
  for (const id of ['dee', 'eve']) refuseNoticesOf.add(id)
  try {
    await job.sendRams(['bob', 'dee'])
    assert.notEqual(job.state().notNotified, '')
    await job.open('job-2')
    assert.equal(job.state().notNotified, '', 'another job is opened')
    // Job 1 again: a send that ends once job 2 is open says nothing there.
    await job.open()
    const sent = job.sendRams(['eve'], 'later')
    await job.open('job-2')
    await sent
    assert.equal(job.state().notNotified, '')
    // The job that is open, loaded again, keeps what it says.
    await job.open()
    await job.issue('again', ['eve'])
    const said = job.state().notNotified
    assert.notEqual(said, '')
    await job.open()
    assert.equal(job.state().notNotified, said)
  } finally {
    refuseNoticesOf.clear()
  }
})

/** Two talks in both copies, each with ann's own `signatureRecords` entry (a reminder), as the phones write it. */
function talksInEveryCopy(publishAt?: number) {
  const entry = (issueId: string, userId: string) => ({ issueId, userId, status: 'pending', reminderSentAt: 5 })
  for (const path of COPIES) {
    const doc = stored.get(path)!
    stored.set(path, {
      ...doc,
      issues: [{ ...(doc.issues as Row[])[0], iosOnly: 'kept', ...(publishAt ? { publishAt, status: 'scheduled' } : {}) }, { id: 'I2', projectId: JOB, talkId: 'T1', issuedAt: 5, recipientUserIds: ['ann'], status: 'awaiting' }, { title: 'A row without an id' }],
      signatures: [...(doc.signatures as Row[]), { id: 'S2', issueId: 'I2', userId: 'ann', status: 'pending', readConfirmed: false }],
      signatureRecords: { i1__ann: entry('I1', 'ann'), i2__ann: entry('I2', 'ann') },
    })
  }
}
const everywhere = () => COPIES.map((path) => stored.get(path)!).map((doc) => [
  (doc.issues as Row[]).map((row) => [row.id, row.recipientUserIds]),
  (doc.signatures as Row[]).map((row) => row.id),
  Object.keys(doc.signatureRecords as Doc),
])

test('15: a talk nobody has signed is taken back from both copies with its signatures, once, and the rest stays', async () => {
  const job = await load()
  talksInEveryCopy()
  job.show()
  assert.equal(await job.takeBack(), null)
  const left = [[['I2', ['ann']], [undefined, undefined]], ['S2'], ['i2__ann']]
  assert.deepEqual(everywhere(), [left, left])
  assert.deepEqual(job.state().data?.issues.map((row) => row.id), ['I2'])
  assert.deepEqual([rows('talks').length, rows('ramsDocuments').length, rows('otherDocuments').length, told()], [1, 1, 1, []])
  // Pressed again, or somebody else had removed it: it is gone, so there is nothing to say and nothing to write.
  const before = copies()
  assert.equal(await job.takeBack(), null)
  assert.deepEqual(copies(), before)
  // Neither the move of the second copy nor the next save brings it back.
  await job.other('new')
  assert.deepEqual([rows('issues').map((row) => row.id), stored.get(COPIES[0])?.movedToPhonesCopy], [['I2', undefined], true])
})

test('15: the last talk of a job can be taken back, also when only the second copy holds it', async () => {
  const job = await load()
  stored.delete(COPIES[1])
  assert.equal(await job.takeBack(), null)
  assert.deepEqual([rows('issues', 0), rows('signatures', 0), stored.has(COPIES[1])], [[], [], false])
})

test('15: a talk somebody has signed stays whole, also when they sign at that very moment or only in one copy', async () => {
  const job = await load()
  const signed = "Somebody has signed this talk, so it stays."
  next = [{ stored: false, meanwhile: () => job.sign('bob') }]
  assert.equal(await job.takeBack(), signed)
  assert.deepEqual([issue('I1')?.recipientUserIds, rows('signatures').filter((row) => row.status === 'signed').map((row) => row.userId)], [['ann', 'bob'], ['bob']])
  assert.equal(await job.takeBack('I1', 'ann'), signed)
  // As the iPhone stores a signature: only the signer's own entry, in the phones' copy.
  stored.set(COPIES[1], { ...stored.get(COPIES[1]), signatures: [], signatureRecords: { i1__ann: { issueId: 'I1', userId: 'ann', status: 'signed' } } })
  const before = copies()
  assert.equal(await job.takeBack(), signed)
  assert.deepEqual(copies(), before)
})

test('15: one person comes off a scheduled talk in both copies, whatever the letter case, and off no talk that went out', async () => {
  const job = await load()
  talksInEveryCopy(Date.now() + 9e7)
  job.show()
  assert.equal(await job.takeBack('i1', 'ANN'), null)
  const left = [[['I1', ['bob']], ['I2', ['ann']], [undefined, undefined]], ['S-bob', 'S2'], ['i2__ann']]
  assert.deepEqual(everywhere(), [left, left])
  assert.deepEqual([issue('I1')?.iosOnly, issue('I1')?.status, told()], ['kept', 'scheduled', []])
  assert.deepEqual(job.state().data?.issues.find((row) => row.id === 'I1')?.recipientUserIds, ['bob'])
  const before = copies()
  assert.equal(await job.takeBack('I2', 'ann'), 'This talk has been sent, so nobody can be taken off it.')
  assert.deepEqual(copies(), before)
})

test('15: without a connection, or refused, nothing goes and the person is told; it is never made later', async () => {
  const job = await load()
  const before = copies()
  next = [{ offline: true }]
  await assert.rejects(job.takeBack(), { message: 'This was not saved. Check your connection, then try again.' })
  next = [{ refuse: true }]
  await assert.rejects(job.takeBack(), { code: 'permission-denied' })
  assert.deepEqual([copies(), next], [before, []])
})

test('15: the page asks first, offers it to staff only, and never on a signed talk or for one person of a sent one', () => {
  const page = readFileSync(new URL('../../components/projects/features/ProjectHealthSafetySection.tsx', import.meta.url), 'utf8')
  assert.equal(page.match(/takeBackToolboxTalk\(/g)?.length, 1)
  assert.ok(page.includes('onConfirm={() => void confirmTakeBack()}'))
  assert.ok(page.includes('onRemove={mayTakeBack(trackIssue) ? () => askTakeBack(trackIssue.id, false) : undefined}'))
  // Both ways in are on the Tracking tab, which only whoever may issue a talk has.
  const tracking = page.slice(page.indexOf("{tab === 'tracking' && isManager && ("), page.indexOf("{tab === 'rams' && ("))
  assert.equal(page.match(/askTakeBack\(/g)?.length, tracking.match(/askTakeBack\(/g)?.length)
})

test('when the page is full every save says so in words anybody understands, and any other refusal keeps its own', async () => {
  const job = await load()
  const changes = await import('../healthSafety/healthSafetySave.ts')
  stored.set(COPIES[0], { ...stored.get(COPIES[0]), movedToPhonesCopy: true })
  const before = copies()
  room = 10
  const saves = [job.sign('ann'), job.issue('new', ['dee']), job.add(['dee']), job.remind(), job.talk('T9'), job.rams('R9'), job.sendRams(['dee']), job.other('O9')]
  for (const save of await Promise.allSettled(saves)) assert.equal(save.status === 'rejected' && (save.reason as Error).message, PAGE_FULL)
  assert.deepEqual([copies(), told()], [before, []])
  // Taking a talk back makes room, so it is never refused for that.
  room = Infinity
  assert.equal(await job.takeBack(), null)
  const other = Object.assign(new Error('Unsupported field value: undefined'), { code: 'invalid-argument' })
  assert.equal(changes.pageFullError(other), other)
  assert.equal(changes.pageFullError(null), null)
})
