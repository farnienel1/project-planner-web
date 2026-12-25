/** The requests of the insurance share links, a changed person, a shared email, the notice to other line managers. */
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  EMAIL_CLAIMS,
  IDENTITY_EDITS,
  IDENTITY_OTHER_ANSWERS,
  PEER_NOTICES,
  SHARED_EMAIL_DELETE,
  SHARE_ANSWERS,
  SHARE_LINK,
  SHARE_REQUESTS,
  accountsLinksNoticesCases,
} from './accountsLinksNotices.samples'
import {
  COMPLIANCE_SHARE_CREATOR_STOPPED_TEXT,
  LINE_MANAGER_PEER_NOTICE_TYPE,
  MEMBER_NAME_REFUSED_MESSAGE,
  complianceShareLinkStatusText,
  emailClaimGoesWithPerson,
  leaveDecisionPeerNotices,
  notificationDestination,
  orgComplianceShareOutcome,
  orgComplianceShareRequest,
  personIdentityWrites,
  timesheetSignedNotices,
  userDeleteWrites,
  type PersonIdentityRule,
  type PersonIdentityWrite,
} from './index'

test('the contract samples have a name of their own each', () => {
  const names = accountsLinksNoticesCases().map((sample) => `${sample.function}: ${sample.name}`)
  assert.equal(new Set(names).size, names.length)
})

// MARK: - P110

test('P110: the three requests of the share links', () => {
  assert.deepEqual(orgComplianceShareRequest(SHARE_REQUESTS['make a link']), {
    method: 'POST', path: '/api/compliance/share-links', body: { organizationId: 'org-1', documents: ['insurance:doc-1', 'accreditations:doc-2'] },
  })
  assert.deepEqual(orgComplianceShareRequest(SHARE_REQUESTS['the list']), { method: 'GET', path: '/api/compliance/share-links?organizationId=org%201%262', body: null })
  assert.deepEqual(orgComplianceShareRequest(SHARE_REQUESTS['turn a link off']), {
    method: 'POST', path: '/api/compliance/share-links/revoke', body: { organizationId: 'org-1', id: 'link-1' },
  })
})

test('P110: what each answer means, with the words to show', () => {
  const kinds = Object.entries(SHARE_ANSWERS).map(([name, args]) => {
    const { kind, message } = orgComplianceShareOutcome(...args)
    return [name, kind, message]
  })
  assert.deepEqual(kinds, [
    ['a link was made', 'ok', null],
    ['the links', 'ok', null],
    ['a list with nothing in it', 'ok', null],
    ['a link was turned off', 'ok', null],
    ['not signed in', 'signIn', 'Sign in required'],
    ['an answer without the address of the new link', 'tryAgain', 'That did not work. Try again.'],
    ['not an admin', 'notAllowed', 'Only an admin can share these documents.'],
    ['no document chosen', 'refused', 'Choose at least one document to share.'],
    ['a link that is not there', 'refused', 'Unknown link.'],
    ['too many links today', 'tooMany', 'Too many links today. Try again tomorrow.'],
    ['the server could not', 'tryAgain', 'The link could not be made. Try again.'],
    ['an answer with no words', 'tryAgain', 'That did not work. Try again.'],
    ['no answer', 'tryAgain', 'That did not work. Try again.'],
  ])
  assert.equal(orgComplianceShareOutcome(...SHARE_ANSWERS['a link was made']).link?.url, 'https://projectplanner.us/shared/compliance/token-1')
  assert.deepEqual(orgComplianceShareOutcome(...SHARE_ANSWERS['the links']).links, [SHARE_LINK])
  assert.deepEqual(orgComplianceShareOutcome(...SHARE_ANSWERS['a list with nothing in it']).links, [])
})

test('P110: a link whose creator stopped being an admin reads Stopped', () => {
  assert.equal(COMPLIANCE_SHARE_CREATOR_STOPPED_TEXT, 'Stopped — creator is no longer an admin')
  assert.equal(complianceShareLinkStatusText({ state: 'active', creatorStopped: true }), COMPLIANCE_SHARE_CREATOR_STOPPED_TEXT)
  for (const link of [{ state: 'active', creatorStopped: false }, { state: 'active' }, { state: 'revoked', creatorStopped: true }]) {
    assert.equal(complianceShareLinkStatusText(link), null)
  }
})

