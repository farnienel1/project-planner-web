import type { Operative, User } from '@/types'
import { ghostBadgeLabel, isBookablePerson, labourBookingKind, personDedupeKey, personSignUpPending } from '@/lib/canonical'
import { labourPersonFromUser } from '@/lib/warnings/unbookedLabourWarnings'
import { getActiveOperativesForScheduling } from '@/lib/operatives/operativeRosterUtils'
import {
  getManagerUsers,
  getOperativeModeUsers,
  isCurrentLabourNamedPerson,
  isCurrentLabourUser,
  isRoleOnlyPersonName,
  rosterDisplayName,
} from '@/lib/staff/userRosterUtils'

export type SchedulablePersonKind = 'operative' | 'manager'

export type SchedulablePerson = {
  id: string
  kind: SchedulablePersonKind
  name: string
  email: string
  badge: string
  /** Rulebook 1.34.0 `ghostBadgeLabel`: "No app login" for a ghost operative. */
  ghostBadge?: string
}

function emailKey(value: string | undefined): string {
  return (value || '').trim().toLowerCase()
}

function roleBadge(user: User | undefined): string {
  if (!user) return 'Operative'
  if (user.permissions.adminAccess || user.isSuperAdmin) return 'Admin'
  if (user.permissions.manager) return 'Manager'
  return 'Operative'
}

function bookingKindOf(user: User) {
  return labourBookingKind(labourPersonFromUser(user, null))
}

/**
 * Operatives-list user documents (`getOperativeModeUsers`) that can be booked: rulebook 1.102.0 `isBookablePerson` — a
 * current person (never an anonymised Deleted user), active and signed up. Owner decision 2 Dec (a): a pending invite
 * (`personSignUpPending`: `passwordSet` not true, or status pending) is never offered for a new booking; a ghost is.
 */
function schedulableOperativeListUsers(users: User[]): User[] {
  // `labourBookingKind` is the same split `unbookedLabourRows` uses, so a user who is never
  // flagged as unbooked labour is not offered here either.
  return getOperativeModeUsers(users).filter(
    (user) => isCurrentLabourUser(user) && isBookablePerson(user) && bookingKindOf(user) === 'operative'
  )
}

/**
 * iOS ScheduleBookablePersonBuilder: one row per email.
 * Roster operatives come first (badge Admin/Manager/Operative from the linked user).
 * Operatives-list user documents with no operative record sharing that email follow
 * (never a pending invite, rulebook 1.102.0). Their bookings use the user document id,
 * the same host id `operativeRecordForUser` uses when no catalogue row exists.
 * Manager/admin app users without a roster profile are appended once.
 */
export function buildSchedulablePeople(
  operatives: Operative[],
  users: User[]
): SchedulablePerson[] {
  // Rulebook 1.102.0 (owner decision 2 Dec, (a)): nobody pending is offered — no operative-list invite, and no
  // catalogue row on a pending invite's email (it would book the same person under the row).
  const accepted = users.filter((user) => !personSignUpPending(user))
  const operativeListUsers = schedulableOperativeListUsers(users)
  const acceptedEmails = new Set(accepted.map((user) => emailKey(user.email)).filter(Boolean))
  const pendingEmails = new Set(
    users
      .filter((user) => personSignUpPending(user))
      .map((user) => emailKey(user.email))
      // A second, signed-up users document on the same email keeps the person bookable.
      .filter((email) => email && !acceptedEmails.has(email))
  )
  const usersByEmail = new Map<string, User>()
  for (const user of accepted) {
    const email = emailKey(user.email)
    if (email && !usersByEmail.has(email)) usersByEmail.set(email, user)
  }

  // Rulebook 1.34.0 `personDedupeKey`: the email, else the id — so every person with no email (ghosts) is offered,
  // not only the first (folding on '' kept one).
  const seenKeys = new Set<string>()
  const people: SchedulablePerson[] = []

  for (const operative of getActiveOperativesForScheduling(operatives)) {
    if (!isCurrentLabourNamedPerson(operative)) continue
    const email = emailKey(operative.email)
    if (email && pendingEmails.has(email)) continue
    const key = personDedupeKey(operative)
    if (key && seenKeys.has(key)) continue
    const linked = email ? usersByEmail.get(email) : undefined
    // iOS ScheduleBookablePersonBuilder keeps an active operative who has no login.
    // A manager catalogue row with no account is excluded by the manager picker, not here.
    const name = rosterDisplayName({
      firstName: operative.firstName,
      surname: operative.lastName,
      email: operative.email,
    })
    if (!name) continue
    if (key) seenKeys.add(key)
    people.push({
      id: operative.id,
      kind: 'operative',
      name,
      email: operative.email,
      badge: roleBadge(linked),
      // 1.34.0: a converted no-login row keeps its id as the ghost's users id.
      ghostBadge: ghostBadgeLabel(users.find((user) => user.id === operative.id)) || undefined,
    })
  }

  for (const user of operativeListUsers) {
    const key = personDedupeKey(user)
    if (key && seenKeys.has(key)) continue
    const name = rosterDisplayName(user)
    if (!name || isRoleOnlyPersonName(name)) continue
    if (key) seenKeys.add(key)
    people.push({
      id: user.id,
      kind: 'operative',
      name,
      email: user.email,
      badge: roleBadge(user),
      ghostBadge: ghostBadgeLabel(user) || undefined,
    })
  }

  // Managers list first, then any other account the rulebook books as a manager (an admin by role
  // with no adminAccess flag is still flagged as unbooked, so it must be bookable).
  const managerCandidates = [...getManagerUsers(accepted), ...accepted].filter(
    (row) => isCurrentLabourUser(row) && isBookablePerson(row) && bookingKindOf(row) === 'manager'
  )
  for (const user of managerCandidates) {
    const key = personDedupeKey(user)
    if (key && seenKeys.has(key)) continue
    if (key) seenKeys.add(key)
    const name = rosterDisplayName(user)
    if (!name || isRoleOnlyPersonName(name)) continue
    people.push({
      id: user.id,
      kind: 'manager',
      name,
      email: user.email,
      badge: roleBadge(user),
    })
  }

  return people.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
}

export function filterSchedulablePeople(
  people: SchedulablePerson[],
  search: string,
  kindFilter: 'all' | SchedulablePersonKind
): SchedulablePerson[] {
  let list = people
  if (kindFilter === 'operative') {
    list = list.filter((person) => person.badge === 'Operative')
  } else if (kindFilter === 'manager') {
    list = list.filter((person) => person.badge === 'Manager' || person.badge === 'Admin')
  }
  const q = search.trim().toLowerCase()
  if (!q) return list
  return list.filter(
    (person) =>
      person.name.toLowerCase().includes(q) ||
      person.email.toLowerCase().includes(q) ||
      person.badge.toLowerCase().includes(q)
  )
}
