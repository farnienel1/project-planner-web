/**
 * Work made without a signal when the app itself signs somebody out: a locked company, an expired session (rulebook §2,
 * §29; owner's list, point 46). It is kept on the phone for that person and that company, as an unsent site audit is, and
 * sent through the usual checks when they are back. iOS and Android; web is online only and keeps unsent site audits only.
 */
import { sameFirestoreValue } from './changedFields'
import { idKey } from './personIds'

/** How long work stays on a device for somebody who was signed out: waiting changes and unsent site audits. */
export const KEPT_ON_DEVICE_DAYS = 30

/** One waiting change. `keptSinceMs`: when the app put it aside at a sign-out; without one it never gets too old. */
export type WaitingChange = { id: string; organizationId: string; userId?: string | null; keptSinceMs?: number | null }

export const WAITING_CHANGE_MOMENTS = ['signedOutByApp', 'signedOutByPerson', 'signedIn'] as const
export type WaitingChangeMoment = (typeof WAITING_CHANGE_MOMENTS)[number]

/**
 * What happens to each waiting change on the phone, by id:
 *  - `send`: this person's, for the company that is open. `keep`: stays, hidden: nobody else sees, counts or sends it,
 *    and nobody else's sign-in removes it, however old it is.
 *  - `notSent`: this person is back, and it was put aside more than `KEPT_ON_DEVICE_DAYS` ago (`waitedTooLong`) or is for a
 *    company they left (`leftCompany`). It is not sent any more: it moves to the "Not synced" page (`offlineSyncResultRows`).
 *  - `remove`: this person chose to sign out (they were asked).
 * `userId`: who is signed in, or who is being signed out. A change with no account stored (an older one) is theirs. At
 * `signedOutByApp` the app stores the account and `keptSinceMs` on what is theirs, and takes `keptSinceMs` off once it is in
 * `send`. `memberOrganizationIds`: null while the
 * whole list is not known, then no company counts as left.
 */
export function waitingChangesPlan(input: {
  moment: WaitingChangeMoment
  items: ReadonlyArray<WaitingChange>
  userId: string
  organizationId?: string | null
  memberOrganizationIds?: ReadonlyArray<string> | null
  nowMs: number
}): { send: string[]; keep: string[]; remove: string[]; notSent: { id: string; reason: 'waitedTooLong' | 'leftCompany' }[] } {
  const plan: ReturnType<typeof waitingChangesPlan> = { send: [], keep: [], remove: [], notSent: [] }
  const me = idKey(input?.userId)
  const open = idKey(input?.organizationId)
  const mine = input?.memberOrganizationIds ? new Set(input.memberOrganizationIds.map(idKey)) : null
  for (const item of input?.items ?? []) {
    const owner = idKey(item.userId)
    const own = !!me && (!owner || owner === me)
    const company = idKey(item.organizationId)
    const since = Number(item.keptSinceMs) || 0
    const tooOld = since > 0 && input.nowMs - since > KEPT_ON_DEVICE_DAYS * 24 * 60 * 60 * 1000
    if (own && input.moment === 'signedOutByPerson') plan.remove.push(item.id)
    else if (!own || input.moment !== 'signedIn') plan.keep.push(item.id)
    else if (mine != null && !mine.has(company)) plan.notSent.push({ id: item.id, reason: 'leftCompany' })
    else if (tooOld) plan.notSent.push({ id: item.id, reason: 'waitedTooLong' })
    else if (!!open && company === open) plan.send.push(item.id)
    else plan.keep.push(item.id)
  }
  return plan
}

/** Said with the reason when the app signs somebody out, `count` of their own changes still waiting. Null for none. */
export function waitingChangesKeptText(count: number): string | null {
  const n = Math.max(0, Math.floor(Number(count) || 0))
  if (n === 0) return null
  return n === 1
    ? `1 change you made without a signal is still on this phone. Sign in here again within ${KEPT_ON_DEVICE_DAYS} days to send it.`
    : `${n} changes you made without a signal are still on this phone. Sign in here again within ${KEPT_ON_DEVICE_DAYS} days to send them.`
}

export type KeptChangeDecision = 'send' | 'alreadySaved' | 'refuseChanged' | 'gone'

/**
 * Whether a change that was kept through a sign-out may still be sent: never over something newer without a word. A queued
 * delete and a queued Replace have their own checks (`offlineDeleteReplayDecision`, `offlineReplaceReplayDecision`).
 *  - `before`: for the fields it changes, the stored values the phone last had. Null: it is a new record. Left out: not known.
 *  - `after`: what it writes. `live`: the server's copy now, null when there is none. Times in milliseconds.
 * `send`; `alreadySaved`: it is there, take it off the list quietly; `refuseChanged`: somebody changed one of these fields
 * since; `gone`: the record was deleted. The last two write nothing and go on the "Not synced" page.
 */
export function keptChangeDecision(input: {
  before?: Record<string, unknown> | null
  after: Record<string, unknown>
  live: Record<string, unknown> | null
  /** The record was deleted by somebody (`deletedBookings/{id}`). */
  tombstoned?: boolean | null
}): KeptChangeDecision {
  const { before, live } = input
  if (input.tombstoned === true) return 'gone'
  if (before === null) return live ? 'alreadySaved' : 'send'
  if (!live) return 'gone'
  const holds = (fields: Record<string, unknown>) =>
    Object.entries(fields).every(([field, value]) => sameFirestoreValue(live[field] ?? null, value ?? null))
  if (holds(input.after ?? {})) return 'alreadySaved'
  if (!before) return 'refuseChanged'
  const seen = Object.fromEntries(Object.keys(input.after ?? {}).map((field) => [field, before[field] ?? null]))
  return holds(seen) ? 'send' : 'refuseChanged'
}
