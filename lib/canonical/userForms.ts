/**
 * Rulebook 1.128.0 §11 (Android P226, P229–P231): Edit user's access and the Add user invite. Before 1.128.0 each app
 * decided these in its own screen or save code.
 */
import { LEAVE_DAYS_PER_YEAR_MAX, LEAVE_DAYS_PER_YEAR_MESSAGE } from './annualLeaveBalance'
import { ownCompanyIsAnother } from './orgLineManagers'
import { isSuperAdminHere } from './orgRoster'
import { companyActivityNoticeRows, type CompanyActivityNoticeRow } from './jobForm'
import { invitePlaceholderUserWriteFields } from './inviteEmailClaim'
import { canChangeLineManager } from './peopleAccess'
import { defaultTimesheetsEnabled } from './peopleDocuments'
import { readStoredRates } from './payRate'
import { canManageOperatives, permissionLevelOf, userPermissionFlag } from './permissionLevels'
import { noticePersonName } from './notificationRecipients'
import { normalizeDocumentId } from './scheduleSources'
import { inviteNeedsTrade, staffTradeComplete } from './staffTrade'
import { normalizeEmploymentType } from './userProfile'
import { isGhostUser } from './userRosterSegment'

type Row = Record<string, unknown>

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const finite = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null)
const organizationKey = (value: unknown): string => (text(value).split('/').filter(Boolean).pop() ?? '').toLowerCase()

/** Every id a person's own document lists: theirs, former ones, a second document on the same email. */
function ownIds(person: Row): Set<string> {
  const listed = [person.formerUserIds, person.sameEmailUserIds].flatMap((ids) => (Array.isArray(ids) ? ids : []))
  return new Set([person.id, ...listed].map(normalizeDocumentId).filter(Boolean))
}

export type EditUserAccess = {
  /** True: "Edit profile". False: "View full profile" with "View only". */
  canEdit: boolean
  /** 1.147.0 (P282): the person gets the Super Admin card: marked Super Admin, or this organisation's creator. */
  targetIsSuperAdmin: boolean
  /** Each true = this viewer may change it here. */
  sections: {
    lineManagers: boolean
    allowance: boolean
    sensitive: boolean
    permissions: boolean
    changeUserType: boolean
    activeAction: boolean
    adminMembershipWrite: boolean
    /** 1.146.0: the trade. Always shown; read only (`staffTradeLabel`) when false. */
    trade: boolean
  }
}

/**
 * Who may edit whom on Edit user, and which parts. The Super Admin — the organisation's creator counts even when
 * `isSuperAdmin` is not stored — is edited only by themself; an admin edits anyone else; a manager with the Operatives
 * permission edits operatives only, never someone who also carries an admin or manager flag or role (the security
 * rules refuse that save) nor, given `organizationId`, someone whose users document names another company; a viewer at
 * the operative level, and everyone else, edits nobody. `lineManagers` follows `canChangeLineManager` (an Operatives
 * manager only on their own invitation that is not accepted yet) and, like `activeAction`, is never someone's own or
 * the Super Admin's; `permissions` never the Super Admin's; `sensitive` (VAT, UTR) is for admins (§12), never a
 * ghost's and, given `organizationId`, not of somebody whose own company is another one, except on their own page
 * (`sensitiveProfileBoxesShown`); `changeUserType`, `activeAction` never for the Super Admin; `trade` whoever may edit the person, a ghost
 * included. Pay is `canChangePersonPay`, delete `canDeleteUser`. `targetIsSuperAdmin` is about the person alone, so it
 * is answered with no viewer too. 1.191.0: given `organizationId`, the mark of somebody whose own company is another one
 * does not count here (`isSuperAdminHere`), so an admin of this company edits them and turns them off here as anybody else.
 */
