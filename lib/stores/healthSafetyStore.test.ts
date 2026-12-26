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
let next: ({ refuse: true } | { noAnswer: true } | { stored: boolean; meanwhile: () => unknown })[] = []

let refuseSignature = false
const refuseNoticesOf = new Set<unknown>()
const refused = () => Object.assign(new Error('Missing or insufficient permissions.'), { code: 'permission-denied' })

class FakeFieldPath {
  readonly segments: string[]
  constructor(...segments: string[]) {
    this.segments = segments
  }
}
const snapshot = (ref: Ref) => ({ exists: () => stored.has(ref.path), data: () => stored.get(ref.path) })
const put = (doc: Doc, [key, ...rest]: string[], value: unknown): Doc => {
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
    for (let at = 0; at < pairs.length; at += 2) stored.set(ref.path, put(stored.get(ref.path) ?? {}, (pairs[at] as FakeFieldPath).segments, pairs[at + 1]))
  },
  runTransaction: async (_db: unknown, run: (transaction: unknown) => Promise<unknown>) => {
    for (;;) {
      const writes: [Ref, Doc][] = []
      const write = (ref: Ref, fields: Doc) => void writes.push([ref, fields])
      const result = await run({ get: async (ref: Ref) => snapshot(ref), set: write, update: write })
      const answer = next.shift()
      if (answer && 'refuse' in answer) throw refused()
      if (!answer || 'noAnswer' in answer || answer.stored) writes.forEach(([ref, fields]) => lay(ref, fields))
      if (!answer) return result
      if ('noAnswer' in answer) throw Object.assign(new Error('no answer'), { code: 'deadline-exceeded' })
      await answer.meanwhile()
    }
  },
})

const JOB = 'JOB-1'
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
    remind: () => to().remindPending(...job, 'I1', 'Ladders', by('pat')),
    talk: (id: string) => to().addToolboxTalk(...job, { ...talk, id }),
    rams: (id: string) => to().save(...job, changes.withRamsDocument(upload(id, 'Roof RAMS'))),
    sendRams: (people: string[], id = 'new', rams = 'R1') => to().sendRamsForSignatures(...job, rams, people, by('pat'), id),
    other: (id: string) => to().save(...job, changes.withOtherDocument(upload(id))),
    state: to,
    /** The Health & safety screen of a job. */
    open: (id = JOB) => to().load('org', id, false),
    /** The page shows what is stored now. */
    show: () => useHealthSafetyStore.setState({ data: changes.planHealthSafetySave([stored.get(COPIES[0])!, stored.get(COPIES[1])!], JOB, (copy) => copy).data }),
  }
}

const rows = (field: string, copy = 0) => (stored.get(COPIES[copy])?.[field] ?? []) as Row[]
const issue = (id: string, copy = 0) => rows('issues', copy).find((row) => row.id === id)
const copies = () => structuredClone(COPIES.map((path) => stored.get(path)))
const told = () => [...stored].filter(([path]) => path.includes('/notifications/')).map(([, row]) => `${row.type as string}:${row.userId as string}`).sort()
/** Every copy is edited, as a colleague on the website does. */
const edit = (field: string, change: (row: Row) => Row) =>
  COPIES.forEach((path, copy) => stored.set(path, { ...stored.get(path), [field]: rows(field, copy).map(change) }))

beforeEach(async () => {
  stored.clear()
  next = []
  refuseSignature = false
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
  for (const copy of [0, 1]) {
    assert.deepEqual(issue('new', copy)?.recipientUserIds, ['dee', 'eve', 'cat'])
    assert.deepEqual(rows('signatures', copy).filter((row) => row.issueId === 'new').map((row) => row.userId).sort(), ['cat', 'dee', 'eve'])
  }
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

test('"Send for signatures" on a RAMS: one request on both copies, more people later, the same press never twice, and one notice each', async () => {
  const job = await load()
  // One copy lost its RAMS row: the request brings it, as the phones read one copy only.
  stored.set(COPIES[1], { ...stored.get(COPIES[1]), ramsDocuments: [] })
  job.show()
  next = [{ stored: true, meanwhile: () => job.show() }]
  assert.equal(await job.sendRams(['pat', 'ann', 'dee']), null)
  assert.deepEqual(told(), ['ann', 'dee'].map((id) => `toolbox_talk_issued:${id}`), 'not the sender')
  for (const copy of [0, 1]) {
    const request = issue('new', copy)!
    assert.deepEqual([request.ramsDocumentId, request.talkId, request.status, request.issuedByUserId, request.recipientUserIds], ['R1', '', 'awaiting', 'pat', ['pat', 'ann', 'dee']])
    assert.deepEqual(rows('signatures', copy).filter((row) => row.issueId === 'new').map((row) => [row.userId, row.status]), [['pat', 'pending'], ['ann', 'pending'], ['dee', 'pending']])
    assert.deepEqual([rows('issues', copy).length, rows('ramsDocuments', copy).map((row) => row.id)], [2, ['R1']])
  }
  // Pressed again with another id, on another device: the RAMS keeps its one request.
  assert.equal(await job.sendRams(['dee', 'eve'], 'other'), null)
  assert.deepEqual([issue('other'), issue('new')?.recipientUserIds, issue('new', 1)?.ramsDocumentId], [undefined, ['pat', 'ann', 'dee', 'eve'], 'R1'])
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
  assert.deepEqual([issue('new')?.status, issue('new', 1)?.status], ['completed', 'completed'])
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
  const all = [0, 1]
  assert.deepEqual(all.map((copy) => Object.keys(stored.get(COPIES[copy])!.signatureRecords as Row)), [['i1__ann', 'i1__bob'], ['i1__ann', 'i1__bob']])
  assert.deepEqual(all.map((copy) => issue('I1', copy)?.status), ['awaiting', 'awaiting'])
  await job.other('next')
  assert.deepEqual(all.map((copy) => issue('I1', copy)?.status), ['completed', 'completed'])
  // A signature that is not stored is still said to have failed.
  refuseSignature = true
  await assert.rejects(job.sign('ann'), /permissions/)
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
