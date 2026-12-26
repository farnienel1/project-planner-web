/**
 * Web inputs for the rulebook read plans (rulebook §17, 1.10.0 round 2). The plans themselves are
 * `jobQueryPlan` / `bookingQueryPlan` in `lib/canonical/staffAccess.ts`; this file only turns the signed-in user and
 * the stores into their inputs and their query shapes into Firestore constraints, so the web app runs exactly the
 * queries iOS runs.
 */
import { or, where, type QueryConstraint } from 'firebase/firestore'
import {
  bookingQueryPlan,
  formerLoginReadIds,
  jobQueryPlan,
  leaveQueryPlan,
  ownReadIdsForAccount,
  type BookingPermissionCollection,
  type BookingQuery,
  type JobAccessViewer,
  type JobCollection,
  type JobQuery,
} from '@/lib/canonical'
import type { OrgPlanPart } from '@/lib/firebase/subscribeOrgPlan'
import { jobAccessViewer } from '@/lib/access/bookingAccess'
import { enforcedReadsFor } from '@/lib/access/securitySwitches'
import type { User } from '@/types'

export function webJobAccessViewer(user: User | null | undefined): JobAccessViewer | null {
  return user ? jobAccessViewer(user) : null
}

/** The signed-in user as `ownReadIdsForAccount` and `formerLoginReadIds` take them. */
function ownReadAccount(user: User) {
  return {
    id: user.id,
    email: user.email ?? null,
    formerIds: user.formerUserIds ?? [],
    // `organizationId` on the session user is the open company; the stored one is `homeOrganizationId` when it differs.
    homeOrganizationId: user.homeOrganizationId || user.organizationId,
  }
}

/** `ownReadIdsForAccount` for the signed-in user over the operatives list, in `organizationId` (the open company). */
export function ownReadIdsFor(
  user: User | null | undefined,
  operatives: ReadonlyArray<{ id: string; email?: string | null }>,
  organizationId: string,
  ownReadsOnly: boolean
): string[] {
  if (!user) return []
  return ownReadIdsForAccount(ownReadAccount(user), operatives.map((row) => ({ id: row.id, email: row.email ?? '' })), { organizationId, ownReadsOnly })
}

/** `formerLoginReadIds` for the signed-in user: logins from before, asked for one by one in another company. */
export function formerLoginIdsFor(
  user: User | null | undefined,
  operatives: ReadonlyArray<{ id: string; email?: string | null }>,
  organizationId: string,
  ownReadsOnly: boolean
): string[] {
  if (!user) return []
  return formerLoginReadIds(ownReadAccount(user), operatives.map((row) => ({ id: row.id, email: row.email ?? '' })), { organizationId, ownReadsOnly })
}

/**
 * `ownManagerBookingIds` of `bookingQueryPlan` for the signed-in user: their account and the ids they had before, as the
 * rules take them in `organizationId`. Never an `operatives` row (the rules answer no manager booking through one).
 */
export function ownManagerBookingIdsFor(user: User | null | undefined, organizationId: string, ownReadsOnly: boolean): string[] {
  return user ? ownReadIdsFor({ ...user, email: '' }, [], organizationId, ownReadsOnly) : []
}

function jobPart(query: JobQuery): OrgPlanPart[] {
  if (query.kind === 'all') return [{ id: 'all' }]
  return query.ids.map((id) => ({ id: `doc:${id}`, documentId: id }))
}

/**
 * The parts for one job collection, or null when the viewer reads the whole collection (`kind: 'all'`, the
 * existing listener). `documentIds`: for operatives, the jobs of their own bookings, tasks and deadlines.
 */
export function jobPlanParts(
  viewer: JobAccessViewer | null,
  collection: JobCollection,
  documentIds?: ReadonlyArray<string>
): OrgPlanPart[] | null {
  // 1.26.0: planned for the `enforcedReads` switch as the rules read it now (`securitySwitchOn`).
  const plan = jobQueryPlan(viewer, { documentIds: documentIds ?? [], enforced: enforcedReadsFor() })
  const queries = plan.queries.filter((query) => query.collection === collection)
  if (queries.some((query) => query.kind === 'all')) return null
  return queries.flatMap(jobPart)
}

function bookingPart(query: BookingQuery, bound: QueryConstraint[], boundId: string): OrgPlanPart {
  if (query.kind === 'all') return { id: `all|${boundId}`, constraints: bound }
  // 1.33.0: the only other queries are an operative's own bookings (`operativeId in`, `userId in`).
  const filter = where(query.field, 'in', query.values)
  const part: OrgPlanPart = { id: `${query.kind}:${query.field}:${query.values.join(',')}|${boundId}`, constraints: [filter, ...bound] }
  // 1.183.0: the website is live before the security rules that take the manager query are published. Until then its
  // refusal reads as no manager bookings, as before, and never holds up the person's other bookings or their signature.
  // 1.194.0: so does the refusal of a login from before in another company (`mayBeRefused`).
  return query.mayBeRefused || query.collection === 'managerSiteBookings' ? { ...part, optional: true } : part
}

/**
 * The parts for one booking collection, or null when the viewer reads every booking (the existing whole-collection
 * listener). `bound` is the collection's download bound (`date >= bookingLoadStart`), `boundId` its stable name.
 */
export function bookingPlanParts(
  viewer: JobAccessViewer | null,
  collection: BookingPermissionCollection,
  visibleJobIds: ReadonlyArray<string>,
  ownBookingIds: ReadonlyArray<string>,
  bound: QueryConstraint[] = [],
  boundId = '',
  ownManagerBookingIds: ReadonlyArray<string> | null = null,
  formerLoginIds: ReadonlyArray<string> = []
): OrgPlanPart[] | null {
  const plan = bookingQueryPlan(viewer, visibleJobIds, { ownBookingIds, ownManagerBookingIds, formerLoginIds, enforced: enforcedReadsFor() })
  if (plan.readsEveryBooking) return null
  return plan.queries.filter((query) => query.collection === collection).map((query) => bookingPart(query, bound, boundId))
}

