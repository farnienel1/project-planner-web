/**
 * Rulebook §11 (Android P23, item 24): the "User roles" line of Organisation settings on a phone, from the iPhone's
 * `OrganisationSettingsHubView.roleCountsSubtitle`. The website's own line counts and words differently and stays.
 */
import { documentBool } from './peopleDocuments'
import { effectivePermissions } from './permissionLevels'

export type OrganisationRoleCounts = {
  /** Super admins and admins. */
  admins: number
  /** The manager flag on, outside operative mode, not an admin. */
  managers: number
  operatives: number
  /** "2 admin · 3 managers · 14 ops": the same words for one and for many. */
  text: string
}

/**
 * `users`: the company's roster (one row a person with `rosterPeople`, then `listedRosterUsers`), as stored or as
 * `parseUserDocument` returns it: two rows of one person count twice. Inactive ones are left out.
 */
export function organisationRoleCounts(users: ReadonlyArray<unknown> | null | undefined): OrganisationRoleCounts {
  let admins = 0
  let managers = 0
  let operatives = 0
  for (const user of users ?? []) {
    if (!user || typeof user !== 'object') continue
    if (documentBool((user as Record<string, unknown>).isActive) === false) continue
    const permissions = effectivePermissions(user)
    if (permissions.adminAccess) admins += 1
    else if (permissions.operativeMode) operatives += 1
    else if (permissions.manager) managers += 1
  }
  return { admins, managers, operatives, text: `${admins} admin · ${managers} managers · ${operatives} ops` }
}
