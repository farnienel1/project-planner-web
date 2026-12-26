/**
 * Rulebook 1.26.0 §8 / §16: the web roster reads pay pay-profile first. Which pay profiles this viewer reads is
 * `payProfileReadPlan` (admins the whole collection, everyone else one document per person whose pay they may see,
 * `canViewPersonPay`); each roster users document is laid over with its pay profile by `overlayPayProfile` before it
 * is parsed. So once `privatePay` is on (no new pay on users documents) and after the strip (no pay left on them),
 * timesheets, Manage Users, invoices and the weekly report still show pay to the people who may see it — and to
 * nobody else, because the rules refuse their reads.
 *
 * An invited person's pay may sit on the pay profile of their invite placeholder (written at Add User while
 * `privatePay` is on); a users document is laid over with the profile of its own id first, else of one of its
 * `formerUserIds`.
 *
 * Somebody whose own company is another one has the pay of this company only (`organizationPayPerson`, owner 26 Dec): the
 * rate and employment type on their account never reach the roster, and this company's pay profile for them is read with
 * `privatePay` on or off (`payKeptInCompanyProfile`).
 *
 * For everybody else only while `privatePay` is on for the organisation (`securitySwitchOn`). While it is off, older app
 * builds still write pay only to `users` / `operatives` / `managers`, so a pay profile can be stale: the roster is read from those
 * documents unchanged, exactly as before 1.26.0. The people profile (`UserProfileSummary`) follows the same gate
 * through `readsPersonPayProfile` / `personPayRecord`.
 */
import { liveResultStillCurrent } from '@/lib/firebase/liveResult'
import { collection, doc, getDoc, getDocs } from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import {
  onPlatformConfigChange,
  privatePayFor,
  securitySwitchesLoaded,
  securitySwitchesReady,
  securitySwitchesTimedOut,
} from '@/lib/access/securitySwitches'
import { organizationPayUser } from '@/lib/pay/organizationPayUser'
import { readPayProfile } from '@/lib/pay/payProfileService'
import {
  PAY_PROFILES_COLLECTION,
  catalogueOperativePaySubjects,
  organizationPayPerson,
  overlayPayProfile,
  ownCompanyIsAnother,
  parsePayProfileDocument,
  PAY_NOT_READ_MESSAGE,
  payEditorStartingValues,
  payKeptInCompanyProfile,
  payProfileReadPlan,
  personPayProfile,
  personPayProfileIds,
  type CatalogueOperativeRow,
  type PayProfileDocument,
  type PayProfileReadPlan,
  type PaySubject,
  type PayViewer,
} from '@/lib/canonical'
import type { User } from '@/types'

let cacheOrganizationId = ''
// Rulebook 1.27.0 §8 (`catalogueOperativePaySubjects`): the open organisation's `operatives` rows as stored, so the
// pay-profile and rate-history plans include the catalogue operatives (rows with no app account).
let operativeRowsOrganizationId = ''
let operativeRows: CatalogueOperativeRow[] = []

/**
 * Records the `operatives` rows of `organizationId` as read (`{ id, ...data }`). Returns true when the set of rows that
 * could be catalogue operatives changed, so the caller re-reads the pay profiles.
 */
export function noteOperativeRows(organizationId: string, rows: ReadonlyArray<CatalogueOperativeRow>): boolean {
  const key = (list: ReadonlyArray<CatalogueOperativeRow>) =>
    JSON.stringify(list.map((row) => [row.id, row.email ?? '', row.linkedUserId ?? '', row.userId ?? '', row.uid ?? '']).sort())
  const changed = operativeRowsOrganizationId !== organizationId || key(operativeRows) !== key(rows)
  operativeRowsOrganizationId = organizationId
  operativeRows = [...rows]
  return changed
}

/**
 * The pay subjects of `organizationId` for `payProfileReadPlan` / `rateHistoryQueryPlan` (rulebook 1.27.0): the roster
 * (users documents) and the catalogue operatives among the `operatives` rows (`catalogueOperativePaySubjects`).
 */
export function payPlanSubjects(
  organizationId: string,
  roster: ReadonlyArray<PaySubject & { formerUserIds?: ReadonlyArray<string> | null }>
): PaySubject[] {
  const rows = operativeRowsOrganizationId === organizationId ? operativeRows : []
  return [...roster, ...catalogueOperativePaySubjects(rows, roster as never)]
}
let profiles = new Map<string, PayProfileDocument>()
let inFlight: Promise<boolean> | null = null
/** Reads started so far, and how often the read pay was forgotten (`forgetPayProfiles`). */
let readsStarted = 0
let timesForgotten = 0

/** The signed-in person and the people list are asked for when a read starts: they can change while it waits its turn. */
type AsItIsNow<T> = T | (() => T)
type PayRoster = ReadonlyArray<PaySubject & { formerUserIds?: ReadonlyArray<string> | null }>

function now<T extends object | null | undefined>(value: AsItIsNow<T>): T {
  return typeof value === 'function' ? (value as () => T)() : value
}

/** Waits until no read is under way: another one waiting may start first. */
async function whenNoReadUnderWay(): Promise<void> {
  let answered: Promise<boolean> | null = null
  while (inFlight && inFlight !== answered) {
    answered = inFlight
    await answered.catch(() => false)
  }
}

