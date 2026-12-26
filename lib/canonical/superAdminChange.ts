/**
 * Android P695 (rulebook §11): who may pass Super Admin on, and to whom. Moved from web (`lib/staff/superAdminTransfer.ts`,
 * `EditUserProfile.tsx`). What passing it on writes is `superAdminTransferWrites`.
 */
import { compareNameThenId } from './nameOrder'
import { ownCompanyIsAnother } from './orgLineManagers'
import { editUserAccess } from './userForms'
import { isGhostUser, rosterSegment, type RosterSegmentProfile } from './userRosterSegment'

/** In place of the list when nobody can be chosen. */
export const SUPER_ADMIN_SUCCESSOR_EMPTY = 'You need another administrator first.'

/** Under "Change Super Admin" (the owner's list, 156: the iPhone's words everywhere). */
export const SUPER_ADMIN_CHANGE_SUBTITLE = 'Pick another administrator to take over.'

/** After it was passed on. `person`: the new Super Admin, as the list showed them; the email when there is no name. */
export function superAdminChangedText(person: { firstName?: unknown; surname?: unknown; email?: unknown } | null | undefined): string {
  const part = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
  const name = [part(person?.firstName), part(person?.surname)].filter(Boolean).join(' ') || part(person?.email)
  return name ? `Ownership transferred. ${name} is now Super Admin.` : 'Ownership transferred.'
}

export type SuperAdminSuccessorRow = {
  id: string
  firstName?: string | null
  surname?: string | null
  email?: string | null
  role?: string | null
  isActive?: boolean | null
  passwordSet?: boolean | null
  permissions?: { adminAccess?: boolean | null; operativeMode?: boolean | null } | null
  /** The company the person's account names, unless `homeOrganizationId` says it. */
  organizationId?: unknown
  homeOrganizationId?: unknown
  /**
   * 1.197.0 (Android P950): true when the app has read `users/{uid}` and it names no company (`documentOrganizationId` of
   * its `organizationId` is null). Left out while that is not known: a company missing here says nothing by itself.
   */
  accountNamesNoCompany?: unknown
  /** 1.196.0: a ghost operative has no app login (`isGhostUser`). */
  ghost?: RosterSegmentProfile['ghost']
}

type NamedPerson = { firstName?: string | null; surname?: string | null; email?: string | null }

/** First name and surname, else the email. */
const shownName = (person: NamedPerson | null | undefined): string => {
  const spaced = (value: string) => value.replace(/\s+/g, ' ').trim()
  return spaced(`${person?.firstName ?? ''} ${person?.surname ?? ''}`) || spaced(person?.email ?? '')
}

/**
 * With the open company given: somebody whose own company is another one, or (1.197.0) whose account is known to name
 * none. The security rules let an admin write only an account that names their company.
 */
const notOfThisCompany = (row: SuperAdminSuccessorRow, organizationId: unknown): boolean =>
  ownCompanyIsAnother({ organizationId, homeOrganizationId: row.homeOrganizationId || row.organizationId }) ||
  (row.accountNamesNoCompany === true && typeof organizationId === 'string' && organizationId.trim() !== '')

/** One person by their email, or by their id without one. */
const personKeyOf = (row: SuperAdminSuccessorRow): string => (row.email ?? '').trim().toLowerCase() || `id:${row.id}`

const byShownName = (a: SuperAdminSuccessorRow, b: SuperAdminSuccessorRow): number =>
  compareNameThenId({ name: shownName(a), id: a.id }, { name: shownName(b), id: b.id })

/**
 * The people who may become Super Admin, in the order shown (1.188.0: by name, the email for somebody without one;
 * capitals do not count, then by id): another administrator who has signed up, is
 * active and is not in operative mode, each email once. `roster` is the people list (`rosterPeople`) and after it, since
 * 1.197.0, every other account, rows as `parseUserDocument` reads them (a stray operative-mode flag on an administrator is
 * already ignored). Of several accounts on one email the first that is of this company decides, so the one the people list
 * keeps: an older copy is never offered in its place. 1.179.0: with
 * `organizationId` (the open company), never somebody whose own company is another one: it would mark them there.
 * 1.196.0: never a ghost, whatever its flags say: nobody can sign in as one. 1.197.0: nor, with `organizationId`, somebody
 * whose account names no company (`accountNamesNoCompany: true`): the security rules would refuse the change.
 */
