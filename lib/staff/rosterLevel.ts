import { ORG_MEMBERSHIP_PERMISSION_KEYS, type OrgMembershipPermissionKey } from '@/lib/canonical/orgMembership'
import { levelFromRole, organizationLevelFor, type OrgRosterLevel } from '@/lib/canonical/orgRoster'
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

/**
 * Whether the list of people is to be read again after a change on the company's own list: somebody joined or left, the
 * level changed of somebody whose account is not this company's, or Super Admin was passed on. `own` are the ids of the
 * accounts that name this company: their own document says their level, and that one is live.
 */
export function companyListNeedsRoster(before: CompanyMemberList, after: CompanyMemberList, own: ReadonlySet<string>): boolean {
  if (before.organizationId !== after.organizationId) return false
  if (before.creatorUserId !== after.creatorUserId) return true
  return [...new Set([...Object.keys(before.members), ...Object.keys(after.members)])].some((id) => !own.has(id) && before.members[id] !== after.members[id])
}

/** The toggles a membership holds, in its map or beside it. */
export function membershipTogglesHeld(membership: Record<string, unknown>): Partial<Record<OrgMembershipPermissionKey, boolean>> {
  const nested = (membership.permissions && typeof membership.permissions === 'object' ? membership.permissions : {}) as Record<string, unknown>
  const held: Partial<Record<OrgMembershipPermissionKey, boolean>> = {}
  for (const key of ORG_MEMBERSHIP_PERMISSION_KEYS) {
    const value = typeof nested[key] === 'boolean' ? nested[key] : membership[key]
    if (typeof value === 'boolean') held[key] = value
  }
  return held
}

/**
 * The level of somebody whose own company is another one, by their membership here (`organizationLevelFor`). A membership
 * whose role names no level, and with no toggle that says one, reads as this company's own list has them, as their session
 * does (`applyDeviceOrgMembership`): an admin on the list is one on Edit user too.
 */
export function membershipLevel(
  userId: string,
  stored: Record<string, unknown>,
  organizationId: string,
  list: CompanyMemberList | null | undefined,
  membership: Record<string, unknown>
): OrgRosterLevel {
  const listed = list?.members[userId]
  const held = membershipTogglesHeld(membership)
  // As in the session: with no role at all, an admin on the list is an admin whatever the toggles say.
  const says = held.adminAccess || membership.isSuperAdmin === true || ((membership.role || levelFromRole(listed) !== 'admin') && (held.operativeMode || held.manager))
  return organizationLevelFor({
    organizationId,
    userId,
    user: stored,
    membership: levelFromRole(membership.role) || says || !levelFromRole(listed) ? membership : { ...membership, role: listed },
    membersRole: listed,
    creatorUserId: list?.creatorUserId,
  })
}

/**
 * `withCompanyLevel` for one person whose membership here (`users/{id}/orgMemberships/{organizationId}`) was read: the level
 * and the toggles are the ones it holds (rulebook §14 `organizationLevelFor`), as the session of that person has them. A
 * toggle it does not hold reads by level (`effectivePermissions`). Without a membership, the company's own list decides.
 */
export function withMembershipLevel(
  user: User,
  stored: Record<string, unknown>,
  organizationId: string,
  list: CompanyMemberList | null | undefined,
  membership: Record<string, unknown> | null
): User {
  if (!membership) return withCompanyLevel(user, stored, list)
  const level = membershipLevel(user.id, stored, organizationId, list, membership)
  if (level.source === 'users') return user
  const toggles: Record<string, boolean> = membershipTogglesHeld(membership)
  const role = level.level === 'admin' ? UserRole.ADMIN : level.level === 'operative' ? UserRole.OPERATIVE : UserRole.MANAGER
  const permissions = effectivePermissions({ role: level.level, isSuperAdmin: level.isSuperAdmin, permissions: toggles }, level.level)
  // `storedPermissions` is what a change of user type keeps (`accountTypePermissions`): this company's toggles too.
  return { ...user, role, isSuperAdmin: level.isSuperAdmin, permissions: { ...user.permissions, ...permissions }, storedPermissions: toggles }
}
