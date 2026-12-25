/**
 * "Resend sign-up email" (Manage Users list and Edit User): send the person's existing, unused invitation again, as
 * iOS does (`UserStore.resendInvitationEmail`). It never writes: no new invitation, no placeholder rebuilt from the
 * screen's copy of the user, no email claim. Before this, web called the Add User create path, which the rulebook's
 * `resolveInviteEmailClaim` refuses for a pending invite ("already exists"), and which — when it did get through —
 * overwrote the placeholder from partial fields (line managers, hourly rate, employment type, leave fields lost).
 *
 * Queries come from `invitationListConstraints` (this organisation and email; an Operatives manager's also name
 * `invitedBy`, the only list the security rules allow them). Which one goes out is `pickOpenInvitation` (rulebook 1.178.0).
 */
import { collection, getDocs, query, where } from 'firebase/firestore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { auth } from '@/lib/firebase/config'
import {
  canManageOperatives,
  invitationListConstraints,
  invitationReadErrorIsSkippable,
  pickOpenInvitation,
  RESEND_NO_OPEN_INVITATION_MESSAGE,
  type OpenInvitation,
} from '@/lib/canonical'
import type { User } from '@/types'

/** An Operatives manager (not an admin) lists only invitations they sent (rulebook 1.31.1 B-1). */
export function actorListsOwnInvitationsOnly(actor: User | null | undefined): boolean {
  return Boolean(
    actor && !(actor.isSuperAdmin || actor.permissions?.adminAccess || actor.role === 'admin') &&
      canManageOperatives({ ...actor.permissions, role: actor.role })
  )
}

export async function findOpenInvitation(input: {
  organizationId: string
  email: string
  actor: User | null | undefined
}): Promise<OpenInvitation | null> {
  const email = input.email.trim()
  if (!input.organizationId || !email) return null
  const uid = auth?.currentUser?.uid || input.actor?.id || ''
  const signInEmail = auth?.currentUser?.email || input.actor?.email || ''
  const lookups = invitationListConstraints({
    organizationId: input.organizationId,
    email,
    actorManagesOperatives: actorListsOwnInvitationsOnly(input.actor),
    senderIds: [uid, signInEmail],
  })
  const db = getFirebaseDb()
  const rows = new Map<string, Record<string, unknown>>()
  for (const constraints of lookups) {
    try {
      const snap = await getDocs(
        query(collection(db, 'invitations'), ...constraints.map(([field, value]) => where(field, '==', value)))
      )
      for (const row of snap.docs) rows.set(row.id, row.data())
    } catch (error) {
      if (!invitationReadErrorIsSkippable((error as { code?: unknown })?.code)) throw error
    }
  }
  return pickOpenInvitation([...rows].map(([id, data]) => ({ id, data })))
}

/** Sends the open invitation's sign-up email again. Throws `RESEND_NO_OPEN_INVITATION_MESSAGE` when there is none. */
export async function resendInvitationEmail(input: {
  organizationId: string
  organizationName: string
  person: Pick<User, 'email' | 'firstName'>
  actor: User | null | undefined
}): Promise<void> {
  const invitation = await findOpenInvitation({ organizationId: input.organizationId, email: input.person.email, actor: input.actor })
  if (!invitation) throw new Error(RESEND_NO_OPEN_INVITATION_MESSAGE)
  const { requestInviteSetupEmail } = await import('@/lib/invites/requestSetupEmail')
  await requestInviteSetupEmail({
    organizationId: input.organizationId,
    invitationId: invitation.id,
    organizationName: input.organizationName,
    firstName: invitation.firstName || input.person.firstName,
    role: invitation.role,
    to: input.person.email.trim().toLowerCase(),
  })
}
