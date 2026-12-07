/**
 * Rulebook 1.107.0 (§22, owner decision 7 Dec "Build it now"): the inputs and writes of "Change number" on the VO
 * tracker, kept apart from Firestore so the write shape can be tested with fakes. No rule lives here: the answer is
 * `variationNumberChangeChoice`, the variation update `variationNumberChangeWriteFields` and the tracker write
 * `variationNumberChangeTrackerWriteFields`; this file only passes them the stored copies and reads their result.
 * `variationStorage.changeVariationNumber` runs it inside one Firestore transaction.
 */
import {
  variationNumberChangeChoice,
  variationNumberChangeTrackerWriteFields,
  variationNumberChangeWriteFields,
  VARIATION_NUMBER_CHANGE_NOT_FOUND_MESSAGE,
  type StaffAccountRole,
} from '@/lib/canonical'
import type { Variation, VariationParentType } from '@/lib/variations/variationModel'

/** The rulebook refused the number (`variationNumberChangeChoice` `message`); nothing was written. */
export class VariationNumberChangeRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'VariationNumberChangeRefusedError'
  }
}

/** The number may be used only after the user answers the rulebook's question (`needsConfirm`); nothing was written. */
export class VariationNumberChangeConfirmError extends Error {
  constructor(public readonly question: string) {
    super(question)
    this.name = 'VariationNumberChangeConfirmError'
  }
}

/**
 * The fields `variationNumberChangeChoice` and `variationRenumberPlan` read, for every variation of the job (removed
 * included). `statusHistory`, `submittedAt` and `closedAt` decide whether it was ever sent to the client.
 */
export function variationNumberChangeRow(row: Variation) {
  return {
    id: row.id,
    voNumber: row.voNumber,
    status: row.status,
    isDeleted: row.isDeleted,
    voNumberLocked: row.voNumberLocked,
    sequence: row.sequence,
    numberHistory: row.numberHistory,
    statusHistory: row.statusHistory,
    submittedAt: row.submittedAt ?? null,
    closedAt: row.closedAt ?? null,
  }
}

export type VariationNumberChangeAsk = {
  typed: string
  variationId: string
  confirmedReuse: boolean
  role: Partial<StaffAccountRole> | null | undefined
  managesJob: boolean
}

/**
 * `variationNumberChangeChoice` on `rows` with the tracker's prefix, padding and lock: the number to write. A refusal
 * throws `VariationNumberChangeRefusedError`; a reuse question the user has not yet answered throws
 * `VariationNumberChangeConfirmError`.
 */
export function variationNumberChangeAnswer(
  ask: VariationNumberChangeAsk,
  rows: Variation[],
  tracker: { prefix?: unknown; padding?: unknown; orderLocked?: unknown } | null | undefined
): string {
  const choice = variationNumberChangeChoice({
    typed: ask.typed,
    variationId: ask.variationId,
    variations: rows.map(variationNumberChangeRow),
    tracker: tracker ? { prefix: tracker.prefix, padding: tracker.padding, orderLocked: tracker.orderLocked } : null,
    role: ask.role,
    managesJob: ask.managesJob,
  })
  if (!choice.ok) throw new VariationNumberChangeRefusedError(choice.message)
  if (choice.needsConfirm && !ask.confirmedReuse) throw new VariationNumberChangeConfirmError(choice.needsConfirm)
  return choice.number
}

export type VariationNumberChangeWrites = {
  from: string
  to: string
  /** `variationNumberChangeWriteFields(...).set` for `variations/{id}` (1.108.0: with `sequence` when it moves). */
  variationSet: Record<string, unknown>
  /** `variationNumberChangeTrackerWriteFields`: `create` → a transaction `set`; else an update of `set` + `remove`. */
  tracker: { create: boolean; set: Record<string, unknown>; remove: string[] }
}

/**
 * What the number change's transaction writes, from the documents it has just read: `stored` = every
 * `variations/{id}` of the job as stored (id → data, removed included), `screenOnly` = variations shown that have no
 * such document (settings copies only; their numbers still count), `trackerData` = the stored tracker or null. Re-runs
 * the choice on the stored copies (a reuse already confirmed stays allowed) and returns the two writes.
 */
export function variationNumberChangeWrites(input: {
  ask: VariationNumberChangeAsk
  stored: Map<string, Record<string, unknown>>
  parse: (id: string, data: Record<string, unknown>) => Variation
  screenOnly: Variation[]
  trackerData: Record<string, unknown> | null
  tracker: { prefix?: unknown; padding?: unknown; orderLocked?: unknown }
  parentId: string
  parentType: VariationParentType
  actorUid: string
  at: unknown
}): VariationNumberChangeWrites {
  const targetKey = input.ask.variationId.toLowerCase()
  const targetId = [...input.stored.keys()].find((id) => id.toLowerCase() === targetKey)
  const targetData = targetId ? input.stored.get(targetId) : undefined
  if (!targetId || !targetData) throw new VariationNumberChangeRefusedError(VARIATION_NUMBER_CHANGE_NOT_FOUND_MESSAGE)
  const rows = [...input.stored.entries()].map(([id, data]) => input.parse(id, data))
  const all = [...rows, ...input.screenOnly]
  const number = variationNumberChangeAnswer({ ...input.ask, variationId: targetId }, all, input.tracker)
  // 1.108.0: the same rows the choice read (the stored copies read in this transaction, removed included), so the
  // write also moves the variation to its new number's place (`variationNumberChangeSequence` → `sequence` in `set`).
  const write = variationNumberChangeWriteFields({
    stored: targetData,
    variationId: targetId,
    variations: all.map(variationNumberChangeRow),
    tracker: { prefix: input.tracker.prefix, padding: input.tracker.padding },
    number,
    at: input.at,
    byUid: input.actorUid,
    platform: 'web',
  })
  if (!write) throw new VariationNumberChangeRefusedError(VARIATION_NUMBER_CHANGE_NOT_FOUND_MESSAGE)
  const tracker = variationNumberChangeTrackerWriteFields(input.trackerData, {
    parentId: input.parentId,
    parentType: input.parentType,
    actorUid: input.actorUid,
    at: input.at,
  })
  return {
    from: typeof targetData.voNumber === 'string' ? targetData.voNumber : '',
    to: number,
    variationSet: write.set,
    tracker: { create: tracker.create, set: tracker.set, remove: [...tracker.remove] },
  }
}
