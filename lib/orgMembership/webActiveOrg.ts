import type { User, UserPermissions, UserRole } from '@/types'
import { UserRole as Role } from '@/types'
import { withTimeout } from '@/lib/client/withTimeout'
import { membershipPermissions } from '@/lib/orgMembership/orgRoleFlags'
import { activeOrganizationIdentity } from '@/lib/staff/activeOrganizationIdentity'
import { withDetailsHere } from '@/lib/staff/memberDetailsHere'
import { membershipTogglesHeld } from '@/lib/staff/rosterLevel'
import {
  chooseSessionOrganization,
  isSuperAdminHere,
  organizationIdsMatch,
  organizationSelfManageFlags,
  ownCompanyIsAnother,
  provisionalOrganizationId,
  webSessionOrganizationStorageKey,
  type OrgAccessProbe,
} from '@/lib/canonical'

export { organizationIdsMatch, type OrgAccessProbe }

/** The company this browser last opened. iOS keeps its own choice in `cached_organizationId`. */
export function readWebActiveOrg(userId: string): string | null {
  const key = webSessionOrganizationStorageKey(userId)
  if (!key) return null
  // A browser that blocks site data throws as soon as its storage is asked for, so even that stands inside the try.
  try {
    if (typeof localStorage === 'undefined') return null
    const value = localStorage.getItem(key)?.trim()
    return value || null
  } catch {
    return null
  }
}

export function writeWebActiveOrg(userId: string, organizationId: string): void {
  const key = webSessionOrganizationStorageKey(userId)
  if (!key || !organizationId) return
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(key, organizationId)
  } catch {
    /* This page still uses the organisation it already loaded. */
  }
}

/** Account delete, and a remembered company they are not in (`openCompanyAgain`). Same-user sign-out must keep this key. */
export function clearWebActiveOrg(userId: string): void {
  const key = webSessionOrganizationStorageKey(userId)
  if (!key) return
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.removeItem(key)
  } catch {
    /* private mode */
  }
}

/** One membership probe. A slow read must not hold the dashboard splash. */
export const SESSION_ORG_PROBE_MS = 2_500

/**
 * The company to open before membership reads finish.
 * Explicit switch, then the company this browser remembers, then the user document.
 */
export function provisionalWebOrganizationId(input: {
  explicitOrganizationId?: string | null
  rememberedOrganizationId?: string | null
  documentOrganizationId?: string | null
}): string {
  return provisionalOrganizationId(input)
}

/**
 * Ask each company at the same time. A read that does not finish is `unknown`
 * from `unknown()`, which keeps the company the browser already chose.
 */
export async function probeSessionOrganizations<T>(
  organizationIds: readonly (string | null | undefined)[],
  read: (organizationId: string) => Promise<T>,
  unknown: () => T,
  timeoutMs = SESSION_ORG_PROBE_MS
): Promise<Map<string, T>> {
  const unique: string[] = []
  for (const value of organizationIds) {
    const organizationId = String(value || '').trim()
    if (!organizationId) continue
    if (unique.some((existing) => organizationIdsMatch(existing, organizationId))) continue
    unique.push(organizationId)
  }

  const rows = await Promise.all(
    unique.map(async (organizationId) => {
      const pending = read(organizationId).catch(() => unknown())
      try {
        const value = await withTimeout(pending, timeoutMs, 'Organisation membership check timed out')
        return [organizationId, value] as const
      } catch {
        return [organizationId, unknown()] as const
      }
    })
  )
  return new Map(rows)
}

/**
 * Pick the company this browser should open.
 * An explicit switch or a remembered company wins over the company stored on
 * users/{uid}. A slow or failed read must not throw that choice away.
 * Only a definite "not a member" falls back to the user document.
 */
export function chooseWebSessionOrganization(input: {
  explicitOrganizationId?: string | null
  rememberedOrganizationId?: string | null
  documentOrganizationId?: string | null
  probes: ReadonlyMap<string, OrgAccessProbe> | Readonly<Record<string, OrgAccessProbe>>
}): { organizationId: string; persistOrganizationId: string | null } {
  return chooseSessionOrganization(input)
}

const deniedRememberedOrg = new Map<string, string>()

