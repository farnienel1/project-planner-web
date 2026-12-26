/**
 * Rulebook 1.124.0 §14 (Android P46, P47, P43): the person as a company sees them when they open it, the company
 * switcher rows, and the Settings header. Before 1.124.0 each lived in iOS Swift (`loadDeviceSessionProfile`,
 * `sessionPermissions(forMembersRole:isCreator:)`, `OrganizationMembershipSupport.roleDisplayName`, `SettingsView`).
 */
import { hasAccess, type OrgBillingAccessInput } from './billingAccess'
import { isHomeOrganization, organizationLineManagerFields } from './orgLineManagers'
import { ORG_MEMBERSHIP_DEFAULT_ON, ORG_MEMBERSHIP_PERMISSION_KEYS, parseOrgMembershipDocument, type OrgMembershipPermissionKey } from './orgMembership'
import { USER_DOCUMENT_KEYS, documentOrganizationId } from './peopleDocuments'
import { organizationLevelFor, organizationSelfManageFlags } from './orgRoster'
import { displayOrganizationName, parseOrganizationName } from './organizationSettings'
import { PAY_PROFILE_FIELDS } from './payProfile'
import type { PermissionLevel } from './permissionLevels'

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

/** Toggles on for a person known here only through the `members` map, by level (iOS `sessionPermissions`). */
const MEMBERS_ONLY_ON: Record<PermissionLevel | 'creator', readonly OrgMembershipPermissionKey[]> = {
  creator: ['adminAccess', 'manager', 'operatives', 'qualifications', 'materials', 'projects', 'smallWorks', 'siteAudit', 'dailyOverview', 'wholesalersOrderHistory'],
  admin: ['adminAccess', 'manager', 'materials', 'siteAudit', 'dailyOverview', 'wholesalersOrderHistory'],
  manager: ['manager', 'materials', 'siteAudit', 'dailyOverview', 'wholesalersOrderHistory'],
  operative: ['operativeMode', 'siteAudit', 'dailyOverview'],
}

export type OrganizationSessionProfile = {
  organizationId: string
  /** True when the users document names this company: the app reads the person from it as before. */
  home: boolean
  level: PermissionLevel
  isSuperAdmin: boolean
  isActive: boolean
  /** Where the level and toggles came from. */
  source: 'creator' | 'users' | 'membership' | 'members'
  /** The toggles in this company (every `ORG_MEMBERSHIP_PERMISSION_KEYS` key); for `home` the users document's own. */
  permissions: Record<OrgMembershipPermissionKey, boolean>
  annualLeaveSelfBook: boolean
  timesheetSelfSign: boolean
  assignedManagerUserIds: string[]
  assignedManagerUserId: string | null
  hasNoLineManager: boolean
}

/**
 * The person as company `organizationId` sees them (§14, §8 "Line managers per organisation"): the level
 * (`organizationLevelFor`), toggles (the membership's when there is one — `parseOrgMembershipDocument`; otherwise by
 * level from the `members` map, `MEMBERS_ONLY_ON`), active (the membership's `accountActive`), self-manage toggles
 * (`organizationSelfManageFlags`) and line manager (`organizationLineManagerFields`, the company's own record). A
 * `members` role the rulebook does not know (`member`) reads as operative (`organizationLevelFor`); before 1.124.0 the
 * iPhone gave such a person no toggles at all. Names, email and photo stay the users document's (with the company's
 * own name laid over, §11).
 */
