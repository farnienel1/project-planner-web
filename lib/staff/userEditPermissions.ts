import type { User } from '@/types'
import { canManageOperativesOnly, canManageUsers } from '@/lib/navigation/menuPermissions'
import { canViewOperatives, isVisitingOperativesManager } from '@/lib/permissions'
import { ownCompanyIsAnother } from '@/lib/canonical/orgLineManagers'
import { isSuperAdminHere } from '@/lib/canonical/orgRoster'
import { editUserAccess } from '@/lib/canonical/userForms'
import { activeOrganizationIdentity } from '@/lib/staff/activeOrganizationIdentity'
import { webWriterManagesOperative } from '@/lib/staff/memberNameOverlay'

/** The organisation id a stored `organizationId` names: an id, or a path ending `organizations/{id}` (rules `orgIdsMatch`). */
function organizationIdOf(value: string | undefined): string {
  const text = String(value ?? '').trim()
  const match = /(?:^|\/)organizations\/([^/]+)$/.exec(text)
  return (match ? match[1] : text).toLowerCase()
}

/**
 * The target side of firestore.rules `managerMayManageOperative` / `manageableOperative` (firestore.rules ~415–433):
 *   - the target's users document names the open organisation (`orgIdsMatch(home.organizationId,
 *     targetData.organizationId)`; the caller's home organisation is the open one, `operativesManagerWritesAllowed`);
 *   - an operative: `operativeMode` true / 1 at the top level or in `permissions`, or the stored role exactly
 *     `operative`;
 *   - no stored role exactly `admin` or `manager`, and no `isSuperAdmin`, `adminAccess` or `manager` true / 1 in either
 *     place (`User.storedPrivilegeFlags`, read from the raw document — never the parsed `permissions`, which always read
 *     `manager` off for an operative).
 * A user built without the stored fields (not read through `parseAppUserDocument`, e.g. a test fixture) falls back to
 * the parsed values.
 */
export function isManageableOperative(target: User, openOrganizationId: string | undefined): boolean {
  const targetOrganization = target.homeOrganizationId || target.organizationId
  if (!openOrganizationId || organizationIdOf(targetOrganization) !== organizationIdOf(openOrganizationId)) return false
  const flags = target.storedPrivilegeFlags ?? {
    isSuperAdmin: target.isSuperAdmin === true,
    adminAccess: target.permissions?.adminAccess === true,
    manager: target.permissions?.manager === true,
    operativeMode: target.permissions?.operativeMode === true,
  }
  const role = target.storedRole ?? String(target.role ?? '')
  if (role === 'admin' || role === 'manager') return false
  if (flags.isSuperAdmin || target.isSuperAdmin === true || flags.adminAccess || flags.manager) return false
  return flags.operativeMode || role === 'operative'
}

/**
 * Rulebook 1.191.0 `isSuperAdminHere`: of somebody whose own company is another one, whether they made the open company
 * (while that is not known, the mark on their account). Of everybody else the mark, as before; their creator without a mark
 * is asked about apart, by `editUserAccess`.
 */
export function markedSuperAdminHere(target: User): boolean {
  const open = activeOrganizationIdentity()
  if (!ownCompanyIsAnother({ organizationId: open?.organizationId, homeOrganizationId: target.homeOrganizationId || target.organizationId })) return target.isSuperAdmin === true
  return isSuperAdminHere({ ...open, person: { ...target } })
}

/**
 * May the signed-in person open Edit user for `target` and change their details (rulebook §11 / §16)?
 *   - Admins and super admins (`canManageUsers`): anyone but the Super Admin, unless they are the Super Admin.
 *   - A manager with the Operatives permission where the rules accept their writes (`canManageOperativesOnly`, which
 *     mirrors the caller side of firestore.rules `managerMayManageOperative`): an operative the rules let them manage
 *     (`isManageableOperative`), never their own document (`request.auth.uid != targetUserId`). An Operatives manager
 *     is manager level, so they are never an operative themselves.
 * What they may change inside the profile stays with the field rules (`canChangePersonPay`, `canChangeLineManager`,
 * `canDeleteUser`).
 */
