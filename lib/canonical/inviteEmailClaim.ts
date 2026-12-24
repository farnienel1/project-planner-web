/**
 * Whether an invite email still has a live claim in this organisation.
 *
 * Screens stay in each app. Both platforms call this instead of treating any
 * `users` row with that email as taken. Re-invite after delete is a new
 * pending placeholder. The anonymised tombstone stays Inactive.
 */

import {
  isAnonymisedDeletedProfile,
  isIdentifiablePendingLeftover,
  type RosterSegmentProfile,
} from './userRosterSegment'

export type InviteEmailClaimUser = RosterSegmentProfile & {
  userId?: string | null
}

export type InviteEmailClaimPointer = {
  /** True when `organizations/{orgId}/userEmails/{email}` exists. */
  exists: boolean
  pointedUserId?: string | null
  pointedUser?: InviteEmailClaimUser | null
}

export type InviteEmailClaimInput = {
  inviteEmail: string
  /** `users` docs already in this org, including the pointed user when loaded. */
  existingUsers?: readonly InviteEmailClaimUser[] | null
  /**
   * Result of reading `organizations/{orgId}/userEmails/{email}`.
   * Null / omitted means that read failed, so a pending row with this email
   * is treated as still claimed.
   */
  emailPointer?: InviteEmailClaimPointer | null
}

export type InviteEmailClaimDecision =
  | { action: 'block' }
  | { action: 'allow'; reuseUserId?: string }

