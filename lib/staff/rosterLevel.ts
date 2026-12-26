import { organizationLevelFor } from '@/lib/canonical/orgRoster'
import { effectivePermissions } from '@/lib/canonical/permissionLevels'
import { UserRole, type User } from '@/types'

/** A company's own list of its people: `members` and `creatorUserId` of `organizations/{organizationId}`. */
export type CompanyMemberList = { organizationId: string; members: Record<string, unknown>; creatorUserId: string }

export function companyMemberList(organizationId: string, data: Record<string, unknown> | null | undefined): CompanyMemberList {
  const members = data?.members
  return {
    organizationId,
    members: members && typeof members === 'object' ? (members as Record<string, unknown>) : {},
    creatorUserId: typeof data?.creatorUserId === 'string' ? data.creatorUserId.trim() : '',
  }
}

/**
 * Rulebook 1.11.0 `organizationLevelFor`: somebody on this company's list whose users document names another company, or
 * no company, gets their level HERE from that list (the creator is super admin), never from the flags on their account.
 * `stored` is the users document as it is stored. Anybody the list does not name is returned as they are.
 */
export function withCompanyLevel(user: User, stored: Record<string, unknown>, list: CompanyMemberList | null | undefined): User {
  if (!list || !(Object.prototype.hasOwnProperty.call(list.members, user.id) || list.creatorUserId === user.id)) return user
  const level = organizationLevelFor({
    organizationId: list.organizationId,
    userId: user.id,
    user: stored,
    membersRole: list.members[user.id],
    creatorUserId: list.creatorUserId,
  })
  if (level.source === 'users') return user
  const permissions = effectivePermissions({ role: level.level, isSuperAdmin: level.isSuperAdmin }, level.level)
  const role = level.level === 'admin' ? UserRole.ADMIN : level.level === 'operative' ? UserRole.OPERATIVE : UserRole.MANAGER
  return { ...user, role, isSuperAdmin: level.isSuperAdmin, permissions: { ...user.permissions, ...permissions } }
}
