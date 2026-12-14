/**
 * Rulebook 1.124.0 §14 (Android P46, P47, P43): the person as a company sees them when they open it, the company
 * switcher rows, and the Settings header. Before 1.124.0 each lived in iOS Swift (`loadDeviceSessionProfile`,
 * `sessionPermissions(forMembersRole:isCreator:)`, `OrganizationMembershipSupport.roleDisplayName`, `SettingsView`).
 */
import { hasAccess, type OrgBillingAccessInput } from './billingAccess'
import { organizationLineManagerFields } from './orgLineManagers'
import { ORG_MEMBERSHIP_DEFAULT_ON, ORG_MEMBERSHIP_PERMISSION_KEYS, parseOrgMembershipDocument, type OrgMembershipPermissionKey } from './orgMembership'
import { documentOrganizationId } from './peopleDocuments'
import { organizationLevelFor, organizationSelfManageFlags } from './orgRoster'
import { displayOrganizationName, parseOrganizationName } from './organizationSettings'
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
    source: home && level.source !== 'creator' ? 'users' : level.source,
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
    const isTrial = data.isTrial === true || text(data.subscriptionStatus) === 'trial' || text(data.billingStatus) === 'trial'
    const trialAccessBlocked = data.trialAccessBlocked === true || data.accessBlocked === true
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
