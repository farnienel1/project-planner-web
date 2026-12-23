/**
 * Rulebook §23 (P21, P26 item 37): which of a job's deadlines a person sees, and the day a deadline was added. Moved
 * from web `lib/deadlines/logic.ts` (`scopedDeadlines`, and the `created` lookup before `deadlineDisplay`), so web,
 * iPhone and Android ask one rule.
 *
 * Pure, JSON in / JSON out; the deadlines given come back as they were, in the order given.
 */

import { documentInstantMs } from './peopleDocuments'
import { permissionLevelOf } from './permissionLevels'
import { personIdSet, type PersonIdsInput, type PersonRosterRow } from './personIds'
import { normalizeDocumentId } from './scheduleSources'

export type ScopedDeadlinesInput<T> = {
  /** The job's deadlines (`parseDeadlineDocument` items). */
  deadlines: ReadonlyArray<T> | null | undefined
  /** The signed-in person's users document; the level is `permissionLevelOf`. Null while it is not known. */
  viewer: unknown
  /** Every users document of the organisation, for `personIdSet`. Not read when `viewerIds` is given. */
  roster?: ReadonlyArray<PersonRosterRow> | null
  /** Every id the person goes by, when the app has already worked it out (`personIdSet`). */
  viewerIds?: ReadonlyArray<string> | null
}

/**
 * An operative sees the deadlines assigned to them under any id they go by (`personIdSet`, §8: their users id, former
 * invite ids, a ghost's id, same-email ids), ids compared without case. Admins and managers — a person with no level
 * flag included, and an admin with a stray operative-mode flag — see every deadline of the job, and so does a viewer
 * not known yet (as both apps did before this moved).
 */
export function scopedDeadlines<T extends { assigneeUserIds?: ReadonlyArray<string> | null }>(input: ScopedDeadlinesInput<T>): T[] {
  const deadlines: T[] = [...(input.deadlines ?? [])]
  const { viewer } = input
  if (!viewer || permissionLevelOf(viewer) !== 'operative') return deadlines
  const ids = new Set((input.viewerIds ?? personIdSet(viewer as PersonIdsInput, input.roster)).map(normalizeDocumentId).filter(Boolean))
  return deadlines.filter((item) => (item?.assigneeUserIds ?? []).some((id) => ids.has(normalizeDocumentId(id))))
}

/** A history entry as `parseDeadlineDocument` gives it (`type`, `atMs`), or as web holds it (`kind.type`, `at`). */
export type DeadlineHistoryEntry = { type?: string | null; atMs?: unknown; at?: unknown; kind?: { type?: string | null } | null }

/**
 * When the deadline was added: the moment of its `created` history entry (the first one in the list), ISO-8601 UTC.
 * Null when it has none, or the entry's time cannot be read. Passed to `deadlineDisplay` as `createdAt`, where it is
 * the start of the pace line of a deadline with no start date.
 */
export function deadlineCreatedAt(history: ReadonlyArray<DeadlineHistoryEntry | null> | null | undefined): string | null {
  const entry = (Array.isArray(history) ? history : []).find((row) => (row?.type ?? row?.kind?.type) === 'created')
  const ms = documentInstantMs(entry?.atMs ?? entry?.at)
  return ms == null ? null : new Date(ms).toISOString()
}
