import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Timestamp } from 'firebase/firestore'
import { UserRole, type HSProjectSafetyData, type HSToolboxTalk, type User } from '../../types/index.ts'
import {
  healthSafetySignatureKey,
  healthSafetySignatureWriteFields,
  toolboxTalkAddRecipientsRows,
  toolboxTalkIssueRows,
  toolboxTalkReminder,
} from '../canonical/index.ts'
import {
  issueIn,
  NothingToSave,
  planHealthSafetySave,
  remindedRows,
  statusAfterSigning,
  untilSaved,
  withAddedPeople,
  withOtherDocument,
  withRamsDocument,
  withUploadedTalk,
  type HealthSafetyChange,
} from './healthSafetySave.ts'
import { dataWithIssuedTalk, toolboxTalkRoster } from './issueToolboxTalk.ts'

const NOW = Date.UTC(2026, 11, 24, 9, 30)
const JOB = 'JOB-1'
type Row = Record<string, unknown>
type Doc = Record<string, unknown>

const people = ['pat', 'ann', 'bob', 'cat', 'dee', 'eve'].map(
  (id) => ({ id, organizationId: 'org', email: `${id}@x.test`, firstName: id, surname: 'X', passwordSet: true, isActive: true, role: UserRole.OPERATIVE, permissions: { operativeMode: true } }) as unknown as User
)
const job = { jobId: JOB, jobCollection: 'projects' as const, siteName: 'Station Road', roster: toolboxTalkRoster(people), nowMs: NOW }
const talkOf = (id: string): HSToolboxTalk => ({
  id, title: `Talk ${id}`, category: 'General', isGeneral: true, trades: [], purpose: 'Why', keyPoints: ['One'], source: 'uploaded', status: 'approved', version: 1, updatedAt: new Date(NOW),
})

/** A job as both copies hold it, with what an older build, the iPhone and a phone's exact clock left in it. */
const before = (): Doc => ({
  updatedAt: NOW,
  talks: [{ referenceCode: 'TBT-9', title: 'No id stored' }, { id: 'T1', title: 'Ladders', iosOnly: 'kept' }],
  issues: [
    { id: 'I1', projectId: JOB, talkId: 'T1', issuedAt: NOW - 1000.5, recipientUserIds: ['ann', 'bob'], status: 'awaiting', iosOnly: 'kept' },
    { id: 'I0', projectId: JOB, talkId: 'T1', issuedAt: NOW - 5000, recipientUserIds: ['cat'], status: 'awaiting', ramsDocumentId: 'R1' },
    { title: 'A row without an id' },
  ],
  signatures: [
    { id: 'S-ann', issueId: 'I1', userId: 'ann', status: 'pending', readConfirmed: false },
    { id: 'S-bob', issueId: 'I1', userId: 'bob', status: 'pending', readConfirmed: false },
    { id: 'S-cat', issueId: 'I0', userId: 'cat', status: 'pending', readConfirmed: false },
  ],
  ramsDocuments: [{ id: 'R1', title: 'Roof RAMS', version: 1, status: 'Active', uploadedAt: NOW - 9000, fileURL: 'https://f/r1', attachedDocTitles: ['kept'] }],
  otherDocuments: [{ id: 'O1', title: 'COSHH', category: 'Trade', uploadedAt: NOW - 9000, fileURL: 'https://f/o1' }],
})

/** The job's own document and the settings one (then an older settings id), each save a transaction on what is stored. */
function jobStore(own: Doc | null = before(), settings: Doc | null = before(), older: Doc[] = []) {
  const docs: (Doc | null)[] = [own, settings, ...older]
  const data = () => planHealthSafetySave([docs[0], docs[1], ...docs.slice(2)], JOB, (copy) => copy).data
  return {
    docs,
    data,
    save(change: HealthSafetyChange) {
      const { writes } = planHealthSafetySave([docs[0], docs[1], ...docs.slice(2)], JOB, change)
      writes.forEach((write, at) => {
        if (Object.keys(write.set).length > 0) docs[at] = { ...docs[at], ...structuredClone(write.set) }
      })
      return writes
    },
    /** The signature itself, as every app writes it: the person's own entry, and a row added to the list. */
    signature(issueId: string, userId: string) {
      const row = healthSafetySignatureWriteFields({ issueId, userId, signatureId: `S-${userId}`, status: 'signed', readConfirmed: true, signatureImageBase64: `INK-${userId}`, signedAt: NOW })!
      docs.slice(0, 2).forEach((doc, at) => {
        docs[at] = { ...doc, signatures: [...((doc?.signatures as Row[]) ?? []), row.arrayRow], signatureRecords: { ...(doc?.signatureRecords as Row), [row.fieldPath[1]]: row.value } }
      })
    },
  }
}
type Job = ReturnType<typeof jobStore>
const rowsIn = (doc: Doc | null, field: string) => (doc?.[field] ?? []) as Row[]
const idsIn = (doc: Doc | null, field: string) => rowsIn(doc, field).map((row) => row.id)