export function organizationSessionProfile(input: {
  organizationId: string
  userId: string
  user?: Record<string, unknown> | null
  membership?: Record<string, unknown> | null
  membersRole?: unknown
  creatorUserId?: string | null
  lineManagerRecord?: Record<string, unknown> | null
}): OrganizationSessionProfile {
  const organizationId = text(input?.organizationId)
  const userId = text(input?.userId)
  const user = input?.user && typeof input.user === 'object' ? input.user : null
  const membership = input?.membership && typeof input.membership === 'object' ? input.membership : null
  const level = organizationLevelFor({
    organizationId,
    userId,
    user,
    membership,
    membersRole: input?.membersRole,
    creatorUserId: input?.creatorUserId,
  })
  // Home first (as iOS `loadDeviceSessionProfile`): a founder in the company they created reads their own users document.
  const home = Boolean(user && organizationId && (documentOrganizationId(user.organizationId) ?? '').toLowerCase() === organizationId.toLowerCase())
  const parsed = membership ? parseOrgMembershipDocument(organizationId, membership) : null
  const permissions = {} as Record<OrgMembershipPermissionKey, boolean>
  if (home && user) {
    const nested = user.permissions && typeof user.permissions === 'object' ? (user.permissions as Record<string, unknown>) : {}
    for (const key of ORG_MEMBERSHIP_PERMISSION_KEYS) {
      const stored = user[key] ?? nested[key]
      // A toggle never stored reads as its default (on: Daily Overview, Site audit, Wholesalers), as the readers do.
      permissions[key] = typeof stored === 'boolean' ? stored : ORG_MEMBERSHIP_DEFAULT_ON.includes(key)
    }
  } else if (parsed) {
    Object.assign(permissions, parsed.permissions)
  } else {
    const on = MEMBERS_ONLY_ON[level.source === 'creator' ? 'creator' : level.level]
    for (const key of ORG_MEMBERSHIP_PERMISSION_KEYS) permissions[key] = on.includes(key)
  }
  const flags = organizationSelfManageFlags({ organizationId, userId, user, membership, creatorUserId: input?.creatorUserId })
  const lineManager = organizationLineManagerFields({ organizationId, user, record: input?.lineManagerRecord ?? null })
  const isActive = home ? user?.isActive !== false : parsed ? parsed.accountActive : true
  return {
    organizationId,
    home,
    level: level.level,
    isSuperAdmin: level.isSuperAdmin,
    isActive,
    source: home ? 'users' : level.source,
    permissions,
    annualLeaveSelfBook: flags.annualLeaveSelfBook,
    timesheetSelfSign: flags.timesheetSelfSign,
    assignedManagerUserIds: lineManager.assignedManagerUserIds,
    assignedManagerUserId: lineManager.assignedManagerUserId ?? null,
    hasNoLineManager: lineManager.hasNoLineManager === true,
  }
}

/** A stored role word as shown (iOS `roleDisplayName`): admin → "Admin", manager → "Manager", member → "Member", else capitalised. */
export function organizationRoleDisplayName(role: unknown): string {
  const raw = text(role)
  const lower = raw.toLowerCase()
  if (lower === 'admin') return 'Admin'
  if (lower === 'manager') return 'Manager'
  if (lower === 'member') return 'Member'
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : ''
}

export type OrganizationSwitcherRow = {
  organizationId: string
  name: string
  role: string
  current: boolean
  isTrial: boolean
  trialAccessBlocked: boolean
  subscriptionHasAccess: boolean
  canEnter: boolean
  /** Shown under the name when the company cannot be opened; null otherwise. */
  note: string | null
}

export const ORGANIZATION_SWITCHER_TEXT = {
  title: 'Work across teams',
  intro: 'Choose which organisation you want to use in the app. Your schedule, projects, and settings will update to match.',
  sectionHeader: 'Your organisations',
  empty: 'No organisations found',
  emptyHelp: 'If you were invited to another organisation, pull to refresh or sign out and sign in again.',
  newOrganizationsNote: 'New organisations are set up by your company administrator.',
  loading: 'Loading organisations…',
  trialPill: 'Trial',
  lockedPill: 'Locked',
  current: 'Active',
  subscriptionInactive: 'subscription is not active',
} as const

/**
 * 1.132.0 (shared bug, owner 20 Dec): whether a company is on a trial — `isTrial`, or `subscriptionStatus` /
 * `billingStatus` "trial" read trimmed and without case. Before, the rule trimmed but kept case and both apps lowered
 * the case but did not trim; both apps now call this.
 */