/** The booking plan's inputs, kept here so the stores need not import each other (set by `readPlanSync`). */
let planVisibleJobIds: string[] = []
/** The signed-in user's own ids with the `enforcedReads` switch off and on (`ownReadIdsForAccount`). */
let planOwnBookingIds: { off: string[]; on: string[] } = { off: [], on: [] }
/** The ids their manager bookings are asked for (`ownManagerBookingIdsFor`), the same way. */
let planOwnManagerIds: { off: string[]; on: string[] } = { off: [], on: [] }
/** Their logins from before, asked for one by one in another company (`formerLoginIdsFor`), the same way. */
let planFormerLoginIds: { off: string[]; on: string[] } = { off: [], on: [] }

/** True when the inputs changed (the booking listeners must re-plan). */
export function setBookingPlanInputs(
  visibleJobIds: ReadonlyArray<string>,
  user: User | null | undefined,
  operatives: ReadonlyArray<{ id: string; email?: string | null }>
): boolean {
  const visible = [...new Set(visibleJobIds.filter(Boolean))].sort()
  const own = (enforced: boolean) => [...new Set(ownReadIdsFor(user, operatives, user?.organizationId ?? '', enforced).filter(Boolean))].sort()
  const manager = (enforced: boolean) => ownManagerBookingIdsFor(user, user?.organizationId ?? '', enforced).sort()
  const next = { off: own(false), on: own(true) }
  const nextManager = { off: manager(false), on: manager(true) }
  const former = (enforced: boolean) => formerLoginIdsFor(user, operatives, user?.organizationId ?? '', enforced).sort()
  const nextFormer = { off: former(false), on: former(true) }
  if (JSON.stringify([visible, next, nextManager, nextFormer]) === JSON.stringify([planVisibleJobIds, planOwnBookingIds, planOwnManagerIds, planFormerLoginIds])) return false
  planVisibleJobIds = visible
  planOwnBookingIds = next
  planOwnManagerIds = nextManager
  planFormerLoginIds = nextFormer
  return true
}

/** The inputs for the switch as the rules read it now, as `bookingPlanParts` plans for it. */
export function bookingPlanInputs(): { visibleJobIds: string[]; ownBookingIds: string[]; ownManagerBookingIds: string[]; formerLoginIds: string[] } {
  const as = enforcedReadsFor() ? 'on' : 'off'
  return { visibleJobIds: planVisibleJobIds, ownBookingIds: planOwnBookingIds[as], ownManagerBookingIds: planOwnManagerIds[as], formerLoginIds: planFormerLoginIds[as] }
}

/**
 * Rulebook 1.56.0 §9 / §17 (`leaveQueryPlan`): the annual-leave parts for the viewer, or null when they read every
 * leave record (the `operativeOwnLeave` switch off, or anyone not at the operative level: the existing
 * whole-collection listener). With the switch on an operative gets one
 * `userId in (ids + email) OR operativeId in ids` query per chunk of their own ids — never the whole collection, so
 * the Phase B rules (switch `operativeOwnLeave`) can refuse colleagues' leave without breaking this app. Empty
 * `ownIds` means "not known yet": the plan falls back to the viewer's users id and former ids.
 */
export function leavePlanParts(
  viewer: JobAccessViewer | null,
  ownIds: ReadonlyArray<string>,
  email: string | null | undefined,
  operativeOwnLeave = false
): OrgPlanPart[] | null {
  const plan = leaveQueryPlan(viewer, { ownIds, email, operativeOwnLeave })
  if (plan.readsEveryLeave) return null
  return plan.queries.flatMap((query) => {
    if (query.kind !== 'own') return []
    const [byUser, byOperative] = query.anyOf
    return [
      {
        id: `own:${byUser.values.join(',')}|${byOperative.values.join(',')}`,
        filter: or(where(byUser.field, 'in', byUser.values), where(byOperative.field, 'in', byOperative.values)),
      },
    ]
  })
}

/** A stable name for a leave plan: `all`, or its parts' ids (an empty plan is `none`). */
export function leavePlanKey(parts: ReadonlyArray<OrgPlanPart> | null): string {
  if (parts === null) return 'all'
  return parts.length === 0 ? 'none' : parts.map((part) => part.id).join('#')
}

/**
 * The organisation whose leave listener must be planned again, or null. Re-plans the organisation last requested
 * (never the one whose first snapshot arrived last) only while it is still the open organisation — after a company
 * switch the old company is never re-opened; the new company's own `loadBookings` plans it — and only when the plan
 * the current inputs give differs from the plan the listener runs. Nothing while signed out or before any
 * organisation was requested. `currentOrgId` empty blocks once an organisation context has been adopted
 * (`contextAdopted`, sign-out / mid-switch); before the first adoption (boot, tests) it does not.
 */
export function leaveReplanTarget(input: {
  requestedOrgId: string | null
  currentOrgId?: string | null
  /** An organisation context has been adopted (epoch > 0): then "no organisation open" blocks too. */
  contextAdopted?: boolean
  plannedKey: string | null
  nextKey: string
  signedIn: boolean
}): string | null {
  if (!input.signedIn || !input.requestedOrgId) return null
  const current = String(input.currentOrgId ?? '').trim().toLowerCase()
  if (!current && input.contextAdopted) return null
  if (current && current !== input.requestedOrgId.trim().toLowerCase()) return null
  return input.plannedKey === input.nextKey ? null : input.requestedOrgId
}
