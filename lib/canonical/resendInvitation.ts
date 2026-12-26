/**
 * "Resend sign-up email" (rulebook §11). The person's open invitation goes out again (`pickOpenInvitation`), so the link
 * in the first email keeps working. Only when there is none is a new one made (owner's list, point 63): never for somebody
 * who already signed up, also with an account from another company, and never by somebody who cannot see every invitation
 * of the company, because another one may still be open. The app reads everything from the server, never its own copy.
 */
import { invitationCreateFields } from './createDocuments'
import { pickOpenInvitation, RESEND_NO_OPEN_INVITATION_MESSAGE, type OpenInvitation } from './inviteAccept'
import type { NewRecordOutcome } from './lostAnswer'
import { ORG_MEMBERSHIP_PERMISSION_KEYS } from './orgMembership'
import { documentInstantMs } from './peopleDocuments'
import { userMissingLevel, type RosterListRow } from './rosterLists'
import { isAnonymisedDeletedProfile, isGhostUser, personSignUpPending } from './userRosterSegment'

type Row = { id: string; data: Record<string, unknown> }

export type ResendInvitationRefusal = 'joined' | 'gone' | 'mayBeOpen' | 'unread' | 'noLevel' | 'invalid'

export const RESEND_INVITATION_REFUSALS: Readonly<Record<ResendInvitationRefusal, string>> = {
  joined: 'This person has already signed up, so they do not need another invitation.',
  gone: 'This person is no longer in your company, so no email was sent. Add them again to invite them.',
  mayBeOpen: 'You can only see the invitations you sent. Somebody else may have sent one that still works, so ask an admin to send it again.',
  unread: RESEND_NO_OPEN_INVITATION_MESSAGE,
  noLevel: 'Choose a user level (admin, manager or operative) for this person before you invite them.',
  invalid: 'This person could not be invited. Check their details and try again.',
}

export type ResendInvitationPlan =
  | { action: 'resend'; invitation: OpenInvitation }
  | { action: 'create'; fields: Record<string, unknown> }
  | { action: 'refuse'; reason: ResendInvitationRefusal; message: string }

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Somebody with an account of their own, active or not: not pending, not a ghost operative, not a deleted profile. */
function signedUp(data: Record<string, unknown>): boolean {
  return !isAnonymisedDeletedProfile(data) && !isGhostUser(data) && !personSignUpPending(data)
}

/** The person's permissions as an invitation stores them: the map, else the flags on the document. Never super admin. */
function invitedPermissions(person: Record<string, unknown>): Record<string, boolean> {
  const map = person.permissions && typeof person.permissions === 'object' ? (person.permissions as Record<string, unknown>) : {}
  const out: Record<string, boolean> = {}
  for (const key of new Set([...ORG_MEMBERSHIP_PERMISSION_KEYS, ...Object.keys(map)])) {
    if (key === 'isSuperAdmin') continue
    const value = map[key] ?? person[key]
    if (typeof value === 'boolean') out[key] = value
  }
  return out
}

/**
 * What the button does.
 *  - `invitations`: the person's invitations in this company the server showed (`invitationListConstraints`).
 *    One used after `person` was made means they signed up. One used before that is from somebody removed and added again:
 *    it does not count. When either time is not known, nobody can say which it is: no new one.
 *  - `seesAll`: this person may list every invitation of the company (an admin).
 *  - `everythingRead`: no query and no account was refused. Otherwise nobody can say that they have not joined: no new one.
 *  - `person`: their pending `users` document as the server has it now, null when it is not there.
 *  - `accounts`: the other `users` documents with this email, from this company and among its `members` (somebody who
 *    joined with an account from another company keeps the pending document here beside their own account).
 * `create`: `fields` are the whole new `invitations/{id}` (`invitationCreateFields`), from the pending document, so what
 * was set since the first invitation is kept. The pending document and the email claim stay as they are.
 */
export function resendInvitationPlan(input: {
  invitations: ReadonlyArray<Row>
  seesAll: boolean
  everythingRead: boolean
  person: Row | null
  accounts: ReadonlyArray<Row>
  organizationId: string
  invitedBy: string
  createdAt: unknown
}): ResendInvitationPlan {
  const refuse = (reason: ResendInvitationRefusal): ResendInvitationPlan => ({ action: 'refuse', reason, message: RESEND_INVITATION_REFUSALS[reason] })
  const open = pickOpenInvitation(input?.invitations ?? [])
  if (open) return { action: 'resend', invitation: open }
  const person = input?.person
  const others = (input?.accounts ?? []).filter((row) => row.id !== person?.id)
  if ((person && signedUp(person.data)) || others.some((row) => signedUp(row.data))) return refuse('joined')
  if (!person || isAnonymisedDeletedProfile(person.data)) return refuse('gone')
  if (isGhostUser(person.data)) return refuse('invalid')
  const madeAt = documentInstantMs(person.data.createdAt)
  const usedAt = input.invitations.filter((row) => row.data.isUsed === true).map((row) => documentInstantMs(row.data.usedAt))
  if (madeAt != null && usedAt.some((at) => at != null && at >= madeAt)) return refuse('joined')
  if (usedAt.length > 0 && (madeAt == null || usedAt.includes(null))) return refuse('unread')
  if (input.seesAll !== true) return refuse('mayBeOpen')
  if (input.everythingRead !== true) return refuse('unread')
  if (userMissingLevel({ ...person.data, id: person.id } as RosterListRow)) return refuse('noLevel')
  const { data } = person
  const surname = text(data.surname) || text(data.lastName)
  const fields = invitationCreateFields({
    ...data,
    email: data.email,
    organizationId: input.organizationId,
    invitedBy: input.invitedBy,
    firstName: data.firstName,
    surname,
    permissions: invitedPermissions(data),
    createdAt: input.createdAt,
  } as Parameters<typeof invitationCreateFields>[0])
  return fields ? { action: 'create', fields } : refuse('invalid')
}

/** What is said when the new invitation was not made, or that is not known yet. Null when it is there: the email goes out. */
export function newInvitationMessage(outcome: NewRecordOutcome): string | null {
  if (outcome === 'saved' || outcome === 'otherSaved') return null
  return outcome === 'notSaved'
    ? 'The new invitation could not be made, so no email was sent. Try again.'
    : 'It is not known yet whether the new invitation was made. Check your connection, then send it again: the same person never gets two.'
}