// The store's own saves (lib/stores/healthSafetyStore.ts), without Firestore.
const issue = (id: string, recipients: string[], publishAt?: number) => (to: Job) => {
  const input = { ...job, issueId: id, talk: talkOf('T1'), recipientUserIds: recipients, issuer: { id: 'pat' }, timeZone: 'Europe/London', scheduled: publishAt != null, publishAt }
  to.save((copy) => {
    const rows = toolboxTalkIssueRows({ ...input, storedTalks: copy.talks })
    return dataWithIssuedTalk(copy, { ...rows, issue: rows.issue! }, talkOf('T1'))
  })
}
const sign = (userId: string) => (to: Job) => {
  to.signature('I1', userId)
  to.save(statusAfterSigning)
}
const addPeople = (ids: string[], issueId = 'I1') => (to: Job) =>
  to.save(
    withAddedPeople(issueId, (data) =>
      toolboxTalkAddRecipientsRows({ ...job, issue: issueIn(data, issueId), signatures: data.signatures, addedUserIds: ids, sender: { id: 'pat' }, talkTitle: 'Ladders' })
    )
  )
const remind = () => (to: Job) => {
  to.save((copy, all) => {
    const reminder = toolboxTalkReminder({ issue: { id: 'I1' }, signatures: all.signatures, talkTitle: 'Ladders', sender: null, roster: [], jobId: JOB, jobCollection: 'projects', nowMs: NOW, words: 'web' })
    return remindedRows(copy, new Set(reminder.fieldWrites.map((write) => write.fieldPath[1])), new Date(NOW))
  })
}
const uploadTalk = (id: string) => (to: Job) => to.save(withUploadedTalk({ ...talkOf(id), nowMs: NOW }))
const uploadRams = (id: string) => (to: Job) => to.save(withRamsDocument({ id, title: 'Roof RAMS', trade: 'General', nowMs: NOW, fileURL: `https://f/${id}` }))
const uploadOther = (id: string) => (to: Job) => to.save(withOtherDocument({ id, title: id, nowMs: NOW, fileURL: `https://f/${id}` }))

const status = (data: HSProjectSafetyData, userId: string) => data.signatures.find((row) => row.issueId === 'I1' && row.userId === userId)
/** Every action, by one person and by another at the same moment, and what must be there afterwards. */
const actions: Record<string, [(person: number) => (to: Job) => unknown, (person: number, data: HSProjectSafetyData) => void]> = {
  issue: [
    (n) => issue(`new-${n}`, ['dee', 'eve']),
    (n, data) => assert.deepEqual([issueIn(data, `new-${n}`)?.recipientUserIds, data.signatures.filter((row) => row.issueId === `new-${n}`).length], [['dee', 'eve'], 2]),
  ],
  schedule: [(n) => issue(`later-${n}`, ['dee'], NOW + 9e7), (n, data) => assert.equal(issueIn(data, `later-${n}`)?.publishAt?.getTime(), NOW + 9e7)],
  sign: [
    (n) => sign(n === 1 ? 'ann' : 'bob'),
    (n, data) => assert.deepEqual([status(data, n === 1 ? 'ann' : 'bob')?.status, status(data, n === 1 ? 'ann' : 'bob')?.signatureImageBase64], ['signed', `INK-${n === 1 ? 'ann' : 'bob'}`]),
  ],
  addPeople: [
    (n) => addPeople([n === 1 ? 'dee' : 'eve']),
    (n, data) => assert.ok(issueIn(data, 'I1')!.recipientUserIds.includes(n === 1 ? 'dee' : 'eve') && status(data, n === 1 ? 'dee' : 'eve')),
  ],
  remind: [() => remind(), (_n, data) => assert.ok(data.signatures.every((row) => row.issueId !== 'I1' || row.status === 'signed' || row.reminderSentAt || ['dee', 'eve'].includes(row.userId)))],
  uploadTalk: [(n) => uploadTalk(`up-${n}`), (n, data) => assert.ok(data.talks.some((row) => row.id === `up-${n}`))],
  uploadRams: [
    (n) => uploadRams(`rams-${n}`),
    (n, data) => assert.ok(data.ramsDocuments.some((row) => row.id === `rams-${n}` && row.fileURL === `https://f/rams-${n}`)),
  ],
  uploadOther: [(n) => uploadOther(`other-${n}`), (n, data) => assert.ok(data.otherDocuments.some((row) => row.id === `other-${n}`))],
}

