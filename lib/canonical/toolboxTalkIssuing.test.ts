import { test } from 'node:test'
import assert from 'node:assert/strict'
import { UserRole, type User } from '../../types/index.ts'
import {
  TOOLBOX_ISSUE_COPY,
  TOOLBOX_ISSUE_REFUSALS,
  parseHealthSafetyDocument,
  parseUserDocument,
  toolboxPublishTimeText,
  toolboxRecipientTrade,
  toolboxRecipientsSelectedText,
  toolboxScheduleDefaults,
  toolboxScheduleTime,
  toolboxTalkAddRecipientsRows,
  toolboxTalkAddRecipientsWrite,
  toolboxTalkIssueRows,
  toolboxTalkNotNotifiedText,
  toolboxTalkIssueWrite,
  toolboxTalkRecipientChoices,
  toolboxTalkRecipientEligible,
  type ToolboxLibraryTalk,
} from './index.ts'
import { notificationDocumentId } from './bookingLeaveNotices.ts'

const NOW = Date.UTC(2026, 11, 24, 9, 30)
const LONDON = 'Europe/London'

type Level = 'operative' | 'manager' | 'admin'

/** A person as Firestore stores them, read the way every phone reads them. */
function stored(id: string, level: Level, extra: Record<string, unknown> = {}) {
  return parseUserDocument(id, {
    organizationId: 'org',
    email: `${id}@x.test`,
    firstName: id,
    surname: 'Test',
    passwordSet: true,
    isActive: true,
    role: level,
    adminAccess: level === 'admin',
    manager: level === 'manager',
    operativeMode: level === 'operative',
    ...extra,
  })!
}

/** The same person as the website holds them. */
function webUser(id: string, level: Level, extra: Partial<User> = {}): User {
  return {
    id,
    organizationId: 'org',
    email: `${id}@x.test`,
    firstName: id,
    surname: 'Test',
    passwordSet: true,
    isActive: true,
    isSuperAdmin: false,
    policyAccepted: true,
    role: level === 'admin' ? UserRole.ADMIN : level === 'manager' ? UserRole.MANAGER : UserRole.OPERATIVE,
    permissions: { adminAccess: level === 'admin', manager: level === 'manager', operativeMode: level === 'operative', operatives: false },
    createdAt: new Date(NOW),
    updatedAt: new Date(NOW),
    ...extra,
  } as unknown as User
}

const talk: ToolboxLibraryTalk = {
  id: 'TBT-GEN-001',
  referenceCode: 'TBT-GEN-001',
  title: ' Ladders ',
  category: 'General',
  isGeneral: true,
  trades: [],
  purpose: 'Falls',
  keyPoints: ['Three points of contact'],
  source: 'library',
  status: 'approved',
  fileURL: null,
}

const people = [stored('mgr', 'manager'), stored('op-1', 'operative'), stored('op-2', 'operative'), stored('boss', 'admin')]
const job = { jobId: 'job-1', jobCollection: 'projects' as const, siteName: 'Station Road', roster: people, nowMs: NOW, timeZone: LONDON }
const issuing = { ...job, issueId: 'issue-1', talk, issuer: people[0], recipientUserIds: ['op-1'] }

// MARK: - Who

test('operatives, managers and admins can be sent a talk, however the app holds them', () => {
  for (const level of ['operative', 'manager', 'admin'] as const) {
    assert.equal(toolboxTalkRecipientEligible(stored('a', level)), true, `stored ${level}`)
    assert.equal(toolboxTalkRecipientEligible(webUser('a', level)), true, `web ${level}`)
  }
})

test('nobody who cannot sign it: pending, inactive, a ghost, a deleted profile', () => {
  const refused: [string, Record<string, unknown>][] = [
    ['pending', { passwordSet: false }],
    ['inactive', { isActive: false }],
    ['ghost', { ghost: true, passwordSet: false, email: '' }],
    ['a ghost given a password flag by mistake', { ghost: true }],
    ['deleted', { email: '', firstName: 'Deleted', surname: 'user' }],
  ]
  for (const [name, extra] of refused) {
    assert.equal(toolboxTalkRecipientEligible(stored('a', 'operative', extra)), false, `stored ${name}`)
    assert.equal(toolboxTalkRecipientEligible(webUser('a', 'operative', extra as Partial<User>)), false, `web ${name}`)
  }
  assert.equal(toolboxTalkRecipientEligible(null), false)
})

