/**
 * The pure part of the organisation listeners (`subscribeOrgCollection`): how one snapshot replaces the documents
 * the app holds for that listener. No Firebase import, so the data-parity fixture (rulebook 1.38.0 §27,
 * `lib/canonical/data-parity-fixture.json`) runs the same code in tests.
 */
import { retainLoadedRows } from '@/lib/staff/rosterRetain'

export type OrgCollectionDoc = { id: string; data: Record<string, unknown> }

/**
 * A server snapshot is the collection (rows missing from it are gone, even when that empties the list); a cache
 * snapshot never empties the list and never drops a row on screen (`retainLoadedRows`). Documents this app deleted
 * (`removedIds`) never come back. `fromCache` null means the snapshot did not say: not authoritative.
 */
export function mergeOrgCollectionSnapshot(input: {
  previous: readonly OrgCollectionDoc[]
  docs: readonly OrgCollectionDoc[]
  removedIds?: ReadonlySet<string> | null
  fromCache: boolean | null
}): { docs: OrgCollectionDoc[]; authoritative: boolean } {
  const removed = input.removedIds
  const keep = (rows: readonly OrgCollectionDoc[]) => (removed && removed.size > 0 ? rows.filter((row) => !removed.has(row.id)) : [...rows])
  const authoritative = input.fromCache === null ? false : !input.fromCache
  return { docs: retainLoadedRows(keep(input.previous), keep(input.docs), { authoritative }), authoritative }
}

/** How many held documents the job readers deliberately leave out (the legacy `INITIAL-PLACEHOLDER`). */
export function readerDroppedJobDocuments(docs: readonly OrgCollectionDoc[], isPlaceholder: (id: string) => boolean): number {
  return docs.filter((row) => isPlaceholder(row.id)).length
}

/**
 * Rulebook 1.38.0 §27 (re-review fix): the listeners run with `includeMetadataChanges` so the data check learns when
 * the server answered — a cache-first listener whose server confirmation changes no document raises only a metadata
 * snapshot otherwise never seen. Such a snapshot (no document added, changed or removed, after the listener's first)
 * only updates the check's flags; the store never sees it, so it gets exactly the snapshots it got before.
 */
export function isMetadataOnlySnapshot(input: { documentChangeCount: number; deliveredBefore: boolean }): boolean {
  return input.deliveredBefore && input.documentChangeCount === 0
}

/**
 * 1.43.0: a plan's merged rows (`subscribeOrgPlan`) are authoritative — the complete answer to every query — only
 * when every part has settled with a server (not cache) snapshot and none was refused. The publish made when the plan
 * starts (before any part answered) and a cache snapshot are not. A plan with no parts reads nothing: complete.
 */
export function orgPlanAuthoritative(
  parts: ReadonlyArray<{ settled: boolean; failed?: boolean; serverSnapshot?: boolean }>
): boolean {
  return parts.every((part) => part.settled && part.failed !== true && part.serverSnapshot === true)
}

/**
 * With no connection the browser answers a list from its own copy, empty and without an error. While nothing of the list
 * was read before, that is "not read yet", never "none": the list keeps loading until the server answers.
 */
export function nothingReadYet(input: { rows: number; held: number; fromCache: boolean; deliveredBefore: boolean }): boolean {
  return input.fromCache && input.rows === 0 && input.held === 0 && !input.deliveredBefore
}

/** A list has its answer: it has rows, or every query behind it has answered (`answered: false`: not every one yet). */
export function rowsAnswered(rows: readonly unknown[], meta: { answered?: boolean } | null | undefined): boolean {
  return rows.length > 0 || meta?.answered !== false
}

/**
 * An `optional` part of a plan (1.183.0: the person's own manager bookings, until the security rules that take them are
 * published) that the security rules refused: its answer is "no rows", so the person's other bookings and signing a timesheet do
 * not wait for it. Only a refusal: any other error (offline, a missing index) still counts as failed.
 */
