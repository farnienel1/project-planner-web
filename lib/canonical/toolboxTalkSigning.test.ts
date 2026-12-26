/** Rulebook 1.152.0 (P360, P472): what a person is asked to sign on a job, scheduled talks and reminding. */
import assert from 'node:assert/strict'
import test from 'node:test'
import * as R from './index.ts'

const zone = 'Europe/London'
const at = (iso: string) => Date.parse(iso)
const now = at('2026-12-16T12:00:00Z')
const talks = [
  { id: 'TBT-ELE-004', title: 'TBT-ELE-004', trades: ['Electrical', ' '] },
  { id: 'up-1', title: 'Untitled', fileURL: 'https://x.test/o/organizations%2Fo%2FSite_induction.pdf?alt=media', isGeneral: true },
]
const libraryTalks = [{ id: 'TBT-ELE-004', title: 'Safe Isolation', trades: ['Electrical'] }]
const ramsDocuments = [{ id: 'rams-1', title: 'Roof RAMS', trade: 'Roofing' }]
const issue = (id: string, extra: object = {}) => ({
  id, talkId: 'TBT-ELE-004', status: 'awaiting', weekCommencingMs: at('2026-12-14T00:00:00Z'), issuedAtMs: at('2026-12-14T09:00:00Z'), publishAtMs: null, recipientUserIds: ['u1'], ...extra,
})
const sig = (issueId: string, userId: string, status = 'pending', id = `${issueId}-${userId}`) => ({ id, issueId, userId, status })
const input = {
  issues: [
    issue('this-week'),
    issue('rams', { talkId: '', ramsDocumentId: 'rams-1', issuedAtMs: at('2026-12-15T23:30:00Z') }),
    issue('last-week', { weekCommencingMs: at('2026-12-07T00:00:00Z'), issuedAtMs: at('2026-12-07T09:00:00Z') }),
    issue('signed', { talkId: 'up-1', weekCommencingMs: at('2026-12-02T10:00:00Z'), issuedAtMs: at('2026-12-02T10:00:00Z') }),
    issue('scheduled', { status: 'scheduled', publishAtMs: at('2026-12-17T08:00:00Z') }),
    issue('someone-else'),
  ],
  signatures: [
    sig('this-week', 'U1'), sig('this-week', 'u2', 'signed'),
    sig('rams', 'old-u1'), sig('LAST-WEEK', 'u1'), sig('signed', 'u1', 'complete'), sig('scheduled', 'u1'), sig('someone-else', 'u2'), sig('gone', 'u1'),
  ],
  talks, libraryTalks, ramsDocuments, personIds: ['u1', 'OLD-U1'], nowMs: now, timeZone: zone,
}

test('P360: a person is asked to sign issued talks and RAMS under any id they go by; never a scheduled one', () => {
  const list = R.toolboxTalksToSign(input)
  assert.deepEqual(list.weeks, [
    { dayKey: '2026-12-14', label: '14 Dec 2026' },
    { dayKey: '2026-12-07', label: '7 Dec 2026' },
    { dayKey: '2026-11-30', label: '30 Nov 2026' },
  ])
  assert.equal(list.weekDayKey, '2026-12-14')
  assert.deepEqual(list.rows.map((row) => [row.issueId, row.signatureId, row.title, row.reference, row.trade, row.whenText, row.stateText, row.actionText, row.signedCount, row.recipientCount]), [
    ['this-week', 'this-week-U1', 'Safe Isolation', 'TBT-ELE-004', 'Electrical', 'W/C 14 Dec 2026', 'Awaiting', 'Open to sign', 1, 2],
    ['rams', 'rams-old-u1', 'Roof RAMS', 'rams-1', 'Roofing', 'Sent 15 Dec 2026', 'Awaiting', 'Open to sign', 0, 1],
  ])
  assert.deepEqual(list.assigned.map((row) => [row.issueId, row.state, row.canSign]), [
    ['rams', 'awaiting', true], ['this-week', 'awaiting', true], ['last-week', 'overdue', true], ['signed', 'signed', false],
  ])
  assert.equal(list.openCount, 3)
  // Point 135: not the scheduled talk, nor the row whose talk is gone (5 before).
  assert.deepEqual([list.bannerCount, list.bannerText], [3, '3 toolbox talks to sign'])
})