export function editUserAccess(
  viewer: Row | null | undefined,
  target: Row | null | undefined,
  options?: {
    creatorUserId?: string | null
    organizationId?: string | null
    /** The target's invitation, when they have not accepted it yet (`canChangeLineManager`). */
    invitation?: { accepted?: boolean | null; invitedBy?: string | null } | null
  } | null
): EditUserAccess {
  const targetId = normalizeDocumentId(target?.id)
  const creator = normalizeDocumentId(options?.creatorUserId)
  const targetIsSuperAdmin = isSuperAdminHere({ organizationId: options?.organizationId, creatorUserId: creator, person: target })
  const nothing: EditUserAccess = {
    canEdit: false,
    targetIsSuperAdmin,
    sections: {
      lineManagers: false, allowance: false, sensitive: false, permissions: false,
      changeUserType: false, activeAction: false, adminMembershipWrite: false, trade: false,
    },
  }
  const viewerId = normalizeDocumentId(viewer?.id)
  if (!viewer || !target || !viewerId || !targetId) return nothing
  const level = permissionLevelOf(viewer)
  const viewerIds = ownIds(viewer)
  const targetIds = ownIds(target)
  const superTarget = targetIsSuperAdmin || (creator !== '' && targetIds.has(creator))
  const email = text(viewer.email).toLowerCase()
  // Two users documents on one email are one person (§8).
  const self = viewerIds.has(targetId) || targetIds.has(viewerId) || (email !== '' && email === text(target.email).toLowerCase())
  const admin = level === 'admin' || (creator !== '' && viewerIds.has(creator))
  if (!admin && level === 'operative') return nothing
  if (superTarget && !self) return nothing
  const home = organizationKey(target.organizationId)
  const open = organizationKey(options?.organizationId)
  const role = text(target.role).toLowerCase()
  const managesOperative =
    !admin && !self && canManageOperatives(viewer) && permissionLevelOf(target) === 'operative' &&
    !userPermissionFlag(target, 'manager') && role !== 'manager' && (!open || !home || open === home)
  if (!admin && !managesOperative) return nothing
  const ghost = isGhostUser(target)
  return {
    canEdit: true,
    targetIsSuperAdmin,
    sections: {
      lineManagers: !superTarget && !self && canChangeLineManager(viewer, target, { invitation: options?.invitation }),
      allowance: true,
      sensitive:
        admin && !ghost &&
        (self || !ownCompanyIsAnother({ organizationId: options?.organizationId, homeOrganizationId: target.homeOrganizationId || target.organizationId })),
      permissions: !ghost && !superTarget,
      changeUserType: admin && !ghost && !superTarget,
      activeAction: !superTarget && !self,
      adminMembershipWrite: admin,
      trade: true,
    },
  }
}

/** The iPhone's email check: a name, "@", a domain and a 2–64 letter ending. */
export const INVITE_EMAIL_PATTERN = '[A-Z0-9a-z._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,64}'
const INVITE_EMAIL = new RegExp(`^${INVITE_EMAIL_PATTERN}$`)

/** Spaces around the address are ignored (it is saved trimmed and in lower case). */
export function inviteEmailValid(email: unknown): boolean {
  return INVITE_EMAIL.test(text(email))
}

export const INVITE_NAMES_REQUIRED_MESSAGE = 'First name and surname are required.'
export const INVITE_EMAIL_INVALID_MESSAGE = 'Enter a valid email address.'
export const INVITE_TRADE_REQUIRED_MESSAGE = 'Trade is required.'

/** Edit user's refusal of a changed trade that is not complete (`editUserTradeError`). */
export const EDIT_USER_TRADE_REQUIRED_MESSAGE = 'Please choose a trade type. If you select Other, enter the trade name.'

type StaffTradeFields = { tradeTypePreset?: string | null; tradeTypeCustom?: string | null } | null | undefined

/**
 * 1.146.0 (P303): why Edit user cannot save the trade, or null. Only a trade the viewer changed is judged, so a person
 * stored with none, or with "Other" and no name, never blocks another change. The save is `userProfileWriteFields` with
 * `tradeTypePreset` / `tradeTypeCustom` (null when cleared), then the copy on the person's own roster row
 * (`linkedRosterRowFor`, `linkedRosterRowProfileFields`).
 * Web asks it too since point 85 (26 Dec); before, web saved the empty trade.
 */
export function editUserTradeError(before: StaffTradeFields, after: StaffTradeFields): string | null {
  const same = (['tradeTypePreset', 'tradeTypeCustom'] as const).every((key) => text(before?.[key]) === text(after?.[key]))
  return same || staffTradeComplete(after?.tradeTypePreset, after?.tradeTypeCustom) ? null : EDIT_USER_TRADE_REQUIRED_MESSAGE
}

/** What stops Add user going past the person's details, or null. A trade is needed when `inviteNeedsTrade`. */
export function inviteDetailsError(
  draft: {
    firstName?: string | null
    surname?: string | null
    email?: string | null
    level?: 'admin' | 'manager' | 'operative' | null
    tradeTypePreset?: string | null
    tradeTypeCustom?: string | null
  } | null | undefined
): string | null {
  if (!text(draft?.firstName) || !text(draft?.surname)) return INVITE_NAMES_REQUIRED_MESSAGE
  if (!inviteEmailValid(draft?.email)) return INVITE_EMAIL_INVALID_MESSAGE
  if (inviteNeedsTrade(draft?.level) && !staffTradeComplete(draft?.tradeTypePreset, draft?.tradeTypeCustom)) return INVITE_TRADE_REQUIRED_MESSAGE
  return null
}

