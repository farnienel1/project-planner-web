import type { Operative, User } from '@/types'
import type { CompanyEmailClaims } from '@/lib/canonical/operativeRowGiven'
import { preferredOperativeRow } from '@/lib/canonical/operativeRowPreference'
import { isPlaceholderOperativeRow } from '@/lib/canonical/operativeQualifications'
import { accountForNewEntry, qualificationRowPlan, type QualificationRowPlan } from '@/lib/canonical/qualificationLibrary'
import type { PermissionLevel } from '@/lib/canonical/permissionLevels'
import { timesheetLinkedOperative, type TimesheetPayrollOperative } from '@/lib/canonical/timesheetPayrollLines'
import { getOperativeModeUsers, isCurrentLabourNamedPerson } from '@/lib/staff/userRosterUtils'

export { getOperativeModeUsers }

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

/** Legacy roster rows created during org setup — same rules as iOS OperativeStore.allOperatives. */
/** A placeholder `operatives` row: the rulebook's `isPlaceholderOperativeRow` (rulebook 1.73.0). */
export function isPlaceholderOperative(operative: Operative): boolean {
  return isPlaceholderOperativeRow(operative)
}

export function filterRealOperatives(operatives: Operative[]): Operative[] {
  return operatives.filter((operative) => !isPlaceholderOperative(operative))
}

/** One row per email: the rulebook's `preferredOperativeRow`, so a newer empty duplicate never hides a certificate. Display only. */
export function dedupeOperativesByEmail(operatives: Operative[]): Operative[] {
  const byEmail = new Map<string, Operative>()

  for (const operative of filterRealOperatives(operatives)) {
    const email = normalizeEmail(operative.email)
    if (!email) continue
    const existing = byEmail.get(email)
    byEmail.set(email, existing ? preferredOperativeRow(existing, operative) : operative)
  }

  return Array.from(byEmail.values())
}

/** The user account that owns this roster operative (same email). */
export function findUserForOperative(operative: Operative | undefined, users: User[]): User | undefined {
  if (!operative) return undefined
  // Rulebook 1.34.0: a converted no-login row keeps its id as the ghost's users id (its email is cleared).
  const sameId = users.find((user) => user.id.toLowerCase() === operative.id.toLowerCase() && user.ghost === true)
  if (sameId) return sameId
  const email = normalizeEmail(operative.email)
  if (!email) return undefined
  return (
    users.find((user) => normalizeEmail(user.email) === email && user.permissions.operativeMode) ||
    users.find((user) => normalizeEmail(user.email) === email)
  )
}

/** Full Edit User for a roster operative — same page as Manage Operatives. */
export function editUserHrefForOperative(
  operativeId: string,
  operatives: Operative[],
  users: User[]
): string {
  const operative =
    operatives.find((row) => row.id === operativeId) ||
    operatives.find((row) => row.id.toLowerCase() === operativeId.toLowerCase())
  const user = findUserForOperative(operative, users)
  if (user) return `/dashboard/users/${user.id}/edit?from=operatives`
  return `/dashboard/operatives/${operativeId}/edit`
}

/** The `operatives` row shown as this login's own: the rulebook's `timesheetLinkedOperative` (1.136.0, P232). */
export function findOperativeForUser(user: User, operatives: Operative[]): Operative | undefined {
  return timesheetLinkedOperative(user, operatives as unknown as TimesheetPayrollOperative[]) as unknown as Operative | undefined
}

/**
 * Which `operatives` row this login's qualifications are kept on (`qualificationRowPlan`, P674). `users`: every users
 * document of the company (the unfolded roster), so an old login's row is found and a colleague's is not taken (1.184.0).
 */
export function qualificationRowPlanForUser(user: User, operatives: Operative[], users: User[] = [], viewerLevel?: PermissionLevel | null, emailClaims?: CompanyEmailClaims | null): QualificationRowPlan {
  // A list still loading is refused by the save (`patchOperativeQualifications`), never by the page.
  return qualificationRowPlan({ person: user, operatives: operatives as unknown as TimesheetPayrollOperative[], users, viewerLevel, emailClaims, listLoaded: true })
}

/**
 * The row of `qualificationRowPlanForUser`. With none yet, a draft of the row the first save makes
 * (`qualificationRowCreateDocument`); nobody without an email gets one. 1.179.0: with the open company, the draft of
 * somebody whose own company is another one has neither the pay nor the status of their account (`accountForNewEntry`).
 */
export function operativeRecordForUser(user: User, operatives: Operative[], organizationId?: string, users: User[] = [], emailClaims?: CompanyEmailClaims | null): Operative | undefined {
  const plan = qualificationRowPlanForUser(user, operatives, users, null, emailClaims)
  if (plan.decision === 'existing') return operatives.find((row) => row.id === plan.rowId)
  if (plan.decision !== 'create') return undefined
  const now = new Date()
  const { payBasis, dayRate, hourlyRate, isActive } = accountForNewEntry(user as Partial<User>, {
    organizationId,
    homeOrganizationId: user.homeOrganizationId || user.organizationId,
  })
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.surname,
    email: user.email,
    phone: user.mobileNumber,
    startDate: user.createdAt || now,
    hourlyRate: hourlyRate ?? 0,
    dayRate,
    payBasis,
    skills: [],
    qualifications: [],
    qualificationExpiryDates: {},
    qualificationCertificateURLs: {},
    isActive: isActive !== false,
    tradeTypePreset: user.tradeTypePreset,
    tradeTypeCustom: user.tradeTypeCustom,
    createdAt: user.createdAt || now,
    updatedAt: now,
    organizationId: user.organizationId,
  }
}

/** Every operative document for this email. Bookings can sit on a duplicate row. */
export function operativeIdsForEmail(operatives: Operative[], email: string | null | undefined): string[] {
  const key = normalizeEmail(email || '')
  if (!key) return []
  const ids: string[] = []
  for (const operative of filterRealOperatives(operatives)) {
    if (!operative.id || normalizeEmail(operative.email) !== key) continue
    if (!ids.includes(operative.id)) ids.push(operative.id)
  }
  return ids
}

/**
 * iOS ScheduleOperativeView.selectableOperatives — active roster operatives, excluding placeholders.
 */
export function getActiveOperativesForScheduling(operatives: Operative[]): Operative[] {
  const realOperatives = dedupeOperativesByEmail(operatives).filter(isCurrentLabourNamedPerson)
  const active = realOperatives.filter((operative) => operative.isActive !== false)
  return active.length > 0 ? active : realOperatives
}

export function countActiveOperativeUsers(users: User[]): number {
  return getOperativeModeUsers(users).filter((user) => user.passwordSet && user.isActive).length
}

export function getLinkedOperatives(operatives: Operative[], users: User[]): Operative[] {
  return getOperativeModeUsers(users)
    .map((user) => findOperativeForUser(user, operatives))
    .filter((operative): operative is Operative => operative !== undefined)
}
