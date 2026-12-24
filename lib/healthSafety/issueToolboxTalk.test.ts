import { test } from 'node:test'
import assert from 'node:assert/strict'
import { UserRole, type HSProjectSafetyData, type User } from '../../types/index.ts'
import { toolboxTalkAddRecipientsRows, toolboxTalkIssueRows } from '../canonical/index.ts'
import { bundledToolboxTalks } from './toolboxLibrary.ts'
import { dataWithIssuedTalk, toolboxTalkRoster, toolboxTalkSender } from './issueToolboxTalk.ts'

const NOW = Date.UTC(2026, 11, 24, 9, 30)

function webUser(id: string, firstName: string, surname: string): User {
  return {
    id,
    organizationId: 'org',
    email: `${id}@x.test`,
    firstName,
    surname,
    passwordSet: true,
    isActive: true,
    role: UserRole.OPERATIVE,
    permissions: { operativeMode: true },
  } as unknown as User
}

const users = [webUser('pat', 'Pat', 'Lee'), webUser('op-1', 'Sam', 'Smith'), webUser('op-2', 'Ann', 'Jones')]
const talk = bundledToolboxTalks()[0]
const job = { jobId: 'job-1', jobCollection: 'projects' as const, siteName: 'Station Road', roster: toolboxTalkRoster(users), nowMs: NOW }

const issue = (
  recipientUserIds: string[],
  issueId = 'issue-1',
  audience = { users, actor: users[0] as User | null },
  storedTalks: HSProjectSafetyData['talks'] = []
) =>
  toolboxTalkIssueRows({
    ...job,
    issueId,
    talk,
    storedTalks,
    recipientUserIds,
    issuer: toolboxTalkSender(audience, 'pat'),
    timeZone: 'Europe/London',
  })

const empty: HSProjectSafetyData = { talks: [], issues: [], signatures: [], ramsDocuments: [], otherDocuments: [] }

const saved = (current: HSProjectSafetyData, rows: ReturnType<typeof issue>) =>
  dataWithIssuedTalk(current, { ...rows, issue: rows.issue! }, talk)

test('the notice names the website’s sender by name, never by email', () => {
  assert.equal(issue(['op-1']).notices[0].message, 'Pat Lee issued Working at Height on Station Road.')
  // Before their own record has loaded, the signed-in id is named from the roster.
  assert.equal(issue(['op-1'], 'issue-1', { users, actor: null }).notices[0].message, 'Pat Lee issued Working at Height on Station Road.')
  const added = toolboxTalkAddRecipientsRows({
    ...job,
    issue: { id: 'issue-1', recipientUserIds: ['op-1'], status: 'awaiting' },
    addedUserIds: ['op-2'],
    sender: toolboxTalkSender({ users, actor: users[0] }, null),
    talkTitle: 'Ladders',
  })
  assert.equal(added.notices[0].message, 'Pat Lee issued Ladders on Station Road.')
})

test('an issued talk goes first, with its talk, and leaves everything else as it was', () => {
  const before = saved(empty, issue(['op-1'], 'other'))
  const after = saved(before, issue(['op-2'], 'issue-1', undefined, before.talks))
  assert.deepEqual(after.issues.map((row) => row.id), ['issue-1', 'other'])
  assert.deepEqual(after.signatures.map((row) => [row.issueId, row.userId]), [['issue-1', 'op-2'], ['other', 'op-1']])
  assert.deepEqual([after.issues[0].issuedAt, after.issues[0].publishAt], [new Date(NOW), undefined])
  assert.equal(after.talks.filter((row) => row.id === talk.id).length, 1)
})

test('a retry after a save that partly worked is one issue, and keeps a signature made since', () => {
  const half = saved(empty, issue(['op-1', 'op-2']))
  half.issues[0].id = 'ISSUE-1'
  half.signatures[0] = { ...half.signatures[0], status: 'signed', signatureImageBase64: 'kept' }
  const again = saved(half, issue(['op-1', 'pat'], 'issue-1', undefined, half.talks))
  assert.equal(again.talks.length, 1)
  assert.deepEqual(again.issues.map((row) => [row.id, row.recipientUserIds]), [['issue-1', ['op-1', 'pat']]])
  assert.deepEqual(
    again.signatures.map((row) => [row.userId, row.status, row.signatureImageBase64]),
    [['pat', 'pending', undefined], ['op-1', 'signed', 'kept']]
  )
})