export function planPartRefusedAsEmpty(part: { optional?: boolean }, error: unknown): boolean {
  return part.optional === true && (error as { code?: unknown } | null)?.code === 'permission-denied'
}

/**
 * 1.43.0: the remembered rows a listener replays on (re)subscribe are the server's copy of the requested query only
 * when the live listener is that same query and has had a server snapshot. The memory is kept per listener key and
 * organisation, not per query, so a widened bound (bookings → the whole archive) first replays the narrower rows.
 */
export function cachedReplayAuthoritative(input: {
  liveQueryId: string | null
  requestedQueryId: string
  serverDeliveredQuery: string | null
  organizationId: string
}): boolean {
  if (input.liveQueryId == null || input.liveQueryId !== input.requestedQueryId) return false
  return input.serverDeliveredQuery === `${input.organizationId}|${input.requestedQueryId}`
}

/** 1.43.0: a booking store's `coverage` is the whole archive of the open organisation (the timesheet screens' need). */
export function bookingCoverageIsArchive(
  coverage: { organizationId: string; fullHistory: boolean; datesUnread?: true } | null | undefined,
  organizationId: string | null | undefined
): boolean {
  return Boolean(coverage && organizationId && coverage.organizationId === organizationId && coverage.fullHistory && !coverage.datesUnread)
}

/** `datesUnread`: one of the bookings has a day no calendar has. The lists show the others; no pay is worked out from them. */
export type BookingCoverage = { organizationId: string; fullHistory: boolean; fromDayKey: string | null; datesUnread?: true }

/**
 * 1.43.0 (review r318, second round): a booking store's `coverage` after one publish of its listener — the listener's
 * own coverage when the publish is authoritative (a server answer of the whole query), else none. A cache replay, a
 * plan that was re-planned or restarted by the data check, or a part that has not answered yet clears it until the new
 * query answers, so a timesheet is never signed on rows from an earlier query.
 */
export function bookingCoverageAfterPublish(
  listenerCoverage: BookingCoverage,
  meta: { authoritative?: boolean } | null | undefined,
  datesUnread = false
): BookingCoverage | null {
  if (meta?.authoritative !== true) return null
  return datesUnread ? { ...listenerCoverage, datesUnread: true } : listenerCoverage
}

/**
 * 1.43.0: `coverage` when a listener is (re)started — kept only when the same live query keeps running; any new query
 * (a wider bound, a new plan) starts with none.
 */
export function bookingCoverageOnSubscribe(
  current: BookingCoverage | null,
  sameLiveQuery: boolean
): BookingCoverage | null {
  return sameLiveQuery ? current : null
}

/**
 * 1.43.0 (review r318, third round): whether a metadata-only snapshot (no document changed) re-publishes the held rows
 * as authoritative. Yes when the server confirmed them (not from cache, no unconfirmed writes of this device), the
 * held rows are this snapshot, and the last publish to the store was not authoritative — the query's first server
 * answer, or the confirmation after a network blip published a cached change. Otherwise the store would keep its
 * cleared `coverage` until a reload.
 */
export function republishHeldAsAuthoritative(input: {
  fromCache: boolean
  hasPendingWrites: boolean
  heldIsSnapshot: boolean
  lastPublishAuthoritative: boolean
}): boolean {
  return !input.fromCache && !input.hasPendingWrites && input.heldIsSnapshot && !input.lastPublishAuthoritative
}

/**
 * 1.43.0 (review r318): whether one single-document snapshot of a read plan (now listened to with metadata changes) is
 * published: the first one always; then when the data changed, or when it is a server confirmation (not from cache,
 * no unconfirmed writes of this device) of data last published from cache or with a local write. A metadata-only
 * snapshot that changes nothing for the store is not published.
 */
export function documentSnapshotPublishes(input: {
  delivered: boolean
  changed: boolean
  wasFromServer: boolean
  nowFromServer: boolean
}): boolean {
  if (!input.delivered || input.changed) return true
  return input.nowFromServer && !input.wasFromServer
}
