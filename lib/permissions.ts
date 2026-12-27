/**
 * iOS parity source: Core/UserStore.swift ~L436–897, Core/QualificationsAccessPolicy.swift
 * Spec: docs/ios-parity/01-data-model.md §9, Blueprint §1.4
 */

import type { User, UserPermissions } from '@/types'
import {
  canEditWorkCatalogue,
  canOpenUserTimesheets,
  canViewStaffWarnings,
  userTimesheetSubjects,
  exportedTimesheetHistorySubjects,
  type NotificationPreferenceAudience,
  type StaffAccountRole,
  type UserTimesheetSubjectsInput,
  canOpenWeeklyReport,
  canManageMaterialCatalogue as canonicalCanManageMaterialCatalogue,
  canManageOrganisationQualifications as canonicalCanManageOrganisationQualifications,
  canScheduleOperatives,
  canManageOperatives as canonicalCanManageOperatives,
  canOpenClients,
  canOpenJobTypes,
  canOpenQualificationsHub,
  canOpenSiteAudit,
  canOpenTimesheets,
  operativesManagerWritesAccepted,
  ownCompanyIsAnother,
  navigationPages,
  type NavigationPageKey,
} from '@/lib/canonical'
import { parseAppUserDocument } from '@/lib/ios-parity/converters'
import { effectivePermissions, permissionLevelOf } from '@/lib/canonical/permissionLevels'
import type { UserPermissionField } from '@/lib/canonical/userProfile'
import { normalizeEmploymentType } from '@/lib/ios-parity/enums'
import { isPlatformOwnerEmail } from '@/lib/platform/owner'
import { withOrganizationSuperAdmin } from '@/lib/staff/activeOrganizationIdentity'

export type PermissionUser = User | null | undefined

export type WorkCatalogueKind = 'projects' | 'smallWorks' | 'all'

export function parseUserPermissions(
  userData: Record<string, unknown>,
  _isSuperAdmin: boolean
): UserPermissions {
  const parsed = parseAppUserDocument('tmp', {
    ...userData,
    email: typeof userData.email === 'string' ? userData.email : 'x@x',
    organizationId: typeof userData.organizationId === 'string' ? userData.organizationId : 'org',
  })
  if (parsed.ok) return parsed.value.permissions
  return {
    adminAccess: false,
    manager: false,
    operatives: false,
    skills: false,
    qualifications: false,
    materials: false,
    projects: false,
    smallWorks: false,
    operativeMode: false,
    annualLeaveSelfBook: false,
    weeklyReports: false,
    dailyOverview: true,
    subContractors: false,
    siteAudit: true,
    wholesalersOrderHistory: true,
    developerAccess: false,
  }
}

/**
 * A permission in effect (rulebook 1.11.0 `effectivePermissions`): an admin's locked toggles read on and their
 * operative mode off; a manager's Materials and Site audit read on. Every check below reads this, never the stored flag.
 */
function flag(user: PermissionUser, key: keyof UserPermissions): boolean {
  if (!user) return false
  if (key === 'developerAccess') return user.permissions?.developerAccess === true
  return effectivePermissions(user)[key as UserPermissionField] === true
}

/**
 * Rulebook 1.119.0 §35 `navigationPages` (P17): which main pages this person gets — Home, Projects, Small Works,
 * Operatives, Annual Leave, Managers, Wholesalers, Sub Contractors, Settings, Help. The menu
 * (`getDashboardNavItems`), the Home tiles and every page guard below ask this, so web, iOS and Android give the same
 * answer. `profileLoading`: the profile is still being read (only the pages everyone gets, plus Help).
 */
export function canOpenPage(user: PermissionUser, page: NavigationPageKey, profileLoading = false): boolean {
  return navigationPages(withOrganizationSuperAdmin(user) ?? null, { profileLoading }).includes(page)
}

/**
 * The account flags the canonical staff-access rule works from.
 * iOS resolves the same four flags from `UserStore` before calling the bundle.
 */
export function staffAccountRole(user: PermissionUser): StaffAccountRole {
  if (!user) return { isSuperAdmin: false, isAdmin: false, isManager: false, isOperativeMode: false }
  return {
    isSuperAdmin: user.isSuperAdmin === true,
    isAdmin: hasAdminAccess(user),
    isManager: flag(user, 'manager') || user.role === 'manager',
    isOperativeMode: isOperativeMode(user),
  }
}

