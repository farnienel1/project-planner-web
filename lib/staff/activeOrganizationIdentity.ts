/**
 * The open organisation's id and creator (rulebook §8, §16; 1.28.0), for the rulebook people helpers
 * (`rulebookPerson`) that decide who is this organisation's Super Admin (`isOrganizationSuperAdmin`) without being
 * handed the organisation. Set from the auth store's organisation and the live organisation listener. No Firebase
 * import, so pure modules and tests can use it; tests set it directly.
 */

import { isOrganizationSuperAdmin } from '@/lib/canonical/organizationDeletion'
import type { User } from '@/types'

export type ActiveOrganizationIdentity = { organizationId: string; creatorUserId: string | null }

let active: ActiveOrganizationIdentity | null = null

export function setActiveOrganizationIdentity(
  input: { organizationId?: string | null; creatorUserId?: string | null } | null | undefined
): void {
  const organizationId = typeof input?.organizationId === 'string' ? input.organizationId.trim() : ''
  if (!organizationId) {
    active = null
    return
  }
  const creator = typeof input?.creatorUserId === 'string' ? input.creatorUserId.trim() : ''
  active = { organizationId, creatorUserId: creator || null }
}

export function activeOrganizationIdentity(): ActiveOrganizationIdentity | null {
  return active
}

/**
 * Whether `user` is the Super Admin of the open organisation (`isOrganizationSuperAdmin`, the rules'
 * `callerIsSuperAdminOf`): its creator, or `isSuperAdmin` on a users document of that organisation. The users
 * document's organisation is `homeOrganizationId` (the signed-in user in another company), else their roster row's,
 * else their own. With no open organisation known, the stored flag.
 */
export function userIsOrganizationSuperAdmin(user: User, users: ReadonlyArray<User> = []): boolean {
  const identity = activeOrganizationIdentity()
  const row = users.find((member) => member && member.id === user.id)
  if (!identity) return user.isSuperAdmin === true
  return isOrganizationSuperAdmin(
    {
      id: user.id,
      isSuperAdmin: user.isSuperAdmin === true,
      organizationId: user.homeOrganizationId || row?.homeOrganizationId || row?.organizationId || user.organizationId,
    },
    { id: identity.organizationId, creatorUserId: identity.creatorUserId }
  )
}

/**
 * The signed-in person as the page rules (`navigationPages`, the Home tiles) read them: the open organisation's creator
 * counts as its Super Admin when no mark is stored on them either (point 73), as on the iPhone.
 */
export function withOrganizationSuperAdmin<T extends User | null | undefined>(user: T): T {
  return user && userIsOrganizationSuperAdmin(user) ? { ...user, organizationSuperAdmin: true } : user
}
