/** The website's second copy, under the job: read until it is moved to the phones' copy, never written again (`healthSafetySave.ts`). */
export const HEALTH_SAFETY_DOC_ID = 'data'

export function healthSafetyDocPath(
  organizationId: string,
  projectId: string,
  isSmallWorks: boolean
): { collection: 'projects' | 'smallWorks'; segments: string[] } {
  const collection = isSmallWorks ? 'smallWorks' : 'projects'
  return {
    collection,
    segments: ['organizations', organizationId, collection, projectId, 'healthSafety', HEALTH_SAFETY_DOC_ID],
  }
}

/** Stored-case settings id older web builds wrote. New code reads `healthSafetyDocumentIds` and writes `healthSafetyDocumentId` (rulebook 1.8.0). */
export function legacyHealthSafetySettingsDocId(projectId: string, isSmallWorks: boolean): string {
  return `healthSafety_${isSmallWorks ? 'smallWorks' : 'projects'}_${projectId}`
}
