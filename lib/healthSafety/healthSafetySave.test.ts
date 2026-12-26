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
  MOVED_TO_PHONES_COPY,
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

/** The website's second copy and the phones' copy (then an older settings id), each save a transaction on what is stored. */
function jobStore(own: Doc | null = before(), settings: Doc | null = before(), older: Doc[] = []) {
  const docs: (Doc | null)[] = [own, settings, ...older]
  const data = () => planHealthSafetySave([docs[0], docs[1], ...docs.slice(2)], JOB, (data) => data).data
  return {
    docs,
    data,
    save(change: HealthSafetyChange) {
      const { write, moved } = planHealthSafetySave([docs[0], docs[1], ...docs.slice(2)], JOB, change)
      if (Object.keys(write.set).length > 0) docs[1] = { ...docs[1], ...structuredClone(write.set) }
      if (moved) docs[0] = { ...docs[0], [MOVED_TO_PHONES_COPY]: true }
      return write
    },
    /** The signature itself, as every app writes it: the person's own entry, and a row added to the list. */
    signature(issueId: string, userId: string) {
      const row = healthSafetySignatureWriteFields({ issueId, userId, signatureId: `S-${userId}`, status: 'signed', readConfirmed: true, signatureImageBase64: `INK-${userId}`, signedAt: NOW })!
      const doc = docs[1]
      docs[1] = { ...doc, signatures: [...((doc?.signatures as Row[]) ?? []), row.arrayRow], signatureRecords: { ...(doc?.signatureRecords as Row), [row.fieldPath[1]]: row.value } }
    },
  }
}
type Job = ReturnType<typeof jobStore>
const rowsIn = (doc: Doc | null, field: string) => (doc?.[field] ?? []) as Row[]
const idsIn = (doc: Doc | null, field: string) => rowsIn(doc, field).map((row) => row.id)