// MARK: - P776

const brief = (writes: PersonIdentityWrite[]) =>
  writes.map((write) => `${write.op} ${write.path.replace('organizations/org-1/', '')}${write.op === 'delete' ? '' : ` ${Object.keys(write.fields).join(' ')}`}`)
const NAMES = 'firstName surname lastName name displayName updatedAt'
const NAME_COPIES = [`update users/old-sam ${NAMES}`, `update users/invite-sam ${NAMES}`, `update operatives/row-1 ${NAMES}`, `update managers/row-2 ${NAMES}`]
const edit = (name: string, rule?: PersonIdentityRule) => personIdentityWrites(IDENTITY_EDITS[name], rule)

test('P776: a new name goes to the person, the company\'s own name for them and every row on their address', () => {
  const plan = edit('a new name')
  assert.deepEqual(plan.account, { set: { firstName: 'Samuel', surname: 'Lee', lastName: 'Lee', name: 'Samuel Lee', displayName: 'Samuel Lee' }, remove: [] })
  assert.deepEqual(brief(plan.writes), [
    'set userEmails/sam@site.example userId',
    ...NAME_COPIES,
    'set memberNames/u-sam firstName surname updatedBy updatedFrom',
  ])
  assert.ok(!brief(edit('a new name, by a manager of operatives').writes).some((line) => line.includes('invite-sam')), 'only an admin changes an invitation')
  const elsewhere = edit('a new name in a company that is not their own')
  assert.deepEqual([elsewhere.account, elsewhere.writes.at(-1)?.path], [{ set: {}, remove: [] }, 'organizations/org-1/memberNames/u-sam'])
})

test('P776: a new email goes to the person and the company\'s claim; what is left on the old address is not touched, it can be a colleague\'s', () => {
  const plan = edit('a new email')
  assert.deepEqual(plan.account, { set: { email: 'sam.lee@site.example' }, remove: [] })
  assert.deepEqual(brief(plan.writes), ['set userEmails/sam.lee@site.example userId'])
  assert.deepEqual(brief(edit('no email').writes), [])
})

test('P776: people with no email are never taken for each other', () => {
  assert.deepEqual(brief(edit('a new name for a person with no login').writes), ['set memberNames/u-sam firstName surname updatedBy updatedFrom'])
})

test('P776: a new mobile goes to the person only, and is refused outside their own company', () => {
  assert.deepEqual(edit('a new mobile').account, { set: { mobileNumber: '07700 900002' }, remove: [] })
  assert.deepEqual(edit('the mobile taken away').account, { set: {}, remove: ['mobileNumber'] })
  const refused = edit('a new mobile in a company that is not their own')
  assert.deepEqual([refused.refusal, refused.writes], ["Change this in Sam's own company.", []])
})

test('P776: what refuses a name today, and that no email is refused', () => {
  const refused = Object.keys(IDENTITY_EDITS).map((name) => [name, edit(name).refusal]).filter(([, words]) => words)
  assert.deepEqual(Object.fromEntries(refused), {
    'a new mobile in a company that is not their own': "Change this in Sam's own company.",
    'no first name': 'Enter a first name.',
    'a new name with no company open': 'Open the company first, then change the name there.',
    'a new name by somebody who may not': MEMBER_NAME_REFUSED_MESSAGE,
  })
})

test("P776, the other answers: the old claim, the Managers row, the other accounts and the emails that are refused", () => {
  const plan = edit('a new email', IDENTITY_OTHER_ANSWERS)
  assert.deepEqual(brief(plan.writes), [
    'set userEmails/sam.lee@site.example userId',
    'delete userEmails/sam@site.example',
  ])
  assert.deepEqual(
    brief(edit('a new name', IDENTITY_OTHER_ANSWERS).writes).slice(1, -1),
    NAME_COPIES.map((line) => (line.includes('operatives/') ? line : line.replace('updatedAt', 'email mobileNumber updatedAt')))
  )
  const shared = personIdentityWrites({ ...IDENTITY_EDITS['a new email'], oldEmailClaimUserId: 'u-kim' }, IDENTITY_OTHER_ANSWERS)
  assert.ok(!brief(shared.writes).some((line) => line.startsWith('delete')), "somebody else's claim stays")
  const words = ['no email', 'an email that is not an address', "somebody else's email", 'an email for a person with no login'].map((name) => edit(name, IDENTITY_OTHER_ANSWERS).refusal)
  assert.deepEqual(words, [
    'Email cannot be empty.',
    'Enter a valid email address.',
    'A user with email kim@site.example already exists in this organisation.',
    'A ghost has no email. Use “Give app access” to invite them.',
  ])
  assert.equal(edit('nothing changed', IDENTITY_OTHER_ANSWERS).refusal, null)
})

