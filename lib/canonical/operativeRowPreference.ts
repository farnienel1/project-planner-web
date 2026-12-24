/**
 * Which of several `operatives` rows of one person is theirs: the active row, then the one holding the most
 * qualifications (assignments, certificates and expiry dates counted), then the newest `updatedAt`, then the lowest id
 * (without case). One rule for `linkedRosterRowFor`, `schedulablePeople`, `duplicateOperativeRowsTidyPlan` and web's
 * `dedupeOperativesByEmail`. The live pay rate's last fallback (`operativesOnePerEmail`, §8) keeps its own older choice:
 * it differs only when two active rows hold the same amount, where this order could change what a person is paid.
 *
 * A row reads the same as stored and as `parseOperativeDocument` returns it: an assignment without an id or a name, an
 * empty certificate link and a date that cannot be read count for nothing, a missing `isActive` is active and a missing
 * `updatedAt` is the oldest.
 */
import { documentBool, documentInstantMs } from './peopleDocuments'

export type OperativeRowPreferenceInput = {
  id?: unknown
  isActive?: unknown
  qualifications?: unknown
  qualificationCertificateURLs?: unknown
  qualificationExpiryDates?: unknown
  updatedAt?: unknown
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** The keys of a stored map whose value can be read, each once. */
function readableKeys(map: unknown, readable: (value: unknown) => boolean): number {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return 0
  return new Set(Object.entries(map).flatMap(([key, value]) => (key.trim() && readable(value) ? [key.trim()] : []))).size
}

/** An operatives row is active unless it is stored as off (`documentBool`: false, 0, "no"). */
export function operativeRowIsActive(row: { isActive?: unknown }): boolean {
  return documentBool(row.isActive) ?? true
}

export function operativeRowWeight(row: OperativeRowPreferenceInput): number {
  const assignments = Array.isArray(row.qualifications)
    ? row.qualifications.filter((entry) => entry && typeof entry === 'object' && text(entry.id) && text(entry.name)).length
    : 0
  return (
    assignments +
    readableKeys(row.qualificationCertificateURLs, (value) => text(value) !== '') +
    readableKeys(row.qualificationExpiryDates, (value) => documentInstantMs(value) != null)
  )
}

/** Sort order, the preferred row first. The same answer whatever order the rows are given in. */
export function compareOperativeRows(a: OperativeRowPreferenceInput, b: OperativeRowPreferenceInput): number {
  const ids = [text(a.id), text(b.id)]
  const keys = ids.map((id) => id.toLowerCase())
  return (
    Number(operativeRowIsActive(b)) - Number(operativeRowIsActive(a)) ||
    operativeRowWeight(b) - operativeRowWeight(a) ||
    (documentInstantMs(b.updatedAt) ?? 0) - (documentInstantMs(a.updatedAt) ?? 0) ||
    (keys[0] < keys[1] ? -1 : keys[0] > keys[1] ? 1 : ids[0] < ids[1] ? -1 : ids[0] > ids[1] ? 1 : 0)
  )
}

/** The preferred of two rows. */
export function preferredOperativeRow<T extends OperativeRowPreferenceInput>(a: T, b: T): T {
  return compareOperativeRows(a, b) <= 0 ? a : b
}