function normalizeEmail(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function trimmedId(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function pointedOwnsInviteEmail(
  pointed: InviteEmailClaimUser | null | undefined,
  inviteEmail: string
): boolean {
  if (!pointed) return false
  if (isAnonymisedDeletedProfile(pointed)) return false
  return normalizeEmail(pointed.email) === inviteEmail
}

/**
 * Block only a live claim: `userEmails/{email}` pointing at a non-anonymised
 * user who still holds that email, or a `users` doc in this org with that
 * email that is a real member (`passwordSet` true) or a still-claimed pending
 * invite. An anonymised tombstone, an identifiable leftover placeholder, and
 * Auth-only leftovers do not block. A leftover UUID that still has the email
 * is reused so the new invite can proceed. Never reuse a tombstone id.
 */
export function resolveInviteEmailClaim(input: InviteEmailClaimInput): InviteEmailClaimDecision {
  const inviteEmail = normalizeEmail(input.inviteEmail)
  if (!inviteEmail) return { action: 'allow' }

  const pointer = input.emailPointer
  const pointedUser = pointer?.pointedUser ?? null
  const livePointer =
    pointer != null && pointer.exists === true && pointedOwnsInviteEmail(pointedUser, inviteEmail)

  if (livePointer) return { action: 'block' }

  const claimedEmails = pointer == null ? null : []

  let reuseUserId = ''
  for (const user of input.existingUsers ?? []) {
    if (isAnonymisedDeletedProfile(user)) continue
    if (normalizeEmail(user.email) !== inviteEmail) continue
    if (user.passwordSet === true) return { action: 'block' }
    if (!isIdentifiablePendingLeftover(user, claimedEmails)) return { action: 'block' }
    const id = trimmedId(user.userId)
    if (id && !reuseUserId) reuseUserId = id
  }

  if (!reuseUserId && pointer?.exists === true && !pointedUser) {
    const pointedId = trimmedId(pointer.pointedUserId)
    if (pointedId) reuseUserId = pointedId
  }

  return reuseUserId ? { action: 'allow', reuseUserId } : { action: 'allow' }
}

export function inviteEmailHasLiveClaim(input: InviteEmailClaimInput): boolean {
  return resolveInviteEmailClaim(input).action === 'block'
}

/**
 * In-org Add User may only look up this email inside this organisation.
 * A collection-wide `users` query or Auth enumeration is not this lookup —
 * company isolation denies it, and it is what hung Save on a brand-new email.
 */
export function inviteEmailOrgLookupConstraints(
  organizationId: string,
  email: string
): { organizationId: string; email: string } {
  return {
    organizationId: typeof organizationId === 'string' ? organizationId.trim() : '',
    email: normalizeEmail(email),
  }
}

/**
 * 1.32.0: the `invitations` queries a person's clean-up (delete user) or an invitation list runs, as equality
 * constraints `[field, value][]` per query. Every query names this organisation and the email — once per stored form
 * of it, the email as typed and lower case, de-duplicated (review fix r274: older invitations kept the case the
 * inviter typed; iOS `InvitationLookup` asks both). Pass the email as stored or typed, not pre-lowered. An admin runs
 * one query per email form; an operatives manager (rules 1.31.1, fourth review B-1) may read only invitations they
 * sent, so they run one per email form and sender value — their users id and their email as typed and lower case,
 * because iOS stores `invitedBy` as the sender's email and web as their users id (fifth review S-E). Empty when the
 * organisation or email is blank.
 */
export function invitationListConstraints(input: {
  organizationId: string
  email: string
  actorManagesOperatives: boolean
  senderIds?: ReadonlyArray<string | null | undefined> | null
}): Array<Array<[field: 'organizationId' | 'email' | 'invitedBy', value: string]>> {
  const organizationId = typeof input.organizationId === 'string' ? input.organizationId.trim() : ''
  const typed = typeof input.email === 'string' ? input.email.trim() : ''
  if (!organizationId || !typed) return []
  const emails = Array.from(new Set([typed, typed.toLowerCase()]))
  const senders: string[] = []
  for (const raw of input.senderIds || []) {
    const value = typeof raw === 'string' ? raw.trim() : ''
    for (const candidate of value.includes('@') ? [value, value.toLowerCase()] : [value]) {
      if (candidate && !senders.includes(candidate)) senders.push(candidate)
    }
  }
  const out: Array<Array<['organizationId' | 'email' | 'invitedBy', string]>> = []
  for (const email of emails) {
    const base: Array<['organizationId' | 'email' | 'invitedBy', string]> = [
      ['organizationId', organizationId],
      ['email', email],
    ]
    if (!input.actorManagesOperatives) out.push(base)
    else for (const sender of senders) out.push([...base, ['invitedBy', sender]])
  }
  return out
}

/**
 * 1.32.0: an invitation read in a clean-up is skipped only when it was refused (`permission-denied`, an invitation the
 * actor may not read); any other failure stops the clean-up so nothing is half deleted.
 */
export function invitationReadErrorIsSkippable(code: unknown): boolean {
  return typeof code === 'string' && code.replace(/^firestore\//, '') === 'permission-denied'
}

/**
 * Android P61: the claim document of an email in a company, `organizations/{orgId}/userEmails/{email}` (the email
 * trimmed, lower case, as every claim is written). Null without a company or an email, or when either holds a "/".
 */
export function userEmailClaimPath(organizationId: unknown, email: unknown): string | null {
  const org = typeof organizationId === 'string' ? organizationId.trim() : ''
  const key = typeof email === 'string' ? email.trim().toLowerCase() : ''
  if (!org || !key || org.includes('/') || key.includes('/')) return null
  return `organizations/${org}/userEmails/${key}`
}

/** Android P61: whose email a claim document says it is (`userId`, trimmed, stored case). Null for no document or no id. */
export function parseUserEmailClaim(data: unknown): string | null {
  const userId = data && typeof data === 'object' ? (data as Record<string, unknown>).userId : null
  return typeof userId === 'string' && userId.trim() ? userId.trim() : null
}

/** Pending invite placeholder flags. Do not copy self-create age fields onto this map. */
export function invitePlaceholderUserWriteFields(): {
  passwordSet: false
  isActive: true
  isSuperAdmin: false
  policyAccepted: false
} {
  return {
    passwordSet: false,
    isActive: true,
    isSuperAdmin: false,
    policyAccepted: false,
  }
}

/**
 * Invite day/hourly rates belong on `users/{uid}` (`payBasis`, `dayRate`,
 * `hourlyRate`). Do not create `organizations/{orgId}/operativeProfiles/{newUserId}`
 * at invite time. That collection is a later fallback when a manager cannot
 * write the user document — not part of Add User.
 */
export function inviteWritesOperativeProfile(): false {
  return false
}