/** A confirmed "not a member" for the company this browser remembered. Cleared on the next allowed or unknown probe. */
export function noteRememberedOrgDenied(userId: string, organizationId: string): void {
  if (!userId || !organizationId) return
  deniedRememberedOrg.set(userId, organizationId)
}

export function clearRememberedOrgDenied(userId: string): void {
  if (userId) deniedRememberedOrg.delete(userId)
}

export function rememberedOrgWasDenied(userId: string, organizationId: string): boolean {
  const denied = deniedRememberedOrg.get(userId)
  return Boolean(denied && organizationIdsMatch(denied, organizationId))
}

/**
 * The company this browser should keep open.
 * Explicit switch, then pp.webActiveOrg, unless that company was confirmed denied.
 * Unknown, missing, and thrown probes stay on the remembered company.
 * This does not write users/{uid}.organizationId.
 */
export function applyRememberedWebOrganization(input: {
  userOrganizationId?: string | null
  rememberedOrganizationId?: string | null
  explicitOrganizationId?: string | null
  rememberedProbe?: OrgAccessProbe | null
}): string {
  const remembered = String(input.rememberedOrganizationId || '').trim()
  const probes = remembered ? { [remembered]: input.rememberedProbe ?? 'unknown' } : {}
  return chooseSessionOrganization({
    explicitOrganizationId: input.explicitOrganizationId,
    rememberedOrganizationId: remembered,
    documentOrganizationId: input.userOrganizationId,
    probes,
  }).organizationId
}

function roleFrom(value: unknown, fallback: UserRole): UserRole {
  const role = String(value || '')
  if (role === Role.ADMIN) return Role.ADMIN
  if (role === Role.MANAGER) return Role.MANAGER
  if (role === Role.OPERATIVE) return Role.OPERATIVE
  if (role === Role.BASIC || role === Role.VIEWER) return Role.BASIC
  return fallback
}

/** The creator of `organizationId` when it is the open organisation the live listener knows (1.30.2), else null. */
function openOrganizationCreator(organizationId: string): string | null {
  const identity = activeOrganizationIdentity()
  return identity && organizationIdsMatch(identity.organizationId, organizationId) ? identity.creatorUserId : null
}

function staffPermissions(role: UserRole): UserPermissions {
  const operative = role === Role.OPERATIVE
  const admin = role === Role.ADMIN
  const manager = role === Role.MANAGER
  return {
    adminAccess: admin,
    manager: admin || manager,
    operatives: admin,
    skills: false,
    qualifications: admin,
    materials: admin || manager || !operative,
    projects: admin,
    smallWorks: admin,
    operativeMode: operative,
    siteAudit: !operative,
    subContractors: admin,
    wholesalersOrderHistory: admin || manager,
    annualLeaveSelfBook: false,
    weeklyReports: admin,
    dailyOverview: admin || manager || !operative,
  }
}

/** The person's role in a company by its own document: its list of members, else admin for its creator; null for neither. */
export function memberRoleHere(data: Record<string, unknown> | null | undefined, userId: string): string | null {
  const members = (data?.members as Record<string, unknown> | undefined) ?? {}
  const key = Object.keys(members).find((id) => id.trim() === userId)
  if (key != null && members[key] != null) return String(members[key])
  return userId && String(data?.creatorUserId || '').trim() === userId ? Role.ADMIN : null
}

function roleToken(value: unknown): string {
  return String(value || '').trim().toLowerCase()
}

function isAdminRole(value: unknown): boolean {
  return roleToken(value).includes('admin')
}

/**
 * Rights for a different company come from that company's membership.
 * When this browser is in the company on the user document, that document is the profile.
 */
export function applyDeviceOrgMembership(
  user: User,
  documentOrganizationId: string,
  activeOrganizationId: string,
  membership: Record<string, unknown> | null,
  listedRole?: string | null
): User {
  const here = deviceOrgMembership(user, documentOrganizationId, activeOrganizationId, membership, listedRole)
  // §11, §14: their mobile number, photo, trade, leave settings and Timesheets are this company's, never the account's.
  return here === user ? user : withDetailsHere(withSuperAdminHere(here, openOrganizationCreator(here.organizationId)), here.organizationId)
}

/**
 * Whether the Super Admin mark on somebody's account counts in the open company: in their own company it does; in another
 * only for that company's creator, and not before the creator is known (`isSuperAdminHere`).
 */
