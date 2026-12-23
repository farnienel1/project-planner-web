/**
 * Owner report 7 Dec: the person a toolbox talk was issued to heard nothing until "Remind pending". The first issue
 * notifies each chosen person once; people added later ("Send to further operatives", rulebook 1.111.0) are notified
 * once; nobody already on the issue, and never the issuer, gets a second `toolbox_talk_issued`.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { UserRole, type User } from '../../types/index.ts'
import { toolboxTalkRecipients } from '../canonical/index.ts'
import { rulebookPerson, rulebookRoster } from '../staff/rulebookPeople.ts'
import { toolboxTalkAddedNotices, toolboxTalkIssuedNotices } from './toolboxTalkNotices.ts'

function user(partial: Partial<User> & Pick<User, 'id' | 'firstName' | 'surname'>): User {
  const manager = partial.role === UserRole.MANAGER
  return {
    email: `${partial.id}@example.com`,
    organizationId: 'org',
    role: UserRole.OPERATIVE,
    isActive: true,
    passwordSet: true,
    isSuperAdmin: false,
    policyAccepted: true,
    permissions: {
      adminAccess: false,
      manager,
      operatives: !manager,
      skills: false,
      qualifications: false,
      materials: false,
      projects: false,
      smallWorks: false,
      operativeMode: !manager,
      annualLeaveSelfBook: false,
      weeklyReports: false,
      dailyOverview: false,
      subContractors: false,
      siteAudit: false,
      wholesalersOrderHistory: false,
    },
    createdAt: new Date(),
    updatedAt: new Date(),
    ...partial,
  } as User
}

const issuer = user({ id: 'mgr', firstName: 'Mia', surname: 'Manager', role: UserRole.MANAGER })
const op1 = user({ id: 'op-1', firstName: 'Olly', surname: 'One' })
const op2 = user({ id: 'op-2', firstName: 'Tara', surname: 'Two' })
const users = [issuer, op1, op2]
const audience = { users, actor: issuer, talkTitle: ' Ladders ', siteName: 'Station Road' }

test('the first issue writes exactly one toolbox_talk_issued for the person it was issued to, none for the issuer', () => {
  // "Sign as issuer" puts the issuer on the list too.
  const notices = toolboxTalkIssuedNotices(['mgr', 'op-1'], audience)
  assert.deepEqual(notices, [
    { type: 'toolbox_talk_issued', title: 'Toolbox talk issued', message: 'Mia Manager issued Ladders on Station Road.', userId: 'op-1' },
  ])
  // Same person picked twice, or under another letter case: still one.
  assert.equal(toolboxTalkIssuedNotices(['op-1', 'OP-1'], audience).length, 1)
})

test('Send to further operatives notifies only the newly added people, once each', () => {
  assert.deepEqual(
    toolboxTalkAddedNotices(['mgr', 'op-1'], ['op-2'], audience).map((row) => [row.type, row.userId, row.message]),
    [['toolbox_talk_issued', 'op-2', 'Mia Manager issued Ladders on Station Road.']]
  )
  // Someone already on the issue is not notified again; the person adding them never is.
  assert.deepEqual(toolboxTalkAddedNotices(['mgr', 'op-1'], ['OP-1', 'mgr'], audience), [])
})

test('Remind pending still goes only to the unsigned people (no double send with the issue notice)', () => {
  // The store's reminder: `toolboxTalkRecipients(pending ids, actor, roster)` → one `hs_toolbox_reminder` each.
  const pending = ['op-2']
  assert.deepEqual(toolboxTalkRecipients(pending, rulebookPerson(issuer, users), rulebookRoster(users)), ['op-2'])
  // Adding a person never touches the people already issued, so a later reminder is the only second notice they get.
  assert.deepEqual(toolboxTalkAddedNotices(['op-1', 'op-2'], [], audience), [])
})

test('a blank title or site falls back to the existing wording', () => {
  const [row] = toolboxTalkIssuedNotices(['op-1'], { users, actor: issuer, talkTitle: ' ', siteName: '' })
  assert.equal(row.message, 'Mia Manager issued a toolbox talk on a job.')
})

test('1.152.0: a sender with no name saved is named by their email, never "Your manager" (rulebook §13 `noticePersonName`)', () => {
  const nameless = user({ id: 'mgr', firstName: '', surname: ' ', role: UserRole.MANAGER })
  assert.equal(toolboxTalkIssuedNotices(['op-1'], { ...audience, actor: nameless })[0].message, 'mgr@example.com issued Ladders on Station Road.')
  assert.equal(toolboxTalkAddedNotices(['op-1'], ['op-2'], { ...audience, actor: nameless })[0].message, 'mgr@example.com issued Ladders on Station Road.')
  // The sender's record has not loaded: as before.
  assert.equal(toolboxTalkIssuedNotices(['op-1'], { ...audience, actor: null }, 'mgr')[0].message, 'Your manager issued Ladders on Station Road.')
})