/** The most annual leave days a person can be given. */
export const ADD_USER_LEAVE_DAYS_MAX = 366

/** The leave days to store: what was typed (a comma reads as a decimal point), at most 366; blank, 0 or words = the organisation's default. */
export function addUserLeaveDays(typed: string | number | null | undefined, orgDefaults: { daysPerYear?: number | null } | null | undefined): number {
  const value = typeof typed === 'number' ? typed : text(typed) ? Number(text(typed).replace(/,/g, '.')) : NaN
  if (!Number.isFinite(value) || value <= 0) return finite(orgDefaults?.daysPerYear) ?? 25
  return Math.min(ADD_USER_LEAVE_DAYS_MAX, value)
}

/**
 * A person's own days of leave a year, asked before the save (Add user, a ghost, Edit user). More than 365 and less
 * than 0 are refused with the message of the company's own setting (`LEAVE_DAYS_PER_YEAR_MESSAGE`); before, more than
 * that was cut, or replaced by the company's days, without a word. A person may have 0 days, unlike the company's own
 * setting (`annualLeaveDaysPerYearCheck`). Nothing typed, or words, is the company's days as in `addUserLeaveDays`.
 */
export function addUserLeaveDaysCheck(
  typed: string | number | null | undefined,
  orgDefaults: { daysPerYear?: number | null } | null | undefined
): { days: number; message: null } | { days: null; message: string } {
  const value = typeof typed === 'number' ? typed : text(typed) ? Number(text(typed).replace(/,/g, '.')) : NaN
  if (!Number.isFinite(value)) return { days: addUserLeaveDays('', orgDefaults), message: null }
  return value < 0 || value > LEAVE_DAYS_PER_YEAR_MAX ? { days: null, message: LEAVE_DAYS_PER_YEAR_MESSAGE } : { days: value, message: null }
}

/**
 * The line managers Add user starts with: an admin or manager adding an operative (a ghost included) starts with
 * themself (1.132.0, row 1 / P284, owner 20 Dec: admins too, the iPhone way; before, managers only). They can change it
 * before saving.
 */
export function addUserDefaultLineManagers(
  viewer: Row | null | undefined,
  options: { level?: 'admin' | 'manager' | 'operative' | null; ghost?: boolean | null } | null | undefined
): string[] {
  const id = text(viewer?.id)
  const level = viewer ? permissionLevelOf(viewer) : null
  if (!id || (level !== 'manager' && level !== 'admin')) return []
  return options?.ghost === true || options?.level === 'operative' ? [id] : []
}

export type InvitePlaceholderCreate =
  | { ok: true; path: string; documentId: string; set: Row; serverTimeFields: string[]; withWriteMetadata: true }
  | { ok: false; errors: string[] }

/**
 * The whole placeholder `users/{userId}` of an invite, from the invitation as stored (`invitationCreateFields`), so
 * every app writes the same person. Pay is split afterwards as before (`sharedDocumentPayWrite`,
 * `payProfileWriteFieldsFromProfileWrite`). Line managers are written for every level; `timesheetsEnabled` is the
 * invitation's, else `defaultTimesheetsEnabled`; leave days are kept inside 0–366 and left out when the invitation has
 * none (readers use the organisation's defaults, §8). Refused without an id, email, organisation or level.
 */
