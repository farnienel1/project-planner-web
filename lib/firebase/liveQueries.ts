/**
 * A list that reads its records with `getDocs`, and follows them while its page is open.
 *
 * Every query a load asks is also listened to, started in the same moment, so Firestore reads it once for both. While the
 * listeners run, a new load of the same queries is answered from them without reading again: what an open list costs is
 * the one load it always cost, and one read per record that changes. The rows are still made by the list's own load.
 */
import { getDocs, onSnapshot, queryEqual, type Query, type QuerySnapshot, type Unsubscribe } from 'firebase/firestore'

export type ReadQuery = (query: Query) => Promise<QuerySnapshot>

export type LiveQueriesLoad = {
  /** `getDocs`, and from then on the same query is followed. A load that a newer one has overtaken only reads. */
  read: ReadQuery
  /** The load is on screen: queries it no longer asked are let go. */
  shown: () => void
}

export type LiveQueries = { load: () => LiveQueriesLoad; stop: () => void }

/** `onChange` is told when the server has a change in a followed query that was not in its first answer. */
export function createLiveQueries(onChange: () => void): LiveQueries {
  type Followed = { query: Query; load: number; stop: Unsubscribe; copyShown: boolean }
  let followed: Followed[] = []
  let latest = 0

  const follow = (query: Query, load: number): Followed => {
    const held = followed.find((entry) => queryEqual(entry.query, query))
    if (held) {
      held.load = load
      return held
    }
    const entry: Followed = { query, load, stop: () => undefined, copyShown: false }
    followed.push(entry)
    let answered = false
    let changed = false
    entry.stop = onSnapshot(
      query,
      { includeMetadataChanges: true },
      (snap) => {
        if (answered) changed ||= snap.docChanges().length > 0
        else if (snap.metadata.fromCache) return
        else {
          answered = true
          // The list was loaded without a signal, from a copy that may be empty: this first answer is news.
          changed = entry.copyShown
        }
        // Only what the server holds counts: not the copy shown without a signal, not a save still on its way.
        if (!changed || snap.metadata.fromCache || snap.metadata.hasPendingWrites) return
        changed = false
        onChange()
      },
      // Refused: the load hears it from its own read. Asked again by the next load.
      () => {
        followed = followed.filter((other) => other !== entry)
      }
    )
    return entry
  }

  return {
    load: () => {
      const load = ++latest
      return {
        read: async (query) => {
          const entry = load === latest ? follow(query, load) : null
          const snap = await getDocs(query)
          if (entry && snap.metadata.fromCache) entry.copyShown = true
          return snap
        },
        shown: () => {
          if (load !== latest) return
          for (const entry of followed) if (entry.load !== load) entry.stop()
          followed = followed.filter((entry) => entry.load === load)
        },
      }
    },
    stop: () => {
      latest += 1
      for (const entry of followed) entry.stop()
      followed = []
    },
  }
}

/**
 * When a list that changed elsewhere is loaded again: changes that arrive together give one load, and none while somebody
 * is pressing the page or an export is running (`hold`). It is done as soon as they are finished.
 */
export function createReloadPace(reload: () => void, { afterMs = 400, apartMs = 2000 } = {}) {
  let wanted = false
  let timer: ReturnType<typeof setTimeout> | null = null
  let lastAt = Number.NEGATIVE_INFINITY
  const holds = new Set<string>()
  const plan = () => {
    if (!wanted || holds.size > 0 || timer) return
    timer = setTimeout(
      () => {
        timer = null
        if (!wanted || holds.size > 0) return
        wanted = false
        lastAt = Date.now()
        reload()
      },
      Math.max(afterMs, lastAt + apartMs - Date.now())
    )
  }
  const cancel = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  return {
    changed: () => {
      wanted = true
      plan()
    },
    hold: (why: string, held: boolean) => {
      if (held) {
        holds.add(why)
        cancel()
      } else if (holds.delete(why)) plan()
    },
    stop: () => {
      wanted = false
      cancel()
      holds.clear()
    },
  }
}
