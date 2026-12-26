import { NextRequest } from 'next/server'
import { FirestoreChangedMeanwhileError, bearerToken } from '@/lib/owner/firestoreRest'
import { enforceRateLimit, isFirebaseUser, jsonError, readJsonBody, requireFirebaseUser } from '@/lib/security/apiGuard'
import { parseOrganizationId } from '@/lib/security/requireOrgAccess'
import { ORGANIZATION_RESTORED_MESSAGE, canRestoreOrganization, isOrganizationSuperAdmin } from '@/lib/canonical/organizationDeletion'
import { isPlatformOwnerEmail } from '@/lib/platform/owner'
import { readOrganizationAndViewer } from '@/lib/organizationDeletion/viewer'
import {
  OrganizationBeingErasedError,
  organizationErasureBegun,
  restoreOrganizationDocument,
  resumeSubscription,
} from '@/lib/organizationDeletion/server'

export const runtime = 'nodejs'

const STRIPE_RESTORE_NOTES = {
  resumed: 'The subscription carries on as before.',
  no_subscription: '',
  ended: 'The subscription has ended. Start a new one in Settings → Billing.',
  failed: 'The subscription could not be resumed automatically. Open Manage billing to keep it going.',
} as const

/**
 * Rulebook 1.15.0 §20 (`canRestoreOrganization`): the super admin removes `deletion` with their own token, so the
 * security rules decide (`orgRootSuperAdminRestore`); then the Stripe subscription is resumed when it is still in its
 * period (`cancel_at_period_end` false). Refused from the moment the daily eraser begins (`restoreOrganizationDocument`).
 */
export async function POST(request: NextRequest) {
  const limited = enforceRateLimit(request, 'organization-restore', 10, 15 * 60 * 1000)
  if (limited) return limited
  const user = await requireFirebaseUser(request)
  if (!isFirebaseUser(user)) return user
  const body = await readJsonBody<{ organizationId?: string }>(request)
  if (!body.ok) return body.response
  const organizationId = parseOrganizationId(body.value.organizationId)
  if (!organizationId) return jsonError('organisation is required', 400)

  const token = bearerToken(request)
  const read = await readOrganizationAndViewer(token, organizationId, user.uid)
  if (!read) return jsonError('Organisation not found', 404)
  const owner = user.emailVerified && isPlatformOwnerEmail(user.email)
  if (!canRestoreOrganization({ org: read.org, viewer: read.viewer as never, viewerIsPlatformOwner: owner })) {
    // The eraser takes the right to restore away as it begins; the super admin is told that, not that they are not one.
    const superAdmin = isOrganizationSuperAdmin(read.viewer as never, { id: organizationId, creatorUserId: read.org.creatorUserId })
    if (superAdmin && (await organizationErasureBegun(organizationId).catch(() => false))) {
      return jsonError(new OrganizationBeingErasedError().message, 409)
    }
    return jsonError('Only the super admin can restore this organisation.', 403)
  }
  try {
    await restoreOrganizationDocument(token, organizationId, user.uid)
  } catch (error) {
    if (error instanceof OrganizationBeingErasedError || error instanceof FirestoreChangedMeanwhileError) return jsonError(error.message, 409)
    console.error('[organization/restore]', error)
    return jsonError('Could not restore the organisation.', 403)
  }
  const stripe = await resumeSubscription(read.org)
  return Response.json(
    { ok: true, message: ORGANIZATION_RESTORED_MESSAGE, stripe, stripeNote: STRIPE_RESTORE_NOTES[stripe] },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}
