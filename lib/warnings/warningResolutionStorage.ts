import {
  collection,
  doc,
  getDocs,
  getDocsFromServer,
  onSnapshot,
  serverTimestamp,
  setDoc,
  type QuerySnapshot,
  type Unsubscribe,
  writeBatch,
} from 'firebase/firestore'
import { db } from '@/lib/firebase/config'
import {
  approvedWarningKeys,
  parseWarningResolutionDocument,
  resolvedWarningKeys,
  warningDismissWrites,
  warningResolutionRecords,
} from '@/lib/canonical'
import { organizationZoneOr } from '@/lib/orgTime/activeOrganizationZone'

/**
 * `organizations/{orgId}/warningResolutions`, read through the rulebook (1.8.0): every key is put in its shared form
 * (`warningResolutionRecords` / `sharedWarningResolutionKey`: older iOS `mgr-clash-…-{seconds}-{i}` and
 * `materials-…-{epoch}` keys hide the same rows as the day-key forms), then `resolvedWarningKeys` /
 * `approvedWarningKeys` decide.
 */
function recordsOf(snapshot: QuerySnapshot) {
  return warningResolutionRecords(
    snapshot.docs.map((entry) => ({ id: entry.id, data: entry.data() as Record<string, unknown> })),
    organizationZoneOr()
  )
}

/**
 * Dismiss several keys of one warning together (a grouped unbooked day, an operative clash cluster's pairs): one
 * batch of `warningResolutions/{key}` status `dismissed` (the rulebook's `warningDismissWrites`; admins and managers only by the rules), so either every row is dismissed or none (a refused write
 * keeps the card). Returns the keys written, stored case kept; when every key was resolved already nothing is written
 * and the keys come back as given. Throws when a key cannot be written or it is refused.
 * A key already resolved (`alreadyResolvedKeys`, compared without case, a pair in either order) is left as stored, so dismissing a clash
 * cluster never turns an earlier approval of one of its pairs into a dismissal (`approvedWarningKeys`).
 */
export async function dismissWarningResolutions(
  organizationId: string,
  resolutionKeys: ReadonlyArray<string>,
  dismissedByUserId: string,
  alreadyResolvedKeys: ReadonlyArray<string> = []
): Promise<string[]> {
  const writes = warningDismissWrites({
    keys: resolutionKeys,
    resolvedKeys: alreadyResolvedKeys,
    dismissedByUserId,
    platform: 'web',
  })
  if (!writes) throw new Error('This warning cannot be dismissed.')
  if (writes.length === 0) return [...resolutionKeys]
  const batch = writeBatch(db)
  for (const write of writes) {
    batch.set(doc(db, 'organizations', organizationId, write.collection, write.documentId), {
      ...write.set,
      ...Object.fromEntries(write.serverTimeFields.map((field) => [field, serverTimestamp()])),
    })
  }
  await batch.commit()
  return writes.map((write) => write.documentId)
}

/** Keys of warnings approved or removed on any device (`resolvedWarningKeys`). */
export async function loadResolvedWarningKeys(organizationId: string): Promise<string[]> {
  const snapshot = await getDocs(collection(db, 'organizations', organizationId, 'warningResolutions'))
  return resolvedWarningKeys(recordsOf(snapshot))
}

/**
 * Live `resolvedWarningKeys` (rulebook §5: warnings refresh when a resolution changes on any device). A refused or
 * failed listener leaves the last keys alone. Returns the unsubscribe.
 */
export function watchResolvedWarningKeys(
  organizationId: string,
  onKeys: (keys: string[]) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'organizations', organizationId, 'warningResolutions'),
    (snapshot) => onKeys(resolvedWarningKeys(recordsOf(snapshot))),
    (error) => onError?.(error)
  )
}

/**
 * Live `resolvedKeys` and `approvedKeys` together (rulebook §1 live rule, 1.39.0 My Schedule clash marker): one
 * listener on `warningResolutions`. A refused or failed listener leaves the last keys alone. Returns the unsubscribe.
 */
export function watchWarningResolutionKeys(
  organizationId: string,
  onKeys: (keys: { resolvedKeys: string[]; approvedKeys: string[] }) => void,
  onError?: (error: unknown) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'organizations', organizationId, 'warningResolutions'),
    (snapshot) => {
      const records = recordsOf(snapshot)
      onKeys({ resolvedKeys: resolvedWarningKeys(records), approvedKeys: approvedWarningKeys(records) })
    },
    (error) => onError?.(error)
  )
}

/**
 * One read of `warningResolutions`: `resolvedKeys` (approved and dismissed, what hides a row —
 * `resolvedWarningKeys`) and `approvedKeys` (approvals only, what counts as an approved clash —
 * `approvedWarningKeys`).
 */
export async function loadWarningResolutionKeys(
  organizationId: string,
  /** `fromServer`: reject rather than answer from the cache when the server cannot be reached (reports). */
  options: { fromServer?: boolean } = {}
): Promise<{ resolvedKeys: string[]; approvedKeys: string[] }> {
  const rows = collection(db, 'organizations', organizationId, 'warningResolutions')
  const snapshot = await (options.fromServer ? getDocsFromServer(rows) : getDocs(rows))
  const records = recordsOf(snapshot)
  return { resolvedKeys: resolvedWarningKeys(records), approvedKeys: approvedWarningKeys(records) }
}

export type WarningResolutionDoc = { id: string; resolutionKey: string; status: string; resolvedAt: Date | null }

/** Every `warningResolutions` row (`parseWarningResolutionDocument`), for screens that list approvals. */
export async function loadWarningResolutions(organizationId: string): Promise<WarningResolutionDoc[]> {
  const snapshot = await getDocs(collection(db, 'organizations', organizationId, 'warningResolutions'))
  const zone = organizationZoneOr()
  const out: WarningResolutionDoc[] = []
  for (const entry of snapshot.docs) {
    const parsed = parseWarningResolutionDocument(entry.id, entry.data() as Record<string, unknown>, { timeZone: zone })
    if (!parsed) continue
    out.push({
      id: parsed.id,
      resolutionKey: parsed.resolutionKey,
      status: parsed.status ?? '',
      resolvedAt: parsed.resolvedAtMs != null ? new Date(parsed.resolvedAtMs) : null,
    })
  }
  return out
}
