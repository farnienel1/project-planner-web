import { NextRequest } from 'next/server'
import { apiObject, apiText, readApiBody } from '@/lib/security/apiBody'
import { FirestoreChangedMeanwhileError, bearerToken, firestoreGet, restFieldsToPlain } from '@/lib/owner/firestoreRest'
import { enforceRateLimit, isFirebaseUser, jsonError } from '@/lib/security/apiGuard'
import { parseOrganizationId } from '@/lib/security/requireOrgAccess'
import { requireOwner } from '@/lib/owner/requireOwner'
import { clearOwnerDirectoryCache } from '@/lib/owner/directoryServer'
import { OWNER_AUDIT_UNAVAILABLE_MESSAGE, beginOwnerAudit, type OwnerAuditRun } from '@/lib/owner/ownerAudit'
import { ORGANIZATION_RESTORED_MESSAGE, canRestoreOrganization } from '@/lib/canonical/organizationDeletion'
import { OrganizationBeingErasedError, restoreOrganizationDocument, resumeSubscription } from '@/lib/organizationDeletion/server'

export const runtime = 'nodejs'

/**
 * Rulebook §11 / §20 (`canRestoreOrganization`): a company deleted with its last member's account is scheduled with
 * `restoreBy: 'platform_owner'`, so only the platform owner may restore it — and the owner never sees the locked
 * screen that carries the super admin's Restore. This owner-only route removes `deletion` with the owner's token (the
 * security rules let the platform owner write the organisation document), resumes the subscription when it is still
 * in its period, and writes an audit row. Nothing is restored from the moment the daily eraser begins
 * (`restoreOrganizationDocument`).
 */
export async function POST(request: NextRequest) {
  const limited = enforceRateLimit(request, 'owner-restore-org', 10, 10 * 60 * 1000)
  if (limited) return limited
  const owner = await requireOwner(request)
  if (!isFirebaseUser(owner)) return owner
  const body = await readApiBody(request, apiObject({ orgId: apiText(128) }))
  if (!body.ok) return body.response
  const organizationId = parseOrganizationId(body.value.orgId)
  if (!organizationId) return jsonError('orgId is required', 400)

  const token = bearerToken(request)
  const orgDoc = await firestoreGet(token, `organizations/${organizationId}`).catch(() => null)
  if (!orgDoc) return jsonError('Organisation not found', 404)
  const org = { id: organizationId, ...restFieldsToPlain(orgDoc.fields) }
  if (!canRestoreOrganization({ org, viewerIsPlatformOwner: true })) {
    return jsonError('This organisation is not scheduled for deletion, so there is nothing to restore.', 409)
  }
  let audit: OwnerAuditRun
  try {
    audit = await beginOwnerAudit(request, owner.uid, {
      action: 'ownerRestoreOrganisation',
      targetOrgId: organizationId,
      before: { deletion: 'scheduled' },
      after: { deletion: 'removed' },
    })
  } catch {
    return jsonError(OWNER_AUDIT_UNAVAILABLE_MESSAGE, 502)
  }
  try {
    await restoreOrganizationDocument(token, organizationId, owner.uid)
  } catch (error) {
    console.error('[owner/restore-organisation]', error)
    await audit.fail(error)
    if (error instanceof OrganizationBeingErasedError || error instanceof FirestoreChangedMeanwhileError) return jsonError(error.message, 409)
    return jsonError('Could not restore the organisation.', 502)
  }
  clearOwnerDirectoryCache()
  const stripe = await resumeSubscription(org)
  await audit.complete({ deletion: 'removed', stripe })
  return Response.json(
    { ok: true, message: ORGANIZATION_RESTORED_MESSAGE, stripe, requestId: audit.requestId },
    { headers: { 'Cache-Control': 'no-store' } }
  )
}