export function organizationIsTrial(data: Record<string, unknown> | null | undefined): boolean {
  if (!data || typeof data !== 'object') return false
  if (data.isTrial === true) return true
  return text(data.subscriptionStatus).toLowerCase() === 'trial' || text(data.billingStatus).toLowerCase() === 'trial'
}

/** 1.132.0: whether opening a company is blocked by the platform (`trialAccessBlocked` or `accessBlocked` true). */
export function organizationAccessBlocked(data: Record<string, unknown> | null | undefined): boolean {
  if (!data || typeof data !== 'object') return false
  return data.trialAccessBlocked === true || data.accessBlocked === true
}

/**
 * The company switcher rows (iOS `SwitchOrganisationView`): one per organisation the person belongs to
 * (`sessionMembershipIds`), the open one first, then by name without case. Role: the `members` entry, else "admin"
 * for the creator, else the membership's role, else "member" (`organizationRoleDisplayName`). Name:
 * `displayOrganizationName(parseOrganizationName(doc))`. A company can be entered when its trial is not blocked and its
 * subscription is open (`hasAccess`). `nowMs` is the time `hasAccess` judges billing at.
 */
export function organizationSwitcherRows(input: {
  userId: string
  openOrganizationId?: string | null
  organizations: ReadonlyArray<{
    organizationId: string
    data?: Record<string, unknown> | null
    membership?: Record<string, unknown> | null
  }>
  nowMs?: number
}): OrganizationSwitcherRow[] {
  const uid = text(input?.userId)
  const open = text(input?.openOrganizationId).toLowerCase()
  const rows: OrganizationSwitcherRow[] = []
  for (const org of input?.organizations || []) {
    const organizationId = text(org?.organizationId)
    if (!organizationId) continue
    const data = org.data && typeof org.data === 'object' ? org.data : {}
    const members = data.members && typeof data.members === 'object' ? (data.members as Record<string, unknown>) : {}
    const membershipRole = org.membership && typeof org.membership === 'object' ? text((org.membership as Record<string, unknown>).role) : ''
    const role = text(members[uid]) || (uid && text(data.creatorUserId) === uid ? 'admin' : '') || membershipRole || 'member'
    const isTrial = organizationIsTrial(data)
    const trialAccessBlocked = organizationAccessBlocked(data)
    const billing = data.billing && typeof data.billing === 'object' ? (data.billing as OrgBillingAccessInput) : null
    const subscriptionHasAccess = hasAccess(billing, input?.nowMs ?? Date.now())
    const canEnter = !trialAccessBlocked && subscriptionHasAccess
    rows.push({
      organizationId,
      name: displayOrganizationName(parseOrganizationName(data)),
      role: organizationRoleDisplayName(role),
      current: organizationId.toLowerCase() === open,
      isTrial,
      trialAccessBlocked,
      subscriptionHasAccess,
      canEnter,
      note: subscriptionHasAccess ? null : ORGANIZATION_SWITCHER_TEXT.subscriptionInactive,
    })
  }
  return rows.sort((a, b) => {
    if (a.current !== b.current) return a.current ? -1 : 1
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
  })
}

/** Up to `max` initials (iOS `PlannerUIInitials`): first letters of the first two words, else the first two letters; "?" for none. */
export function nameInitials(name: unknown, max = 2): string {
  const raw = text(name)
  if (!raw) return '?'
  const parts = raw.split(/\s+/).filter(Boolean)
  if (parts.length >= 2) return parts.slice(0, max).map((part) => Array.from(part)[0] ?? '').join('').toUpperCase()
  return Array.from(raw).slice(0, max).join('').toUpperCase()
}

/**
 * The Settings header (iOS `SettingsView`): the person's name ("First Surname"), else the part of the sign-in email
 * before "@" with each word capitalised, else "Account"; the company name, else "No organisation linked"; the role badge
 * — "Admin" for an admin or the Super Admin, else "Manager", else "Operative", by `level`; and the initials.
 */
