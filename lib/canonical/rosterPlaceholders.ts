/**
 * Rulebook 1.137.0 (review of the Android six): which `operatives` and `managers` rows are legacy placeholders, worked
 * out here with the iPhone's own tests (`OperativeStore.allOperatives` / `isPlaceholderManager`), so no app leaves it to
 * a stored flag. A row's name is "first last", else its stored `name` / `fullName`.
 */

type RosterPlaceholderRow = {
  id?: unknown
  name?: unknown
  fullName?: unknown
  firstName?: unknown
  lastName?: unknown
  email?: unknown
}

function lower(value: unknown): string {
  return typeof value === 'string' ? value.toLowerCase() : ''
}

function rowName(row: RosterPlaceholderRow): string {
  const first = typeof row.firstName === 'string' ? row.firstName : ''
  const last = typeof row.lastName === 'string' ? row.lastName : ''
  const joined = `${first} ${last}`.trim()
  if (joined) return joined.toLowerCase()
  return lower(row.name) || lower(row.fullName)
}

/**
 * An `operatives` placeholder row: the id `INITIAL-PLACEHOLDER` (the reader drops it on the iPhone), a name or email
 * containing "placeholder", or a name containing "initial operative".
 */
export function isPlaceholderOperativeRosterRow(row: RosterPlaceholderRow | null | undefined): boolean {
  if (!row) return false
  if (typeof row.id === 'string' && row.id === 'INITIAL-PLACEHOLDER') return true
  const name = rowName(row)
  return name.includes('placeholder') || lower(row.email).includes('placeholder') || name.includes('initial operative')
}

/** A `managers` placeholder row: a name or email containing "placeholder" (only). */
export function isPlaceholderManagerRosterRow(row: RosterPlaceholderRow | null | undefined): boolean {
  if (!row) return false
  return rowName(row).includes('placeholder') || lower(row.email).includes('placeholder')
}
