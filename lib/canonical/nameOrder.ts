/**
 * The order of a list of names: without capitals or accents, then by id, so two rows with one name never swap places.
 * One comparison for every list that orders this way: the booking wizard's people (`schedulablePeople`) and the
 * clients (`clientsListOrder`).
 */
export function compareNameThenId(
  a: { name?: string | null; id?: string | null },
  b: { name?: string | null; id?: string | null }
): number {
  return (a.name ?? '').localeCompare(b.name ?? '', undefined, { sensitivity: 'base' }) || (a.id ?? '').localeCompare(b.id ?? '')
}