function superAdminMarkHere(user: User, organizationId: string, documentOrganizationId: string): boolean {
  if (user.isSuperAdmin !== true) return false
  if (!ownCompanyIsAnother({ organizationId, homeOrganizationId: user.homeOrganizationId ?? documentOrganizationId })) return true
  const creatorHere = openOrganizationCreator(organizationId)
  return creatorHere != null && organizationIdsMatch(creatorHere, user.id)
}

function deviceOrgMembership(
  user: User,
  documentOrganizationId: string,
  activeOrganizationId: string,
  membership: Record<string, unknown> | null,
  listedRole?: string | null
): User {
  const organizationId = activeOrganizationId || documentOrganizationId
  if (!organizationId) return user
  // iOS loadDeviceSessionProfile: the shared user document is this company's profile.
  // A membership stub (often just members-map role "admin") must not replace it.
  if (organizationIdsMatch(organizationId, documentOrganizationId)) {
    return user
  }
  if (!membership) {
    // The membership read has not arrived. Keep this person's rights and only
    // change the open company. A later read applies the real role.
    if (!String(listedRole || '').trim()) {
      // Rulebook 1.30.2 (`organizationSelfManageFlags`): the self-manage toggles here come from this company's
      // membership only, never the home company's users document — off until the membership read arrives.
      const here = organizationSelfManageFlags({ organizationId, userId: user.id, membership: null, creatorUserId: openOrganizationCreator(organizationId) })
      return {
        ...user,
        organizationId,
        homeOrganizationId: user.homeOrganizationId ?? documentOrganizationId,
        permissions: {
          ...user.permissions,
          annualLeaveSelfBook: here.annualLeaveSelfBook,
          timesheetSelfSign: here.timesheetSelfSign,
        },
      }
    }
    const listed = roleFrom(listedRole, Role.BASIC)
    // Without a membership there is no active flag here; the one on the account is their own company's.
    const isActive = ownCompanyIsAnother({ organizationId, homeOrganizationId: documentOrganizationId }) ? true : user.isActive
    const adminHere = listed === Role.ADMIN || (user.isSuperAdmin === true && !listedRole)
    if (adminHere) {
      return {
        ...user,
        organizationId,
        homeOrganizationId: user.homeOrganizationId ?? documentOrganizationId,
        role: Role.ADMIN,
        isSuperAdmin: superAdminMarkHere(user, organizationId, documentOrganizationId),
        isActive,
        permissions: staffPermissions(Role.ADMIN),
      }
    }
    return {
      ...user,
      organizationId,
      homeOrganizationId: user.homeOrganizationId ?? documentOrganizationId,
      role: listed,
      isSuperAdmin: false,
      isActive,
      permissions: staffPermissions(listed),
    }
  }

  const membershipRole = membership.role || listedRole
  // `accountActive` is no toggle: a role that was turned off and on again still gives all of its rights.
  const stub = Object.keys(membershipTogglesHeld(membership)).length === 0
  // 1.191.0: a role and nothing else is the level here (`organizationLevelFor`), also for a Super Admin of their own company;
  // this company's creator stays an admin (before the creator is known, whoever its list has as an admin).
  // An account that stores this company as a path is in its own company: as before.
  const elsewhere = ownCompanyIsAnother({ organizationId, homeOrganizationId: user.homeOrganizationId ?? documentOrganizationId })
  const creatorHere = openOrganizationCreator(organizationId)
  const markHere = superAdminMarkHere(user, organizationId, documentOrganizationId)
  const adminByMark =
    user.isSuperAdmin === true &&
    (!elsewhere || (creatorHere ? organizationIdsMatch(creatorHere, user.id) : isAdminRole(listedRole)))
  if (stub && (isAdminRole(membershipRole) || adminByMark)) {
    return {
      ...user,
      organizationId,
      homeOrganizationId: user.homeOrganizationId ?? documentOrganizationId,
      role: Role.ADMIN,
      isSuperAdmin: markHere || (!elsewhere && membership.isSuperAdmin === true),
      isActive: membership.accountActive !== false,
      permissions: staffPermissions(Role.ADMIN),
    }
  }

  const permissions = membershipPermissions(membership)
  const isSuperAdmin =
    (!elsewhere && membership.isSuperAdmin === true) ||
    (markHere && (isAdminRole(membershipRole) || permissions.adminAccess))
  const keepsAdmin = isSuperAdmin || permissions.adminAccess || isAdminRole(membershipRole)
  const operativeMode = permissions.operativeMode && !keepsAdmin
  const role = keepsAdmin
    ? Role.ADMIN
    : operativeMode
      ? Role.OPERATIVE
      : permissions.manager
        ? Role.MANAGER
        : // A word that is no level reads as the list here says, never as the level in their own company.
          roleFrom(membership.role, elsewhere ? roleFrom(listedRole, Role.BASIC) : user.role)

  return {
    ...user,
    organizationId,
    homeOrganizationId: user.homeOrganizationId ?? documentOrganizationId,
    role,
    isSuperAdmin,
    isActive: membership.accountActive !== false,
    permissions: {
      ...permissions,
      operativeMode,
      adminAccess: operativeMode ? false : permissions.adminAccess || isSuperAdmin,
      manager: operativeMode ? false : permissions.manager,
      skills: false,
      materials: operativeMode ? permissions.materials : true,
      siteAudit: operativeMode ? permissions.siteAudit : true,
    },
  }
}