/** Flags My notifications visibility reads. Hide/show stays in `visibleNotificationPreferenceKeys`. */
export function notificationPreferenceAudience(user: PermissionUser): NotificationPreferenceAudience | null {
  if (!user) return null
  return {
    role: staffAccountRole(user),
    catalogue: { projects: flag(user, 'projects'), smallWorks: flag(user, 'smallWorks') },
    canManagePeople: canViewOperatives(user),
    canManageClients: canViewClients(user),
    canManageMaterials: canManageMaterialCatalogue(user),
  }
}

/** Warnings list. Every admin and manager sees every warning. Operatives do not see the company warning scan. */
export function canViewWarnings(user: PermissionUser): boolean {
  if (!user) return false
  return canViewStaffWarnings(staffAccountRole(user))
}

/** Warning settings open organisation settings. Admin level only. */
export function canOpenWarningSettings(user: PermissionUser): boolean {
  return canAccessOrganisationSettingsHub(user)
}

/** Admin or super admin (`permissionLevelOf`). 1.11.0: an admin has no operative mode, so a stray flag never blocks. */
export function hasAdminAccess(user: PermissionUser): boolean {
  if (!user) return false
  return permissionLevelOf(user) === 'admin'
}

/** Operative level (`permissionLevelOf`) — admins are never operative. */
export function isOperativeMode(user: PermissionUser): boolean {
  if (!user) return false
  return permissionLevelOf(user) === 'operative'
}

/** Holiday stays available for every account (§35 `navigationPages`). The user toggle is allowance, not access. */
export function isAnnualLeaveFeatureEnabled(user: PermissionUser): boolean {
  return canOpenPage(user, 'annualLeave')
}

export function canManageUsers(user: PermissionUser): boolean {
  if (isOperativeMode(user)) return false
  return hasAdminAccess(user) || flag(user, 'adminAccess')
}

/** The Operatives page (§35 `navigationPages`): super admin, else `canManageOperatives`. Never an operative. */
export function canViewOperatives(user: PermissionUser): boolean {
  return canOpenPage(user, 'operatives')
}

/** Rulebook 1.33.0 `canManageMaterialCatalogue`: the Materials catalogue (add, edit, delete items and prices) is admins only. */
export function canManageMaterialCatalogue(user: PermissionUser): boolean {
  if (!user) return false
  return canonicalCanManageMaterialCatalogue(staffAccountRole(user))
}

/** The Wholesalers page (§35 `navigationPages`): super admin, else staff with the Wholesalers toggle in effect. */
export function canAccessWholesalers(user: PermissionUser): boolean {
  return canOpenPage(user, 'wholesalers')
}

export function canViewWholesalerOrderHistory(user: PermissionUser): boolean {
  return canAccessWholesalers(user)
}

export function canManageSkills(_user?: PermissionUser): boolean {
  return false
}

/** Rulebook 1.156.0 §38 `canManageOrganisationQualifications`: the company's qualification library. */
export function canManageOrganisationQualifications(user: PermissionUser): boolean {
  return canonicalCanManageOrganisationQualifications(user)
}

/** Rulebook 1.126.0 §38 `canOpenQualificationsHub`. The manage toggle hides the catalogue, not the page. */
export function canAccessQualificationsHub(user: PermissionUser): boolean {
  return canOpenQualificationsHub(user)
}

export function canManageQualifications(user: PermissionUser): boolean {
  return canManageOrganisationQualifications(user)
}

/** Everyone (§35 `navigationPages`). Which jobs the list holds is WorkAccess.visibleWorks. */
export function canViewProjects(user?: PermissionUser): boolean {
  return canOpenPage(user, 'projects')
}

export function canViewMaterials(user: PermissionUser): boolean {
  if (!user) return false
  if (isOperativeMode(user)) return flag(user, 'materials')
  return true
}

/** Rulebook 1.126.0 §38 `canOpenSiteAudit`. */
export function canViewSiteAudit(user: PermissionUser, profileLoading = false): boolean {
  if (!user) return profileLoading
  return canOpenSiteAudit(user)
}