// Pay strip readiness. `cacheVersion` goes up whenever what is cached changes. A list laid over with the cache (the
// roster, the operatives rows) notes the version it was parsed with; it is "settled" only when that is the current
// version. `loadedOrganizationId` is the organisation whose last read (while `privatePay` was on) answered;
// `failedOrganizationId` the one whose whole-collection read (admins) failed — then nobody's pay is known.
// `failedSubjects` holds, per person, the people whose own pay-profile read was refused or not reached (review #342
// item 1): only their sheets, rows and actions fail, never the whole organisation. `answeredIds` are the ids whose
// last read answered (an offline re-read keeps that answer). `rosterFailedOrganizationId`: the roster itself could not
// be read (error or time-out), so nothing was laid over — `failed`, with Retry (review #342 item 4).
let cacheVersion = 0
let loadedOrganizationId = ''
let failedOrganizationId = ''
let failedSubjects: { organizationId: string; ids: Set<string> } = { organizationId: '', ids: new Set() }
let answeredIds: { organizationId: string; ids: Set<string> } = { organizationId: '', ids: new Set() }
let rosterFailedOrganizationId = ''
// Re-review #342 item 2: the people the last pay read was planned for (every roster and catalogue id passed to it, lower
// case). Someone added to the roster after that read has no known pay yet: `loading`, and a read is started for them.
let coveredSubjects: { organizationId: string; ids: Set<string> } = { organizationId: '', ids: new Set() }
// Owner, 26 Dec: the people on the roster whose own company is another one. Their pay here is always this company's pay
// profile (`payKeptInCompanyProfile`), so while `privatePay` is off they alone are read, and wait, as everybody does
// while it is on. `visitorsReadFor`: the organisation whose last read was made with `privatePay` off and answered.
let visitors: { organizationId: string; ids: Set<string> } = { organizationId: '', ids: new Set() }
let visitorsReadFor = ''
// Whose pay the last read asked for (`payProfileReadPlan`), answered or not: `refreshPayProfilesForViewer`.
let askedPlan: { organizationId: string; plan: PayProfileReadPlan; roster: PayRoster; rows: unknown; privatePay: boolean } | null = null
let stateVersion = 0
let rosterOverlaid = { organizationId: '', version: -1 }
let operativesOverlaid = { organizationId: '', version: -1 }
const versionListeners = new Set<(organizationId: string) => void>()
const statusListeners = new Set<() => void>()
let watchingSwitches = false

function notifyStatus(): void {
  stateVersion += 1
  for (const listener of statusListeners) {
    try {
      listener()
    } catch {
      // A listener's failure never stops the others.
    }
  }
}

function bumpVersion(organizationId: string): void {
  cacheVersion += 1
  for (const listener of versionListeners) {
    try {
      listener(organizationId)
    } catch {
      // A listener's failure never stops the others.
    }
  }
}

/** The version of the pay-profile cache; a list parsed through `overlayRosterPay` notes it (see `notePayRosterOverlaid`). */
export function payProfileCacheVersion(): number {
  return cacheVersion
}

/** Called when the cache changes (a list parsed with an older version should be read again). Returns the unsubscribe. */
export function onPayProfileCacheChange(listener: (organizationId: string) => void): () => void {
  versionListeners.add(listener)
  return () => versionListeners.delete(listener)
}

/** The roster of `organizationId` was parsed through `overlayRosterPay` with cache `version`. */
export function notePayRosterOverlaid(organizationId: string, version: number): void {
  rosterOverlaid = { organizationId, version }
  if (rosterFailedOrganizationId === organizationId) rosterFailedOrganizationId = ''
  notifyStatus()
}

/** The roster of `organizationId` could not be read (an error or a time-out): the pay gate reads `failed` until it is. */
export function notePayRosterLoadFailed(organizationId: string): void {
  if (!organizationId || rosterFailedOrganizationId === organizationId) return
  rosterFailedOrganizationId = organizationId
  notifyStatus()
}

/** The `operatives` rows of `organizationId` were parsed through `overlayRosterPay` with cache `version`. */
export function notePayOperativesOverlaid(organizationId: string, version: number): void {
  if (operativesOverlaid.organizationId === organizationId && operativesOverlaid.version === version) return
  operativesOverlaid = { organizationId, version }
  notifyStatus()
}

export type PayProfilesStatus = 'loading' | 'ready' | 'failed'

/** The company somebody's account names (the signed-in person's `organizationId` is the open one while they visit). */
type PersonHome = { organizationId?: unknown; homeOrganizationId?: unknown }

/**
 * Whether one person's pay in `organizationId` is on its pay profile (`payKeptInCompanyProfile`): everybody's while
 * `privatePay` is on, and always that of somebody whose own company is another one.
 */
export function readsPersonPayProfile(organizationId: string | null | undefined, person: PersonHome | null | undefined): boolean {
  if (!organizationId) return false
  return payKeptInCompanyProfile({
    organizationId,
    homeOrganizationId: person?.homeOrganizationId || person?.organizationId,
    privatePay: privatePayFor(organizationId),
  })
}

function isVisitor(organizationId: string, person: PersonHome): boolean {
  return ownCompanyIsAnother({ organizationId, homeOrganizationId: person.homeOrganizationId || person.organizationId })
}

/** With `privatePay` off: the wait for the people of another company, `ready` straight away when there are none. */
function visitorsStatus(organizationId: string): PayProfilesStatus {
  if (visitors.organizationId !== organizationId || visitors.ids.size === 0) return 'ready'
  if (visitorsReadFor === organizationId && rosterOverlaid.organizationId === organizationId && rosterOverlaid.version === cacheVersion) return 'ready'
  return rosterFailedOrganizationId === organizationId ? 'failed' : 'loading'
}

/**
 * How one pay-profile read ended: answered, refused by the rules, or not reached (offline / timed out). `id` is the
 * document read (`*` for the whole collection); `subjectId` the person it was read for (the planned id; for a former
 * invite id, the person whose former id it is); `planned` whether the read plan asked for that id itself.
 */
export type PayProfileReadOutcome = {
  kind: 'read' | 'refused' | 'offline'
  planned: boolean
  id?: string
  subjectId?: string
}

