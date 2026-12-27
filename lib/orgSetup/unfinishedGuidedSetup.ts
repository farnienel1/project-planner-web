'use client'

/**
 * What was typed at sign-up is made on the page after payment. A founder who closed that page first finds it made when an
 * admin opens the dashboard: quietly, once a page load, and only for a company that is paid for or on trial. Before that
 * the set-up is still open, and its answers can change.
 */
import { captureOrganizationContext, organizationContextStillCurrent } from '@/lib/canonical'
import { parseFirestoreDate } from '@/lib/firebase/firestoreUtils'
import { hasAdminAccess } from '@/lib/navigation/menuPermissions'
import { organizationIdsMatch } from '@/lib/orgMembership/webActiveOrg'
import { madeCompanyIsRunning } from '@/lib/orgSetup/pendingOrganizationReuse'
import { useAuthStore } from '@/lib/stores/authStore'
import { useOrganizationDocumentStore } from '@/lib/stores/organizationDocumentStore'

/** Companies made before this repair (27 Dec 2026) have worked without those rows since: nothing appears there now. */
const MADE_SINCE_MS = Date.UTC(2026, 11, 27)
const tried = new Set<string>()

/** The open company whose sign-up answers are still waiting, and who can save them now; null when there is nothing to do. */
export function guidedSetupToFinish(): { organizationId: string; adminUserId: string } | null {
  const { user, firebaseUser, organization } = useAuthStore.getState()
  const { organizationId: documentOf, data } = useOrganizationDocumentStore.getState()
  const organizationId = organization?.id
  if (!user || !firebaseUser?.uid || !organizationId || !hasAdminAccess(user)) return null
  if (!data?.guidedSetupDraft || data.guidedSetupPersistedAt || !organizationIdsMatch(documentOf, organizationId)) return null
  if ((parseFirestoreDate(data.createdAt)?.getTime() ?? 0) < MADE_SINCE_MS) return null
  if (tried.has(organizationId) || !madeCompanyIsRunning(data, String(data.creatorUserId || ''))) return null
  return { organizationId, adminUserId: firebaseUser.uid }
}

type Save = (organizationId: string, adminUserId: string) => Promise<unknown>
const saveAnswers: Save = async (organizationId, adminUserId) => {
  const captured = captureOrganizationContext()
  // Loaded only when there is something to save: nearly every visit has nothing.
  const { persistGuidedSetupDraftIfNeeded } = await import('@/lib/orgSetup/persistGuidedSetup')
  if (!organizationContextStillCurrent(organizationId, captured)) return
  await persistGuidedSetupDraftIfNeeded(organizationId, adminUserId)
}

export function installUnfinishedGuidedSetup(save: Save = saveAnswers): () => void {
  const look = () => {
    const next = guidedSetupToFinish()
    if (!next) return
    tried.add(next.organizationId)
    save(next.organizationId, next.adminUserId).catch((error: unknown) => {
      // The answers stay on the company: the next page load goes on where this one stopped.
      console.warn('[guidedSetup] not finished', error instanceof Error ? error.message : 'unknown')
    })
  }
  const stops = [useAuthStore.subscribe(look), useOrganizationDocumentStore.subscribe(look)]
  look()
  return () => {
    for (const stop of stops) stop()
  }
}
