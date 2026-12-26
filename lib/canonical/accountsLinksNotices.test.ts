/** The requests of the insurance share links, a changed person, a shared email, the notice to other line managers. */
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  EMAIL_CLAIMS,
  IDENTITY_EDITS,
  IDENTITY_OTHER_ANSWERS,
  OFFICE_ACCOUNTS,
  OFFICE_DELETE,
  OFFICE_DELETES,
  OFFICE_JOBS,
  OFFICE_ROWS,
  OFFICE_TRIED_AGAIN,
  ONE_EMAIL,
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
  jobManagerRemovalWrites,
  leaveDecisionPeerNotices,
  notificationDestination,
  orgComplianceShareOutcome,
  orgComplianceShareRequest,
  otherAccountsOnEmail,
  personIdentityWrites,
  personRosterRowBelongs,
  timesheetSignedNotices,
  userDeleteWrites,
  usersOnOneEmail,
  usersOnOneEmailPersonText,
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

test('P776, 1.186.0: what refuses a name or a new email', () => {
  const refused = Object.keys(IDENTITY_EDITS).map((name) => [name, edit(name).refusal]).filter(([, words]) => words)
  const taken = 'A user with email kim@site.example already exists in this organisation.'
  assert.deepEqual(Object.fromEntries(refused), {
    'no email': 'Email cannot be empty.',
    'an email that is not an address': 'Enter a valid email address.',
    "somebody else's email": taken,
    'an email for a person with no login': 'A ghost has no email. Use “Give app access” to invite them.',
    "somebody else's email, as the company's accounts give it": taken,
    'the email of an invitation nobody has accepted': taken,
    'the email of an account with the same name that has signed in': taken,
    'the email of an account with the same name, whether it signed in not given': taken,
    'a new email that could not be checked': 'Nothing was saved: the new email could not be checked. Check your connection and try again.',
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

test('1.186.0: a refused email writes nothing at all, whatever else was changed with it', () => {
  const plan = personIdentityWrites({ ...IDENTITY_EDITS["somebody else's email, as the company's accounts give it"], next: { firstName: 'Samuel', surname: 'Lee', email: 'kim@site.example', mobileNumber: '1' } })
  assert.deepEqual([Boolean(plan.refusal), plan.account, plan.writes], [true, { set: {}, remove: [] }, []])
})

test('1.186.0: an account linked by an old id, an invitation in their own name, or one that was taken back refuses nothing', () => {
  for (const name of ['the email of an invitation in their own name', 'the email of an account that names this one as its old one', 'the email of an invitation that was taken back']) {
    const plan = edit(name)
    assert.equal(plan.refusal, null, name)
    assert.ok(brief(plan.writes).includes('set userEmails/kim@site.example userId'), name)
  }
  assert.ok(!brief(edit('the email of an invitation that was taken back').writes).some((line) => line.includes('u-kim')), 'and it is not renamed')
})

test('1.186.0: who already shares an email stays editable, and takes neither the claim nor the name of the other', () => {
  const named = brief(edit("a new name on an email that is also a colleague's, who the claim names").writes)
  assert.deepEqual(named, [
    NAME_COPIES[0],
    NAME_COPIES[1],
    `update operatives/row-6 ${NAMES}`,
    `update operatives/row-8 ${NAMES}`,
    'set memberNames/u-sam firstName surname updatedBy updatedFrom',
  ])
  const own = brief(edit("a new name on an email that is also a colleague's, the claim their own").writes)
  assert.deepEqual(own, [
    'set userEmails/sam@site.example userId',
    ...NAME_COPIES,
    `update operatives/row-6 ${NAMES}`,
    `update operatives/row-8 ${NAMES}`,
    'set memberNames/u-sam firstName surname updatedBy updatedFrom',
  ])
  const tookOver = brief(edit('a new name, the claim an old id a colleague on the email took over').writes)
  assert.ok(!tookOver.some((line) => line.includes('userEmails')), "an old id the colleague took over: the claim is the colleague's")
  const unread = brief(edit('a new name, the email not checked').writes)
  assert.ok(unread.length > 1 && !unread.some((line) => line.includes('userEmails')), 'a claim that could not be read is left alone')
  assert.deepEqual(unread.filter((line) => /operatives|managers/.test(line)), [`update operatives/row-6 ${NAMES}`, `update operatives/row-8 ${NAMES}`], '1.188.0: no row of somebody else, and none that names nobody')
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

test('1.186.0, P812: which rows go with Sam, by an id on the row, then its name, and else by the claim', () => {
  const goes = (emailClaimUserId: string | null | undefined, accounts?: typeof OFFICE_ACCOUNTS) =>
    Object.entries(OFFICE_ROWS)
      .filter(([, row]) => personRosterRowBelongs({ id: row.id, data: row }, { ids: ['u-sam', 'old-sam'], email: 'office@site.example', accounts, emailClaimUserId }))
      .map(([name]) => name)
  const sams = ["with Sam's id", 'linked to Sam', 'named Sam Lee']
  const undecided = ['with only the address', 'with a name nobody here has']
  const names = Object.keys(OFFICE_ROWS)
  const inOrder = (...list: string[]) => names.filter((name) => list.includes(name))
  assert.deepEqual(goes('u-kim', OFFICE_ACCOUNTS), sams)
  assert.deepEqual(goes(null, OFFICE_ACCOUNTS), sams, 'nobody has the claim: the row stays')
  assert.deepEqual(goes('u-sam', OFFICE_ACCOUNTS), inOrder(...sams, ...undecided))
  assert.deepEqual(goes('OLD-SAM', OFFICE_ACCOUNTS), inOrder(...sams, ...undecided))
  const sameName = [OFFICE_ACCOUNTS[0], { ...OFFICE_ACCOUNTS[1], firstName: ' SAM ' }]
  assert.deepEqual(goes('u-kim', sameName), ["with Sam's id", 'linked to Sam'], 'both have the name on the row: the claim')
  assert.deepEqual(goes('u-sam', sameName), names.filter((name) => !['linked to Kim', 'with an old id of Kim'].includes(name)))
  assert.deepEqual(goes('u-kim', [OFFICE_ACCOUNTS[1]]), ["with Sam's id", 'linked to Sam'], "Sam's own name not given: the claim, and never a row with Kim's name")
  assert.deepEqual(goes('u-kim', [OFFICE_ACCOUNTS[0], OFFICE_ACCOUNTS[2]]), Object.keys(OFFICE_ROWS), 'nobody else has the address')
  assert.deepEqual(goes(undefined), Object.keys(OFFICE_ROWS), 'an app that does not pass the accounts: as before')
  const onKims = { id: 'row-sam', data: { email: 'kim@site.example', linkedUserId: 'u-sam' } }
  assert.equal(personRosterRowBelongs(onKims, { ids: ['u-sam'], email: 'office@site.example', accounts: OFFICE_ACCOUNTS }), false)
  const sharedId = [{ ...OFFICE_ACCOUNTS[1], formerUserIds: ['old-sam'] }]
  assert.equal(personRosterRowBelongs({ id: 'r', data: { userId: 'old-sam' } }, { ids: ['u-sam', 'old-sam'], email: 'office@site.example', accounts: sharedId }), false, 'an id Kim took over')
})

test('1.186.0, P812: on an own-account delete only what is the other\'s stays, also when it is tried again', () => {
  const stays = (accounts: typeof OFFICE_ACCOUNTS, emailClaimUserId: string | null) =>
    Object.entries(OFFICE_ROWS)
      .filter(([, row]) => !personRosterRowBelongs({ id: row.id, data: row }, { ids: ['u-sam', 'old-sam'], email: 'office@site.example', accounts, emailClaimUserId, ownAccountDelete: true }))
      .map(([name]) => name)
  const kims = ['linked to Kim', 'with an old id of Kim', 'named Kim Lee']
  for (const accounts of [OFFICE_ACCOUNTS, OFFICE_TRIED_AGAIN]) {
    assert.deepEqual(stays(accounts, 'u-kim'), ['linked to Kim', 'with an old id of Kim', 'with only the address', 'named Kim Lee'])
    for (const claim of ['u-sam', 'u-gone', null]) assert.deepEqual(stays(accounts, claim), kims, String(claim))
  }
})

const removed = (input: Parameters<typeof userDeleteWrites>[0]) =>
  userDeleteWrites(input)
    .flatMap((step) => step.writes)
    .filter((write) => write.op === 'delete')
    .map((write) => write.path.replace('organizations/org-1/', ''))
    .filter((path) => !/^(users|memberNames|memberLineManagers)\//.test(path))
const SAMS = ['bookings/b-u-sam', 'bookings/b-row-sam', 'bookings/b-row-sam-2', 'managerSiteBookings/m-u-sam', 'operatives/u-sam', 'operatives/row-sam', 'operatives/row-sam-2']
const BARE = ['userEmails/office@site.example', 'bookings/b-row-bare', 'operatives/row-bare', 'operatives/row-jo']
const KIMS = ['operatives/row-kim', 'operatives/old-kim', 'operatives/row-kim-2', 'bookings/b-row-kim', 'bookings/b-row-kim-2']

test('1.186.0, P812: deleting Sam leaves everything of Kim, who has the same address', () => {
  const plans = Object.fromEntries(Object.entries(OFFICE_DELETES).map(([name, input]) => [name, removed(input).sort()]))
  const invitation = 'invitations/invite-1'
  assert.deepEqual(plans, {
    'the claim names the other': [...SAMS, invitation].sort(),
    'the claim names the deleted person': [...SAMS, ...BARE, invitation].sort(),
    'nobody has the claim': [...SAMS, BARE[0], invitation].sort(),
    'the other has not accepted their invitation': [...SAMS].sort(),
    'neither has accepted, and the claim names the deleted person': [...SAMS, ...BARE, invitation].sort(),
    'a roster that holds both': [...SAMS, invitation].sort(),
    'nobody else has the address': [...SAMS, ...BARE, ...KIMS, invitation].sort(),
    'an old invitation of the deleted person': [...SAMS, ...BARE, ...KIMS, invitation].sort(),
    'an old invitation of the deleted person, and the other': [...SAMS, invitation].sort(),
    'an invitation in the same name that the claim names': SAMS.filter((path) => !path.includes('row-sam-2')).sort(),
    'both have the same name, and the claim names the other': [...SAMS.filter((path) => !path.includes('row-sam-2')), invitation].sort(),
    'the company has its own names for both': [...SAMS, invitation].sort(),
    'the claim names an old id the other took over': [...SAMS.filter((path) => !path.endsWith('row-sam')), invitation].sort(),
  })
})

test('1.186.0: an app that does not pass the accounts deletes what it did before', () => {
  const { accounts: _accounts, ...before } = OFFICE_DELETE
  void _accounts
  const everything = [...SAMS, ...BARE, ...KIMS, 'invitations/invite-1']
  assert.deepEqual(removed(before).sort(), everything.sort())
  const withRoster = removed({ ...before, roster: OFFICE_ACCOUNTS })
  assert.ok(withRoster.includes('bookings/b-u-kim') && withRoster.includes('managerSiteBookings/m-u-kim'), 'with a roster, the bookings of everybody on the address')
})

test('1.186.0, P812: Kim keeps the jobs Sam managed with her', () => {
  for (const emailClaimUserId of ['u-kim', 'u-sam']) {
    const kept = jobManagerRemovalWrites({ ...OFFICE_JOBS, accounts: OFFICE_ACCOUNTS, emailClaimUserId }).map(({ set, remove }) => ({ set, remove }))
    assert.deepEqual(kept, [
      { set: { managerIds: ['row-kim'], managerUserIds: ['u-kim'] }, remove: [] },
      { set: { managerIds: ['row-kim-2'] }, remove: [] },
    ], emailClaimUserId)
  }
  const before = jobManagerRemovalWrites(OFFICE_JOBS).map(({ set, remove }) => ({ set, remove }))
  assert.deepEqual(before, [{ set: {}, remove: ['managerIds', 'managerUserIds', 'managerId'] }, { set: {}, remove: ['managerIds'] }], 'not passed: as before')
})

test('1.186.0: who else has an email: never the person, an old id of theirs, or somebody with no email', () => {
  const others = (id: string, email: string) => otherAccountsOnEmail({ person: { id }, email, accounts: ONE_EMAIL.accounts }).map((account) => account.id)
  assert.deepEqual(others('U-SAM', 'Office@site.example'), ['u-kim', 'u-old'])
  assert.deepEqual([others('u-gone', ''), others('u-sam', 'nobody@site.example')], [[], []])
  assert.deepEqual(otherAccountsOnEmail({ person: { id: 'u-new', formerUserIds: ['U-Kim'] }, email: 'office@site.example', accounts: OFFICE_ACCOUNTS }).map((account) => account.id), ['u-sam'])
})

test('1.186.0: the Data health list of users on one email', () => {
  const [group, ...more] = usersOnOneEmail(ONE_EMAIL)
  assert.deepEqual([group.email, more.length], ['office@site.example', 0])
  assert.deepEqual(group.people.map((person) => [person.name, usersOnOneEmailPersonText(person)]), [
    ['Kim Lee', 'has signed in · 2 bookings in the last 60 days · 1 to come'],
    ['Sam Lee', 'has signed in · 1 booking in the last 60 days · 2 to come'],
    ['Old Lee', 'has not signed in · 0 bookings in the last 60 days · 0 to come'],
  ])
  const ids = Object.fromEntries(group.people.map((person) => [person.id, person.bookingIds]))
  assert.deepEqual(ids, {
    'u-kim': ['u-kim', 'old-kim', 'row-kim', 'row-kim-2'],
    'u-sam': ['u-sam', 'old-sam', 'row-sam', 'row-bare', 'row-sam-2', 'row-jo'],
    'u-old': ['u-old'],
  }, "their rows' ids, as a delete takes them")
  assert.equal(usersOnOneEmailPersonText(usersOnOneEmail({ ...ONE_EMAIL, bookings: null })[0].people[0]), 'has signed in')
  assert.deepEqual(usersOnOneEmail({ accounts: [OFFICE_ACCOUNTS[0], OFFICE_ACCOUNTS[0], OFFICE_ACCOUNTS[2]], todayKey: ONE_EMAIL.todayKey }), [], 'one account listed twice is one user')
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
