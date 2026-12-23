/**
 * Rulebook 1.143.0 §7 (P236): the names, trades and roles the weekly report prints, moved unchanged from web
 * `lib/weekly-report/weeklyReportPayroll.ts` (web re-exports them). A person is matched under every id they go by
 * (`resolveBookingPerson`, former ids, the roster fold's same-email ids), never by name.
 */

import { resolveBookingPerson, rosterAliasIdsFor } from './bookingPerson'
import { userLevelLabel } from './payrunSnapshot'
import { normalizeDocumentId } from './scheduleSources'
import { STAFF_TRADE_OTHER, STAFF_TRADE_VALUES } from './staffTrade'
import { timesheetLinkedOperative } from './timesheetPayrollLines'

/** A `users/{uid}` document as `parseUserDocument` gives it: the fields the weekly report reads. */
export type WeeklyReportUser = {
  id: string
  email?: string | null
  firstName?: string | null
  surname?: string | null
  isActive?: boolean | null
  passwordSet?: boolean | null
  formerUserIds?: ReadonlyArray<string> | null
  tradeTypePreset?: string | null
  tradeTypeCustom?: string | null
  ghost?: boolean | null
  employmentType?: unknown
  employmentTypeTransitionFrom?: unknown
  employmentTypeEffectiveAt?: unknown
}

/** An `operatives/{id}` row as `parseOperativeDocument` gives it: the fields the weekly report reads. */
export type WeeklyReportOperative = {
  id: string
  email?: string | null
  firstName?: string | null
  lastName?: string | null
  isActive?: boolean | null
  linkedUserId?: string | null
  tradeTypePreset?: string | null
  tradeTypeCustom?: string | null
  skills?: ReadonlyArray<unknown> | null
}

function emailKey(value: string | null | undefined): string {
  return String(value ?? '').trim().toLowerCase()
}

function readableTrade(value?: string | null): string | undefined {
  const trimmed = value?.trim() || ''
  if (!trimmed || trimmed === '—' || trimmed === STAFF_TRADE_OTHER) return undefined
  if ((STAFF_TRADE_VALUES as readonly string[]).includes(trimmed)) return trimmed
  if (/^[A-Za-z0-9_-]{16,}$/.test(trimmed)) return undefined
  return trimmed
}

/** The Trade column: the person's own trade, else their `operatives` row's, else its first named skill, else "General". */
export function weeklyReportPersonTrade(
  user: WeeklyReportUser | null | undefined,
  operative: WeeklyReportOperative | null | undefined
): string {
  const named = [
    readableTrade(user?.tradeTypeCustom),
    readableTrade(user?.tradeTypePreset),
    readableTrade(operative?.tradeTypeCustom),
    readableTrade(operative?.tradeTypePreset),
  ].find(Boolean)
  if (named) return named
  for (const skill of operative?.skills || []) {
    const label =
      typeof skill === 'string' ? skill : skill && typeof skill === 'object' && 'name' in skill ? String((skill as { name: unknown }).name) : ''
    const trade = readableTrade(label)
    if (trade) return trade
  }
  return 'General'
}

function preferLinkedUser<U extends WeeklyReportUser>(matches: U[]): U | undefined {
  const finished = matches.filter((person) => person.passwordSet && person.isActive !== false)
  const pool = finished.length ? finished : matches.filter((person) => person.isActive !== false)
  const ranked = pool.length ? pool : matches
  return (
    ranked.find((person) => readableTrade(person.tradeTypeCustom) || readableTrade(person.tradeTypePreset)) ||
    ranked[0]
  )
}

/**
 * The Role column (rulebook 1.53.0 §7): the person's user level (`userLevelLabel`: Admin / Manager / Operative, the
 * Super Admin "Admin (Super Admin)"). A catalogue operative with no account is an Operative.
 */
export function weeklyReportPersonRole(
  user: WeeklyReportUser | null | undefined,
  operative: WeeklyReportOperative | null | undefined
): string {
  if (!user) return operative ? 'Operative' : 'User'
  return userLevelLabel(user as never)
}

/** The Person column: first name and surname, else the email; the account before the `operatives` row. */
export function weeklyReportPersonName(
  user: WeeklyReportUser | null | undefined,
  operative: WeeklyReportOperative | null | undefined,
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

/** The account and `operatives` row a stored person id names, under every id each goes by. */
export function weeklyReportUserAndOperative<U extends WeeklyReportUser, O extends WeeklyReportOperative>(
  users: ReadonlyArray<U>,
  operatives: ReadonlyArray<O>,
  opts: {
    userId?: string
    operativeId?: string
    /** The roster's same-email profile map (`userIdAliases`): other users document id → the id it kept. */
    aliases?: Readonly<Record<string, string>>
  }
): { user?: U; operative?: O } {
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
  let operative = opts.operativeId
    ? operatives.find((entry) => normalizeDocumentId(entry.id) === normalizeDocumentId(opts.operativeId))
    : undefined
  if (!user && operative?.email) {
    const email = emailKey(operative.email)
    user = preferLinkedUser(users.filter((entry) => emailKey(entry.email) === email))
  }
  if (!user && opts.operativeId) {
    // A booking stored under a users id, a former invite id or a same-email alias (web #189).
    const person = resolveBookingPerson(opts.operativeId, { accounts: accounts(), operatives: operatives as never })
    if (person.accountId) user = users.find((entry) => entry.id === person.accountId)
    if (!operative && person.operativeId) {
      operative = operatives.find((entry) => normalizeDocumentId(entry.id) === normalizeDocumentId(person.operativeId))
    }
  }
  if (!operative && user) operative = timesheetLinkedOperative(user, operatives as ReadonlyArray<never>) as O | undefined
  return { user, operative }
}