test('the trade a person is listed under', () => {
  assert.equal(toolboxRecipientTrade({ tradeTypePreset: 'Electrician' }), 'Electrician')
  assert.equal(toolboxRecipientTrade({ tradeTypePreset: 'Other', tradeTypeCustom: 'Splicer' }), 'Splicer')
  assert.equal(toolboxRecipientTrade({}), 'General')
  assert.equal(toolboxRecipientTrade(null), 'General')
})

test('people are grouped by trade, General last in the list and first among the chips, and searched', () => {
  const users = [
    stored('Cara', 'operative', { surname: 'Lee', tradeTypePreset: 'Electrician' }),
    stored('Amy', 'operative', { surname: 'Watts', tradeTypePreset: 'Electrician' }),
    stored('Ben', 'operative', { surname: 'Cole', tradeTypePreset: 'Plumber' }),
    stored('Ada', 'admin', { surname: 'Admin' }),
    stored('Ina', 'operative', { surname: 'Active', tradeTypePreset: 'Electrician', isActive: false }),
  ]
  const all = toolboxTalkRecipientChoices({ users })
  assert.deepEqual(all.trades, ['All', 'General', 'Electrician', 'Plumber'])
  assert.deepEqual(
    all.groups.map((group) => [group.trade, group.people.map((person) => person.name)]),
    [['Electrician', ['Amy Watts', 'Cara Lee']], ['Plumber', ['Ben Cole']], ['General', ['Ada Admin']]]
  )
  assert.deepEqual([...all.eligibleUserIds].sort(), ['Ada', 'Amy', 'Ben', 'Cara'])
  const ids = (search: string, trade = 'All') =>
    toolboxTalkRecipientChoices({ users, search, trade }).groups.flatMap((group) => group.people.map((person) => person.userId))
  assert.deepEqual(ids('', 'Electrician'), ['Amy', 'Cara'])
  assert.deepEqual(ids(' COLE '), ['Ben'])
  assert.deepEqual(ids('plumb'), ['Ben'])
  assert.deepEqual(ids('ada@x.test'), ['Ada'])
  assert.deepEqual(ids('nobody'), [])
  // The chips stay as they are while searching.
  assert.deepEqual(toolboxTalkRecipientChoices({ users, search: 'cole' }).trades, all.trades)
})

test('a person with two records is one entry, and is left out once either record was sent the talk', () => {
  const users = [
    stored('old-invite', 'operative', { email: 'jo@x.test', passwordSet: false, firstName: 'Jo' }),
    stored('jo', 'operative', { email: 'JO@x.test', firstName: 'Jo', formerUserIds: ['older-invite'] }),
    stored('sam', 'operative'),
  ]
  assert.deepEqual([...toolboxTalkRecipientChoices({ users }).eligibleUserIds].sort(), ['jo', 'sam'])
  for (const already of ['JO', 'old-invite', 'older-invite']) {
    assert.deepEqual(toolboxTalkRecipientChoices({ users, alreadySentUserIds: [already] }).eligibleUserIds, ['sam'], already)
  }
})

test('Live lists the people booked on this job, by any id they go by; cancelled bookings and other jobs never', () => {
  const users = [stored('op-1', 'operative'), stored('op-2', 'operative'), stored('op-3', 'operative'), stored('mgr', 'manager')]
  const choices = toolboxTalkRecipientChoices({
    users,
    operatives: [{ id: 'row-2', email: 'op-2@x.test' }] as never,
    jobId: 'JOB-1',
    trade: 'Live',
    bookings: [
      { operativeId: 'OP-1', projectId: 'job-1', status: 'Completed' },
      { operativeId: 'row-2', projectId: 'job-1', status: 'Confirmed' },
      { operativeId: 'op-3', projectId: 'job-1', status: 'Cancelled' },
      { operativeId: 'op-3', projectId: 'job-2', status: 'Confirmed' },
    ],
    managerSiteBookings: [{ userId: 'mgr', locationType: 'office', locationId: 'job-1' }],
  })
  assert.deepEqual([...choices.liveUserIds].sort(), ['op-1', 'op-2'])
  assert.deepEqual(choices.groups.flatMap((group) => group.people.map((person) => person.userId)).sort(), ['op-1', 'op-2'])
  assert.deepEqual(toolboxTalkRecipientChoices({ users }).liveUserIds, [])
})

