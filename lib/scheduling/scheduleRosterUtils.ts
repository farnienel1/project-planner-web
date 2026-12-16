import type { Operative, User } from '@/types'
import { schedulablePeople } from '@/lib/canonical'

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

/**
 * Who may be picked for a new booking on a job: the rulebook's `schedulablePeople` (1.125.0 §11, Android P193) — active
 * Operatives rows, operative-level accounts without one, then admins' and managers' accounts, one entry per person by
 * name, never a pending invite (1.102.0). The same list iOS and Android show.
 */
export function buildSchedulablePeople(operatives: Operative[], users: User[]): SchedulablePerson[] {
  return schedulablePeople({
    operatives: operatives as unknown as Array<Record<string, unknown>>,
    users: users as unknown as Array<Record<string, unknown>>,
  }).map((person) => ({
    id: person.id,
    kind: person.kind,
    name: person.name,
    email: person.email,
    badge: person.badge,
    ghostBadge: person.ghostBadge ?? undefined,
  }))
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
