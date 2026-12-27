import { NextRequest, NextResponse } from 'next/server'
import {
  isFirebaseUser,
  jsonError,
  requireFirebaseUser,
  type FirebaseAuthUser,
} from '@/lib/security/apiGuard'
import { bearerToken, firestoreGet, restFieldsToPlain } from '@/lib/owner/firestoreRest'
import { clampString, isValidUuid } from '@/lib/security/validation'
import { authClaimsForPerson, parseAuthClaims } from '@/lib/canonical'

export type OrgAccessLevel = 'member' | 'staff' | 'admin'

export type OrgMemberRole = 'admin' | 'manager' | 'operative' | 'member' | 'none'

export type OrgMembership = {
  role: OrgMemberRole
  isCreator: boolean
}

function asMemberRole(value: unknown): OrgMemberRole {
  if (value === 'admin' || value === 'manager' || value === 'operative') return value
  return 'none'
}

/**
 * The company's own list (`members`) and its creator, and nothing else. Only the two-factor grant for a new company
 * asks this (`grant-setup`); whether somebody may use a server step is `membershipFromDocuments`.
 */
export function membershipFromOrgFields(orgPlain: Record<string, unknown>, uid: string): OrgMembership {
  const members =
    orgPlain.members && typeof orgPlain.members === 'object'
      ? (orgPlain.members as Record<string, unknown>)
      : {}
  const creator = typeof orgPlain.creatorUserId === 'string' ? orgPlain.creatorUserId.trim() : ''
  return {
    role: asMemberRole(members[uid]),
    isCreator: creator.length > 0 && creator === uid,
  }
}

/**
 * What a person may do in a company, by the rule the security rules use (rulebook §16 `authClaimsForPerson`): their own
 * company by their account, which is all somebody who joined by an invitation has (they are not on the company's
 * `members` list), another company by that list, the creator always; nobody the company switched off.
 */
export function membershipFromDocuments(input: {
  uid: string
  organizationId: string
  organization: Record<string, unknown>
  user: Record<string, unknown> | null
  membership: Record<string, unknown> | null
}): OrgMembership {
  const { claims } = authClaimsForPerson({
    uid: input.uid,
    user: input.user,
    organizations: { [input.organizationId]: input.organization },
    memberships: { [input.organizationId]: input.membership },
  })
  const here = parseAuthClaims(claims)?.organizations[input.organizationId.toLowerCase()]
  if (!here?.access) return { role: 'none', isCreator: false }
  // An old account that names no level keeps the one on the company's list.
  const role = [here.role, here.listedRole].find((value) => value === 'admin' || value === 'manager' || value === 'operative')
  return { role: role ?? 'member', isCreator: here.creator }
}

export function membershipAllows(membership: OrgMembership, level: OrgAccessLevel): boolean {
  if (membership.isCreator) return true
  if (level === 'member') return membership.role !== 'none'
  if (level === 'staff') return membership.role === 'admin' || membership.role === 'manager'
  return membership.role === 'admin'
}

export function timestampMs(value: unknown): number | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.getTime()
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Date.parse(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

export function parseOrganizationId(value: unknown): string | null {
  const organizationId = clampString(value, 80)
  if (!organizationId || !isValidUuid(organizationId)) return null
  return organizationId
}

export async function requireOrgAccessForUser(
  request: NextRequest,
  user: FirebaseAuthUser,
  organizationId: string | null | undefined,
  level: OrgAccessLevel
): Promise<{ ok: true; membership: OrgMembership; organizationId: string } | { ok: false; response: NextResponse }> {
  const id = parseOrganizationId(organizationId)
  if (!id) return { ok: false, response: jsonError('organisation is required', 400) }

  const token = bearerToken(request)
  if (!token) return { ok: false, response: jsonError('Sign in required', 401) }

  try {
    const [orgDoc, userDoc, membershipDoc] = await Promise.all([
      firestoreGet(token, `organizations/${id}`),
      firestoreGet(token, `users/${user.uid}`),
      firestoreGet(token, `users/${user.uid}/orgMemberships/${id}`),
    ])
    if (!orgDoc) return { ok: false, response: jsonError('Organisation not found', 404) }
    const membership = membershipFromDocuments({
      uid: user.uid,
      organizationId: id,
      organization: restFieldsToPlain(orgDoc.fields),
      user: userDoc ? restFieldsToPlain(userDoc.fields) : null,
      membership: membershipDoc ? restFieldsToPlain(membershipDoc.fields) : null,
    })
    if (!membershipAllows(membership, level)) {
      return { ok: false, response: jsonError('You do not have access to that organisation', 403) }
    }
    return { ok: true, membership, organizationId: id }
  } catch {
    return { ok: false, response: jsonError('Organisation not found', 404) }
  }
}

export async function requireOrgAccess(
  request: NextRequest,
  organizationId: string | null | undefined,
  level: OrgAccessLevel
): Promise<
  | { ok: true; user: FirebaseAuthUser; membership: OrgMembership; organizationId: string }
  | { ok: false; response: NextResponse }
> {
  const user = await requireFirebaseUser(request)
  if (!isFirebaseUser(user)) return { ok: false, response: user }
  const access = await requireOrgAccessForUser(request, user, organizationId, level)
  if (!access.ok) return access
  return { ok: true, user, membership: access.membership, organizationId: access.organizationId }
}
