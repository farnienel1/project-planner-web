/**
 * Who a booking belongs to. A stored `operativeId` can be an operative
 * catalogue id, a users document id (a Firebase Auth uid, web #189), an
 * invite placeholder id the account later replaced (`formerUserIds`), or the
 * id of another users document on the same email. Timesheets, the weekly
 * report, Daily Overview, payroll and the warnings name lookup all ask these
 * two functions, on web and on iOS, so no screen keeps its own matching.
 *
 * `accounts` are the people as the roster lists them: one row per email,
 * with the other same-email users document ids in `aliasIds`.
 */

import { labourPersonIds } from './warningRows'
import { formerPersonForId, formerPersonIndex, type FormerPersonInput } from './formerPeople'
import { documentOrganizationId } from './peopleDocuments'

export type BookingPersonAccount = {
  id: string
  email?: string | null
  formerIds?: readonly string[] | null
  aliasIds?: readonly string[] | null
}

export type BookingPersonOperative = {
  id: string
  email?: string | null
  /** 1.59.0 (review of #370, M2): a `managers` row's name, for Data health's "not linked to an account" rows. */
  name?: string | null
}

export type BookingPersonInput = {
  accounts: readonly BookingPersonAccount[]
  operatives: readonly BookingPersonOperative[]
  /**
   * 1.59.0: `managers` catalogue rows (id, email). A manager site booking filed under a `managers` row id resolves to
   * that row, and to the account on its email. Optional; missing reads as none (as before 1.59.0).
   */
  managers?: readonly BookingPersonOperative[] | null
  /** 1.59.0 §11: `deletedPeople` records (`parseFormerPersonDocument`). Optional. */
  formerPeople?: readonly FormerPersonInput[] | null
}

export type ResolvedBookingPerson = {
  /** The roster account the booking names, or null. */
  accountId: string | null
  /** The catalogue row the booking names or that shares the account's email, or null. */
  operativeId: string | null
  /** Lower-case email of that person, or null. */
  email: string | null
  /** 1.59.0: the `managers` row the booking names or that shares the account's email (absent when none). */
  managerId?: string | null
  /**
   * 1.59.0 §11: when no account, catalogue row or managers row is found, the former person (`deletedPeople`) the id
   * belongs to (absent when none).
   */
  former?: { id: string; displayName: string } | null
}

