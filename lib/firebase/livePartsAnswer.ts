/**
 * What a set of live queries together hold, for figures that people sign and pay from: nothing is handed on until the
 * server itself has answered every query, and every later change hands on the whole again. Rows out of this browser's own
 * memory may be only some of them, and a copy with a change still on its way is not yet what is stored: neither is an
 * answer. No Firebase import, so the tests run this very code.
 */

export type LivePartSnapshot<Row> = {
  rows: ReadonlyArray<Row>
  /** Documents added, changed or removed since the query's previous snapshot. */
  changed: number
  /** The snapshot is the server's: not out of this browser's memory, and nothing on its way. */
  fromServer: boolean
}

export type LiveParts<Row> = {
  snapshot: (part: string, snap: LivePartSnapshot<Row>) => void
  /** The rules refuse this query: it holds no rows, or the ones `held` from while they still allowed it, and never empties the others. */
  refused: (part: string, held?: ReadonlyArray<Row>) => void
}

export function createLiveParts<Row extends { id: string }>(parts: ReadonlyArray<string>, onWhole: (rows: Row[]) => void): LiveParts<Row> {
  const answers = new Map<string, ReadonlyArray<Row>>()
  /** Queries whose last snapshot was not an answer: the next one is handed on even when it changes no document. */
  const waiting = new Set<string>(parts)
  const answer = (part: string, rows: ReadonlyArray<Row>) => {
    waiting.delete(part)
    answers.set(part, rows)
    if (parts.some((key) => !answers.has(key))) return
    const byId = new Map<string, Row>()
    for (const key of parts) for (const row of answers.get(key) ?? []) byId.set(row.id, row)
    onWhole([...byId.values()])
  }
  return {
    snapshot: (part, snap) => {
      if (!snap.fromServer) {
        if (snap.changed > 0) waiting.add(part)
        return
      }
      if (snap.changed === 0 && !waiting.has(part)) return
      answer(part, snap.rows)
    },
    refused: (part, held = []) => answer(part, held),
  }
}
