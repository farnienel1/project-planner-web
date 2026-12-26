/**
 * Who is on an organisation's roster, and at what level (rulebook §1, §11, §14; 1.11.0).
 *
 * The live roster query is `users where organizationId == X`. A member whose `users/{uid}.organizationId` names another
 * company (a person in two companies, or a super admin who last opened another one) is not in that query; both apps
 * read them by id from the organisation's `members` map. Before 1.11.0 the security rules refused that read to
 * co-members and a refused read removed the person from Manage Users on that device (the super admin vanished).
 *
 * `rosterMembersForOrganization` is the one rule: the anchored people (every `members` key, the creator, and the
 * signed-in user when listed) are always on the roster; a person's level in X comes from their users flags only when
 * that document's `organizationId` is X, otherwise from their membership in X (`parseOrgMembershipDocument`), else the
 * `members` role — the creator is always X's super admin. An anchored person leaves only when their users document is
 * confirmed missing (`missingIds`) or they leave `members`; a denied read never removes them (`unreadIds`). Pure.
 */

import { organizationMemberActive, parseOrgMembershipDocument } from './orgMembership'
import { permissionLevelOf, storedPermissionFlag, type PermissionLevel } from './permissionLevels'
import { normalizeDocumentId, rosterPeople, type RosterDocument } from './scheduleSources'
import { isSuperAdminAccount, selfManageToggles, type LeaveSelfBookUser } from './leaveRequests'
import { applyMemberNames, type MemberNames } from './memberNames'
import { ownCompanyIsAnother, withOrganizationLineManager } from './orgLineManagers'