function idKey(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

function emailKey(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : ''
}

/**
 * The other users document ids the roster folded into `accountId` because they share its email.
 * `aliases` is the roster's map of every listed id to the id it kept (web `userIdAliases`). Ids compare
 * without case; the account's own id is left out. Pass the result as `aliasIds` on the account.
 */
export function rosterAliasIdsFor(
  accountId: unknown,
  aliases: Readonly<Record<string, string>> | null | undefined
): string[] {
  const kept = idKey(accountId)
  if (!kept || !aliases) return []
  const ids: string[] = []
  const seen = new Set<string>([kept])
  for (const [alias, keptId] of Object.entries(aliases)) {
    const key = idKey(alias)
    if (!key || seen.has(key) || idKey(keptId) !== kept) continue
    seen.add(key)
    ids.push(alias.trim())
  }
  return ids
}

/** Every id this account's bookings may be stored under: its own id, former ids, same-email aliases, and catalogue rows on its email. */
export function bookingIdsForAccount(
  account: BookingPersonAccount,
  operatives: readonly BookingPersonOperative[]
): string[] {
  const ids: string[] = []
  const seen = new Set<string>()
  const add = (raw: unknown) => {
    const id = typeof raw === 'string' ? raw.trim() : ''
    const key = id.toLowerCase()
    if (!id || seen.has(key)) return
    seen.add(key)
    ids.push(id)
  }
  for (const id of labourPersonIds({ id: account.id, formerIds: account.formerIds ? [...account.formerIds] : [] })) add(id)
  for (const id of account.aliasIds || []) add(id)
  const email = emailKey(account.email)
  if (email) {
    for (const operative of operatives) {
      if (emailKey(operative.email) === email) add(operative.id)
    }
  }
  return ids
}

/**
 * The ids the signed-in person's own reads may ask for in the open company (`ownBookingIds` of `bookingQueryPlan`,
 * `ownIds` of `leaveQueryPlan`). While reads are the person's own (`ownReadsOnly`: the switch governing that read is on
 * for the open company, `enforcedReads` for bookings, `operativeOwnLeave` for leave), the security rules take a former
 * or same-email id in their home company only, and one id they refuse refuses the whole query. So in another company
 * those are left out; an `operatives` row there on the person's email stays, also one filed under a former id.
 * Otherwise every id is asked for. Never for matching rows already loaded: that stays `bookingIdsForAccount`.
 *
 * `homeOrganizationId` is the `organizationId` stored on `users/{uid}` (id, path or reference), never the open company;
 * with none stored no company is home, as the rules read it.
 */
export function ownReadIdsForAccount(
  account: BookingPersonAccount & { homeOrganizationId: unknown },
  operatives: readonly BookingPersonOperative[],
  options: { organizationId: unknown; ownReadsOnly: boolean }
): string[] {
  const open = idKey(documentOrganizationId(options.organizationId))
  const home = idKey(documentOrganizationId(account.homeOrganizationId))
  if (!options.ownReadsOnly || !open || home === open) return bookingIdsForAccount(account, operatives)
  return bookingIdsForAccount({ id: account.id, email: account.email }, operatives)
}

/**
 * 1.194.0 (point 93): the logins from before that `ownReadIdsForAccount` leaves out in the open company, in stored order.
 * The security rules take one of them there when that company invited it and the present login to the same email address
 * and nobody goes by it any more; the app cannot tell which, so each is asked for on its own (`formerLoginIds` of
 * `bookingQueryPlan`) and a refused one is no rows. Empty at home and while reads are not the person's own.
 */
export function formerLoginReadIds(
  account: BookingPersonAccount & { homeOrganizationId: unknown },
  operatives: readonly BookingPersonOperative[],
  options: { organizationId: unknown; ownReadsOnly: boolean }
): string[] {
  const asked = new Set(ownReadIdsForAccount(account, operatives, options).map(idKey))
  return bookingIdsForAccount({ id: account.id, formerIds: account.formerIds }, []).filter((id) => !asked.has(idKey(id)))
}

/**
 * The lookups `resolveBookingPerson` makes. Each returns the FIRST row in the given order that matches (as
 * `Array.find` does), so the scanning and the indexed versions below give the same answer.
 */
type BookingPersonLookups = {
  operativeById: (key: string) => BookingPersonOperative | null
  managerById: (key: string) => BookingPersonOperative | null
  accountById: (key: string) => BookingPersonAccount | null
  accountByFormerId: (key: string) => BookingPersonAccount | null
  accountByAliasId: (key: string) => BookingPersonAccount | null
  accountByEmail: (email: string) => BookingPersonAccount | null
  operativeByEmail: (email: string) => BookingPersonOperative | null
  managerByEmail: (email: string) => BookingPersonOperative | null
  former: (operativeId: unknown) => FormerPersonInput | null
}

function scanningLookups(input: BookingPersonInput): BookingPersonLookups {
  const managers = input.managers || []
  return {
    operativeById: (key) => input.operatives.find((row) => idKey(row.id) === key) || null,
    managerById: (key) => managers.find((row) => idKey(row.id) === key) || null,
    accountById: (key) => input.accounts.find((row) => idKey(row.id) === key) || null,
    accountByFormerId: (key) => input.accounts.find((row) => (row.formerIds || []).some((id) => idKey(id) === key)) || null,
    accountByAliasId: (key) => input.accounts.find((row) => (row.aliasIds || []).some((id) => idKey(id) === key)) || null,
    accountByEmail: (email) => input.accounts.find((row) => emailKey(row.email) === email) || null,
    operativeByEmail: (email) => input.operatives.find((row) => emailKey(row.email) === email) || null,
    managerByEmail: (email) => managers.find((row) => emailKey(row.email) === email) || null,
    former: (operativeId) => formerPersonForId(operativeId, input.formerPeople),
  }
}

/** First row per key, in the given order (the row `Array.find` would return). Empty keys are never looked up. */
function firstByKey<T>(rows: readonly T[] | null | undefined, keysOf: (row: T) => Iterable<string>): Map<string, T> {
  const map = new Map<string, T>()
  for (const row of Array.isArray(rows) ? rows : []) {
    // A malformed (non-object) row is skipped: the index is built over every row, so it must not throw on one the
    // scan would never have reached.
    if (!row || typeof row !== 'object') continue
    for (const key of keysOf(row)) {
      if (key && !map.has(key)) map.set(key, row)
    }
  }
  return map
}

function indexedLookups(input: BookingPersonInput): BookingPersonLookups {
  const managers = input.managers || []
  const operativeById = firstByKey(input.operatives, (row) => [idKey(row.id)])
  const operativeByEmail = firstByKey(input.operatives, (row) => [emailKey(row.email)])
  const managerById = firstByKey(managers, (row) => [idKey(row.id)])
  const managerByEmail = firstByKey(managers, (row) => [emailKey(row.email)])
  const accountById = firstByKey(input.accounts, (row) => [idKey(row.id)])
  const idList = (ids: unknown): string[] => (Array.isArray(ids) ? ids.map(idKey) : [])
  const accountByFormerId = firstByKey(input.accounts, (row) => idList(row.formerIds))
  const accountByAliasId = firstByKey(input.accounts, (row) => idList(row.aliasIds))
  const accountByEmail = firstByKey(input.accounts, (row) => [emailKey(row.email)])
  // Former people are read only for an id no current person matches, as the scan does.
  let formerIdx: ((personId: unknown) => FormerPersonInput | null) | null = null
  const former = (id: unknown) => (formerIdx ??= formerPersonIndex(input.formerPeople))(id)
  return {
    operativeById: (key) => operativeById.get(key) || null,
    managerById: (key) => managerById.get(key) || null,
    accountById: (key) => accountById.get(key) || null,
    accountByFormerId: (key) => accountByFormerId.get(key) || null,
    accountByAliasId: (key) => accountByAliasId.get(key) || null,
    accountByEmail: (email) => accountByEmail.get(email) || null,
    operativeByEmail: (email) => operativeByEmail.get(email) || null,
    managerByEmail: (email) => managerByEmail.get(email) || null,
    former,
  }
}

function resolveWith(operativeId: unknown, find: BookingPersonLookups): ResolvedBookingPerson {
  const needle = idKey(operativeId)
  if (!needle) return { accountId: null, operativeId: null, email: null }

  const operative = find.operativeById(needle)
  const managerRow = operative ? null : find.managerById(needle)
  let account = find.accountById(needle) || find.accountByFormerId(needle) || find.accountByAliasId(needle) || null

  const operativeEmail = emailKey(operative?.email)
  const managerEmail = emailKey(managerRow?.email)
  if (!account && operativeEmail) {
    account = find.accountByEmail(operativeEmail)
  }
  if (!account && managerEmail) {
    account = find.accountByEmail(managerEmail)
  }
  const accountEmail = emailKey(account?.email)
  const linkedOperative = operative || (accountEmail ? find.operativeByEmail(accountEmail) : null)
  const linkedManager = managerRow || (accountEmail ? find.managerByEmail(accountEmail) : null)

  const email = operativeEmail || managerEmail || accountEmail || emailKey(linkedOperative?.email) || null
  const resolved = Boolean(account || linkedOperative || linkedManager)
  const former = resolved ? null : find.former(operativeId)
  // The 1.59.0 fields are present only when set, so every result from before 1.59.0 keeps its exact shape.
  const result: ResolvedBookingPerson = {
    accountId: account ? account.id : null,
    operativeId: linkedOperative ? linkedOperative.id : null,
    email: email || (former ? emailKey(former.email) || null : null),
  }
  if (linkedManager) result.managerId = linkedManager.id
  if (former) result.former = { id: former.id, displayName: former.displayName }
  return result
}

/** The account and catalogue row a stored booking `operativeId` names. Ids compare without case. */
export function resolveBookingPerson(operativeId: unknown, input: BookingPersonInput): ResolvedBookingPerson {
  return resolveWith(operativeId, scanningLookups(input))
}

/**
 * 1.117.0 (performance only, no behaviour change): `resolveBookingPerson` for many stored ids against ONE roster.
 * The roster is indexed once (first matching row per id and per email, in the given order), so every answer is the
 * same as `resolveBookingPerson(id, input)`. Build it inside one call and drop it with that call: it reads `input`
 * as it was when built, so never keep it across a roster change or an organisation switch.
 */
export function bookingPersonResolver(input: BookingPersonInput): (operativeId: unknown) => ResolvedBookingPerson {
  // Built on the first id that needs it, so a call with no bookings reads the roster exactly as before (not at all).
  let lookups: BookingPersonLookups | null = null
  return (operativeId) => {
    if (!idKey(operativeId)) return { accountId: null, operativeId: null, email: null }
    lookups ??= indexedLookups(input)
    return resolveWith(operativeId, lookups)
  }
}

/**
 * One key per person for grouping bookings: the account when one is found, else the catalogue row, else the
 * stored id. Two bookings on one day under a re-added person's old and new ids share a key, so clash checks
 * and day counts see them together.
 */
export function bookingPersonKey(operativeId: unknown, input: BookingPersonInput): string {
  return bookingPersonKeyOf(operativeId, resolveBookingPerson(operativeId, input))
}

/** `bookingPersonKey` from an already resolved person (`resolveBookingPerson` / `bookingPersonResolver` of the same id). */
export function bookingPersonKeyOf(operativeId: unknown, person: ResolvedBookingPerson): string {
  if (person.accountId) return `account:${idKey(person.accountId)}`
  if (person.operativeId) return `operative:${idKey(person.operativeId)}`
  if (person.managerId) return `manager:${idKey(person.managerId)}`
  if (person.former) return `former:${idKey(person.former.id)}`
  return `id:${idKey(operativeId)}`
}

/**
 * Every stored id that names the same person as `operativeId`: the id itself, its catalogue row, and when an
 * account is found, that account's `bookingIdsForAccount`. Overlap, duplicate and hours-already-booked checks use
 * it, so a booking under a re-added person's other ids still counts as theirs.
 */
export function bookingIdsForPerson(operativeId: unknown, input: BookingPersonInput): string[] {
  const first = typeof operativeId === 'string' ? operativeId.trim() : ''
  if (!first) return []
  const ids: string[] = []
  const seen = new Set<string>()
  const add = (raw: string | null | undefined) => {
    const id = (raw || '').trim()
    if (!id || seen.has(id.toLowerCase())) return
    seen.add(id.toLowerCase())
    ids.push(id)
  }
  add(first)
  const person = resolveBookingPerson(first, input)
  add(person.operativeId)
  add(person.managerId)
  const account = person.accountId ? input.accounts.find((row) => row.id === person.accountId) : undefined
  if (account) for (const id of bookingIdsForAccount(account, input.operatives)) add(id)
  return ids
}


/**
 * 1.9.0 (§9, §10): the leave records that belong to an account — a record whose `userId` or `operativeId` is any of
 * `bookingIdsForAccount(account, operatives)` (the users id, former and same-email ids, `aliasIds`, catalogue rows on
 * the email) or the account's email (older iOS builds stored it as `userId`, 1.10.0), compared without case. Never
 * matched by name. Returned in the given order.
 */
export function leaveRecordsForAccount<T extends { userId?: string | null; operativeId?: string | null }>(
  records: readonly T[],
  account: BookingPersonAccount,
  operatives: readonly BookingPersonOperative[]
): T[] {
  const ids = new Set(bookingIdsForAccount(account, operatives).map((id) => id.toLowerCase()))
  if (ids.size === 0) return []
  // 1.10.0: older iOS builds stored the account's email as `userId`; that email (and the email of any same-email
  // catalogue row, which bookingIdsForAccount already ties to the account) also matches, without case.
  const email = emailKey(account?.email)
  if (email) ids.add(email)
  const has = (value: unknown) => typeof value === 'string' && value.trim() !== '' && ids.has(value.trim().toLowerCase())
  return (records || []).filter((record) => has(record?.userId) || has(record?.operativeId))
}

/** 1.133.0: an `operatives` row as the leave check reads it — its stored account link included. */
export type LeaveCheckOperative = BookingPersonOperative & {
  linkedUserId?: string | null
  userId?: string | null
  uid?: string | null
}

export type LeaveCheckPerson = {
  /** The stored booking person id, as given. */
  id: string
  /** The person's account: found by `resolveBookingPerson`, else the account a row's stored link names; null when none. */
  userId: string | null
  /** Every id their leave may be filed under (`bookingIdsForPerson`, plus the linked account's and linked rows' ids). */
  operativeIds: string[]
  /** Lower-case email of that person, or null. */
  email: string | null
}

function storedRowLink(row: LeaveCheckOperative): string {
  for (const value of [row.linkedUserId, row.userId, row.uid]) {
    const id = typeof value === 'string' ? value.trim() : ''
    if (id) return id
  }
  return ''
}

function accountIdKeys(account: BookingPersonAccount): string[] {
  return [account.id, ...(account.formerIds || []), ...(account.aliasIds || [])].map(idKey).filter(Boolean)
}

/**
 * Rulebook 1.133.0 §5 (P76, owner decision 20 Dec): the person a booking's annual-leave check reads. A booking may be
 * filed under an `operatives` row whose email differs from its account's while the row's stored link (`linkedUserId`,
 * else `userId`, else `uid`) names that account, and their leave filed under the account (or the reverse). The leave
 * check (`bookingLeaveConflicts`) is given every id of both: `bookingIdsForPerson` of the stored id, plus, for each row
 * the person goes by whose stored link names a roster account, that account's `bookingIdsForAccount`, and for the
 * account the person resolves to, every row whose stored link names it. Only for the leave check: `resolveBookingPerson`
 * (bookings, clashes, pay, the weekly report) still joins a row to an account by email only (§11 1.101.0). Guardrail 3:
 * more leave rows can appear, never fewer.
 */
export function leaveCheckPersonForBooking(
  storedId: unknown,
  input: Omit<BookingPersonInput, 'operatives'> & { operatives: readonly LeaveCheckOperative[] }
): LeaveCheckPerson {
  const first = typeof storedId === 'string' ? storedId.trim() : ''
  if (!first) return { id: first, userId: null, operativeIds: [], email: null }
  const person = resolveBookingPerson(first, input)
  const ids: string[] = []
  const seen = new Set<string>()
  const add = (raw: unknown) => {
    const id = typeof raw === 'string' ? raw.trim() : ''
    const key = id.toLowerCase()
    if (!id || seen.has(key)) return
    seen.add(key)
    ids.push(id)
  }
  for (const id of bookingIdsForPerson(first, input)) add(id)
  let userId = person.accountId
  let email = person.email
  const accountByKey = (key: string) => input.accounts.find((account) => accountIdKeys(account).includes(key)) ?? null
  // A row's stored link counts only when no OTHER account owns the row's email (rulebook 1.101.0: a link that
  // disagrees with the email is not used). A row with no email, or whose email no account has, or whose email is
  // the linked account's own, keeps its link. Review of #575: a stale link must never pull in someone else's leave.
  const linkAgrees = (row: LeaveCheckOperative, account: BookingPersonAccount): boolean => {
    const rowEmail = emailKey(row.email)
    if (!rowEmail) return true
    const owners = input.accounts.filter((candidate) => emailKey(candidate.email) === rowEmail)
    return owners.length === 0 || owners.includes(account)
  }
  const linkedAccounts: BookingPersonAccount[] = []
  // Rows the person goes by whose stored link names an account: that account is the person too.
  for (const row of input.operatives) {
    if (!seen.has(idKey(row.id))) continue
    const link = idKey(storedRowLink(row))
    const account = link ? accountByKey(link) : null
    if (account && linkAgrees(row, account) && !linkedAccounts.includes(account)) linkedAccounts.push(account)
  }
  for (const account of linkedAccounts) {
    for (const id of bookingIdsForAccount(account, input.operatives)) add(id)
    if (!userId) userId = account.id
    if (!email) email = emailKey(account.email) || null
  }
  // Rows whose stored link names the person's account (or a linked one): their ids are the person's too.
  const accountKeys = new Set<string>()
  const own = userId ? accountByKey(idKey(userId)) : null
  for (const account of [own, ...linkedAccounts]) if (account) for (const key of accountIdKeys(account)) accountKeys.add(key)
  if (userId) accountKeys.add(idKey(userId))
  for (const row of input.operatives) {
    const link = idKey(storedRowLink(row))
    if (!link || !accountKeys.has(link)) continue
    const account = accountByKey(link)
    if (account && linkAgrees(row, account)) add(row.id)
  }
  return { id: first, userId, operativeIds: ids, email }
}