// The store's own saves (lib/stores/healthSafetyStore.ts), without Firestore.
const issue = (id: string, recipients: string[], publishAt?: number) => (to: Job) => {
  const input = { ...job, issueId: id, talk: talkOf('T1'), recipientUserIds: recipients, issuer: { id: 'pat' }, timeZone: 'Europe/London', scheduled: publishAt != null, publishAt }
  to.save((data) => {
    const rows = toolboxTalkIssueRows({ ...input, storedTalks: data.talks })
    return dataWithIssuedTalk(data, { ...rows, issue: rows.issue! }, talkOf('T1'))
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
  to.save((data) => {
    const reminder = toolboxTalkReminder({ issue: { id: 'I1' }, signatures: data.signatures, talkTitle: 'Ladders', sender: null, roster: [], jobId: JOB, jobCollection: 'projects', nowMs: NOW, words: 'web' })
    return remindedRows(data, new Set(reminder.fieldWrites.map((write) => write.fieldPath[1])), new Date(NOW))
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

/** Everything the job held at the start is still stored, exactly, but for the fields a save changes; the second copy as it was. */
function assertNothingLost(to: Job) {
  assert.deepEqual(to.docs[0], { ...before(), [MOVED_TO_PHONES_COPY]: true })
  for (const doc of to.docs.slice(1)) {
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
  assert.deepEqual(to.save(statusAfterSigning).set, {})
  assert.equal(rowsIn(to.docs[1], 'issues').find((row) => row.id === 'I1')!.status, 'completed')
  assert.equal(rowsIn(to.docs[1], 'issues')[0].issuedAt, NOW - 1000.5)
})

test('a talk is not completed for somebody a phone asked again, or when a phone took everyone off', () => {
  const statusAfter = (change: (settings: Doc) => void) => {
    const to = jobStore()
    for (const id of ['ann', 'bob']) to.signature('I1', id)
    // The website's second copy says both signed.
    to.docs[0] = structuredClone(to.docs[1])
    change(to.docs[1]!)
    const stored = rowsIn(to.docs[1], 'issues').find((row) => row.id === 'I1')!.status
    uploadOther('new')(to)
    return [stored, rowsIn(to.docs[1], 'issues').find((row) => row.id === 'I1')!.status]
  }
  const withIssue = (doc: Doc, recipientUserIds: string[], signatures: Row[]) => {
    delete doc.signatureRecords
    doc.issues = rowsIn(doc, 'issues').map((row) => (row.id === 'I1' ? { ...row, recipientUserIds } : row))
    doc.signatures = signatures
  }
  // Bob signed, a phone took him off and asked him again, under a new row id or the old one: only the website's own copy
  // still holds his signature.
  for (const id of ['s-bob-2', 'S-bob']) {
    const [asked, afterAsked] = statusAfter((doc) =>
      withIssue(doc, ['ann', 'bob'], [
        { id: 's-ann', issueId: 'I1', userId: 'ann', status: 'signed' },
        { id, issueId: 'I1', userId: 'bob', status: 'pending' },
      ])
    )
    assert.equal(afterAsked, asked)
    assert.notEqual(afterAsked, 'completed')
  }
  const [emptied, afterEmptied] = statusAfter((doc) => withIssue(doc, [], []))
  assert.equal(afterEmptied, emptied)
  assert.notEqual(afterEmptied, 'completed')
})

test('two RAMS uploads of one title at once are two versions, and an upload tried again is one, with its own version', () => {
  const to = jobStore()
  uploadRams('A')(to)
  uploadRams('B')(to)
  assert.deepEqual([uploadRams('A')(to), uploadOther('O1')(to), uploadTalk('T1')(to)], Array(3).fill({ set: {}, remove: [] }))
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
  const [, doc] = to.docs
  assert.deepEqual(rowsIn(doc, 'issues'), rowsIn(twice(), 'issues').map((row) => (row.id === 'I0' ? { ...row, status: 'completed' } : row)))
  for (const field of ['talks', 'ramsDocuments', 'otherDocuments']) assert.deepEqual(rowsIn(doc, field).slice(1), rowsIn(twice(), field))
})

const phoneChanged = (): Doc => {
  const changed = before()
  // The iPhone took bob off I1, added dee to it, and removed I0.
  changed.issues = rowsIn(changed, 'issues').filter((row) => row.id !== 'I0').map((row) => (row.id === 'I1' ? { ...row, recipientUserIds: ['ann', 'dee'] } : row))
  changed.signatures = [{ id: 'S-ann', issueId: 'I1', userId: 'ann', status: 'pending' }, { id: 'S-dee', issueId: 'I1', userId: 'dee', status: 'pending' }]
  return changed
}

test('what a phone removed or added after the move is not undone by any save, nor shown again', () => {
  for (const [name, [action]] of Object.entries(actions)) {
    const to = jobStore({ ...before(), [MOVED_TO_PHONES_COPY]: true }, phoneChanged())
    assert.deepEqual(to.data().issues.map((row) => [row.id, row.recipientUserIds]), [['I1', ['ann', 'dee']]])
    action(1)(to)
    assert.equal(idsIn(to.docs[1], 'issues').includes('I0'), false, name)
    assert.deepEqual((rowsIn(to.docs[1], 'issues').find((row) => row.id === 'I1')!.recipientUserIds as string[]).filter((id) => id !== 'eve'), ['ann', 'dee'], name)
    assert.equal(idsIn(to.docs[1], 'signatures').includes('S-bob'), false, name)
    assert.deepEqual(to.docs[0], { ...before(), [MOVED_TO_PHONES_COPY]: true })
  }
})

test('37: what only the second copy holds is moved over once; for a talk both hold, the phones\' copy counts', () => {
  const second = before()
  second.ramsDocuments = [...rowsIn(second, 'ramsDocuments'), { id: 'R9', title: 'Only here', version: 1, status: 'Active', uploadedAt: NOW, fileURL: 'https://f/r9' }]
  second.signatures = rowsIn(second, 'signatures').map((row) => (row.id === 'S-ann' ? { ...row, status: 'signed', signatureImageBase64: 'INK' } : row))
  const phones = phoneChanged()
  phones.otherDocuments = [{ id: 'O1', title: 'COSHH', category: 'Trade', uploadedAt: NOW - 9000 }]
  const to = jobStore(second, phones)
  const shown = to.data()
  to.save((data) => data)
  assert.deepEqual(to.docs[0], { ...second, [MOVED_TO_PHONES_COPY]: true })
  const [, moved] = to.docs
  // I0 comes back once, with its person; bob, whom a phone took off I1, does not.
  assert.deepEqual(rowsIn(moved, 'issues').map((row) => [row.id, row.recipientUserIds]), [['I0', ['cat']], ['I1', ['ann', 'dee']], [undefined, undefined]])
  assert.deepEqual(idsIn(moved, 'signatures').sort(), ['S-ann', 'S-cat', 'S-dee'])
  // The phones' copy still asks Ann, who signed on the website: she has signed. O1 gets its link.
  assert.deepEqual(rowsIn(moved, 'signatures').filter((row) => row.id === 'S-ann').map((row) => [row.status, row.signatureImageBase64]), [['signed', 'INK']])
  assert.deepEqual(rowsIn(moved, 'otherDocuments').map((row) => row.fileURL), ['https://f/o1'])
  assert.deepEqual(idsIn(moved, 'ramsDocuments'), ['R9', 'R1'])
  assert.deepEqual(rowsIn(moved, 'talks').map((row) => row.iosOnly), [undefined, 'kept'])
  // The page shows the same before and after, and a second save writes nothing.
  const sorted = (data: HSProjectSafetyData) => data.issues.map((row) => row.id).sort()
  assert.deepEqual(sorted(to.data()), sorted(shown))
  assert.deepEqual(to.save((data) => data), { set: {}, remove: [] })

  // No phones' copy at all: it gets everything.
  const none = jobStore(before(), null)
  none.save((data) => data)
  assert.deepEqual(['talks', 'issues', 'signatures', 'ramsDocuments', 'otherDocuments'].map((field) => rowsIn(none.docs[1], field).length), [2, 2, 3, 1, 1])
})

/** Ann and Bob's rows of I1 in one copy, as given; `entries` are the ones with their own entry in `signatureRecords`. */
const signedCopy = (rows: Row[], entries: string[] = [], recipients = ['ann', 'bob']): Doc => ({
  ...before(),
  issues: [{ ...rowsIn(before(), 'issues')[0], recipientUserIds: recipients }],
  signatures: rows.map((row) => ({ id: `S-${String(row.userId)}`, issueId: 'I1', ...row })),
  signatureRecords: Object.fromEntries(rows.filter((row) => entries.includes(String(row.userId))).map((row) => [healthSafetySignatureKey('I1', row.userId), { id: `S-${String(row.userId)}`, issueId: 'I1', ...row }])),
})
const ink = (userId: string, more: Row = {}): Row => ({ userId, status: 'signed', readConfirmed: true, signatureImageBase64: `INK-${userId}`, signedAt: NOW - 1000, ...more })
const waits = (userId: string, more: Row = {}): Row => ({ userId, status: 'pending', readConfirmed: false, ...more })
/** What the page shows and what the phones' copy then holds of I1: [person, state, picture, date, reminder]. */
const signaturesAfter = (second: Doc, phones: Doc) => {
  const to = jobStore(second, phones)
  const of = (data: HSProjectSafetyData) => data.signatures.map((row) => [row.userId, row.status, row.signatureImageBase64, row.signedAt?.getTime(), row.reminderSentAt?.getTime()]).sort()
  const shown = of(to.data())
  to.save(statusAfterSigning)
  assert.deepEqual(of(to.data()), shown, 'the same before and after the move')
  return { rows: shown, status: rowsIn(to.docs[1], 'issues')[0].status, ids: idsIn(to.docs[1], 'signatures') }
}

test('37: a signature only the website stored is not lost: nobody who signed is asked again, and the talk is complete', () => {
  // A phone sent the talk; both signed on the website while it kept signatures in its own copy alone.
  const after = signaturesAfter(signedCopy([ink('ann'), ink('bob')]), signedCopy([waits('ann'), waits('bob', { reminderSentAt: NOW - 50 })]))
  assert.deepEqual(after.rows, [
    ['ann', 'signed', 'INK-ann', NOW - 1000, undefined],
    ['bob', 'signed', 'INK-bob', NOW - 1000, NOW - 50],
  ])
  assert.deepEqual([after.status, after.ids], ['completed', ['S-ann', 'S-bob']])
  // With no room for the move the phones' copy is not told that the talk is complete: it does not hold the signatures.
  const [second, phones] = [signedCopy([ink('ann'), ink('bob')]), signedCopy([waits('ann'), waits('bob')])]
  assert.deepEqual(planHealthSafetySave([second, phones], JOB, statusAfterSigning, false).write, { set: {}, remove: [] })
})

test('37: a signed row gets the picture or the date it lacks, and nothing it has is replaced', () => {
  const { rows } = signaturesAfter(
    signedCopy([ink('ann'), ink('bob')]),
    signedCopy([ink('ann', { signatureImageBase64: '', signedAt: NOW - 5 }), ink('bob', { signatureImageBase64: 'PHONE', signedAt: null })])
  )
  assert.deepEqual(rows, [
    ['ann', 'signed', 'INK-ann', NOW - 5, undefined],
    ['bob', 'signed', 'PHONE', NOW - 1000, undefined],
  ])
})

test('37: the signature of somebody who is no longer on the phones\' list is kept; a row that waited is not', () => {
  const { rows, status } = signaturesAfter(signedCopy([ink('ann'), waits('bob')]), signedCopy([waits('cat')], [], ['cat']))
  assert.deepEqual(rows, [['ann', 'signed', 'INK-ann', NOW - 1000, undefined], ['cat', 'pending', undefined, undefined, undefined]])
  assert.equal(status, 'awaiting')
})

test('37: somebody a phone took off, or asked again, since the website writes to both copies: the phone\'s word counts', () => {
  const second = signedCopy([ink('ann'), ink('bob')], ['ann', 'bob'])
  // Asked again, with or without a reminder since (it stamps the person's own entry); Ann's own entry is still there.
  for (const entries of [['ann'], ['ann', 'bob']]) {
    const { rows, status } = signaturesAfter(second, signedCopy([ink('ann'), waits('bob', { reminderSentAt: NOW })], entries))
    assert.deepEqual(rows.map(([who, state]) => [who, state]), [['ann', 'signed'], ['bob', 'pending']])
    assert.equal(status, 'awaiting')
  }
  // Taken off, his signature with him.
  assert.deepEqual(signaturesAfter(second, signedCopy([ink('ann')], ['ann'], ['ann'])).rows.map(([who]) => who), ['ann'])
})

test('37: with no room for the move, only what the person did is written, with what it cannot do without', () => {
  const second = before()
  second.talks = [...rowsIn(second, 'talks'), { id: 'T9', title: 'Only here' }]
  second.issues = [...rowsIn(second, 'issues'), { id: 'I9', projectId: JOB, talkId: 'T9', issuedAt: NOW, recipientUserIds: ['cat'], status: 'completed' }]
  second.signatures = [...rowsIn(second, 'signatures'), { id: 'S-cat9', issueId: 'I9', userId: 'cat', status: 'signed', signatureImageBase64: 'INK' }]
  second.ramsDocuments = [...rowsIn(second, 'ramsDocuments'), { id: 'R9', title: 'Only here', version: 1, status: 'Active', uploadedAt: NOW, fileURL: 'https://f/r9' }]
  const phones = before()
  const plan = (change: HealthSafetyChange) => planHealthSafetySave([second, phones], JOB, change, false)
  const after = (change: HealthSafetyChange) => ({ ...phones, ...plan(change).write.set })
  const upload = plan(withOtherDocument({ id: 'N', title: 'N', trade: 'General', nowMs: NOW, fileURL: 'https://f/n' }))
  assert.deepEqual([Object.keys(upload.write.set), upload.moved], [['otherDocuments'], false])
  assert.deepEqual(rowsIn(upload.write.set, 'otherDocuments').map((row) => row.id), ['N', 'O1'])
  // The page goes on showing everything.
  assert.deepEqual(upload.data.ramsDocuments.map((row) => row.id).sort(), ['R1', 'R9'])
  assert.deepEqual(plan((data) => data).write, { set: {}, remove: [] })
  // Dee is added to a talk only the second copy has: it comes with its talk and with Cat's signature, and nothing else does.
  const added = after(withAddedPeople('I9', (data) => toolboxTalkAddRecipientsRows({ ...job, issue: issueIn(data, 'I9'), signatures: data.signatures, addedUserIds: ['dee'], sender: { id: 'pat' }, talkTitle: 'Only here' })))
  assert.deepEqual(rowsIn(added, 'issues').filter((row) => row.id === 'I9').map((row) => row.recipientUserIds), [['cat', 'dee']])
  assert.deepEqual(rowsIn(added, 'signatures').filter((row) => row.issueId === 'I9').map((row) => [row.userId, row.status]).sort(), [['cat', 'signed'], ['dee', 'pending']])
  assert.deepEqual([idsIn(added, 'talks').includes('T9'), idsIn(added, 'ramsDocuments')], [true, ['R1']])
})

test('more people on a talk stored only under a settings id an older build wrote: it is written whole', () => {
  const older = jobStore(null, { otherDocuments: [] }, [before()])
  addPeople(['dee'])(older)
  assert.deepEqual(rowsIn(older.docs[1], 'issues').map((row) => [row.id, row.talkId, row.status, row.recipientUserIds]), [['I1', 'T1', 'awaiting', ['ann', 'bob', 'dee']]])
  assert.deepEqual([older.docs[0], older.docs[2]], [null, before()])
})

test('P709: what the website stores for a new RAMS, a document and a talk, as before the rule was shared', () => {
  const to = jobStore()
  const file = { nowMs: NOW, fileURL: 'https://f/new', fileName: 'new.pdf' }
  to.save(withRamsDocument({ id: 'rams-2', title: ' roof rams ', trade: 'Roofing', ...file }))
  to.save(withOtherDocument({ id: 'doc-2', title: 'Plan', trade: 'Roofing', ...file }))
  to.save(withUploadedTalk({ id: 'talk-2', title: 'Heights', category: 'General', general: false, trades: ['Roofing'], purpose: ' Why ', keyPoints: ['One', ' '], nowMs: NOW }))
  const at = JSON.parse(JSON.stringify(Timestamp.fromMillis(NOW)))
  for (const doc of to.docs.slice(1)) {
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
  const stored = rowsIn(to.docs[1], 'otherDocuments').find((row) => row.id === 'doc-2')!
  assert.deepEqual([stored.category, stored.issuableToClient], ['site_wide', true])
})

test('nothing is written for a talk somebody else removed meanwhile, or for a save that changes nothing', () => {
  const to = jobStore()
  const nothing = { set: {}, remove: [] }
  assert.deepEqual(to.save(statusAfterSigning), nothing)
  to.docs[1] = { ...to.docs[1], issues: [], signatures: [] }
  assert.deepEqual(addPeople(['dee'])(to), nothing)
  assert.deepEqual(to.save(statusAfterSigning), nothing)
  assert.deepEqual(to.save((data) => remindedRows(data, new Set([healthSafetySignatureKey('I1', 'ann')]), new Date())), nothing)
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

test('55: a RAMS keeps its review date and attached titles when web writes it whole', () => {
  const second = before()
  second.ramsDocuments = [{ ...rowsIn(second, 'ramsDocuments')[0], id: 'R2', reviewDate: NOW + 864e5, attachedDocTitles: ['Method'] }]
  const to = jobStore(second, before())
  to.save((data) => data)
  const written = rowsIn(to.docs[1], 'ramsDocuments').find((row) => row.id === 'R2')
  assert.deepEqual(JSON.parse(JSON.stringify([written?.reviewDate, written?.attachedDocTitles])), JSON.parse(JSON.stringify([Timestamp.fromMillis(NOW + 864e5), ['Method']])))
})
