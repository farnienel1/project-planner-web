/**
 * §1 "Job keys" (point 138, 1.188.0): the job ids a job's material lines and their orders may be filed under. Its own id
 * and that id in capitals or small letters (`jobIdQueryValues`), and, for a job whose id is not a UUID, the id an old
 * iPhone worked out for it (`variationParentIdForms`).
 */
import { normalizeDocumentId } from './scheduleSources'
import { jobIdQueryValues } from './staffAccess'
import { variationParentIdForms } from './variations'

/** The ids to ask for (`projectId in jobRecordIds(jobId)`), the job's own first. At most three, so one query. */
export function jobRecordIds(jobId: string | null | undefined): string[] {
  const id = (jobId ?? '').trim()
  return [...new Set([...jobIdQueryValues([id]), ...variationParentIdForms(id)])]
}

/** The rows of one job among rows of several, in the order given. A row keeps the job id it was stored with. */
export function jobRecordRows<T extends { projectId?: string | null }>(rows: ReadonlyArray<T> | null | undefined, jobId: string | null | undefined): T[] {
  const ids = new Set(jobRecordIds(jobId).map(normalizeDocumentId))
  return (rows ?? []).filter((row) => ids.has(normalizeDocumentId(row?.projectId)))
}
