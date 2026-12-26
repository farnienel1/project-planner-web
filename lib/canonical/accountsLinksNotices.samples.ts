/**
 * Contract fixtures for the requests of the insurance share links (P110), a changed name, email or mobile (P776), the
 * email claim of a deleted person (P812) and where a notice to the other line managers opens (P830). One block each.
 * 1.186.0: two people of one company on one email (P812): a new email, a delete, their jobs, and the Data health list.
 * Plain JSON in; the expected answers are the rulebook's.
 */
import { notificationDestination } from './notificationPreferences'
import {
  complianceShareLinkStatusText,
  orgComplianceShareOutcome,
  orgComplianceShareRequest,
  type OrgComplianceShareLinkRow,
  type OrgComplianceShareRequest,
  type OrgComplianceShareRoute,
} from './orgComplianceShareLinks'
import { jobManagerRemovalWrites } from './peopleAccess'
import { newEmailRefusal, PERSON_IDENTITY_RULE, personIdentityWrites, type PersonIdentityInput, type PersonIdentityRule } from './personIdentity'
import { otherAccountsOnEmail, otherPeopleOnEmail, type CompanyAccount } from './sameEmailAccounts'
import { emailClaimGoesWithPerson, personRosterRowBelongs, userDeleteWrites } from './userDelete'
import { usersOnOneEmail, usersOnOneEmailPersonText } from './usersOnOneEmail'

const NOW = Date.UTC(2026, 11, 21, 14, 5)

/** P110. */
export const SHARE_REQUESTS: Record<string, OrgComplianceShareRequest> = {
  'make a link': { route: 'create', organizationId: 'org-1', documents: ['insurance:doc-1', 'accreditations:doc-2'] },
  'the list': { route: 'list', organizationId: 'org 1&2' },
  'turn a link off': { route: 'revoke', organizationId: 'org-1', id: 'link-1' },
}
export const SHARE_LINK: OrgComplianceShareLinkRow = {
  id: 'link-1', documents: ['insurance:doc-1', 'insurance:doc-2', 'accreditations:doc-3'], createdAtMs: Date.UTC(2026, 11, 11, 14, 5),
  expiresAtMs: Date.UTC(2026, 11, 18, 14, 5), openCount: 2, lastOpenedAtMs: null, state: 'active', creatorStopped: false,
}
const MADE = { id: 'link-1', url: 'https://projectplanner.us/shared/compliance/token-1', expiresAtMs: SHARE_LINK.expiresAtMs, documentCount: 3 }
export const SHARE_ANSWERS: Record<string, [OrgComplianceShareRoute, number, unknown]> = {
  'a link was made': ['create', 200, MADE],
  'the links': ['list', 200, { links: [SHARE_LINK] }],
  'a list with nothing in it': ['list', 200, {}],
  'a link was turned off': ['revoke', 200, { ok: true }],
  'not signed in': ['list', 401, { error: 'Sign in required' }],
  'an answer without the address of the new link': ['create', 200, null],
  'not an admin': ['create', 403, { error: 'Only an admin can share these documents.' }],
  'no document chosen': ['create', 400, { error: 'Choose at least one document to share.' }],
  'a link that is not there': ['revoke', 404, { error: 'Unknown link.' }],
  'too many links today': ['create', 429, { error: 'Too many links today. Try again tomorrow.', retryAfterSec: 60 }],
  'the server could not': ['create', 503, { error: 'The link could not be made. Try again.' }],
  'an answer with no words': ['list', 500, null],
  'no answer': ['list', 0, null],
}