/** `permission-denied` is a refusal; every other error is the network (offline, unavailable, timed out). */
export function payProfileReadErrorKind(error: unknown): 'refused' | 'offline' {
  const code = (error as { code?: unknown } | null)?.code
  return code === 'permission-denied' || code === 'firestore/permission-denied' ? 'refused' : 'offline'
}

function personKey(id: string | null | undefined): string {
  return String(id ?? '').trim().toLowerCase()
}

/**
 * Pay strip (review #342 item 1): what a refresh could not read, per person. `wholeOrganization` only when the
 * whole-collection read (admins) was refused, or not reached with no earlier answer — then nobody's pay is known.
 * Otherwise `failedSubjectIds` are the people whose own planned read was refused, or not reached with no earlier answer
 * for that id; a person whose former invite id was not reached (with no earlier answer) too, since it may hold their
 * pay. A refused former invite id does not count (the rules may refuse an id with no users document). Never fails the
 * rest of the organisation because of one person.
 */
export function payProfileReadFailures(
  outcomes: ReadonlyArray<PayProfileReadOutcome>,
  options: { answeredBefore: ReadonlySet<string> }
): { wholeOrganization: boolean; failedSubjectIds: string[] } {
  const failed = new Set<string>()
  let wholeOrganization = false
  for (const row of outcomes) {
    if (row.kind === 'read') continue
    const id = personKey(row.id ?? '*')
    if (id === '*') {
      if (row.kind === 'refused' || !options.answeredBefore.has('*')) wholeOrganization = true
      continue
    }
    const subject = personKey(row.subjectId ?? row.id)
    if (row.kind === 'refused') {
      if (row.planned) failed.add(subject)
      continue
    }
    if (!options.answeredBefore.has(id)) failed.add(subject)
  }
  return { wholeOrganization, failedSubjectIds: [...failed].filter(Boolean).sort() }
}

/**
 * Whether the pay laid over the roster (and the operatives rows, once loaded) of `organizationId` is final, so a screen
 * may price, sign, invoice, export or build a report from it (pay strip). While `privatePay` is off (the users documents
 * hold the pay, exactly as before) `ready` straight away, or, with people of another company on the roster, once theirs
 * is read. While it is on: `loading` until the switches have been read, the viewer's pay profiles have been read for this organisation (no read in flight) and the roster was parsed
 * with that read; `failed` when the whole-collection read failed.
 */
export function payProfilesStatusFor(organizationId: string | null | undefined): PayProfilesStatus {
  if (!organizationId) return 'loading'
  // Re-review #342 item 4: not read after the time-out → `failed` (Retry), never "off".
  if (!securitySwitchesLoaded()) return securitySwitchesTimedOut() ? 'failed' : 'loading'
  if (!privatePayFor(organizationId)) return visitorsStatus(organizationId)
  if (failedOrganizationId === organizationId) return 'failed'
  if (rosterFailedOrganizationId === organizationId) return 'failed'
  // A refresh in flight does not re-open the wait once a read has answered (no flicker): the cache keeps the last
  // answer until the new one lands, and only a change (a new cache version) re-opens it.
  if (loadedOrganizationId !== organizationId || cacheOrganizationId !== organizationId) return 'loading'
  if (rosterOverlaid.organizationId !== organizationId || rosterOverlaid.version !== cacheVersion) return 'loading'
  if (operativesOverlaid.organizationId === organizationId && operativesOverlaid.version !== cacheVersion) return 'loading'
  return 'ready'
}

function knownVisitor(organizationId: string, id: string | null | undefined): boolean {
  return visitors.organizationId === organizationId && visitors.ids.has(personKey(id))
}

/** The people of `organizationId` whose pay could not be read (lower-case ids; see `payProfileReadFailures`). */
export function payProfileFailedSubjectIds(organizationId: string | null | undefined): string[] {
  if (!organizationId || failedSubjects.organizationId !== organizationId) return []
  // Review #342: off → only the pay of the people of another company is read, so only theirs can have failed.
  const onlyVisitors = securitySwitchesLoaded() && !privatePayFor(organizationId)
  return [...failedSubjects.ids].filter((id) => !onlyVisitors || knownVisitor(organizationId, id)).sort()
}

/**
 * Pay strip (review #342 items 1 and 7): whether one person's pay is known — the organisation's status first
 * (`payProfilesStatusFor`), then `failed` when the read of any id the person goes by (`id`, `formerUserIds`) failed.
 */
export function personPayStatus(
  organizationStatus: PayProfilesStatus,
  failedIds: ReadonlyArray<string> | ReadonlySet<string>,
  person: { id: string; formerUserIds?: ReadonlyArray<string> | null } | null | undefined
): PayProfilesStatus {
  if (organizationStatus !== 'ready') return organizationStatus
  if (!person) return 'ready'
  const failed = failedIds instanceof Set ? (failedIds as ReadonlySet<string>) : new Set(failedIds as ReadonlyArray<string>)
  if (failed.size === 0) return 'ready'
  return personPayProfileIds(person).some((id) => failed.has(personKey(id))) ? 'failed' : 'ready'
}

/**
 * `personPayStatus` for `organizationId` as it is now, plus (re-review #342 item 2) `loading` for a person who was not
 * on the roster when the pay was last read — their pay is unknown until `refreshPayProfilesForNewPeople` reads it.
 * 1.189.0: `loading` too for a person of another company whose pay the last read was not planned for (the viewer may
 * not read it, or this company's line managers had not arrived), so "not read" is never taken for "Rate not set".
 */
export function payProfilesStatusForPerson(
  organizationId: string | null | undefined,
  person: { id: string; formerUserIds?: ReadonlyArray<string> | null } | null | undefined
): PayProfilesStatus {
  const status = personPayStatus(payProfilesStatusFor(organizationId), payProfileFailedSubjectIds(organizationId), person)
  if (status !== 'ready' || !person || !organizationId) return status
  const visitor = knownVisitor(organizationId, person.id)
  if (!privatePayFor(organizationId) && !visitor) return status
  if (coveredSubjects.organizationId !== organizationId) return visitor && !privatePayFor(organizationId) ? 'loading' : status
  return personPayProfileIds(person).some((id) => coveredSubjects.ids.has(personKey(id))) ? status : 'loading'
}

