/** How an instant looks inside a stored document, as an SDK gives it or once it is JSON (1.139.0). No SDK import. */

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** A Date, or an SDK Timestamp (anything with `toMillis`). */
export function isSdkInstant(value: unknown): boolean {
  return value instanceof Date || (isRecord(value) && typeof value.toMillis === 'function')
}

/** `{ seconds, nanoseconds }` and nothing else: how an SDK Timestamp reads once it is JSON. */
export function isJsonTimestamp(value: unknown): boolean {
  if (!isRecord(value)) return false
  const keys = Object.keys(value).sort().join(',')
  return (keys === 'nanoseconds,seconds' || keys === '_nanoseconds,_seconds') && Object.values(value).every((part) => typeof part === 'number')
}

/** The path of every instant in a value copied from a stored document (`weekStart`, `expenseEntries.0.date`). */
export function storedInstantPaths(value: unknown, path = ''): string[] {
  if (isSdkInstant(value) || isJsonTimestamp(value)) return [path]
  if (!value || typeof value !== 'object') return []
  return Object.entries(value).flatMap(([key, entry]) => storedInstantPaths(entry, path ? `${path}.${key}` : key))
}