export type OrgRosterLevel = {
  level: PermissionLevel
  isSuperAdmin: boolean
  /** Where the level came from. */
  source: 'users' | 'membership' | 'members' | 'creator'
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function orgIdOf(value: unknown): string {
  const raw = text(value)
  return raw.includes('/') ? raw.split('/').filter(Boolean).pop() ?? '' : raw
}

function flagValue(value: unknown): boolean {
  return value === true || value === 1
}

/** A users-document flag on at the top level or inside `permissions` (firestore.rules `staffFlag`). */
function eitherFlag(user: Record<string, unknown> | null, key: string): boolean {
  if (!user) return false
  const permissions = user.permissions && typeof user.permissions === 'object' ? (user.permissions as Record<string, unknown>) : {}
  return flagValue(user[key]) || flagValue(permissions[key])
}

/** The level a stored role names; null when it names none ("member", or no role). */
export function levelFromRole(role: unknown): PermissionLevel | null {
  const value = text(role).toLowerCase().replace(/[\s-]/g, '_')
  if (value === 'admin' || value === 'super_admin' || value === 'superadmin') return 'admin'
  if (value === 'manager') return 'manager'
  if (value === 'operative') return 'operative'
  return null
}

/**
 * The person's level in `organizationId`: their users flags when `users/{uid}.organizationId` is that organisation;
 * otherwise their membership there (role, then its flags), else the `members` role (`member` reads as operative); the
 * creator is admin and super admin whatever else says.
 */
export function organizationLevelFor(input: {
  organizationId: string
  userId: string
  user?: Record<string, unknown> | null
  membership?: Record<string, unknown> | null
  membersRole?: unknown
  creatorUserId?: string | null
}): OrgRosterLevel {
  const org = text(input.organizationId).toLowerCase()
  const id = text(input.userId)
  if (id && text(input.creatorUserId) === id) return { level: 'admin', isSuperAdmin: true, source: 'creator' }
  const user = input.user ?? null
  if (user && orgIdOf(user.organizationId).toLowerCase() === org) {
    return { level: permissionLevelOf(user), isSuperAdmin: storedPermissionFlag(user, 'isSuperAdmin') === true, source: 'users' }
  }
  if (input.membership && typeof input.membership === 'object') {
    const parsed = parseOrgMembershipDocument(input.organizationId, input.membership)
    if (parsed) {
      const fromRole = levelFromRole(parsed.role)
      const level =
        fromRole ??
        (parsed.isSuperAdmin || parsed.permissions.adminAccess ? 'admin' : parsed.permissions.operativeMode ? 'operative' : 'manager')
      return { level, isSuperAdmin: parsed.isSuperAdmin === true, source: 'membership' }
    }
  }
  return { level: levelFromRole(input.membersRole) ?? 'operative', isSuperAdmin: false, source: 'members' }
}

/** A person as an app holds them: `homeOrganizationId` is their own company when `organizationId` is the open one. */
type PersonHere = Record<string, unknown> & { organizationId?: unknown; homeOrganizationId?: unknown }

const elsewhere = (organizationId: unknown, person: PersonHere | null | undefined): boolean =>
  ownCompanyIsAnother({ organizationId, homeOrganizationId: person?.homeOrganizationId || person?.organizationId })

/** 1.193.0: Deactivate on the Super Admin (`isSuperAdminHere`): refused with these words. */
export const SUPER_ADMIN_NOT_DEACTIVATED_MESSAGE = 'The Super Admin cannot be deactivated.'
/** 1.193.0: who made this company and who is on its list could not be read before a change of status or level: refused. */
export const COMPANY_DETAILS_UNREAD_MESSAGE = "This company's details could not be read, so nothing was changed. Try again."

/**
 * 1.191.0 (§11, the owner's list, 89): whether a person is Super Admin of the open company. Its creator is. The mark on an
 * account (`isSuperAdminAccount`) is the one of the person's own company, so somebody whose own company is another one
 * (`ownCompanyIsAnother`) is not Super Admin here for it: whoever passed this company on, and a Super Admin elsewhere who
 * was invited here. For everybody else, and while no company is open, the mark counts as before. It also counts while it
 * is not known who made this company (`creatorUserId` missing), so nobody is opened up before that is read.
 */
export function isSuperAdminHere(input: { organizationId?: unknown; creatorUserId?: unknown; person: PersonHere | null | undefined }): boolean {
  const creator = normalizeDocumentId(input?.creatorUserId)
  if (creator !== '' && creator === normalizeDocumentId(input?.person?.id)) return true
  return (creator === '' || !elsewhere(input?.organizationId, input?.person)) && isSuperAdminAccount((input?.person ?? null) as LeaveSelfBookUser | null)
}

/**
 * 1.191.0 (§11, the owner's list, 90): whether a person is active in the open company, for the people lists, the pickers,
 * the profile and Edit user. Somebody whose own company is another one: `accountActive` of their membership here
 * (`organizationMemberActive`), which Deactivate here writes (`userActiveWrites`). Only admins may read that: without it,
 * `isActive` of this company's own Operatives and Managers entries for them (`ownStaffRows`): inactive only when they
 * have one and none is on; with neither, active. Never the status on their account, which is their own company's. Everybody else, and an account that names no company: the account's
 * `isActive`, as before.
 */
export function isActiveHere(input: {
  organizationId: string
  person: (PersonHere & { isActive?: unknown }) | null | undefined
  /** `users/{id}/orgMemberships/{organizationId}`; null when there is none or it may not be read. */
  membership?: Record<string, unknown> | null
  /** This company's own `operatives` and `managers` entries for them, in any order. */
  staffRows?: ReadonlyArray<{ isActive?: unknown }> | null
}): boolean {
  if (!elsewhere(input?.organizationId, input?.person)) return input?.person?.isActive !== false
  if (input.membership) {
    return organizationMemberActive({ organizationId: input.organizationId, userId: text(input.person?.id) || '-', membership: input.membership }).active
  }
  const rows = input.staffRows ?? []
  return rows.length === 0 || rows.some((row) => row?.isActive !== false)
}

/**
 * Where a person's self-manage toggles for organisation `organizationId` are read (rulebook §8, §9, §16; 1.30.2) —
 * the same source as `organizationLevelFor` and the security rules (`orgSelfManageData`):
 *   - the organisation's creator: its Super Admin, both toggles on;
 *   - their users document when its `organizationId` is this organisation (`isSuperAdmin` there is the Super Admin);
 *   - otherwise their membership here (`users/{uid}/orgMemberships/{orgId}`, `parseOrgMembershipDocument`: role, then
 *     its flags). A membership never makes anyone the Super Admin (`isOrganizationSuperAdmin`);
 *   - otherwise nothing: both off.
 * Never the users document of another company (before 1.30.2 the rules read it: an admin whose toggles were on only
 * in their membership here was refused approved leave, and a manager with the flag on at home was allowed it here).
 * `annualLeaveSelfBook` / `timesheetSelfSign` are in effect as `selfManageToggles` reads them (operative mode, admin
 * level, Super Admin); `active` is that source's active flag. Pure.
 */
export function organizationSelfManageFlags(input: {
  organizationId: string
  userId: string
  user?: Record<string, unknown> | null
  membership?: Record<string, unknown> | null
  creatorUserId?: string | null
}): {
  source: 'creator' | 'users' | 'membership' | 'none'
  superAdmin: boolean
  admin: boolean
  active: boolean
  annualLeaveSelfBook: boolean
  timesheetSelfSign: boolean
} {
  const org = text(input?.organizationId).toLowerCase()
  const id = text(input?.userId)
  const user = input?.user && typeof input.user === 'object' ? input.user : null
  const none = { source: 'none' as const, superAdmin: false, admin: false, active: true, annualLeaveSelfBook: false, timesheetSelfSign: false }
  if (!org || !id) return none
  const creator = text(input?.creatorUserId) !== '' && text(input?.creatorUserId) === id
  const home = Boolean(user && orgIdOf(user.organizationId).toLowerCase() === org)
  if (creator || home) {
    const level = home ? permissionLevelOf(user) : 'admin'
    const superAdmin = creator || eitherFlag(user, 'isSuperAdmin')
    const toggles = selfManageToggles({
      id,
      role: level,
      adminAccess: level === 'admin',
      operativeMode: level === 'operative',
      // Top level or `permissions`, as the rules' `staffFlag` reads a users document.
      annualLeaveSelfBook: eitherFlag(user, 'annualLeaveSelfBook'),
      timesheetSelfSign: eitherFlag(user, 'timesheetSelfSign'),
      organizationSuperAdmin: superAdmin,
    } as Parameters<typeof selfManageToggles>[0])
    return {
      source: creator ? 'creator' : 'users',
      superAdmin,
      admin: level === 'admin',
      active: creator ? true : user?.isActive !== false,
      annualLeaveSelfBook: toggles.annualLeaveSelfBook,
      timesheetSelfSign: toggles.timesheetSelfSign,
    }
  }
  const parsed = input?.membership && typeof input.membership === 'object'
    ? parseOrgMembershipDocument(input.organizationId, input.membership)
    : null
  if (!parsed) return none
  const level = organizationLevelFor({ organizationId: org, userId: id, membership: input.membership }).level
  const toggles = selfManageToggles({
    id,
    role: level,
    adminAccess: level === 'admin',
    operativeMode: level === 'operative',
    annualLeaveSelfBook: parsed.permissions.annualLeaveSelfBook,
    timesheetSelfSign: parsed.permissions.timesheetSelfSign,
    organizationSuperAdmin: false,
  } as Parameters<typeof selfManageToggles>[0])
  return {
    source: 'membership',
    superAdmin: false,
    admin: level === 'admin',
    active: parsed.accountActive,
    annualLeaveSelfBook: toggles.annualLeaveSelfBook,
    timesheetSelfSign: toggles.timesheetSelfSign,
  }
}

/**
 * The roster of organisation `organizationId` (rulebook §1, §11; 1.11.0): `users` are the users documents the app
 * read (the `organizationId` query plus the anchored people read by id), `members` the organisation's members map,
 * `memberships` the membership documents the app could read, by user id. Returns
 *   - `people`: `rosterPeople` over the documents of this organisation and of the anchored people, each with
 *     `organizationLevel` (`organizationLevelFor`);
 *   - `userIdAliases`: as `rosterPeople`;
 *   - `anchoredIds`: every `members` key, the creator, and the signed-in user when they are listed;
 *   - `unreadIds`: anchored people with no document in `users` that are not in `missingIds` (a denied or failed read):
 *     the app keeps their last known row (or a placeholder) and never drops them for it.
 * An anchored person whose document is confirmed missing (`missingIds`) is left out.
 * 1.88.0: each person whose home is another organisation carries this organisation's line manager when it holds a
 * record for them (`memberLineManagers`: lower-case users id → record data, `withOrganizationLineManager`).
 */
export function rosterMembersForOrganization<T extends RosterDocument & Record<string, unknown>>(input: {
  organizationId: string
  users: ReadonlyArray<T>
  members?: Record<string, unknown> | null
  creatorUserId?: string | null
  signedInUserId?: string | null
  memberships?: Record<string, Record<string, unknown> | null | undefined> | null
  /** 1.88.0: this organisation's `memberLineManagers` records (lower-case users id → record data). */
  memberLineManagers?: Record<string, Record<string, unknown> | null | undefined> | null
  missingIds?: ReadonlyArray<string> | null
  /** 1.81.0: this organisation's `memberNames` entries (`parseMemberNameDocuments`); each is laid over its person. */
  memberNames?: MemberNames | null
}): {
  people: Array<T & { sameEmailUserIds: string[]; formerUserIds: string[]; organizationLevel: OrgRosterLevel }>
  userIdAliases: Record<string, string>
  anchoredIds: string[]
  unreadIds: string[]
} {
  const org = text(input?.organizationId)
  const members = input?.members && typeof input.members === 'object' ? input.members : {}
  const creator = text(input?.creatorUserId)
  const signedIn = text(input?.signedInUserId)
  const anchored: string[] = []
  const add = (id: string) => {
    if (id && !anchored.some((row) => row.toLowerCase() === id.toLowerCase())) anchored.push(id)
  }
  for (const key of Object.keys(members)) add(text(key))
  add(creator)
  if (signedIn && Object.keys(members).some((key) => key.toLowerCase() === signedIn.toLowerCase())) add(signedIn)
  const anchoredKeys = new Set(anchored.map((id) => id.toLowerCase()))
  const missing = new Set((input?.missingIds || []).map((id) => text(id).toLowerCase()))
  const docs = (input?.users || []).filter((row) => {
    const id = text(row?.id).toLowerCase()
    if (!id || missing.has(id)) return false
    return orgIdOf(row.organizationId).toLowerCase() === org.toLowerCase() || anchoredKeys.has(id)
  })
  const folded = rosterPeople(docs)
  const people = applyMemberNames(folded.people, input?.memberNames).map((person) => {
    const id = text(person.id)
    const membersRole = Object.entries(members).find(([key]) => key.toLowerCase() === id.toLowerCase())?.[1]
    // 1.88.0: a member whose home is elsewhere reads this organisation's line manager (its `memberLineManagers`
    // record) when it holds one; everyone else exactly as before (`withOrganizationLineManager`).
    const here = withOrganizationLineManager(person, {
      organizationId: org,
      record: input?.memberLineManagers?.[id.toLowerCase()] ?? input?.memberLineManagers?.[id] ?? null,
    })
    return {
      ...here,
      organizationLevel: organizationLevelFor({
        organizationId: org,
        userId: id,
        user: person,
        membership: input?.memberships?.[id] ?? null,
        membersRole,
        creatorUserId: creator,
      }),
    }
  })
  const present = new Set(docs.map((row) => text(row.id).toLowerCase()))
  const unreadIds = anchored.filter((id) => !present.has(id.toLowerCase()) && !missing.has(id.toLowerCase()))
  return { people, userIdAliases: folded.userIdAliases, anchoredIds: anchored, unreadIds }
}
