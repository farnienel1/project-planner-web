import type { User } from '@/types'
import { canManageOperativesOnly, canManageUsers } from '@/lib/navigation/menuPermissions'
import { canViewOperatives } from '@/lib/permissions'
import { ownCompanyIsAnother } from '@/lib/canonical/orgLineManagers'
import { isSuperAdminHere } from '@/lib/canonical/orgRoster'
import { editUserAccess } from '@/lib/canonical/userForms'
import { manageableOperative, visitingOperativesManagerAccess } from '@/lib/canonical/visitingOperativesManager'
import { activeOrganizationIdentity } from '@/lib/staff/activeOrganizationIdentity'

/** Whether the security rules let an Operatives manager of the open company write this person's account: rulebook §11 `manageableOperative`. */
export function isManageableOperative(target: User, openOrganizationId: string | undefined): boolean {
  return manageableOperative(target, openOrganizationId)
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
 * here and their qualifications (`EditOperativeHere`)? Rulebook §11 `visitingOperativesManagerAccess`.
 */
export function canEditNameAndQualifications(current: User | null, target: User): boolean {
  const { editsName, editsQualifications } = visitingOperativesManagerAccess(current, target, {
    organizationId: current?.organizationId,
    creatorUserId: activeOrganizationIdentity()?.creatorUserId,
  })
  return editsName && editsQualifications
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