/**
 * 16 Nov scan (rulebook §8, `catalogueOperativePaySubjects`): a catalogue operative (an `operatives` row with no app
 * account, id `operativeId`) is priced from `payProfiles/{rowId}` laid over its row. Its pay is known only once the
 * person's status is ready (`payProfilesStatusForPerson`: the row was in the last read plan, its read did not fail) AND
 * the `operatives` rows were parsed with the current pay-profile cache — before that the row still holds its stripped
 * or stale pay. While `privatePay` is off the row holds the pay, so it is ready with the organisation.
 */
export function payProfilesStatusForCatalogueOperative(
  organizationId: string | null | undefined,
  operativeId: string
): PayProfilesStatus {
  const status = payProfilesStatusForPerson(organizationId, { id: operativeId })
  if (status !== 'ready' || !organizationId || !privatePayFor(organizationId)) return status
  if (operativesOverlaid.organizationId !== organizationId || operativesOverlaid.version !== cacheVersion) return 'loading'
  return status
}

/** Changes whenever any pay status may have changed (for hooks that ask about many people). */
export function payProfileStateVersion(): number {
  return stateVersion
}

/**
 * Ids of `roster` that the last pay read was not planned for (re-review #342 item 2). While `privatePay` is off only the
 * people of another company are read, so only they can be missing.
 */
export function payProfileUncoveredIds(
  organizationId: string,
  roster: ReadonlyArray<{ id?: string | null }>
): string[] {
  if (!organizationId) return []
  if (!privatePayFor(organizationId)) {
    if (visitorsReadFor !== organizationId) return []
    const read = coveredSubjects.organizationId === organizationId ? coveredSubjects.ids : new Set<string>()
    return roster.map((row) => String(row.id ?? '')).filter((id) => knownVisitor(organizationId, id) && !read.has(personKey(id)))
  }
  if (coveredSubjects.organizationId !== organizationId) return []
  return roster.map((row) => String(row.id ?? '')).filter((id) => id && !coveredSubjects.ids.has(personKey(id)))
}

/**
 * Whether Retry has anything to read again for `organizationId` (final check #342 item 2): the organisation or roster
 * failed, a person's read failed, or someone on `roster` has had no pay read yet.
 */
export function payProfilesRetryNeeded(organizationId: string, roster: ReadonlyArray<{ id?: string | null }>): boolean {
  if (!organizationId) return false
  if (payProfilesStatusFor(organizationId) === 'failed') return true
  if (payProfileFailedSubjectIds(organizationId).length > 0) return true
  return payProfileUncoveredIds(organizationId, roster).length > 0
}

/**
 * Re-review #342 item 2: the live roster brought people the last pay read did not plan for — read again (the read
 * plan decides whose pay the viewer may read). Nothing while everyone is covered, nor for a person of another company
 * whose pay the viewer may not read: they stay not covered.
 */
export async function refreshPayProfilesForNewPeople(
  organizationId: string,
  viewerNow: AsItIsNow<PayViewer | null | undefined>,
  rosterNow: AsItIsNow<PayRoster>,
  reader: PayProfileReader | null = firestorePayProfileReader()
): Promise<boolean> {
  // A read under way may cover them (or be the first one): ask once it has answered.
  if (inFlight) await whenNoReadUnderWay()
  const viewer = now(viewerNow)
  const roster = now(rosterNow)
  const missing = payProfileUncoveredIds(organizationId, roster).map(personKey)
  if (missing.length === 0) return false
  const plan = payProfileReadPlan(viewer, payPlanSubjects(organizationId, roster), roster as never)
  if (viewer && plan.kind === 'documents') {
    const planned = new Set(plan.ids.map(personKey))
    if (missing.every((id) => knownVisitor(organizationId, id) && !planned.has(id))) return false
  }
  return refreshPayProfiles(organizationId, viewerNow, rosterNow, reader)
}

/** Whose pay a read of `organizationId` asks for now: with `privatePay` off, only among the people of another company. */
function readPlanFor(
  organizationId: string,
  viewer: PayViewer,
  roster: PayRoster
): PayProfileReadPlan {
  const subjects = privatePayFor(organizationId)
    ? payPlanSubjects(organizationId, roster)
    : roster.filter((person) => isVisitor(organizationId, person as PersonHome))
  return payProfileReadPlan(viewer, subjects, roster as never)
}

/** The same people, whatever their order. */
function samePlan(a: PayProfileReadPlan, b: PayProfileReadPlan): boolean {
  if (a.kind === 'all' || b.kind === 'all') return a.kind === b.kind
  const ids = new Set(a.ids.map(personKey))
  return ids.size === new Set(b.ids.map(personKey)).size && b.ids.every((id) => ids.has(personKey(id)))
}

/**
 * The signed-in person changed (made an admin, or their level in this company answered after the people list): when that
 * changes whose pay is read for them, read again. Until it answers, whoever the last read did not ask for is `loading`,
 * never "Rate not set". Without this a new admin's Weekly report waited until Retry, a reload or a change to the people list.
 */