test('P360: a chosen week, the signed row’s name from its file, and nothing for someone not on the job', () => {
  const older = R.toolboxTalksToSign({ ...input, weekDayKey: '2026-11-30' }).rows
  assert.deepEqual(older.map((row) => [row.issueId, row.title, row.trade, row.actionText]), [['signed', 'Site induction', 'General', 'View signed']])
  assert.deepEqual(R.toolboxTalksToSign({ ...input, weekDayKey: '2026-10-05' }).rows, [])
  const none = R.toolboxTalksToSign({ ...input, personIds: ['u9', ''] })
  assert.deepEqual([none.weeks, none.weekDayKey, none.rows, none.assigned, none.bannerText], [[], null, [], [], ''])
  assert.equal(none.emptyTitle, 'No talks this week')
})

test('P360: an issue with no stored week is never hidden, dated or overdue', () => {
  const bare = { id: 'bare', talkId: 'missing' }
  const list = R.toolboxTalksToSign({ ...input, issues: [...input.issues, bare], signatures: [...input.signatures, sig('bare', 'u1')] })
  const row = list.rows.find((entry) => entry.issueId === 'bare')!
  assert.deepEqual([row.title, row.whenText, row.reference, row.state], ['Toolbox talk', '', '', 'awaiting'])
})

test('P360 overdue: a week after the organisation day the talk’s week starts on, across a clock change and in New York', () => {
  const overdue = (week: string, nowIso: string, timeZone = zone, status = 'awaiting') => R.toolboxIssueIsOverdue({ status, weekCommencingMs: at(week) }, at(nowIso), timeZone)
  // Week from Mon 26 Oct 2026 (GMT) ends Mon 2 Nov 00:00.
  assert.equal(overdue('2026-10-26T15:00:00Z', '2026-11-02T00:00:00Z'), false)
  assert.equal(overdue('2026-10-26T15:00:00Z', '2026-11-02T00:00:01Z'), true)
  // Week from Mon 19 Oct (BST) ends Mon 26 Oct 00:00 GMT, an hour later than seven times 24 hours.
  assert.equal(overdue('2026-10-18T23:00:00Z', '2026-10-25T23:30:00Z'), false)
  assert.equal(overdue('2026-10-18T23:00:00Z', '2026-10-26T00:00:01Z'), true)
  assert.equal(overdue('2026-12-07T05:00:00Z', '2026-12-14T04:59:00Z', 'America/New_York'), false)
  assert.equal(overdue('2026-12-07T05:00:00Z', '2026-12-14T05:01:00Z', 'America/New_York'), true)
  assert.equal(overdue('2026-01-05T00:00:00Z', '2026-12-14T05:01:00Z', zone, 'completed'), false)
})

test('P360: the counts and the scheduled list are web’s old answers for every mix of publish times', () => {
  let seed = 11
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  for (let round = 0; round < 400; round++) {
    const issues = Array.from({ length: next(6) }, (_, i) => ({ id: `i${i}`, publishAtMs: [null, now - 1, now, now + 1, now + 9e7][next(5)] }))
    // One row per person and issue, as both apps write them; a person with two rows on one issue is the §1 test below.
    const signatures = [...new Map(Array.from({ length: next(12) }, () => sig(`i${next(7)}`, `u${next(4)}`, ['pending', 'signed'][next(2)])).map((row) => [row.id, row])).values()]
    const active = new Set(issues.filter((row) => !row.publishAtMs || row.publishAtMs <= now).map((row) => row.id))
    assert.equal(R.toolboxTalkAwaitingCount({ issues, signatures, nowMs: now }), signatures.filter((row) => active.has(row.issueId) && row.status !== 'signed').length)
    const totals = R.toolboxTalkSignOffTotals({ issues, signatures, nowMs: now })
    assert.equal(totals.total - totals.signed, R.toolboxTalkAwaitingCount({ issues, signatures, nowMs: now }))
    assert.equal(R.toolboxScheduledTalks({ issues, nowMs: now }).rows.length, issues.length - active.size)
  }
})

test('P360 scheduled talks: soonest first, in the organisation’s time', () => {
  const list = R.toolboxScheduledTalks({
    issues: [
      issue('b', { publishAtMs: at('2027-06-02T07:00:00Z'), recipientUserIds: ['u1', 'u2'] }),
      issue('a', { publishAtMs: at('2026-12-17T08:00:00Z') }),
      issue('now', { publishAtMs: now }),
    ],
    talks, libraryTalks, nowMs: now, timeZone: zone,
  })
  assert.deepEqual(list.rows.map((row) => [row.issueId, row.title, row.whenText, row.recipientsText]), [
    ['a', 'Safe Isolation', 'Scheduled for 17 Dec 2026, 08:00', '1 recipient'],
    ['b', 'Safe Isolation', 'Scheduled for 2 Jun 2027, 08:00', '2 recipients'],
  ])
  assert.deepEqual([list.title, list.emptyText], ['Scheduled Toolbox Talks', 'No scheduled toolbox talks.'])
})

