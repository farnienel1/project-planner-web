import {
  onSnapshot,
  type DocumentReference,
  type DocumentSnapshot,
  type FirestoreError,
  type Query,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore'
import { isMetadataOnlySnapshot, nothingReadYet } from '@/lib/firebase/orgCollectionMerge'
import { noteDatabaseSilent } from '@/lib/onlineStatus'

/**
 * Whether a list goes on waiting for the server (`nothingReadYet`). Its page then shows that it is loading; the shell's
 * offline banner is told, because the browser can call itself online while nothing gets through.
 */
export function waitsForServer(input: Parameters<typeof nothingReadYet>[0]): boolean {
  const waits = nothingReadYet(input)
  if (!input.fromCache) noteDatabaseSilent(false)
  else if (waits) noteDatabaseSilent(true)
  return waits
}

/**
 * `onSnapshot` of a list: an empty copy of the browser is not handed on before the server has answered. `onList` returns
 * false for an answer it did not take, so that the next one is handed on even when it only confirms the same rows.
 */
export function listenToList(source: Query, onList: (snap: QuerySnapshot) => void | false, onError?: (error: FirestoreError) => void): Unsubscribe {
  let answered = false
  return onSnapshot(
    source,
    // Metadata changes only tell that the server has answered after an empty copy; none is handed on.
    { includeMetadataChanges: true },
    (snap) => {
      if (waitsForServer({ rows: snap.docs.length, held: 0, fromCache: snap.metadata.fromCache, deliveredBefore: answered })) return
      if (isMetadataOnlySnapshot({ documentChangeCount: snap.docChanges().length, deliveredBefore: answered })) return
      if (onList(snap) !== false) answered = true
    },
    (error) => onError?.(error)
  )
}

/** `onSnapshot` of one document: "it is not there" is only handed on when the server says so, or after an answer. */
export function listenToDocument(ref: DocumentReference, onDocument: (snap: DocumentSnapshot) => void, onError?: (error: FirestoreError) => void): Unsubscribe {
  let answered = false
  let stopWaiting: Unsubscribe | null = null
  const give = (snap: DocumentSnapshot) => {
    answered = true
    stopWaiting?.()
    stopWaiting = null
    onDocument(snap)
  }
  const stop = onSnapshot(
    ref,
    (snap) => {
      if (!waitsForServer({ rows: snap.exists() ? 1 : 0, held: 0, fromCache: snap.metadata.fromCache, deliveredBefore: answered })) return give(snap)
      // The server's "it is not there" changes nothing in the document, so only a listener with metadata changes hears it.
      stopWaiting ??= onSnapshot(
        ref,
        { includeMetadataChanges: true },
        (later) => {
          if (answered || later.metadata.fromCache) return
          noteDatabaseSilent(false)
          give(later)
        },
        () => undefined
      )
    },
    (error) => {
      stopWaiting?.()
      stopWaiting = null
      onError?.(error)
    }
  )
  return () => {
    stopWaiting?.()
    stop()
  }
}