export function canEditTargetUser(current: User | null, target: User): boolean {
  if (!current) return false
  if (markedSuperAdminHere(target) && !current.isSuperAdmin) return false
  // Rulebook 1.128.0 `editUserAccess`: the organisation's creator counts as the Super Admin even with no stored flag.
  const open = activeOrganizationIdentity()
  if (!editUserAccess({ ...current }, { ...target }, { creatorUserId: open?.creatorUserId, organizationId: open?.organizationId }).canEdit) return false
  if (canManageUsers(current)) return true
  if (!canManageOperativesOnly(current)) return false
  if (target.id === current.id) return false
  return isManageableOperative(target, current.organizationId)
}

/**
 * May an Operatives manager whose own company is another one (`isVisitingOperativesManager`) change this person's name
 * here and their qualifications (`EditOperativeHere`)? Any operative of the open company, whatever their own one (owner
 * 24 Nov; rulebook §11 `memberNameWriterManagesOperative`). Never the Super Admin, nor an account of this company that is
 * stored with a manager or admin flag: the security rules refuse those (`manageableOperative`).
 */
export function canEditNameAndQualifications(current: User | null, target: User): boolean {
  if (!current || !isVisitingOperativesManager(current) || !webWriterManagesOperative(current, target)) return false
  const open = activeOrganizationIdentity()
  if (editUserAccess({ ...current }, { ...target }, { creatorUserId: open?.creatorUserId, organizationId: current.organizationId }).targetIsSuperAdmin) return false
  const homeOrganizationId = target.homeOrganizationId || target.organizationId
  return (
    ownCompanyIsAnother({ organizationId: current.organizationId, homeOrganizationId }) ||
    isManageableOperative(target, current.organizationId)
  )
}

/**
 * The profile page's Edit profile button: every admin, as before 17 Nov (they reach the Super Admin's Edit user page
 * for its account tools — password reset, wrong-email support), plus an Operatives manager for an operative they may
 * edit (`canEditTargetUser`, or only the name and qualifications: `canEditNameAndQualifications`).
 */
export function canOpenEditProfile(current: User | null, target: User): boolean {
  return canManageUsers(current) || canEditTargetUser(current, target) || canEditNameAndQualifications(current, target)
}

/**
 * Qualification-warning “Open operative”. Managers see every warning, but
 * without the Operatives toggle they cannot open Edit User. Admins who can
 * manage users still can, even if that toggle is off.
 */
export function canOpenOperativeFromWarning(current: User | null, target?: User | null): boolean {
  if (!current) return false
  if (target) return canEditTargetUser(current, target) || canEditNameAndQualifications(current, target)
  return canManageUsers(current) || canViewOperatives(current)
}

export function canUseAdminAccountTools(current: User | null): boolean {
  return canManageUsers(current)
}

export function canEditPermissionsMatrix(current: User | null, target: User): boolean {
  return canEditTargetUser(current, target)
}

export function canEditIdentityDetails(current: User | null, target: User): boolean {
  return canEditTargetUser(current, target)
}

/** `superAdmin`: the caller's own Super Admin answer (rulebook 1.132.0: the organisation's creator counts with no flag stored). */
export function roleLabel(user: User, superAdmin?: boolean): string {
  if (superAdmin ?? markedSuperAdminHere(user)) return 'Super Admin'
  if (user.permissions.adminAccess || user.role === 'admin') return 'Administrator'
  if (user.permissions.operativeMode) return 'Operative'
  if (user.permissions.manager) return 'Manager'
  return 'User'
}

export function setupSectionTitle(user: User, superAdmin?: boolean): string {
  if (superAdmin ?? markedSuperAdminHere(user)) return 'Super Admin setup'
  if (user.permissions.adminAccess || user.role === 'admin') return 'Administrator setup'
  if (user.permissions.operativeMode) return 'Operative setup'
  if (user.permissions.manager) return 'Manager setup'
  return 'Staff setup'
}