test('a stored file’s name reads as web’s URL-based code read it', () => {
  const old = (fileURL: string) => {
    let path = fileURL.trim().split('?')[0].split('#')[0]
    try { path = new URL(fileURL.trim()).pathname } catch { /* not absolute */ }
    let decoded = path
    try { decoded = decodeURIComponent(path) } catch { decoded = path }
    const name = (decoded.split('/').filter(Boolean).pop() || '').replace(/\.[a-z0-9]+$/i, '').replace(/\+/g, ' ').replace(/_/g, ' ').replace(/%20/g, ' ').trim()
    return name ? R.displayTalkTitle(name) : null
  }
  for (const url of [
    'https://firebasestorage.googleapis.com/v0/b/x/o/organizations%2Fo%2FhealthSafety%2Fdul1tDjfQfMX6ruXPHb8kJX5P7g2%201789399717%20Pre-Start%202Jun26.pdf?alt=media&token=1',
    'gs://bucket/organizations/o/a_b+c.docx', 'organizations/o/plain name.pdf', 'https://x.test/', 'https://x.test', 'https://x.test/%zz.pdf', 'https://x.test/a%2520b.pdf#p', 'Résumé.pdf',
  ]) assert.equal(R.talkFileNameHint(url), old(url), url)
  assert.equal(R.talkFileNameHint(null), null)
})

const roster = [{ id: 'u1', email: '1@x.com' }, { id: 'u2', email: '2@x.com', formerUserIds: ['inv-2'] }, { id: 'mgr', email: 'm@x.com' }]
const remind = (extra: object = {}) =>
  R.toolboxTalkReminder({
    issue: { id: 'i1', publishAtMs: null },
    signatures: [sig('i1', 'u1'), sig('I1', 'inv-2'), sig('i1', 'mgr'), sig('i1', 'u3', 'signed'), sig('i2', 'u1')],
    talkTitle: 'Ladders', sender: 'mgr', roster, jobId: 'JOB-1', jobCollection: 'smallWorks', nowMs: now, ...extra,
  })

test('P472: everyone still to sign is stamped and told, never the sender, each account once', () => {
  const reminder = remind()
  assert.deepEqual(reminder.pendingUserIds, ['u1', 'inv-2', 'mgr'])
  // The stamp only: never the entry's status, read mark, signature or time.
  assert.deepEqual(reminder.fieldWrites.slice(0, 4), [['id', 'i1-u1'], ['issueId', 'i1'], ['userId', 'u1'], ['reminderSentAt', now]].map(([field, value]) => ({
    fieldPath: ['signatureRecords', R.healthSafetySignatureKey('i1', 'u1'), field], value,
  })))
  assert.equal(reminder.fieldWrites.length, 3 * 4)
  assert.deepEqual(reminder.arrayRows[0], { id: 'i1-u1', issueId: 'i1', userId: 'u1', status: 'pending', readConfirmed: false, reminderSentAt: now })
  assert.deepEqual([reminder.arrayRows.length, reminder.timestampFields], [3, ['reminderSentAt']])
  assert.deepEqual(reminder.notices, ['u1', 'u2'].map((userId) => ({
    type: 'hs_toolbox_reminder', title: 'Toolbox Talk Reminder', message: 'Ladders is still awaiting your signature.', userId, relatedId: 'JOB-1', catalogue: 'smallWorks',
  })))
  assert.deepEqual(remind({ words: 'web', talkTitle: 'A $& B' }).notices.map((row) => [row.title, row.message])[0], ['Toolbox talk reminder', 'Please sign “A $& B”.'])
})