export async function refreshPayProfilesForViewer(
  organizationId: string,
  viewerNow: AsItIsNow<PayViewer | null | undefined>,
  rosterNow: AsItIsNow<PayRoster>,
  reader: PayProfileReader | null = firestorePayProfileReader()
): Promise<boolean> {
  const changed = (): boolean => {
    const viewer = now(viewerNow)
    if (!viewer || !reader || askedPlan?.organizationId !== organizationId) return false
    const plan = readPlanFor(organizationId, viewer, now(rosterNow))
    if (samePlan(plan, askedPlan.plan)) return false
    if (askedPlan.plan.kind === 'documents' && coveredSubjects.organizationId === organizationId) {
      const asked = new Set(askedPlan.plan.ids.map(personKey))
      const now = plan.kind === 'all' ? [...coveredSubjects.ids] : plan.ids.map(personKey)
      const added = new Set(now.filter((id) => !asked.has(id)))
      coveredSubjects = { organizationId, ids: new Set([...coveredSubjects.ids].filter((id) => !added.has(id))) }
      notifyStatus()
    }
    return true
  }
  if (!changed()) return false
  // A read under way asked for the person as they were: look again once it has answered.
  if (inFlight) {
    await whenNoReadUnderWay()
    if (!changed()) return false
  }
  return refreshPayProfiles(organizationId, viewerNow, rosterNow, reader)
}

/** Called when `payProfilesStatusFor` may have changed. Returns the unsubscribe. */
export function onPayProfilesStatusChange(listener: () => void): () => void {
  if (!watchingSwitches) {
    watchingSwitches = true
    onPlatformConfigChange(notifyStatus)
  }
  statusListeners.add(listener)
  return () => statusListeners.delete(listener)
}

/** Resolves with the status once it is no longer `loading`, or `loading` after `timeoutMs`. */
export function whenPayProfilesSettled(organizationId: string, timeoutMs = 20000): Promise<PayProfilesStatus> {
  const now = payProfilesStatusFor(organizationId)
  if (now !== 'loading') return Promise.resolve(now)
  return new Promise((resolve) => {
    let done = false
    const finish = (status: PayProfilesStatus) => {
      if (done) return
      done = true
      clearTimeout(timer)
      stop()
      resolve(status)
    }
    const stop = onPayProfilesStatusChange(() => {
      const next = payProfilesStatusFor(organizationId)
      if (next !== 'loading') finish(next)
    })
    const timer = setTimeout(() => finish(payProfilesStatusFor(organizationId)), timeoutMs)
    void securitySwitchesReady().then(() => {
      const next = payProfilesStatusFor(organizationId)
      if (next !== 'loading') finish(next)
    })
  })
}

/** The cached pay profile of `person` in `organizationId` (own id, else a former id), or null. */
export function cachedPayProfileFor(
  organizationId: string,
  person: { id: string; formerUserIds?: ReadonlyArray<string> | null }
): PayProfileDocument | null {
  if (!organizationId || organizationId !== cacheOrganizationId) return null
  return profileFrom(profiles, person)
}

/** The pay profile that counts for `person` among the cached ones (rulebook `personPayProfileIds`), or null. */
function profileFrom(cache: ReadonlyMap<string, PayProfileDocument>, person: Record<string, unknown>): PayProfileDocument | null {
  return personPayProfile(person, personPayProfileIds(person).map((id) => cache.get(id)))
}

/** This company's pay profile of `person` as it counts here: only where their pay is kept there (`readsPersonPayProfile`). */
export function companyPayProfileOf(
  organizationId: string,
  person: PersonHome & { id: string; formerUserIds?: ReadonlyArray<string> | null }
): PayProfileDocument | null {
  return readsPersonPayProfile(organizationId, person) ? cachedPayProfileFor(organizationId, person) : null
}

/**
 * The users document `data` with its pay taken from `profile` (`overlayPayProfile`) only where the pay is kept there
 * (`readsPersonPayProfile`). Else `data` is returned unchanged, so a stale pay profile is never shown or used as a
 * starting value. On or off, the pay of somebody whose own company is another one is left out.
 */
export function personPayRecord(
  organizationId: string | null | undefined,
  data: Record<string, unknown>,
  profile: PayProfileDocument | null | undefined
): Record<string, unknown> {
  // Rulebook 1.26.1 §8: the display and every pay editor take the same value (`payEditorStartingValues`).
  return payEditorStartingValues(data, profile, { privatePay: readsPersonPayProfile(organizationId, data), organizationId }).record
}

/**
 * Rulebook 1.26.1 §8 (`payEditorStartingValues`): the stored person document `data` (a `users` or `operatives` row,
 * id `subjectId`) a pay editor starts from and diffs its save against. While `privatePay` is off for `organizationId`
 * no pay profile is read and `data` is returned as stored. While it is on, and always for somebody whose own company is
 * another one, the pay profile of `subjectId` (else of one of its `formerUserIds`) is read and laid over, so the editor
 * shows — and its save, its "rate changed?" test and its rate-history "previous" row start from — the same pay the
 * people profile shows. A missing read keeps `data`, without the pay of somebody whose own company is another one.
 * A read of theirs that FAILED throws `PAY_NOT_READ_MESSAGE`: not known is never "no rate" or "Not set", so no editor
 * opens and no save is worked out on it. One the rules REFUSED answers `payRefused`: this viewer may not see their pay
 * here, so an editor shows none of it and saves none of it. (Anybody else's pay is then as on `data`, as before.)
 */
export async function payEditorRead(
  organizationId: string | null | undefined,
  subjectId: string,
  data: Record<string, unknown>,
  load: (organizationId: string, subjectId: string) => Promise<PayProfileDocument | null> = defaultLoadPayProfile
): Promise<{ record: Record<string, unknown>; payRefused: boolean }> {
  if (!organizationId || !subjectId) return { record: data, payRefused: false }
  await securitySwitchesReady()
  const privatePay = readsPersonPayProfile(organizationId, data)
  if (!privatePay) return { record: payEditorStartingValues(data, null, { privatePay, organizationId }).record, payRefused: false }
  const visitor = isVisitor(organizationId, data)
  let profile: PayProfileDocument | null = null
  let payRefused = false
  for (const id of personPayProfileIds({ ...data, id: subjectId })) {
    profile = await load(organizationId, id).catch((error: unknown) => {
      if (visitor && payProfileReadErrorKind(error) !== 'refused') throw new Error(PAY_NOT_READ_MESSAGE, { cause: error })
      // Their own document decides: the rules refuse a former id's to anybody but an admin.
      if (visitor && id === subjectId) payRefused = true
      return null
    })
    if (profile || payRefused) break
  }
  // 1.181.0: another company's pay on the account is never a starting value.
  return { record: payEditorStartingValues(data, profile, { privatePay, organizationId }).record, payRefused }
}