test('an empty booking row is skipped, a blank person id falls back to the operative id, and a manager booking with no status counts', () => {
  const users = [stored('op-1', 'operative'), stored('mgr', 'manager')]
  const { liveUserIds } = toolboxTalkRecipientChoices({
    users,
    jobId: 'job-1',
    bookings: [null, undefined, { personId: '', operativeId: 'op-1', projectId: 'job-1', status: 'Confirmed' }] as never,
    managerSiteBookings: [null, { userId: 'mgr', locationType: 'project', locationId: 'job-1' }] as never,
  })
  assert.deepEqual([...liveUserIds].sort(), ['mgr', 'op-1'])
  // A labour booking stored with no status occupies the day too; a cancelled one does not.
  const status = (value: unknown) =>
    [...toolboxTalkRecipientChoices({ users, jobId: 'job-1', bookings: [{ operativeId: 'op-1', projectId: 'job-1', status: value }] as never }).liveUserIds]
  assert.deepEqual([status(undefined), status(''), status('Cancelled')], [['op-1'], ['op-1'], []])
})

test('the line under the list', () => {
  assert.equal(toolboxRecipientsSelectedText(0), 'Select at least one recipient.')
  assert.equal(toolboxRecipientsSelectedText(3), '3 selected')
})

// MARK: - When

test('a scheduled talk opens on tomorrow at 08:00 and goes live on the organisation clock', () => {
  assert.deepEqual(toolboxScheduleDefaults(NOW, LONDON), { dayKey: '2026-12-25', time: '08:00' })
  // Half past eight in the evening in New York is already the next day in London.
  assert.equal(toolboxScheduleDefaults(Date.UTC(2026, 11, 25, 1, 30), 'America/New_York').dayKey, '2026-12-25')
  const time = toolboxScheduleTime({ dayKey: '2026-12-25', time: '08:00', nowMs: NOW, timeZone: LONDON })
  assert.deepEqual(time, {
    publishAtMs: Date.UTC(2026, 11, 25, 8, 0),
    isPast: false,
    buttonText: 'Schedule talk',
    goesLiveText: 'Goes live Friday 25 Dec 2026 at 08:00',
  })
  assert.equal(
    toolboxScheduleTime({ dayKey: '2026-12-25', time: '08:00', nowMs: NOW, timeZone: 'America/New_York' }).publishAtMs,
    Date.UTC(2026, 11, 25, 13, 0)
  )
})

test('08:00 is 08:00 on the days the clocks change', () => {
  const at = (dayKey: string) => toolboxScheduleTime({ dayKey, time: '08:00', nowMs: 0, timeZone: LONDON }).publishAtMs
  assert.equal(at('2027-03-28'), Date.UTC(2027, 2, 28, 7, 0))
  assert.equal(at('2027-10-31'), Date.UTC(2027, 9, 31, 8, 0))
})

test('a time that has passed is issued now, never refused; a missing or impossible one is not a time', () => {
  const past = toolboxScheduleTime({ dayKey: '2026-12-24', time: '09:30', nowMs: NOW, timeZone: LONDON })
  assert.deepEqual([past.isPast, past.buttonText, past.goesLiveText], [true, 'Issue now (time is in the past)', ''])
  for (const [dayKey, time] of [['', '08:00'], ['2026-12-25', ''], ['2026-02-30', '08:00'], ['2026-12-25', '24:00'], ['25/12/2026', '08:00']]) {
    const none = toolboxScheduleTime({ dayKey, time, nowMs: NOW, timeZone: LONDON })
    assert.deepEqual(none, { publishAtMs: null, isPast: false, buttonText: 'Schedule talk', goesLiveText: '' }, `${dayKey} ${time}`)
  }
  assert.equal(toolboxPublishTimeText(Date.UTC(2026, 8, 7, 7, 5), LONDON), 'Monday 7 Sept 2026 at 08:05')
  // The cards keep the short day they have always shown.
  assert.equal(toolboxPublishTimeText(Date.UTC(2026, 8, 25, 7), LONDON, { shortDay: true }), 'Fri 25 Sept 2026 at 08:00')
})