test('P472: nobody is reminded of a scheduled talk or one everyone signed', () => {
  for (const reminder of [remind({ issue: { id: 'i1', publishAtMs: now + 1 } }), remind({ signatures: [sig('i1', 'u1', 'signed')] }), remind({ issue: { id: '' } })]) {
    assert.deepEqual([reminder.pendingUserIds, reminder.fieldWrites, reminder.arrayRows, reminder.notices], [[], [], [], []])
  }
  assert.equal(R.toolboxReminderTalkTitle({ issue: { talkId: 'up-1' }, talks: [{ id: 'up-1', title: 'Dust' }] }), 'Dust')
  assert.equal(R.toolboxReminderTalkTitle({ issue: { talkId: '', ramsDocumentId: 'rams-1' }, talks, ramsDocuments }), 'Roof RAMS')
  assert.equal(R.toolboxReminderTalkTitle({ issue: { talkId: 'x' }, talks }), 'H&S sign-off')
})

type Doc = { signatures: Record<string, unknown>[]; signatureRecords?: Record<string, Record<string, unknown>> }
/** The `update` an app makes with field paths and one `arrayUnion`. */
const applyWrites = (doc: Doc, writes: { fieldPath: string[]; value: unknown }[], arrayRows: Record<string, unknown>[]): Doc => {
  const next = structuredClone(doc)
  for (const { fieldPath, value } of writes) {
    let at = next as Record<string, unknown>
    for (const part of fieldPath.slice(0, -1)) at = (at[part] ??= {}) as Record<string, unknown>
    at[fieldPath[fieldPath.length - 1]] = structuredClone(value)
  }
  const stored = new Set(next.signatures.map((row) => JSON.stringify(row)))
  next.signatures.push(...arrayRows.filter((row) => !stored.has(JSON.stringify(row))).map((row) => structuredClone(row)))
  return next
}
const applyReminder = (doc: Doc, reminder: R.ToolboxReminder) => applyWrites(doc, reminder.fieldWrites, reminder.arrayRows)
/** A list save from a copy read earlier (`healthSafetyDocumentWriteFields`, as both apps save the lists). */
const saveOldList = (doc: Doc, signatures: Record<string, unknown>[]): Doc => ({ ...doc, ...R.healthSafetyDocumentWriteFields(doc, { signatures }).set })
const readSignatures = (doc: Doc) => R.parseHealthSafetyDocument(doc).signatures

test('P472: someone who signs while the reminder is being sent keeps their signature, image and time, also after a later save from the old copy', () => {
  const readBefore = [sig('i1', 'u1'), sig('i1', 'u5')]
  const signedAt = now - 5000
  const signing = R.healthSafetySignatureWriteFields({ issueId: 'i1', userId: 'u1', signatureId: 'i1-u1', status: 'signed', readConfirmed: true, signatureImageBase64: 'INK', signedAt })!
  const signedDoc = applyWrites({ signatures: readBefore }, [signing], [signing.arrayRow])
  // The sender's copy does not have the signature yet.
  const reminder = remind({ signatures: readBefore })
  assert.deepEqual(reminder.pendingUserIds, ['u1', 'u5'])
  const stamped = readBefore.map((row) => ({ ...row, readConfirmed: false, reminderSentAt: now }))
  const phone = applyReminder(signedDoc, reminder)
  for (const doc of [phone, saveOldList(phone, stamped), saveOldList(phone, readBefore), saveOldList(signedDoc, stamped) /* web's reminder */]) {
    const mine = readSignatures(doc).find((row) => row.userId === 'u1')!
    assert.deepEqual([mine.status, mine.readConfirmed, mine.signatureImageBase64, mine.signedAtMs], ['signed', true, 'INK', signedAt])
    assert.equal(readSignatures(doc).find((row) => row.userId === 'u5')!.status, 'pending')
  }
  assert.equal(readSignatures(phone).find((row) => row.userId === 'u5')!.reminderSentAtMs, now)
  // Replacing the whole entry, as the iPhone's own code does today, loses it at the next save from the old copy.
  const whole = reminder.arrayRows.map((value) => ({ fieldPath: ['signatureRecords', R.healthSafetySignatureKey(value.issueId, value.userId)], value }))
  assert.equal(readSignatures(saveOldList(applyWrites(signedDoc, whole, reminder.arrayRows), stamped)).find((row) => row.userId === 'u1')!.status, 'pending')
})