export function settingsHeaderText(input: {
  firstName?: unknown
  surname?: unknown
  email?: unknown
  organizationName?: unknown
  level?: PermissionLevel | null
  isSuperAdmin?: boolean
}): { displayName: string; organizationLine: string; roleBadge: string | null; initials: string } {
  const full = `${text(input?.firstName)} ${text(input?.surname)}`.trim()
  const local = text(input?.email).split('@')[0] ?? ''
  const fromEmail = local
    .split(/(\s+)/)
    .map((part) => (part.trim() ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : part))
    .join('')
  const displayName = full || fromEmail || 'Account'
  const org = text(input?.organizationName)
  const roleBadge =
    input?.isSuperAdmin === true || input?.level === 'admin'
      ? 'Admin'
      : input?.level === 'manager'
        ? 'Manager'
        : input?.level === 'operative'
          ? 'Operative'
          : null
  return {
    displayName,
    organizationLine: org ? displayOrganizationName(org) : 'No organisation linked',
    roleBadge,
    initials: nameInitials(displayName),
  }
}

// MARK: - Opening a company that is not the person's home company (1.130.0, Android P264, P265)

/**
 * Fields of `users/{uid}` that belong to the person's home company only and are never carried into another company
 * (§8 pay is per company through `payProfiles`, §4.4 the allowance falls back to that company's `annualLeaveDefaults`).
 * Left off the session user for any other company; while private pay is on the app lays this company's pay profile
 * over it as usual (`overlayPayProfile`). While it is off the person reads with no stored pay there (the users reader
 * then defaults the type to self-employed): their pay in that company is set there. `notificationPreferences` are the person's own (§13) and are kept.
 */
export const HOME_COMPANY_ONLY_USER_FIELDS = [
  'payBasis',
  'dayRate',
  'hourlyRate',
  'employmentType',
  'employmentTypeTransitionFrom',
  'employmentTypeEffectiveAt',
  'employmentStartDate',
  'annualLeaveEnabled',
  'annualLeaveDaysPerYear',
  'annualLeaveYearStartMonth',
  'annualLeaveYearEndMonth',
  'annualLeaveCarriesOver',
  'annualLeaveYearAllowance',
  'annualLeaveYearAllowanceKey',
  'timesheetsEnabled',
] as const

/**
 * What Edit user saves once for a person, on their account, though it is a company's own setting: every toggle, the
 * trade and the annual leave settings. The name, line manager, level and Active are not here: another company already
 * keeps its own. Pay is one of these only while `privatePay` is off (`homeCompanyEditRefusal`).
 */
const HOME_COMPANY_EDIT_FIELDS: ReadonlySet<string> = new Set([
  ...ORG_MEMBERSHIP_PERMISSION_KEYS,
  'permissions',
  'tradeTypePreset',
  'tradeTypeCustom',
  ...HOME_COMPANY_ONLY_USER_FIELDS.filter((key) => !(PAY_PROFILE_FIELDS as readonly string[]).includes(key)),
])

/**
 * 1.179.0: the photo and the mobile number, one of each per person, and (the owner's list, 92) the email they sign in
 * with. The person themselves may change theirs anywhere.
 */
const OWN_CONTACT_FIELDS: ReadonlySet<string> = new Set([
  'email',
  ...USER_DOCUMENT_KEYS.mobileNumber,
  ...USER_DOCUMENT_KEYS.profilePhotoURL,
  'profilePhotoUpdatedAt',
])

/**
 * §11 (owner: a change made in company B must never change the person in company A): the message that refuses an admin's
 * save of a person, "Change this in Sam's own company.", or null when it may go on. It is refused when the open company
 * is not the person's own (`isHomeOrganization` of the company their users document names) and the save changes a
 * toggle, the trade or an annual leave setting. `changedFields` are the `users/{uid}` fields the save would write;
 * nothing of a refused save is written. An account that names no company has no other company to change: null.
 *
 * 1.179.0: also the pay (`PAY_PROFILE_FIELDS`) unless `privatePay` is exactly true for the open company, because pay is
 * then still on the one account; and the profile photo and mobile number, unless `isSelf` (the signed-in person is
 * changing their own profile). The email is refused as those two are.
 */
