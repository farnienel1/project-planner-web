/**
 * Android P695 (rulebook §11): who may pass Super Admin on, and to whom. Moved from web (`lib/staff/superAdminTransfer.ts`,
 * `EditUserProfile.tsx`). What passing it on writes is `superAdminTransferWrites`.
 */
import { compareNameThenId } from './nameOrder'
import { ownCompanyIsAnother } from './orgLineManagers'
import { editUserAccess } from './userForms'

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
}

type NamedPerson = { firstName?: string | null; surname?: string | null; email?: string | null }

/** First name and surname, else the email. */
const shownName = (person: NamedPerson | null | undefined): string => {
  const spaced = (value: string) => value.replace(/\s+/g, ' ').trim()
  return spaced(`${person?.firstName ?? ''} ${person?.surname ?? ''}`) || spaced(person?.email ?? '')
}

/**
 * The people who may become Super Admin, in the order shown (1.188.0: by name, the email for somebody without one;
 * capitals do not count, then by id): another administrator who has signed up, is
 * active and is not in operative mode, each email once. `roster` is the folded roster (`rosterPeople`), its rows as
 * `parseUserDocument` reads them, so a stray operative-mode flag on an administrator is already ignored. 1.179.0: with
 * `organizationId` (the open company), never somebody whose own company is another one: it would mark them there.
 */
export function superAdminSuccessors<T extends SuperAdminSuccessorRow>(
  roster: ReadonlyArray<T> | null | undefined,
  currentUserId: string,
  options?: { organizationId?: unknown } | null
): T[] {
  const seen = new Set<string>()
  const rows: T[] = []
  for (const row of roster ?? []) {
    if (!row?.id || row.id === currentUserId) continue
    const key = (row.email ?? '').trim().toLowerCase() || `id:${row.id}`
    if (seen.has(key) || seen.has(row.id)) continue
    if (row.permissions?.operativeMode) continue
    if (!row.permissions?.adminAccess && row.role !== 'admin') continue
    if (row.passwordSet === false || row.isActive === false) continue
    if (ownCompanyIsAnother({ organizationId: options?.organizationId, homeOrganizationId: row.homeOrganizationId || row.organizationId })) continue
    seen.add(key)
    seen.add(row.id)
    rows.push(row)
  }
  return rows.sort((a, b) => compareNameThenId({ name: shownName(a), id: a.id }, { name: shownName(b), id: b.id }))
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