test('P472: with no signature in between, a reminder reads back exactly as replacing the whole entry did', () => {
  const entry = (row: ReturnType<typeof sig>, extra: object = {}) => ({ [R.healthSafetySignatureKey(row.issueId, row.userId)]: { ...row, readConfirmed: false, ...extra } })
  const rows = [sig('i1', 'u1'), sig('I1', 'inv-2'), sig('i1', 'mgr'), sig('i1', 'u3', 'signed'), sig('i2', 'u1')]
  const docs: Doc[] = [
    { signatures: rows },
    { signatures: rows, signatureRecords: { ...entry(rows[0]), ...entry(rows[3], { signedAt: now - 9 }), ...entry(rows[4]) } },
    { signatures: rows, signatureRecords: { ...entry(rows[0], { reminderSentAt: now - 8.64e7 }), ...entry(rows[2], { reminderSentAt: now - 1 }) } },
    { signatures: [], signatureRecords: { ...entry(rows[0]), ...entry(rows[1]) } },
  ]
  for (const doc of docs) {
    const reminder = remind({ signatures: readSignatures(doc) })
    assert.ok(reminder.arrayRows.length > 0)
    const whole = reminder.arrayRows.map((value) => ({ fieldPath: ['signatureRecords', R.healthSafetySignatureKey(value.issueId, value.userId)], value }))
    assert.deepEqual(readSignatures(applyReminder(doc, reminder)), readSignatures(applyWrites(doc, whole, reminder.arrayRows)))
  }
})

test('§1: who is still to sign is the straightforward answer on generated talks, people and rosters', () => {
  /** Works each person's ids out again for every row. */
  const plain = (signatures: ReturnType<typeof sig>[], people: Parameters<typeof R.toolboxRowsStillToSign>[1]) =>
    signatures.filter((row) => {
      if (row.status === 'signed') return false
      const ids = new Set([row.userId, ...R.personIdSet({ id: row.userId }, people)].map(R.normalizeDocumentId).filter(Boolean))
      return !signatures.some((other) => other.status === 'signed' && R.normalizeDocumentId(other.issueId) === R.normalizeDocumentId(row.issueId) && ids.has(R.normalizeDocumentId(other.userId)))
    })
  let seed = 29
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const spell = (id: string) => [id, id.toUpperCase(), ` ${id} `][next(3)]
  let excused = 0
  for (let round = 0; round < 1500; round++) {
    const people = 1 + next(8)
    const generated = Array.from({ length: next(9) }, () => ({
      id: spell(`p${next(people)}`),
      email: [null, '', `m${next(5)}@x.com`, `M${next(5)}@X.com `][next(4)],
      formerUserIds: Array.from({ length: next(3) }, () => spell(`p${next(people + 3)}`)),
      sameEmailUserIds: next(4) ? null : [spell(`p${next(people)}`)],
    }))
    const people2 = next(12) ? generated : null
    const signatures = Array.from({ length: next(24) }, (_, i) => sig(spell(`i${next(4)}`), next(40) ? spell(`p${next(people + 2)}`) : '', ['pending', 'signed', 'pending'][next(3)], `s${i}`))
    const answer = R.toolboxRowsStillToSign(signatures, people2)
    assert.deepEqual(answer, plain(signatures, people2))
    excused += signatures.filter((row) => row.status !== 'signed').length - answer.length
  }
  assert.ok(excused > 500, `the rule must matter in the generated data (${excused})`)
})

test('§39: when a talk is scheduled, what counts as no title, a talk’s trade and an issue’s name', () => {
  for (const [publishAtMs, scheduled] of [[now + 1, true], [now, false], [now - 1, false], [null, false], [undefined, false], [Number.NaN, false], [String(now + 1), false]] as const) {
    assert.equal(R.toolboxIssueIsScheduled({ publishAtMs: publishAtMs as number | null }, now), scheduled, String(publishAtMs))
  }
  for (const title of ['', '  ', 'Untitled', ' TOOLBOX TALK ', 'tbt', 'TBT-ELE-004', 'Uploaded talk', 'custom']) assert.equal(R.isPlaceholderTalkTitle(title), true, title)
  for (const title of ['Safe Isolation', 'TBT-ELE-004 Safe isolation', 'Untitled 2', 'Customs yard']) assert.equal(R.isPlaceholderTalkTitle(title), false, title)
  assert.deepEqual(
    [{ isGeneral: true, trades: ['Electrical'] }, { trades: ['Electrical', ' ', 'Plumbing '] }, { trades: [] }, {}].map((talk) => R.toolboxTalkTradeText(talk)),
    ['General', 'Electrical, Plumbing', 'General', 'General']
  )
  const name = (talk: object | null, more: object = {}) => R.toolboxIssueTitle({ issue: { talkId: 'T1' }, talks: talk ? [{ id: 't1', ...talk }] : [], ...more })
  assert.equal(name({ title: 'Ladders' }), 'Ladders')
  assert.equal(name({ title: 'Ladders' }, { libraryTalks: [{ id: 'T1', title: 'Ladder safety' }] }), 'Ladder safety')
  assert.equal(name({ title: 'Ladders' }, { issue: { talkId: 'T1', ramsDocumentId: 'rams-1' }, ramsDocuments }), 'Roof RAMS')
  assert.equal(name({ title: 'dul1tDjfQfMX6ruXPHb8kJX5P7g2 1789399717 Dust' }), 'Dust')
  assert.equal(name({ title: 'TBT-1', fileURL: 'https://x.test/Hot%20works.pdf' }), 'Hot works')
  assert.equal(name({ title: 'Untitled', fileURL: 'https://x.test/untitled.pdf' }), 'Toolbox talk')
  assert.equal(name(null), 'Toolbox talk')
})