// MARK: - Issuing

test('issuing a talk: the issue, one signature each, and one notice each but never to the issuer', () => {
  const rows = toolboxTalkIssueRows({ ...issuing, recipientUserIds: ['op-1', 'OP-1', 'op-2'], includeIssuer: true })
  assert.equal(rows.refusal, null)
  assert.deepEqual(rows.issue, {
    id: 'issue-1',
    projectId: 'job-1',
    talkId: 'TBT-GEN-001',
    weekCommencing: Date.UTC(2026, 11, 21),
    issuedByUserId: 'mgr',
    issuedAt: NOW,
    recipientUserIds: ['op-1', 'op-2', 'mgr'],
    status: 'awaiting',
  })
  assert.deepEqual(rows.signatures.map((row) => [row.issueId, row.userId, row.status, row.readConfirmed]), [
    ['issue-1', 'op-1', 'pending', false],
    ['issue-1', 'op-2', 'pending', false],
    ['issue-1', 'mgr', 'pending', false],
  ])
  assert.equal(rows.talkToCopy, talk)
  assert.deepEqual(rows.notices.map(({ id: _id, ...row }) => row), ['op-1', 'op-2'].map((userId) => ({
    type: 'toolbox_talk_issued',
    title: 'Toolbox talk issued',
    message: 'mgr Test issued Ladders on Station Road.',
    userId,
    relatedId: 'job-1',
    catalogue: 'projects',
  })))
  // Sent again after a lost connection: the same ids, so nobody signs or is told twice.
  const again = toolboxTalkIssueRows({ ...issuing, recipientUserIds: ['op-1', 'op-2'], includeIssuer: true, nowMs: NOW + 60_000 })
  assert.deepEqual(again.notices.map((row) => row.id), rows.notices.map((row) => row.id))
  assert.deepEqual(again.signatures.map((row) => row.id), rows.signatures.map((row) => row.id))
  assert.equal(new Set([...rows.signatures, ...rows.notices].map((row) => row.id)).size, 5)
})

test('an empty row among the stored talks is skipped', () => {
  assert.equal(toolboxTalkIssueRows({ ...issuing, storedTalks: [null, {}] }).talkToCopy, talk)
  assert.equal(toolboxTalkIssueRows({ ...issuing, storedTalks: [null, { id: 'tbt-gen-001' }] }).talkToCopy, null)
})

test('the issuer signs once, whether they tick themself, "Sign as issuer", or both', () => {
  const ids = (recipientUserIds: string[], includeIssuer: boolean) =>
    toolboxTalkIssueRows({ ...issuing, recipientUserIds, includeIssuer }).issue?.recipientUserIds
  assert.deepEqual(ids(['mgr', 'op-1'], true), ['mgr', 'op-1'])
  assert.deepEqual(ids([], true), ['mgr'])
  assert.deepEqual(ids(['op-1'], false), ['op-1'])
})

test('a talk is not issued without a talk, a person or, when scheduling, a time', () => {
  const refusal = (input: Partial<Parameters<typeof toolboxTalkIssueRows>[0]>) => {
    const rows = toolboxTalkIssueRows({ ...issuing, ...input })
    assert.deepEqual([rows.issue, rows.signatures, rows.notices, rows.talkToCopy], [null, [], [], null])
    assert.equal(rows.message, TOOLBOX_ISSUE_REFUSALS[rows.refusal!])
    return rows.message
  }
  assert.equal(refusal({ talk: null }), 'Choose a toolbox talk.')
  assert.equal(refusal({ recipientUserIds: [] }), 'Select at least one recipient.')
  assert.equal(refusal({ recipientUserIds: [' '] }), 'Select at least one recipient.')
  assert.equal(refusal({ scheduled: true }), 'Choose the date and time this talk goes live.')
  assert.equal(refusal({ scheduled: true, publishAt: 'soon' }), 'Choose the date and time this talk goes live.')
})

