/**
 * Rulebook 1.201.1 §11 (Android P968; owner 24 Nov and 27 Dec, point 5): a manager with Operatives in the open company
 * whose own company is another one. The security rules refuse them adding, switching off and deleting people, pay, the
 * line manager, the allowance and the contact details, and take this company's name for an operative and what is on the
 * operative's `operatives` row. Before 1.201.1 the website and the iPhone each put this check together themselves.
 */
import { memberNameWriterManagesOperative } from './memberNames'
import { ownCompanyIsAnother } from './orgLineManagers'
import { isSuperAdminHere } from './orgRoster'
import { documentOrganizationId } from './peopleDocuments'
import { canManageOperatives, permissionLevelOf } from './permissionLevels'

type Row = Record<string, unknown>

const record = (value: unknown): Row => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Row) : {})
/** Their own company: `homeOrganizationId`, else the one a stored users document names. */
const ownCompanyOf = (person: Row): unknown => person.homeOrganizationId || person.organizationId

/** The company a stored `organizationId` names: an id, a path ending `organizations/{id}`, or a reference. */
function companyKey(value: unknown): string {
  const text = (typeof value === 'string' ? value : documentOrganizationId(value) ?? '').trim()
  return (/(?:^|\/)organizations\/([^/]+)$/.exec(text)?.[1] ?? text).toLowerCase()
}

/**
 * The person's side of firestore.rules `managerMayManageOperative` / `manageableOperative`: whether the security rules let
 * an Operatives manager of `organizationId` write this account. It names that company; it is an operative's
 * (`operativeMode` true or 1 at the top level or in `permissions`, or the stored role exactly `operative`); and it holds
 * no role `admin` or `manager`, and no `isSuperAdmin`, `adminAccess` or `manager` in either place.
 * An app that passes a parsed person passes what is stored as `storedRole` and `storedPrivilegeFlags`: a parsed
 * operative's `manager` always reads off.
 */
export function manageableOperative(person: unknown, organizationId: unknown): boolean {
  const row = record(person)
  const open = companyKey(organizationId)
  if (!open || companyKey(ownCompanyOf(row)) !== open) return false
  const places = row.storedPrivilegeFlags ? [record(row.storedPrivilegeFlags)] : [row, record(row.permissions)]
  const on = (key: string) => places.some((place) => place[key] === true || place[key] === 1)
  const role = row.storedRole ?? row.role
  if (role === 'admin' || role === 'manager') return false
  if (row.isSuperAdmin === true || ['isSuperAdmin', 'adminAccess', 'manager'].some(on)) return false
  return on('operativeMode') || role === 'operative'
}

export type VisitingOperativesManagerAccess = {
  /** The viewer is one: what the security rules refuse them is not offered (adding, switching off, deleting, pay, …). */
  visiting: boolean
  /** They may change the name this company uses for the person (`memberNames/{uid}`). */
  editsName: boolean
  /** They may change the person's qualifications (the person's `operatives` row). */
  editsQualifications: boolean
}

/**
 * Whether the viewer is a manager with Operatives whose own company is another one, and what they may change of `person`
 * (missing: only `visiting` is answered). Never one: an admin, the Super Admin, an operative, a manager without
 * Operatives, a manager in their own company, and anybody whose own company is not known.
 * They edit any operative of the open company, whatever that person's own company; never its Super Admin
 * (`isSuperAdminHere`), nor an account of this company that also holds a manager or admin flag (`manageableOperative`):
 * the security rules refuse those.
 * Both people as read for the open company (level and switches there), with `homeOrganizationId`, the company their
 * account names, and the person's `id`. An account that names none is given the open company as `organizationId`.
 * The options' `organizationId` and `creatorUserId` are the open company's.
 */
export function visitingOperativesManagerAccess(
  viewer: unknown,
  person: unknown,
  options: { organizationId?: unknown; creatorUserId?: unknown } | null | undefined
): VisitingOperativesManagerAccess {
  const manager = record(viewer)
  const target = record(person)
  const organizationId = documentOrganizationId(options?.organizationId)
  const isElsewhere = (row: Row) => ownCompanyIsAnother({ organizationId, homeOrganizationId: ownCompanyOf(row) })
  const visiting =
    permissionLevelOf(manager) === 'manager' && manager.organizationSuperAdmin !== true && canManageOperatives(manager) && isElsewhere(manager)
  const edits =
    visiting &&
    !isSuperAdminHere({ organizationId, creatorUserId: options?.creatorUserId, person: target }) &&
    // The mark of a Super Admin elsewhere does not count here (1.191.0).
    memberNameWriterManagesOperative({ writer: manager, subject: { ...target, isSuperAdmin: false } }) &&
    (isElsewhere(target) || manageableOperative(target, organizationId))
  return { visiting, editsName: edits, editsQualifications: edits }
}
