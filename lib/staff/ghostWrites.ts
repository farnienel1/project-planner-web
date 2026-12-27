/**
 * Rulebook 1.34.0 §11: the web writes for ghost operatives. The rulebook builds every document
 * (`ghostCreateWrites`, `ghostUpgradeWrites`); this file only sends them, adds the server timestamps and tells the
 * admins (`operative_created`, company activity). No rule is decided here.
 */
import { deleteField, doc, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import { privatePayFor, securitySwitchesReady } from '@/lib/access/securitySwitches'
import {
  EMAIL_ALREADY_USED_MESSAGE,
  GHOST_CREATE_REFUSED_MESSAGE,
  GHOST_UPGRADE_REFUSAL_MESSAGES,
  canCreateGhost,
  ghostCreateError,
  ghostCreateWrites,
  ghostUpgradeRefusal,
  ghostUpgradeWrites,
  type GhostDraft,
  type GhostWrite,
} from '@/lib/canonical'
import { rulebookRoster } from '@/lib/staff/rulebookPeople'
import { INVITE_PAY_NOT_SAVED_NOTE, loadInviteClaimState } from '@/lib/orgSetup/inviteUserCore'
import { resolveInviteEmailClaim } from '@/lib/canonical/inviteEmailClaim'
import { confirmedWrite, type WaitingWrite } from '@/lib/works/watchWrite'
import type { User } from '@/types'

function withServerTimes(write: GhostWrite): Record<string, unknown> {
  const out: Record<string, unknown> = { ...write.fields }
  for (const key of write.serverTimestampFields) out[key] = serverTimestamp()
  return out
}

/**
 * Creates a ghost operative and returns its users id. Throws the rulebook's message when refused. `notSaved` says that
 * the ghost was added but their pay was not ('' when everything was saved).
 */
export async function createGhostOperative(input: {
  organizationId: string
  actor: User
  draft: GhostDraft
  roster: ReadonlyArray<User>
  /** Hears when the server has not answered the save yet, so the screen can say so. */
  onWaiting?: (state: WaitingWrite) => void
}): Promise<{ id: string; notSaved: string }> {
  if (!canCreateGhost(input.actor)) throw new Error(GHOST_CREATE_REFUSED_MESSAGE)
  const roster = rulebookRoster(input.roster)
  const refusal = ghostCreateError(input.draft, { roster: roster as never })
  if (refusal) throw new Error(refusal)
  await securitySwitchesReady()
  const ghostId = newUuid()
  const plan = ghostCreateWrites({
    organizationId: input.organizationId,
    ghostId,
    draft: input.draft,
    actorUserId: input.actor.id,
    platform: 'web',
    privatePay: privatePayFor(input.organizationId),
    roster: roster as never,
  })
  if (!plan) throw new Error('This ghost could not be saved.')
  const db = getFirebaseDb()
  let notSaved = ''
  const save = async () => {
    await setDoc(doc(db, plan.user.path), withServerTimes(plan.user))
    // The pay profile's rule checks the users document, so it follows it (as Add User's pay profile does).
    if (plan.payProfile) {
      await setDoc(doc(db, plan.payProfile.path), withServerTimes(plan.payProfile), { merge: true }).catch((error) => {
        console.warn('[ghostWrites] the pay was not saved', error)
        notSaved = INVITE_PAY_NOT_SAVED_NOTE
      })
    }
  }
  await confirmedWrite(save(), input.onWaiting)
  void (async () => {
    const { notifyOperativeCreated } = await import('@/lib/notifications/companyActivity')
    await notifyOperativeCreated({
      organizationId: input.organizationId,
      person: { id: ghostId, firstName: input.draft.firstName, surname: input.draft.surname },
      actor: input.actor,
      users: input.roster,
    })
  })().catch((error) => console.warn('[ghostWrites] operative_created notice skipped', error))
  return { id: ghostId, notSaved }
}

/**
 * "Give app access" (admins only): one batch — the ghost's email, the invitation and the email claim. The caller has
 * already checked the email is free in this organisation (`resolveInviteEmailClaim`, as Add User). Returns the
 * invitation id for the setup email.
 */
export async function giveGhostAppAccess(input: {
  organizationId: string
  viewer: User
  ghostId: string
  ghost: Record<string, unknown>
  email: string
}): Promise<string> {
  const refusal = ghostUpgradeRefusal(input.viewer as never, input.ghost, input.email)
  if (refusal) throw new Error(GHOST_UPGRADE_REFUSAL_MESSAGES[refusal])
  // The same email check as Add User (`resolveInviteEmailClaim`): a live claim or member on this email blocks it.
  const emailLower = input.email.trim().toLowerCase()
  const claim = await loadInviteClaimState(input.organizationId, emailLower)
  const decision = resolveInviteEmailClaim({ inviteEmail: emailLower, existingUsers: claim.existingUsers, emailPointer: claim.emailPointer })
  if (decision.action === 'block') throw new Error(EMAIL_ALREADY_USED_MESSAGE)
  const invitationId = newUuid()
  const plan = ghostUpgradeWrites({
    viewer: input.viewer as never,
    organizationId: input.organizationId,
    ghostId: input.ghostId,
    ghost: input.ghost,
    email: input.email,
    invitationId,
    invitedBy: input.viewer.id,
    now: serverTimestamp(),
    actorUserId: input.viewer.id,
    platform: 'web',
  })
  if (!plan) throw new Error('App access could not be given.')
  const db = getFirebaseDb()
  const batch = writeBatch(db)
  const userUpdate: Record<string, unknown> = { ...plan.user.set, updatedAt: serverTimestamp() }
  for (const key of plan.user.remove) userUpdate[key] = deleteField()
  batch.update(doc(db, plan.user.path), userUpdate)
  batch.set(doc(db, plan.invitation.path), plan.invitation.fields)
  batch.set(doc(db, plan.claim.path), plan.claim.fields)
  await batch.commit()
  return invitationId
}