test('a scheduled talk waits for its time; its week is the week it goes live in', () => {
  const publishAt = Date.UTC(2027, 0, 5, 8, 0)
  const rows = toolboxTalkIssueRows({ ...issuing, scheduled: true, publishAt })
  assert.deepEqual([rows.issue?.status, rows.issue?.publishAt, rows.issue?.weekCommencing], ['scheduled', publishAt, Date.UTC(2027, 0, 4)])
  // The person is told straight away, as on the website today.
  assert.equal(rows.notices.length, 1)
  assert.equal(toolboxTalkIssueRows({ ...issuing, scheduled: true, publishAt: NOW - 1 }).issue?.status, 'awaiting')
  // Also when the instant arrives as text.
  assert.equal(toolboxTalkIssueRows({ ...issuing, publishAt: new Date(publishAt).toISOString() }).issue?.publishAt, publishAt)
})

test('a sender with no name saved is named by their email; a blank title or site keeps the plain wording', () => {
  const nameless = stored('mgr', 'manager', { firstName: '', surname: ' ' })
  const message = (input: Partial<Parameters<typeof toolboxTalkIssueRows>[0]>) => toolboxTalkIssueRows({ ...issuing, ...input }).notices[0].message
  assert.equal(message({ issuer: nameless, roster: [nameless, ...people.slice(1)] }), 'mgr@x.test issued Ladders on Station Road.')
  assert.equal(message({ talk: { ...talk, title: ' ' }, siteName: '' }), 'mgr Test issued a toolbox talk on a job.')
})

test('the sender is named from the roster when only their id is known; with no name or email at all, "Your manager"', () => {
  const by = (sender: object | string | null, roster: object[] = people) =>
    toolboxTalkAddRecipientsRows({ ...adding, sender, roster }).notices[0].message.replace(' issued Ladders on Station Road.', '')
  assert.equal(by('MGR'), 'mgr Test')
  // An app that holds only an id and an email is not taken to mean the person has no name.
  assert.equal(by({ id: 'mgr', email: 'mgr@x.test' }), 'mgr Test')
  assert.equal(by('gone'), 'Your manager')
  assert.equal(by({ id: '' }), 'Your manager')
  assert.equal(by(null), 'Your manager')
  assert.equal(by('mgr', [{ id: 'mgr', email: 'mgr@x.test' }, null as never, people[2]]), 'mgr@x.test')
})

// MARK: - The write

test('the first talk on a job creates the document; every instant is named', () => {
  const write = toolboxTalkIssueWrite({ ...issuing, scheduled: true, publishAt: NOW + 86_400_000, stored: null })
  assert.equal(write.action, 'create')
  assert.deepEqual(Object.keys(write.update).sort(), ['issues', 'signatures', 'talks'])
  assert.deepEqual(write.deleteKeys, [])
  assert.deepEqual(write.timestampFields.sort(), ['issues.0.issuedAt', 'issues.0.publishAt', 'issues.0.weekCommencing', 'talks.0.updatedAt'])
  assert.deepEqual(write.serverTimestampFields, ['updatedAt'])
  assert.equal(write.withWriteMetadata, true)
  const [copied] = write.update.talks as Record<string, unknown>[]
  assert.deepEqual([copied.id, copied.updatedAt, 'fileURL' in copied], ['TBT-GEN-001', NOW, false])
  // Read back through the rulebook's reader, it is the talk that was issued.
  const read = parseHealthSafetyDocument(write.update)
  assert.deepEqual(read.issues[0].recipientUserIds, ['op-1'])
  assert.equal(read.issues[0].publishAtMs, NOW + 86_400_000)
  assert.equal(read.signatures.length, 1)
})