/** Everything the job held at the start is still stored, in both copies, exactly, but for the fields a save changes. */
function assertNothingLost(to: Job) {
  for (const doc of to.docs) {
    for (const field of ['talks', 'issues', 'ramsDocuments', 'otherDocuments']) {
      for (const row of rowsIn(before(), field)) {
        const now = rowsIn(doc, field).find((other) => other.id === row.id && other.title === row.title)
        const { status: _a, recipientUserIds: _b, ...rest } = row
        assert.ok(now, `${field} ${String(row.id ?? row.title)}`)
        assert.deepEqual({ ...now, ...rest }, now)
      }
    }
    assert.deepEqual(rowsIn(before(), 'signatures').filter((row) => !idsIn(doc, 'signatures').includes(row.id)), [])
  }
}

test('two people at once, on every pair of actions: both are there afterwards, and nothing else changed', () => {
  for (const [firstName, [first, firstDone]] of Object.entries(actions)) {
    for (const [secondName, [second, secondDone]] of Object.entries(actions)) {
      const to = jobStore()
      first(1)(to)
      second(2)(to)
      const label = `${firstName} then ${secondName}`
      try {
        firstDone(1, to.data())
        secondDone(2, to.data())
        assertNothingLost(to)
        // Each copy has it, not only one of them.
        assert.deepEqual(idsIn(to.docs[0], 'issues'), idsIn(to.docs[1], 'issues'))
      } catch (error) {
        throw new Error(`${label}: ${(error as Error).message}`)
      }
    }
  }
})

test('the last two people to sign at once complete the talk', () => {
  const to = jobStore()
  // Both signatures reach the job before either person's status is worked out.
  to.signature('I1', 'ann')
  to.signature('I1', 'bob')
  to.save(statusAfterSigning)
  assert.equal(to.save(statusAfterSigning).every((write) => Object.keys(write.set).length === 0), true)
  assert.deepEqual(to.docs.map((doc) => rowsIn(doc, 'issues').find((row) => row.id === 'I1')!.status), ['completed', 'completed'])
  assert.equal(rowsIn(to.docs[1], 'issues')[0].issuedAt, NOW - 1000.5)
})

test('a talk is not completed for somebody a phone asked again, or when a phone took everyone off', () => {
  const statusAfter = (change: (settings: Doc) => void) => {
    const to = jobStore()
    for (const id of ['ann', 'bob']) to.signature('I1', id)
    change(to.docs[1])
    const stored = rowsIn(to.docs[1], 'issues').find((row) => row.id === 'I1')!.status
    uploadOther('new')(to)
    return [stored, rowsIn(to.docs[1], 'issues').find((row) => row.id === 'I1')!.status]
  }
  const withIssue = (doc: Doc, recipientUserIds: string[], signatures: Row[]) => {
    delete doc.signatureRecords
    doc.issues = rowsIn(doc, 'issues').map((row) => (row.id === 'I1' ? { ...row, recipientUserIds } : row))
    doc.signatures = signatures
  }
  // Bob signed, a phone took him off and asked him again: only the website's own copy still holds his signature.
  const [asked, afterAsked] = statusAfter((doc) =>
    withIssue(doc, ['ann', 'bob'], [
      { id: 's-ann', issueId: 'I1', userId: 'ann', status: 'signed' },
      { id: 's-bob-2', issueId: 'I1', userId: 'bob', status: 'pending' },
    ])
  )
  assert.equal(afterAsked, asked)
  assert.notEqual(afterAsked, 'completed')
  const [emptied, afterEmptied] = statusAfter((doc) => withIssue(doc, [], []))
  assert.equal(afterEmptied, emptied)
  assert.notEqual(afterEmptied, 'completed')
})

test('two RAMS uploads of one title at once are two versions, and an upload tried again is one, with its own version', () => {
  const to = jobStore()
  uploadRams('A')(to)
  uploadRams('B')(to)
  assert.deepEqual([uploadRams('A')(to), uploadOther('O1')(to), uploadTalk('T1')(to)].flat(), Array(6).fill({ set: {}, remove: [] }))
  assert.deepEqual(rowsIn(to.docs[1], 'ramsDocuments').map((row) => [row.id, row.version]), [['B', 3], ['A', 2], ['R1', 1]])
})

