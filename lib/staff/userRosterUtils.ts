import type { User } from '@/types'
import {
  isAnonymisedDeletedProfile,
  listedRosterUsers,
  matchesRosterSegment as canonicalMatchesRosterSegment,
  peopleSearch,
  rosterPeople,
  rosterStatusLabel as canonicalRosterStatusLabel,
  rosterListFor,
  type RosterDocument,
  type RosterListKind,
  type RosterListRow,
  type RosterSegment,
  type RosterSegmentProfile,
} from '@/lib/canonical'
import { isPendingPerson } from '@/lib/staff/pendingPeople'
import { findUserByAnyId, isRoleOnlyPersonName, rosterDisplayName } from '@/lib/canonical/dailyOverviewPeople'

// Rulebook 1.118.0 (P16): moved into the rulebook (`lib/canonical/dailyOverviewPeople.ts`) for `dailyOverviewDay`.
export { findUserByAnyId, isRoleOnlyPersonName, rosterDisplayName }

export type { RosterSegment }


function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

function rosterProfile(user: User): RosterSegmentProfile {
  return {
    email: user.email,
    firstName: user.firstName,
    surname: user.surname,
    passwordSet: user.passwordSet,
    isActive: user.isActive,
    mobileNumber: user.mobileNumber,
    ghost: user.ghost === true,
  }
}

/** Canonical UserRosterSegment.matches — do not keep a second passwordSet calculator. */
export function matchesRosterSegment(user: User, segment: RosterSegment): boolean {
  return canonicalMatchesRosterSegment(rosterProfile(user), segment)
}

/** Current warnings / Daily Overview / scheduling pickers. People lists still show Inactive. */
export function isCurrentLabourUser(user: User): boolean {
  return !isAnonymisedDeletedProfile(rosterProfile(user))
}

export function isCurrentLabourNamedPerson(person: {
  email?: string | null
  firstName?: string | null
  surname?: string | null
  lastName?: string | null
  name?: string | null
  displayName?: string | null
}): boolean {
  return !isAnonymisedDeletedProfile({
    email: person.email,
    firstName: person.firstName,
    surname: person.surname || person.lastName,
    name: person.name,
    displayName: person.displayName,
  })
}

export function rosterStatusLabel(user: User): 'Active' | 'Inactive' | 'Pending' {
  return canonicalRosterStatusLabel(rosterProfile(user))
}

export function listedUsersForRoster(
  users: readonly User[],
  claimedEmails?: readonly string[] | null
): User[] {
  return listedRosterUsers(users, claimedEmails)
}

function listedDedupe(users: readonly User[], claimedEmails?: readonly string[] | null): User[] {
  return listedRosterUsers(dedupeUsersByEmail(users), claimedEmails)
}

function directoryAdmin(user: User): boolean {
  return user.isSuperAdmin === true || user.permissions?.adminAccess === true || user.role === 'admin'
}

function rosterDocument(user: User): RosterDocument {
  return {
    id: user.id,
    email: user.email,
    passwordSet: user.passwordSet,
    isActive: user.isActive,
    firstName: user.firstName,
    surname: user.surname,
    admin: directoryAdmin(user),
    listed: Boolean(directoryAdmin(user) || user.permissions?.manager || user.permissions?.operativeMode),
    updatedAtMs: user.updatedAt instanceof Date ? user.updatedAt.getTime() : null,
    formerUserIds: user.formerUserIds ?? [],
  }
}

/** The rulebook's `rosterPeople` over these profiles: which id each email keeps, and every folded id. */
function foldedRoster(users: readonly User[]) {
  return rosterPeople(users.map(rosterDocument))
}

/**
 * Every user id that shares an email points at the account dedupe keeps.
 * A manager booking stored on the other profile must not become a person named "Manager".
 */
export function aliasIdsForRoster(users: readonly User[]): Record<string, string> {
  const { userIdAliases } = foldedRoster(users)
  const aliases: Record<string, string> = {}
  for (const user of users) aliases[user.id] = userIdAliases[user.id] || user.id
  return aliases
}

/** Every profile id that is the same person as `userId`, including the other document that shares the email. */
export function samePersonIds(
  userId: string,
  users: readonly User[],
  aliases?: Record<string, string>
): Set<string> {
  const ids = new Set<string>()
  if (userId.trim()) ids.add(userId.trim())
  const user = findUserByAnyId(users, userId, aliases)
  const email = normalizeEmail(user?.email || '')
  if (email) {
    for (const row of users) {
      if (normalizeEmail(row.email) === email) ids.add(row.id)
    }
  }
  for (const [alias, kept] of Object.entries(aliases || {})) {
    if (ids.has(alias) || ids.has(kept)) {
      ids.add(alias)
      ids.add(kept)
    }
  }
  return ids
}

/**
 * One profile per email: the rulebook's `rosterPeople` chooses which document is kept (signed in, listed,
 * named, active, then newest). The kept profile is returned unchanged; its folded ids are in `aliasIdsForRoster`.
 */
