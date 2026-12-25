/**
 * Contract fixtures for the requests of the insurance share links (P110), a changed name, email or mobile (P776), the
 * email claim of a deleted person (P812) and where a notice to the other line managers opens (P830). One block each.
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
import { PERSON_IDENTITY_RULE, personIdentityWrites, type PersonIdentityInput, type PersonIdentityRule } from './personIdentity'
import { emailClaimGoesWithPerson, userDeleteWrites } from './userDelete'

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
  // P830.
  for (const [name, row] of Object.entries(PEER_NOTICES)) push('notificationDestination', `P830: ${name}`, [{ type: 'line_manager_peer_update', role: 'manager', ...row }], notificationDestination as never)
  return out
}