test('two different stored rows with one id both stay when a save is about something else', () => {
  const twice = (): Doc => {
    const doc = before()
    for (const field of ['talks', 'issues', 'ramsDocuments', 'otherDocuments']) doc[field] = [...rowsIn(doc, field), { ...rowsIn(doc, field).find((row) => row.id), title: 'Another', status: 'awaiting' }]
    // Everybody has signed both, so their status is due too: one id does not say which of the two.
    doc.signatures = rowsIn(doc, 'signatures').map((row) => ({ ...row, status: 'signed' }))
    return doc
  }
  const to = jobStore(twice(), twice())
  uploadOther('new')(to)
  uploadRams('new')(to)
  uploadTalk('new')(to)
  for (const doc of to.docs) {
    assert.deepEqual(rowsIn(doc, 'issues'), rowsIn(twice(), 'issues').map((row) => (row.id === 'I0' ? { ...row, status: 'completed' } : row)))
    for (const field of ['talks', 'ramsDocuments', 'otherDocuments']) assert.deepEqual(rowsIn(doc, field).slice(1), rowsIn(twice(), field))
  }
})

test('what the iPhone removed or added in the settings copy is not undone by a save about something else', () => {
  const changed = before()
  // The iPhone took bob off I1, added dee to it, and removed I0.
  changed.issues = rowsIn(changed, 'issues').filter((row) => row.id !== 'I0').map((row) => (row.id === 'I1' ? { ...row, recipientUserIds: ['ann', 'dee'] } : row))
  changed.signatures = [{ id: 'S-ann', issueId: 'I1', userId: 'ann', status: 'pending' }, { id: 'S-dee', issueId: 'I1', userId: 'dee', status: 'pending' }]
  const onTalk = (to: Job) => rowsIn(to.docs[1], 'issues').find((row) => row.id === 'I1')!.recipientUserIds
  for (const [name, [action]] of Object.entries(actions)) {
    const to = jobStore(before(), structuredClone(changed))
    action(1)(to)
    assert.equal(idsIn(to.docs[1], 'issues').includes('I0'), false, name)
    assert.deepEqual((onTalk(to) as string[]).filter((id) => id !== 'eve'), ['ann', 'dee'], name)
    assert.equal(idsIn(to.docs[1], 'signatures').includes('S-bob'), false, name)
  }
  const to = jobStore(before(), structuredClone(changed))
  addPeople(['eve'])(to)
  assert.deepEqual([onTalk(to), rowsIn(to.docs[0], 'issues')[0].recipientUserIds], [['ann', 'dee', 'eve'], ['ann', 'bob', 'eve']])
})

test('more people on a talk only one copy has: the other gets the whole talk, never a part of it', () => {
  const to = jobStore(null, before())
  addPeople(['dee'])(to)
  assert.deepEqual(rowsIn(to.docs[0], 'issues').map((row) => [row.id, row.talkId, row.recipientUserIds]), [['I1', 'T1', ['ann', 'bob', 'dee']]])
  assert.deepEqual(rowsIn(to.docs[0], 'signatures').map((row) => row.userId).sort(), ['ann', 'bob', 'dee'])
  assert.deepEqual(idsIn(to.docs[0], 'talks'), ['T1'])
  assertNothingLost({ ...to, docs: [to.docs[1]] })

  // A talk stored only under a settings id an older build wrote is written whole into the settings document.
  const older = jobStore({ talks: [] }, { otherDocuments: [] }, [before()])
  addPeople(['dee'])(older)
  assert.deepEqual(rowsIn(older.docs[1], 'issues').map((row) => [row.id, row.talkId, row.status, row.recipientUserIds]), [['I1', 'T1', 'awaiting', ['ann', 'bob', 'dee']]])
  assert.deepEqual(older.docs[2], before())
})

test('P709: what the website stores for a new RAMS, a document and a talk, as before the rule was shared', () => {
  const to = jobStore()
  const file = { nowMs: NOW, fileURL: 'https://f/new', fileName: 'new.pdf' }
  to.save(withRamsDocument({ id: 'rams-2', title: ' roof rams ', trade: 'Roofing', ...file }))
  to.save(withOtherDocument({ id: 'doc-2', title: 'Plan', trade: 'Roofing', ...file }))
  to.save(withUploadedTalk({ id: 'talk-2', title: 'Heights', category: 'General', general: false, trades: ['Roofing'], purpose: ' Why ', keyPoints: ['One', ' '], nowMs: NOW }))
  const at = JSON.parse(JSON.stringify(Timestamp.fromMillis(NOW)))
  for (const doc of to.docs) {
    const newest = (field: string) => JSON.parse(JSON.stringify(rowsIn(doc, field).find((row) => String(row.id).endsWith('-2'))))
    assert.deepEqual(newest('ramsDocuments'), { id: 'rams-2', title: 'roof rams', trade: 'Roofing', version: 2, status: 'Active', uploadedAt: at, fileURL: 'https://f/new', fileName: 'new.pdf' })
    assert.deepEqual(newest('otherDocuments'), { id: 'doc-2', title: 'Plan', trade: 'Roofing', category: 'Trade', uploadedAt: at, fileURL: 'https://f/new', fileName: 'new.pdf', issuableToClient: false })
    assert.deepEqual(newest('talks'), {
      id: 'talk-2', referenceCode: '', ref: '', title: 'Heights', category: 'General', isGeneral: false, trades: ['Roofing'], purpose: 'Why', keyPoints: ['One'],
      source: 'uploaded', ownerOrganizationId: '', status: 'approved', version: 1, updatedAt: at,
    })
  }
})