test('issuing keeps every stored row and time exactly, and copies the talk only once', () => {
  const when = { seconds: 1_790_000_000, nanoseconds: 123_456_789 }
  const storedDoc = {
    issues: [{ id: 'old', talkId: 'TBT-GEN-001', recipientUserIds: ['op-2'], status: 'completed', issuedAt: when, note: 'kept' }],
    signatures: [{ id: 's-old', issueId: 'old', userId: 'op-2', status: 'signed', signedAt: when }],
    talks: [{ id: 'tbt-gen-001', title: 'Working at Height', updatedAt: when }],
    ramsDocuments: [{ id: 'r1' }],
  }
  const write = toolboxTalkIssueWrite({ ...issuing, stored: storedDoc })
  assert.equal(write.action, 'update')
  assert.deepEqual(Object.keys(write.update).sort(), ['issues', 'signatures'])
  assert.deepEqual((write.update.issues as unknown[])[1], storedDoc.issues[0])
  assert.deepEqual((write.update.signatures as unknown[])[1], storedDoc.signatures[0])
  assert.deepEqual(write.timestampFields.sort(), [
    'issues.0.issuedAt',
    'issues.0.weekCommencing',
    'issues.1.issuedAt',
    'signatures.1.signedAt',
  ])
})

test('the same issue sent again writes nothing but still gives its notices; a refusal writes nothing', () => {
  const first = toolboxTalkIssueWrite({ ...issuing, stored: null })
  const again = toolboxTalkIssueWrite({ ...issuing, issueId: 'ISSUE-1', stored: first.update })
  assert.deepEqual([again.action, again.update, again.timestampFields, again.withWriteMetadata], ['none', {}, [], false])
  assert.equal(again.notices.length, 1)
  // Other people chosen on the retry: only the people on the stored talk have been sent it, so only they are told.
  const others = toolboxTalkIssueWrite({ ...issuing, recipientUserIds: ['op-2', 'boss'], includeIssuer: true, stored: first.update })
  assert.deepEqual([others.action, others.notices.map((row) => row.userId)], ['none', ['op-1']])
  assert.deepEqual(others.notices, again.notices)
  // Another talk picked on the retry: the notice names the talk that was sent, not the new one.
  const otherTalk = toolboxTalkIssueWrite({ ...issuing, talk: { ...talk, id: 'TBT-GEN-099', referenceCode: 'TBT-GEN-099', title: 'Noise' }, stored: first.update })
  assert.deepEqual([otherTalk.action, otherTalk.notices], ['none', again.notices])
  const nobody = toolboxTalkIssueWrite({ ...issuing, stored: { issues: [{ id: 'issue-1' }, null] } })
  assert.deepEqual([nobody.action, nobody.notices], ['none', []])
  const refused = toolboxTalkIssueWrite({ ...issuing, talk: null, stored: null })
  assert.deepEqual([refused.action, refused.refusal, refused.message, refused.notices], ['refused', 'noTalk', 'Choose a toolbox talk.', []])
})

test('1.166.0 P610: a repeated issue says whether the talk is the stored one, and who picked now it does not hold', () => {
  const roster = [stored('jo', 'operative', { formerUserIds: ['old-invite'] }), ...people]
  const first = toolboxTalkIssueWrite({ ...issuing, roster, recipientUserIds: ['op-1', 'old-invite'], stored: null })
  assert.deepEqual([first.sameTalk, first.notOnIssueUserIds], [undefined, undefined], 'only for a talk already stored')
  const again = (extra: object) => {
    const write = toolboxTalkIssueWrite({ ...issuing, roster, ...extra, stored: first.update })
    assert.deepEqual([write.action, write.update], ['none', {}])
    return [write.sameTalk, write.notOnIssueUserIds]
  }
  assert.deepEqual(again({ recipientUserIds: ['OP-1', 'jo'] }), [true, []], 'under any of their ids')
  assert.deepEqual(again({ recipientUserIds: ['op-1', 'op-2'], includeIssuer: true }), [true, ['op-2', 'mgr']], 'the issuer too when ticked')
  assert.deepEqual(again({ talk: { ...talk, id: 'own-id', referenceCode: 'tbt-gen-001' } }), [true, []], 'by reference, in any letter case')
  assert.deepEqual(again({ talk: { ...talk, id: 'TBT-GEN-099', referenceCode: 'TBT-GEN-099' } }), [false, []])
})

