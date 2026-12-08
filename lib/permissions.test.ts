/**
 * iOS parity source: Core/UserStore.swift ~L445–900
 * Spec: docs/ios-parity/01-data-model.md §9
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { User, UserPermissions } from '../types/index.ts'
import { UserRole } from '../types/index.ts'
import {
  canAccessTimesheets,
  canAccessTimesheetsSurface,
  canAccessOperativeTimesheets,
  userTimesheetSubjectIds,
  canCreateProject,
  canManageSubcontractors,
  canManageUsers,
  canViewDailyOverview,
  canViewOperatives,
  canViewProjects,
  canViewWeeklyReports,
  canViewWarnings,
  canOpenWarningSettings,
  hasAdminAccess,
  isOperativeMode,
  canManageWorkCatalogue,
  canOpenWorkForm,
  canViewMaterials,
  canBookWork,
  canOpenJobScheduling,
  canAccessTeamSection,
  canAccessWholesalers,
  canManageOrganisationQualifications,
  canAccessQualificationsHub,
  shouldShowTimesheetsDisabledMessage,
  canAccessDeveloperDashboard,
  notificationPreferenceAudience,
} from './permissions.ts'
import { visibleNotificationPreferenceKeys } from './canonical/index.ts'

function perms(partial: Partial<UserPermissions>): UserPermissions {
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
    ...partial,
  }
}

function user(partial: Omit<Partial<User>, 'permissions'> & { permissions?: Partial<UserPermissions> }): User {
  return {
    id: 'U1',
    email: 'a@b.com',
    firstName: 'Ann',
    surname: 'Admin',
    organizationId: 'ORG',
    role: UserRole.BASIC,
    isActive: true,
    passwordSet: true,
    isSuperAdmin: false,
    policyAccepted: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...partial,
    permissions: perms(partial.permissions ?? {}),
  }
}

test('1.11.0: an admin has no operative mode — a stray operativeMode flag never blocks admin access', () => {
  const u = user({ isSuperAdmin: true, permissions: { operativeMode: true, adminAccess: true } })
  assert.equal(hasAdminAccess(u), true)
  assert.equal(isOperativeMode(u), false)
})

test('hasAdminAccess is true for role admin without adminAccess flag', () => {
  const u = user({ role: UserRole.ADMIN })
  assert.equal(hasAdminAccess(u), true)
  assert.equal(isOperativeMode(u), false)
})

test('managers can open warnings and only organisation admins can open warning settings', () => {
  const manager = user({ role: UserRole.MANAGER, permissions: { manager: true } })
  const operativeManager = user({ role: UserRole.MANAGER, permissions: { manager: true, operativeMode: true } })
  const admin = user({ role: UserRole.ADMIN, permissions: { adminAccess: true } })
  assert.equal(canViewWarnings(manager), true)
  assert.equal(canOpenWarningSettings(manager), false)
  assert.equal(canViewWarnings(operativeManager), false)
  assert.equal(canViewWarnings(admin), true)
  assert.equal(canOpenWarningSettings(admin), true)
})

test('canViewProjects is always true', () => {
  const op = user({ role: UserRole.OPERATIVE, permissions: { operativeMode: true } })
  assert.equal(canViewProjects(op), true)
})

test('canViewOperatives: super admin keeps operatives when the stored flag is off', () => {
  const founder = user({
    role: UserRole.ADMIN,
    isSuperAdmin: true,
    permissions: { adminAccess: true, manager: true, operatives: false },
  })
  assert.equal(canViewOperatives(founder), true)
})

test('canViewOperatives: manager needs operatives flag', () => {
  const manager = user({ role: UserRole.MANAGER, permissions: { manager: true } })
  assert.equal(canViewOperatives(manager), false)
  const withFlag = user({ role: UserRole.MANAGER, permissions: { manager: true, operatives: true } })
  assert.equal(canViewOperatives(withFlag), true)
})

test('1.11.0: an admin\'s toggles are locked on — operatives, wholesalers, qualifications and jobs whatever is stored', () => {
  const admin = user({
    role: UserRole.ADMIN,
    permissions: { adminAccess: true, manager: true, wholesalersOrderHistory: false, qualifications: false },
  })
  assert.equal(canViewOperatives(admin), true)
  // 1.10.0 round 2 (`canCreateJob`): admins always add and edit jobs, whatever the Projects / Small works toggles.
  assert.equal(canManageWorkCatalogue(admin, 'projects'), true)
  assert.equal(canManageWorkCatalogue(admin, 'smallWorks'), true)
  assert.equal(canAccessWholesalers(admin), true)
  assert.equal(canManageOrganisationQualifications(admin), true)
  const flagged = user({
    role: UserRole.ADMIN,
    permissions: {
      adminAccess: true,
      operatives: true,
      projects: true,
      smallWorks: true,
      wholesalersOrderHistory: true,
      qualifications: true,
    },
  })
  assert.equal(canViewOperatives(flagged), true)
  assert.equal(canManageWorkCatalogue(flagged, 'projects'), true)
  assert.equal(canAccessWholesalers(flagged), true)
  assert.equal(canManageOrganisationQualifications(flagged), true)
})

test('canManageUsers is admin-only, not manager+operatives', () => {
  const mgr = user({ role: UserRole.MANAGER, permissions: { manager: true, operatives: true } })
  assert.equal(canManageUsers(mgr), false)
  const admin = user({ role: UserRole.ADMIN, permissions: { adminAccess: true } })
  assert.equal(canManageUsers(admin), true)
})

test('canManageSubcontractors waits for the profile (rulebook 1.119.0 §35, owner Q6 8 Dec; it read true while loading before)', () => {
  assert.equal(canManageSubcontractors(null, true), false)
  assert.equal(canManageSubcontractors(user({ permissions: { manager: true, subContractors: true } }), true), false)
  const mgr = user({ permissions: { manager: true, subContractors: false } })
  assert.equal(canManageSubcontractors(mgr, false), false)
  const withFlag = user({ permissions: { manager: true, subContractors: true } })
  assert.equal(canManageSubcontractors(withFlag, false), true)
})

test('qualifications hub stays open when the manage toggle is off', () => {
  const admin = user({
    role: UserRole.ADMIN,
    permissions: { adminAccess: true, manager: true, qualifications: false },
  })
  const manager = user({ role: UserRole.MANAGER, permissions: { manager: true, qualifications: false } })
  const operative = user({ role: UserRole.OPERATIVE, permissions: { operativeMode: true, qualifications: true } })
  // 1.11.0: Manage Qualifications is locked on for an admin.
  assert.equal(canManageOrganisationQualifications(admin), true)
  assert.equal(canAccessQualificationsHub(admin), true)
  assert.equal(canAccessQualificationsHub(manager), true)
  assert.equal(canAccessQualificationsHub(operative), false)
})

test('project and wholesaler toggles do not apply to a non-staff account', () => {
  const basic = user({
    role: UserRole.BASIC,
    permissions: { projects: true, smallWorks: true, wholesalersOrderHistory: true, operatives: true },
  })
  assert.equal(canManageWorkCatalogue(basic, 'projects'), false)
  assert.equal(canAccessWholesalers(basic), false)
  // Rulebook 1.119.0 §35 (owner Q1 8 Dec, "no feature drops off"): the Operatives page follows `canManageOperatives`,
  // as the iPhone did — a person with no level and the Operatives toggle on gets it. It was false on web before.
  assert.equal(canViewOperatives(basic), true)
  const founder = user({
    role: UserRole.ADMIN,
    isSuperAdmin: true,
    permissions: { adminAccess: true, projects: false, smallWorks: false },
  })
  assert.equal(canManageWorkCatalogue(founder, 'projects'), true)
  assert.equal(canManageWorkCatalogue(founder, 'smallWorks'), true)
})

test('canViewWeeklyReports is the flag for a manager; 1.11.0 always on for an admin', () => {
  const admin = user({ role: UserRole.ADMIN, permissions: { adminAccess: true } })
  assert.equal(canViewWeeklyReports(admin), true)
  assert.equal(canViewWeeklyReports(user({ role: UserRole.MANAGER, permissions: { manager: true } })), false)
  const flagged = user({ role: UserRole.ADMIN, permissions: { adminAccess: true, weeklyReports: true } })
  assert.equal(canViewWeeklyReports(flagged), true)
})

test('canViewDailyOverview defaults true', () => {
  const manager = user({ permissions: { manager: true } })
  assert.equal(canViewDailyOverview(manager), true)
})

test('direct project and small-works forms follow the catalogue toggles', () => {
  const manager = user({ role: UserRole.MANAGER, permissions: { manager: true, projects: false, smallWorks: false } })
  assert.equal(canOpenWorkForm(manager, 'projects', 'create'), false)
  // 1.10.0 round 2 (`canEditJob`): the edit form opens for a manager; the form checks they manage the job.
  assert.equal(canOpenWorkForm(manager, 'projects', 'edit'), true)
  assert.equal(canOpenWorkForm(manager, 'smallWorks', 'create'), false)
  assert.equal(canOpenWorkForm(manager, 'smallWorks', 'edit'), true)
  const flagged = user({ role: UserRole.ADMIN, permissions: { adminAccess: true, projects: true, smallWorks: true } })
  assert.equal(canOpenWorkForm(flagged, 'projects', 'create'), true)
  assert.equal(canOpenWorkForm(flagged, 'smallWorks', 'edit'), true)
  const founder = user({
    role: UserRole.ADMIN,
    isSuperAdmin: true,
    permissions: { adminAccess: true, projects: false, smallWorks: false },
  })
  assert.equal(canOpenWorkForm(founder, 'projects', 'create'), true)
  assert.equal(canOpenWorkForm(founder, 'projects', 'edit'), true)
  assert.equal(canOpenWorkForm(founder, 'smallWorks', 'create'), true)
  const operative = user({ role: UserRole.OPERATIVE, permissions: { operativeMode: true, projects: true, smallWorks: true } })
  assert.equal(canOpenWorkForm(operative, 'projects', 'create'), false)
  assert.equal(canOpenWorkForm(operative, 'smallWorks', 'edit'), false)
})

test('operative material lists, book labour, and manage-operatives follow the gates', () => {
  const hidden = user({ role: UserRole.OPERATIVE, permissions: { operativeMode: true, materials: false } })
  const shown = user({ role: UserRole.OPERATIVE, permissions: { operativeMode: true, materials: true } })
  assert.equal(canViewMaterials(hidden), false)
  assert.equal(canViewMaterials(shown), true)
  assert.equal(canBookWork(hidden), false)
  assert.equal(canViewDailyOverview(hidden), false)
  assert.equal(canAccessOperativeTimesheets(hidden, false, []), false)
  const manager = user({ role: UserRole.MANAGER, permissions: { manager: true, operatives: true } })
  assert.equal(canAccessTeamSection(manager), true)
  assert.equal(canManageUsers(manager), false)
})

test('canManageWorkCatalogue uses manager flags', () => {
  const mgr = user({ permissions: { manager: true, projects: true } })
  assert.equal(canManageWorkCatalogue(mgr, 'projects'), true)
  assert.equal(canManageWorkCatalogue(mgr, 'smallWorks'), false)
})

test('every admin and manager can open the warning list; operatives cannot', () => {
  assert.equal(canViewWarnings(user({ role: UserRole.MANAGER })), true)
  assert.equal(canViewWarnings(user({ permissions: { manager: true } })), true)
  assert.equal(canViewWarnings(user({ role: UserRole.ADMIN })), true)
  assert.equal(canViewWarnings(user({ isSuperAdmin: true })), true)
  assert.equal(canViewWarnings(user({ permissions: { operativeMode: true } })), false)
  assert.equal(canViewWarnings(user({ role: UserRole.OPERATIVE })), false)
  assert.equal(canViewWarnings(user({ role: UserRole.BASIC })), false)
})

test('the Projects and Small works toggles gate add and edit only, and super admin ignores them', () => {
  const toggledOff = user({ permissions: { manager: true, projects: false, smallWorks: false } })
  assert.equal(canManageWorkCatalogue(toggledOff, 'projects'), false)
  assert.equal(canManageWorkCatalogue(toggledOff, 'smallWorks'), false)
  assert.equal(canCreateProject(toggledOff), false)
  const roleOnlyManager = user({ role: UserRole.MANAGER, permissions: { smallWorks: true } })
  assert.equal(canManageWorkCatalogue(roleOnlyManager, 'smallWorks'), true)
  assert.equal(canManageWorkCatalogue(roleOnlyManager, 'projects'), false)
  const superAdmin = user({ isSuperAdmin: true, permissions: { projects: false, smallWorks: false } })
  assert.equal(canManageWorkCatalogue(superAdmin, 'projects'), true)
  assert.equal(canManageWorkCatalogue(superAdmin, 'smallWorks'), true)
  assert.equal(canManageWorkCatalogue(superAdmin, 'all'), true)
  assert.equal(canCreateProject(superAdmin), true)
  const operative = user({ permissions: { operativeMode: true, projects: true, smallWorks: true } })
  assert.equal(canManageWorkCatalogue(operative, 'projects'), false)
})

test('canAccessTimesheetsSurface is true for self-employed', () => {
  const se = user({ employmentType: 'self_employed', permissions: { operativeMode: true } })
  assert.equal(canAccessTimesheetsSurface(se), true)
})

test('managers with the operatives flag still need assigned reports for Operative Timesheets', () => {
  const manager = user({
    id: 'mgr',
    role: UserRole.MANAGER,
    permissions: { manager: true, operatives: true },
    employmentType: 'paye',
  })
  assert.equal(canAccessOperativeTimesheets(manager, false, []), false)
  const report = user({
    id: 'op1',
    // Rulebook 1.30.2: a roster row on the viewer's own email is the viewer (never their own reviewer).
    email: 'op1@b.com',
    permissions: { operativeMode: true },
    assignedManagerUserIds: ['mgr'],
  })
  assert.equal(canAccessOperativeTimesheets(manager, false, [report]), true)
  const noFlag = user({
    id: 'mgr',
    role: UserRole.MANAGER,
    permissions: { manager: true, operatives: false },
  })
  assert.equal(canAccessOperativeTimesheets(noFlag, false, [report]), true)
  assert.equal(canAccessTimesheets(noFlag, false, [report]), true)
})

test('admins always have User Timesheets, even with no one to review yet (canOpenUserTimesheets)', () => {
  const admin = user({
    role: UserRole.ADMIN,
    permissions: { adminAccess: true },
  })
  assert.equal(canAccessOperativeTimesheets(admin, false, []), true)
  assert.equal(canAccessOperativeTimesheets(admin, true, []), true)
})

test('a manager of a non-operative report, or of a report saved under a former id, has User Timesheets', () => {
  const manager = user({
    id: 'mgr',
    email: 'mgr@test.com',
    role: UserRole.MANAGER,
    permissions: { manager: true },
    formerUserIds: ['mgr-invite'],
  })
  const staffReport = user({ id: 'staff', email: 'staff@test.com', permissions: { manager: true }, assignedManagerUserIds: ['mgr'] })
  assert.equal(canAccessOperativeTimesheets(manager, false, [staffReport]), true)
  const formerReport = user({ id: 'op', email: 'op@test.com', permissions: { operativeMode: true }, assignedManagerUserId: 'mgr-invite' })
  assert.deepEqual(userTimesheetSubjectIds(manager, [formerReport, manager]), ['op'])
  assert.equal(canAccessOperativeTimesheets(manager, true, []), true)
})

test('developer dashboard is the platform owner email only, never organisation roles', () => {
  const customer = user({ role: UserRole.BASIC, permissions: { manager: true } })
  const admin = user({ role: UserRole.ADMIN, permissions: { adminAccess: true, manager: true } })
  const flagged = user({ role: UserRole.ADMIN, permissions: { adminAccess: true, developerAccess: true } })
  const superAdmin = user({ role: UserRole.ADMIN, isSuperAdmin: true, permissions: { adminAccess: true } })
  const owner = user({
    email: 'info@projectplanner.us',
    role: UserRole.ADMIN,
    isSuperAdmin: false,
    permissions: { adminAccess: false },
  })
  const ownerCased = user({ email: '  Info@ProjectPlanner.us  ' })
  assert.equal(canAccessDeveloperDashboard(customer), false)
  assert.equal(canAccessDeveloperDashboard(admin), false)
  assert.equal(canAccessDeveloperDashboard(flagged), false)
  assert.equal(canAccessDeveloperDashboard(superAdmin), false)
  assert.equal(canAccessDeveloperDashboard(owner), true)
  assert.equal(canAccessDeveloperDashboard(ownerCased), true)
})

test('My notifications audience hides staff rows from operatives and catalogue-off managers', () => {
  const operative = user({
    role: UserRole.OPERATIVE,
    permissions: { operativeMode: true, materials: true, projects: true, smallWorks: true },
  })
  const manager = user({
    role: UserRole.MANAGER,
    permissions: { manager: true, projects: true, smallWorks: false, operatives: false },
  })
  const operativeAudience = notificationPreferenceAudience(operative)
  const managerAudience = notificationPreferenceAudience(manager)
  assert.ok(operativeAudience)
  assert.ok(managerAudience)
  const operativeKeys = visibleNotificationPreferenceKeys(operativeAudience)
  assert.equal(operativeKeys.includes('projectCreated'), false)
  assert.equal(operativeKeys.includes('materialOrderPlaced'), false)
  assert.equal(operativeKeys.includes('annualLeaveRequested'), false)
  assert.equal(operativeKeys.includes('annualLeaveDecision'), true)
  // 1.4.0: "created / dismissed" rows are one admin-only Company activity toggle.
  assert.equal(visibleNotificationPreferenceKeys(managerAudience).includes('projectCreated'), false)
  assert.equal(visibleNotificationPreferenceKeys(managerAudience).includes('smallWorksCreated'), false)
  assert.equal(visibleNotificationPreferenceKeys(managerAudience).includes('operativeCreated'), false)
  assert.equal(visibleNotificationPreferenceKeys(managerAudience).includes('companyActivity'), false)
  const adminAudience = notificationPreferenceAudience(user({ role: UserRole.ADMIN, permissions: { adminAccess: true } }))
  assert.ok(adminAudience)
  assert.equal(visibleNotificationPreferenceKeys(adminAudience).includes('companyActivity'), true)
})

test('PAYE users with remaining My Timesheets do not see the disabled card copy', () => {
  const paye = user({
    employmentType: 'paye',
    permissions: { operativeMode: true },
  })
  assert.equal(shouldShowTimesheetsDisabledMessage(paye), true)
  assert.equal(shouldShowTimesheetsDisabledMessage(paye, true), false)
})

test('job scheduling: operatives never open it; admins and managers do (rulebook canScheduleOperatives)', () => {
  const operative = user({ role: UserRole.OPERATIVE, permissions: { operativeMode: true, projects: true, smallWorks: true } })
  const roleOnly = user({ role: UserRole.OPERATIVE })
  const manager = user({ role: UserRole.MANAGER, permissions: { manager: true, operatives: false, projects: false } })
  const admin = user({ role: UserRole.ADMIN, permissions: { adminAccess: true } })
  // A stray operativeMode flag never demotes an admin (rulebook 1.11.0).
  const adminWithStrayFlag = user({ role: UserRole.ADMIN, permissions: { adminAccess: true, operativeMode: true } })
  assert.equal(canOpenJobScheduling(operative), false)
  assert.equal(canOpenJobScheduling(roleOnly), false)
  assert.equal(canOpenJobScheduling(manager), true)
  assert.equal(canOpenJobScheduling(admin), true)
  assert.equal(canOpenJobScheduling(adminWithStrayFlag), true)
  // Not loaded yet: the scheduling pages wait; canBookWork keeps its old reading (true) for the menu and Home.
  assert.equal(canOpenJobScheduling(null), false)
  assert.equal(canBookWork(null), true)
  assert.equal(canBookWork(operative), false)
  assert.equal(canBookWork(roleOnly), false)
  assert.equal(canBookWork(manager), true)
})
