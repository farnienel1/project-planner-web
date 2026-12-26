/**
 * "Resend sign-up email" (Manage Users list and Edit User): the person's existing, unused invitation goes out again, as on
 * the iPhone. Only when there is none is a new one made (rulebook §11 `resendInvitationPlan`). It never touches the pending
 * user or the email claim, and never runs Add User again, which refused a pending invite or rebuilt it from partial fields.
 *
 * Everything is read from the server. Queries come from `invitationListConstraints` (this organisation and email; an
 * Operatives manager's also name `invitedBy`, the only list the security rules allow them).
 */
import { collection, doc, getDocFromServer, getDocsFromServer, query, Timestamp, where } from 'firebase/firestore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { auth } from '@/lib/firebase/config'
import { saveNewRecord } from '@/lib/firebase/newRecordWrite'
import {
  canManageOperatives,
  invitationListConstraints,
  invitationReadErrorIsSkippable,
  inviteEmailOrgLookupConstraints,
  newInvitationMessage,
  pickOpenInvitation,
  RESEND_INVITATION_REFUSALS,
  resendInvitationPlan,
} from '@/lib/canonical'
import type { User } from '@/types'

/** An Operatives manager (not an admin) lists only invitations they sent (rulebook 1.31.1 B-1). */
export function actorListsOwnInvitationsOnly(actor: User | null | undefined): boolean {
  return Boolean(
    actor && !(actor.isSuperAdmin || actor.permissions?.adminAccess || actor.role === 'admin') &&
      canManageOperatives({ ...actor.permissions, role: actor.role })
  )
}

type Row = { id: string; data: Record<string, unknown> }

function skipRefused(error: unknown): null {
  if (invitationReadErrorIsSkippable((error as { code?: unknown } | null)?.code)) return null
  throw error
}

/** The person's invitations here that the server shows this person. `read`: no query was refused. */
async function readInvitations(input: { organizationId: string; email: string; actor: User | null | undefined }): Promise<{ rows: Row[]; read: boolean }> {
  const uid = auth?.currentUser?.uid || input.actor?.id || ''
  const signInEmail = auth?.currentUser?.email || input.actor?.email || ''
  const lookups = invitationListConstraints({
    organizationId: input.organizationId,
    email: input.email,
    actorManagesOperatives: actorListsOwnInvitationsOnly(input.actor),
    senderIds: [uid, signInEmail],
  })
  const db = getFirebaseDb()
  const rows = new Map<string, Record<string, unknown>>()
  let read = lookups.length > 0
  for (const constraints of lookups) {
    const found = await getDocsFromServer(
      query(collection(db, 'invitations'), ...constraints.map(([field, value]) => where(field, '==', value)))
    ).catch(skipRefused)
    if (!found) read = false
    for (const row of found?.docs ?? []) rows.set(row.id, row.data())
  }
  return { rows: [...rows].map(([id, data]) => ({ id, data })), read }
}

/** A `users` document as the server has it: null when it is not there, 'refused' when the rules do not show it. */
async function readUser(id: string): Promise<Row | null | 'refused'> {
  const snap = await getDocFromServer(doc(getFirebaseDb(), 'users', id)).catch(skipRefused)
  if (!snap) return 'refused'
  return snap.exists() ? { id, data: snap.data() as Record<string, unknown> } : null
}

/**
 * Everybody with this email in the company: its own users, and the people in its `members` list whose account belongs to
 * another company (`roster`: the people this page has; those it does not have are read). `read`: none was refused. The
 * rules answer for a member of this company whose account is gone, so a refusal is somebody nobody here can speak for.
 */
async function readAccounts(input: { organizationId: string; email: string; roster: ReadonlyArray<Pick<User, 'id' | 'email'>> }): Promise<{ rows: Row[]; read: boolean }> {
  const db = getFirebaseDb()
  const lookup = inviteEmailOrgLookupConstraints(input.organizationId, input.email)
  const [found, organization] = await Promise.all([
    getDocsFromServer(
      query(collection(db, 'users'), where('email', '==', lookup.email), where('organizationId', '==', lookup.organizationId))
    ),
    getDocFromServer(doc(db, 'organizations', lookup.organizationId)),
  ])
  const accounts: Row[] = found.docs.map((row) => ({ id: row.id, data: row.data() as Record<string, unknown> }))
  const otherEmails = new Set(input.roster.filter((user) => user.email.trim().toLowerCase() !== lookup.email).map((user) => user.id))
  const members = Object.keys((organization.data()?.members as Record<string, unknown> | undefined) ?? {})
  const unread = members.filter((id) => !otherEmails.has(id) && !accounts.some((row) => row.id === id))
  const answers = await Promise.all(unread.map(readUser))
  for (const row of answers) {
    if (row && row !== 'refused' && String(row.data.email ?? '').trim().toLowerCase() === lookup.email) accounts.push(row)
  }
  return { rows: accounts, read: !answers.includes('refused') }
}

/** The invitation to send: the open one, else a new one. Throws the words to show when neither can go out. */
async function invitationToSend(input: ResendInput): Promise<{ id: string; role: 'admin' | 'manager' | 'operative'; firstName: string }> {
  const email = input.person.email.trim()
  const invitations = await readInvitations({ organizationId: input.organizationId, email, actor: input.actor })
  const open = pickOpenInvitation(invitations.rows)
  if (open) return open
  const [person, accounts] = await Promise.all([
    readUser(input.person.id),
    readAccounts({ organizationId: input.organizationId, email, roster: input.roster }),
  ])
  const plan = resendInvitationPlan({
    invitations: invitations.rows,
    seesAll: !actorListsOwnInvitationsOnly(input.actor),
    everythingRead: invitations.read && accounts.read,
    // The rules refuse the pending person's document only when it is gone.
    person: person === 'refused' ? null : person,
    accounts: accounts.rows,
    organizationId: input.organizationId,
    invitedBy: auth?.currentUser?.uid || input.actor?.id || '',
    createdAt: Timestamp.now(),
  })
  if (plan.action === 'refuse') throw new Error(plan.message)
  if (plan.action === 'resend') return plan.invitation
  const { createdAt, ...sent } = plan.fields
  const saved = await saveNewRecord({
    form: `resend|${input.organizationId}|${email.toLowerCase()}`,
    collectionPath: 'invitations',
    sent,
    extra: { createdAt },
  })
  const problem = newInvitationMessage(saved.outcome)
  if (problem) throw new Error(problem)
  const made = pickOpenInvitation([{ id: saved.id, data: saved.stored ?? sent }])
  // Used in the meantime: they have signed up.
  if (!made) throw new Error(RESEND_INVITATION_REFUSALS.joined)
  return made
}

type ResendInput = {
  organizationId: string
  organizationName: string
  person: Pick<User, 'id' | 'email' | 'firstName'>
  actor: User | null | undefined
  /** The company's people as this page has them, every document (not one row per email). */
  roster: ReadonlyArray<Pick<User, 'id' | 'email'>>
}

/** Sends the person's open invitation again, or a new one when there is none. Throws the words to show when it did not. */
export async function resendInvitationEmail(input: ResendInput): Promise<void> {
  if (!input.organizationId || !input.person.email.trim()) throw new Error(RESEND_INVITATION_REFUSALS.invalid)
  const invitation = await invitationToSend(input)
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