// MARK: - P812

test('P812: the claim on a shared address goes only with the person it names, or when it names nobody', () => {
  const goes = Object.entries(EMAIL_CLAIMS).filter(([, input]) => emailClaimGoesWithPerson(input)).map(([name]) => name)
  assert.deepEqual(goes, ['their own', 'under an old id of theirs', 'of an account the company does not have', 'of nobody'])
})

test('P812: the delete plan keeps the claim of the other person, and does as before when nobody asked whose it is', () => {
  const claims = (emailClaimUserId?: string | null) =>
    userDeleteWrites({ ...SHARED_EMAIL_DELETE, emailClaimUserId }).flatMap((step) => step.writes).filter((write) => write.path.includes('/userEmails/')).map((write) => write.path)
  const claim = 'organizations/org-1/userEmails/office@site.example'
  assert.deepEqual(claims('u-kim'), [])
  for (const gone of ['u-sam', null, undefined]) assert.deepEqual(claims(gone), [claim])
  const others = (emailClaimUserId?: string) => userDeleteWrites({ ...SHARED_EMAIL_DELETE, emailClaimUserId }).flatMap((step) => step.writes).filter((write) => write.path !== claim)
  assert.deepEqual(others('u-kim'), others(), 'nothing else of the delete changes')
})

// MARK: - P830

test('P830: a notice to the other line managers opens the leave when it names a holiday, else the signed timesheet', () => {
  const opens = Object.entries(PEER_NOTICES).map(([name, row]) => [name, notificationDestination({ type: 'line_manager_peer_update', role: 'manager', ...row })])
  const sheet = (userId?: string, dayKey?: string) => ({ kind: 'timesheetTeamSigned', userId, dayKey })
  assert.deepEqual(Object.fromEntries(opens), {
    'about leave': { kind: 'annualLeave' },
    'about leave, with a person and a day': { kind: 'annualLeave' },
    'about a timesheet': sheet('u-sam', '2026-12-16'),
    'about a timesheet, no day': sheet('u-sam'),
    'about a timesheet, no person': sheet(undefined, '2026-12-16'),
    "about a timesheet, the iPhone's row": sheet(),
  })
})

test('P830: the rows the rulebook writes itself open where they should', () => {
  const [sam, ann, ben] = [
    { id: 'u-sam', firstName: 'Sam', surname: 'Lee', role: 'operative', permissions: { operativeMode: true }, assignedManagerUserIds: ['u-ann', 'u-ben'] },
    { id: 'u-ann', role: 'manager', permissions: { manager: true } },
    { id: 'u-ben', role: 'manager', permissions: { manager: true } },
  ].map((person) => ({ isActive: true, passwordSet: true, email: `${person.id}@site.example`, ...person }))
  const roster = [sam, ann, ben]
  const [leave] = leaveDecisionPeerNotices({
    kind: 'approved', holidayId: 'leave-1', subject: sam, subjectName: 'Sam Lee', decider: ann, decidedByName: 'Ann Roe', startDayKey: '2026-12-21', roster,
  })
  const sheet = timesheetSignedNotices({
    subject: sam, signer: ann, signedByName: 'Ann Roe', periodStartDayKey: '2026-12-16', periodEndDayKey: '2026-12-31', timeZone: 'Europe/London', roster,
  }).find((row) => row.type === LINE_MANAGER_PEER_NOTICE_TYPE)
  assert.deepEqual([leave.userId, sheet?.userId], ['u-ben', 'u-ben'])
  assert.equal(notificationDestination({ ...leave, role: 'manager' }).kind, 'annualLeave')
  assert.equal(notificationDestination({ ...sheet!, role: 'manager' }).kind, 'timesheetTeamSigned')
})