test('a document for the whole site that the client may have is stored so, read so, and kept so by the next save', () => {
  const to = jobStore()
  const file = { nowMs: NOW, fileURL: 'https://f/new', fileName: 'new.pdf' }
  to.save(withOtherDocument({ id: 'doc-2', title: 'Site rules', trade: 'Roofing', siteWide: true, issuableToClient: true, ...file }))
  to.save(withOtherDocument({ id: 'doc-3', title: 'Plan', trade: 'Roofing', issuableToClient: false, ...file }))
  const shown = (id: string) => to.data().otherDocuments.find((doc) => doc.id === id)!
  assert.deepEqual([shown('doc-2').category, shown('doc-2').issuableToClient], ['site_wide', true])
  assert.deepEqual([shown('doc-3').category, shown('doc-3').issuableToClient], ['Trade', false])
  for (const doc of to.docs) {
    const stored = rowsIn(doc, 'otherDocuments').find((row) => row.id === 'doc-2')!
    assert.deepEqual([stored.category, stored.issuableToClient], ['site_wide', true])
  }
})

test('nothing is written for a talk somebody else removed meanwhile, or for a save that changes nothing', () => {
  const to = jobStore()
  const nothing = [{ set: {}, remove: [] }, { set: {}, remove: [] }]
  assert.deepEqual(to.save(statusAfterSigning), nothing)
  for (const at of [0, 1]) to.docs[at] = { ...to.docs[at], issues: [], signatures: [] }
  assert.deepEqual(addPeople(['dee'])(to), nothing)
  assert.deepEqual(to.save(statusAfterSigning), nothing)
  assert.deepEqual(to.save((copy) => remindedRows(copy, new Set([healthSafetySignatureKey('I1', 'ann')]), new Date())), nothing)
})

test('a save waits for the connection, or for others to finish writing; any other failure is given at once', async () => {
  const data = jobStore().data()
  const answers = [{ code: 'unavailable' }, { code: 'aborted' }, { code: 'failed-precondition' }, null]
  let tries = 0
  const saved = await untilSaved(async () => {
    const failure = answers[tries++]
    if (failure) throw failure
    return data
  }, 1)
  assert.deepEqual([saved, tries], [data, 4])
  assert.equal(await untilSaved(() => Promise.reject(new NothingToSave(data)), 1), data)
  await assert.rejects(untilSaved(() => Promise.reject(Object.assign(new Error('no'), { code: 'permission-denied' })), 1), /no/)
})

test('55: a RAMS keeps its review date and attached titles in both copies', () => {
  // Uploaded on a phone, so only the phones' copy has it: the save that sends it for signatures writes it into the website's.
  const phones = before()
  phones.ramsDocuments = [{ ...rowsIn(phones, 'ramsDocuments')[0], id: 'R2', reviewDate: NOW + 864e5, attachedDocTitles: ['Method'] }]
  const plan = planHealthSafetySave([before(), phones], JOB, (copy, all) => ({ ...copy, ramsDocuments: all.ramsDocuments }))
  const written = rowsIn(plan.writes[0].set, 'ramsDocuments').find((row) => row.id === 'R2')
  assert.deepEqual(JSON.parse(JSON.stringify([written?.reviewDate, written?.attachedDocTitles])), JSON.parse(JSON.stringify([Timestamp.fromMillis(NOW + 864e5), ['Method']])))
  assert.deepEqual(plan.data.ramsDocuments.find((row) => row.id === 'R2')?.attachedDocTitles, ['Method'])
  // The phones' own row keeps what it had.
  assert.deepEqual(rowsIn({ ...phones, ...plan.writes[1].set }, 'ramsDocuments').find((row) => row.id === 'R2'), rowsIn(phones, 'ramsDocuments')[0])
})