/** The record of `payEditorRead`. */
export async function payEditorRecord(...args: Parameters<typeof payEditorRead>): Promise<Record<string, unknown>> {
  return (await payEditorRead(...args)).record
}

/**
 * Starts reading `subjectId`'s own pay profile now, while the caller is still reading the users document, and returns
 * a loader for `payEditorRecord` that answers that one read from the read already started (every other id is read as
 * before). Same documents, same result: only the two reads overlap instead of running one after the other. The early
 * read is made only while `privatePay` is on for `organizationId`; if it was off then and `payEditorRecord` needs the
 * profile, the loader reads again.
 */
export function startPayEditorProfileRead(
  organizationId: string | null | undefined,
  subjectId: string,
  load: (organizationId: string, subjectId: string) => Promise<PayProfileDocument | null> = defaultLoadPayProfile
): (organizationId: string, subjectId: string) => Promise<PayProfileDocument | null> {
  if (!organizationId || !subjectId) return load
  const early = (async (): Promise<{ read: boolean; profile: PayProfileDocument | null; error?: unknown }> => {
    await securitySwitchesReady()
    if (!privatePayFor(organizationId)) return { read: false, profile: null }
    return load(organizationId, subjectId).then(
      (profile) => ({ read: true, profile }),
      (error: unknown) => ({ read: true, profile: null, error: error ?? new Error('not read') })
    )
  })()
  return async (org, id) => {
    if (org !== organizationId || id !== subjectId) return load(org, id)
    const result = await early
    if (result.error) throw result.error
    return result.read ? result.profile : load(org, id)
  }
}

/** A document that is not there is no profile; a read that was refused or failed throws (`payProfileReadErrorKind`). */
async function defaultLoadPayProfile(organizationId: string, subjectId: string): Promise<PayProfileDocument | null> {
  const read = await readPayProfile(organizationId, subjectId)
  if (read.status === 'refused') throw Object.assign(new Error('refused'), { code: 'permission-denied' })
  if (read.status === 'failed') throw new Error(PAY_NOT_READ_MESSAGE)
  return read.profile
}

/** `overlayRosterPay` for a roster row kept as a web `User` (this tab's own copy of the list). */
export function overlayListedUserPay(organizationId: string, user: User): User {
  if (!isVisitor(organizationId, user)) return user
  noteVisitor(organizationId, user.id)
  return organizationPayUser(organizationId, user, cachedPayProfileFor(organizationId, user))
}

function noteVisitor(organizationId: string, id: string): void {
  if (visitors.organizationId !== organizationId) visitors = { organizationId, ids: new Set() }
  visitors.ids.add(personKey(id))
}

/**
 * The users / operatives document `data` (id `docId`) with its pay taken from its pay profile when one was read. The one
 * way a roster row is made, so nobody's rate or employment type at another company reaches a screen, a timesheet, an
 * invoice or an export here (`organizationPayPerson`): without a pay of this company's own they have none.
 */
export function overlayRosterPay(
  organizationId: string,
  docId: string,
  data: Record<string, unknown>
): Record<string, unknown> {
  if (!organizationId) return data
  const profile = organizationId === cacheOrganizationId && profiles.size > 0 ? profileFrom(profiles, { ...data, id: docId }) : null
  if (isVisitor(organizationId, data)) {
    noteVisitor(organizationId, docId)
    return organizationPayPerson({ organizationId, person: data, payProfile: profile })
  }
  return profile && privatePayFor(organizationId) ? overlayPayProfile(data, profile) : data
}

function sameProfiles(a: Map<string, PayProfileDocument>, b: Map<string, PayProfileDocument>): boolean {
  if (a.size !== b.size) return false
  for (const [id, profile] of a) {
    const other = b.get(id)
    if (!other || JSON.stringify(other.fields) !== JSON.stringify(profile.fields)) return false
  }
  return true
}

/**
 * Reads the pay profiles this viewer may read for `organizationId` (`payProfileReadPlan`) into the cache. Resolves true
 * when what is cached changed (the roster should be re-read through `overlayRosterPay`). A refused or failed read
 * leaves that person on their users document, as before 1.26.0.
 */
/** Where `refreshPayProfiles` reads from: Firestore by default; tests pass their own. Each read throws as Firestore does. */
export type PayProfileReader = {
  readCollection: (organizationId: string) => Promise<Array<{ id: string; data: Record<string, unknown> }>>
  readDocument: (organizationId: string, id: string) => Promise<{ id: string; data: Record<string, unknown> } | null>
}

function firestorePayProfileReader(): PayProfileReader | null {
  if (!db) return null
  const firestore = db
  return {
    readCollection: async (organizationId) => {
      const snap = await getDocs(collection(firestore, 'organizations', organizationId, PAY_PROFILES_COLLECTION))
      return snap.docs.map((entry) => ({ id: entry.id, data: entry.data() as Record<string, unknown> }))
    },
    readDocument: async (organizationId, id) => {
      const snap = await getDoc(doc(firestore, 'organizations', organizationId, PAY_PROFILES_COLLECTION, id))
      return snap.exists() ? { id: snap.id, data: snap.data() as Record<string, unknown> } : null
    },
  }
}

