import { formatMoney, normalizeDocumentId, resolveBookingPerson, rosterAliasIdsFor, userLevelLabel } from '@/lib/canonical'
import { currentOrganizationCurrency } from '@/lib/stores/organizationDocumentStore'
import type { Operative, User } from '@/types'
import { findOperativeForUser } from '@/lib/operatives/operativeRosterUtils'
import { STAFF_TRADE_PRESETS } from '@/lib/staff/staffTradeTypes'

function readableTrade(value?: string): string | undefined {
  const trimmed = value?.trim() || ''
  if (!trimmed || trimmed === '—' || trimmed === 'Other') return undefined
  if ((STAFF_TRADE_PRESETS as readonly string[]).includes(trimmed)) return trimmed
  if (/^[A-Za-z0-9_-]{16,}$/.test(trimmed)) return undefined
  return trimmed
}

export function resolvePersonTrade(user: User | undefined, operative: Operative | undefined): string {
  const named = [
    readableTrade(user?.tradeTypeCustom),
    readableTrade(user?.tradeTypePreset),
    readableTrade(operative?.tradeTypeCustom),
    readableTrade(operative?.tradeTypePreset),
  ].find(Boolean)
  if (named) return named
  for (const skill of operative?.skills || []) {
    const label = typeof skill === 'string' ? skill : skill && typeof skill === 'object' && 'name' in skill ? String(skill.name) : ''
    const trade = readableTrade(label)
    if (trade) return trade
  }
  return 'General'
}

function preferLinkedUser(matches: User[]): User | undefined {
  const finished = matches.filter((person) => person.passwordSet && person.isActive !== false)
  const pool = finished.length ? finished : matches.filter((person) => person.isActive !== false)
  const ranked = pool.length ? pool : matches
  return (
    ranked.find((person) => readableTrade(person.tradeTypeCustom) || readableTrade(person.tradeTypePreset)) ||
    ranked[0]
  )
}

/**
 * The Weekly report Role column. Rulebook 1.53.0 §7: the person's user level (`userLevelLabel` over
 * `permissionLevelOf`: Admin / Manager / Operative, the Super Admin "Admin (Super Admin)") — the Payrun Snapshot's
 * words. A catalogue operative with no account is an Operative.
 */
export function resolvePersonRole(user: User | undefined, operative: Operative | undefined): string {
  if (!user) return operative ? 'Operative' : 'User'
  return userLevelLabel(user as never)
}

export function resolveDisplayName(
  user: User | undefined,
  operative: Operative | undefined,
  fallback = 'Unknown'
): string {
  if (user) {
    const name = `${user.firstName || ''} ${user.surname || ''}`.trim()
    if (name) return name
    return user.email || fallback
  }
  if (operative) {
    return `${operative.firstName || ''} ${operative.lastName || ''}`.trim() || operative.email || fallback
  }
  return fallback
}

export function findUserAndOperative(
  users: User[],
  operatives: Operative[],
  opts: {
    userId?: string
    operativeId?: string
    /** The roster's same-email profile map (web `userIdAliases`): other users document id → the id it kept. */
    aliases?: Readonly<Record<string, string>>
  }
): { user?: User; operative?: Operative } {
  const accounts = () =>
    users.map((entry) => ({
      id: entry.id,
      email: entry.email,
      formerIds: entry.formerUserIds ?? [],
      aliasIds: rosterAliasIdsFor(entry.id, opts.aliases),
    }))
  let user = opts.userId
    ? users.find((entry) => entry.id === opts.userId) ||
      // A manager booking saved under an invite id the account later replaced, or on the other same-email profile.
      users.find((entry) => (entry.formerUserIds ?? []).includes(opts.userId as string)) ||
      users.find((entry) => rosterAliasIdsFor(entry.id, opts.aliases).includes(opts.userId as string))
    : undefined
  let operative = opts.operativeId ? operatives.find((entry) => normalizeDocumentId(entry.id) === normalizeDocumentId(opts.operativeId)) : undefined
  if (!user && operative?.email) {
    const email = operative.email.trim().toLowerCase()
    user = preferLinkedUser(users.filter((entry) => entry.email.trim().toLowerCase() === email))
  }
  if (!user && opts.operativeId) {
    // A booking stored under a users id, a former invite id or a same-email alias (web #189).
    const person = resolveBookingPerson(opts.operativeId, { accounts: accounts(), operatives })
    if (person.accountId) user = users.find((entry) => entry.id === person.accountId)
    if (!operative && person.operativeId) operative = operatives.find((entry) => normalizeDocumentId(entry.id) === normalizeDocumentId(person.operativeId))
  }
  if (!operative && user) operative = findOperativeForUser(user, operatives)
  return { user, operative }
}

/** Organisation money (`formatMoney`). The open company's currency unless a code is passed. */
export function formatCurrency(amount: number, currencyCode: string = currentOrganizationCurrency()): string {
  return formatMoney(amount, currencyCode)
}

/** Rulebook 1.142.0 (P235): moved into `lib/canonical/timesheetPayLineText.ts`. */
export { signedLabourSlice, type LabourPaySlice } from '@/lib/canonical/timesheetPayLineText'