export function invitePlaceholderUserCreateFields(
  invitation: Row | null | undefined,
  options: { userId: string }
): InvitePlaceholderCreate {
  const row = invitation ?? {}
  const userId = text(options?.userId)
  const email = text(row.email).toLowerCase()
  const organizationId = text(row.organizationId)
  const permissions: Record<string, boolean> = {}
  if (row.permissions && typeof row.permissions === 'object')
    for (const [key, value] of Object.entries(row.permissions)) if (typeof value === 'boolean' && key !== 'isSuperAdmin') permissions[key] = value
  const stored = text(row.role).toLowerCase()
  const level = ['admin', 'manager', 'operative'].includes(stored)
    ? stored
    : permissions.adminAccess ? 'admin' : permissions.manager ? 'manager' : permissions.operativeMode ? 'operative' : ''
  const errors: string[] = []
  if (!userId || userId.includes('/')) errors.push('missing_id')
  if (!email) errors.push('missing_email')
  if (!organizationId) errors.push('missing_organization')
  if (!level) errors.push('missing_level')
  if (errors.length > 0) return { ok: false, errors }
  const employmentType = normalizeEmploymentType(row.employmentType)
  const set: Row = {
    email,
    organizationId,
    role: level,
    firstName: text(row.firstName),
    surname: text(row.surname),
    ...invitePlaceholderUserWriteFields(),
    employmentType,
    permissions,
    ...permissions,
    timesheetsEnabled:
      typeof row.timesheetsEnabled === 'boolean'
        ? row.timesheetsEnabled
        : defaultTimesheetsEnabled({ operativeMode: permissions.operativeMode === true, employmentType }),
  }
  // 1.160.0: an admin is saved with no trade, whatever an older invitation stores.
  const tradeKeys = inviteNeedsTrade(level) ? ['tradeTypePreset', 'tradeTypeCustom'] : []
  for (const key of ['mobileNumber', ...tradeKeys, 'annualLeaveYearAllowanceKey']) if (text(row[key])) set[key] = text(row[key])
  const listed = (Array.isArray(row.assignedManagerUserIds) ? row.assignedManagerUserIds : []).map(text).filter(Boolean)
  const managers = listed.length > 0 ? listed : [text(row.assignedManagerUserId)].filter(Boolean)
  if (row.hasNoLineManager === true) set.hasNoLineManager = true
  else if (managers.length > 0) Object.assign(set, { assignedManagerUserIds: managers, assignedManagerUserId: managers[0], hasNoLineManager: false })
  const rates = readStoredRates({ payBasis: row.payBasis as never, dayRate: row.dayRate as never, hourlyRate: row.hourlyRate as never })
  if (rates.payBasis === 'hourly' && rates.hourlyRate != null) Object.assign(set, { payBasis: 'hourly', hourlyRate: rates.hourlyRate })
  else if (rates.payBasis === 'day' && rates.dayRate != null) Object.assign(set, { payBasis: 'day', dayRate: rates.dayRate })
  if (typeof row.annualLeaveEnabled === 'boolean') set.annualLeaveEnabled = row.annualLeaveEnabled
  if (typeof row.annualLeaveCarriesOver === 'boolean') set.annualLeaveCarriesOver = row.annualLeaveCarriesOver
  const days = finite(row.annualLeaveDaysPerYear)
  if (days !== null) set.annualLeaveDaysPerYear = Math.min(ADD_USER_LEAVE_DAYS_MAX, Math.max(0, days))
  for (const key of ['annualLeaveYearStartMonth', 'annualLeaveYearEndMonth']) {
    const month = finite(row[key])
    if (month !== null) set[key] = Math.min(12, Math.max(1, Math.round(month)))
  }
  const allowance = finite(row.annualLeaveYearAllowance)
  if (allowance !== null) set.annualLeaveYearAllowance = allowance
  return { ok: true, path: `users/${userId}`, documentId: userId, set, serverTimeFields: ['createdAt', 'updatedAt'], withWriteMetadata: true }
}

/** "Operative added" to the admins once an operative (by invite or a ghost) is saved, in the iPhone's words; never the person who added them. */
export function operativeCreatedNotices(
  person: { id: string; firstName?: string | null; surname?: string | null; email?: string | null },
  context: { actorUserId: string; actorEmail?: string | null; organizationId: string; roster: Parameters<typeof companyActivityNoticeRows>[0]['roster'] }
): CompanyActivityNoticeRow[] {
  const id = text(person?.id)
  if (!id) return []
  const name = [text(person.firstName), text(person.surname)].filter(Boolean).join(' ') || text(person.email) || 'Someone'
  return companyActivityNoticeRows({
    type: 'operative_created',
    title: 'Operative added',
    message: `${name} was added as an operative.`,
    key: `operativeInvited|${id}`,
    relatedId: id,
    organizationId: context?.organizationId,
    actorUserId: context?.actorUserId,
    actorEmail: context?.actorEmail,
    roster: context?.roster,
  })
}

/** 1.198.0: "New Manager Created" to the admins once a manager is added, in the iPhone's words; never the person who added them. */
export function managerCreatedNotices(
  person: { id: string; firstName?: string | null; surname?: string | null; email?: string | null },
  context: {
    /** Who added them: `id`, `email` and the name fields `noticePersonName` reads. */
    actor: { id: string; email?: string | null } & NonNullable<Parameters<typeof noticePersonName>[0]>
    organizationId: string
    roster: Parameters<typeof companyActivityNoticeRows>[0]['roster']
  }
): CompanyActivityNoticeRow[] {
  const id = text(person?.id)
  if (!id) return []
  return companyActivityNoticeRows({
    type: 'manager_created',
    title: 'New Manager Created',
    message: `${noticePersonName(context?.actor)} created a new manager: ${noticePersonName(person)}`,
    key: `managerCreated|${id}`,
    relatedId: id,
    organizationId: context?.organizationId,
    actorUserId: context?.actor?.id,
    actorEmail: context?.actor?.email,
    roster: context?.roster,
  })
}