export function homeCompanyEditRefusal(input: {
  organizationId: unknown
  homeOrganizationId: unknown
  changedFields: ReadonlyArray<string>
  firstName?: unknown
  privatePay?: boolean | null
  isSelf?: boolean | null
}): string | null {
  const home = documentOrganizationId(input?.homeOrganizationId)
  if (!home || isHomeOrganization({ organizationId: home }, input.organizationId)) return null
  const ownCompanyOnly = (key: string) =>
    HOME_COMPANY_EDIT_FIELDS.has(key) ||
    (input.privatePay !== true && (PAY_PROFILE_FIELDS as readonly string[]).includes(key)) ||
    (input.isSelf !== true && OWN_CONTACT_FIELDS.has(key))
  if (!(input.changedFields ?? []).some((field) => ownCompanyOnly(String(field).split('.')[0]))) return null
  const name = text(input.firstName)
  return `Change this in ${name ? `${name}'s` : "this person's"} own company.`
}

/** The level flags and role word written for a level, so `permissionLevelOf` of the result is that level. */
function levelFlags(level: PermissionLevel, isSuperAdmin: boolean) {
  return {
    role: level,
    isSuperAdmin: level === 'admin' && isSuperAdmin,
    adminAccess: level === 'admin',
    manager: level !== 'operative',
    operativeMode: level === 'operative',
  }
}

/**
 * P264: the session's users document for company `organizationId` (iOS `loadDeviceSessionProfile`). For the home
 * company (the users document names it) the users document as stored. For any other company: the users document
 * without `HOME_COMPANY_ONLY_USER_FIELDS`, with `organizationId` the open company and `homeOrganizationId` the users
 * document's own, and the level, toggles (flat and in `permissions`), self-manage toggles, active flag and line manager
 * of `organizationSessionProfile` — so `permissionLevelOf` / `taskViewerRole` of the result is the profile's level. A
 * name the company keeps for the person is laid over (`memberName`, §11). Plain JSON in and out.
 */
export function organizationSessionUser(input: {
  organizationId: string
  userId: string
  user?: Record<string, unknown> | null
  membership?: Record<string, unknown> | null
  membersRole?: unknown
  creatorUserId?: string | null
  lineManagerRecord?: Record<string, unknown> | null
  memberName?: { firstName?: unknown; surname?: unknown } | null
}): { profile: OrganizationSessionProfile; user: Record<string, unknown> } {
  const profile = organizationSessionProfile(input)
  const stored = input?.user && typeof input.user === 'object' ? input.user : {}
  const name = input?.memberName && typeof input.memberName === 'object' ? input.memberName : null
  const first = text(name?.firstName)
  const nameFields = first ? { firstName: first, surname: text(name?.surname), displayName: `${first} ${text(name?.surname)}`.trim() } : {}
  if (profile.home) return { profile, user: { ...stored, ...nameFields } }
  const user: Record<string, unknown> = { ...stored }
  for (const key of HOME_COMPANY_ONLY_USER_FIELDS) delete user[key]
  // A membership never makes anyone the Super Admin (§8, `organizationSelfManageFlags`; rules `callerIsSuperAdminOf`):
  // only the company's creator is it here.
  const flags = levelFlags(profile.level, profile.isSuperAdmin && profile.source === 'creator')
  const permissions: Record<string, boolean> = { ...profile.permissions }
  permissions.adminAccess = flags.adminAccess
  permissions.operativeMode = flags.operativeMode
  if (flags.operativeMode) permissions.manager = false
  permissions.annualLeaveSelfBook = profile.annualLeaveSelfBook
  permissions.timesheetSelfSign = profile.timesheetSelfSign
  Object.assign(user, permissions, nameFields, {
    id: text(input?.userId) || stored.id,
    organizationId: profile.organizationId,
    homeOrganizationId: documentOrganizationId(stored.organizationId) ?? null,
    role: flags.role,
    isSuperAdmin: flags.isSuperAdmin,
    organizationSuperAdmin: flags.isSuperAdmin,
    isActive: profile.isActive,
    permissions,
    assignedManagerUserIds: profile.assignedManagerUserIds,
    assignedManagerUserId: profile.assignedManagerUserId,
    hasNoLineManager: profile.hasNoLineManager,
  })
  return { profile, user }
}