/** P776: Sam, whose address an old account and an invitation of his have too; Kim has her own. */
const SAM = { firstName: 'Sam', surname: 'Lee', email: 'sam@site.example', mobileNumber: '07700 900001' }
const identity: PersonIdentityInput = {
  organizationId: 'org-1',
  person: { id: 'u-sam', formerUserIds: ['old-sam'] },
  homeOrganizationId: 'org-1',
  opened: SAM,
  next: SAM,
  writer: { userId: 'u-admin', isAdmin: true, platform: 'web' },
  sameEmailAccounts: [{ id: 'old-sam', email: 'sam@site.example', passwordSet: true }, { id: 'invite-sam', email: 'sam@site.example', passwordSet: false }],
  staffRows: [
    { collection: 'operatives', id: 'row-1', email: 'Sam@site.example' },
    { collection: 'managers', id: 'row-2', email: 'sam@site.example' },
    { collection: 'managers', id: 'row-3', email: 'kim@site.example' },
  ],
  oldEmailClaimUserId: 'u-sam',
  nowMs: NOW,
}
const manager = { userId: 'u-boss', isAdmin: false, managesOperative: true, platform: 'web' } as const
const kim = { id: 'u-kim', email: 'kim@site.example', passwordSet: true }
/** 1.186.0: Kim as the company's accounts give her, and Sam's edits that ask for her address. */
const kimNamed = { ...kim, firstName: 'Kim', surname: 'Roe' }
const toKims = { ...identity, next: { ...SAM, email: 'Kim@site.example' }, sameEmailAccounts: [kimNamed], emailClaimUserId: 'u-kim' }
/** Kim is on Sam's address too. */
const onSams = {
  ...identity,
  sameEmailAccounts: [...identity.sameEmailAccounts, { ...kimNamed, email: 'sam@site.example' }],
  staffRows: [
    ...identity.staffRows,
    { collection: 'operatives' as const, id: 'row-5', email: 'sam@site.example', linkedUserId: 'u-kim' },
    { collection: 'operatives' as const, id: 'row-6', email: 'sam@site.example', linkedUserId: 'u-sam' },
    // As web writes them: a name and no link.
    { collection: 'operatives' as const, id: 'row-7', email: 'sam@site.example', firstName: 'Kim', lastName: 'Roe' },
    { collection: 'operatives' as const, id: 'row-8', email: 'sam@site.example', firstName: 'Sam', lastName: 'Lee' },
  ],
}
export const IDENTITY_EDITS: Record<string, PersonIdentityInput> = {
  'nothing changed': identity,
  'a new name': { ...identity, next: { ...SAM, firstName: ' Samuel ' } },
  'a new name, by a manager of operatives': { ...identity, writer: manager, next: { ...SAM, firstName: 'Samuel' } },
  'a new name in a company that is not their own': { ...identity, homeOrganizationId: 'org-2', next: { ...SAM, firstName: 'Samuel' } },
  'a new email': { ...identity, next: { ...SAM, email: ' Sam.Lee@site.example ' } },
  'no email': { ...identity, next: { ...SAM, email: '' } },
  'an email that is not an address': { ...identity, next: { ...SAM, email: 'sam at site' } },
  "somebody else's email": { ...identity, next: { ...SAM, email: 'kim@site.example' }, sameEmailAccounts: [...identity.sameEmailAccounts, kim] },
  'an email for a person with no login': { ...identity, person: { id: 'u-sam', ghost: true }, opened: { ...SAM, email: '' }, sameEmailAccounts: [], staffRows: [] },
  'a new name for a person with no login': { ...identity, person: { id: 'u-sam', ghost: true }, opened: { ...SAM, email: '' }, next: { ...SAM, email: '', firstName: 'Samuel' }, sameEmailAccounts: [{ id: 'u-other', email: '', passwordSet: true }], staffRows: [{ collection: 'operatives', id: 'row-4', email: '' }] },
  'a new mobile': { ...identity, next: { ...SAM, mobileNumber: '07700 900002' } },
  'the mobile taken away': { ...identity, next: { ...SAM, mobileNumber: ' ' } },
  'a new mobile in a company that is not their own': { ...identity, homeOrganizationId: 'org-2', next: { ...SAM, mobileNumber: '07700 900002' } },
  'no first name': { ...identity, next: { ...SAM, firstName: '' } },
  'a new name with no company open': { ...identity, organizationId: '', next: { ...SAM, firstName: 'Samuel' } },
  'a new name by somebody who may not': { ...identity, writer: { ...manager, managesOperative: false }, next: { ...SAM, firstName: 'Samuel' } },
  "somebody else's email, as the company's accounts give it": toKims,
  'the email of an invitation nobody has accepted': { ...toKims, sameEmailAccounts: [{ ...kimNamed, passwordSet: false }] },
  'the email of an invitation that was taken back': { ...toKims, sameEmailAccounts: [{ ...kimNamed, passwordSet: false }], emailClaimUserId: null },
  'the email of an invitation in their own name': { ...toKims, sameEmailAccounts: [{ ...kimNamed, firstName: 'sam', surname: 'LEE', passwordSet: false }] },
  'the email of an account with the same name that has signed in': { ...toKims, sameEmailAccounts: [{ ...kimNamed, firstName: 'sam', surname: 'LEE' }] },
  'the email of an account with the same name, whether it signed in not given': { ...toKims, sameEmailAccounts: [{ ...kimNamed, firstName: 'sam', surname: 'LEE', passwordSet: undefined }] },
  'the email of an account that names this one as its old one': { ...toKims, sameEmailAccounts: [{ ...kimNamed, formerUserIds: ['U-SAM'] }] },
  'a new email that could not be checked': { ...toKims, sameEmailAccounts: [], emailClaimUserId: undefined, emailUnread: true },
  // 1.188.0: only the rows with an id or the full name of Sam; Kim's (5, 7) and the ones that name nobody stay.
  'a new name, the email not checked': { ...identity, next: { ...SAM, firstName: 'Samuel' }, sameEmailAccounts: [], staffRows: onSams.staffRows, emailUnread: true },
  'a new name on an email that is also a colleague\'s, who the claim names': { ...onSams, next: { ...SAM, firstName: 'Samuel' }, emailClaimUserId: 'u-kim' },
  'a new name on an email that is also a colleague\'s, the claim their own': { ...onSams, next: { ...SAM, firstName: 'Samuel' }, emailClaimUserId: 'u-sam' },
  'a new name, the claim an old id a colleague on the email took over': {
    ...onSams, sameEmailAccounts: [{ ...kimNamed, email: 'sam@site.example', formerUserIds: ['old-sam'] }], next: { ...SAM, firstName: 'Samuel' }, emailClaimUserId: 'old-sam',
  },
}
/** The other answer to every question of P776. */
export const IDENTITY_OTHER_ANSWERS: PersonIdentityRule = { oldEmailClaim: 'deleted', managersRow: 'nameEmailMobile', sameEmailAccounts: 'nameEmailMobile', emailChecks: true }