/**
 * Rulebook 1.191.0 §11 (`isSuperAdminHere`): in a company that is not the one on their account the signed-in person is
 * Super Admin only as its creator. The mark on their account is their own company's: somebody who passed this company on,
 * and a Super Admin elsewhere who was invited here, is an admin here. Until the creator is known nothing is taken away; the
 * auth store and the company's live document ask again once it is.
 */
export function withSuperAdminHere(user: User, creatorUserId: string | null | undefined): User {
  if (!creatorUserId || !user.homeOrganizationId || !ownCompanyIsAnother({ organizationId: user.organizationId, homeOrganizationId: user.homeOrganizationId })) return user
  const admin = user.role === Role.ADMIN || user.permissions.adminAccess
  const isSuperAdmin = admin && isSuperAdminHere({ organizationId: user.organizationId, creatorUserId, person: { id: user.id, homeOrganizationId: user.homeOrganizationId } })
  return user.isSuperAdmin === isSuperAdmin ? user : { ...user, isSuperAdmin }
}

/** The session user while the open company is still being read; their home company stays the one on the user document. */
export function provisionalSessionUser(
  user: User,
  documentOrganizationId: string,
  provisionalOrganizationId: string | null | undefined
): User {
  if (!provisionalOrganizationId || organizationIdsMatch(provisionalOrganizationId, documentOrganizationId)) return user
  return {
    ...user,
    organizationId: provisionalOrganizationId,
    homeOrganizationId: user.homeOrganizationId ?? documentOrganizationId,
  }
}

/**
 * Apply a finished membership read. A slow or failed read keeps the admin menu
 * and the company already chosen; only a real membership may narrow it.
 */
export function sessionUserForOrganizationProbe(
  user: User,
  documentOrganizationId: string,
  session: {
    organizationId: string
    membership: Record<string, unknown> | null
    listedRole?: string | null
    probe: OrgAccessProbe
  }
): User {
  const organizationId = String(session.organizationId || '').trim()
  if (!organizationId) return user
  const unconfirmedElsewhere =
    session.probe === 'unknown' &&
    !session.membership &&
    !session.listedRole &&
    !organizationIdsMatch(organizationId, documentOrganizationId)
  if (unconfirmedElsewhere) {
    // Rulebook 1.30.2: no self-manage toggle from the home company while this company is unconfirmed.
    const creator = openOrganizationCreator(organizationId)
    const here = organizationSelfManageFlags({ organizationId, userId: user.id, membership: null, creatorUserId: creator })
    return withSuperAdminHere(
      {
        ...user,
        organizationId,
        homeOrganizationId: user.homeOrganizationId ?? documentOrganizationId,
        permissions: { ...user.permissions, annualLeaveSelfBook: here.annualLeaveSelfBook, timesheetSelfSign: here.timesheetSelfSign },
      },
      creator
    )
  }
  return applyDeviceOrgMembership(
    user,
    documentOrganizationId,
    organizationId,
    session.membership,
    session.listedRole
  )
}