export type OrganizationMembershipRead = 'loaded' | 'cached' | 'pending' | 'failed'

export const ORGANIZATION_OPEN_REFUSED_MESSAGE =
  "Couldn't load your account in this company. Check the connection and try again."

/** The membership read answered and the person is not a member of the company (not a connection problem). */
export const ORGANIZATION_NOT_MEMBER_MESSAGE = "You're not a member of this company."

/**
 * P265: what a person may open in a company that is not their home company, by how its membership read went. Rulebook
 * §14 (a role belongs to its organisation) decides: another company's rights are never used here, so the iPhone and
 * web fallback to the home company's rights is not followed. In order:
 *   - home company: `open` from the users document;
 *   - the company's creator: `open` (`source: 'creator'`, as `organizationSessionProfile`);
 *   - a membership document (read now, `loaded`, or the device's cached copy, `cached`): `open` from it — a cached
 *     copy is used at any age (`stale: true` until the read is `loaded`) and replaced when the live read answers; it is never refused after
 *     `WRITE_TIMINGS.membershipReadSeconds`, because the security rules still decide every read and write;
 *   - no membership but the company's `members` map lists the person: `open` at that level
 *     (`organizationSessionProfile` `source: 'members'`, `stale` until the read is `loaded`);
 *   - nothing yet and the read still `pending`: `wait` (a loading screen, at most `membershipReadSeconds`, then the
 *     app asks again with `failed`);
 *   - nothing and the read `failed`: `refuse` with `ORGANIZATION_OPEN_REFUSED_MESSAGE` and Retry;
 *   - nothing and the read `loaded` (or `cached` with no copy): `refuse` with `ORGANIZATION_NOT_MEMBER_MESSAGE`.
 * `open` says only that the company may be opened: a person deactivated there (`organizationSessionUser().profile
 * .isActive` false) still sees the deactivated screen (§14).
 */
export function organizationOpenDecision(input: {
  organizationId: string
  userId: string
  user?: Record<string, unknown> | null
  membershipRead: OrganizationMembershipRead
  membership?: Record<string, unknown> | null
  membersRole?: unknown
  creatorUserId?: string | null
}): {
  decision: 'open' | 'wait' | 'refuse'
  source: 'users' | 'membership' | 'members' | 'creator' | null
  stale: boolean
  message: string | null
} {
  const organizationId = text(input?.organizationId).toLowerCase()
  const userId = text(input?.userId)
  const user = input?.user && typeof input.user === 'object' ? input.user : null
  const read = input?.membershipRead
  if (user && organizationId && (documentOrganizationId(user.organizationId) ?? '').toLowerCase() === organizationId) {
    return { decision: 'open', source: 'users', stale: false, message: null }
  }
  const membership = input?.membership && typeof input.membership === 'object' ? input.membership : null
  if (userId && text(input?.creatorUserId) === userId) {
    return { decision: 'open', source: 'creator', stale: read !== 'loaded', message: null }
  }
  if (membership) {
    return { decision: 'open', source: 'membership', stale: read !== 'loaded', message: null }
  }
  if (text(input?.membersRole)) {
    return { decision: 'open', source: 'members', stale: read !== 'loaded', message: null }
  }
  if (read === 'pending') return { decision: 'wait', source: null, stale: false, message: null }
  if (read === 'failed') return { decision: 'refuse', source: null, stale: false, message: ORGANIZATION_OPEN_REFUSED_MESSAGE }
  return { decision: 'refuse', source: null, stale: false, message: ORGANIZATION_NOT_MEMBER_MESSAGE }
}