test('§1: someone who signed under another id is not asked again (a former id, any letter case, a second account on the email)', () => {
  const twoIds = [{ id: 'NEW', email: 'n@x.com', formerUserIds: ['OLD'] }, { id: 'acc-1', email: 'P@x.com' }, { id: 'acc-2', email: 'p@x.com ' }, { id: 'u5', email: '5@x.com' }]
  const signatures = [
    sig('i1', 'NEW'), sig('i1', 'old', 'signed'), // signed as the old invite
    sig('i1', 'acc-1'), sig('I1', 'ACC-2', 'signed'), // signed on the other account
    sig('i1', 'u5'), sig('i2', 'u5', 'signed'), // signed another talk only
  ]
  const reminder = remind({ signatures, roster: twoIds, sender: null })
  assert.deepEqual(reminder.pendingUserIds, ['u5'])
  assert.deepEqual(reminder.arrayRows.map((row) => row.userId), ['u5'])
  assert.deepEqual(reminder.notices.map((notice) => notice.userId), ['u5'])
  assert.deepEqual(R.toolboxRowsStillToSign(signatures, twoIds).map((row) => [row.issueId, row.userId]), [['i1', 'u5']])
  const issues = [{ id: 'i1' }, { id: 'i2' }]
  assert.equal(R.toolboxTalkAwaitingCount({ issues, signatures, nowMs: now, roster: twoIds }), 1)
  // With no roster only the id itself is known.
  assert.equal(R.toolboxTalkAwaitingCount({ issues, signatures, nowMs: now }), 3)
})

test('§1: a talk I signed under any of my ids is signed, whatever the order of the rows', () => {
  for (const mine of [[sig('this-week', 'u1'), sig('this-week', 'old-u1', 'signed')], [sig('this-week', 'old-u1', 'signed'), sig('this-week', 'u1')]]) {
    const list = R.toolboxTalksToSign({ ...input, issues: [issue('this-week'), issue('rams')], signatures: [...mine, sig('rams', 'u1'), sig('rams', 'OLD-u1')] })
    assert.deepEqual(list.rows.map((row) => [row.issueId, row.signatureUserId, row.state, row.canSign]), [['this-week', 'old-u1', 'signed', false], ['rams', 'u1', 'awaiting', true]])
    assert.deepEqual([list.openCount, list.bannerCount, list.bannerText], [1, 1, '1 toolbox talk to sign'])
  }
})

test('1.198.0: a talk is taken back while nobody has signed it, and a person only while it is still scheduled', () => {
  const ask = (publishAtMs: number | null, userId?: string, signatures = [sig('other', 'u1', 'signed'), sig('I1', 'u1')]) =>
    R.toolboxTalkTakeBackRefusal({ issue: { id: 'i1', publishAtMs }, signatures, nowMs: now, userId })
  const signed = [sig('I1', 'u1', 'complete'), sig('I1', 'u2')]
  assert.deepEqual([ask(null), ask(now), ask(now + 1)], [null, null, null])
  assert.deepEqual([ask(null, 'u1'), ask(now, 'u1'), ask(now + 1, 'u1'), ask(null, ' ')], ['sent', 'sent', null, null])
  assert.deepEqual([ask(null, undefined, signed), ask(now + 1, 'u2', signed)], ['signed', 'signed'])
  for (const refusal of ['signed', 'sent'] as const) assert.ok(R.TOOLBOX_TAKE_BACK_COPY[refusal].endsWith('.'))
})
