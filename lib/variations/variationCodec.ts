/**
 * Pure serialisation of a web `Variation` (no Firestore connection), so the edit rules can be tested.
 * Rulebook 1.8.0 reader `parseVariationDocument`; 1.52.0 line shapes; 1.52.0 review HIGH 2 `variationEditWriteFields`.
 */
import { Timestamp } from 'firebase/firestore'
import { newUuid } from '@/lib/firebase/firestoreUtils'
import {
  variationEditFields,
  variationFields,
  variationLogEntryFields,
  variationSaveRow,
  type VariationSaveFields,
  type VariationSaveRow,
} from '@/lib/canonical'
import type { DocumentWriteFields } from '@/lib/canonical/peopleDocuments'
import type { Variation } from '@/lib/variations/variationModel'

const when = (ms: number | null | undefined) => (ms != null ? new Date(ms) : null)

/** The rulebook's row (dates in epoch milliseconds) as this app holds it (Dates). */
export function variationFromSaveRow(row: VariationSaveRow): Variation {
  const now = new Date()
  const { createdAtMs, updatedAtMs, submittedAtMs, closedAtMs, ...rest } = row
  return {
    ...(rest as unknown as Variation),
    numberHistory: row.numberHistory.map(({ atMs, ...item }) => ({ ...item, at: when(atMs) || now })),
    evidence: row.evidence.map(({ uploadedAtMs, ...item }) => ({ ...item, uploadedAt: when(uploadedAtMs) || now })),
    createdAt: when(createdAtMs) || now,
    updatedAt: when(updatedAtMs) || now,
    statusHistory: row.statusHistory.map(({ atMs, ...item }) => ({ ...item, at: when(atMs) || now })) as Variation['statusHistory'],
    submittedAt: when(submittedAtMs),
    closedAt: when(closedAtMs),
    removedEvidence: (row.removedEvidence || []).map((item) => ({ path: item.path, name: item.name, removedBy: item.removedBy, removedAt: when(item.removedAtMs) })),
  }
}

/** The same the other way, for a rulebook save. */
export function variationSaveRowOf(row: Variation): VariationSaveRow {
  const { createdAt, updatedAt, submittedAt, closedAt, numberHistory, evidence, statusHistory, removedEvidence: _removed, ...rest } = row
  return {
    ...rest,
    numberHistory: numberHistory.map(({ at, ...item }) => ({ ...item, atMs: at.getTime() })),
    evidence: evidence.map(({ uploadedAt, ...item }) => ({ ...item, uploadedAtMs: uploadedAt.getTime() })),
    createdAtMs: createdAt.getTime(),
    updatedAtMs: updatedAt.getTime(),
    statusHistory: statusHistory.map(({ at, ...item }) => ({ ...item, atMs: at.getTime() })),
    submittedAtMs: submittedAt ? submittedAt.getTime() : null,
    closedAtMs: closedAt ? closedAt.getTime() : null,
  }
}

/**
 * A variation through the rulebook reader (`variationSaveRow` on `parseVariationDocument`, rulebook 1.8.0): lines with
 * any content are kept, a line stored without an id gets the same `variationLineId` on every read and platform,
 * counters are recomputed.
 */
export function variationFromFirestore(id: string, data: Record<string, unknown>): Variation {
  const options = { nowMs: Date.now() }
  return variationFromSaveRow(variationSaveRow(id, data, options) ?? variationSaveRow(newUuid(), data, options)!)
}

/** A rulebook save's fields with every date in `timestampFields` as a Firestore Timestamp. */
export function firestoreSaveFields(save: VariationSaveFields): Record<string, unknown> {
  for (const path of save.timestampFields) {
    const keys = path.split('.')
    const last = keys.pop() as string
    const holder = keys.reduce<Record<string, unknown>>((value, key) => value[key] as Record<string, unknown>, save.fields)
    if (typeof holder[last] === 'number') holder[last] = Timestamp.fromMillis(holder[last] as number)
  }
  return save.fields
}

/** Rulebook 1.146.0 `variationFields`. */
export function variationToFirestore(row: Variation): Record<string, unknown> {
  return firestoreSaveFields(variationFields(variationSaveRowOf(row)))
}

/** Rulebook 1.146.0 `variationEditFields`: only what differs from the copy the editor opened (`base`). */
export function variationEditWriteFields(base: Variation, next: Variation): DocumentWriteFields {
  const write = variationEditFields(variationSaveRowOf(base), variationSaveRowOf(next))
  return { set: firestoreSaveFields({ fields: write.set, timestampFields: write.timestampFields }), remove: write.remove }
}

/** Rulebook 1.146.0 `variationLogEntryFields`: the settings-log entry of a save. */
export function variationLogEntry(base: Variation | null | undefined, next: Variation): Record<string, unknown> {
  return firestoreSaveFields(variationLogEntryFields(base ? variationSaveRowOf(base) : null, variationSaveRowOf(next)))
}
