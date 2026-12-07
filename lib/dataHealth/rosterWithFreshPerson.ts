/**
 * Data health "Link to a person…": lays the chosen person's freshly read users document over the roster
 * **in its original position**. The roster order decides which document speaks for a person when two rank the same
 * (`rosterPersonGroups`), so moving the fresh document to the end could make the re-check
 * (`linkBookingPersonRefusal`) see a different document for that person than the picker offered and refuse with
 * "That person can no longer be chosen". No rule of its own: the decision stays with the rulebook.
 */
export function rosterWithFreshPerson<T extends { id: string }>(roster: readonly T[], fresh: T): T[] {
  let replaced = false
  const out = roster.map((row) => {
    if (row.id !== fresh.id) return row
    replaced = true
    return fresh
  })
  if (!replaced) out.push(fresh)
  return out
}