/** P812: Sam and Kim share an address. */
const sharedPerson = { id: 'u-sam', formerUserIds: ['old-sam'] }
export const EMAIL_CLAIMS = {
  "somebody else's": { person: sharedPerson, claimUserId: 'U-Kim', accountIds: ['u-sam', 'u-kim'] },
  "somebody else's, with no list of accounts": { person: sharedPerson, claimUserId: 'u-kim' },
  "somebody else's, with a list the person is not on": { person: sharedPerson, claimUserId: 'u-kim', accountIds: ['u-ann'] },
  'their own': { person: sharedPerson, claimUserId: 'u-sam', accountIds: ['u-sam', 'u-kim'] },
  'under an old id of theirs': { person: sharedPerson, claimUserId: 'OLD-SAM', accountIds: ['u-sam', 'u-kim'] },
  'of an account the company does not have': { person: sharedPerson, claimUserId: 'u-gone', accountIds: ['u-sam', 'u-kim'] },
  'of nobody': { person: sharedPerson, claimUserId: null, accountIds: ['u-sam', 'u-kim'] },
}
export const SHARED_EMAIL_DELETE = {
  orgId: 'org-1', user: { id: 'u-sam', email: 'Office@site.example', role: 'operative' }, actorUserId: 'u-admin', platform: 'ios' as const,
  nowIso: '2026-12-21T14:05:00.000Z', accountIds: ['u-sam', 'u-kim'],
}
/** 1.186.0: everything on that address, and who has it. Ann has an email of her own. */
const onOffice = (id: string, firstName: string, over: object = {}): CompanyAccount => ({ id, email: 'office@site.example', firstName, surname: 'Lee', passwordSet: true, ...over })
export const OFFICE_ACCOUNTS = [onOffice('u-sam', 'Sam', { formerUserIds: ['old-sam'] }), onOffice('u-kim', 'Kim', { formerUserIds: ['old-kim'] }), onOffice('u-ann', 'Ann', { email: 'ann@site.example' })]
/** Sam's name is already off his account. */
export const OFFICE_TRIED_AGAIN = [onOffice('u-sam', 'Deleted', { surname: 'user', email: '', formerUserIds: ['old-sam'] }), ...OFFICE_ACCOUNTS.slice(1)]
export const OFFICE_ROWS = {
  "with Sam's id": { id: 'u-sam', email: 'office@site.example' },
  'linked to Sam': { id: 'row-sam', email: 'Office@site.example', userId: 'OLD-SAM' },
  'linked to Kim': { id: 'row-kim', email: 'office@site.example', userId: 'u-kim' },
  'with an old id of Kim': { id: 'old-kim', email: 'office@site.example' },
  'with only the address': { id: 'row-bare', email: 'office@site.example' },
  // As web writes them: a name and no link.
  'named Sam Lee': { id: 'row-sam-2', email: 'office@site.example', firstName: 'Sam', lastName: 'Lee' },
  'named Kim Lee': { id: 'row-kim-2', email: 'office@site.example', name: ' kim  LEE' },
  'with a name nobody here has': { id: 'row-jo', email: 'office@site.example', firstName: 'Jo', lastName: 'Lee' },
}
const future = Date.UTC(2026, 11, 28, 8)
export const OFFICE_DELETE = {
  ...SHARED_EMAIL_DELETE,
  user: { ...SHARED_EMAIL_DELETE.user, formerUserIds: ['old-sam'], passwordSet: true },
  accountIds: undefined,
  accounts: OFFICE_ACCOUNTS,
  operativeRows: Object.values(OFFICE_ROWS),
  bookings: ['u-sam', 'row-sam', 'u-kim', 'row-kim', 'row-bare', 'row-sam-2', 'row-kim-2'].map((operativeId) => ({ id: `b-${operativeId}`, operativeId, dateMs: future })),
  managerSiteBookings: ['u-sam', 'u-kim'].map((userId) => ({ id: `m-${userId}`, userId, dateMs: future })),
  invitations: [{ id: 'invite-1', email: 'office@site.example' }],
}
/** The invitation Sam accepted on the account he had: the apps keep its users document. */
const oldInvitation = onOffice('invite-sam', 'Sam', { passwordSet: false })
const pendingKim = OFFICE_ACCOUNTS.map((account) => (account.id === 'u-kim' ? { ...account, passwordSet: false } : account))
export const OFFICE_DELETES = {
  'the claim names the other': { ...OFFICE_DELETE, emailClaimUserId: 'u-kim' },
  'the claim names the deleted person': { ...OFFICE_DELETE, emailClaimUserId: 'u-sam' },
  'nobody has the claim': { ...OFFICE_DELETE, emailClaimUserId: null },
  'the other has not accepted their invitation': { ...OFFICE_DELETE, accounts: pendingKim, emailClaimUserId: 'u-kim' },
  'neither has accepted, and the claim names the deleted person': { ...OFFICE_DELETE, user: { ...OFFICE_DELETE.user, passwordSet: false }, accounts: pendingKim, emailClaimUserId: 'u-sam' },
  'a roster that holds both': { ...OFFICE_DELETE, roster: OFFICE_ACCOUNTS, emailClaimUserId: 'u-kim' },
  'nobody else has the address': { ...OFFICE_DELETE, accounts: OFFICE_ACCOUNTS.filter((account) => account.id !== 'u-kim'), emailClaimUserId: 'u-sam' },
  'an old invitation of the deleted person': { ...OFFICE_DELETE, accounts: [OFFICE_ACCOUNTS[0], oldInvitation], emailClaimUserId: 'u-sam' },
  'an old invitation of the deleted person, and the other': { ...OFFICE_DELETE, accounts: [...OFFICE_ACCOUNTS, oldInvitation], emailClaimUserId: 'u-kim' },
  'an invitation in the same name that the claim names': { ...OFFICE_DELETE, accounts: [OFFICE_ACCOUNTS[0], oldInvitation], emailClaimUserId: 'invite-sam' },
  'both have the same name, and the claim names the other': { ...OFFICE_DELETE, accounts: [OFFICE_ACCOUNTS[0], { ...OFFICE_ACCOUNTS[1], firstName: 'sam' }], emailClaimUserId: 'u-kim' },
  'the company has its own names for both': { ...OFFICE_DELETE, accounts: OFFICE_ACCOUNTS.map((account) => ({ ...account, firstName: 'X', surname: account.id, companyName: { firstName: account.firstName, surname: 'Lee' } })), emailClaimUserId: 'u-kim' },
  'the claim names an old id the other took over': { ...OFFICE_DELETE, accounts: [OFFICE_ACCOUNTS[0], { ...OFFICE_ACCOUNTS[1], formerUserIds: ['old-sam'] }], emailClaimUserId: 'old-sam' },
}
export const OFFICE_JOBS = {
  organizationId: 'org-1',
  person: OFFICE_ACCOUNTS[0] as { id: string } & Record<string, unknown>,
  change: { kind: 'delete' as const },
  jobs: [
    { id: 'job-1', collection: 'projects' as const, managerId: 'row-kim', managerIds: ['row-kim', 'row-sam'], managerUserIds: ['u-kim', 'u-sam'] },
    { id: 'job-2', collection: 'projects' as const, managerIds: ['row-kim-2', 'row-sam-2'] },
  ],
  roster: OFFICE_ACCOUNTS,
  managers: Object.values(OFFICE_ROWS),
}
export const ONE_EMAIL = {
  accounts: [...OFFICE_ACCOUNTS, onOffice('u-old', 'Old', { email: ' OFFICE@site.example ', passwordSet: false }), onOffice('u-gone', '', { email: '' }), onOffice('u-gone-2', '', { email: '' })],
  bookings: [
    { personId: 'U-KIM', dayKey: '2026-12-21' }, { personId: 'u-kim', dayKey: '2026-10-23' }, { personId: 'u-kim', dayKey: '2026-10-22' },
    { personId: 'u-kim', dayKey: '2026-12-22' }, { personId: 'u-ann', dayKey: '2026-12-21' },
    { personId: 'row-sam-2', dayKey: '2026-12-01' }, { personId: 'old-sam', dayKey: '2027-01-04' }, { personId: 'row-bare', dayKey: '2027-01-05' },
  ],
  rows: Object.values(OFFICE_ROWS).map((row) => ({ id: row.id, data: row })),
  emailClaims: { 'office@site.example': 'u-sam' },
  todayKey: '2026-12-21',
}