export function dedupeUsersByEmail(users: readonly User[]): User[] {
  const byId = new Map<string, User>()
  for (const user of users) if (!byId.has(user.id)) byId.set(user.id, user)
  return foldedRoster(users).people.flatMap((row) => {
    const user = byId.get(row.id)
    return user ? [user] : []
  })
}

/** The rulebook's `RosterListRow` for a web `User` (rulebook 1.23.0 §11, `rosterListFor`). */
function rosterListRow(user: User): RosterListRow & { user: User } {
  return {
    ...rosterProfile(user),
    id: user.id,
    role: user.role ?? null,
    isSuperAdmin: user.isSuperAdmin ?? null,
    permissions: (user.permissions ?? null) as unknown as Record<string, unknown> | null,
    updatedAtMs: user.updatedAt instanceof Date ? user.updatedAt.getTime() : null,
    formerUserIds: user.formerUserIds ?? [],
    user,
  }
}

/** Rulebook 1.23.0 §11 `rosterListFor`: the people on the Operatives, Managers or Admins list, one per email, by name. */
export function usersOnRosterList(
  kind: RosterListKind,
  users: readonly User[],
  claimedEmails?: readonly string[] | null
): User[] {
  return rosterListFor(kind, users.map(rosterListRow), claimedEmails).map((row) => row.user)
}

/** Operatives list (rulebook 1.23.0 §11): the operative level (`rosterListFor('operatives', …)`). */
export function getOperativeModeUsers(
  users: User[],
  claimedEmails?: readonly string[] | null
): User[] {
  return usersOnRosterList('operatives', users, claimedEmails)
}

/** Admins and managers for job View access — admins stay in Managers even if they also have operative mode. */
export function getVisibilityManagerUsers(
  users: User[],
  claimedEmails?: readonly string[] | null
): User[] {
  return listedDedupe(
    users.filter((user) => user.permissions?.adminAccess || user.isSuperAdmin || user.permissions?.manager),
    claimedEmails
  ).sort((a, b) =>
    `${a.firstName} ${a.surname}`.localeCompare(`${b.firstName} ${b.surname}`, undefined, {
      sensitivity: 'base',
    })
  )
}

/** Everyone who is not in the Managers tab — so View lists the whole organisation. */
export function getVisibilityOperativeUsers(
  users: User[],
  claimedEmails?: readonly string[] | null
): User[] {
  const managerIds = new Set(getVisibilityManagerUsers(users, claimedEmails).map((user) => user.id))
  return listedDedupe(
    users.filter((user) => !managerIds.has(user.id)),
    claimedEmails
  ).sort((a, b) =>
    `${a.firstName} ${a.surname}`.localeCompare(`${b.firstName} ${b.surname}`, undefined, {
      sensitivity: 'base',
    })
  )
}

/** Admins and managers (not operative-mode) — used by pickers / scheduling. */
export function getManagerUsers(
  users: User[],
  claimedEmails?: readonly string[] | null
): User[] {
  return listedDedupe(
    users.filter((user) => {
      if (user.permissions?.operativeMode) return false
      return user.permissions?.adminAccess || user.isSuperAdmin || user.permissions?.manager
    }),
    claimedEmails
  ).sort((a, b) =>
    `${a.firstName} ${a.surname}`.localeCompare(`${b.firstName} ${b.surname}`, undefined, {
      sensitivity: 'base',
    })
  )
}

/**
 * Managers list (rulebook 1.23.0 §11): the manager level (`rosterListFor('managers', …)`) — the manager flag, the
 * manager role, or no level flag at all; never an admin (by flag or role) or an operative.
 */
export function getManagersRosterUsers(
  users: User[],
  claimedEmails?: readonly string[] | null
): User[] {
  return usersOnRosterList('managers', users, claimedEmails)
}

/**
 * The search box of Manage Users, Operatives and Managers: the rulebook's `peopleSearch` (§11), so every word typed is
 * looked for in the name, the email and the phone number, best match first; nothing typed, everybody by name. `phones`
 * is the number the page shows for a person when their own profile has none.
 */
export function searchRoster(users: ReadonlyArray<User>, search: string, phones?: Record<string, string>): User[] {
  const people = users.map((user) => ({
    firstName: user.firstName,
    surname: user.surname,
    email: user.email,
    mobileNumber: phones?.[user.id] || user.mobileNumber,
    user,
  }))
  return peopleSearch({ people, query: search }).map((row) => row.user)
}

export function emptyRosterTitle(
  segment: RosterSegment,
  kind: 'operatives' | 'managers',
  hasAny: boolean
): string {
  if (!hasAny) {
    return kind === 'operatives' ? 'No Operatives Added Yet' : 'No managers added yet'
  }
  switch (segment) {
    case 'active':
      return kind === 'operatives' ? 'No Active Operatives' : 'No Active Managers'
    case 'inactive':
      return kind === 'operatives' ? 'No Inactive Operatives' : 'No Inactive Managers'
    case 'pending':
      return kind === 'operatives' ? 'No Pending Operatives' : 'No Pending Managers'
  }
}