test('1.166.0 P610: the notices that could not be written', () => {
  assert.equal(toolboxTalkNotNotifiedText(0), '')
  assert.equal(toolboxTalkNotNotifiedText(1), 'The talk is saved, but 1 person could not be notified. They will still see it to sign in the app.')
  assert.equal(toolboxTalkNotNotifiedText(2, { scheduled: true }), 'The talk is scheduled, but 2 people could not be notified. They will see it to sign in the app once it goes out.')
  // 1.191.0: a RAMS is called one.
  assert.equal(toolboxTalkNotNotifiedText(1, { rams: true }), 'The RAMS is saved, but 1 person could not be notified. They will still see it to sign in the app.')
  assert.equal(toolboxTalkNotNotifiedText(0, { rams: true }), '')
  assert.ok(TOOLBOX_ISSUE_COPY.alreadySent && TOOLBOX_ISSUE_COPY.alreadySentAdded && TOOLBOX_ISSUE_COPY.alreadyScheduled && TOOLBOX_ISSUE_COPY.alreadyScheduledAdded)
  assert.ok(TOOLBOX_ISSUE_COPY.nobodyNew && TOOLBOX_ISSUE_COPY.otherTalkSent && TOOLBOX_ISSUE_COPY.notConfirmed)
})

// MARK: - Send to further operatives

const issue = { id: 'issue-1', recipientUserIds: ['mgr', 'op-1'], status: 'awaiting' }
const adding = { ...job, issue, addedUserIds: ['op-2'], sender: people[0], talkTitle: ' Ladders ' }

test('only the people added are told, once; nobody already on the talk and never the sender', () => {
  const rows = toolboxTalkAddRecipientsRows(adding)
  assert.deepEqual([rows.addedUserIds, rows.recipientUserIds, rows.status], [['op-2'], ['mgr', 'op-1', 'op-2'], null])
  assert.deepEqual(rows.notices.map((row) => [row.userId, row.message]), [['op-2', 'mgr Test issued Ladders on Station Road.']])
  const nobody = toolboxTalkAddRecipientsRows({ ...adding, addedUserIds: ['OP-1', 'mgr'] })
  assert.deepEqual([nobody.refusal, nobody.addedUserIds, nobody.notices, nobody.signatures], [null, [], [], []])
  // The sender adds themself: they sign, but get no notice.
  const self = toolboxTalkAddRecipientsRows({ ...adding, issue: { ...issue, recipientUserIds: ['op-1'] }, addedUserIds: ['mgr'] })
  assert.deepEqual([self.addedUserIds, self.notices], [['mgr'], []])
})

test('someone the talk went to under another id is not added again', () => {
  const roster = [stored('jo', 'operative', { formerUserIds: ['old-invite'] }), ...people]
  assert.deepEqual(
    toolboxTalkAddRecipientsRows({ ...adding, roster, issue: { ...issue, recipientUserIds: ['old-invite'] }, addedUserIds: ['jo', 'op-2'] }).addedUserIds,
    ['op-2']
  )
})

test('a finished talk opens again; a scheduled one stays scheduled', () => {
  const status = (value: string) => toolboxTalkAddRecipientsRows({ ...adding, issue: { ...issue, status: value } }).status
  assert.deepEqual([status('completed'), status('complete'), status('scheduled'), status('awaiting')], ['awaiting', 'awaiting', null, null])
})