export function canEditProjects(user: PermissionUser): boolean {
  if (!user || isOperativeMode(user)) return false
  return flag(user, 'projects') || flag(user, 'smallWorks')
}

export function canEditOperatives(user: PermissionUser): boolean {
  return canViewOperatives(user)
}

/** The Managers page (§35 `navigationPages`): admins and super admins. */
export function canViewManagers(user: PermissionUser): boolean {
  return canOpenPage(user, 'managers')
}

export function canEditManagers(user: PermissionUser): boolean {
  return canViewManagers(user)
}

export function canViewSkills(_user?: PermissionUser): boolean {
  return false
}

export function canEditSkills(_user?: PermissionUser): boolean {
  return false
}

export function canViewQualifications(user: PermissionUser): boolean {
  if (!user) return false
  if (isOperativeMode(user)) return true
  return canAccessQualificationsHub(user)
}

export function canEditQualifications(user: PermissionUser): boolean {
  return canViewQualifications(user)
}

/**
 * Book or edit work (Book labour, Quick add, booking sheets, Home / menu Book labour): rulebook `canScheduleOperatives`
 * (§2: may this person schedule at all — never an operative). A user not loaded yet reads true, as before; screens that
 * must not flash for an operative use `canOpenJobScheduling`. Which jobs stays `canWriteBooking`.
 */
export function canBookWork(user: PermissionUser): boolean {
  if (!user) return true
  return canScheduleOperatives(user)
}

/**
 * Open a job's scheduling (the "This week on site" panel and Open scheduling on the job hub, the Scheduling tab, Book
 * labour — including the Book labour buttons on Daily Overview (owner decision 8 Dec 2026: any admin or manager, as
 * iOS `DailyOverviewView`) — and the `/schedule`, `/schedule/operatives` and `/schedule/subcontractors` pages of projects and small
 * works): rulebook `canScheduleOperatives`. Operatives (and operative mode) never — owner 17 Nov: "They can never
 * schedule so they shouldn't even get to this stage." Unlike `canBookWork`, a user not loaded yet reads false.
 */
export function canOpenJobScheduling(user: PermissionUser): boolean {
  if (!user) return false
  return canScheduleOperatives(user)
}

/**
 * The Sub Contractors page and its add / edit (§35 `navigationPages`, which asks rulebook 1.80.0
 * `canManageSubcontractors`). 1.119.0 (owner Q6, 8 Dec): no longer "yes" while the profile loads or with no user.
 */
export function canManageSubcontractors(user: PermissionUser, profileLoading = false): boolean {
  return canOpenPage(user, 'subContractors', profileLoading)
}

/** Create project: super admin, or admin/manager who also have the Projects toggle. */
export function canCreateProject(user: PermissionUser): boolean {
  return canManageWorkCatalogue(user, 'projects')
}

/**
 * Direct create and edit URLs. The job list stays available when this is false.
 * Super admin is not gated. Admins and managers follow the catalogue toggle.
 */
export function canOpenWorkForm(
  user: PermissionUser,
  kind: 'projects' | 'smallWorks',
  mode: 'create' | 'edit'
): boolean {
  if (kind === 'projects' && mode === 'create') return canCreateProject(user)
  // 1.10.0 round 2 (`canEditJob`): a manager without the toggle may open the edit form of a job they manage; the
  // form itself checks the job and leaves the manager list read-only.
  if (mode === 'edit' && user && !isOperativeMode(user) && staffAccountRole(user).isManager) return true
  return canManageWorkCatalogue(user, kind)
}

/**
 * Add or edit a catalogue (canonical `canEditWorkCatalogue`). Super admin ignores the
 * toggles. Admins and managers follow them. A toggle that is off never hides the list;
 * that is `visibleWorks`.
 */
export function canManageWorkCatalogue(
  user: PermissionUser,
  kind: WorkCatalogueKind
): boolean {
  if (!user) return false
  const role = staffAccountRole(user)
  const toggles = { projects: flag(user, 'projects'), smallWorks: flag(user, 'smallWorks') }
  if (kind === 'all') {
    return canEditWorkCatalogue(role, 'projects', toggles) && canEditWorkCatalogue(role, 'smallWorks', toggles)
  }
  return canEditWorkCatalogue(role, kind, toggles)
}