/** P830: a notice to the other line managers, about leave (it has the holiday booking's id) or about a signed timesheet. */
export const PEER_NOTICES = {
  'about leave': { relatedId: 'leave-1' },
  'about leave, with a person and a day': { relatedId: 'leave-1', deepLinkUserId: 'u-sam', dayKey: '2026-12-16' },
  'about a timesheet': { relatedId: null, deepLinkUserId: 'u-sam', dayKey: '2026-12-16' },
  'about a timesheet, no day': { deepLinkUserId: 'u-sam' },
  'about a timesheet, no person': { dayKey: '2026-12-16' },
  "about a timesheet, the iPhone's row": {},
}

type Sample = { function: string; name: string; args: unknown[]; expected: unknown }

export function accountsLinksNoticesCases(): Sample[] {
  const out: Sample[] = []
  const push = (fn: string, name: string, args: unknown[], run: (...args: never[]) => unknown) => {
    out.push({ function: fn, name, args, expected: JSON.parse(JSON.stringify(run(...(args as never[])))) })
  }
  // P110.
  for (const [name, input] of Object.entries(SHARE_REQUESTS)) push('orgComplianceShareRequest', name, [input], orgComplianceShareRequest as never)
  for (const [name, args] of Object.entries(SHARE_ANSWERS)) push('orgComplianceShareOutcome', name, args, orgComplianceShareOutcome as never)
  for (const creatorStopped of [true, false]) push('complianceShareLinkStatusText', `creatorStopped ${creatorStopped}`, [{ state: 'active', creatorStopped }], complianceShareLinkStatusText as never)
  // P776.
  for (const [name, input] of Object.entries(IDENTITY_EDITS)) push('personIdentityWrites', name, [input, PERSON_IDENTITY_RULE], personIdentityWrites as never)
  // P812.
  for (const [name, input] of Object.entries(EMAIL_CLAIMS)) push('emailClaimGoesWithPerson', name, [input], emailClaimGoesWithPerson as never)
  for (const emailClaimUserId of ['u-kim', 'u-sam']) push('userDeleteWrites', `P812: the claim names ${emailClaimUserId}`, [{ ...SHARED_EMAIL_DELETE, emailClaimUserId }], userDeleteWrites as never)
  push('userDeleteWrites', 'P812: whose the claim is was not asked', [SHARED_EMAIL_DELETE], userDeleteWrites as never)
  // 1.186.0.
  for (const [name, input] of Object.entries(IDENTITY_EDITS)) push('newEmailRefusal', name, [{ ...input, before: input.opened }], newEmailRefusal as never)
  for (const id of ['u-sam', 'old-kim', 'u-ann']) {
    push('otherAccountsOnEmail', `besides ${id}`, [{ person: { id, formerUserIds: ['old-sam'] }, email: ' Office@site.example', accounts: OFFICE_ACCOUNTS }], otherAccountsOnEmail as never)
  }
  for (const [name, input] of Object.entries(OFFICE_DELETES)) {
    push('otherPeopleOnEmail', name, [{ person: input.user, email: input.user.email, accounts: input.accounts, emailClaimUserId: input.emailClaimUserId }], otherPeopleOnEmail as never)
  }
  for (const emailClaimUserId of ['u-kim', 'u-sam', null]) {
    for (const [name, row] of Object.entries(OFFICE_ROWS)) {
      const owner = { ids: ['u-sam', 'old-sam'], email: 'office@site.example', accounts: OFFICE_ACCOUNTS, emailClaimUserId }
      push('personRosterRowBelongs', `P812: a row ${name}, the claim names ${emailClaimUserId}`, [{ id: row.id, data: row }, owner], personRosterRowBelongs as never)
    }
  }
  for (const accounts of [OFFICE_ACCOUNTS, OFFICE_TRIED_AGAIN]) {
    for (const emailClaimUserId of ['u-kim', null]) {
      for (const [name, row] of Object.entries(OFFICE_ROWS)) {
        const owner = { ids: ['u-sam', 'old-sam'], email: 'office@site.example', accounts, emailClaimUserId, ownAccountDelete: true }
        push('personRosterRowBelongs', `P812: Sam deletes his own account${accounts === OFFICE_ACCOUNTS ? '' : ', tried again'}, a row ${name}, the claim names ${emailClaimUserId}`, [{ id: row.id, data: row }, owner], personRosterRowBelongs as never)
      }
    }
  }
  for (const [name, input] of Object.entries(OFFICE_DELETES)) push('userDeleteWrites', `P812: two people on one email, ${name}`, [input], userDeleteWrites as never)
  for (const [name, extra] of Object.entries({ 'the other stays': { accounts: OFFICE_ACCOUNTS, emailClaimUserId: 'u-kim' }, 'the accounts not given': {} })) {
    push('jobManagerRemovalWrites', `P812: a deleted person on a shared email, ${name}`, [{ ...OFFICE_JOBS, ...extra }], jobManagerRemovalWrites as never)
  }
  push('usersOnOneEmail', 'two people and an invitation', [ONE_EMAIL], usersOnOneEmail as never)
  push('usersOnOneEmail', 'the bookings not known', [{ ...ONE_EMAIL, bookings: null }], usersOnOneEmail as never)
  push('usersOnOneEmail', 'nobody shares an email', [{ ...ONE_EMAIL, accounts: OFFICE_ACCOUNTS.slice(1) }], usersOnOneEmail as never)
  push('usersOnOneEmail', 'the rows and the claims not known', [{ ...ONE_EMAIL, rows: null, emailClaims: null }], usersOnOneEmail as never)
  const counts = [{ signedIn: true, recentBookings: 1, comingBookings: 0 }, { signedIn: false, recentBookings: 12, comingBookings: 2 }, { signedIn: false, recentBookings: null, comingBookings: null }]
  for (const person of counts) push('usersOnOneEmailPersonText', JSON.stringify(person), [person], usersOnOneEmailPersonText as never)
  // P830.
  for (const [name, row] of Object.entries(PEER_NOTICES)) push('notificationDestination', `P830: ${name}`, [{ type: 'line_manager_peer_update', role: 'manager', ...row }], notificationDestination as never)
  return out
}