export async function refreshPayProfiles(
  organizationId: string,
  viewerNow: AsItIsNow<PayViewer | null | undefined>,
  rosterNow: AsItIsNow<PayRoster>,
  reader: PayProfileReader | null = firestorePayProfileReader()
): Promise<boolean> {
  if (!organizationId) return false
  const startedBefore = readsStarted
  if (inFlight) await whenNoReadUnderWay()
  // Another company was opened while this waited: its pay is not to be replaced by this one's.
  if (!liveResultStillCurrent(organizationId)) return false
  const viewer = now(viewerNow)
  const roster = now(rosterNow)
  if (!viewer) {
    // Review #342 item 4: the signed-in person is not known yet. The roster store re-runs the overlay once they are
    // (`siteAuditStore`); until then the gate stays `loading`, never `ready` on a stripped roster.
    return false
  }
  const privatePay = privatePayFor(organizationId)
  // Off: only the pay of the people of another company is on this company's pay profiles, so only theirs is read.
  const visiting = privatePay ? [] : roster.filter((person) => isVisitor(organizationId, person as PersonHome))
  // Off and nobody of another company: no pay-profile read and nothing laid over (a stale profile never replaces the
  // users document's pay).
  if (!privatePay && visiting.length === 0) {
    visitorsReadFor = organizationId
    const had = cacheOrganizationId === organizationId && profiles.size > 0
    cacheOrganizationId = organizationId
    profiles = new Map()
    // Review #342: a per-person failure or "not read yet" left from while the switch was on never blocks anyone once
    // it is off (the users documents hold the pay).
    if (failedSubjects.organizationId === organizationId) failedSubjects = { organizationId: '', ids: new Set() }
    if (coveredSubjects.organizationId === organizationId) coveredSubjects = { organizationId: '', ids: new Set() }
    if (had) bumpVersion(organizationId)
    notifyStatus()
    return had
  }
  if (!reader) return false
  // Another read that waited started after this one was asked for, and asked for the same: its answer is this one's.
  if (
    readsStarted !== startedBefore &&
    askedPlan?.organizationId === organizationId &&
    askedPlan.privatePay === privatePay &&
    askedPlan.roster === roster &&
    askedPlan.rows === operativeRows &&
    samePlan(askedPlan.plan, readPlanFor(organizationId, viewer, roster))
  ) {
    return false
  }
  readsStarted += 1
  const forgottenBefore = timesForgotten
  const run = (async () => {
    // 1.27.0: the catalogue operatives too, so a manager with the Operatives toggle reads `payProfiles/{rowId}`.
    const subjects = privatePay ? payPlanSubjects(organizationId, roster) : visiting
    const allowed = readPlanFor(organizationId, viewer, roster)
    askedPlan = { organizationId, plan: allowed, roster, rows: operativeRows, privatePay }
    const visitingIds = visiting.map((person) => String(person.id ?? '')).filter(Boolean)
    const plan: typeof allowed = privatePay
      ? allowed
      : { kind: 'documents', ids: allowed.kind === 'all' ? visitingIds : allowed.ids.filter((id) => visitingIds.includes(id)) }
    let covered = new Set<string>([...roster.map((row) => personKey(String(row.id ?? ''))), ...subjects.map((row) => personKey(String(row.id ?? '')))])
    covered.delete('')
    // Owner, 26 Dec: a person of another company whose pay is not read stays unknown, never "Rate not set".
    if (plan.kind === 'documents') {
      const planned = new Set(plan.ids.map(personKey))
      for (const person of roster) {
        const id = personKey(String(person.id ?? ''))
        if (!planned.has(id) && isVisitor(organizationId, person as PersonHome)) covered.delete(id)
      }
    }
    // Pay strip: what is cached for this organisation from an earlier read that answered (the offline fallback).
    const previous = (loadedOrganizationId === organizationId || visitorsReadFor === organizationId) && cacheOrganizationId === organizationId ? profiles : null
    const answeredBefore = answeredIds.organizationId === organizationId ? answeredIds.ids : new Set<string>()
    const outcomes: PayProfileReadOutcome[] = []
    const next = new Map<string, PayProfileDocument>()
    if (plan.kind === 'all') {
      try {
        const rows = await reader.readCollection(organizationId)
        for (const entry of rows) next.set(entry.id, parsePayProfileDocument(entry.id, entry.data))
        outcomes.push({ kind: 'read', planned: true, id: '*' })
      } catch (error) {
        const kind = payProfileReadErrorKind(error)
        outcomes.push({ kind, planned: true, id: '*' })
        // Offline only: keep the earlier answer. Never after a refusal.
        if (kind === 'offline' && previous) for (const [id, profile] of previous) next.set(id, profile)
        // Final check #342 item 1: the earlier answer covers only the people it was read for — someone added since is
        // still unknown (loading), never "ready" on their stripped document.
        covered = coveredSubjects.organizationId === organizationId ? new Set(coveredSubjects.ids) : new Set<string>()
      }
    } else {
      const byId = new Map(roster.map((person) => [String(person.id ?? ''), person]))
      // id read → the planned person it is read for (their own id, or theirs as a former invite id).
      const reads = new Map<string, { subjectId: string; planned: boolean }>()
      for (const id of plan.ids) reads.set(id, { subjectId: id, planned: true })
      for (const id of plan.ids) {
        for (const former of personPayProfileIds(byId.get(id))) {
          if (!reads.has(former)) reads.set(former, { subjectId: id, planned: false })
        }
      }
      await Promise.all(
        [...reads].map(async ([id, read]) => {
          try {
            const found = await reader.readDocument(organizationId, id)
            if (found) next.set(found.id, parsePayProfileDocument(found.id, found.data))
            outcomes.push({ kind: 'read', planned: read.planned, id, subjectId: read.subjectId })
          } catch (error) {
            const kind = payProfileReadErrorKind(error)
            outcomes.push({ kind, planned: read.planned, id, subjectId: read.subjectId })
            // Offline only: keep what an earlier read gave for this id. Never after a refusal.
            const kept = kind === 'offline' ? previous?.get(id) : undefined
            if (kept) next.set(id, kept)
          }
        })
      )
    }
    // Somebody else has signed in meanwhile: this answer is not theirs.
    if (timesForgotten !== forgottenBefore) return false
    const failures = payProfileReadFailures(outcomes, { answeredBefore })
    const answered = new Set<string>(answeredBefore)
    for (const row of outcomes) {
      const key = personKey(row.id)
      if (row.kind === 'read') answered.add(key)
      else if (row.kind === 'refused') answered.delete(key)
    }
    answeredIds = { organizationId, ids: answered }
    const previousFailed = failedSubjects.organizationId === organizationId ? [...failedSubjects.ids].sort().join('|') : ''
    failedSubjects = { organizationId, ids: new Set(failures.failedSubjectIds) }
    if (failures.wholeOrganization) {
      failedOrganizationId = organizationId
      // A refused read never keeps an earlier copy (the viewer may have lost the right to see it).
      if (outcomes.some((row) => row.kind === 'refused') && cacheOrganizationId === organizationId && profiles.size > 0) {
        profiles = new Map()
        bumpVersion(organizationId)
      }
      return false
    }
    const changed = cacheOrganizationId !== organizationId ? next.size > 0 : !sameProfiles(profiles, next)
    cacheOrganizationId = organizationId
    profiles = next
    // Read with `privatePay` off it is no answer for everybody, so the switch turned on starts again.
    loadedOrganizationId = privatePay ? organizationId : ''
    visitorsReadFor = privatePay ? '' : organizationId
    coveredSubjects = { organizationId, ids: covered }
    if (failedOrganizationId === organizationId) failedOrganizationId = ''
    if (changed) bumpVersion(organizationId)
    else if (previousFailed !== failures.failedSubjectIds.join('|')) notifyStatus()
    return changed
  })()
  inFlight = run
  notifyStatus()
  try {
    return await run
  } finally {
    if (inFlight === run) inFlight = null
    notifyStatus()
  }
}