/**
 * Rulebook 1.32.0 (owner decision 5 Nov): the Weekly report is for admins and super admins only (`canOpenWeeklyReport`).
 * A manager's stored `weeklyReports` toggle is ignored. Every way in (menu, Home tile and quick action, help links, the
 * page) calls this.
 */
export function canViewWeeklyReports(user: PermissionUser, profileLoading = false): boolean {
  if (isOperativeMode(user)) return false
  if (profileLoading || !user) return true
  return canOpenWeeklyReport(user)
}

export function canViewDailyOverview(user: PermissionUser, profileLoading = false): boolean {
  if (isOperativeMode(user)) return false
  if (profileLoading || !user) return true
  return flag(user, 'dailyOverview')
}

export function canManageSiteAuditOperativeVisibility(user: PermissionUser): boolean {
  if (!user || isOperativeMode(user)) return false
  return user.isSuperAdmin || flag(user, 'adminAccess') || flag(user, 'manager')
}

/**
 * The caller side of firestore.rules `managerMayManageOperative` (an Operatives manager's write on an operative's
 * users document, delete plan and email claim; the rules' invitation and booking-delete paths read the same flags):
 *   - `manager` and `operatives` true (or 1) at the TOP level of the caller's home users document, and `operativeMode`
 *     not — a flag stored only in the `permissions` map does not count (`User.storedTopLevelFlags`);
 *   - the caller's home users document names the organisation being worked in — an Operatives manager working in
 *     another company through a membership is refused (`homeOrganizationId` set and different).
 * Rulebook 1.126.0 §38 `operativesManagerWritesAccepted`.
 * A user built without `storedTopLevelFlags` (not read through `parseAppUserDocument`, e.g. a test fixture) falls back
 * to the parsed toggles.
 */
export function operativesManagerWritesAllowed(user: PermissionUser): boolean {
  if (!user) return false
  return operativesManagerWritesAccepted({ ...user, storedTopLevelFlags: user.storedTopLevelFlags ?? user.permissions })
}

/**
 * A manager (not an admin, not an operative) who may add, edit, deactivate and delete operatives: rulebook
 * `canManageOperatives` (§11) on a manager-level account, and only where the security rules accept it
 * (`operativesManagerWritesAllowed`), so the screens never offer a write the rules refuse. Viewing the Operatives page
 * is `canViewOperatives`.
 */
export function isActingManagerOperativeManagementOnly(user: PermissionUser): boolean {
  if (!user || permissionLevelOf(user) !== 'manager') return false
  return flag(user, 'manager') && canonicalCanManageOperatives(user) && operativesManagerWritesAllowed(user)
}

/**
 * A manager with Operatives here whose own company is another one (rulebook `ownCompanyIsAnother`). The security rules
 * refuse them adding, switching off and deleting people, pay, the line manager, the allowance and the contact details
 * (`operativesManagerWritesAllowed`), and accept this company's name for an operative and what is on the operative's
 * `operatives` row (owner 24 Nov). What they may open is `canEditNameAndQualifications`. Nobody else is ever one: not an
 * admin, the creator, nor a manager in their own company.
 */
export function isVisitingOperativesManager(user: PermissionUser): boolean {
  if (!user || permissionLevelOf(user) !== 'manager' || !canonicalCanManageOperatives(user)) return false
  return (
    ownCompanyIsAnother({ organizationId: user.organizationId, homeOrganizationId: user.homeOrganizationId }) &&
    !operativesManagerWritesAllowed(user)
  )
}

export function canViewReports(user: PermissionUser): boolean {
  return !isOperativeMode(user)
}

/** The Clients page, menu row, + New entry and Home tile: rulebook 1.141.0 §35 `canOpenClients`. */
export function canViewClients(user: PermissionUser): boolean {
  return canOpenClients(user)
}

export function canViewSiteMap(user: PermissionUser): boolean {
  return hasAdminAccess(user)
}

export function canViewMyQualifications(user: PermissionUser): boolean {
  return isOperativeMode(user)
}

