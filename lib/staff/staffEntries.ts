import { jsonAuthHeaders } from '@/lib/security/clientAuthHeaders'

/** Asks the server for the missing entries of these people (`staffEntriesNeeded`), or of the signed-in person. */
export async function askForStaffEntries(organizationId: string, userIds?: readonly string[]): Promise<boolean> {
  try {
    const response = await fetch('/api/organization/staff-entries', {
      method: 'POST',
      headers: await jsonAuthHeaders(),
      body: JSON.stringify({ organizationId, ...(userIds ? { userIds } : {}) }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) console.warn('[staffEntries] not made', response.status)
    return response.ok
  } catch (error) {
    console.warn('[staffEntries] not made', error instanceof Error ? error.message : 'unknown')
    return false
  }
}