test('a signature somebody already has is kept, and no second one is made', () => {
  const storedDoc = {
    issues: [{ id: 'other' }, { id: 'ISSUE-1', recipientUserIds: ['mgr'], status: 'completed', talkId: 't' }],
    signatures: [{ id: 's1', issueId: 'issue-1', userId: 'mgr', status: 'signed' }],
    signatureRecords: { 'issue-1__op-2': { id: 's2', issueId: 'issue-1', userId: 'op-2', status: 'signed' } },
  }
  const { issue: _issue, ...input } = adding
  const write = toolboxTalkAddRecipientsWrite({ ...input, issueId: 'issue-1', addedUserIds: ['op-1', 'op-2'], stored: storedDoc })
  assert.equal(write.action, 'update')
  assert.deepEqual(write.update.issues, [
    storedDoc.issues[0],
    { id: 'ISSUE-1', recipientUserIds: ['mgr', 'op-1', 'op-2'], status: 'awaiting', talkId: 't' },
  ].map((row) => ('status' in row ? row : { ...row, status: 'awaiting' })))
  assert.deepEqual(
    (write.update.signatures as { userId: string; status: string }[]).map((row) => [row.userId, row.status]),
    [['op-1', 'pending'], ['mgr', 'signed']]
  )
  assert.equal('signatureRecords' in write.update, false)
})

test('adding to a talk that was deleted elsewhere, or nobody, is refused with the words to show', () => {
  const { issue: _issue, ...input } = adding
  const write = (extra: object) => toolboxTalkAddRecipientsWrite({ ...input, issueId: 'gone', stored: { issues: [] }, ...extra })
  assert.deepEqual([write({}).action, write({}).message], ['refused', 'This was deleted on another device.'])
  assert.equal(write({ stored: null }).refusal, 'missingIssue')
  assert.equal(
    write({ issueId: 'issue-1', stored: { issues: [issue] }, addedUserIds: [] }).message,
    'Select at least one recipient.'
  )
  assert.equal(write({ issueId: 'issue-1', stored: { issues: [issue] }, addedUserIds: ['op-1'] }).action, 'none')
})

test('1.166.0 P610: adding people again after a lost answer tells them under the ids of the first try, and nobody twice', () => {
  const { issue: _issue, ...input } = adding
  const document = { issues: [issue], signatures: [] }
  const add = (extra: object) => toolboxTalkAddRecipientsWrite({ ...input, issueId: 'issue-1', stored: document, ...extra })
  const ids = (write: { notices: { id: string }[] }) => write.notices.map((row) => row.id)
  const first = add({})
  assert.deepEqual([first.action, first.addedUserIds, ids(first).length], ['update', ['op-2'], 1])
  // What every version so far has given: the issue, the person and the time of the press.
  assert.deepEqual(ids(first), [notificationDocumentId(`toolboxIssued|ISSUE-1|op-2|${NOW}`)])
  const since = { ...document, ...first.update }
  const later = { nowMs: NOW + 60_000 }
  // Stored after all, and its answer was lost.
  const landed = add({ ...later, stored: since, earlierTry: { nowMs: NOW, addedUserIds: first.addedUserIds } })
  assert.deepEqual([landed.action, landed.update, ids(landed)], ['none', {}, ids(first)])
  // Never stored: added now, still under the first try's ids.
  assert.deepEqual(ids(add({ ...later, earlierTry: { nowMs: NOW, addedUserIds: first.addedUserIds } })), ids(first))
  // Stored, and somebody else picked as well before the second press: both are told.
  const more = add({ ...later, stored: since, addedUserIds: ['op-2', 'boss'], earlierTry: { nowMs: NOW, addedUserIds: first.addedUserIds } })
  assert.deepEqual([more.addedUserIds, more.notices.map((row) => row.userId).sort()], [['boss'], ['boss', 'op-2']])
  assert.ok(ids(more).includes(ids(first)[0]))
  // A press on somebody who already had the talk tells nobody, with or without an earlier try.
  assert.deepEqual(ids(add({ addedUserIds: ['op-1'] })), [])
  assert.deepEqual(ids(add({ addedUserIds: ['op-1'], earlierTry: { nowMs: NOW, addedUserIds: [] } })), [])
  // Taken off the talk since: not told of a talk they are no longer on.
  assert.deepEqual(ids(add({ ...later, addedUserIds: ['op-1'], earlierTry: { nowMs: NOW, addedUserIds: ['op-2'] } })), [])
  // Taken off and added again is a new press, told again.
  assert.notDeepEqual(ids(add(later)), ids(first))
})