/** The Job types page, menu row, + New entry and Home tile: rulebook 1.141.0 §35 `canOpenJobTypes`. */
export function canManageJobTypes(user: PermissionUser): boolean {
  return canOpenJobTypes(user)
}

export function canManageOperativesOnly(user: PermissionUser): boolean {
  return isActingManagerOperativeManagementOnly(user)
}

export function canInviteOperatives(user: PermissionUser): boolean {
  return canManageUsers(user) || canManageOperativesOnly(user)
}

export function canAccessTeamSection(user: PermissionUser): boolean {
  return canManageUsers(user) || canManageOperativesOnly(user)
}

/** Help (§35 `navigationPages`): everyone except operatives. */
export function canViewHelp(user: PermissionUser): boolean {
  return canOpenPage(user, 'help')
}

/** Owner console only — info@projectplanner.us. Organisation admins never get this. */
export function canAccessDeveloperDashboard(user: PermissionUser): boolean {
  return isPlatformOwnerEmail(user?.email)
}

export function canViewMySchedule(user: PermissionUser): boolean {
  return Boolean(user)
}

export function canViewSchedule(user: PermissionUser): boolean {
  return canViewDailyOverview(user)
}

export function canSelfBookMySchedule(user: PermissionUser): boolean {
  if (!user || isOperativeMode(user)) return false
  if (hasAdminAccess(user)) return true
  return flag(user, 'manager') && user.timesheetsEnabled === true
}

export function canAccessOrganisationSettingsHub(user: PermissionUser): boolean {
  return hasAdminAccess(user)
}

function isTimesheetEligibleRole(user: PermissionUser): boolean {
  if (!user) return false
  return (
    isOperativeMode(user) ||
    flag(user, 'manager') ||
    flag(user, 'adminAccess') ||
    user.role === 'manager' ||
    user.role === 'admin'
  )
}

/** Simplified TimesheetPayrollPolicy.canAccessMyTimesheets — SE always; PAYE needs policy (section 17). */
export function canAccessMyTimesheets(user: PermissionUser): boolean {
  if (!user) return false
  return normalizeEmploymentType(user.employmentType) === 'self_employed'
}

/**
 * A roster member's role for the timesheet rules (`userTimesheetSubjects`, `exportedTimesheetHistorySubjects`). A
 * person with no level flag at all reads as manager level (rulebook §11, 1.23.1: `permissionLevelOf`), so they are a
 * timesheet user for an admin like any other manager; before, `staffAccountRole` gave them no role and their sheets
 * were left off User Timesheets and the Exported list. Members only — the viewer's own access is unchanged.
 */
function timesheetMemberRole(member: NonNullable<PermissionUser>): StaffAccountRole {
  const role = staffAccountRole(member)
  return permissionLevelOf(member) === 'manager' ? { ...role, isManager: true } : role
}

export function userTimesheetAccessInput(
  user: NonNullable<PermissionUser>,
  orgUsers: Array<NonNullable<PermissionUser>>
): UserTimesheetSubjectsInput {
  const email = user.email?.trim().toLowerCase() || ''
  const aliasIds = email
    ? orgUsers.filter((row) => row.id !== user.id && row.email?.trim().toLowerCase() === email).map((row) => row.id)
    : []
  return {
    viewer: { id: user.id, formerIds: user.formerUserIds ?? [], aliasIds, role: staffAccountRole(user) },
    members: orgUsers.map((member) => ({
      id: member.id,
      email: member.email,
      isActive: member.isActive !== false,
      role: timesheetMemberRole(member),
      assignedManagerUserIds: member.assignedManagerUserIds ?? [],
      assignedManagerUserId: member.assignedManagerUserId ?? null,
      hasNoLineManager: member.hasNoLineManager === true,
      // Rulebook 1.34.0: a ghost operative is never a User Timesheets row.
      ghost: (member as { ghost?: boolean }).ghost === true,
    })),
  }
}

/** People on User Timesheets for this viewer, in roster order (`userTimesheetSubjects`). */
export function userTimesheetSubjectIds(
  user: PermissionUser,
  orgUsers: Array<NonNullable<PermissionUser>> = []
): string[] {
  if (!user) return []
  return userTimesheetSubjects(userTimesheetAccessInput(user, orgUsers)).map((row) => row.userId)
}