export function superAdminSuccessors<T extends SuperAdminSuccessorRow>(
  roster: ReadonlyArray<T> | null | undefined,
  currentUserId: string,
  options?: { organizationId?: unknown } | null
): T[] {
  // 1.197.0: nor the signed-in person's own second account: the apps give the unfolded roster.
  const own = (roster ?? []).find((row) => row?.id === currentUserId)
  const seen = new Set<string>(own ? [personKeyOf(own)] : [])
  const rows: T[] = []
  for (const row of roster ?? []) {
    if (!row?.id || row.id === currentUserId) continue
    const key = personKeyOf(row)
    if (seen.has(key) || seen.has(row.id)) continue
    if (notOfThisCompany(row, options?.organizationId)) continue
    seen.add(key)
    seen.add(row.id)
    if (isGhostUser(row) || row.permissions?.operativeMode) continue
    if (!row.permissions?.adminAccess && row.role !== 'admin') continue
    if (row.passwordSet === false || row.isActive === false) continue
    rows.push(row)
  }
  return rows.sort(byShownName)
}

/**
 * 1.196.0: the people who can be made an administrator and the Super Admin in one step ("Or make a member an admin and
 * the super admin" in Delete my account), in the order of `superAdminSuccessors`: active and signed up
 * (`rosterSegment`), each email once. Never a ghost (no app login, so nobody could sign in as the Super Admin), nobody
 * `superAdminSuccessors` already lists, not the signed-in person, and with `organizationId` nobody whose own company is
 * another one and nobody whose account names none (1.197.0). The same `roster` as there.
 */
export function superAdminPromotable<T extends SuperAdminSuccessorRow & RosterSegmentProfile>(
  roster: ReadonlyArray<T> | null | undefined,
  currentUserId: string,
  options?: { organizationId?: unknown } | null
): T[] {
  const people = (roster ?? []).filter((row) => Boolean(row?.id))
  const listed = [...people.filter((row) => row.id === currentUserId), ...superAdminSuccessors(people, currentUserId, options)]
  const seen = new Set(listed.flatMap((row) => [row.id, personKeyOf(row)]))
  const rows: T[] = []
  for (const row of people) {
    const key = personKeyOf(row)
    if (row.id === currentUserId || seen.has(key) || seen.has(row.id)) continue
    if (notOfThisCompany(row, options?.organizationId)) continue
    seen.add(key)
    seen.add(row.id)
    if (isGhostUser(row) || rosterSegment(row) !== 'active') continue
    rows.push(row)
  }
  return rows.sort(byShownName)
}

/**
 * 1.188.0: asked before Super Admin is passed on, because the person who does it cannot undo it. `makeAdmin` when the
 * same press makes the person an administrator first (Delete my account).
 */
export function superAdminChangeQuestion(
  person: NamedPerson | null | undefined,
  options?: { makeAdmin?: boolean | null } | null
): { title: string; message: string; cancel: string; confirm: string } {
  const name = shownName(person)
  const message =
    options?.makeAdmin === true
      ? `${name || 'This person'} will become an administrator and the Super Admin. You will stay an administrator.`
      : `${name || 'This administrator'} will become the Super Admin. You will stay an administrator. Other permission toggles stay as they are.`
  return { title: 'Change Super Admin?', message, cancel: 'Cancel', confirm: 'Change Super Admin' }
}

/**
 * Whether "Change Super Admin" shows, and may be used, on a person's Edit user page: only on the viewer's own page, and
 * only for the Super Admin. The company's creator is one even with no `isSuperAdmin` stored (`editUserAccess`). 1.191.0:
 * given the open `organizationId`, somebody whose own company is another one only as this company's creator.
 */
export function canChangeSuperAdmin(
  viewer: Record<string, unknown> | null | undefined,
  target: Record<string, unknown> | null | undefined,
  options?: { creatorUserId?: string | null; organizationId?: string | null } | null
): boolean {
  if (!viewer?.id || viewer.id !== target?.id) return false
  return editUserAccess(viewer, viewer, options).targetIsSuperAdmin
}