/**
 * Rulebook 1.40.0 (review r306 #3): resolves once the security switches have answered and any pay-profile read in
 * flight has finished, so a caller that overlays raw documents (`overlayRosterPay`) does not read them half laid over.
 */
export async function payProfilesSettled(): Promise<void> {
  await securitySwitchesReady()
  await whenNoReadUnderWay()
}

/** Tests only. */
export function setPayProfilesForTests(
  organizationId: string,
  rows: PayProfileDocument[],
  options?: { failedSubjectIds?: ReadonlyArray<string>; coveredIds?: ReadonlyArray<string> }
): void {
  cacheOrganizationId = organizationId
  loadedOrganizationId = organizationId
  failedOrganizationId = ''
  failedSubjects = { organizationId, ids: new Set((options?.failedSubjectIds ?? []).map(personKey)) }
  coveredSubjects = options?.coveredIds
    ? { organizationId, ids: new Set(options.coveredIds.map(personKey)) }
    : { organizationId: '', ids: new Set() }
  profiles = new Map(rows.map((row) => [row.subjectId, row]))
  bumpVersion(organizationId)
  notifyStatus()
}

/** Tests only: a refresh in flight (null: none). */
export function setPayProfilesInFlightForTests(pending: Promise<boolean> | null): void {
  inFlight = pending
  notifyStatus()
}

const forgottenListeners = new Set<(openOrganizationId: string) => void>()

/** Called when the last person's pay is forgotten (a list with pay on it empties itself). Returns the unsubscribe. */
export function onPayProfilesForgotten(listener: (openOrganizationId: string) => void): () => void {
  forgottenListeners.add(listener)
  return () => forgottenListeners.delete(listener)
}

/**
 * Somebody else signed in, or nobody is: nothing the last person could read is kept, and nobody waits for their read.
 * `openOrganizationId`: the company somebody has open now, empty when nobody is signed in.
 */
export function forgetPayProfiles(openOrganizationId = ''): void {
  timesForgotten += 1
  inFlight = null
  operativeRowsOrganizationId = ''
  operativeRows = []
  loadedOrganizationId = ''
  failedOrganizationId = ''
  rosterFailedOrganizationId = ''
  failedSubjects = { organizationId: '', ids: new Set() }
  answeredIds = { organizationId: '', ids: new Set() }
  coveredSubjects = { organizationId: '', ids: new Set() }
  visitorsReadFor = ''
  askedPlan = null
  profiles = new Map()
  // The lists of the last person are gone too: nothing to read again, only what the next person opens.
  cacheVersion += 1
  rosterOverlaid = { organizationId: '', version: -1 }
  operativesOverlaid = { organizationId: '', version: -1 }
  for (const listener of forgottenListeners) listener(openOrganizationId)
  notifyStatus()
}

/** Tests only: forget every read, version and note. */
export function resetPayProfilesForTests(): void {
  cacheOrganizationId = ''
  loadedOrganizationId = ''
  failedOrganizationId = ''
  failedSubjects = { organizationId: '', ids: new Set() }
  answeredIds = { organizationId: '', ids: new Set() }
  rosterFailedOrganizationId = ''
  coveredSubjects = { organizationId: '', ids: new Set() }
  visitors = { organizationId: '', ids: new Set() }
  visitorsReadFor = ''
  askedPlan = null
  profiles = new Map()
  rosterOverlaid = { organizationId: '', version: -1 }
  operativesOverlaid = { organizationId: '', version: -1 }
  operativeRowsOrganizationId = ''
  operativeRows = []
  inFlight = null
  cacheVersion += 1
}