/**
 * Rulebook 1.31.0 `exportedTimesheetHistorySubjects`: whose exported sheets the Exported list and its hub count show —
 * the User Timesheets people, the viewer's own sheets (read-only) and inactive people in scope. Roster order.
 */
export function exportedTimesheetSubjectIds(
  user: PermissionUser,
  orgUsers: Array<NonNullable<PermissionUser>> = []
): string[] {
  if (!user) return []
  return exportedTimesheetHistorySubjects(userTimesheetAccessInput(user, orgUsers)).map((row) => row.userId)
}

/** The User Timesheets screen (`canOpenUserTimesheets`). `profileLoading` is the roster still loading. */
export function canAccessOperativeTimesheets(
  user: PermissionUser,
  profileLoading = false,
  orgUsers: Array<NonNullable<PermissionUser>> = []
): boolean {
  if (!user) return false
  return canOpenUserTimesheets({ ...userTimesheetAccessInput(user, orgUsers), rosterLoading: profileLoading })
}

/** iOS UserStore.shouldShowTimesheetsDisabledMessage — PAYE with no remaining My Timesheets. */
export function shouldShowTimesheetsDisabledMessage(
  user: PermissionUser,
  hasMyTimesheets = canAccessMyTimesheets(user)
): boolean {
  if (!user) return false
  if (hasMyTimesheets) return false
  return isTimesheetEligibleRole(user)
}

/** Rulebook 1.126.0 §38 `canOpenTimesheets`. Everyone who may open User Timesheets has a level, so is included. */
export function canAccessTimesheetsSurface(
  user: PermissionUser,
  _profileLoading = false,
  _orgUsers: Array<NonNullable<PermissionUser>> = []
): boolean {
  return canOpenTimesheets(user)
}

/** Existing web name — maps to timesheets surface. */
export function canAccessTimesheets(
  user: PermissionUser,
  profileLoading = false,
  orgUsers: Array<NonNullable<PermissionUser>> = []
): boolean {
  return canAccessTimesheetsSurface(user, profileLoading, orgUsers)
}

export function canEditTargetUserPermissions(
  actor: PermissionUser,
  target: PermissionUser,
  orgCreatorUserId?: string
): boolean {
  if (!actor || !target) return false
  if (orgCreatorUserId && target.id === orgCreatorUserId) return false
  if (isOperativeMode(actor)) return false
  if (hasAdminAccess(actor)) return true
  if (isActingManagerOperativeManagementOnly(actor)) {
    return isOperativeMode(target) || target.role === 'operative'
  }
  return false
}

export function getManageUsersLabel(user: PermissionUser, _organization?: unknown): string {
  if (canManageUsers(user)) return 'Manage users'
  return 'Manage operatives'
}

export function getAddUserLabel(user: PermissionUser): string {
  if (canManageUsers(user)) return 'Add user'
  return 'Add operative'
}

/**
 * Where a viewer manages people (owner 17 Nov: one Operatives page). Admins: Manage users
 * (`/dashboard/settings/users`, every level). Anyone else who may open the Operatives page (`canViewOperatives`, or
 * an Operatives manager): `/dashboard/operatives` — Manage users redirects them there and the sidebar shows only that
 * entry. Anyone else: none.
 */
export function peopleManagementHref(user: PermissionUser): string | null {
  if (canManageUsers(user)) return '/dashboard/settings/users'
  if (canManageOperativesOnly(user) || canViewOperatives(user)) return '/dashboard/operatives'
  return null
}

/**
 * The Add button on a people page: Manage users (`all`, admins) or the Operatives page (`operatives`: anyone who may
 * invite an operative — admins and Operatives managers, "Add operative" for the latter, `getAddUserLabel`).
 */
export function manageUsersAddButtonShown(scope: 'all' | 'operatives' | 'managers', user: PermissionUser): boolean {
  // The Managers page keeps no Add button (it had none before the 17 Nov restyle); admins add people from Manage users.
  if (scope === 'managers') return false
  return scope === 'operatives' ? canInviteOperatives(user) : canManageUsers(user)
}
