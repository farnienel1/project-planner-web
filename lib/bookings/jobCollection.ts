/**
 * Rulebook 1.11.0: the job kind (`jobCollection`) every booking write carries — canonical `jobCollectionForJobId` over
 * the projects and small works the app has loaded, else read from the job documents by id.
 */
import { doc, getDoc } from 'firebase/firestore'
import { jobCollectionForJobId, type BookingJobCollection } from '@/lib/canonical/bookings'
import { getFirebaseDb } from '@/lib/firebase/ensureFirebase'

/**
 * The kind of a job by its stored documents. Both kinds are looked at: an id stored as a project AND as a small work
 * gets no kind (`jobCollectionForJobId` answers null), never a guess. `exists` throws for a document this account may
 * not read; that spelling or kind is passed over.
 */
export async function storedJobCollection(
  id: string,
  exists: (kind: BookingJobCollection, spelling: string) => Promise<boolean>
): Promise<BookingJobCollection | null> {
  const holds = async (kind: BookingJobCollection): Promise<string[]> => {
    for (const spelling of [...new Set([id, id.toUpperCase(), id.toLowerCase()])]) {
      try {
        if (await exists(kind, spelling)) return [spelling]
      } catch {
        // Not readable by this account: try the next spelling.
      }
    }
    return []
  }
  const [projects, smallWorks] = await Promise.all([holds('projects'), holds('smallWorks')])
  return jobCollectionForJobId(id, { projects, smallWorks })
}

export async function resolveBookingJobCollection(
  organizationId: string,
  jobId: string | null | undefined
): Promise<BookingJobCollection | null> {
  const id = String(jobId ?? '').trim()
  if (!id || !organizationId) return null
  const { useProjectStore } = await import('@/lib/stores/projectStore')
  const { projects, smallWorks } = useProjectStore.getState()
  const loaded = jobCollectionForJobId(id, {
    projects: projects.map((row) => row.id),
    smallWorks: smallWorks.map((row) => row.id),
  })
  if (loaded) return loaded
  const db = getFirebaseDb()
  return storedJobCollection(id, async (kind, spelling) =>
    (await getDoc(doc(db, 'organizations', organizationId, kind, spelling))).exists()
  )
}
